import { ConvexError, v, type ObjectType } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, type QueryCtx } from "./workspaceServer";
import { canCreateRequisicion, createRequisicionForActor } from "./domains/requisiciones/lifecycleMutations";
import { catalogFields, draftCommand, draftFields } from "./mcpRequisitionInputs";
import { canUserAccessDesarrollo, getUserByClerkId, withComputedPermissions } from "./permissions";
import { appRoutes } from "../src/lib/deepLinks";
import { hasRoleAccess, projectModuleRoles } from "../src/lib/access-roles";
import { programDate, programToday } from "../src/lib/programa-obra-rules";
import { canReadMcpPilot, canWriteMcpPilot } from "../integrations/mcp/lib/pilot-access";
import { mcpWorkspace } from "./workspaceMcp";
import { organizationClaim, workspaceForIdentity, workspaceModeEnabled } from "./workspaceContext";
import { query as rawQuery } from "./_generated/server";

const draftLifetime = 15 * 60_000;
const receiptLifetime = 24 * 60 * 60_000;
export const requisitionWriteScope = "ogc:requisiciones:write";
const forbidden = { estado: "sin_acceso", mensaje: "Esta cuenta no puede crear requisiciones en la obra." };
const invalid = (mensaje: string) => ({ estado: "entrada_invalida", mensaje });
const changed = { estado: "borrador_actualizado", mensaje: "Cambió la información del catálogo. Prepara una nueva vista previa para confirmarla." };
const expired = { estado: "borrador_vencido", mensaje: "La vista previa venció. Prepara una nueva antes de crear la requisición." };
const substituted = { estado: "borrador_sustituido", mensaje: "Se generó una vista previa más reciente. Revísala antes de confirmar." };
const discarded = { estado: "descartado", mensaje: "Vista previa descartada." };
type Actor = ReturnType<typeof withComputedPermissions<Doc<"users">>>;
type DraftForm = ObjectType<typeof draftFields>;
const authFields = { actor: v.string(), orgId: v.optional(v.string()), clientId: v.string(), proofHash: v.string() };

export function enabledFor(actor: string, clientId: string, workspaceId?: string) {
  return process.env.OGC_MCP_ENABLED === "true"
    && process.env.OGC_MCP_REQUISICIONES_WRITE_ENABLED === "true"
    && (Boolean(workspaceId) || canWriteMcpPilot(actor))
    && !!clientId && clientId === process.env.MCP_CLERK_CLIENT_ID;
}

async function writableProject(ctx: QueryCtx, actor: Actor, projectId: string) {
  const id = ctx.db.normalizeId("desarrollos", projectId);
  const project = id && await ctx.db.get(id);
  return project && canCreateRequisicion(actor.role) && canUserAccessDesarrollo(actor, project) ? project : null;
}

function catalogPrice(actor: Actor, project: Doc<"desarrollos">, item: Doc<"partidas">) {
  // The requisition form stores amounts in MXN. A foreign-currency project cannot provide a default price.
  if (!hasRoleAccess(actor.role, projectModuleRoles.presupuesto) || (project.moneda_principal ?? "MXN") !== "MXN"
      || !Number.isFinite(item.precio_unitario) || item.precio_unitario <= 0 || !item.unidad.trim()) return null;
  return item.precio_unitario;
}

const rootName = (p: Doc<"partidas">) => p.partida_nombre || p.nombre;
const normalized = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();

async function budgetRow(ctx: QueryCtx, project: Id<"desarrollos">, key: string, level: number) {
  const id = ctx.db.normalizeId("partidas", key);
  const row = id && await ctx.db.get(id);
  return row && row.proyecto === project && row.nivel === level ? row : null;
}

