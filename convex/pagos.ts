import { feeBudgetConvert } from "./indirectosBudget";
import { calculateBudgetIndirectos } from "./indirectosBudget";
/**
 * DEPRECATED: This file maintains backward compatibility with old payment queries.
 * New code should use convex/transacciones.ts which implements the transaction-based model.
 * 
 * OLD MODEL: Individual payments (pagos) with all payment details
 * NEW MODEL: Transactions (parent) with line items (pagos as children)
 */

import { query, mutation as rawMutation } from "./_generated/server";
import { applyPaymentEdit } from "./paymentEdit";
import { v } from "convex/values";
import { Doc, Id } from "./_generated/dataModel";
import { calculateHonorariosFromRecords } from "./honorariosRules";
import { mapReadBatches } from "./queryReads";
import { loadProjectPagos } from "./functions";
import { paginationOptsValidator } from "convex/server";
import { queryDef } from "./domains/endpointDef";

// Type for enriched payment with transaction and partida data
type EnrichedPayment = Doc<"pagos"> & {
  proyecto?: Id<"desarrollos">;
  fecha?: string;
  tipo_pago?: string;
  moneda?: string;
  status?: string;
  banco?: string;
  codigo_referencia?: string;
  partida?: string;
  familia?: string;
  sub_partida?: string;
  administracion?: string;
  transaction?: Doc<"transacciones"> | null;
};

async function loadTransactionsById(
  ctx: { db: any },
  pagos: readonly Doc<"pagos">[],
) {
  const txIds = Array.from(new Set(pagos.map((p) => p.transaccion_id)));
  const transactions = await mapReadBatches(
    txIds,
    (id): Promise<Doc<"transacciones"> | null> => ctx.db.get(id),
  );
  return new Map(
    transactions.flatMap((tx) => (tx ? [[String(tx._id), tx] as const] : [])),
  );
}

async function enrichPagosForPartidas(
  ctx: { db: any },
  matchingPartidas: Doc<"partidas">[],
  proyectoId?: Id<"desarrollos">,
): Promise<EnrichedPayment[]> {
  if (matchingPartidas.length === 0) return [];
  const pagoGroups = await mapReadBatches(
    matchingPartidas,
    (partida): Promise<Doc<"pagos">[]> =>
      ctx.db
        .query("pagos")
        .withIndex("by_partida_id", (q: any) => q.eq("partida_id", partida._id))
        .collect(),
  );
  const flatPairs = matchingPartidas.flatMap((partida, index) =>
    pagoGroups[index].map((pago) => ({ partida, pago })),
  );
  const txById = await loadTransactionsById(
    ctx,
    flatPairs.map((item) => item.pago),
  );

  const result: EnrichedPayment[] = [];
  for (const { partida, pago } of flatPairs) {
    const transaction = txById.get(String(pago.transaccion_id)) ?? null;
    if (proyectoId && transaction?.proyecto !== proyectoId) continue;
    result.push({
      ...pago,
      fecha: transaction?.fecha,
      tipo_pago: transaction?.tipo_pago,
      status: transaction?.status,
      proyecto: transaction?.proyecto,
      partida: partida.nombre,
      familia: partida.familia,
      sub_partida: partida.sub_partida,
      transaction,
    });
  }
  return result;
}

// Backward-compatible query: Get all line items for a project
// Returns pagos enriched with transaction and partida data
export const getByProyecto = query({
  args: {
    proyecto_id: v.id("desarrollos"),
  },
  handler: async (ctx, args) => {
    const [transactions, partidas] = await Promise.all([
      ctx.db
        .query("transacciones")
        .withIndex("by_proyecto", (q) => q.eq("proyecto", args.proyecto_id))
        .collect(),
      ctx.db
        .query("partidas")
        .withIndex("by_proyecto_nivel_nombre", (q) => q.eq("proyecto", args.proyecto_id))
        .collect(),
    ]);
    const pagos = await loadProjectPagos(ctx, args.proyecto_id, transactions);
    const txById = new Map(transactions.map((t) => [String(t._id), t] as const));
    const partidaById = new Map(partidas.map((p) => [String(p._id), p] as const));
    const missingPartidaIds = Array.from(
      new Set(
        pagos
          .map((p) => p.partida_id)
          .filter((id): id is Id<"partidas"> => Boolean(id) && !partidaById.has(String(id))),
      ),
    );
    if (missingPartidaIds.length > 0) {
      const extraPartidas = await mapReadBatches(
        missingPartidaIds,
        (id): Promise<Doc<"partidas"> | null> => ctx.db.get(id),
      );
      for (const partida of extraPartidas) {
        if (partida) partidaById.set(String(partida._id), partida);
      }
    }

    const allPayments: EnrichedPayment[] = [];
    for (const pago of pagos) {
      const transaction = txById.get(String(pago.transaccion_id));
      if (!transaction) continue;
      const partida = pago.partida_id ? partidaById.get(String(pago.partida_id)) ?? null : null;
      allPayments.push({
        ...pago,
        proyecto: transaction.proyecto,
        fecha: transaction.fecha,
        tipo_pago: transaction.tipo_pago,
        moneda: transaction.moneda,
        status: transaction.status,
        banco: transaction.banco,
        codigo_referencia: transaction.codigo_referencia,
        partida: partida?.nombre || "",
        familia: partida?.familia || "",
        sub_partida: partida?.sub_partida || "",
        administracion: partida?.nombre || "",
        transaction,
      });
    }

    return allPayments;
  },
});

