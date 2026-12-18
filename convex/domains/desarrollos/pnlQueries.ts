import { currentFeeConcepts } from "../../feeConceptRules";
import { v } from "convex/values";
import type { Doc } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";
import { buildPnlSummary, buildProfitabilitySummary, type PnlProjectSummary, type PnlSummaryScope } from "./pnlSummary";
import { checkDesarrolloAccess, getUserDesarrollos } from "../../permissions";
import { mapReadBatches } from "../../queryReads";
import { queryDef, queryHandler } from "../endpointDef";
import {
  getAccessibleOgcMovements,
  getPnlLocationProjects,
  getMonthlyStructureTotal,
  getOgcFormulaTotals,
  getPnlLocationScope,
  getWipFormulaTotals,
  loadProjectPaymentRecords,
  normalizeExchangeRates,
  normalizePnlPeriod,
  pnlQueryArgs,
  summarizeOgcMovements,
  type PnlPeriod,
  type ExchangeRates,
  type OgcMovement,
} from "./pnlHelpers";

// Get all projects (filtered by user permissions)
export const getAllHandler = queryHandler(async (ctx) => {
    // If not authenticated, return all (for backward compatibility during migration)
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
        return await ctx.db.query("desarrollos").collect();
    }

    // Return only desarrollos the user has access to
    return await getUserDesarrollos(ctx);
});

// Get all projects with their metrics
export const getAllWithMetricsHandler = queryHandler(async (ctx) => {
    const proyectos = await getUserDesarrollos(ctx);
    const metricsByProject = await mapReadBatches(proyectos, (proyecto) =>
        ctx.db
            .query("meticas_presupuesto")
            .withIndex("by_proyecto", (q) => q.eq("proyecto", proyecto._id))
            .first()
    );

    return proyectos.map((proyecto, index) => {
        const metrics = metricsByProject[index];
        const presupuestoAprobado = metrics?.presupuesto_aprobado || 0;
        const gastoTotal = metrics?.gasto_total || 0;

        return {
            ...proyecto,
            presupuesto_original: metrics?.presupuesto_original || 0,
            presupuesto_aprobado: presupuestoAprobado,
            pagado: gastoTotal,
            avance: presupuestoAprobado > 0
                ? Math.round((gastoTotal / presupuestoAprobado) * 100)
                : 0,
        };
    });
});

const summarizePnlScope = (
    proyectos: Doc<"desarrollos">[],
    ogcMovements: OgcMovement[],
    period: PnlPeriod,
    rates: ExchangeRates,
): PnlSummaryScope => ({
    projectIds: proyectos.map(project => project._id),
    allMovementSummary: summarizeOgcMovements(ogcMovements, period, rates),
    companyOnlyMovementSummary: summarizeOgcMovements(ogcMovements.filter(movement => !movement.proyecto), period, rates),
    period: { year: period.year, cutoffMonth: period.cutoffMonth, start: period.start.getTime(), end: period.end.getTime(), currentMonthKey: period.currentMonthKey },
    currency: { display: "MXN", rates },
    generatedAt: Date.now(),
});

const summarizePnlProject = async (
    ctx: QueryCtx,
    proyecto: Doc<"desarrollos">,
    period: PnlPeriod,
    rates: ExchangeRates,
    movements: OgcMovement[],
): Promise<PnlProjectSummary> => ({
    id: proyecto._id,
    nombre: proyecto.nombre,
    status: proyecto.status,
    ...await getOgcFormulaTotals(ctx, proyecto, period, rates, movements),
});

// Consolidated API for callers that need an entire report in one transaction.
export const getPnlSummaryDef = queryDef({
    args: pnlQueryArgs,
    handler: async (ctx, args) => {
        const { projects: proyectos, ogcMovements } = await getPnlLocationScope(ctx, args.locationKey);
        const period = normalizePnlPeriod(args);
        const rates = normalizeExchangeRates(args);
        const scope = summarizePnlScope(proyectos, ogcMovements, period, rates);
        const projects = await Promise.all(proyectos.map(proyecto => summarizePnlProject(
            ctx, proyecto, period, rates, ogcMovements.filter(movement => movement.proyecto === proyecto._id),
        )));
        return buildPnlSummary(scope, projects);
    },
});

// The monthly dashboard subscribes to the scope and each project's financial
// summary independently so the portfolio does not share a single execution limit.
export const getPnlSummaryScopeDef = queryDef({
    args: { ...pnlQueryArgs, accumulated: v.optional(v.boolean()) },
    handler: async (ctx, args) => {
        const { projects, ogcMovements } = await getPnlLocationScope(ctx, args.locationKey);
        return summarizePnlScope(projects, ogcMovements, { ...normalizePnlPeriod(args), accumulated: args.accumulated }, normalizeExchangeRates(args));
    },
});

export const getPnlProjectSummaryDef = queryDef({
    args: { ...pnlQueryArgs, projectId: v.id("desarrollos") },
    handler: async (ctx, args) => {
        const { projects } = await getPnlLocationProjects(ctx, args.locationKey);
        const proyecto = projects.find(project => project._id === args.projectId);
        if (!proyecto) return null;
        const movements = await getAccessibleOgcMovements(ctx, [proyecto], true);
        return summarizePnlProject(ctx, proyecto, normalizePnlPeriod(args), normalizeExchangeRates(args), movements);
    },
});

