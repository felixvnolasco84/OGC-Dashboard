import { currentFeeConcepts } from "../../feeConceptRules";
import { getBudgetIndirectos } from "../../indirectosBudget";
import { calculatePresupuestoMetrics } from "../../presupuestoRules";
import { v } from "convex/values";
import { checkDesarrolloAccess, getUserDesarrollos } from "../../permissions";
import { queryDef, queryHandler } from "../endpointDef";
import {
  OGC_STRUCTURE_COST_GROUPS,
  getMonthlyStructureTotal,
  getOgcFormulaTotals,
  getPnlLocationScope,
  getWipFormulaTotals,
  loadProjectPaymentRecords,
  mergeMonthlySummaries,
  normalizeExchangeRates,
  normalizePnlPeriod,
  pnlQueryArgs,
  summarizeOgcMovements,
  type MonthlyOgcMovementSummary,
  type PnlPeriod,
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
    
    const proyectosWithMetrics = await Promise.all(
        proyectos.map(async (proyecto) => {
            // Get metrics for this project
            const metrics = await ctx.db
                .query("meticas_presupuesto")
                .withIndex("by_proyecto", (q) => q.eq("proyecto", proyecto._id))
                .first();
            
            const presupuestoAprobado = metrics?.presupuesto_aprobado || 0;
            let gastoTotal = metrics?.gasto_total || 0;
            if ((proyecto.indirectos_porcentaje !== undefined || proyecto.fee_concepts?.length)) {
                const roots = await ctx.db.query("partidas").withIndex("by_proyecto_nivel_nombre", q => q.eq("proyecto", proyecto._id)).collect();
                gastoTotal = calculatePresupuestoMetrics(roots, proyecto.honorarios_monto, await getBudgetIndirectos(ctx, proyecto, { partidas: roots })).gasto_total;
            }
            
            return {
                ...proyecto,
                presupuesto_original: metrics?.presupuesto_original || 0,
                presupuesto_aprobado: presupuestoAprobado,
                pagado: gastoTotal,
                avance: presupuestoAprobado > 0 
                    ? Math.round((gastoTotal / presupuestoAprobado) * 100)
                    : 0,
            };
        })
    );
    
    return proyectosWithMetrics;
});