export async function readCatalog(ctx: QueryCtx, actor: Actor, args: ObjectType<typeof catalogFields>, origin: string) {
  const project = await writableProject(ctx, actor, args.obra_id);
  if (!project) return forbidden;
  const root = args.partida_id ? await budgetRow(ctx, project._id, args.partida_id, 1) : null;
  const family = args.familia_id ? await budgetRow(ctx, project._id, args.familia_id, 2) : null;
  if ((args.partida_id && !root) || (args.familia_id && (!family || !root || rootName(family) !== root.nombre))) {
    return invalid("Selecciona una partida y familia de esta obra.");
  }
  const limit = args.limite ?? 25;
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) return invalid("El tamaño de página debe estar entre 1 y 50.");
  const level = family ? 3 : root ? 2 : 1;
  const rows = ctx.db.query("partidas");
  const candidates = root
    ? await (family
        ? rows.withIndex("by_proyecto_nivel_partida_familia", q => q.eq("proyecto", project._id)
            .eq("nivel", level).eq("partida_nombre", root.nombre).eq("familia", family.familia))
        : rows.withIndex("by_proyecto_nivel_partida_familia", q => q.eq("proyecto", project._id)
            .eq("nivel", level).eq("partida_nombre", root.nombre))).take(2_001)
    : await rows.withIndex("by_proyecto_nivel_nombre", q => q.eq("proyecto", project._id).eq("nivel", level)).take(2_001);
  if (root && candidates.length <= 2_000) {
    const legacy = await ctx.db.query("partidas").withIndex("by_proyecto_nivel_nombre", q =>
      q.eq("proyecto", project._id).eq("nivel", level).eq("nombre", root.nombre))
      .filter(q => q.and(
        q.or(q.eq(q.field("partida_nombre"), undefined), q.eq(q.field("partida_nombre"), "")),
        family ? q.eq(q.field("familia"), family.familia) : true,
      )).take(2_001 - candidates.length);
    candidates.push(...legacy);
  }
  if (candidates.length > 2_000) return { estado: "limite_reporte", mensaje: "El catálogo de esta selección es demasiado amplio. Abre el formulario de requisiciones de OGC.", url: origin + appRoutes.requisiciones(project._id) };
  const search = normalized(args.buscar ?? "");
  const name = (p: Doc<"partidas">) => level === 1 ? p.nombre : level === 2 ? p.familia : p.sub_partida;
  const matching = candidates.filter(p => normalized(name(p)).includes(search))
    .sort((a, b) => name(a).localeCompare(name(b), "es") || a._id.localeCompare(b._id));
  const start = args.cursor ? matching.findIndex(p => p._id === args.cursor) + 1 : 0;
  if (args.cursor && !start) return invalid("Reinicia la búsqueda sin cursor.");
  const page = matching.slice(start, start + limit);
  return {
    estado: page.length ? "ok" : "sin_resultados",
    nivel: level,
    obra: { obra_id: project._id, nombre: project.nombre },
    items: page.map(p => ({
      id: p._id, nombre: name(p), unidad: level === 3 ? p.unidad || null : null,
      ...(level === 3 && hasRoleAccess(actor.role, projectModuleRoles.presupuesto)
        ? { precio_unitario_mxn: catalogPrice(actor, project, p) } : {}),
    })),
    siguiente_cursor: start + page.length < matching.length ? page.at(-1)!._id : null,
    url: origin + appRoutes.requisiciones(project._id),
  };
}

async function resolveDraft(ctx: QueryCtx, actor: Actor, project: Doc<"desarrollos">, form: DraftForm) {
  const delivery = programDate(form.fecha_entrega);
  if (form.fecha_entrega && !delivery) throw new ConvexError("Escribe una fecha de entrega válida.");
  if (!form.items.length || form.items.length > 25 || (form.descripcion?.length ?? 0) > 1_000) {
    throw new ConvexError("Incluye entre 1 y 25 renglones y una descripción de hasta 1,000 caracteres.");
  }
  const items = await Promise.all(form.items.map(async item => {
    const [root, family, leaf] = await Promise.all([
      budgetRow(ctx, project._id, item.partida_id, 1),
      item.familia_id ? budgetRow(ctx, project._id, item.familia_id, 2) : null,
      item.insumo_id ? budgetRow(ctx, project._id, item.insumo_id, 3) : null,
    ]);
    if (!root || (item.familia_id && (!family || rootName(family) !== root.nombre))
        || (item.insumo_id && (!leaf || !family || rootName(leaf) !== root.nombre || leaf.familia !== family.familia))) {
      throw new ConvexError("Selecciona una combinación válida de partida, familia e insumo en esta obra.");
    }
    const description = (leaf ? leaf.sub_partida : item.descripcion)?.trim();
    const unit = (item.unidad ?? leaf?.unidad)?.trim();
    const manual = item.precio_unitario_mxn;
    if (!description || description.length > 300 || !unit || unit.length > 40
        || !Number.isFinite(item.cantidad) || item.cantidad <= 0
        || (manual !== undefined && (!Number.isFinite(manual) || manual < 0))) {
      throw new ConvexError("Cada renglón necesita descripción, unidad y cantidad positiva. El precio es opcional y debe ser positivo o cero.");
    }
    if (leaf && item.descripcion && normalized(item.descripcion) !== normalized(description)) {
      throw new ConvexError("La descripción debe coincidir con el insumo del catálogo. Usa un renglón manual para una descripción diferente.");
    }
    const price = manual ?? (leaf && normalized(unit) === normalized(leaf.unidad) ? catalogPrice(actor, project, leaf) : null);
    const centavos = price === null ? null : Math.round(item.cantidad * price * 100);
    if (centavos !== null && !Number.isSafeInteger(centavos)) throw new ConvexError("El importe del renglón está fuera del rango admitido.");
    return {
      partida_id: root._id, partida: root.nombre, familia: family?.familia ?? "OTRO", sub_partida: description,
      cantidad: item.cantidad, unidad: unit, monto: centavos === null ? null : centavos / 100,
      precio_unitario: price, origen_precio: manual !== undefined ? "chat" : price !== null ? "catalogo" : null,
    };
  }));
  return { obra: project.nombre, tipo: form.tipo, descripcion: form.descripcion?.trim() || null, fecha_entrega: delivery ?? null, moneda: "MXN", items };
}

