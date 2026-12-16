import { v } from "convex/values";
import { mcpWorkspace } from "./workspaceMcp";
import { internalQuery, type QueryCtx } from "./workspaceServer";
import type { Doc, Id } from "./_generated/dataModel";
import { canUserAccessDesarrollo, getDesarrollosForUser, withComputedPermissions } from "./permissions";
import { readProjectBudgetMetrics } from "./meticas_presupuesto";
import { isHonorariosPartida } from "./honorariosRules";
import { getPaymentsByDateRangeDef } from "./pagos";
import { hasRoleAccess, projectModuleRoles } from "../src/lib/access-roles";
import { appRoutes } from "../src/lib/deepLinks";
import { DEFAULT_PROGRAM_CALENDAR, programDate, programToday, summarizeProgram } from "../src/lib/programa-obra-rules";
import { catalogFields, trackingFilters } from "./mcpRequisitionInputs";
import { enabledFor, readCatalog } from "./mcpRequisitions";
import { canCreateRequisicion } from "./domains/requisiciones/lifecycleMutations";
import { readTracking, readTrackingPage } from "./requisitionTracking";
import { canWriteMcpPilot } from "../integrations/mcp/lib/pilot-access";

const paging = { limite: v.optional(v.number()), cursor: v.optional(v.string()) };
const obra = { obra_id: v.string() };
export const mcpQueryValidator = v.union(
  v.object({ herramienta: v.literal("verificar_conexion"), clientId: v.string(), captura_anunciada: v.boolean(), captura_autorizada: v.boolean() }),
  v.object({ herramienta: v.literal("listar_obras"), buscar: v.optional(v.string()), ...paging }),
  v.object({ herramienta: v.literal("consultar_presupuesto"), ...obra }),
  v.object({ herramienta: v.literal("listar_partidas"), nivel: v.optional(v.union(v.literal(1), v.literal(2), v.literal(3))), ...obra, ...paging }),
  v.object({ herramienta: v.literal("consultar_avance"), ...obra }),
  v.object({
    herramienta: v.literal("consultar_requisiciones"), ...obra, ...paging,
    folio: v.optional(v.string()), revision: v.optional(v.string()), pago: v.optional(v.string()), entrega: v.optional(v.string()),
  }),
  v.object({ herramienta: v.literal("buscar_insumos_requisicion"), ...catalogFields }),
  v.object({ herramienta: v.literal("seguimiento_requisiciones"), ...trackingFilters, ...paging, incluir_resumen: v.optional(v.boolean()) }),
);

export const mcpRequestValidator = v.object({ actor: v.string(), orgId: v.optional(v.string()), consulta: mcpQueryValidator });
const modules = {
  consultar_presupuesto: "presupuesto",
  listar_partidas: "presupuesto",
  consultar_avance: "programa",
  consultar_requisiciones: "requisiciones",
} as const;
const forbidden = { estado: "sin_acceso", mensaje: "La obra o consulta no está disponible para esta cuenta." } as const;
const invalid = { estado: "entrada_invalida", mensaje: "Revisa los filtros o reinicia la consulta sin cursor." } as const;

function normalizeName(name: string) {
  return name.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
}

function listing<T>(items: T[], cursor: string | null, url: string) {
  return { estado: items.length || cursor ? "ok" : "sin_resultados", items, siguiente_cursor: cursor, url };
}

async function partidaPayments(ctx: QueryCtx, project: Doc<"desarrollos">, page: Doc<"partidas">[]) {
  const automatic = page.length && (project.indirectos_porcentaje !== undefined || project.fee_concepts?.length);
  const totals = automatic ? await getPaymentsByDateRangeDef.handler(ctx, { proyecto_id: project._id }) : null;
  const feesId = project.fee_concepts?.find(concept => concept.concepto === "honorarios")?.partida_id;
  const childrenByFamily = new Map<string, number>();
  const childrenByPartida = new Map<string, number>();
  const familyKey = (root: string, family: string) => JSON.stringify([root, family]);

  // Roll up the same direct payments displayed by Presupuesto, including adjustments from OGC's fee calculation.
  if (totals && page[0]?.nivel !== 3) {
    const descendants = await ctx.db.query("partidas").withIndex("by_proyecto", q => q.eq("proyecto", project._id)).collect();
    for (const child of descendants) {
      if (child.nivel !== 3 || !child.partida_nombre) continue;
      const key = familyKey(child.partida_nombre, child.familia);
      childrenByFamily.set(key, (childrenByFamily.get(key) ?? 0) + (totals.paymentsByPartida[child._id] ?? 0));
    }
    const seen = new Set<string>();
    for (const child of descendants) {
      if (child.nivel !== 2) continue;
      const root = child.partida_nombre || child.nombre;
      const key = familyKey(root, child.familia);
      if (seen.has(key)) continue;
      seen.add(key);
      const amount = (totals.paymentsByPartida[child._id] ?? 0) + (childrenByFamily.get(key) ?? 0);
      childrenByPartida.set(root, (childrenByPartida.get(root) ?? 0) + amount);
    }
  }
  return page.map(item => {
    const fees = item.nivel === 1 && (isHonorariosPartida(item) || item._id === feesId);
    const children = item.nivel === 1 ? childrenByPartida.get(item.nombre)
      : item.nivel === 2 ? childrenByFamily.get(familyKey(item.partida_nombre || item.nombre, item.familia)) : 0;
    const paid = fees ? totals?.honorarios ?? project.honorarios_monto ?? 0
      : totals ? (totals.paymentsByPartida[item._id] ?? 0) + (children ?? 0) : item.pagado;
    const balance = item.presupuesto_aprobado - paid;
    return {
      partida_id: item._id, nombre: item.nombre, partida: item.partida_nombre || null,
      familia: item.familia || null, subpartida: item.sub_partida || null,
      presupuesto_aprobado: item.presupuesto_aprobado, pagado: paid,
      saldo: fees || totals ? balance : item.por_gastar ?? balance,
    };
  });
}