// Aggregated P&L metrics using the formulas from the OGC monthly P&L reference.
export const getPnlSummaryDef = queryDef({
    args: pnlQueryArgs,
    handler: async (ctx, args) => {
    const { projects: proyectos, ogcMovements } = await getPnlLocationScope(ctx, args.locationKey);
    const now = new Date();
    const period = normalizePnlPeriod(args);
    const rates = normalizeExchangeRates(args);
    const allMovementSummary = summarizeOgcMovements(ogcMovements, period, rates);
    const companyOnlyMovementSummary = summarizeOgcMovements(ogcMovements.filter((movement) => !movement.proyecto), period, rates);

    const projects = await Promise.all(
        proyectos.map(async (proyecto) => {
            const totals = await getOgcFormulaTotals(
                ctx,
                proyecto,
                period,
                rates,
                ogcMovements.filter((movement) => movement.proyecto === proyecto._id)
            );
            return {
                id: proyecto._id,
                nombre: proyecto.nombre,
                status: proyecto.status,
                ...totals,
            };
        })
    );

    const totals = projects.reduce(
        (acc, project) => {
            acc.honorarios += project.honorarios;
            acc.indirectos += project.indirectos;
            acc.indirectosLegacyCosto += project.indirectosLegacyCosto;
            acc.costosRealesIndirectos += project.costosRealesIndirectos;
            acc.saldoIndirectos += project.saldoIndirectos;
            acc.ingresosOgc += project.ingresosOgc;
            acc.costosDirectosObra += project.costosDirectosObra;
            acc.costosEstructuraOgc += project.costosEstructuraOgc;
            acc.costosEstructuraMasIndirectos += project.costosEstructuraMasIndirectos;
            acc.margenBruto += project.margenBruto;
            acc.ebitda += project.ebitda;
            project.structureBreakdown.forEach((item) => {
                acc.structureBreakdown[item.key] = (acc.structureBreakdown[item.key] || 0) + item.amount;
            });
            mergeMonthlySummaries(acc.monthlyOgcMovements, project.monthlyOgcMovements);
            return acc;
        },
        {
            honorarios: 0,
            indirectos: 0,
            indirectosLegacyCosto: 0,
            costosRealesIndirectos: 0,
            saldoIndirectos: 0,
            ingresosOgc: 0,
            costosDirectosObra: 0,
            costosEstructuraOgc: 0,
            costosEstructuraMasIndirectos: 0,
            margenBruto: 0,
            ebitda: 0,
            structureBreakdown: {} as Record<string, number>,
            monthlyOgcMovements: {} as Record<string, MonthlyOgcMovementSummary>,
        }
    );

    totals.indirectos += companyOnlyMovementSummary.indirectos;
    totals.indirectosLegacyCosto += companyOnlyMovementSummary.indirectosLegacyCosto;
    totals.costosRealesIndirectos += companyOnlyMovementSummary.structureBreakdown.indirectos_reales || 0;
    totals.saldoIndirectos -= companyOnlyMovementSummary.structureBreakdown.indirectos_reales || 0;
    totals.ingresosOgc += companyOnlyMovementSummary.indirectos;
    totals.costosEstructuraOgc += companyOnlyMovementSummary.costosEstructura;
    totals.costosEstructuraMasIndirectos += companyOnlyMovementSummary.costosEstructura + companyOnlyMovementSummary.indirectosLegacyCosto;
    totals.margenBruto +=
        companyOnlyMovementSummary.indirectos -
        companyOnlyMovementSummary.costosEstructura;
    totals.ebitda -= companyOnlyMovementSummary.costosEstructura;
    Object.entries(companyOnlyMovementSummary.structureBreakdown).forEach(([key, amount]) => {
        totals.structureBreakdown[key] = (totals.structureBreakdown[key] || 0) + amount;
    });
    mergeMonthlySummaries(totals.monthlyOgcMovements, companyOnlyMovementSummary.monthly);

    return {
        projects,
        totals: {
            ...totals,
            structureBreakdown: OGC_STRUCTURE_COST_GROUPS.map((group) => ({
                key: group.key,
                label: group.label,
                amount: totals.structureBreakdown[group.key] || 0,
            })),
            hasOgcIncomeMovements: allMovementSummary.hasIncomeMovements,
            hasOgcStructureMovements: allMovementSummary.hasStructureMovements,
            informativeBreakdown: allMovementSummary.informativeBreakdown,
            estructuraPercent: totals.ingresosOgc > 0 ? totals.costosEstructuraOgc / totals.ingresosOgc : 0,
            ebitdaMargin: totals.ingresosOgc > 0 ? totals.ebitda / totals.ingresosOgc : 0,
            margenBrutoPercent: totals.ingresosOgc > 0 ? totals.margenBruto / totals.ingresosOgc : 0,
            activeProjects: projects.filter((project) => project.status !== "Cancelado").length,
        },
        monthlyOgcMovements: totals.monthlyOgcMovements,
        structureGroups: OGC_STRUCTURE_COST_GROUPS.map(({ key, label }) => ({ key, label })),
        period: {
            year: period.year,
            cutoffMonth: period.cutoffMonth,
            start: period.start.getTime(),
            end: period.end.getTime(),
            currentMonthKey: period.currentMonthKey,
        },
        currency: {
            display: "MXN",
            rates,
        },
        formulas: {
            ingresosOgc: "honorarios + indirectos",
            estructura: "total costos estructura OGC",
            estructuraPercent: "estructura / ingresos OGC",
            margenBruto: "ingresos OGC - costos directos por obra - estructura OGC",
            margenBrutoPercent: "margen bruto / ingresos OGC",
            ebitda: "ingresos OGC - costos reales OGC - costo histórico de indirectos",
            ebitdaMargin: "EBITDA / ingresos OGC",
        },
        generatedAt: now.getTime(),
    };
    },
});

