import { isTransactionDocument } from "../../transactionDocumentRules";
import { mapReadBatches } from "../../queryReads";
import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import type { Doc } from "../../_generated/dataModel";
import { assertAdmin } from "../../permissions";
import { queryDef } from "../endpointDef";
import { hydratePagosForMatchingPartidas } from "./lineItemHelpers";
import { loadProviderSummaries } from "./tableFilterHelpers";

// Get aggregated payment data by partida (for backward compatibility with existing views)
export const getByPartidaNameDef = queryDef({
  args: {
    partida_name: v.string(),
    proyecto_id: v.optional(v.id("desarrollos")),
  },
  handler: async (ctx, args) => {
    const matchingPartidas = args.proyecto_id
      ? await ctx.db
          .query("partidas")
          .withIndex("by_nombre_proyecto", (q) =>
            q.eq("nombre", args.partida_name).eq("proyecto", args.proyecto_id)
          )
          .collect()
      : await ctx.db
          .query("partidas")
          .withIndex("by_nombre_proyecto", (q) => q.eq("nombre", args.partida_name))
          .collect();

    return hydratePagosForMatchingPartidas(ctx, matchingPartidas, args.proyecto_id);
  },
});

// Get aggregated payment data by familia (for backward compatibility)
export const getByFamiliaDef = queryDef({
  args: {
    partida_name: v.string(),
    familia_name: v.string(),
    proyecto_id: v.optional(v.id("desarrollos")),
  },
  handler: async (ctx, args) => {
    const matchingPartidas = args.proyecto_id
      ? await ctx.db
          .query("partidas")
          .withIndex("by_nombre_familia_proyecto", (q) =>
            q.eq("nombre", args.partida_name)
             .eq("familia", args.familia_name)
             .eq("proyecto", args.proyecto_id)
          )
          .collect()
      : await ctx.db
          .query("partidas")
          .withIndex("by_nombre_familia_proyecto", (q) =>
            q.eq("nombre", args.partida_name).eq("familia", args.familia_name)
          )
          .collect();

    return hydratePagosForMatchingPartidas(ctx, matchingPartidas, args.proyecto_id);
  },
});

// Get all line items (pagos) for a specific partida_id
export const getByPartidaIdDef = queryDef({
  args: {
    partida_id: v.id("partidas"),
  },
  handler: async (ctx, args) => {
    const payments = await ctx.db
      .query("pagos")
      .withIndex("by_partida_id", (q) => q.eq("partida_id", args.partida_id))
      .collect();

    const txIds = [...new Set(payments.map((pago) => pago.transaccion_id))];
    const txs = await mapReadBatches(
      txIds,
      (id): Promise<Doc<"transacciones"> | null> => ctx.db.get(id),
    );
    const txById = new Map(txs.flatMap((tx) => (tx ? [[String(tx._id), tx] as const] : [])));

    return payments.map((pago) => ({
      ...pago,
      transaction: txById.get(String(pago.transaccion_id)) ?? null,
    }));
  },
});

// Paginated admin table query. Loading every transaction and then querying its
// related records exceeded Convex's read limit once the dataset grew, so the
// enrichment is intentionally limited to the current page.
export const getAllWithDetailsDef = queryDef({
  args: {
    paginationOpts: paginationOptsValidator,
    proveedor_id: v.optional(v.id("proveedores")),
  },
  handler: async (ctx, args) => {
    await assertAdmin(ctx);
    const result = args.proveedor_id
      ? await ctx.db
          .query("transacciones")
          .withIndex("by_proveedor", (q) => q.eq("proveedor_id", args.proveedor_id))
          .order("desc")
          .paginate(args.paginationOpts)
      : await ctx.db
          .query("transacciones")
          .order("desc")
          .paginate(args.paginationOpts);

    const projectIds = [...new Set(result.page.map((transaction) => transaction.proyecto))];
    const [projects, providerSummaries, lineItemGroups, documentGroups] = await Promise.all([
      mapReadBatches(projectIds, (projectId): Promise<Doc<"desarrollos"> | null> => ctx.db.get(projectId)),
      loadProviderSummaries(
        ctx,
        result.page.flatMap((transaction) => transaction.proveedor_id ? [transaction.proveedor_id] : []),
      ),
      mapReadBatches(
        result.page,
        (transaction): Promise<Doc<"pagos">[]> =>
          ctx.db
            .query("pagos")
            .withIndex("by_transaccion", (q) => q.eq("transaccion_id", transaction._id))
            .collect(),
      ),
      mapReadBatches(
        result.page,
        (transaction): Promise<Doc<"documentos">[]> =>
          ctx.db
            .query("documentos")
            .withIndex("by_transaccion", (q) => q.eq("transaccion_id", transaction._id))
            .collect(),
      ),
    ]);
    const projectsById = new Map(
      projects
        .filter((project): project is NonNullable<typeof project> => project !== null)
        .map((project) => [project._id, project]),
    );

    const transactionsWithDetails = result.page.map((transaction, index) => ({
      ...transaction,
      proveedor: transaction.proveedor_id
        ? providerSummaries.get(transaction.proveedor_id) ?? null
        : null,
      proyectoNombre: projectsById.get(transaction.proyecto)?.nombre,
      lineItemsCount: lineItemGroups[index].length,
      documentsCount: documentGroups[index].filter(isTransactionDocument).length,
    }));

    return {
      ...result,
      page: transactionsWithDetails,
    };
  },
});

