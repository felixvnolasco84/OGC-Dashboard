import { feeBudgetConvert } from "./indirectosBudget";
import { getBudgetIndirectos, calculateBudgetIndirectos } from "./indirectosBudget";
import { query, type QueryCtx } from "./workspaceServer";
import type { Id } from "./_generated/dataModel";
import { mutation } from "./functions";
import { v } from "convex/values";
import { calculateHonorariosFromRecords } from "./honorariosRules";
import { calculatePresupuestoMetrics } from "./presupuestoRules";
import { mapReadBatches } from "./queryReads";

export async function readProjectBudgetMetrics(ctx: QueryCtx, proyectoId: Id<"desarrollos">) {
  const [metrics, proyecto] = await Promise.all([ctx.db
    .query("meticas_presupuesto")
    .withIndex("by_proyecto", (q) => q.eq("proyecto", proyectoId))
    .first(), ctx.db.get(proyectoId)]);

  if (!metrics) return null;

  // Read current root totals and include the same honorarios as PresupuestoTable, exactly once.
  const needsFeeRecords = proyecto?.indirectos_porcentaje !== undefined || Boolean(proyecto?.fee_concepts?.length);
  const partidas = needsFeeRecords
    ? await ctx.db.query("partidas").withIndex("by_proyecto_nivel_nombre", q => q.eq("proyecto", proyectoId)).collect()
    : await ctx.db.query("partidas").withIndex("by_nivel_proyecto", q => q.eq("nivel", 1).eq("proyecto", proyectoId)).collect();
  const indirectos = await getBudgetIndirectos(ctx, proyecto, { partidas }, false);
  const honorariosActual = indirectos.honorariosMontoActual ?? proyecto?.honorarios_monto;
  return {
    indirectos_monto: indirectos.automaticos,
    indirectos_manuales_sustituidos: indirectos.manualesSustituidos,
    ...metrics,
    ...calculatePresupuestoMetrics(partidas, honorariosActual, indirectos),
    honorarios_monto: honorariosActual ?? 0,
  };
}

export const getByProyecto = query({
  args: { proyecto_id: v.id("desarrollos") },
  handler: (ctx, { proyecto_id }) => readProjectBudgetMetrics(ctx, proyecto_id),
});

// Query to get all metrics
export const getAll = query({
  args: {},
  handler: async (ctx) => {
    const metrics = await ctx.db
      .query("meticas_presupuesto")
      .collect();

    return metrics;
  },
});

