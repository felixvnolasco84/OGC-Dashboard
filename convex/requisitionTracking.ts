import { v, type ObjectType } from "convex/values";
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

const maxCandidates = 2_000;
const maxRows = 500;
const maxItems = 2_500;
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

export async function readTracking(
  ctx: QueryCtx, actor: Actor, filters: Filters,
  { limite = 25, cursor, exportar = false, origin = "" }: { limite?: number; cursor?: string; exportar?: boolean; origin?: string },
) {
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
  const applied = { ...filters, obras: filters.obras?.length ? [...new Set(filters.obras)].sort() : undefined, desde: from, hasta: until, folio };
  const params = trackingParams(applied).toString();
  const url = origin + trackingPath + (params ? `?${params}` : "");
  let anchor: { date: number; id: string } | undefined;
  if (cursor) {
    if (cursor.length > 4_096) return invalid;
    try {
      const [version, owner, scope, date, id] = JSON.parse(cursor);
      if (version !== 1 || owner !== actor._id || scope !== params || !Number.isFinite(date)
          || typeof id !== "string" || !ctx.db.normalizeId("requisiciones", id)) return invalid;
      anchor = { date, id };
    } catch {
      return invalid;
    }
  }

  const allowed = await getDesarrollosForUser(ctx, actor);
  const projects = new Map(allowed.map(project => [String(project._id), project]));
  const requested = [...new Set(filters.obras)];
  if (requested.some(project => !projects.has(project))) return forbidden;
  const scope = requested.length ? requested.map(id => projects.get(id)!) : allowed;
  const rows: Doc<"requisiciones">[] = [];
  let candidates = 0;
  // Allow one day on each side of the UTC bounds, then filter by the creation date in Mexico City.
  const lower = from ? Date.parse(from) - 86_400_000 : 0;
  const upper = until ? Date.parse(until) + 2 * 86_400_000 : Number.MAX_SAFE_INTEGER;
  for (const project of scope) {
    const batch = await readProjectCandidates(ctx, project._id, actor, filters, { lower, upper }, maxCandidates - candidates + 1);
    candidates += batch.length;
    if (candidates > maxCandidates) return { ...tooLarge, url };
    for (const row of batch) {
      if ((actor.role === "contratista" && row.solicitante_id !== actor._id)
          || (filters.revision && row.status_revision !== filters.revision)
          || (filters.pago && row.status !== filters.pago)
          || (filters.entrega && (row.status_entrega || "Pendiente") !== filters.entrega)
          || (folio && normalizeRequisitionFolio(row.folio) !== folio)
          || !matchesOperationalPending(row, filters.pendiente_operativo)) continue;
      if (from || until) {
        const day = programToday(row.created_at);
        if ((from && day < from) || (until && day > until)) continue;
      }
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
    const lines = await ctx.db.query("requisicion_items").withIndex("by_requisicion", q =>
      q.eq("requisicion_id", row._id)).take(maxItems - lineCount + 1);
    lineCount += lines.length;
    if (lineCount > maxItems) return { ...tooLarge, url };
    const priced = lines.filter(line => line.monto !== undefined && Number.isFinite(line.monto));
    const subtotal = priced.reduce((sum, line) => sum + line.monto!, 0);
    const missing = lines.length - priced.length;
    const project = projects.get(row.proyecto)!;
    const totals = summary.get(project._id) ?? {
      obra_id: project._id, obra: project.nombre, requisiciones: 0, subtotal_estimado_mxn: null, renglones_por_cotizar: 0,
    };
    totals.requisiciones++;
    if (priced.length) totals.subtotal_estimado_mxn = (totals.subtotal_estimado_mxn ?? 0) + subtotal;
    totals.renglones_por_cotizar += missing;
    summary.set(project._id, totals);
    projected.push({
      requisicion_id: row._id, folio: row.folio ?? null, obra: project.nombre, obra_id: project._id,
      fecha_solicitud: row.fecha_solicitud, fecha_entrega: row.fecha_entrega || null,
      revision: row.status_revision ?? null, pago: row.status, entrega: row.status_entrega || "Pendiente",
      subtotal_estimado_mxn: priced.length ? subtotal : null, renglones_por_cotizar: missing,
      url: origin + appRoutes.requisiciones(row.proyecto, { requisicion: row._id }),
    });
  }
  const page = exportar ? projected : projected.slice(start, start + limite);
  const last = !exportar && start + page.length < projected.length ? rows[start + page.length - 1] : undefined;
  return {
    estado: projected.length ? "ok" : "sin_resultados",
    items: page, por_obra: [...summary.values()], total_requisiciones: projected.length,
    siguiente_cursor: last ? JSON.stringify([1, actor._id, params, last.created_at, last._id]) : null,
    url, filtros_aplicados: applied,
    revision_reporte: Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",
      new TextEncoder().encode(JSON.stringify([params, projected])))), byte => byte.toString(16).padStart(2, "0")).join(""),
    ...(exportar ? { fecha_generacion: new Date().toISOString(), obras_consultadas: requested.length ? scope.map(project => project.nombre) : [] } : {}),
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