// Get progress chart data for a project (cumulative spending over time)
export const getProgressChartDataDef = queryDef({
  args: {
    proyecto_id: v.id("desarrollos"),
  },
  handler: async (ctx, args) => {
    // Get all partidas for the project to calculate total budget
    const partidas = await ctx.db
      .query("partidas")
      .withIndex("by_proyecto_nivel_nombre", (q) => q.eq("proyecto", args.proyecto_id))
      .collect();

    const totalPresupuestoAprobado = partidas.reduce(
      (sum, p) => sum + (p.presupuesto_aprobado || 0),
      0
    );

    // Get all transactions for the project sorted by date (ascending)
    const transactions = await ctx.db
      .query("transacciones")
      .withIndex("by_proyecto", (q) => q.eq("proyecto", args.proyecto_id))
      .collect();

    // Sort transactions by date (handle both DD/MM/YYYY and YYYY-MM-DD formats)
    const sortedTransactions = transactions.sort((a, b) => {
      const parseDate = (dateStr: string | undefined) => {
        if (!dateStr) return 0;
        
        // Handle "DD/MM/YYYY" format
        if (dateStr.includes('/')) {
          const parts = dateStr.split('/').map(Number);
          if (parts.length !== 3) return 0;
          const [day, month, year] = parts;
          return new Date(year, month - 1, day).getTime();
        }
        
        // Handle "YYYY-MM-DD" format (ISO)
        if (dateStr.includes('-')) {
          const parts = dateStr.split('-').map(Number);
          if (parts.length !== 3) return 0;
          const [year, month, day] = parts;
          return new Date(year, month - 1, day).getTime();
        }
        
        return 0;
      };
      return parseDate(a.fecha) - parseDate(b.fecha);
    });

    // Create cumulative data points
    const dataPoints: Array<{
      date: string;
      gastoProgramado: number;
      gastoTotal: number;
      avanceReal: number;
    }> = [];

    let cumulativeGasto = 0;

    for (let i = 0; i < sortedTransactions.length; i++) {
      const transaction = sortedTransactions[i];
      
      // Skip transactions without a valid date
      if (!transaction.fecha || typeof transaction.fecha !== 'string') {
        console.warn('Transaction missing fecha:', transaction._id);
        continue;
      }
      
      // Only count "Pagado" transactions
      if (transaction.status === "Pagado") {
        cumulativeGasto += transaction.monto_total;
      }

      // Calculate programmed spending (linear projection from 0 to total budget)
      const progress = (i + 1) / sortedTransactions.length;
      const gastoProgramado = totalPresupuestoAprobado * progress;

      // Calculate real progress percentage
      const avanceReal = totalPresupuestoAprobado > 0 
        ? (cumulativeGasto / totalPresupuestoAprobado) * 100 
        : 0;

      // Format date as "DD Mon YYYY" with full year for better compatibility
      // Handle both "DD/MM/YYYY" and "YYYY-MM-DD" formats
      let day: string, month: string, year: string;
      
      if (transaction.fecha.includes('/')) {
        // Format: "DD/MM/YYYY"
        const parts = transaction.fecha.split('/');
        if (parts.length !== 3) {
          console.warn('Invalid fecha format (expected DD/MM/YYYY):', transaction.fecha);
          continue;
        }
        [day, month, year] = parts;
      } else if (transaction.fecha.includes('-')) {
        // Format: "YYYY-MM-DD"
        const parts = transaction.fecha.split('-');
        if (parts.length !== 3) {
          console.warn('Invalid fecha format (expected YYYY-MM-DD):', transaction.fecha);
          continue;
        }
        [year, month, day] = parts;
      } else {
        console.warn('Invalid fecha format (unknown format):', transaction.fecha);
        continue;
      }
      
      const monthNames = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
      const monthName = monthNames[parseInt(month, 10) - 1] || 'Ene';
      const dateLabel = `${day} ${monthName} ${year}`;

      dataPoints.push({
        date: dateLabel,
        gastoProgramado,
        gastoTotal: cumulativeGasto,
        avanceReal,
      });
    }

    return dataPoints;
  },
});

