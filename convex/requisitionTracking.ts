import { v, type ObjectType } from "convex/values";
import { mergedStream, stream } from "convex-helpers/server/stream";
import type { Doc, Id } from "./_generated/dataModel";
import { query, type QueryCtx } from "./_generated/server";
import { trackingFilters } from "./mcpRequisitionInputs";
import { getDesarrollosForUser, getUserByClerkId, withComputedPermissions } from "./permissions";
import { hasRoleAccess, projectModuleRoles } from "../src/lib/access-roles";
import { appRoutes } from "../src/lib/deepLinks";
import { programDate, programToday } from "../src/lib/programa-obra-rules";
import { operationalPendingLabels, trackingParams, trackingPath, trackingStatuses } from "../src/lib/requisition-tracking";
import { isRequisicionApproved } from "./requisicionStateRules";
import { normalizeRequisitionFolio } from "./requisicionFolio";
import schema from "./schema";

const maxCandidates = 2_000;
const maxRows = 500;
const maxItems = 2_500;
const maxPageScan = 500;
const forbidden = { estado: "sin_acceso", mensaje: "La obra o consulta no está disponible para esta cuenta." } as const;
const invalid = { estado: "entrada_invalida", mensaje: "Revisa los filtros o reinicia el reporte sin cursor." } as const;
const tooLarge = { estado: "limite_reporte", mensaje: "Acota el periodo o selecciona menos obras para calcular y exportar el reporte completo." } as const;
type Filters = ObjectType<typeof trackingFilters>;
type Actor = ReturnType<typeof withComputedPermissions<Doc<"users">>>;

function matchesOperationalPending(row: Doc<"requisiciones">, pending?: string) {
  if (!pending) return true;
  if (row.status === "Cancelado") return false;
  if (pending === "revision") return row.status_revision === "Pendiente de revisión";
  if (!isRequisicionApproved(row)) return false;
  if (pending === "pago") return row.status === "En proceso";
  return ["Pendiente", "Parcial"].includes(row.status_entrega || "Pendiente");
}

function readProjectCandidates(ctx: QueryCtx, project: Id<"desarrollos">, actor: Actor, filters: Filters,
  bounds: { lower: number; upper: number }, limit: number) {
  const rows = ctx.db.query("requisiciones");
  const { lower, upper } = bounds;
  const owner = actor.role === "contratista" ? actor._id : undefined;
  const folio = normalizeRequisitionFolio(filters.folio);
  if (folio) return takeFolioCandidates(ctx, project, folio, filters.folio?.trim(), limit);
  if (owner) return rows.withIndex("by_proyecto_solicitante_created", q =>
    q.eq("proyecto", project).eq("solicitante_id", owner).gte("created_at", lower).lt("created_at", upper)).take(limit);
  const revision = filters.revision ?? (filters.pendiente_operativo === "revision" ? "Pendiente de revisión" : undefined);
  if (revision) return rows.withIndex("by_proyecto_revision_created", q =>
    q.eq("proyecto", project).eq("status_revision", revision).gte("created_at", lower).lt("created_at", upper)).take(limit);
  const pago = filters.pago ?? (filters.pendiente_operativo === "pago" ? "En proceso" : undefined);
  if (pago) return rows.withIndex("by_proyecto_pago_created", q =>
    q.eq("proyecto", project).eq("status", pago).gte("created_at", lower).lt("created_at", upper)).take(limit);
  // Historical rows without a delivery state represent Pendiente.
  if (filters.entrega === "Pendiente") return takeDeliveryCandidates(ctx, project, bounds, limit);
  if (filters.entrega) {
    const entrega = filters.entrega;
    return rows.withIndex("by_proyecto_entrega_created", q =>
      q.eq("proyecto", project).eq("status_entrega", entrega).gte("created_at", lower).lt("created_at", upper)).take(limit);
  }
  return rows.withIndex("by_proyecto_created", q => q.eq("proyecto", project)
    .gte("created_at", lower).lt("created_at", upper)).take(limit);
}

async function takeDeliveryCandidates(ctx: QueryCtx, project: Id<"desarrollos">, { lower, upper }: { lower: number; upper: number }, limit: number) {
  const records: Doc<"requisiciones">[] = [];
  for (const state of ["Pendiente", "", undefined]) {
    records.push(...await ctx.db.query("requisiciones").withIndex("by_proyecto_entrega_created", q =>
      q.eq("proyecto", project).eq("status_entrega", state).gte("created_at", lower).lt("created_at", upper)).take(limit - records.length));
    if (records.length === limit) break;
  }
  return records;
}

