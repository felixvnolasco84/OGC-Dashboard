import type { summarizeControlProjects } from "./controlSummaryQuery";

export function addDelta(deltas: Map<string, number>, date: string | null, amount: number) {
  if (!date || !Number.isFinite(amount) || amount === 0) return;
  deltas.set(date, (deltas.get(date) ?? 0) + amount);
}

function buildCumulativeSeries<T>(
  deltas: Map<string, number>,
  mapPoint: (date: string, cumulative: number) => T,
): T[] {
  const sortedDates = [...deltas.keys()].sort();
  let cumulative = 0;
  return sortedDates.map((date) => {
    cumulative += deltas.get(date) ?? 0;
    return mapPoint(date, cumulative);
  });
}

export type ControlProjectSummary = Awaited<ReturnType<typeof summarizeControlProjects>>;

export function buildControlSummary(partials: ControlProjectSummary[]) {
    const dailyActualDeltas = new Map<string, number>();
    const dailyProjectedDeltas = new Map<string, number>();
    const varianceByPartida = new Map<string, { id: string; partida: string; presupuesto: number; pagado: number }>();
    const programProjects: ControlProjectSummary["programProjects"] = [];
    let projectCount = 0;
    let presupuestoAprobado = 0;
    let gastoTotal = 0;
    let porGastar = 0;
    let indirectosMonto = 0;
    let honorariosMonto = 0;
    let totalApprovedBudgetForEvm = 0;
    let totalActualCostForEvm = 0;
    let totalEarnedValue = 0;
    let sumPhysicalProgressPercent = 0;

    for (const partial of partials) {
      projectCount += partial.projectCount;
      presupuestoAprobado += partial.presupuestoAprobado;
      gastoTotal += partial.gastoTotal;
      porGastar += partial.porGastar;
      indirectosMonto += partial.indirectosMonto;
      honorariosMonto += partial.honorariosMonto;
      totalApprovedBudgetForEvm += partial.totalApprovedBudgetForEvm;
      totalActualCostForEvm += partial.totalActualCostForEvm;
      totalEarnedValue += partial.totalEarnedValue;
      sumPhysicalProgressPercent += partial.sumPhysicalProgressPercent;
      for (const [date, amount] of partial.dailyActualDeltas) {
        dailyActualDeltas.set(date, (dailyActualDeltas.get(date) ?? 0) + amount);
      }
      for (const [date, amount] of partial.dailyProjectedDeltas) {
        dailyProjectedDeltas.set(date, (dailyProjectedDeltas.get(date) ?? 0) + amount);
      }
      for (const [key, row] of partial.varianceByPartida) {
        const existing = varianceByPartida.get(key);
        if (existing) {
          existing.presupuesto += row.presupuesto;
          existing.pagado += row.pagado;
        } else {
          varianceByPartida.set(key, { ...row });
        }
      }
      programProjects.push(...partial.programProjects);
    }

    const physicalProgressPercent =
      totalApprovedBudgetForEvm > 0
        ? (totalEarnedValue / totalApprovedBudgetForEvm) * 100
        : projectCount > 0
          ? sumPhysicalProgressPercent / projectCount
          : 0;
    const cpi = totalActualCostForEvm > 0 ? totalEarnedValue / totalActualCostForEvm : null;
    const remainingForEvm = totalApprovedBudgetForEvm - totalActualCostForEvm;
    const eac = cpi && cpi > 0 ? (totalActualCostForEvm + remainingForEvm) / cpi : null;

    const progressChartData = buildCumulativeSeries(dailyActualDeltas, (date, gastoTotalValue) => ({
      date,
      gastoTotal: gastoTotalValue,
    }));
    const projectedSeries = buildCumulativeSeries(dailyProjectedDeltas, (date, amount) => ({
      date,
      amount,
    }));

    const topVariancePartidas = Array.from(varianceByPartida.values())
      .map((entry) => {
        const varianza = entry.pagado - entry.presupuesto;
        const avance = entry.presupuesto > 0 ? (entry.pagado / entry.presupuesto) * 100 : null;
        return {
          ...entry,
          varianza,
          avance,
        };
      })
      .sort((a, b) => {
        const varianceDiff = Math.abs(b.varianza) - Math.abs(a.varianza);
        if (varianceDiff !== 0) return varianceDiff;
        return a.partida.localeCompare(b.partida, "es");
      })
      .slice(0, 5);

    const sortedProgramProjects = [...programProjects].sort((a, b) => {
      if (a.hasSchedule !== b.hasSchedule) return a.hasSchedule ? -1 : 1;
      const dateDiff = (a.fechaInicio ?? "9999-99-99").localeCompare(
        b.fechaInicio ?? "9999-99-99",
      );
      if (dateDiff !== 0) return dateDiff;
      return a.nombre.localeCompare(b.nombre, "es");
    });

    const projectsWithSchedule = sortedProgramProjects.filter((project) => project.hasSchedule).length;
    const programaGeneral = {
      totalProjects: sortedProgramProjects.length,
      projectsWithSchedule,
      projectsWithoutSchedule: sortedProgramProjects.length - projectsWithSchedule,
      delayedProjectsCount: sortedProgramProjects.filter((project) => project.isDelayed).length,
      delayedPartidasCount: sortedProgramProjects.reduce(
        (sum, project) => sum + project.delayedPartidasCount,
        0,
      ),
      overallProgressPercent: Math.round(physicalProgressPercent * 100) / 100,
      projects: sortedProgramProjects,
    };

    return {
      projectCount,
      currency: "MXN",
      budget: {
        presupuestoAprobado,
        gastoTotal,
        porGastar,
        indirectosMonto,
        honorariosMonto,
      },
      earnedValue: {
        approvedBudget: totalApprovedBudgetForEvm,
        physicalProgressPercent,
        earnedValue: totalEarnedValue,
        actualCost: totalActualCostForEvm,
        cpi,
        eac,
      },
      progressChartData,
      projectedSeries,
      topVariancePartidas,
      programaGeneral,
    };
}
