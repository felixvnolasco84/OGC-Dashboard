import { useMemo, useState, useSyncExternalStore } from "react";
import { getFunctionName } from "convex/server";
import { createEmptyMonthlySummary } from "../../convex/domains/desarrollos/pnlSummary";
import { deriveFeeConcepts, feeChargesForPayment, calculateFeeConceptPayments, type FeeConceptInput, type FeeConceptConfig, type FeeConceptPartida } from "../../convex/feeConceptRules";

type FixtureProject = { _id: string; nombre: string; descripcion: string; status: string; honorarios_porcentaje: number; honorarios_monto: number;
  honorarios_modo?: "automatico" | "transacciones"; indirectos_porcentaje?: number; indirectos_fecha_inicio?: string;
  excluded_partidas_honorarios?: string[]; fee_concepts?: FeeConceptConfig[] };
type FixturePartida = FeeConceptPartida & { presupuesto_original: number; presupuesto_aprobado: number; pagado: number; por_gastar: number; _creationTime: number; sub_partida?: string };
type FixtureProposal = Omit<Partial<FixtureProject>, "fee_concepts"> & { fee_concepts?: FeeConceptInput[] };
export const project: FixtureProject = { _id: "project", nombre: "Obra de prueba", descripcion: "Proyecto para validar indirectos", honorarios_porcentaje: 15, honorarios_monto: 15000, indirectos_porcentaje: 10, indirectos_fecha_inicio: "2026-10-01", status: "Activo" };
export const partidas: FixturePartida[] = [{ _id: "work", proyecto: "project", nivel: 1, nombre: "OBRA", presupuesto_original: 200000, presupuesto_aprobado: 200000, pagado: 100000, por_gastar: 100000, _creationTime: 1 }];
partidas.push(...[
  { _id: "fee", nombre: "HONORARIOS", original: 30000 }, { _id: "gc", nombre: "GENERAL CONDITIONS", original: 18000 },
  { _id: "travel", nombre: "VIÁTICOS", original: 3600 }, { _id: "misc", nombre: "VARIOS SIN HONORARIOS", original: 4000 },
].map(p => ({ _id: p._id, nombre: p.nombre, proyecto: "project", nivel: 1, presupuesto_original: p.original, presupuesto_aprobado: p.original, pagado: 0, por_gastar: p.original, _creationTime: 1 })));
partidas.push({ _id: "travel-family", proyecto: "project", nivel: 2, nombre: "VIÁTICOS", partida_nombre: "VIÁTICOS", familia: "Gastos de viaje", presupuesto_original: 3600, presupuesto_aprobado: 3600, pagado: 0, por_gastar: 3600, _creationTime: 1 },
  ...[360, 720, 1080, 720, 720].map((amount,index) => ({ _id: `travel-${index + 1}`, proyecto: "project", nivel: 3, nombre: "VIÁTICOS", partida_nombre: "VIÁTICOS", familia: "Gastos de viaje", sub_partida: `Viático ${index + 1}`, presupuesto_original: amount, presupuesto_aprobado: amount, pagado: 0, por_gastar: amount, _creationTime: 1 })));