async function takeFolioCandidates(ctx: QueryCtx, project: Id<"desarrollos">, folio: string, original: string | undefined, limit: number) {
  const records = await ctx.db.query("requisiciones").withIndex("by_proyecto_folio_normalizado", q =>
    q.eq("proyecto", project).eq("folio_normalizado", folio)).take(limit);
  // Preserve folio lookup while the historical normalization runs.
  for (const fallback of new Set([folio, original ?? folio])) {
    if (records.length === limit) break;
    records.push(...await ctx.db.query("requisiciones").withIndex("by_proyecto_folio", q =>
      q.eq("proyecto", project).eq("folio", fallback)).filter(q => q.eq(q.field("folio_normalizado"), undefined))
      .take(limit - records.length));
  }
  return records;
}

async function trackingScope(ctx: QueryCtx, actor: Actor, filters: Filters, limite: number, origin: string) {
  if (!hasRoleAccess(actor.role, projectModuleRoles.requisiciones)) return forbidden;
  const from = programDate(filters.desde);
  const until = programDate(filters.hasta);
  if ((filters.desde && !from) || (filters.hasta && !until) || (from && until && from > until)
      || !Number.isInteger(limite) || limite < 1 || limite > 50 || (filters.obras?.length ?? 0) > 50
      || (filters.folio?.length ?? 0) > 80
      || (!!filters.pendiente_operativo && !Object.keys(operationalPendingLabels).includes(filters.pendiente_operativo))
      || Object.entries(trackingStatuses).some(([key, values]) => {
        const status = filters[key as keyof typeof trackingStatuses];
        return status && !(values as readonly string[]).includes(status);
      })) return invalid;
  const folio = normalizeRequisitionFolio(filters.folio);
  const applied = { obras: filters.obras?.length ? [...new Set(filters.obras)].sort() : undefined,
    desde: from, hasta: until, folio, revision: filters.revision, pago: filters.pago, entrega: filters.entrega,
    pendiente_operativo: filters.pendiente_operativo };
  const params = trackingParams(applied).toString();
  const url = origin + trackingPath + (params ? `?${params}` : "");
  const allowed = await getDesarrollosForUser(ctx, actor);
  const projects = new Map(allowed.map(project => [String(project._id), project]));
  const requested = [...new Set(filters.obras)];
  if (requested.some(project => !projects.has(project))) return forbidden;
  const scope = requested.length ? requested.map(id => projects.get(id)!) : allowed;
  // Allow one day on each side of the UTC bounds, then filter by the creation date in Mexico City.
  const lower = from ? Date.parse(from) - 86_400_000 : 0;
  const upper = until ? Date.parse(until) + 2 * 86_400_000 : Number.MAX_SAFE_INTEGER;
  return { allowed: scope, projects, requested, applied, params, url, bounds: { lower, upper } };
}

function matchesTrackingFilters(row: Doc<"requisiciones">, actor: Actor, filters: Filters) {
  if ((actor.role === "contratista" && row.solicitante_id !== actor._id)
      || (filters.revision && row.status_revision !== filters.revision)
      || (filters.pago && row.status !== filters.pago)
      || (filters.entrega && (row.status_entrega || "Pendiente") !== filters.entrega)
      || (filters.folio && normalizeRequisitionFolio(row.folio) !== filters.folio)
      || !matchesOperationalPending(row, filters.pendiente_operativo)) return false;
  if (!filters.desde && !filters.hasta) return true;
  const day = programToday(row.created_at);
  return (!filters.desde || day >= filters.desde) && (!filters.hasta || day <= filters.hasta);
}

async function trackedItem(ctx: QueryCtx, row: Doc<"requisiciones">, project: Doc<"desarrollos">, origin: string, remaining: number) {
  const lines = await ctx.db.query("requisicion_items").withIndex("by_requisicion", q =>
    q.eq("requisicion_id", row._id)).take(remaining + 1);
  const complete = lines.length <= remaining;
  const priced = complete ? lines.filter(line => line.monto !== undefined && Number.isFinite(line.monto)) : [];
  return {
    lines: lines.length,
    item: {
      requisicion_id: row._id, folio: row.folio ?? null, obra: project.nombre, obra_id: project._id,
      fecha_solicitud: row.fecha_solicitud, fecha_entrega: row.fecha_entrega || null,
      revision: row.status_revision ?? null, pago: row.status, entrega: row.status_entrega || "Pendiente",
      subtotal_estimado_mxn: priced.length ? priced.reduce((sum, line) => sum + line.monto!, 0) : null,
      renglones_por_cotizar: complete ? lines.length - priced.length : null,
      url: origin + appRoutes.requisiciones(row.proyecto, { requisicion: row._id }),
    },
  };
}