async function readProgress(ctx: QueryCtx, proyecto: Id<"desarrollos">, fecha: string) {
  const [schedules, details, activities, config] = await Promise.all([
    ctx.db.query("programa_obra").withIndex("by_proyecto_partida", q => q.eq("proyecto", proyecto)).collect(),
    ctx.db.query("programa_obra_detalle").withIndex("by_proyecto_partida_familia", q => q.eq("proyecto", proyecto)).collect(),
    ctx.db.query("programa_obra_activities").withIndex("by_proyecto", q => q.eq("proyecto", proyecto)).collect(),
    ctx.db.query("programa_obra_config").withIndex("by_proyecto", q => q.eq("proyecto", proyecto)).unique(),
  ]);
  const summary = summarizeProgram(schedules, details, activities, fecha, config ?? DEFAULT_PROGRAM_CALENDAR);
  const scheduleIds = new Set(summary.schedules.map(({ id }) => id));
  const familyIds = new Set(summary.details.filter(d => scheduleIds.has(d.schedule_id)).map(({ id }) => id));
  if (!familyIds.size) return null;

  const relevantActivities = activities.filter(a => !a.archived && familyIds.has(a.detalle_id));
  const withActivities = new Set(relevantActivities.map(a => a.detalle_id));
  const legacyFamilies = details.filter(d => familyIds.has(d._id) && !withActivities.has(d._id));
  const hasProgress = relevantActivities.length || legacyFamilies.some(d => d.avance_porcentaje !== undefined);
  const hasDates = relevantActivities.some(a => programDate(a.current_start) && programDate(a.current_finish))
    || legacyFamilies.some(d => programDate(d.fecha_inicio) && programDate(d.fecha_fin));
  return {
    real_porcentaje: hasProgress ? summary.overall.progress : null,
    previsto_porcentaje: hasDates ? summary.overall.planned : null,
    provisional: summary.overall.provisional,
  };
}