// Backward-compatible query: Get line items by partida_id
export const getByPartidaId = query({
  args: {
    partida_id: v.id("partidas"),
  },
  handler: async (ctx, args) => {
    const payments = await ctx.db
      .query("pagos")
      .withIndex("by_partida_id", (q) => q.eq("partida_id", args.partida_id))
      .collect();

    // Enrich with transaction and partida data
    const paymentsWithTransactions = await Promise.all(
      payments.map(async (pago) => {
        const transaction = await ctx.db.get(pago.transaccion_id);
        const partida = pago.partida_id ? await ctx.db.get(pago.partida_id) : null;
        return {
          ...pago,
          // Transaction data
          fecha: transaction?.fecha,
          tipo_pago: transaction?.tipo_pago,
          moneda: transaction?.moneda,
          status: transaction?.status,
          proyecto: transaction?.proyecto,
          // Partida data
          partida: partida?.nombre || "",
          familia: partida?.familia || "",
          sub_partida: partida?.sub_partida || "",
          transaction,
        };
      })
    );

    return paymentsWithTransactions;
  },
});

// Backward-compatible query: Get line items by partida name
export const getByPartidaName = query({
  args: {
    partida_name: v.string(),
    proyecto_id: v.optional(v.id("desarrollos")),
  },
  handler: async (ctx, args) => {
    const proyectoId = args.proyecto_id;
    const matchingPartidas = proyectoId
      ? await ctx.db
          .query("partidas")
          .withIndex("by_nombre_proyecto", (q) =>
            q.eq("nombre", args.partida_name).eq("proyecto", proyectoId)
          )
          .collect()
      : await ctx.db
          .query("partidas")
          .withIndex("by_nombre_proyecto", (q) => q.eq("nombre", args.partida_name))
          .collect();

    return enrichPagosForPartidas(ctx, matchingPartidas, proyectoId);
  },
});

// Backward-compatible query: Get line items by familia
export const getByFamilia = query({
  args: {
    partida_name: v.string(),
    familia_name: v.string(),
    proyecto_id: v.optional(v.id("desarrollos")),
  },
  handler: async (ctx, args) => {
    const proyectoId = args.proyecto_id;
    const matchingPartidas = proyectoId
      ? await ctx.db
          .query("partidas")
          .withIndex("by_nombre_familia_proyecto", (q) =>
            q
              .eq("nombre", args.partida_name)
              .eq("familia", args.familia_name)
              .eq("proyecto", proyectoId)
          )
          .collect()
      : await ctx.db
          .query("partidas")
          .withIndex("by_nombre_familia_proyecto", (q) =>
            q.eq("nombre", args.partida_name).eq("familia", args.familia_name)
          )
          .collect();

    return enrichPagosForPartidas(ctx, matchingPartidas, proyectoId);
  },
});