export const summarizeProfitabilityProject = async (
    ctx: QueryCtx,
    proyecto: Doc<"desarrollos">,
    period: PnlPeriod,
    rates: ExchangeRates,
    projectOgcMovements: OgcMovement[],
) => {
    const records = await loadProjectPaymentRecords(
        ctx, proyecto, period,
        proyecto.indirectos_porcentaje !== undefined || Boolean(proyecto.fee_concepts?.length),
    );
    const formulaTotals = await getOgcFormulaTotals(
        ctx,
        proyecto,
        period,
        rates,
        projectOgcMovements,
        records,
    );
    const wip = await getWipFormulaTotals(ctx, proyecto, formulaTotals, period, rates, projectOgcMovements, records);
    const ingresosOgc = formulaTotals.ingresosOgc;
    // Compare charged income against actual assigned OGC costs and the
    // legacy indirect cost, without treating automatic charges as expenses.
    const costosOgc = formulaTotals.costosEstructuraMasIndirectos;
    const margen = ingresosOgc - costosOgc;
    const currentMonthSummary = formulaTotals.monthlyOgcMovements[period.currentMonthKey];
    const currentMonthIngresos = (currentMonthSummary?.honorarios || 0) + (currentMonthSummary?.indirectos || 0);
    const currentMonthCostos = (currentMonthSummary?.indirectosLegacyCosto || 0) + getMonthlyStructureTotal(currentMonthSummary);

    return {
        id: proyecto._id,
        nombre: proyecto.nombre,
        status: proyecto.status,
        honorarios: formulaTotals.honorarios,
        indirectos: formulaTotals.indirectos,
        indirectosLegacyCosto: formulaTotals.indirectosLegacyCosto,
        costosRealesIndirectos: formulaTotals.costosRealesIndirectos,
        saldoIndirectos: formulaTotals.saldoIndirectos,
        ingresosOgc,
        costosOgc,
        costosEstructuraOgc: formulaTotals.costosEstructuraOgc,
        costosEstructuraMasIndirectos: formulaTotals.costosEstructuraMasIndirectos,
        structureBreakdown: formulaTotals.structureBreakdown,
        ebitda: formulaTotals.ebitda,
        ebitdaMargin: formulaTotals.ebitdaMargin,
        margen,
        margenPercent: ingresosOgc > 0 ? margen / ingresosOgc : 0,
        monthlyOgcMovements: formulaTotals.monthlyOgcMovements,
        currentMonthIngresos,
        currentMonthCostos,
        currentMonthMargen: currentMonthIngresos - currentMonthCostos,
        currentMonthMargenPercent:
            currentMonthIngresos > 0 ? (currentMonthIngresos - currentMonthCostos) / currentMonthIngresos : 0,
        wip,
    };
};

// Project profitability compares the complete history through the cutoff.
export const getProfitabilitySummaryDef = queryDef({
    args: pnlQueryArgs,
    handler: async (ctx, args) => {
        const { projects: proyectos, ogcMovements } = await getPnlLocationScope(ctx, args.locationKey);
        const period: PnlPeriod = { ...normalizePnlPeriod(args), accumulated: true };
        const rates = normalizeExchangeRates(args);
        const scope = summarizePnlScope(proyectos, ogcMovements, period, rates);
        const projects = await Promise.all(proyectos.map(proyecto => summarizeProfitabilityProject(
            ctx, proyecto, period, rates, ogcMovements.filter(movement => movement.proyecto === proyecto._id),
        )));
        return buildProfitabilitySummary(scope, projects);
    },
});

export const getProfitabilityProjectSummaryDef = queryDef({
    args: { ...pnlQueryArgs, projectId: v.id("desarrollos") },
    handler: async (ctx, args) => {
        const { projects } = await getPnlLocationProjects(ctx, args.locationKey);
        const proyecto = projects.find(project => project._id === args.projectId);
        if (!proyecto) return null;
        const movements = await getAccessibleOgcMovements(ctx, [proyecto], true);
        return summarizeProfitabilityProject(ctx, proyecto, { ...normalizePnlPeriod(args), accumulated: true }, normalizeExchangeRates(args), movements);
    },
});

// Get project by ID
export const getByIdDef = queryDef({
    args: {
        id: v.id("desarrollos"),
    },
    handler: async (ctx, args) => {
        const hasAccess = await checkDesarrolloAccess(ctx, args.id);
        if (!hasAccess) {
            return null;
        }

        const project = await ctx.db.get(args.id);
        if (!project?.fee_concepts?.length) return project;
        // Fee percentages are derived from root budget totals and exclusions.
        const partidas = await ctx.db.query("partidas").withIndex("by_nivel_proyecto", q => q.eq("nivel", 1).eq("proyecto", args.id)).collect();
        return { ...project, fee_concepts: currentFeeConcepts(project.fee_concepts, partidas) };
    },
});
