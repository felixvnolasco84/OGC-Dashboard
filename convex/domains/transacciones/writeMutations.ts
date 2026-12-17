import { isBitacoraDocument } from "../../transactionDocumentRules";
import type { Infer } from "convex/values";
import { assertBudgetReady } from "../../budgetImportGuard";
import type { MutationCtx } from "../../_generated/server";
import { applyProyectoMonedaCountDeltas, syncAfterBulkTransactionCreate } from "../../functions";
import { v } from "convex/values";
import type { Doc } from "../../_generated/dataModel";
import { assertCanWrite, checkDesarrolloAccess } from "../../permissions";
import { normalizeCostText } from "../../costRules";
import { resolveAccountForTransaction } from "../../paymentAccounts";
import { normalizePaymentMethod } from "../../paymentAccountRules";
import { markInvoicesStaleForTransaction, transactionChangeInvalidatesInvoice } from "../../invoiceIntegrity";
import { updateProviderStatsForTransactionChange } from "../../providerStats";
import {
  applyPaymentEdit,
  loadEditContext,
  preparePaymentEdit,
  paymentEditValidators,
} from "../../paymentEdit";
import { repairProjectPaymentTotals } from "../../budgetMaintenance";
import { diffFields, recordEntityHistory } from "../../changeHistory";
import { syncLinkedEstimacionPaymentStatus } from "../requisiciones/estimacionSync";
import { mutationDef, queryDef } from "../endpointDef";
import { assertTransactionTotal, prepareTransactionLineItems, validateTransactionWrite } from "./lineItemHelpers";

export const getEditContextDef = queryDef({
  args: { id: v.id("transacciones") },
  handler: async (ctx, { id }) => {
    try { return { status: "ready" as const, context: await loadEditContext(ctx, id) }; }
    catch (error) { return { status: "error" as const, message: error instanceof Error ? error.message : "No se pudo cargar la transacción." }; }
  },
});

export const previewEditDef = queryDef({
  args: { ...paymentEditValidators, expectedSource: v.string() },
  handler: async (ctx, { expectedSource, ...draft }) => {
    try {
      const context = await loadEditContext(ctx, draft.id);
      if (context.source !== expectedSource) return { status: "conflict" as const, message: "La transacción cambió mientras editabas. Conservamos tu borrador; actualiza la base y vuelve a revisar." };
      return (await preparePaymentEdit(ctx, draft)).review;
    } catch (error) { return { status: "error" as const, message: error instanceof Error ? error.message : "No se pudo revisar el impacto." }; }
  },
});

// Deliberately raw: all sources and derived records are written together once.
export const saveEditDef = mutationDef({
  args: { ...paymentEditValidators, expectedSource: v.string(), expectedScope: v.string() },
  handler: (ctx, { expectedSource, expectedScope, ...draft }) => applyPaymentEdit(ctx, draft, expectedScope, expectedSource),
});

// Create a transaction with multiple line items (concepts)
export const createBudgetTransactionRecordArgs = v.object({
    proyecto: v.id("desarrollos"),
    proveedor_id: v.optional(v.id("proveedores")),
    requisicion_id: v.optional(v.id("requisiciones")),
    subcontratista_id: v.optional(v.id("subcontratistas")),
    import_batch_id: v.optional(v.id("transaction_import_batches")),
    import_source_key: v.optional(v.string()),
    import_signature: v.optional(v.string()),
    allow_duplicate_signature: v.optional(v.boolean()),
    concepto_adicional: v.optional(v.string()),
    monto_total: v.number(),
    fecha: v.string(),
    tipo_pago: v.string(),
    moneda: v.string(),
    tipo_cambio: v.string(),
    status: v.string(),
    categoria: v.optional(v.string()),
    banco: v.optional(v.string()),
    tarjeta: v.optional(v.string()),
    numero_cuenta: v.optional(v.string()),
    clabe: v.optional(v.string()),
    payment_account_id: v.optional(v.id("payment_accounts")),
    numero_transferencia: v.optional(v.string()),
    codigo_referencia: v.optional(v.string()),
    factura: v.optional(v.string()),
    comprobante: v.optional(v.string()),
    presupuesto_archivo: v.optional(v.string()),
    // Array of line items
    lineItems: v.array(
      v.object({
        partida_id: v.id("partidas"),
        partida: v.string(),
        familia: v.string(),
        sub_partida: v.string(),
        monto: v.number(),
      })
    ),
  });