// Get chart data for a specific familia (e.g., MANO DE OBRA, HONORARIOS)
// Now supports optional filtering by partida names, familia names, and sub-partida names
export const getFamiliaChartDataDef = queryDef({
  args: {
    proyecto_id: v.id("desarrollos"),
    familia: v.optional(v.string()), // Made optional for flexibility
    partidas: v.optional(v.array(v.string())), // Filter by specific partida names
    familias: v.optional(v.array(v.string())), // Filter by specific familia names
    sub_partidas: v.optional(v.array(v.string())), // Filter by specific sub-partida names
  },
  handler: async (ctx, args) => {
    // Get all partidas for this project
    const partidas = await ctx.db
      .query("partidas")
      .withIndex("by_proyecto_nivel_nombre", (q) => q.eq("proyecto", args.proyecto_id))
      .collect();

    // Apply filters based on provided criteria
    let filteredPartidas = partidas;

    // Filter by partida names (nivel 1)
    if (args.partidas && args.partidas.length > 0) {
      filteredPartidas = filteredPartidas.filter(p => 
        args.partidas!.includes(p.nombre) || 
        args.partidas!.includes(p.partida_nombre || "")
      );
    }

    // Filter by familia names
    if (args.familias && args.familias.length > 0) {
      filteredPartidas = filteredPartidas.filter(p => args.familias!.includes(p.familia));
    } else if (args.familia) {
      // Backward compatibility: use single familia if provided
      filteredPartidas = filteredPartidas.filter(p => p.familia === args.familia);
    }

    // Filter by sub-partida names
    if (args.sub_partidas && args.sub_partidas.length > 0) {
      filteredPartidas = filteredPartidas.filter(p => args.sub_partidas!.includes(p.sub_partida));
    }

    const partidaIds = filteredPartidas.map(p => p._id);

    if (partidaIds.length === 0) {
      return { dataPoints: [], total: 0 };
    }

    // Get all pagos for these partidas
    const allPagos: Array<{
      monto: number;
      transaction: {
        fecha: string;
        status: string;
      };
    }> = [];

    const paymentGroups = await mapReadBatches(partidaIds, partidaId => ctx.db
        .query("pagos")
        .withIndex("by_partida_id", (q) => q.eq("partida_id", partidaId))
        .collect());
    const transactionIds = [...new Set(paymentGroups.flatMap(pagos => pagos.map(pago => pago.transaccion_id)))];
    const transactions = await mapReadBatches(transactionIds, id => ctx.db.get(id));
    const transactionsById = new Map(transactionIds.map((id, index) => [id, transactions[index]]));

    // Keep the original partida/payment ordering so equal-date chart points
    // and floating point accumulation remain unchanged.
    for (const pagos of paymentGroups) {
      for (const pago of pagos) {
        const transaction = transactionsById.get(pago.transaccion_id);
        if (transaction && transaction.status === "Pagado") {
          allPagos.push({
            monto: pago.monto,
            transaction,
          });
        }
      }
    }

    // Sort by transaction date (handle both DD/MM/YYYY and YYYY-MM-DD formats)
    const sortedPagos = allPagos.sort((a, b) => {
      const parseDate = (dateStr: string) => {
        // Handle "DD/MM/YYYY" format
        if (dateStr.includes('/')) {
          const [day, month, year] = dateStr.split('/').map(Number);
          return new Date(year, month - 1, day).getTime();
        }
        // Handle "YYYY-MM-DD" format (ISO)
        if (dateStr.includes('-')) {
          const [year, month, day] = dateStr.split('-').map(Number);
          return new Date(year, month - 1, day).getTime();
        }
        return 0;
      };
      return parseDate(a.transaction.fecha) - parseDate(b.transaction.fecha);
    });

    // Create cumulative data points
    const dataPoints: Array<{
      date: string;
      monto: number;
    }> = [];

    let cumulativeMonto = 0;

    for (let i = 0; i < sortedPagos.length; i++) {
      const pago = sortedPagos[i];
      cumulativeMonto += pago.monto;

      // Preserve the year so the chart cannot merge or interleave different years.
      let day: string, month: string, year: string;
      
      if (pago.transaction.fecha.includes('/')) {
        // Format: "DD/MM/YYYY"
        [day, month, year] = pago.transaction.fecha.split('/');
      } else {
        // Format: "YYYY-MM-DD"
        [year, month, day] = pago.transaction.fecha.split('-');
      }

      const dateLabel = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;

      dataPoints.push({
        date: dateLabel,
        monto: cumulativeMonto,
      });
    }

    return {
      dataPoints,
      total: cumulativeMonto,
    };
  },
});

export const getTopVariancePartidasDef = queryDef({
  args: {
    proyecto_id: v.id("desarrollos"),
  },
  handler: async (ctx, args) => {
    const partidas = await ctx.db
      .query("partidas")
      .withIndex("by_nivel_proyecto", (q) => q.eq("nivel", 1).eq("proyecto", args.proyecto_id))
      .collect();

    return partidas
      .map((partida) => {
        const presupuesto = Number.isFinite(partida.presupuesto_aprobado) ? partida.presupuesto_aprobado : 0;
        const pagado = Number.isFinite(partida.pagado) ? partida.pagado : 0;
        const varianza = pagado - presupuesto;
        const avance = presupuesto > 0 ? (pagado / presupuesto) * 100 : null;

        return {
          id: partida._id,
          partida: partida.nombre?.trim() || "Sin partida",
          presupuesto,
          pagado,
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
  },
});
