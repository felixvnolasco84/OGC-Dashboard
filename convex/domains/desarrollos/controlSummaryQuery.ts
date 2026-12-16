import { v } from "convex/values";
import { getBudgetIndirectos } from "../../indirectosBudget";
import { calculatePresupuestoMetrics } from "../../presupuestoRules";
import { mapReadBatches } from "../../queryReads";
import { excelSerialToIsoDate, parseProjectDate } from "../../reportingUtils";
import { queryDef } from "../endpointDef";
import {
  convertToMxn,
  getControlPhysicalProgressPercent,
  getPnlLocationProjects,
  normalizeExchangeRates,
  normalizeReportLabel,
  toFiniteNumber,
} from "./pnlHelpers";

function addDelta(deltas: Map<string, number>, date: string | null, amount: number) {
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

export const getControlSummaryDef = queryDef({
  args: {
    usdToMxn: v.optional(v.number()),
    eurToMxn: v.optional(v.number()),
    locationKey: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { projects: scopedProjects } = await getPnlLocationProjects(ctx, args.locationKey);
    const projects = scopedProjects.filter((project) => project.status !== "Cancelado");
    const rates = normalizeExchangeRates(args);

    const dailyActualDeltas = new Map<string, number>();
    const dailyProjectedDeltas = new Map<string, number>();
    const varianceByPartida = new Map<
      string,
      { id: string; partida: string; presupuesto: number; pagado: number }
    >();

    let presupuestoAprobado = 0;
    let gastoTotal = 0;
    let porGastar = 0;
    let indirectosMonto = 0;
    let honorariosMonto = 0;
    let totalApprovedBudgetForEvm = 0;
    let totalActualCostForEvm = 0;
    let totalEarnedValue = 0;
    let sumPhysicalProgressPercent = 0;

    const projectInputs = await mapReadBatches(projects, async (proyecto) => {
      const needsFeeRecords =
        proyecto.indirectos_porcentaje !== undefined || Boolean(proyecto.fee_concepts?.length);
      const [partidas, transactions, weeklyProjectedTotals, physicalProgressFraction] =
        await Promise.all([
          needsFeeRecords
            ? ctx.db
                .query("partidas")
                .withIndex("by_proyecto_nivel_nombre", (q) => q.eq("proyecto", proyecto._id))
                .collect()
            : ctx.db
                .query("partidas")
                .withIndex("by_nivel_proyecto", (q) =>
                  q.eq("nivel", 1).eq("proyecto", proyecto._id),
                )
                .collect(),
          ctx.db
            .query("transacciones")
            .withIndex("by_proyecto", (q) => q.eq("proyecto", proyecto._id))
            .collect(),
          ctx.db
            .query("weekly_projected_totals")
            .withIndex("by_proyecto_week", (q) => q.eq("proyecto", proyecto._id))
            .collect(),
          getControlPhysicalProgressPercent(ctx, proyecto._id),
        ]);

      const indirectos = await getBudgetIndirectos(ctx, proyecto, { partidas, transactions });
      return {
        proyecto,
        partidas,
        transactions,
        weeklyProjectedTotals,
        physicalProgressFraction,
        indirectos,
      };
    });

    for (const {
      proyecto,
      partidas,
      transactions,
      weeklyProjectedTotals,
      physicalProgressFraction,
      indirectos,
    } of projectInputs) {
      const honorariosActual = indirectos.honorariosMontoActual ?? proyecto.honorarios_monto;
      const budget = calculatePresupuestoMetrics(partidas, honorariosActual, indirectos);
      const projectCurrency = proyecto.moneda_principal;

      const approvedBudgetMxn = convertToMxn(
        toFiniteNumber(budget.presupuesto_aprobado),
        projectCurrency,
        undefined,
        rates,
      );
      const totalSpentMxn = convertToMxn(
        toFiniteNumber(budget.gasto_total),
        projectCurrency,
        undefined,
        rates,
      );
      const remainingBudgetMxn = convertToMxn(
        toFiniteNumber(budget.por_gastar),
        projectCurrency,
        undefined,
        rates,
      );
      const indirectosMxn = convertToMxn(
        toFiniteNumber(indirectos.automaticos),
        projectCurrency,
        undefined,
        rates,
      );
      const honorariosMxn = convertToMxn(
        toFiniteNumber(honorariosActual),
        projectCurrency,
        undefined,
        rates,
      );

      presupuestoAprobado += approvedBudgetMxn;
      gastoTotal += totalSpentMxn;
      porGastar += remainingBudgetMxn;
      indirectosMonto += indirectosMxn;
      honorariosMonto += honorariosMxn;

      const safeProjectBudget = Math.max(approvedBudgetMxn, 0);
      const safeProjectActual = Math.max(totalSpentMxn, 0);
      totalApprovedBudgetForEvm += safeProjectBudget;
      totalActualCostForEvm += safeProjectActual;
      totalEarnedValue += safeProjectBudget * physicalProgressFraction;
      sumPhysicalProgressPercent += physicalProgressFraction * 100;

      for (const tx of transactions) {
        if (tx.status !== "Pagado") continue;
        const isoDate = parseProjectDate(tx.fecha);
        const amountMxn = convertToMxn(
          toFiniteNumber(tx.monto_total),
          tx.moneda,
          tx.tipo_cambio,
          rates,
        );
        addDelta(dailyActualDeltas, isoDate, amountMxn);
      }

      for (const row of weeklyProjectedTotals) {
        const isoDate = excelSerialToIsoDate(row.week_date);
        const amountMxn = convertToMxn(
          toFiniteNumber(row.weekly_total),
          projectCurrency,
          undefined,
          rates,
        );
        addDelta(dailyProjectedDeltas, isoDate, amountMxn);
      }

      for (const partida of partidas) {
        if (partida.nivel !== 1) continue;
        const displayName = partida.nombre?.trim() || "Sin partida";
        const key = normalizeReportLabel(displayName) || "sin partida";
        const presupuestoMxn = convertToMxn(
          toFiniteNumber(partida.presupuesto_aprobado),
          projectCurrency,
          undefined,
          rates,
        );
        const pagadoMxn = convertToMxn(
          toFiniteNumber(partida.pagado),
          projectCurrency,
          undefined,
          rates,
        );

        const existing = varianceByPartida.get(key);
        if (existing) {
          existing.presupuesto += presupuestoMxn;
          existing.pagado += pagadoMxn;
        } else {
          varianceByPartida.set(key, {
            id: key,
            partida: displayName,
            presupuesto: presupuestoMxn,
            pagado: pagadoMxn,
          });
        }
      }
    }

    const physicalProgressPercent =
      totalApprovedBudgetForEvm > 0
        ? (totalEarnedValue / totalApprovedBudgetForEvm) * 100
        : projects.length > 0
          ? sumPhysicalProgressPercent / projects.length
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

    return {
      projectCount: projects.length,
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
    };
  },
});