export async function createBudgetTransactionRecord(ctx: MutationCtx, args: Infer<typeof createBudgetTransactionRecordArgs>) {
    const { user: actor } = await validateTransactionWrite(ctx, args.proyecto, args.proveedor_id, true);
    const { lineItems, allow_duplicate_signature, ...transactionData } = args;
    transactionData.concepto_adicional = transactionData.concepto_adicional?.trim() || undefined;
    if (transactionData.payment_account_id) {
      const account = await resolveAccountForTransaction(ctx, {
        projectId: args.proyecto, providerId: args.proveedor_id,
        method: args.tipo_pago, accountId: transactionData.payment_account_id,
      });
      transactionData.banco = account.banco;
      transactionData.numero_cuenta = account.numero_cuenta;
      transactionData.clabe = account.clabe;
    }

    if (transactionData.import_batch_id && transactionData.import_source_key) {
      const existing = await ctx.db
        .query("transacciones")
        .withIndex("by_import_batch_source", (q) =>
          q.eq("import_batch_id", transactionData.import_batch_id)
            .eq("import_source_key", transactionData.import_source_key)
        )
        .first();
      if (existing) return { transaccionId: existing._id, pagoIds: [], duplicate: true };
    }
    if (transactionData.import_signature && !allow_duplicate_signature) {
      const duplicate = await ctx.db
        .query("transacciones")
        .withIndex("by_proyecto_import_signature", (q) =>
          q.eq("proyecto", args.proyecto).eq("import_signature", transactionData.import_signature)
        )
        .first();
      if (duplicate) throw new Error("La transacción coincide con una importación existente.");
    }
    const preparedLineItems = await prepareTransactionLineItems(
      ctx,
      args.proyecto,
      args.monto_total,
      lineItems,
    );

    // Normalize fecha to DD/MM/YYYY if it arrives as YYYY-MM-DD (from HTML date input)
    if (transactionData.fecha && transactionData.fecha.includes("-")) {
      const [year, month, day] = transactionData.fecha.split("-");
      transactionData.fecha = `${day}/${month}/${year}`;
    }

    // Create the parent transaction
    const transaccionId = await ctx.db.insert("transacciones", transactionData);
    await updateProviderStatsForTransactionChange(ctx, null, transactionData);

    // Create all line items referencing this transaction
    const pagoIds = [];
    const uniqueHierarchies = new Map<string, { partida: string; familia: string; sub_partida: string }>();
    
    for (const item of preparedLineItems) {
      const pagoId = await ctx.db.insert("pagos", {
        transaccion_id: transaccionId,
        partida_id: item.partida_id,
        proyecto_id: args.proyecto,
        concepto: item.concepto,
        concepto_normalizado: normalizeCostText(item.concepto),
        partida_nombre_snapshot: item.partida_nombre_snapshot,
        familia_snapshot: item.familia_snapshot,
        sub_partida_snapshot: item.sub_partida_snapshot,
        classification_status: "mapped",
        monto: item.monto,
      });
      pagoIds.push(pagoId);
      
      // Collect unique hierarchies (partida > familia > sub_partida combinations)
      const hierarchyKey = `${item.partida}|${item.familia}|${item.sub_partida}`;
      if (!uniqueHierarchies.has(hierarchyKey)) {
        uniqueHierarchies.set(hierarchyKey, {
          partida: item.partida,
          familia: item.familia,
          sub_partida: item.sub_partida,
        });
      }
    }

    // Note: Individual triggers will still fire for each pago insert
    // The optimization in updatePagadoForHierarchy (using indexed queries)
    // ensures each trigger execution is efficient
    
    console.log(`Created transaction with ${pagoIds.length} line items affecting ${uniqueHierarchies.size} unique hierarchies`);

    await recordEntityHistory(ctx, {
      entity_type: "transaccion",
      entity_id: String(transaccionId),
      entity_label: transactionData.factura || transactionData.codigo_referencia || transactionData.categoria || "Transacción",
      proyecto: args.proyecto,
      action: "created",
      changes: diffFields(
        {},
        transactionData,
        ["monto_total", "moneda", "fecha", "status", "tipo_pago", "categoria", "proveedor_id", "factura"],
      ),
      actor,
    });

    return {
      transaccionId,
      pagoIds,
      duplicate: false,
    };
}