async function fingerprintFor(preview: Awaited<ReturnType<typeof resolveDraft>>) {
  const text = (value: string | null) => value?.normalize("NFC").replace(/\s+/g, " ").trim();
  const lines = preview.items.map(item => JSON.stringify([
    item.partida_id, text(item.familia), text(item.sub_partida), item.cantidad, text(item.unidad), item.monto,
  ])).sort();
  const payload = JSON.stringify([preview.tipo, preview.fecha_entrega, text(preview.descripcion), lines]);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(payload)));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

function relatedDrafts(ctx: QueryCtx, actor: Id<"users">, clientId: string, project: Id<"desarrollos">, fingerprint: string,
  estado: NonNullable<Doc<"mcp_requisition_drafts">["estado"]>) {
  return ctx.db.query("mcp_requisition_drafts").withIndex("by_fingerprint_estado", q => q.eq("actor", actor)
    .eq("clientId", clientId).eq("projectId", project).eq("fingerprint", fingerprint).eq("estado", estado)).order("desc");
}

function publicDraftState(draft: Doc<"mcp_requisition_drafts">) {
  if (draft.estado === "descartado") return discarded;
  if (draft.estado === "sustituido") return substituted;
  if (!draft.estado || !draft.form || !draft.preview || draft.expiresAt <= Date.now()) return expired;
  if (draft.estado === "repeticion") {
    return { estado: "repeticion_requerida", mensaje: "Ya existe una requisición igual. Puedes preparar otra desde la tarjeta." };
  }
  return { estado: "pendiente_confirmacion", vence: new Date(draft.expiresAt).toISOString() };
}

async function ownedDraft(ctx: QueryCtx, { actor, clientId, borrador_id, proofHash }:
  { actor: string; clientId: string; borrador_id: string; proofHash: string }) {
  const id = ctx.db.normalizeId("mcp_requisition_drafts", borrador_id);
  if (!id) return null;
  const [account, draft] = await Promise.all([getUserByClerkId(ctx, actor), ctx.db.get(id)]);
  if (!account || !draft || draft.actor !== account._id || draft.clientId !== clientId || draft.proofHash !== proofHash) return null;
  return { draft, actor: withComputedPermissions(account) };
}

function createdResult(origin: string, project: Id<"desarrollos">, requisicion: Id<"requisiciones">, folio: string) {
  return { estado: "creada", folio, requisicion_id: requisicion,
    url: origin + appRoutes.requisiciones(project, { requisicion }) } as const;
}

async function storedReceipt(ctx: QueryCtx, draft: Doc<"mcp_requisition_drafts">, origin: string) {
  if (!draft.createdRequisition || !draft.folio) return null;
  const requisicion = await ctx.db.get(draft.createdRequisition);
  return requisicion?.proyecto === draft.projectId
    ? createdResult(origin, draft.projectId, requisicion._id, draft.folio)
    : { estado: "requisicion_eliminada", mensaje: "El folio se generó y la requisición fue eliminada de OGC." } as const;
}