export const read = internalQuery({
  args: { actor: v.string(), orgId: v.optional(v.string()), consulta: mcpQueryValidator, fechaConsulta: v.string(), appOrigin: v.string(), soloResumen: v.optional(v.boolean()) },
  handler: async (baseCtx, { actor, orgId, consulta, fechaConsulta, appOrigin, soloResumen }) => {
    if (process.env.OGC_MCP_ENABLED !== "true") return forbidden;
    const access = await mcpWorkspace(baseCtx, actor, orgId);
    if (!access) return forbidden;
    const { ctx, user: account } = access;
    const user = withComputedPermissions(account);
    if (consulta.herramienta === "verificar_conexion") {
      if (!consulta.clientId || consulta.clientId !== process.env.MCP_CLERK_CLIENT_ID) return forbidden;
      const activa = consulta.captura_anunciada && enabledFor(actor, consulta.clientId, user.workspace_id);
      const captura = (!user.workspace_id && !canWriteMcpPilot(actor)) || !canCreateRequisicion(user.role) ? "sin_permiso" : !activa ? "pausada"
        : consulta.captura_autorizada ? "autorizada" : "requiere_autorizacion";
      const url = appOrigin + "/configuracion/integraciones/mcp";
      return { estado: "ok", consultas: "autorizadas", captura, url };
    }
    const url = (path: string) => `${appOrigin}${path}`;
    const limit = "limite" in consulta ? consulta.limite ?? 25 : 25;
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) return invalid;

    if (consulta.herramienta === "buscar_insumos_requisicion") {
      return { ...await readCatalog(ctx, user, consulta, appOrigin), fecha_consulta: fechaConsulta };
    }
    if (consulta.herramienta === "seguimiento_requisiciones") {
      const { limite, cursor } = consulta;
      if (soloResumen) {
        const result = await readTracking(ctx, user, consulta, { limite: 1, origin: appOrigin });
        if (!("total_requisiciones" in result)) return result;
        return { estado: "resumen_completo" as const, total_requisiciones: result.total_requisiciones, por_obra: result.por_obra };
      }
      return { ...await readTrackingPage(ctx, user, consulta, { limite, cursor, origin: appOrigin }), fecha_consulta: fechaConsulta };
    }

    if (consulta.herramienta === "listar_obras") {
      const allowedModules = Object.entries(projectModuleRoles)
        .filter(([, access]) => hasRoleAccess(user.role, access)).map(([module]) => module);
      if (!allowedModules.length) return forbidden;
      const search = normalizeName(consulta.buscar ?? "");
      const projects = (await getDesarrollosForUser(ctx, user))
        .filter(project => normalizeName(project.nombre).includes(search))
        .sort((a, b) => a.nombre.localeCompare(b.nombre, "es") || a._id.localeCompare(b._id));
      const start = consulta.cursor ? projects.findIndex(project => project._id === consulta.cursor) + 1 : 0;
      if (consulta.cursor && !start) return invalid;
      const page = projects.slice(start, start + limit);
      const items = page.map(project => ({
        obra_id: project._id, nombre: project.nombre, ubicacion: project.ubicacion ?? null,
        url: url(`/proyecto/${project._id}/${allowedModules[0]}`),
      }));
      return {
        ...listing(items, start + page.length < projects.length ? page.at(-1)!._id : null,
          items[0]?.url ?? appOrigin),
        fecha_consulta: fechaConsulta,
      };
    }

    const module = modules[consulta.herramienta];
    if (!hasRoleAccess(user.role, projectModuleRoles[module])) return forbidden;
    const projectId = ctx.db.normalizeId("desarrollos", consulta.obra_id);
    const project = projectId ? await ctx.db.get(projectId) : null;
    if (!project || !canUserAccessDesarrollo(user, project)) return forbidden;

    const meta = { obra: { obra_id: project._id, nombre: project.nombre }, fecha_consulta: fechaConsulta };
    const currency = project.moneda_principal || "MXN";
    const budgetUrl = url(appRoutes.presupuesto(project._id));

    if (consulta.herramienta === "consultar_presupuesto") {
      const metric = await readProjectBudgetMetrics(ctx, project._id);
      const data = metric ? {
        presupuesto_original: metric.presupuesto_original, presupuesto_aprobado: metric.presupuesto_aprobado,
        gasto_total: metric.gasto_total, por_ejercer: metric.por_gastar,
      } : null;
      return { ...meta, estado: data ? "ok" : "sin_datos", datos: data, moneda: currency, url: budgetUrl };
    }

    if (consulta.herramienta === "listar_partidas") {
      const level = consulta.nivel ?? 1;
      const result = await ctx.db.query("partidas")
        .withIndex("by_proyecto_nivel_nombre", q => q.eq("proyecto", project._id).eq("nivel", level))
        .paginate({ numItems: limit, cursor: consulta.cursor ?? null });
      const items = await partidaPayments(ctx, project, result.page);
      return { ...meta, ...listing(items, result.isDone ? null : result.continueCursor, budgetUrl), nivel: level, moneda: currency };
    }

    if (consulta.herramienta === "consultar_avance") {
      const date = programToday(Date.parse(fechaConsulta));
      const data = await readProgress(ctx, project._id, date);
      return { ...meta, estado: data ? "ok" : "sin_datos", datos: data, fecha_corte: date, url: url(appRoutes.programa(project._id)) };
    }

    const { folio, revision, pago, entrega } = consulta;
    const records = folio
      ? ctx.db.query("requisiciones").withIndex("by_folio", q => q.eq("folio", folio.trim().toUpperCase()))
      : ctx.db.query("requisiciones").withIndex("by_proyecto", q => q.eq("proyecto", project._id));
    const result = await records.filter(q => q.and(
      q.eq(q.field("proyecto"), project._id),
      user.role === "contratista" ? q.eq(q.field("solicitante_id"), user._id) : true,
      revision ? q.eq(q.field("status_revision"), revision) : true,
      pago ? q.eq(q.field("status"), pago) : true,
      entrega === "Pendiente" ? q.or(q.eq(q.field("status_entrega"), entrega), q.eq(q.field("status_entrega"), undefined))
        : entrega ? q.eq(q.field("status_entrega"), entrega) : true,
    )).order("desc").paginate({ numItems: limit, cursor: consulta.cursor ?? null });
    const items = result.page.map(item => ({
      requisicion_id: item._id, folio: item.folio ?? null,
      fecha_solicitud: programDate(item.fecha_solicitud) ?? null, fecha_entrega: programDate(item.fecha_entrega) ?? null,
      revision: item.status_revision ?? null, pago: item.status, entrega: item.status_entrega || "Pendiente",
      url: url(appRoutes.requisiciones(project._id, { requisicion: item._id })),
    }));
    return { ...meta, ...listing(items, result.isDone ? null : result.continueCursor, url(appRoutes.requisiciones(project._id))) };
  },
});