export const createTransactionDef = mutationDef({ args: createBudgetTransactionRecordArgs, handler: async (ctx, args) => { await assertBudgetReady(ctx, args.proyecto); return createBudgetTransactionRecord(ctx, args); } });

// Bulk version of createTransaction that bypasses per-item triggers.
// Inserts all records first, then runs hierarchy/metrics updates once.
// Use this for bulk uploads to avoid exceeding the 32K document read limit.
export const createTransactionBulkDef = mutationDef({
  args: {
    proyecto: v.id("desarrollos"),
    proveedor_id: v.optional(v.id("proveedores")),
    import_batch_id: v.optional(v.id("transaction_import_batches")),
    import_source_key: v.optional(v.string()),
    import_signature: v.optional(v.string()),
    allow_duplicate_signature: v.optional(v.boolean()),
    concepto_adicional: v.optional(v.string()),
    monto_total: v.number(),
    fecha: v.string(),
    tipo_pago: v.string(),
    moneda: v.string(),
    tipo_cambio: v.string(),
    status: v.string(),
    categoria: v.optional(v.string()),
    banco: v.optional(v.string()),
    tarjeta: v.optional(v.string()),
    numero_cuenta: v.optional(v.string()),
    clabe: v.optional(v.string()),
    numero_transferencia: v.optional(v.string()),
    codigo_referencia: v.optional(v.string()),
    factura: v.optional(v.string()),
    comprobante: v.optional(v.string()),
    presupuesto_archivo: v.optional(v.string()),
    lineItems: v.array(
      v.object({
        partida_id: v.id("partidas"),
        partida: v.string(),
        familia: v.string(),
        sub_partida: v.string(),
        monto: v.number(),
      })
    ),
  },
  handler: async (ctx, args) => {
    const { user: actor } = await validateTransactionWrite(ctx, args.proyecto, args.proveedor_id);
    const { lineItems, allow_duplicate_signature, ...transactionData } = args;
    transactionData.concepto_adicional = transactionData.concepto_adicional?.trim() || undefined;

    if (transactionData.import_batch_id && transactionData.import_source_key) {
      const existing = await ctx.db
        .query("transacciones")
        .withIndex("by_import_batch_source", (q) =>
          q.eq("import_batch_id", transactionData.import_batch_id)
            .eq("import_source_key", transactionData.import_source_key)
        )
        .first();
      if (existing) return { transaccionId: existing._id, pagoIds: [], duplicate: true };
    }
    if (transactionData.import_signature && !allow_duplicate_signature) {
      const duplicate = await ctx.db
        .query("transacciones")
        .withIndex("by_proyecto_import_signature", (q) =>
          q.eq("proyecto", args.proyecto).eq("import_signature", transactionData.import_signature)
        )
        .first();
      if (duplicate) throw new Error("La transacción coincide con una importación existente.");
    }
    const preparedLineItems = await prepareTransactionLineItems(
      ctx,
      args.proyecto,
      args.monto_total,
      lineItems,
    );

    // Normalize fecha to DD/MM/YYYY if it arrives as YYYY-MM-DD
    let normalizedFecha = transactionData.fecha;
    if (normalizedFecha.includes("-")) {
      const [year, month, day] = normalizedFecha.split("-");
      normalizedFecha = `${day}/${month}/${year}`;
    }

    // Insert transaction (raw DB, no trigger)
    const transaccionId = await ctx.db.insert("transacciones", {
      ...transactionData,
      fecha: normalizedFecha,
    });
    await updateProviderStatsForTransactionChange(ctx, null, transactionData);

    // Insert all line items (raw DB, no triggers)
    const pagoIds = [];
    for (const item of preparedLineItems) {
      const pagoId = await ctx.db.insert("pagos", {
        transaccion_id: transaccionId,
        partida_id: item.partida_id,
        proyecto_id: args.proyecto,
        concepto: item.concepto,
        concepto_normalizado: normalizeCostText(item.concepto),
        partida_nombre_snapshot: item.partida_nombre_snapshot,
        familia_snapshot: item.familia_snapshot,
        sub_partida_snapshot: item.sub_partida_snapshot,
        classification_status: "mapped",
        monto: item.monto,
      });
      pagoIds.push(pagoId);
    }

    // Unified post-write reconciliation: updates currency counts, applies
    // paid deltas (or full fee repair), and refreshes honorarios/metrics once.
    await syncAfterBulkTransactionCreate(ctx, {
      proyecto: args.proyecto,
      moneda: transactionData.moneda,
      status: transactionData.status,
      lineItems: preparedLineItems,
    });

    console.log(`[Bulk] Created transaction with ${pagoIds.length} line items`);

    await recordEntityHistory(ctx, {
      entity_type: "transaccion",
      entity_id: String(transaccionId),
      entity_label: transactionData.factura || transactionData.codigo_referencia || transactionData.categoria || "Transacción",
      proyecto: args.proyecto,
      action: "created",
      reason: "Carga masiva",
      changes: diffFields(
        {},
        { ...transactionData, fecha: normalizedFecha },
        ["monto_total", "moneda", "fecha", "status", "tipo_pago", "categoria", "proveedor_id", "factura"],
      ),
      actor,
    });

    return { transaccionId, pagoIds, duplicate: false };
  },
});