async function enrichPagosRows(ctx: { db: any }, pagos: readonly Doc<"pagos">[]) {
  const txById = await loadTransactionsById(ctx, pagos);
  const partidaIds = Array.from(
    new Set(pagos.map((p) => p.partida_id).filter((id): id is Id<"partidas"> => Boolean(id))),
  );
  const proyectoIds = Array.from(
    new Set(
      Array.from(txById.values()).map((tx) => tx.proyecto),
    ),
  );
  const [partidas, proyectos] = await Promise.all([
    mapReadBatches(partidaIds, (id): Promise<Doc<"partidas"> | null> => ctx.db.get(id)),
    mapReadBatches(proyectoIds, (id): Promise<Doc<"desarrollos"> | null> => ctx.db.get(id)),
  ]);
  const partidaById = new Map(
    partidas.flatMap((p) => (p ? [[String(p._id), p] as const] : [])),
  );
  const proyectoById = new Map(
    proyectos.flatMap((p) => (p ? [[String(p._id), p] as const] : [])),
  );

  return pagos.map((pago) => {
    const transaction = txById.get(String(pago.transaccion_id)) ?? null;
    const partida = pago.partida_id ? partidaById.get(String(pago.partida_id)) ?? null : null;
    const proyecto = transaction?.proyecto
      ? proyectoById.get(String(transaction.proyecto)) ?? null
      : null;

    return {
      ...pago,
      fecha: transaction?.fecha || "",
      tipo_pago: transaction?.tipo_pago || "",
      moneda: transaction?.moneda || "MXN",
      status: transaction?.status || "",
      banco: transaction?.banco,
      codigo_referencia: transaction?.codigo_referencia,
      proyecto: transaction?.proyecto,
      proyectoNombre: proyecto?.nombre || "",
      partida: partida?.partida_nombre || partida?.nombre || "",
      familia: partida?.familia || "",
      sub_partida: partida?.sub_partida || "",
      transaction,
    };
  });
}

// Get all pagos (line items) with enriched transaction and partida data
export const getAll = query({
  args: {},
  handler: async (ctx) => {
    const allPagos = await ctx.db.query("pagos").collect();
    return enrichPagosRows(ctx, allPagos);
  },
});

export const getAllPaginated = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const result = await ctx.db.query("pagos").order("desc").paginate(args.paginationOpts);
    return {
      ...result,
      page: await enrichPagosRows(ctx, result.page),
    };
  },
});

// Get last week's payments grouped by partida_id
// "Last week" = Monday to Sunday of the previous week (not including current week)
export const getLastWeekPaymentsByProject = query({
  args: {
    proyecto_id: v.id("desarrollos"),
  },
  handler: async (ctx, args) => {
    // Calculate last week's date range
    const now = new Date();
    const currentDay = now.getDay(); // 0 = Sunday, 1 = Monday, etc.
    
    // Get Monday of current week
    const mondayThisWeek = new Date(now);
    const daysFromMonday = currentDay === 0 ? 6 : currentDay - 1;
    mondayThisWeek.setDate(now.getDate() - daysFromMonday);
    mondayThisWeek.setHours(0, 0, 0, 0);
    
    // Get Monday of last week
    const mondayLastWeek = new Date(mondayThisWeek);
    mondayLastWeek.setDate(mondayThisWeek.getDate() - 7);
    
    // Get Sunday of last week (end of last week)
    const sundayLastWeek = new Date(mondayThisWeek);
    sundayLastWeek.setDate(mondayThisWeek.getDate() - 1);
    sundayLastWeek.setHours(23, 59, 59, 999);
    
    // Format dates for comparison (YYYY-MM-DD)
    const formatDate = (d: Date) => d.toISOString().split('T')[0];
    const lastWeekStart = formatDate(mondayLastWeek);
    const lastWeekEnd = formatDate(sundayLastWeek);
    
    // Get all transactions for this project
    const transactions = await ctx.db
      .query("transacciones")
      .withIndex("by_proyecto", (q) => q.eq("proyecto", args.proyecto_id))
      .collect();
    
    // Filter transactions from last week
    const lastWeekTransactions = transactions.filter(tx => {
      const txDate = tx.fecha; // Format: YYYY-MM-DD or similar
      return txDate >= lastWeekStart && txDate <= lastWeekEnd;
    });
    
    // Get all pagos for last week transactions and group by partida_id
    const paymentsByPartida: Record<string, number> = {};
    const pagoGroups = await mapReadBatches(
      lastWeekTransactions,
      (transaction): Promise<Doc<"pagos">[]> =>
        ctx.db
          .query("pagos")
          .withIndex("by_transaccion", (q) => q.eq("transaccion_id", transaction._id))
          .collect(),
    );

    for (const pagos of pagoGroups) {
      for (const pago of pagos) {
        const partidaId = pago.partida_id as string;
        paymentsByPartida[partidaId] = (paymentsByPartida[partidaId] || 0) + pago.monto;
      }
    }
    
    return {
      paymentsByPartida,
      weekRange: {
        start: lastWeekStart,
        end: lastWeekEnd,
      },
    };
  },
});