const structureBreakdown = [{ key: "indirectos_reales", label: "COSTOS REALES DE INDIRECTOS", amount: 7000 }];
const monthlyOgcMovements = { "2026-10": { honorarios: 15000, indirectos: 10000, indirectosLegacyCosto: 0, structureBreakdown: { indirectos_reales: 7000 } } };
const totals = { honorarios: 15000, indirectos: 10000, indirectosLegacyCosto: 0, costosRealesIndirectos: 7000, saldoIndirectos: 3000, ingresosOgc: 25000, costosOgc: 7000, costosEstructuraOgc: 7000, costosEstructuraMasIndirectos: 7000, ebitda: 18000, ebitdaMargin: .72, margen: 18000, margenPercent: .72, estructuraPercent: .28, structureBreakdown, activeProjects: 1, currentMonthMargen: 18000, currentMonthIngresos: 25000, currentMonthCostos: 7000, currentMonthMargenPercent: .72, wip: { presupuesto: 200000, costoReal: 125000, pagado: 150000, saldo: 25000, ejecutadoPercent: .625, backlogPendiente: 75000 } };
const pnl = { totals, monthlyOgcMovements, structureGroups: [{ key: "indirectos_reales", label: "COSTOS REALES DE INDIRECTOS" }], period: { year: 2026, cutoffMonth: 10, currentMonthKey: "2026-10" } };
const profitability = { ...pnl, projects: [{ ...project, id: "project", ...totals, wip: { ...totals.wip, avance: .5, valorGanado: 100000, restante: 75000, eac: 250000, varianza: -50000, cpi: .8, ingresosBreakdown: [], runway: 4, averageMonthlyExpense: 100000 } }] };
const controlSummary = {
  projectCount: 1,
  currency: "MXN",
  budget: {
    presupuestoAprobado: 255600,
    gastoTotal: 125000,
    porGastar: 130600,
    indirectosMonto: 10000,
    honorariosMonto: 15000,
  },
  earnedValue: {
    approvedBudget: 255600,
    physicalProgressPercent: 50,
    earnedValue: 127800,
    actualCost: 125000,
    cpi: 127800 / 125000,
    eac: 255600 / (127800 / 125000),
  },
  progressChartData: [
    { date: "2026-09-15", gastoTotal: 50000 },
    { date: "2026-10-15", gastoTotal: 125000 },
  ],
  projectedSeries: [
    { date: "2026-09-15", amount: 60000 },
    { date: "2026-10-15", amount: 140000 },
  ],
  topVariancePartidas: [
    {
      id: "obra",
      partida: "OBRA",
      presupuesto: 200000,
      pagado: 100000,
      varianza: -100000,
      avance: 50,
    },
  ],
  programaGeneral: {
    totalProjects: 2,
    projectsWithSchedule: 1,
    projectsWithoutSchedule: 1,
    delayedProjectsCount: 1,
    delayedPartidasCount: 1,
    overallProgressPercent: 50,
    projects: [
      {
        id: "project",
        nombre: "Obra de prueba",
        status: "Activo",
        hasSchedule: true,
        fechaInicio: "2026-01-01",
        fechaFin: "2026-06-30",
        extensionFin: null,
        presupuesto: 255600,
        pagado: 125000,
        avanceReal: 50,
        financiero: 48.9,
        isComplete: false,
        isDelayed: true,
        delayedPartidasCount: 1,
        totalPartidasCount: 1,
        programStatus: "delayed",
        partidas: [
          {
            id: "sched-obra",
            partida: "OBRA",
            presupuesto: 200000,
            pagado: 100000,
            fechaInicio: "2026-01-01",
            fechaFin: "2026-06-30",
            extensionFin: null,
            avanceReal: 50,
            financiero: 50,
            isComplete: false,
            isDelayed: true,
            programStatus: "delayed",
          },
        ],
      },
      {
        id: "project-no-schedule",
        nombre: "Obra sin programa",
        status: "Activo",
        hasSchedule: false,
        fechaInicio: null,
        fechaFin: null,
        extensionFin: null,
        presupuesto: 100000,
        pagado: 0,
        avanceReal: 0,
        financiero: 0,
        isComplete: false,
        isDelayed: false,
        delayedPartidasCount: 0,
        totalPartidasCount: 0,
        programStatus: "no_schedule",
        partidas: [],
      },
    ],
  },
};
const profitabilityFixes = new URLSearchParams(location.search).get("reportScenario") === "profitabilityFixes";
const toolsScenario = new URLSearchParams(location.search).get("reportScenario") === "tools";
const importedCostsScenario = new URLSearchParams(location.search).get("reportScenario") === "importedCosts";
const rowTotalsScenario = new URLSearchParams(location.search).get("reportScenario") === "rowTotals";
const rowTotalsPnl = {
  ...pnl,
  totals: { ...totals, honorarios: 10000, indirectos: 1000, ingresosOgc: 11000,
    costosRealesIndirectos: 3000, costosEstructuraOgc: 3000, costosEstructuraMasIndirectos: 3000,
    saldoIndirectos: -2000, ebitda: 8000, ebitdaMargin: 8000 / 11000,
    structureBreakdown: [{ ...structureBreakdown[0], amount: 3000 }] },
  monthlyOgcMovements: {
    "2026-9": { honorarios: 1000, indirectos: 0, structureBreakdown: { indirectos_reales: 2000 },
      informativeBreakdown: { siroc: 150, ivaRetenciones: 0 } },
    "2026-10": { honorarios: 9000, indirectos: 1000, structureBreakdown: { indirectos_reales: 1000 },
      informativeBreakdown: { siroc: 8500, ivaRetenciones: 1250 } },
  },
};
const importedCostsPnl = {
  ...pnl,
  structureGroups: [
    { key: "indirectos_reales", label: "COSTOS REALES DE INDIRECTOS" },
    { key: "nomina", label: "NOMINA" },
  ],
  totals: { ...totals, indirectosLegacyCosto: 2000, costosEstructuraOgc: 19000,
    costosEstructuraMasIndirectos: 21000, saldoIndirectos: 1000, ebitda: 4000, ebitdaMargin: .16,
    structureBreakdown: [...structureBreakdown, { key: "nomina", label: "NOMINA", amount: 12000 }] },
  monthlyOgcMovements: {
    "2026-9": { honorarios: 0, indirectos: 0, indirectosLegacyCosto: 0,
      structureBreakdown: {}, informativeBreakdown: { siroc: 150, ivaRetenciones: 0 } },
    "2026-10": { ...monthlyOgcMovements["2026-10"], indirectosLegacyCosto: 2000,
      structureBreakdown: { indirectos_reales: 7000, nomina: 12000 },
      informativeBreakdown: { siroc: 8500, ivaRetenciones: 1250 } },
  },
};
const accumulatedProject = {
  ...profitability.projects[0], honorarios: 11069963.72, indirectos: 2665542.77,
  ingresosOgc: 13735506.49, margen: 13728506.49, margenPercent: 13728506.49 / 13735506.49,
};
const secondProject = {
  ...profitability.projects[0], id: "second-project", nombre: "Segunda obra", honorarios: 200000, indirectos: 65000,
  ingresosOgc: 265000, costosOgc: 70000, margen: 195000, margenPercent: 195000 / 265000,
};
const correctedProfitability = {
  ...profitability, projects: [accumulatedProject, secondProject],
  unassignedOgc: { ingresosOgc: 0, costosOgc: 12000, margen: -12000 },
  totals: { ...totals, honorarios: accumulatedProject.honorarios + secondProject.honorarios, indirectos: accumulatedProject.indirectos + secondProject.indirectos,
    ingresosOgc: 14000506.49, costosOgc: 89000, costosEstructuraOgc: 89000, costosEstructuraMasIndirectos: 89000,
    margen: 13911506.49, margenPercent: 13911506.49 / 14000506.49, ebitda: 13911506.49, ebitdaMargin: 13911506.49 / 14000506.49,
    structureBreakdown: [{ ...structureBreakdown[0], amount: 77000 }, { key: "nomina", label: "NOMINA", amount: 12000 }] },
};
let revision = 0;
let previewFailure = false;
let mutationFailure = false;
let delayedMutation = false;
let paymentBase = 100000;
let reportLoading = new URLSearchParams(location.search).get("reportLoading");
const ledgerQueries: string[] = [];
const reportQueries: string[] = [];
const reportQueryArgs: Array<{ name: string; args: unknown }> = [];
Object.assign(window, {
  pnlFixtureQueries: reportQueries,
  pnlFixtureQueryArgs: reportQueryArgs,
  pnlFixtureLedgerQueries: ledgerQueries,
  feeFixtureChange: (change: { project?: Record<string, unknown>; approvedWork?: number; gcOriginal?: number; paymentBase?: number; previewFailure?: boolean; mutationFailure?: boolean; delayedMutation?: boolean; reportLoading?: "pnl" | "pnlProject" | "profitability" | "ledgerError" | null }) => {
    Object.assign(project, change.project || {});
    if (change.paymentBase !== undefined) paymentBase = change.paymentBase;
    if (change.approvedWork !== undefined) partidas[0].presupuesto_aprobado = change.approvedWork;
    if (change.gcOriginal !== undefined) partidas.find(p => p._id === "gc")!.presupuesto_original = change.gcOriginal;
    if (change.previewFailure !== undefined) previewFailure = change.previewFailure;
    if (change.mutationFailure !== undefined) mutationFailure = change.mutationFailure;
    if (change.delayedMutation !== undefined) delayedMutation = change.delayedMutation;
    if (change.reportLoading !== undefined) reportLoading = change.reportLoading;
    revision++; window.dispatchEvent(new Event("fee-fixture-change"));
  },
});
const subscribe = (callback: () => void) => {
  window.addEventListener("fee-fixture-change", callback);
  return () => window.removeEventListener("fee-fixture-change", callback);
};
const snapshot = () => revision;
function feeImpact(args: FixtureProposal) {
  if (previewFailure) return { status: "error", message: "No se pudo calcular el impacto completo. Error de prueba." };
  const config = (p: Partial<FixtureProject>) => ({ honorarios_porcentaje: p.honorarios_porcentaje ?? null,
    indirectos_porcentaje: p.indirectos_porcentaje ?? null, honorarios_modo: p.honorarios_modo || "automatico",
    excluded_partidas_honorarios: p.excluded_partidas_honorarios || [], fee_concepts: p.fee_concepts || [] });
  let concepts;
  try { concepts = args.fee_concepts === undefined ? undefined : deriveFeeConcepts(args.fee_concepts as FeeConceptInput[], partidas); }
  catch (error) { return { status: "error", message: error instanceof Error ? error.message : "Revisa los conceptos." }; }
  const beforeConfig = config(project), afterConfig = config({ ...project, ...args,
    fee_concepts: concepts ?? project.fee_concepts });
  const scenario = (c: ReturnType<typeof config>) => {
    const base = c.excluded_partidas_honorarios.includes("work") ? 0 : paymentBase;
    const charges = feeChargesForPayment(c.fee_concepts, partidas[0], partidas, "2026-10-01", paymentBase);
    const configuredH = c.fee_concepts.some((fee: { concepto: string }) => fee.concepto === "honorarios");
    const configuredI = c.fee_concepts.some((fee: { concepto: string }) => fee.concepto !== "honorarios");
    const h = charges.filter(fee => fee.config.concepto === "honorarios").reduce((sum,fee) => sum + fee.monto, 0);
    const honorarios = configuredH ? h : c.honorarios_modo === "transacciones" ? 4000 : base * (c.honorarios_porcentaje || 0) / 100;
    const indirectos = configuredI ? charges.filter(fee => fee.config.concepto !== "honorarios").reduce((sum,fee) => sum + fee.monto, 0) : base * (c.indirectos_porcentaje || 0) / 100;
    const pnlHonorarios = configuredH ? h : base * (c.honorarios_porcentaje || 0) / 100;
    const hBase = configuredH ? charges.find(fee => fee.config.concepto === "honorarios")?.base || 0 : base;
    const iBase = configuredI ? charges.filter(fee => fee.config.concepto !== "honorarios").reduce((sum,fee) => sum + fee.base, 0) : base;
    const original = partidas.filter(p => p.nivel === 1).reduce((sum,p) => sum + p.presupuesto_original, 0);
    const approved = partidas.filter(p => p.nivel === 1).reduce((sum,p) => sum + p.presupuesto_aprobado, 0);
    const budget = { honorarios, honorariosBase: configuredH ? hBase : c.honorarios_modo === "transacciones" ? 4000 : base,
      honorariosExcluidos: paymentBase - base, honorariosSegunReglas: honorarios, indirectosBase: base,
      indirectos, manualesSustituidos: 0, gasto_total: paymentBase + honorarios + indirectos,
      presupuesto_original: original, presupuesto_aprobado: approved, por_gastar: approved - paymentBase - honorarios - indirectos };
    budget.indirectosBase = iBase;
    const pnlValues = { baseHonorarios: hBase, baseIndirectos: iBase, honorarios: pnlHonorarios,
      indirectosAutomaticos: indirectos, indirectosHistoricos: 0, indirectos, costoHistorico: 0,
      costosReales: 7000, saldoIndirectos: indirectos - 7000, ebitda: pnlHonorarios + indirectos - 7000 };
    return { budget, pnl: { ...pnlValues, monthly: { "2026-10": pnlValues } } };
  };
  const before = scenario(beforeConfig), after = scenario(afterConfig);
  return { status: "ready", expectedImpact: JSON.stringify({ beforeConfig, afterConfig, paymentBase }), beforeConfig, afterConfig,
    beforeBudget: before.budget, afterBudget: after.budget, beforePnl: before.pnl, afterPnl: after.pnl,
    budgetCurrency: "MXN", rates: { USD: 17, EUR: 18.5 }, period: { start: "2026-10-01", end: "2026-10-31" },
    counts: { transactions: 1, paid: 1, payments: 1, invalidDates: 0 }, currencies: ["MXN"] };
}