// Update transaction details (not the line items)
export const updateTransactionDef = mutationDef({
  args: {
    id: v.id("transacciones"),
    proveedor_id: v.optional(v.union(v.id("proveedores"), v.null())),
    monto_total: v.optional(v.number()),
    fecha: v.optional(v.string()),
    tipo_pago: v.optional(v.string()),
    moneda: v.optional(v.string()),
    tipo_cambio: v.optional(v.string()),
    status: v.optional(v.string()),
    categoria: v.optional(v.string()),
    banco: v.optional(v.string()),
    tarjeta: v.optional(v.string()),
    numero_cuenta: v.optional(v.string()),
    clabe: v.optional(v.string()),
    payment_account_id: v.optional(v.union(v.id("payment_accounts"), v.null())),
    numero_transferencia: v.optional(v.string()),
    codigo_referencia: v.optional(v.string()),
    factura: v.optional(v.string()),
    comprobante: v.optional(v.string()),
    presupuesto_archivo: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { id, ...updateData } = args;

    const existingTransaction = await ctx.db.get(id);
    if (!existingTransaction) {
      throw new Error("Transaction not found");
    }
    const { user: actor } = await validateTransactionWrite(ctx, existingTransaction.proyecto, updateData.proveedor_id);
    if (updateData.monto_total !== undefined) {
      const lineItems = await ctx.db
        .query("pagos")
        .withIndex("by_transaccion", (q) => q.eq("transaccion_id", id))
        .collect();
      assertTransactionTotal(updateData.monto_total, lineItems);
    }

    // Filter out undefined values
    const cleanUpdateData: Record<string, unknown> = Object.fromEntries(
      Object.entries(updateData).filter(([, value]) => value !== undefined)
    );
    if (updateData.proveedor_id === null) {
      cleanUpdateData.proveedor_id = undefined;
    }
    const effectiveProviderId = updateData.proveedor_id === undefined
      ? existingTransaction.proveedor_id : updateData.proveedor_id || undefined;
    const effectiveMethod = updateData.tipo_pago ?? existingTransaction.tipo_pago;
    const providerChanged = updateData.proveedor_id !== undefined &&
      String(effectiveProviderId || "") !== String(existingTransaction.proveedor_id || "");
    const bankDetailsChanged = updateData.banco !== undefined || updateData.numero_cuenta !== undefined || updateData.clabe !== undefined;
    if (updateData.payment_account_id) {
      const account = await resolveAccountForTransaction(ctx, {
        projectId: existingTransaction.proyecto, providerId: effectiveProviderId,
        method: effectiveMethod, accountId: updateData.payment_account_id,
      });
      cleanUpdateData.banco = account.banco;
      cleanUpdateData.numero_cuenta = account.numero_cuenta;
      cleanUpdateData.clabe = account.clabe;
    } else if (updateData.payment_account_id === null || providerChanged ||
      (existingTransaction.payment_account_id && (bankDetailsChanged || !normalizePaymentMethod(effectiveMethod)))) {
      cleanUpdateData.payment_account_id = undefined;
    }

    if (transactionChangeInvalidatesInvoice(existingTransaction, updateData)) {
      await markInvoicesStaleForTransaction(ctx, id);
    }

    await updateProviderStatsForTransactionChange(ctx, existingTransaction, {
      ...existingTransaction,
      proveedor_id: updateData.proveedor_id === null
        ? undefined
        : updateData.proveedor_id ?? existingTransaction.proveedor_id,
      monto_total: updateData.monto_total ?? existingTransaction.monto_total,
    });

    await ctx.db.patch(
      id,
      cleanUpdateData as Partial<
        Omit<Doc<"transacciones">, "_id" | "_creationTime" | "proyecto">
      >
    );
    const afterTransaction = await ctx.db.get(id);
    if (afterTransaction) {
      const changes = diffFields(
        existingTransaction,
        afterTransaction,
        [
          "proveedor_id",
          "monto_total",
          "fecha",
          "tipo_pago",
          "moneda",
          "tipo_cambio",
          "status",
          "categoria",
          "banco",
          "tarjeta",
          "numero_cuenta",
          "clabe",
          "payment_account_id",
          "numero_transferencia",
          "codigo_referencia",
          "factura",
          "comprobante",
        ],
      );
      await recordEntityHistory(ctx, {
        entity_type: "transaccion",
        entity_id: String(id),
        entity_label: afterTransaction.factura || afterTransaction.codigo_referencia || afterTransaction.categoria || "Transacción",
        proyecto: existingTransaction.proyecto,
        action: changes.length === 1 && changes[0].field === "status" ? "status_changed" : "updated",
        changes,
        actor,
      });
    }
    if (
      existingTransaction.requisicion_id &&
      (updateData.status !== undefined || updateData.monto_total !== undefined)
    ) {
      await syncLinkedEstimacionPaymentStatus(ctx, existingTransaction.requisicion_id, actor, {
        reason: "Transacción vinculada actualizada.",
      });
    }
    return id;
  },
});

