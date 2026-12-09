import { v } from "convex/values";
import type { Id } from "../../_generated/dataModel";
import {
  assertAdmin,
  assertCanWrite,
  checkDesarrolloAccess,
  getCurrentUserOrThrow,
} from "../../permissions";
import {
  buildProviderMatchIndex,
  isGenericProviderName,
  normalizeProviderName,
} from "../../providerUtils";
import { markInvoicesStaleForTransaction } from "../../invoiceIntegrity";
import { updateProviderStatsForTransactionChange } from "../../providerStats";
import { recordEntityHistory, serializeHistoryValue } from "../../changeHistory";
import { mutationDef, queryDef } from "../endpointDef";
import {
  PROVIDER_EXCEL_PREVIEW_BATCH_SIZE,
  PROVIDER_EXCEL_SYNC_BATCH_SIZE,
  assertProviderSyncScope,
  classifyTransactionProvider,
  emptyProviderSyncCounts,
  getProviderSyncPage,
  groupProviderSyncRows,
  providerExcelCandidateValidator,
  resolveProviderExcelCandidates,
  summarizeProviderExcelResolutions,
  type ProviderSyncRow,
} from "./providerSyncHelpers";

export const assignProviderBulkDef = mutationDef({
  args: {
    ids: v.array(v.id("transacciones")),
    proveedor_id: v.union(v.id("proveedores"), v.null()),
  },
  handler: async (ctx, args) => {
    const actor = await assertCanWrite(ctx);
    const ids = [...new Set(args.ids)];
    if (ids.length === 0) return { updated: 0 };

    if (args.proveedor_id) {
      const provider = await ctx.db.get(args.proveedor_id);
      if (!provider || provider.merged_into) throw new Error("Proveedor no encontrado.");
      if (provider.archived_at) throw new Error("No se puede asignar un proveedor archivado.");
    }

    const transactions = await Promise.all(ids.map((id) => ctx.db.get(id)));
    if (transactions.some((transaction) => !transaction)) {
      throw new Error("Una o más transacciones ya no existen.");
    }
    const projectIds = new Set(
      transactions.flatMap((transaction) => transaction ? [transaction.proyecto] : [])
    );
    for (const projectId of projectIds) {
      if (!(await checkDesarrolloAccess(ctx, projectId))) {
        throw new Error("No tienes acceso a uno de los proyectos seleccionados.");
      }
    }

    for (const transaction of transactions) {
      if (!transaction) continue;
      if (String(transaction.proveedor_id || "") !== String(args.proveedor_id || "")) {
        await markInvoicesStaleForTransaction(ctx, transaction._id);
      }
      await updateProviderStatsForTransactionChange(ctx, transaction, {
        ...transaction,
        proveedor_id: args.proveedor_id || undefined,
      });
      await ctx.db.patch(transaction._id, {
        proveedor_id: args.proveedor_id || undefined,
        payment_account_id: transaction.proveedor_id === args.proveedor_id
          ? transaction.payment_account_id : undefined,
      });
      if (String(transaction.proveedor_id || "") !== String(args.proveedor_id || "")) {
        await recordEntityHistory(ctx, {
          entity_type: "transaccion",
          entity_id: String(transaction._id),
          entity_label: transaction.factura || transaction.codigo_referencia || transaction.categoria || "Transacción",
          proyecto: transaction.proyecto,
          action: "updated",
          reason: "Asignación masiva de proveedor",
          changes: [{
            field: "proveedor_id",
            old_value: serializeHistoryValue(transaction.proveedor_id),
            new_value: serializeHistoryValue(args.proveedor_id || undefined),
          }],
          actor,
        });
      }
    }
    return { updated: transactions.length };
  },
});

export const previewProviderSyncPageDef = queryDef({
  args: {
    proyecto_id: v.optional(v.id("desarrollos")),
    cursor: v.union(v.string(), v.null()),
  },
  handler: async (ctx, args) => {
    await assertProviderSyncScope(ctx, args.proyecto_id);
    const [page, providers] = await Promise.all([
      getProviderSyncPage(ctx, args.proyecto_id, args.cursor),
      ctx.db.query("proveedores").collect(),
    ]);
    const providersByName = buildProviderMatchIndex(providers);
    const rows = page.page.map((transaction) =>
      classifyTransactionProvider(transaction, providersByName)
    );
    const counts = emptyProviderSyncCounts();
    counts.scanned = rows.length;
    for (const row of rows) counts[row.status] += 1;

    return {
      counts,
      groups: groupProviderSyncRows(rows),
      isDone: page.isDone,
      continueCursor: page.continueCursor,
    };
  },
});

