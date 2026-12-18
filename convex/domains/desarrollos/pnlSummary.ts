import type { summarizeProfitabilityProject } from "./pnlQueries";
import type { Doc, Id } from "../../_generated/dataModel";
import type { getOgcFormulaTotals, summarizeOgcMovements, ExchangeRates } from "./pnlHelpers";

export const OGC_STRUCTURE_COST_GROUPS = [
    { key: "indirectos_reales", label: "COSTOS REALES DE INDIRECTOS", labels: ["indirectos", "indirecto"] },
    { key: "nomina", label: "NOMINA", labels: ["nomina", "residente", "residentes", "sueldos"] },
    { key: "cargas_sociales", label: "CARGAS SOCIALES ADMN (IMSS, ISN, INFONAVIT)", labels: ["impuestos", "imss", "isn", "infonavit", "cargas sociales"] },
    { key: "transporte", label: "TRANSPORTE", labels: ["transporte"] },
    { key: "renta", label: "RENTA", labels: ["renta"] },
    { key: "otros", label: "OTROS", labels: ["otros", "administracion", "administrativo"] },
];

export type MonthlyOgcMovementSummary = {
    honorarios: number;
    indirectos: number;
    indirectosLegacyCosto: number;
    costosDirectosObra: number;
    baseHonorarios: number;
    baseIndirectos: number;
    indirectosAutomaticos: number;
    structureBreakdown: Record<string, number>;
    informativeBreakdown: { siroc: number; ivaRetenciones: number };
};

export const emptyStructureBreakdownMap = () => {
    return OGC_STRUCTURE_COST_GROUPS.reduce((acc, group) => {
        acc[group.key] = 0;
        return acc;
    }, {} as Record<string, number>);
};

export const createEmptyMonthlySummary = (): MonthlyOgcMovementSummary => ({
    honorarios: 0,
    indirectos: 0,
    indirectosLegacyCosto: 0,
    costosDirectosObra: 0,
    baseHonorarios: 0,
    baseIndirectos: 0,
    indirectosAutomaticos: 0,
    structureBreakdown: emptyStructureBreakdownMap(),
    informativeBreakdown: { siroc: 0, ivaRetenciones: 0 },
});

export const addMonthlyAmount = (
    monthly: Record<string, MonthlyOgcMovementSummary>,
    monthKey: string | null,
    updater: (summary: MonthlyOgcMovementSummary) => void
) => {
    if (!monthKey) return;
    monthly[monthKey] = monthly[monthKey] || createEmptyMonthlySummary();
    updater(monthly[monthKey]);
};

export const mergeMonthlySummaries = (
    target: Record<string, MonthlyOgcMovementSummary>,
    source: Record<string, MonthlyOgcMovementSummary>
) => {
    Object.entries(source).forEach(([monthKey, sourceSummary]) => {
        target[monthKey] = target[monthKey] || createEmptyMonthlySummary();
        target[monthKey].baseHonorarios += sourceSummary.baseHonorarios;
        target[monthKey].baseIndirectos += sourceSummary.baseIndirectos;
        target[monthKey].indirectosAutomaticos += sourceSummary.indirectosAutomaticos;
        target[monthKey].honorarios += sourceSummary.honorarios;
        target[monthKey].indirectos += sourceSummary.indirectos;
        target[monthKey].indirectosLegacyCosto += sourceSummary.indirectosLegacyCosto || 0;
        target[monthKey].costosDirectosObra += sourceSummary.costosDirectosObra || 0;
        target[monthKey].informativeBreakdown.siroc += sourceSummary.informativeBreakdown?.siroc || 0;
        target[monthKey].informativeBreakdown.ivaRetenciones += sourceSummary.informativeBreakdown?.ivaRetenciones || 0;
        Object.entries(sourceSummary.structureBreakdown || {}).forEach(([key, amount]) => {
            target[monthKey].structureBreakdown[key] = (target[monthKey].structureBreakdown[key] || 0) + amount;
        });
    });
};

export type PnlProjectSummary = {
    id: Id<"desarrollos">;
    nombre: string;
    status: Doc<"desarrollos">["status"];
} & Awaited<ReturnType<typeof getOgcFormulaTotals>>;

export type PnlSummaryScope = {
    projectIds: Id<"desarrollos">[];
    allMovementSummary: ReturnType<typeof summarizeOgcMovements>;
    companyOnlyMovementSummary: ReturnType<typeof summarizeOgcMovements>;
    period: { year: number; cutoffMonth: number; start: number; end: number; currentMonthKey: string };
    currency: { display: string; rates: ExchangeRates };
    generatedAt: number;
};

export const buildPnlSummary = (scope: PnlSummaryScope, projects: PnlProjectSummary[]) => {
    const { allMovementSummary, companyOnlyMovementSummary } = scope;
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
        period: scope.period,
        currency: scope.currency,
        formulas: {
            ingresosOgc: "honorarios + indirectos",
            estructura: "total costos estructura OGC",
            estructuraPercent: "estructura / ingresos OGC",
            margenBruto: "ingresos OGC - costos directos por obra - estructura OGC",
            margenBrutoPercent: "margen bruto / ingresos OGC",
            ebitda: "ingresos OGC - costos reales OGC - costo histórico de indirectos",
            ebitdaMargin: "EBITDA / ingresos OGC",
        },
        generatedAt: scope.generatedAt,
    };
};

export const getMonthlyStructureTotal = (summary?: MonthlyOgcMovementSummary) => {
    if (!summary) return 0;
    return Object.values(summary.structureBreakdown || {}).reduce((sum, amount) => sum + (amount || 0), 0);
};

export type ProfitabilityProjectSummary = Awaited<ReturnType<typeof summarizeProfitabilityProject>>;

export const buildProfitabilitySummary = (scope: PnlSummaryScope, projects: ProfitabilityProjectSummary[]) => {
    const { allMovementSummary, companyOnlyMovementSummary } = scope;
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
    const currentMonth = companyOnlyMovementSummary.monthly[scope.period.currentMonthKey];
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
        period: { ...scope.period, start: null, accumulated: true },
        currency: scope.currency,
        generatedAt: scope.generatedAt,
    };
};
