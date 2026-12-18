import { v } from "convex/values";
import { getProgramBarDates } from "../../../src/lib/programa-obra-delay";
import {
  programDate,
  programToday,
  projectProgramDates,
  type ProgramActivity,
} from "../../../src/lib/programa-obra-rules";
import { getBudgetIndirectos } from "../../indirectosBudget";
import { calculatePresupuestoMetrics } from "../../presupuestoRules";
import { mapReadBatches } from "../../queryReads";
import { excelSerialToIsoDate, parseProjectDate } from "../../reportingUtils";
import { queryDef } from "../endpointDef";
import {
  clamp,
  convertToMxn,
  getPnlLocationProjects,
  normalizeExchangeRates,
  normalizeReportLabel,
  toFiniteNumber,
} from "./pnlHelpers";

type ControlProgramStatus =
  | "no_schedule"
  | "completed"
  | "delayed"
  | "in_progress"
  | "pending";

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

function resolveProgramStatus(input: {
  hasSchedule: boolean;
  isComplete: boolean;
  isDelayed: boolean;
  avanceReal: number;
}): ControlProgramStatus {
  if (!input.hasSchedule) return "no_schedule";
  if (input.isComplete) return "completed";
  if (input.isDelayed) return "delayed";
  if (input.avanceReal > 0) return "in_progress";
  return "pending";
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
    const todayIso = programToday();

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
      const [partidas, transactions, weeklyProjectedTotals, rawSchedules, rawDetalles, rawActivities] =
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
          ctx.db
            .query("programa_obra")
            .withIndex("by_proyecto_partida", (q) => q.eq("proyecto", proyecto._id))
            .collect(),
          ctx.db
            .query("programa_obra_detalle")
            .withIndex("by_proyecto_partida_familia", (q) => q.eq("proyecto", proyecto._id))
            .collect(),
          ctx.db
            .query("programa_obra_activities")
            .withIndex("by_proyecto", (q) => q.eq("proyecto", proyecto._id))
            .collect(),
        ]);

      const indirectos = await getBudgetIndirectos(ctx, proyecto, { partidas, transactions }, false);
      return {
        proyecto,
        partidas,
        transactions,
        weeklyProjectedTotals,
        rawSchedules,
        rawDetalles,
        rawActivities,
        indirectos,
      };
    });

    const programProjects = [];

    for (const {
      proyecto,
      partidas,
      transactions,
      weeklyProjectedTotals,
      rawSchedules,
      rawDetalles,
      rawActivities,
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

      const { schedules: projectedSchedules, details: projectedDetalles } = projectProgramDates(
        rawSchedules,
        rawDetalles,
        rawActivities as unknown as ProgramActivity[],
      );
      const activeSchedules = projectedSchedules.filter((s) => !s.archived);
      const activeDetalles = projectedDetalles.filter((d) => !d.archived);
      const nivel1PartidasById = new Map(
        partidas
          .filter((partida) => partida.nivel === 1)
          .map((partida) => [String(partida._id), partida]),
      );

      const scheduleItems = activeSchedules.map((schedule) => {
        const childDetails = activeDetalles.filter(
          (detalle) => detalle.programa_obra_id === schedule._id,
        );
        const familiaDetails = childDetails.filter((detalle) => detalle.nivel === 2);
        const detailsForProgress = familiaDetails.length > 0 ? familiaDetails : childDetails;
        const progressDetails = detailsForProgress.filter((detalle) =>
          Number.isFinite(detalle.avance_porcentaje),
        );
        const totalChildWeight = progressDetails.reduce(
          (sum, detalle) => sum + Math.max(toFiniteNumber(detalle.peso), 0),
          0,
        );
        const rawProgress =
          totalChildWeight > 0
            ? progressDetails.reduce(
                (sum, detalle) =>
                  sum +
                  clamp(toFiniteNumber(detalle.avance_porcentaje), 0, 100) *
                    Math.max(toFiniteNumber(detalle.peso), 0),
                0,
              ) / totalChildWeight
            : progressDetails.length > 0
              ? progressDetails.reduce(
                  (sum, detalle) => sum + clamp(toFiniteNumber(detalle.avance_porcentaje), 0, 100),
                  0,
                ) / progressDetails.length
              : 0;
        const avanceReal = clamp(rawProgress, 0, 100);

        const barDates = getProgramBarDates({
          start: schedule.fecha_inicio,
          end: schedule.fecha_fin,
        });
        const detailStarts = detailsForProgress
          .map((detalle) => programDate(detalle.fecha_inicio))
          .filter((value): value is string => Boolean(value))
          .sort();
        const detailEnds = detailsForProgress
          .map((detalle) => programDate(detalle.fecha_fin))
          .filter((value): value is string => Boolean(value))
          .sort();
        const startDate = barDates.start ?? detailStarts[0] ?? null;
        const endDate = barDates.end ?? detailEnds.at(-1) ?? null;

        let extensionFin: string | null = null;
        if (endDate) {
          for (const fam of familiaDetails) {
            const famBar = getProgramBarDates({
              start: fam.fecha_inicio,
              end: fam.fecha_fin,
              parent_start: schedule.fecha_inicio,
              parent_end: schedule.fecha_fin,
              extra_amount: fam.tiempo_extra_cantidad,
              extra_unit: fam.tiempo_extra_unidad,
            });
            const effectiveEnd = famBar.extension_end ?? famBar.end;
            if (effectiveEnd && effectiveEnd > endDate && (!extensionFin || effectiveEnd > extensionFin)) {
              extensionFin = effectiveEnd;
            }
          }
        }

        const partidaDoc = nivel1PartidasById.get(String(schedule.partida_id));
        const presupuestoMxn = convertToMxn(
          toFiniteNumber(partidaDoc?.presupuesto_aprobado),
          projectCurrency,
          undefined,
          rates,
        );
        const pagadoMxn = convertToMxn(
          toFiniteNumber(partidaDoc?.pagado),
          projectCurrency,
          undefined,
          rates,
        );
        const financiero = presupuestoMxn > 0 ? (pagadoMxn / presupuestoMxn) * 100 : 0;
        const isComplete = avanceReal >= 100;
        const isDelayed = !isComplete && Boolean(endDate && endDate < todayIso);
        const hasItemSchedule = Boolean(startDate && endDate);

        return {
          id: String(schedule._id),
          partida: partidaDoc?.nombre?.trim() || "Sin partida",
          presupuesto: presupuestoMxn,
          pagado: pagadoMxn,
          fechaInicio: startDate,
          fechaFin: endDate,
          extensionFin,
          avanceReal: Math.round(avanceReal * 100) / 100,
          financiero: Math.round(financiero * 100) / 100,
          isComplete,
          isDelayed,
          programStatus: resolveProgramStatus({
            hasSchedule: hasItemSchedule,
            isComplete,
            isDelayed,
            avanceReal,
          }),
          weight: Math.max(toFiniteNumber(schedule.peso), 0),
          orden: schedule.orden,
        };
      });

      const totalScheduleWeight = scheduleItems.reduce((sum, item) => sum + item.weight, 0);
      const projectPhysicalProgressPercent =
        scheduleItems.length === 0
          ? 0
          : totalScheduleWeight > 0
            ? scheduleItems.reduce((sum, item) => sum + item.avanceReal * item.weight, 0) /
              totalScheduleWeight
            : scheduleItems.reduce((sum, item) => sum + item.avanceReal, 0) / scheduleItems.length;
      const physicalProgressFraction = projectPhysicalProgressPercent / 100;

      const sortedPartidas = [...scheduleItems].sort((a, b) => {
        const orderDiff =
          (a.orden ?? Number.MAX_SAFE_INTEGER) - (b.orden ?? Number.MAX_SAFE_INTEGER);
        if (orderDiff !== 0) return orderDiff;
        const dateDiff = (a.fechaInicio ?? "9999-99-99").localeCompare(
          b.fechaInicio ?? "9999-99-99",
        );
        if (dateDiff !== 0) return dateDiff;
        return a.partida.localeCompare(b.partida, "es");
      });

      const projectStarts = sortedPartidas
        .map((item) => item.fechaInicio)
        .filter((value): value is string => Boolean(value))
        .sort();
      const projectEnds = sortedPartidas
        .map((item) => item.fechaFin)
        .filter((value): value is string => Boolean(value))
        .sort();
      const projectFechaInicio = projectStarts[0] ?? null;
      const projectFechaFin = projectEnds.at(-1) ?? null;
      const projectExtensionCandidates = sortedPartidas
        .map((item) => item.extensionFin)
        .filter((value): value is string =>
          Boolean(value && projectFechaFin && value > projectFechaFin),
        )
        .sort();
      const projectExtensionFin = projectExtensionCandidates.at(-1) ?? null;
      const hasProjectSchedule = Boolean(projectFechaInicio && projectFechaFin);
      const delayedPartidasCount = sortedPartidas.filter((item) => item.isDelayed).length;
      const totalPartidasCount = sortedPartidas.length;
      const isProjectComplete =
        hasProjectSchedule && totalPartidasCount > 0 && projectPhysicalProgressPercent >= 100;
      const isProjectDelayed =
        !isProjectComplete &&
        (delayedPartidasCount > 0 || Boolean(projectFechaFin && projectFechaFin < todayIso));
      const projectFinanciero =
        approvedBudgetMxn > 0 ? (totalSpentMxn / approvedBudgetMxn) * 100 : 0;

      programProjects.push({
        id: String(proyecto._id),
        nombre: proyecto.nombre,
        status: proyecto.status ?? "Activo",
        hasSchedule: hasProjectSchedule,
        fechaInicio: projectFechaInicio,
        fechaFin: projectFechaFin,
        extensionFin: projectExtensionFin,
        presupuesto: approvedBudgetMxn,
        pagado: totalSpentMxn,
        avanceReal: Math.round(projectPhysicalProgressPercent * 100) / 100,
        financiero: Math.round(projectFinanciero * 100) / 100,
        isComplete: isProjectComplete,
        isDelayed: isProjectDelayed,
        delayedPartidasCount,
        totalPartidasCount,
        programStatus: resolveProgramStatus({
          hasSchedule: hasProjectSchedule,
          isComplete: isProjectComplete,
          isDelayed: isProjectDelayed,
          avanceReal: projectPhysicalProgressPercent,
        }),
        partidas: sortedPartidas.map(({ weight: _weight, orden: _orden, ...item }) => item),
      });

      const safeProjectBudget = Math.max(approvedBudgetMxn, 0);
      const safeProjectActual = Math.max(totalSpentMxn, 0);
      totalApprovedBudgetForEvm += safeProjectBudget;
      totalActualCostForEvm += safeProjectActual;
      totalEarnedValue += safeProjectBudget * physicalProgressFraction;
      sumPhysicalProgressPercent += projectPhysicalProgressPercent;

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
      programaGeneral,
    };
  },
});