export const syncProvidersPageDef = mutationDef({
  args: {
    proyecto_id: v.optional(v.id("desarrollos")),
    cursor: v.union(v.string(), v.null()),
  },
  handler: async (ctx, args) => {
    await assertProviderSyncScope(ctx, args.proyecto_id);
    const [page, providers] = await Promise.all([
      getProviderSyncPage(ctx, args.proyecto_id, args.cursor),
      ctx.db.query("proveedores").collect(),
    ]);
    const providersByName = buildProviderMatchIndex(providers);
    const rows: ProviderSyncRow[] = [];
    const counts = emptyProviderSyncCounts();
    counts.scanned = page.page.length;

    for (const transaction of page.page) {
      const row = classifyTransactionProvider(transaction, providersByName);
      rows.push(row);
      counts[row.status] += 1;
      if (row.status !== "matched" || !row.providerId) continue;
      if (transaction.proveedor_id !== row.providerId) {
        await markInvoicesStaleForTransaction(ctx, transaction._id);
      }
      await updateProviderStatsForTransactionChange(ctx, transaction, {
        ...transaction,
        proveedor_id: row.providerId,
      });
      await ctx.db.patch(transaction._id, {
        proveedor_id: row.providerId,
        payment_account_id: transaction.proveedor_id === row.providerId ? transaction.payment_account_id : undefined,
      });
      counts.updated += 1;
    }

    return {
      counts,
      groups: groupProviderSyncRows(rows),
      isDone: page.isDone,
      continueCursor: page.continueCursor,
    };
  },
});

export const previewProviderExcelSyncDef = queryDef({
  args: {
    proyecto_id: v.optional(v.id("desarrollos")),
    candidates: v.array(providerExcelCandidateValidator),
  },
  handler: async (ctx, args) => {
    await assertAdmin(ctx);
    return summarizeProviderExcelResolutions(
      await resolveProviderExcelCandidates(
        ctx,
        args.proyecto_id,
        args.candidates,
        PROVIDER_EXCEL_PREVIEW_BATCH_SIZE,
      ),
    );
  },
});

export const syncProvidersFromExcelDef = mutationDef({
  args: {
    proyecto_id: v.optional(v.id("desarrollos")),
    candidates: v.array(providerExcelCandidateValidator),
  },
  handler: async (ctx, args) => {
    await assertAdmin(ctx);
    const user = await getCurrentUserOrThrow(ctx);
    const resolutions = await resolveProviderExcelCandidates(
      ctx,
      args.proyecto_id,
      args.candidates,
      PROVIDER_EXCEL_SYNC_BATCH_SIZE,
    );
    const report = summarizeProviderExcelResolutions(resolutions);
    const createdProviders = new Map<string, Id<"proveedores">>();

    for (const resolution of resolutions) {
      if (
        !resolution.transactions?.length ||
        (resolution.status !== "ready_existing_provider" &&
          resolution.status !== "ready_new_provider")
      ) continue;

      let providerId = resolution.provider?._id;
      if (!providerId) {
        const normalizedName = normalizeProviderName(resolution.candidate.provider_name);
        providerId = createdProviders.get(normalizedName);
        if (!providerId) {
          providerId = await ctx.db.insert("proveedores", {
            razon_social: resolution.candidate.provider_name.trim(),
            razon_social_normalizada: normalizedName,
            tipo: isGenericProviderName(resolution.candidate.provider_name)
              ? "generico"
              : "regular",
            created_by: user._id,
            created_at: Date.now(),
            updated_at: Date.now(),
            stats_transaction_count: 0,
            stats_total_amount: 0,
            stats_project_count: 0,
            stats_initialized_at: Date.now(),
            list_search_text: normalizedName,
            list_is_complete: isGenericProviderName(resolution.candidate.provider_name),
            list_is_archived: false,
            list_is_generic: isGenericProviderName(resolution.candidate.provider_name),
          });
          createdProviders.set(normalizedName, providerId);
          report.counts.providers_created += 1;
        }
      }

      for (const transaction of resolution.transactions) {
        if (transaction.proveedor_id !== providerId) {
          await markInvoicesStaleForTransaction(ctx, transaction._id);
        }
        await updateProviderStatsForTransactionChange(ctx, transaction, {
          ...transaction,
          proveedor_id: providerId,
        });
        await ctx.db.patch(transaction._id, {
          proveedor: resolution.candidate.provider_name.trim(),
          proveedor_id: providerId,
          payment_account_id: transaction.proveedor_id === providerId ? transaction.payment_account_id : undefined,
        });
        report.counts.updated += 1;
      }
    }

    return report;
  },
});