function queryResult(name: string, args?: unknown): unknown {
  if (args === "skip") return undefined;
  if (name === "desarrollos:getById") {
    const p = project;
    if (!p.fee_concepts?.length) return structuredClone(project);
    const fee_concepts = deriveFeeConcepts(p.fee_concepts, partidas);
    const charges = feeChargesForPayment(fee_concepts, partidas[0], partidas, "2026-10-01", paymentBase);
    return { ...structuredClone(project), fee_concepts, honorarios_monto: charges.find(c => c.config.concepto === "honorarios")?.monto ?? p.honorarios_monto };
  }
  if (name === "desarrollos:previewFeeImpact") return feeImpact(args as FixtureProposal);
  if (name === "desarrollos:getAll") return toolsScenario ? [
    { ...project, ubicacion: "Los Cabos" },
    { ...project, _id: "other-project", nombre: "Obra CDMX de prueba", ubicacion: "Ciudad de México" },
  ] : [project];
  if (name === "partida:getByProject") return partidas;
  if (name === "project_locations:list") return toolsScenario ? [
    { key: "Los Cabos", name: "Los Cabos", order: 0 },
    { key: "Ciudad de México", name: "Ciudad de México", order: 1 },
  ] : [];
  if (name === "users:getCurrentUser") return { role: "admin" };
  if (name === "currency_helpers:getProjectDefaultCurrency") return { defaultCurrency: "MXN" };
  if (name === "subcontratistas:getContractsSummaryByProyecto") return { contracts: [], partidaContractTotals: {} };
  if (name === "pagos:getPaymentsByDateRange") {
    const p = project;
    if (!p.fee_concepts?.length) return { paymentsByPartida: { work: 100000 }, indirectos: 10000 };
    const result = calculateFeeConceptPayments({ configs: p.fee_concepts, partidas,
      transactions: [{ _id: "tx", fecha: "2026-10-01", status: "Pagado" }], pagos: [{ transaccion_id: "tx", partida_id: "work", monto: paymentBase }] });
    return { paymentsByPartida: { work: paymentBase, ...result.automaticosPorPartida }, feePercentagesByPartida: result.porcentajesPorPartida,
      honorarios: result.concepts.find(c => c.concepto === "honorarios")?.monto ?? p.honorarios_monto,
      indirectos: result.concepts.filter(c => c.concepto !== "honorarios").reduce((sum,c) => sum + c.monto, 0) };
  }
  if (name === "desarrollos:getPnlSummaryScope" || name === "desarrollos:getPnlProjectSummary") {
    reportQueries.push(name);
    reportQueryArgs.push({ name, args });
    const params = args as { projectId?: string; periodYear: number; cutoffMonth: number; usdToMxn: number; eurToMxn: number; locationKey?: string; accumulated?: boolean };
    if (params.accumulated ? reportLoading === "profitability" : reportLoading === "pnl" || (reportLoading === "pnlProject" && name === "desarrollos:getPnlProjectSummary")) return undefined;
    const report = rowTotalsScenario ? rowTotalsPnl : importedCostsScenario ? importedCostsPnl : pnl;
    if (name === "desarrollos:getPnlSummaryScope") {
      const emptyMovements = { honorarios: 0, indirectos: 0, indirectosLegacyCosto: 0, costosEstructura: 0,
        structureBreakdown: {}, monthly: {}, informativeBreakdown: { siroc: 0, ivaRetenciones: 0 }, hasIncomeMovements: false, hasStructureMovements: false };
      const corporateMovements = params.accumulated && profitabilityFixes
        ? { ...emptyMovements, costosEstructura: 12000, structureBreakdown: { nomina: 12000 }, hasStructureMovements: true }
        : emptyMovements;
      return {
        projectIds: params.accumulated && profitabilityFixes ? ["project", "second-project"] : [params.locationKey === "Ciudad de México" ? "other-project" : "project"],
        allMovementSummary: corporateMovements,
        companyOnlyMovementSummary: corporateMovements,
        period: { year: params.periodYear, cutoffMonth: params.cutoffMonth, currentMonthKey: `${params.periodYear}-${params.cutoffMonth}` },
        currency: { display: "MXN", rates: { USD: params.usdToMxn, EUR: params.eurToMxn } },
        generatedAt: Date.now(),
      };
    }
    return {
      id: params.projectId, nombre: project.nombre, status: project.status,
      ...report.totals, costosDirectosObra: 0, margenBruto: report.totals.ingresosOgc - report.totals.costosEstructuraOgc,
      monthlyOgcMovements: Object.fromEntries(Object.entries(report.monthlyOgcMovements).map(([key, value]) => [key, { ...createEmptyMonthlySummary(), ...value }])),
    };
  }
  if (name === "desarrollos:getProfitabilityProjectSummary") {
    reportQueries.push(name);
    reportQueryArgs.push({ name, args });
    if (reportLoading === "profitability") return undefined;
    const id = (args as { projectId: string }).projectId;
    const item = (profitabilityFixes ? correctedProfitability : profitability).projects.find(entry => entry.id === id) ?? profitability.projects[0];
    return { ...item, id, costosEstructuraOgc: item.costosOgc, costosEstructuraMasIndirectos: item.costosOgc, ebitda: item.margen,
      structureBreakdown: [{ ...structureBreakdown[0], amount: item.costosOgc }],
      monthlyOgcMovements: Object.fromEntries(Object.entries(monthlyOgcMovements).map(([key, value]) => [key, { ...createEmptyMonthlySummary(), ...value }])) };
  }
  if (name === "desarrollos:getControlSummaryScope" || name === "desarrollos:getControlProjectSummary") {
    reportQueries.push(name);
    reportQueryArgs.push({ name, args });
    if (reportLoading === "control") return undefined;
    if (name === "desarrollos:getControlSummaryScope") return ["project"];
    return {
      projectCount: controlSummary.projectCount, ...controlSummary.budget,
      totalApprovedBudgetForEvm: controlSummary.earnedValue.approvedBudget,
      totalActualCostForEvm: controlSummary.earnedValue.actualCost,
      totalEarnedValue: controlSummary.earnedValue.earnedValue,
      sumPhysicalProgressPercent: controlSummary.earnedValue.physicalProgressPercent,
      dailyActualDeltas: controlSummary.progressChartData.map(({ date, gastoTotal }, index, series) => [date, gastoTotal - (series[index - 1]?.gastoTotal ?? 0)]),
      dailyProjectedDeltas: controlSummary.projectedSeries.map(({ date, amount }, index, series) => [date, amount - (series[index - 1]?.amount ?? 0)]),
      varianceByPartida: controlSummary.topVariancePartidas.map(entry => [entry.id, entry]),
      programProjects: controlSummary.programaGeneral.projects,
    };
  }
  if (name === "ogc_movimientos:getAll") {
    ledgerQueries.push(name);
    if (reportLoading === "ledgerError") return new Error("Tiempo de ejecución simulado");
    if (reportLoading === "ledger") return undefined;
    if (toolsScenario) return [
      { _id: "cabos", proyecto: "project", tipo: "ingreso", categoria: "HONORARIOS", factura_referencia: "CAB-001", descripcion: "Movimiento Cabos de prueba", monto: 100, fecha: "01/10/2026", moneda: "MXN", created_by_name: "Prueba", created_at: 1 },
      { _id: "cabos-costo", proyecto: "project", tipo: "costo_estructura", categoria: "HONORARIOS", descripcion: "Costo Cabos de prueba", monto: 30, fecha: "01/10/2026", moneda: "MXN", created_by_name: "Prueba", created_at: 1 },
      { _id: "cabos-historico", proyecto: "project", tipo: "gasto", categoria: "GASTOS HISTÓRICOS", status: "anulado", descripcion: "Gasto histórico de prueba", monto: 40, fecha: "01/10/2026", moneda: "MXN", created_by_name: "Prueba", created_at: 1 },
      { _id: "cdmx", proyecto: "other-project", tipo: "ingreso", categoria: "HONORARIOS", descripcion: "Movimiento CDMX de prueba", monto: 200, fecha: "01/10/2026", moneda: "MXN", created_by_name: "Prueba", created_at: 1 },
    ];
    return profitabilityFixes ? [
      { _id: "nomina", tipo: "costo_estructura", categoria: "NOMINA", descripcion: "Nómina corporativa de prueba", monto: 12000, fecha: "01/10/2026", moneda: "MXN", created_by_name: "Prueba", created_at: 1 },
      { _id: "disp", tipo: "costo_estructura", categoria: "DISP HONORARIOS", descripcion: "Dispersión excluida de prueba", monto: 9000, fecha: "01/10/2026", moneda: "MXN", created_by_name: "Prueba", created_at: 1 },
      { _id: "disp-description", tipo: "ingreso", categoria: "OTROS", descripcion: "DISP. HONORARIOS en descripción", monto: 3000, fecha: "01/10/2026", moneda: "MXN", created_by_name: "Prueba", created_at: 1 },
    ] : [];
  }
  throw new Error(`Unexpected fixture query: ${name}`);
}
export function useQuery(query: Parameters<typeof getFunctionName>[0], args?: unknown): unknown {
  const current = useSyncExternalStore(subscribe, snapshot);
  const key = JSON.stringify(args);
  const name = getFunctionName(query);
  return useMemo(() => ({ revision: current, value: queryResult(name, key === undefined ? undefined : JSON.parse(key)) }), [name, key, current]).value;
}
export function useQueries(requests: Record<string, { query: Parameters<typeof getFunctionName>[0]; args: unknown }>) {
  const current = useSyncExternalStore(subscribe, snapshot);
  const evaluate = () => Object.fromEntries(
    Object.entries(requests).map(([id, request]) => [id, queryResult(getFunctionName(request.query), request.args)]),
  );
  const [state, setState] = useState(() => ({ requests, current, values: evaluate() }));
  if (state.requests !== requests || state.current !== current) {
    const values = evaluate();
    setState({ requests, current, values });
    return values;
  }
  return state.values;
}
export function useConvex() {
  return { query: async (query: Parameters<typeof getFunctionName>[0], args?: unknown) => queryResult(getFunctionName(query), args) };
}
export function useAction() {
  return async () => { throw new Error("Unexpected fixture action"); };
}
export function useMutation(query: Parameters<typeof getFunctionName>[0]) {
  return async (args: unknown) => {
    Object.assign(window, { indirectosMutation: { name: getFunctionName(query), args } });
    if (delayedMutation) await new Promise(resolve => setTimeout(resolve, 900));
    if (mutationFailure) throw new Error("Error de guardado de prueba");
    const proposal = args as FixtureProposal;
    if (proposal.fee_concepts) {
      Object.assign(project, { fee_concepts: deriveFeeConcepts(proposal.fee_concepts, partidas) });
      revision++; window.dispatchEvent(new Event("fee-fixture-change"));
    }
    return "project";
  };
}