async function trackingDigest(data: unknown) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",
    new TextEncoder().encode(JSON.stringify(data)))), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function readTrackingPage(ctx: QueryCtx, actor: Actor, filters: Filters,
  { limite = 25, cursor, origin = "" }: { limite?: number; cursor?: string; origin?: string },
) {
  // Exact folio lookups use the normalized and legacy indexes even in a large work history.
  if (normalizeRequisitionFolio(filters.folio)) {
    const result = await readTracking(ctx, actor, filters, { limite, cursor, origin });
    if (result.estado !== "ok" && result.estado !== "sin_resultados") return result;
    const { estado, items, siguiente_cursor, url, filtros_aplicados } = result;
    return { estado, items, siguiente_cursor, url, filtros_aplicados };
  }
  const scope = await trackingScope(ctx, actor, filters, limite, origin);
  if ("estado" in scope) return scope;
  const { allowed, applied, bounds: { lower, upper }, projects, url } = scope;
  const projectIds = allowed.map(project => project._id).sort();
  const key = await trackingDigest([actor._id, actor.role, scope.params, projectIds]);
  let position: string | null = null;
  if (cursor) {
    try {
      if (cursor.length > 4_096) return invalid;
      const [version, digest, next] = JSON.parse(cursor);
      if (version !== 2 || digest !== key || typeof next !== "string" || !next) return invalid;
      const pivot = JSON.parse(next);
      if (!Array.isArray(pivot) || pivot.length !== 3) return invalid;
      const [created, inserted, rowId] = pivot;
      if (!Number.isFinite(created) || !Number.isFinite(inserted) || typeof rowId !== "string"
          || !ctx.db.normalizeId("requisiciones", rowId)) return invalid;
      position = next;
    } catch {
      return invalid;
    }
  }
  const common = { url, filtros_aplicados: applied };
  if (!projectIds.length) return { ...common, estado: "sin_resultados", items: [], siguiente_cursor: null } as const;

  const streams = stream(ctx.db, schema);
  const revision = applied.revision ?? (applied.pendiente_operativo === "revision" ? "Pendiente de revisión" : undefined);
  const pago = applied.pago ?? (applied.pendiente_operativo === "pago" ? "En proceso" : undefined);
  const candidates = projectIds.map(projectId => {
    const base = streams.query("requisiciones");
    if (actor.role === "contratista") return base.withIndex("by_proyecto_solicitante_created", q =>
      q.eq("proyecto", projectId).eq("solicitante_id", actor._id).gte("created_at", lower).lt("created_at", upper)).order("desc");
    if (revision) return base.withIndex("by_proyecto_revision_created", q =>
      q.eq("proyecto", projectId).eq("status_revision", revision).gte("created_at", lower).lt("created_at", upper)).order("desc");
    if (pago) return base.withIndex("by_proyecto_pago_created", q =>
      q.eq("proyecto", projectId).eq("status", pago).gte("created_at", lower).lt("created_at", upper)).order("desc");
    return base.withIndex("by_proyecto_created", q => q.eq("proyecto", projectId).gte("created_at", lower).lt("created_at", upper)).order("desc");
  });
  const { page, isDone, continueCursor } = await mergedStream(candidates, ["created_at", "_creationTime", "_id"])
    .filterWith(async row => matchesTrackingFilters(row, actor, applied))
    .paginate({ numItems: limite, cursor: position, maximumRowsRead: maxPageScan });

  const items = [];
  let remaining = maxItems;
  for (const row of page) {
    const result = await trackedItem(ctx, row, projects.get(row.proyecto)!, origin, remaining);
    remaining = Math.max(0, remaining - result.lines);
    items.push(result.item);
  }
  return { ...common, estado: items.length || !isDone ? "ok" : "sin_resultados", items,
    siguiente_cursor: isDone ? null : JSON.stringify([2, key, continueCursor]) } as const;
}