export const receipt = internalQuery({
  args: { ...authFields, borrador_id: v.string(), appOrigin: v.string() },
  handler: async (baseCtx, args) => {
    const noAccess = { estado: "sin_acceso", mensaje: "Esta cuenta no puede consultar este comprobante." } as const;
    if (process.env.OGC_MCP_ENABLED !== "true"
        || !args.clientId || args.clientId !== process.env.MCP_CLERK_CLIENT_ID) return noAccess;
    const access = await mcpWorkspace(baseCtx, args.actor, args.orgId);
    if (!access) return noAccess;
    const { ctx } = access;
    const owned = await ownedDraft(ctx, args);
    if (!owned || !hasRoleAccess(owned.actor.role, projectModuleRoles.requisiciones)) return noAccess;
    const project = await ctx.db.get(owned.draft.projectId);
    if (!project || !canUserAccessDesarrollo(owned.actor, project)) return noAccess;
    const result = await storedReceipt(ctx, owned.draft, args.appOrigin);
    if (result) return result;
    const state = publicDraftState(owned.draft);
    if (["pendiente_confirmacion", "repeticion_requerida"].includes(state.estado)
        && (!enabledFor(args.actor, args.clientId, owned.actor.workspace_id) || !canCreateRequisicion(owned.actor.role))) {
      return { estado: "captura_pausada", mensaje: "Esta vista previa sigue pendiente. Vuelve a consultar cuando se habilite la captura." } as const;
    }
    return state;
  },
});

export const prepare = internalMutation({
  args: { ...authFields, obra_id: v.string(), form: v.object(draftFields), appOrigin: v.string() },
  handler: async (baseCtx, args) => {
    const access = await mcpWorkspace(baseCtx, args.actor, args.orgId);
    if (!access || !enabledFor(args.actor, args.clientId, access.user.workspace_id)) return forbidden;
    const { ctx, user: account } = access;
    const actor = withComputedPermissions(account);
    const project = await writableProject(ctx, actor, args.obra_id);
    if (!project) return forbidden;
    let preview: Awaited<ReturnType<typeof resolveDraft>>;
    try {
      preview = await resolveDraft(ctx, actor, project, args.form);
    } catch (error) {
      if (error instanceof ConvexError) return invalid(String(error.data));
      throw error;
    }
    const now = Date.now();
    const expiresAt = now + draftLifetime;
    const fingerprint = await fingerprintFor(preview);
    const related = (estado: NonNullable<Doc<"mcp_requisition_drafts">["estado"]>) =>
      relatedDrafts(ctx, actor._id, args.clientId, project._id, fingerprint, estado).first();
    const [pending, repeated, confirmed] = await Promise.all([related("pendiente"), related("repeticion"), related("confirmado")]);
    for (const old of [pending, repeated]) {
      if (old?.form && old.expiresAt > now) {
        await ctx.db.patch(old._id, { estado: "sustituido", form: undefined, preview: undefined, previo: undefined });
      }
    }
    const recent = confirmed?.confirmadoAt && now - confirmed.confirmadoAt < draftLifetime && confirmed.createdRequisition && confirmed.folio
      && await ctx.db.get(confirmed.createdRequisition) ? { requisicion_id: confirmed.createdRequisition, folio: confirmed.folio } : undefined;
    const id = await ctx.db.insert("mcp_requisition_drafts", {
      actor: actor._id, clientId: args.clientId, projectId: project._id, proofHash: args.proofHash,
      expiresAt, fingerprint, estado: recent ? "repeticion" : "pendiente",
      previo: recent, form: args.form, preview: JSON.stringify(preview),
    });
    await ctx.scheduler.runAfter(draftLifetime, internal.mcpRequisitions.expire, { id });
    return {
      estado: recent ? "repeticion_requerida" : "pendiente_confirmacion", borrador_id: id, vence: new Date(expiresAt).toISOString(),
      vista_previa: preview, url: args.appOrigin + appRoutes.requisiciones(project._id, { nueva: true }),
      ...(recent ? { folio_previo: recent.folio, url_previa: args.appOrigin + appRoutes.requisiciones(project._id, { requisicion: recent.requisicion_id }) } : {}),
    };
  },
});