// Delete transaction and all its line items
export const deleteTransactionDef = mutationDef({
  args: {
    id: v.id("transacciones"),
  },
  handler: async (ctx, args) => {
    const existingTransaction = await ctx.db.get(args.id);
    if (!existingTransaction) {
      throw new Error("Transaction not found");
    }
    const actor = await assertCanWrite(ctx);
    await assertBudgetReady(ctx, existingTransaction.proyecto);
    if (!(await checkDesarrolloAccess(ctx, existingTransaction.proyecto))) {
      throw new Error("No tienes acceso para modificar este proyecto.");
    }

    await recordEntityHistory(ctx, {
      entity_type: "transaccion",
      entity_id: String(args.id),
      entity_label: existingTransaction.factura || existingTransaction.codigo_referencia || existingTransaction.categoria || "Transacción",
      proyecto: existingTransaction.proyecto,
      action: "deleted",
      changes: diffFields(
        existingTransaction,
        {},
        ["monto_total", "moneda", "fecha", "status", "factura", "proveedor_id"],
      ),
      actor,
    });

    await markInvoicesStaleForTransaction(ctx, args.id);

    // Delete all line items (pagos) associated with this transaction
    const lineItems = await ctx.db
      .query("pagos")
      .withIndex("by_transaccion", (q) => q.eq("transaccion_id", args.id))
      .collect();

    for (const item of lineItems) {
      await ctx.db.delete(item._id);
    }

    // Delete associated documents
    const documents = await ctx.db
      .query("documentos")
      .withIndex("by_transaccion", (q) => q.eq("transaccion_id", args.id))
      .collect();

    for (const doc of documents) {
      if (isBitacoraDocument(doc)) await ctx.db.patch(doc._id, { transaccion_id: undefined });
      else await ctx.db.delete(doc._id);
    }

    // Delete the transaction
    await updateProviderStatsForTransactionChange(ctx, existingTransaction, null);
    await ctx.db.delete(args.id);
    await applyProyectoMonedaCountDeltas(ctx, existingTransaction.proyecto, [[existingTransaction.moneda, -1]]);
    await repairProjectPaymentTotals(ctx, existingTransaction.proyecto);
    if (existingTransaction.requisicion_id) {
      await syncLinkedEstimacionPaymentStatus(ctx, existingTransaction.requisicion_id, actor, {
        reason: "Transacción vinculada eliminada.",
      });
    }
  },
});