// Get payments grouped by partida_id for a date range
// Dates should be in YYYY-MM-DD format. If both are empty, returns all payments (total).
export const getPaymentsByDateRangeDef = queryDef({
  args: {
    proyecto_id: v.id("desarrollos"),
    start_date: v.optional(v.string()),
    end_date: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    // Get all transactions for this project
    const transactions = await ctx.db
      .query("transacciones")
      .withIndex("by_proyecto", (q) => q.eq("proyecto", args.proyecto_id))
      .collect();

    // Helper: normalize fecha to YYYY-MM-DD for comparison
    const toISO = (fecha: string): string => {
      if (fecha.includes("/")) {
        const [d, m, y] = fecha.split("/");
        return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
      }
      return fecha;
    };

    // Filter transactions by date range (if provided)
    const filtered = (args.start_date || args.end_date)
      ? transactions.filter((tx) => {
          const txDate = toISO(tx.fecha);
          if (args.start_date && txDate < args.start_date) return false;
          if (args.end_date && txDate > args.end_date) return false;
          return true;
        })
      : transactions;

    const [proyecto, partidas] = await Promise.all([
      ctx.db.get(args.proyecto_id),
      ctx.db.query("partidas")
        .withIndex("by_proyecto_nivel_nombre", (q) => q.eq("proyecto", args.proyecto_id))
        .collect(),
    ]);

    // Aggregate pagos by partida_id
    const paymentsByPartida: Record<string, number> = {};
    const periodPagos: Doc<"pagos">[] = [];
    let total = 0;

    // Preserve transaction/payment order (including historical line items).
    const paymentGroups = await mapReadBatches(filtered, transaction => ctx.db
        .query("pagos")
        .withIndex("by_transaccion", (q) => q.eq("transaccion_id", transaction._id))
        .collect());
    for (let index = 0; index < filtered.length; index++) {
      const transaction = filtered[index];
      const pagos = paymentGroups[index];
      periodPagos.push(...pagos);
      if ((proyecto?.indirectos_porcentaje !== undefined || proyecto?.fee_concepts?.length) && transaction.status !== "Pagado") continue;
      for (const pago of pagos) {
        const partidaId = pago.partida_id as string;
        paymentsByPartida[partidaId] = (paymentsByPartida[partidaId] || 0) + pago.monto;
        total += pago.monto;
      }
    }


    const honorarios = calculateHonorariosFromRecords({
      feeConcepts: proyecto?.fee_concepts, convert: feeBudgetConvert(proyecto),
      proyectoId: String(args.proyecto_id),
      modo: proyecto?.honorarios_modo,
      porcentaje: proyecto?.honorarios_porcentaje,
      excludedPartidas: proyecto?.excluded_partidas_honorarios,
      transactions: filtered,
      pagos: periodPagos,
      partidas,
    });

    const indirectos = calculateBudgetIndirectos(proyecto, partidas, filtered, periodPagos);
    for (const [id, amount] of Object.entries(indirectos.sustituidosPorPartida)) {
      paymentsByPartida[id] = (paymentsByPartida[id] || 0) - amount;
    }
    for (const [id, amount] of Object.entries(indirectos.automaticosPorPartida)) {
      paymentsByPartida[id] = (paymentsByPartida[id] || 0) + amount;
    }
    total += indirectos.automaticos - indirectos.manualesSustituidos;
    if (proyecto?.fee_concepts?.some(c => c.concepto === "honorarios")) {
      const sourceId = proyecto.fee_concepts.find(c => c.concepto === "honorarios")!.partida_id;
      const paidIds = new Set(filtered.filter(t => t.status === "Pagado").map(t => String(t._id)));
      const manualHonorarios = periodPagos.filter(p => paidIds.has(String(p.transaccion_id)) && partidas.some(root => (root._id === sourceId || root.nombre.trim().toLowerCase() === "honorarios") && (p.partida_id === root._id || partidas.find(child => child._id === p.partida_id)?.partida_nombre === root.nombre))).reduce((sum,p) => sum + p.monto, 0);
      total += honorarios - manualHonorarios;
    }
    return { paymentsByPartida, total, honorarios, indirectos: indirectos.automaticos, indirectosSustituidosPorPartida: indirectos.sustituidosPorPartida, feeConcepts: indirectos.concepts, feePercentagesByPartida: indirectos.porcentajesPorPartida };
  },
});
export const getPaymentsByDateRange = query(getPaymentsByDateRangeDef);

// Update a pago (line item) amount
export const updatePago = rawMutation({
  args: {
    id: v.id("pagos"),
    monto: v.number(),
  },
  handler: async (ctx, args) => {
    const existingPago = await ctx.db.get(args.id);
    if (!existingPago) {
      throw new Error("Pago not found");
    }

    await applyPaymentEdit(ctx, { id: existingPago.transaccion_id, fields: {}, amounts: [{ id: args.id, monto: args.monto }] });
    return args.id;
  },
});