// Query to get filtered metrics based on date range
export const getFilteredMetrics = query({
  args: {
    proyecto_id: v.id("desarrollos"),
    rango_fechas: v.optional(v.string()), // "Ultimos 7 dias", "Ultimos 30 dias", etc.
  },
  handler: async (ctx, args) => {
    // Calculate date range
    const now = new Date();
    let startDate: Date | null = null;
    
    if (args.rango_fechas) {
      switch (args.rango_fechas) {
        case "Ultimos 7 dias":
          startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
          break;
        case "Ultimos 30 dias":
          startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
          break;
        case "Ultimos 60 dias":
          startDate = new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000);
          break;
        case "Ultimos 90 dias":
          startDate = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
          break;
        case "Ultimos 180 dias":
          startDate = new Date(now.getTime() - 180 * 24 * 60 * 60 * 1000);
          break;
        case "Ultimos 365 dias":
          startDate = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000);
          break;
        case "Todo el tiempo":
        default:
          startDate = null; // No filter
          break;
      }
    }

    // Get all transactions for the project
    const allTransactions = await ctx.db
      .query("transacciones")
      .withIndex("by_proyecto", (q) => q.eq("proyecto", args.proyecto_id))
      .collect();

    // Filter transactions by date range if specified
    const filteredTransactions = startDate
      ? allTransactions.filter((t) => {
          if (!t.fecha) return false;
          
          // Parse date (handle both DD/MM/YYYY and YYYY-MM-DD formats)
          let transactionDate: Date;
          if (t.fecha.includes('/')) {
            const [day, month, year] = t.fecha.split('/').map(Number);
            transactionDate = new Date(year, month - 1, day);
          } else if (t.fecha.includes('-')) {
            const [year, month, day] = t.fecha.split('-').map(Number);
            transactionDate = new Date(year, month - 1, day);
          } else {
            return false;
          }
          
          return transactionDate >= startDate;
        })
      : allTransactions;

    // Get all partidas for this proyecto
    const allPartidas = await ctx.db
      .query("partidas")
      .withIndex("by_proyecto_nivel_nombre", (q) => q.eq("proyecto", args.proyecto_id))
      .collect();

    // Get presupuesto_aprobado from nivel 1 partidas
    const presupuesto_aprobado = allPartidas
      .filter((p) => p.nivel === 1)
      .reduce((sum, p) => sum + (p.presupuesto_aprobado || 0), 0);

    // Calculate gasto - use partidas.pagado for "Todo el tiempo" to match Main Metrics
    let gasto: number;
    if (!startDate) {
      // "Todo el tiempo" - use partidas.pagado (same as Main Metrics)
      gasto = allPartidas
        .filter((p) => p.nivel === 1)
        .reduce((sum, p) => sum + (p.pagado || 0), 0);
    } else {
      // Date filtered - calculate from transactions
      gasto = filteredTransactions
        .filter((t) => t.status === "Pagado")
        .reduce((sum, t) => sum + (t.monto_total || 0), 0);
    }

    // Calculate por_ejercer (remaining budget)
    let por_ejercer = presupuesto_aprobado - gasto;

    // Calculate honorarios based on date filter
    const proyecto = await ctx.db.get(args.proyecto_id);
    const periodPagos = (
      await mapReadBatches(filteredTransactions, (transaction) =>
        ctx.db.query("pagos").withIndex("by_transaccion", (q) => q.eq("transaccion_id", transaction._id)).collect(),
      )
    ).flat();
    let honorarios = 0;
    if (!startDate && !proyecto?.fee_concepts?.some(c => c.concepto === "honorarios")) {
      // "Todo el tiempo" - use pre-calculated honorarios_monto
      honorarios = proyecto?.honorarios_monto || 0;
    } else {
      honorarios = calculateHonorariosFromRecords({
      feeConcepts: proyecto?.fee_concepts, convert: feeBudgetConvert(proyecto),
        proyectoId: String(args.proyecto_id),
        modo: proyecto?.honorarios_modo,
        porcentaje: proyecto?.honorarios_porcentaje,
        excludedPartidas: proyecto?.excluded_partidas_honorarios,
        transactions: filteredTransactions,
        pagos: periodPagos,
        partidas: allPartidas,
      });
    }

    const indirectos = calculateBudgetIndirectos(proyecto, allPartidas, filteredTransactions, periodPagos);
    if (!startDate) {
      const honorariosActual = proyecto?.fee_concepts?.some(c => c.concepto === "honorarios") ? honorarios : proyecto?.honorarios_monto;
      gasto = calculatePresupuestoMetrics(allPartidas, honorariosActual, indirectos).gasto_total;
    } else {
      gasto += indirectos.automaticos - indirectos.manualesSustituidos;
    }
    por_ejercer = presupuesto_aprobado - gasto;
    return {
      indirectos: indirectos.automaticos,
      gasto,
      por_ejercer,
      honorarios,
      presupuesto_aprobado,
    };
  },
});

// Manual mutation to recalculate metrics for a proyecto
// Useful for initialization or fixing data issues
export const recalculate = mutation({
  args: {
    proyecto_id: v.id("desarrollos"),
  },
  handler: async (ctx, args) => {
    const proyecto = await ctx.db.get(args.proyecto_id);
    const needsFeeRecords = proyecto?.indirectos_porcentaje !== undefined || Boolean(proyecto?.fee_concepts?.length);
    const partidas = needsFeeRecords
      ? await ctx.db
          .query("partidas")
          .withIndex("by_proyecto_nivel_nombre", (q) => q.eq("proyecto", args.proyecto_id))
          .collect()
      : await ctx.db
          .query("partidas")
          .withIndex("by_nivel_proyecto", (q) => q.eq("nivel", 1).eq("proyecto", args.proyecto_id))
          .collect();
    const indirectos = await getBudgetIndirectos(ctx, proyecto, { partidas }, false);
    const honorariosActual = indirectos.honorariosMontoActual ?? proyecto?.honorarios_monto;
    const { presupuesto_original, presupuesto_aprobado, gasto_total, por_gastar } =
      calculatePresupuestoMetrics(partidas, honorariosActual, indirectos);
    
    // Check if meticas_presupuesto already exists for this proyecto
    const existingMetrics = await ctx.db
      .query("meticas_presupuesto")
      .withIndex("by_proyecto", (q) => q.eq("proyecto", args.proyecto_id))
      .first();
    
    if (existingMetrics) {
      // Update existing record
      await ctx.db.patch(existingMetrics._id, {
        presupuesto_original,
        presupuesto_aprobado,
        gasto_total,
        por_gastar
      });
      return { success: true, operation: "updated", metrics: existingMetrics._id };
    } else {
      // Create new record
      const newMetrics = await ctx.db.insert("meticas_presupuesto", {
        proyecto: args.proyecto_id,
        presupuesto_original,
        presupuesto_aprobado,
        gasto_total,
        por_gastar
      });
      return { success: true, operation: "created", metrics: newMetrics };
    }
  },
});