export const manageDraft = internalMutation({
  args: { ...authFields, borrador_id: v.string(), appOrigin: v.string(), command: draftCommand },
  handler: async (baseCtx, args) => {
    const access = await mcpWorkspace(baseCtx, args.actor, args.orgId);
    if (!access || !enabledFor(args.actor, args.clientId, access.user.workspace_id)) return forbidden;
    const { ctx } = access;
    const owned = await ownedDraft(ctx, args);
    if (!owned) return forbidden;
    const { draft, actor } = owned;
    const project = await writableProject(ctx, actor, draft.projectId);
    if (!project) return forbidden;
    const existing = await storedReceipt(ctx, draft, args.appOrigin);
    if (existing) return existing;
    const state = publicDraftState(draft);
    if (!draft.form || !draft.preview
        || !["pendiente_confirmacion", "repeticion_requerida"].includes(state.estado)) return state;
    if (args.command === "descartar") {
      await ctx.db.patch(draft._id, { estado: "descartado", form: undefined, preview: undefined, previo: undefined });
      return discarded;
    }
    if ((args.command === "confirmar" && draft.estado !== "pendiente")
        || (args.command === "repetir" && draft.estado !== "repeticion")) return state;
    let preview: Awaited<ReturnType<typeof resolveDraft>>;
    try {
      preview = await resolveDraft(ctx, actor, project, draft.form);
    } catch (error) {
      if (error instanceof ConvexError) return changed;
      throw error;
    }
    if (JSON.stringify(preview) !== draft.preview) return changed;
    if (args.command === "repetir") {
      await ctx.db.patch(draft._id, { estado: "pendiente", previo: undefined });
      return { estado: "pendiente_confirmacion", vence: new Date(draft.expiresAt).toISOString() };
    }
    const requisicion = await createRequisicionForActor(ctx, actor, {
      proyecto: project._id, solicitante_id: actor._id, solicitante_nombre: actor.name,
      tipo: preview.tipo, descripcion: preview.descripcion ?? undefined,
      fecha_solicitud: programToday().split("-").reverse().join("/"), fecha_entrega: preview.fecha_entrega ?? undefined,
      items: preview.items.map(({ partida_id, familia, sub_partida, cantidad, unidad, monto }) =>
        ({ partida_id, familia, sub_partida, cantidad, unidad, monto: monto ?? undefined })),
    }, "mcp");
    const record = await ctx.db.get(requisicion);
    if (!record?.folio) throw new Error("La requisición no tiene folio.");
    await ctx.db.patch(draft._id, {
      estado: "confirmado", confirmadoAt: Date.now(), createdRequisition: requisicion, folio: record.folio,
      form: undefined, preview: undefined, previo: undefined,
    });
    await ctx.scheduler.runAfter(receiptLifetime, internal.mcpRequisitions.expire, { id: draft._id, receipt: true });
    return createdResult(args.appOrigin, project._id, requisicion, record.folio);
  },
});

export const expire = internalMutation({
  args: { id: v.id("mcp_requisition_drafts"), receipt: v.optional(v.boolean()) },
  handler: async (ctx, { id, receipt }) => {
    const draft = await ctx.db.get(id);
    if (!draft) return;
    if (receipt) await ctx.db.delete(id);
    else if (!draft.createdRequisition) {
      await ctx.db.patch(id, { form: undefined, preview: undefined, previo: undefined });
      await ctx.scheduler.runAfter(receiptLifetime, internal.mcpRequisitions.expire, { id, receipt: true });
    }
  },
});

export const settings = rawQuery({
  args: {},
  handler: async ctx => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return { status: "sin_acceso" } as const;
    const orgId = organizationClaim(identity);
    const scope = workspaceModeEnabled() && orgId ? await workspaceForIdentity(ctx.db, identity.subject, orgId) : null;
    if (workspaceModeEnabled() && !scope) return { status: "sin_acceso" } as const;
    if (!scope?.workspaceId && !canReadMcpPilot(identity.subject)) return { status: "sin_acceso" } as const;
    const account = scope?.user ?? await getUserByClerkId(ctx, identity.subject);
    if (!account) return { status: "sin_acceso" } as const;
    const clientId = process.env.MCP_CLERK_CLIENT_ID;
    const url = process.env.MCP_RESOURCE_URL;
    if (!url || !/^https:\/\/[^/?#@]+\/mcp$/.test(url) || !clientId || process.env.OGC_MCP_ENABLED !== "true") {
      return { status: "no_disponible" } as const;
    }
    const canManage = Boolean(scope?.workspaceId && account.role === "admin");
    if (scope?.workspaceId && !scope.workspace.mcp_enabled) return { status: "desactivado", canManage } as const;
    const canCapture = (Boolean(scope?.workspaceId) || canWriteMcpPilot(identity.subject)) && canCreateRequisicion(withComputedPermissions(account).role);
    const estadoCaptura = !canCapture ? "sin_permiso" : enabledFor(identity.subject, clientId, scope?.workspaceId) ? "habilitada" : "pausada";
    return { status: "ok", url, clientId, captura: estadoCaptura === "habilitada", estadoCaptura, canManage } as const;
  },
});