export async function readTracking(
  ctx: QueryCtx, actor: Actor, filters: Filters,
  { limite = 25, cursor, exportar = false, origin = "" }: { limite?: number; cursor?: string; exportar?: boolean; origin?: string },
) {
  const scope = await trackingScope(ctx, actor, filters, limite, origin);
  if ("estado" in scope) return scope;
  const { allowed, applied, params, url, projects, requested, bounds } = scope;
  let anchor: { date: number; id: string } | undefined;
  if (cursor) {
    if (cursor.length > 4_096) return invalid;
    try {
      const [version, owner, cursorScope, date, id] = JSON.parse(cursor);
      if (version !== 1 || owner !== actor._id || cursorScope !== params || !Number.isFinite(date)
          || typeof id !== "string" || !ctx.db.normalizeId("requisiciones", id)) return invalid;
      anchor = { date, id };
    } catch {
      return invalid;
    }
  }
  const rows: Doc<"requisiciones">[] = [];
  let candidates = 0;
  for (const project of allowed) {
    const batch = await readProjectCandidates(ctx, project._id, actor, filters, bounds, maxCandidates - candidates + 1);
    candidates += batch.length;
    if (candidates > maxCandidates) return { ...tooLarge, url };
    for (const row of batch) {
      if (!matchesTrackingFilters(row, actor, applied)) continue;
      rows.push(row);
      if (rows.length > maxRows) return { ...tooLarge, url };
    }
  }

  rows.sort((a, b) => b.created_at - a.created_at || b._id.localeCompare(a._id));
  const firstAfter = anchor
    ? rows.findIndex(row => row.created_at < anchor.date || (row.created_at === anchor.date && row._id.localeCompare(anchor.id) < 0))
    : 0;
  const start = firstAfter < 0 ? rows.length : firstAfter;
  let lineCount = 0;
  const projected = [];
  const summary = new Map<string, { obra_id: string; obra: string; requisiciones: number; subtotal_estimado_mxn: number | null; renglones_por_cotizar: number }>();
  for (const row of rows) {
    const project = projects.get(row.proyecto)!;
    const { lines, item } = await trackedItem(ctx, row, project, origin, maxItems - lineCount);
    lineCount += lines;
    if (item.renglones_por_cotizar === null) return { ...tooLarge, url };
    const totals = summary.get(project._id) ?? {
      obra_id: project._id, obra: project.nombre, requisiciones: 0, subtotal_estimado_mxn: null, renglones_por_cotizar: 0,
    };
    totals.requisiciones++;
    if (item.subtotal_estimado_mxn !== null) totals.subtotal_estimado_mxn = (totals.subtotal_estimado_mxn ?? 0) + item.subtotal_estimado_mxn;
    totals.renglones_por_cotizar += item.renglones_por_cotizar;
    summary.set(project._id, totals);
    projected.push({ ...item, renglones_por_cotizar: item.renglones_por_cotizar });
  }
  const page = exportar ? projected : projected.slice(start, start + limite);
  const last = !exportar && start + page.length < projected.length ? rows[start + page.length - 1] : undefined;
  return {
    estado: projected.length ? "ok" : "sin_resultados",
    items: page, por_obra: [...summary.values()], total_requisiciones: projected.length,
    siguiente_cursor: last ? JSON.stringify([1, actor._id, params, last.created_at, last._id]) : null,
    url, filtros_aplicados: applied,
    revision_reporte: await trackingDigest([params, projected]),
    ...(exportar ? { fecha_generacion: new Date().toISOString(), obras_consultadas: requested.length ? allowed.map(project => project.nombre) : [] } : {}),
  } as const;
}

export const report = query({
  args: {
    filtros: v.object(trackingFilters), limite: v.optional(v.number()),
    cursor: v.optional(v.string()), exportar: v.optional(v.boolean()),
  },
  handler: async (ctx, { filtros, ...options }) => {
    const identity = await ctx.auth.getUserIdentity();
    const user = identity && await getUserByClerkId(ctx, identity.subject);
    if (!user) return forbidden;
    return readTracking(ctx, withComputedPermissions(user), filtros, options);
  },
});

export const page = query({
  args: { filtros: v.object(trackingFilters), limite: v.optional(v.number()), cursor: v.optional(v.string()) },
  handler: async (ctx, { filtros, ...options }) => {
    const identity = await ctx.auth.getUserIdentity();
    const user = identity && await getUserByClerkId(ctx, identity.subject);
    if (!user) return forbidden;
    try {
      return await readTrackingPage(ctx, withComputedPermissions(user), filtros, options);
    } catch (error) {
      if (error instanceof Error && /InvalidCursor|invalid (pagination )?cursor/i.test(error.message)) return invalid;
      throw error;
    }
  },
});

export const projects = query({
  args: {},
  handler: async ctx => {
    const identity = await ctx.auth.getUserIdentity();
    const user = identity && await getUserByClerkId(ctx, identity.subject);
    if (!user || !hasRoleAccess(withComputedPermissions(user).role, projectModuleRoles.requisiciones)) return [];
    const allowed = await getDesarrollosForUser(ctx, user);
    return allowed.map(({ _id, nombre }) => ({ _id, nombre }));
  },
});