// PROVISIONAL: Migration function to transfer values from codigo_referencia to categoria
// This should be run once and then removed
export const migrateCodigoReferenciaToCategoriaDef = mutationDef({
  args: {},
  handler: async (ctx) => {
    // Get all transactions
    const allTransactions = await ctx.db.query("transacciones").collect();
    
    let migratedCount = 0;
    const migrationLog: Array<{
      id: string;
      oldCodigoReferencia: string;
      newCategoria: string;
    }> = [];

    for (const transaction of allTransactions) {
      // Only migrate if:
      // 1. codigo_referencia has a value
      // 2. categoria is empty or undefined
      if (transaction.codigo_referencia && !transaction.categoria) {
        await ctx.db.patch(transaction._id, {
          categoria: transaction.codigo_referencia,
          codigo_referencia: "", // Clear the old field
        });
        
        migratedCount++;
        migrationLog.push({
          id: transaction._id,
          oldCodigoReferencia: transaction.codigo_referencia,
          newCategoria: transaction.codigo_referencia,
        });
      }
    }

    return {
      success: true,
      migratedCount,
      totalTransactions: allTransactions.length,
      migrationLog,
    };
  },
});

// PROVISIONAL: Bulk increment fecha by one day for all transacciones of a proyecto
// Run once from the Convex dashboard, then remove.
export const incrementFechaByOneDayDef = mutationDef({
  args: {
    proyecto_id: v.id("desarrollos"),
  },
  handler: async (ctx, args) => {
    const transactions = await ctx.db
      .query("transacciones")
      .withIndex("by_proyecto", (q) => q.eq("proyecto", args.proyecto_id))
      .collect();

    let updatedCount = 0;
    const log: Array<{ id: string; oldFecha: string; newFecha: string }> = [];

    for (const tx of transactions) {
      if (!tx.fecha) continue;

      // Parse DD/MM/YYYY
      const parts = tx.fecha.split("/");
      if (parts.length !== 3) continue;

      const [day, month, year] = parts.map(Number);
      const date = new Date(year, month - 1, day);
      date.setDate(date.getDate() + 1);

      const newFecha = `${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}/${date.getFullYear()}`;

      await markInvoicesStaleForTransaction(ctx, tx._id);
      await ctx.db.patch(tx._id, { fecha: newFecha });
      updatedCount++;
      log.push({ id: tx._id, oldFecha: tx.fecha, newFecha });
    }

    return {
      success: true,
      updatedCount,
      totalTransactions: transactions.length,
      log,
    };
  },
});