// Aggregated profitability data for the P&L Project profitability tab.
export const getProfitabilitySummaryDef = queryDef({
    args: pnlQueryArgs,
    handler: async (ctx, args) => {
    const { projects: proyectos, ogcMovements } = await getPnlLocationScope(ctx, args.locationKey);
    const now = new Date();
    // Project profitability compares the complete project history through the
    // selected cutoff. The monthly P&L keeps its January-to-cutoff scope.
    const period: PnlPeriod = { ...normalizePnlPeriod(args), accumulated: true };
    const rates = normalizeExchangeRates(args);
    const allMovementSummary = summarizeOgcMovements(ogcMovements, period, rates);
    const companyOnlyMovementSummary = summarizeOgcMovements(ogcMovements.filter(movement => !movement.proyecto), period, rates);

    const projects = await Promise.all(
        proyectos.map(async (proyecto) => {
            const projectOgcMovements = ogcMovements.filter((movement) => movement.proyecto === proyecto._id);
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
        })
    );

    const totals = projects.reduce(
        (acc, project) => {
            if (project.status !== "Cancelado") {
                acc.wip.presupuesto += project.wip.presupuesto;
                acc.wip.costoReal += project.wip.costoReal;
                acc.wip.pagado += project.wip.pagado;
                acc.wip.saldo += project.wip.saldo;
            }
            acc.ingresosOgc += project.ingresosOgc;
            acc.costosOgc += project.costosOgc;
            acc.honorarios += project.honorarios;
            acc.indirectos += project.indirectos;
            acc.indirectosLegacyCosto += project.indirectosLegacyCosto;
            acc.costosRealesIndirectos += project.costosRealesIndirectos;
            acc.saldoIndirectos += project.saldoIndirectos;
            acc.costosEstructuraOgc += project.costosEstructuraOgc;
            acc.costosEstructuraMasIndirectos += project.costosEstructuraMasIndirectos;
            acc.ebitda += project.ebitda;
            acc.margen += project.margen;
            acc.currentMonthIngresos += project.currentMonthIngresos;
            acc.currentMonthCostos += project.currentMonthCostos;
            acc.currentMonthMargen += project.currentMonthMargen;
            project.structureBreakdown.forEach((item) => {
                acc.structureBreakdown[item.key] = (acc.structureBreakdown[item.key] || 0) + item.amount;
            });
            mergeMonthlySummaries(acc.monthlyOgcMovements, project.monthlyOgcMovements);
            return acc;
        },
        {
            honorarios: 0,
            indirectos: 0,
            indirectosLegacyCosto: 0,
            costosRealesIndirectos: 0,
            saldoIndirectos: 0,
            ingresosOgc: 0,
            costosOgc: 0,
            costosEstructuraOgc: 0,
            costosEstructuraMasIndirectos: 0,
            ebitda: 0,
            margen: 0,
            currentMonthIngresos: 0,
            currentMonthCostos: 0,
            currentMonthMargen: 0,
            structureBreakdown: {} as Record<string, number>,
            monthlyOgcMovements: {} as Record<string, MonthlyOgcMovementSummary>,
            wip: {
                presupuesto: 0,
                costoReal: 0,
                pagado: 0,
                saldo: 0,
            },
        }
    );

    // Corporate structure has no project to contribute it during the reduction.
    // Include it once in consolidated costs and show it separately from projects.
    const unassignedOgc = {
        ingresosOgc: companyOnlyMovementSummary.indirectos,
        costosOgc: companyOnlyMovementSummary.costosEstructura + companyOnlyMovementSummary.indirectosLegacyCosto,
        margen: 0 - companyOnlyMovementSummary.costosEstructura,
    };
    totals.indirectos += companyOnlyMovementSummary.indirectos;
    totals.indirectosLegacyCosto += companyOnlyMovementSummary.indirectosLegacyCosto;
    totals.costosRealesIndirectos += companyOnlyMovementSummary.structureBreakdown.indirectos_reales || 0;
    totals.saldoIndirectos -= companyOnlyMovementSummary.structureBreakdown.indirectos_reales || 0;
    totals.ingresosOgc += unassignedOgc.ingresosOgc;
    totals.costosOgc += unassignedOgc.costosOgc;
    totals.costosEstructuraOgc += companyOnlyMovementSummary.costosEstructura;
    totals.costosEstructuraMasIndirectos += unassignedOgc.costosOgc;
    totals.ebitda += unassignedOgc.margen;
    totals.margen += unassignedOgc.margen;
    const currentMonth = companyOnlyMovementSummary.monthly[period.currentMonthKey];
    const currentMonthIngresos = currentMonth?.indirectos || 0;
    const currentMonthCostos = (currentMonth?.indirectosLegacyCosto || 0) + getMonthlyStructureTotal(currentMonth);
    totals.currentMonthIngresos += currentMonthIngresos;
    totals.currentMonthCostos += currentMonthCostos;
    totals.currentMonthMargen += currentMonthIngresos - currentMonthCostos;
    Object.entries(companyOnlyMovementSummary.structureBreakdown).forEach(([key, amount]) => {
        totals.structureBreakdown[key] = (totals.structureBreakdown[key] || 0) + amount;
    });
    mergeMonthlySummaries(totals.monthlyOgcMovements, companyOnlyMovementSummary.monthly);

    return {
        projects,
        unassignedOgc,
        totals: {
            ...totals,
            structureBreakdown: OGC_STRUCTURE_COST_GROUPS.map((group) => ({
                key: group.key,
                label: group.label,
                amount: totals.structureBreakdown[group.key] || 0,
            })),
            hasOgcIncomeMovements: allMovementSummary.hasIncomeMovements,
            hasOgcStructureMovements: allMovementSummary.hasStructureMovements,
            margenPercent: totals.ingresosOgc > 0 ? totals.margen / totals.ingresosOgc : 0,
            ebitdaMargin: totals.ingresosOgc > 0 ? totals.ebitda / totals.ingresosOgc : 0,
            currentMonthMargenPercent:
                totals.currentMonthIngresos > 0 ? totals.currentMonthMargen / totals.currentMonthIngresos : 0,
            activeProjects: projects.filter((project) => project.status !== "Cancelado").length,
            wip: {
                ...totals.wip,
                ejecutadoPercent: totals.wip.presupuesto > 0 ? totals.wip.costoReal / totals.wip.presupuesto : 0,
                backlogPendiente: Math.max(totals.wip.presupuesto - totals.wip.pagado, 0),
            },
        },
        period: {
            year: period.year,
            cutoffMonth: period.cutoffMonth,
            start: null,
            end: period.end.getTime(),
            currentMonthKey: period.currentMonthKey,
            accumulated: true,
        },
        currency: {
            display: "MXN",
            rates,
        },
        generatedAt: now.getTime(),
    };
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
        const partidas = await ctx.db.query("partidas").withIndex("by_proyecto_nivel_nombre", q => q.eq("proyecto", args.id)).collect();
        return { ...project, fee_concepts: currentFeeConcepts(project.fee_concepts, partidas) };
    },
});