export const startImportBatchDef = mutationDef({
  args: {
    proyecto: v.id("desarrollos"),
    file_name: v.string(),
    file_hash: v.string(),
    total_transactions: v.number(),
  },
  handler: async (ctx, args) => {
    const user = await assertCanWrite(ctx);
    if (!(await checkDesarrolloAccess(ctx, args.proyecto))) {
      throw new Error("No tienes acceso para importar en este proyecto.");
    }
    const existing = await ctx.db
      .query("transaction_import_batches")
      .withIndex("by_proyecto_file_hash", (q) =>
        q.eq("proyecto", args.proyecto).eq("file_hash", args.file_hash)
      )
      .first();
    if (existing?.status === "completed") {
      throw new Error("Este archivo ya fue importado en el proyecto.");
    }
    if (existing) {
      await ctx.db.patch(existing._id, {
        status: "processing",
        total_transactions: args.total_transactions,
        updated_at: Date.now(),
        error: undefined,
      });
      return { batch_id: existing._id, resumed: true };
    }
    const batchId = await ctx.db.insert("transaction_import_batches", {
      proyecto: args.proyecto,
      file_name: args.file_name,
      file_hash: args.file_hash,
      status: "processing",
      total_transactions: args.total_transactions,
      imported_transactions: 0,
      failed_transactions: 0,
      created_by: user._id,
      created_at: Date.now(),
      updated_at: Date.now(),
    });
    return { batch_id: batchId, resumed: false };
  },
});

export const completeImportBatchDef = mutationDef({
  args: {
    batch_id: v.id("transaction_import_batches"),
    imported_transactions: v.number(),
    failed_transactions: v.number(),
  },
  handler: async (ctx, args) => {
    await assertCanWrite(ctx);
    const batch = await ctx.db.get(args.batch_id);
    if (!batch) throw new Error("Lote de importación no encontrado.");
    if (!(await checkDesarrolloAccess(ctx, batch.proyecto))) {
      throw new Error("No tienes acceso a este lote.");
    }
    await ctx.db.patch(args.batch_id, {
      status: "completed",
      imported_transactions: args.imported_transactions,
      failed_transactions: args.failed_transactions,
      updated_at: Date.now(),
      completed_at: Date.now(),
      error: undefined,
    });
    return args.batch_id;
  },
});

export const failImportBatchDef = mutationDef({
  args: { batch_id: v.id("transaction_import_batches"), error: v.string() },
  handler: async (ctx, args) => {
    await assertCanWrite(ctx);
    const batch = await ctx.db.get(args.batch_id);
    if (!batch) return null;
    if (!(await checkDesarrolloAccess(ctx, batch.proyecto))) {
      throw new Error("No tienes acceso a este lote.");
    }
    await ctx.db.patch(args.batch_id, {
      status: "failed",
      error: args.error.slice(0, 500),
      updated_at: Date.now(),
    });
    return args.batch_id;
  },
});

export const checkImportSignaturesDef = queryDef({
  args: { proyecto: v.id("desarrollos"), signatures: v.array(v.string()) },
  handler: async (ctx, args) => {
    if (!(await checkDesarrolloAccess(ctx, args.proyecto))) {
      throw new Error("No tienes acceso a este proyecto.");
    }
    const duplicates: string[] = [];
    for (const signature of [...new Set(args.signatures)]) {
      const existing = await ctx.db
        .query("transacciones")
        .withIndex("by_proyecto_import_signature", (q) =>
          q.eq("proyecto", args.proyecto).eq("import_signature", signature)
        )
        .first();
      if (existing) duplicates.push(signature);
    }
    return duplicates;
  },
});

export const inspectImportCandidatesDef = queryDef({
  args: {
    proyecto: v.id("desarrollos"),
    file_hash: v.string(),
    candidates: v.array(v.object({
      signature: v.string(),
      source_key: v.string(),
    })),
  },
  handler: async (ctx, args) => {
    if (!(await checkDesarrolloAccess(ctx, args.proyecto))) {
      throw new Error("No tienes acceso a este proyecto.");
    }

    const existingBatch = await ctx.db
      .query("transaction_import_batches")
      .withIndex("by_proyecto_file_hash", (q) =>
        q.eq("proyecto", args.proyecto).eq("file_hash", args.file_hash)
      )
      .first();

    if (existingBatch?.status === "completed") {
      return {
        file_status: "completed" as const,
        batch_id: existingBatch._id,
        duplicate_signatures: [] as string[],
        resumable_source_keys: [] as string[],
      };
    }

    const duplicateSignatures = new Set<string>();
    const resumableSourceKeys = new Set<string>();

    for (const candidate of args.candidates) {
      if (existingBatch) {
        const existingSource = await ctx.db
          .query("transacciones")
          .withIndex("by_import_batch_source", (q) =>
            q.eq("import_batch_id", existingBatch._id)
              .eq("import_source_key", candidate.source_key)
          )
          .first();
        if (existingSource) {
          resumableSourceKeys.add(candidate.source_key);
          continue;
        }
      }

      const existingSignature = await ctx.db
        .query("transacciones")
        .withIndex("by_proyecto_import_signature", (q) =>
          q.eq("proyecto", args.proyecto).eq("import_signature", candidate.signature)
        )
        .first();
      if (existingSignature) duplicateSignatures.add(candidate.signature);
    }

    return {
      file_status: existingBatch?.status || "new" as const,
      batch_id: existingBatch?._id,
      duplicate_signatures: [...duplicateSignatures],
      resumable_source_keys: [...resumableSourceKeys],
    };
  },
});
