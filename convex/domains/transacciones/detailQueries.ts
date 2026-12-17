import { isTransactionDocument } from "../../transactionDocumentRules";
import { mapReadBatches } from "../../queryReads";
import { getTransactionConcept } from "../../transactionConcept";
import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import type { Doc } from "../../_generated/dataModel";
import { checkDesarrolloAccess } from "../../permissions";
import { queryDef } from "../endpointDef";
import { enrichLineItemsWithPartidas, providerSummary } from "./lineItemHelpers";
import {
  TABLE_PAGE_SIZE_MAX,
  TABLE_PAGE_SIZE_MIN,
  enrichTransactionsWithDetails,
  fechaSortValue,
  globalTableListFilterValidator,
  listFilteredGlobalTransactions,
  listFilteredProjectTransactions,
  loadLinkedDocumentCounts,
  loadProviderSummaries,
  tableListFilterValidator,
} from "./tableFilterHelpers";

// Get transaction with all its line items and documents
export const getTransactionByIdDef = queryDef({
  args: {
    id: v.id("transacciones"),
  },
  handler: async (ctx, args) => {
    const transaction = await ctx.db.get(args.id);
    if (!transaction) {
      return null;
    }
    if (!(await checkDesarrolloAccess(ctx, transaction.proyecto))) {
      throw new Error("No tienes acceso a este proyecto.");
    }

    const [pagos, documents, proveedor, linkedReq, linkedSub] = await Promise.all([
      ctx.db
        .query("pagos")
        .withIndex("by_transaccion", (q) => q.eq("transaccion_id", args.id))
        .collect(),
      ctx.db
        .query("documentos")
        .withIndex("by_transaccion", (q) => q.eq("transaccion_id", args.id))
        .collect(),
      providerSummary(ctx, transaction.proveedor_id),
      transaction.requisicion_id ? ctx.db.get(transaction.requisicion_id) : null,
      transaction.subcontratista_id ? ctx.db.get(transaction.subcontratista_id) : null,
    ]);
    const lineItems = await enrichLineItemsWithPartidas(ctx, pagos);

    return {
      ...transaction,
      concepto_adicional: getTransactionConcept(transaction, pagos),
      proveedor,
      lineItems,
      documents: documents.filter(isTransactionDocument),
      linkedEstimacion: linkedReq?.estimacion
        ? {
            _id: linkedReq._id,
            folio: linkedReq.folio,
            codigo: linkedReq.estimacion.codigo,
            tipo: linkedReq.estimacion.tipo,
            neto_a_pagar: linkedReq.estimacion.neto_a_pagar,
            periodo_inicio: linkedReq.estimacion.periodo_inicio,
            periodo_fin: linkedReq.estimacion.periodo_fin,
          }
        : null,
      linkedContrato: linkedSub
        ? {
            _id: linkedSub._id,
            numero_contrato: linkedSub.numero_contrato,
            nombre: linkedSub.nombre,
            partida_nombre: linkedSub.partida_nombre,
          }
        : null,
    };
  },
});

// Lightweight transaction details for the details modal. Keeping counts here
// avoids loading and enriching every line item when the modal only needs a
// summary.
export const getTransactionDetailsByIdDef = queryDef({
  args: {
    id: v.id("transacciones"),
  },
  handler: async (ctx, args) => {
    const transaction = await ctx.db.get(args.id);
    if (!transaction) return null;
    if (!(await checkDesarrolloAccess(ctx, transaction.proyecto))) {
      throw new Error("No tienes acceso a este proyecto.");
    }

    const [lineItems, documents, proveedor, linkedReq, linkedSub] = await Promise.all([
      ctx.db
        .query("pagos")
        .withIndex("by_transaccion", (q) => q.eq("transaccion_id", args.id))
        .collect(),
      ctx.db
        .query("documentos")
        .withIndex("by_transaccion", (q) => q.eq("transaccion_id", args.id))
        .collect(),
      providerSummary(ctx, transaction.proveedor_id),
      transaction.requisicion_id ? ctx.db.get(transaction.requisicion_id) : null,
      transaction.subcontratista_id ? ctx.db.get(transaction.subcontratista_id) : null,
    ]);

    return {
      ...transaction,
      concepto_adicional: getTransactionConcept(transaction, lineItems),
      proveedor,
      lineItemsCount: lineItems.length,
      documentsCount: documents.filter(isTransactionDocument).length,
      linkedEstimacion: linkedReq?.estimacion
        ? {
            _id: linkedReq._id,
            folio: linkedReq.folio,
            codigo: linkedReq.estimacion.codigo,
            tipo: linkedReq.estimacion.tipo,
            neto_a_pagar: linkedReq.estimacion.neto_a_pagar,
            periodo_inicio: linkedReq.estimacion.periodo_inicio,
            periodo_fin: linkedReq.estimacion.periodo_fin,
          }
        : null,
      linkedContrato: linkedSub
        ? {
            _id: linkedSub._id,
            numero_contrato: linkedSub.numero_contrato,
            nombre: linkedSub.nombre,
            partida_nombre: linkedSub.partida_nombre,
          }
        : null,
    };
  },
});

// Load only the enriched concepts needed by the concepts modal.
export const getTransactionConceptosByIdDef = queryDef({
  args: {
    id: v.id("transacciones"),
  },
  handler: async (ctx, args) => {
    const transaction = await ctx.db.get(args.id);
    if (!transaction) return null;
    if (!(await checkDesarrolloAccess(ctx, transaction.proyecto))) {
      throw new Error("No tienes acceso a este proyecto.");
    }

    const pagos = await ctx.db
      .query("pagos")
      .withIndex("by_transaccion", (q) => q.eq("transaccion_id", args.id))
      .collect();

    const lineItems = await enrichLineItemsWithPartidas(ctx, pagos);

    return {
      ...transaction,
      concepto_adicional: getTransactionConcept(transaction, pagos),
      lineItems,
    };
  },
});

// Load transaction documents with their actual storage URLs so the document
// modal can open both current Convex files and legacy URL-backed files.
export const getTransactionDocumentsByIdDef = queryDef({
  args: {
    id: v.id("transacciones"),
  },
  handler: async (ctx, args) => {
    const transaction = await ctx.db.get(args.id);
    if (!transaction) return null;
    if (!(await checkDesarrolloAccess(ctx, transaction.proyecto))) {
      throw new Error("No tienes acceso a este proyecto.");
    }

    const documents = await ctx.db
      .query("documentos")
      .withIndex("by_transaccion", (q) => q.eq("transaccion_id", args.id))
      .collect();
    const documentsWithUrls = await Promise.all(
      documents.filter(isTransactionDocument).map(async (document) => ({
        ...document,
        url: document.storage_id
          ? await ctx.storage.getUrl(document.storage_id)
          : document.image || null,
      }))
    );

    return {
      ...transaction,
      documents: documentsWithUrls,
    };
  },
});

// List all transactions for a project
export const listByProyectoDef = queryDef({
  args: {
    proyecto_id: v.id("desarrollos"),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    if (!(await checkDesarrolloAccess(ctx, args.proyecto_id))) {
      throw new Error("No tienes acceso a este proyecto.");
    }
    const result = await ctx.db
      .query("transacciones")
      .withIndex("by_proyecto", (q) => q.eq("proyecto", args.proyecto_id))
      .order("desc")
      .paginate(args.paginationOpts);

    // Batch line items count per page row
    const pagoGroups = await mapReadBatches(
      result.page,
      (transaction): Promise<Doc<"pagos">[]> =>
        ctx.db
          .query("pagos")
          .withIndex("by_transaccion", (q) =>
            q.eq("transaccion_id", transaction._id)
          )
          .collect(),
    );
    const transactionsWithCounts = result.page.map((transaction, index) => ({
      ...transaction,
      lineItemsCount: pagoGroups[index].length,
    }));

    return {
      ...result,
      page: transactionsWithCounts,
    };
  },
});

// Get all transactions for a proyecto (non-paginated)
export const getByProyectoDef = queryDef({
  args: {
    proyecto_id: v.id("desarrollos"),
  },
  handler: async (ctx, args) => {
    if (!(await checkDesarrolloAccess(ctx, args.proyecto_id))) {
      throw new Error("No tienes acceso a este proyecto.");
    }
    const transactions = await ctx.db
      .query("transacciones")
      .withIndex("by_proyecto", (q) => q.eq("proyecto", args.proyecto_id))
      .collect();

    return transactions;
  },
});

// Aggregated project totals plus pending-work counts for the transactions table.
export const getTotalsByProyectoDef = queryDef({
  args: {
    proyecto_id: v.id("desarrollos"),
  },
  handler: async (ctx, args) => {
    if (!(await checkDesarrolloAccess(ctx, args.proyecto_id))) {
      throw new Error("No tienes acceso a este proyecto.");
    }
    const [transactions, documentCounts] = await Promise.all([
      ctx.db
        .query("transacciones")
        .withIndex("by_proyecto", (q) => q.eq("proyecto", args.proyecto_id))
        .collect(),
      loadLinkedDocumentCounts(ctx, args.proyecto_id),
    ]);

    let withoutProvider = 0;
    let withoutDocuments = 0;
    let amount = 0;
    for (const transaction of transactions) {
      amount += transaction.monto_total;
      if (!transaction.proveedor_id) withoutProvider += 1;
      if ((documentCounts.get(transaction._id) ?? 0) === 0) withoutDocuments += 1;
    }

    return {
      count: transactions.length,
      amount,
      withoutProvider,
      withoutDocuments,
    };
  },
});

// Paginated table rows include the general concept. Legacy payment descriptions
// are read only for visible rows without a general concept; line details stay in the modals.
export const listTableByProyectoDef = queryDef({
  args: {
    ...tableListFilterValidator,
    page: v.number(),
    pageSize: v.number(),
    sortField: v.union(v.literal("fecha"), v.literal("monto_total")),
    sortDirection: v.union(v.literal("asc"), v.literal("desc")),
  },
  handler: async (ctx, args) => {
    if (!(await checkDesarrolloAccess(ctx, args.proyecto_id))) {
      throw new Error("No tienes acceso a este proyecto.");
    }

    const pageSize = Math.min(Math.max(Math.trunc(args.pageSize), TABLE_PAGE_SIZE_MIN), TABLE_PAGE_SIZE_MAX);
    const page = Math.max(Math.trunc(args.page), 1);
    const { filtered, providerSummaries, search } = await listFilteredProjectTransactions(ctx, args);

    filtered.sort((a, b) => {
      const comparison = args.sortField === "monto_total"
        ? a.monto_total - b.monto_total
        : fechaSortValue(a.fecha) - fechaSortValue(b.fecha);
      return args.sortDirection === "asc" ? comparison : -comparison;
    });

    const total = filtered.length;
    const matchedAmount = filtered.reduce((sum, transaction) => sum + transaction.monto_total, 0);
    const totalPages = Math.max(Math.ceil(total / pageSize), 1);
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * pageSize;
    const pageRows = filtered.slice(start, start + pageSize);

    const pageProviderSummaries = search
      ? providerSummaries
      : await loadProviderSummaries(
          ctx,
          pageRows.flatMap((transaction) => transaction.proveedor_id ? [transaction.proveedor_id] : []),
        );

    const [pageDocumentsGroups, legacyPaymentsGroups] = await Promise.all([
      mapReadBatches(
        pageRows,
        (transaction): Promise<Doc<"documentos">[]> =>
          ctx.db
            .query("documentos")
            .withIndex("by_transaccion", (q) => q.eq("transaccion_id", transaction._id))
            .collect(),
      ),
      mapReadBatches(
        pageRows,
        (transaction): Promise<Doc<"pagos">[]> =>
          transaction.concepto_adicional === undefined
            ? ctx.db
                .query("pagos")
                .withIndex("by_transaccion", (q) => q.eq("transaccion_id", transaction._id))
                .collect()
            : Promise.resolve([] as Doc<"pagos">[]),
      ),
    ]);

    const items = pageRows.map((transaction, index) => {
      const documents = pageDocumentsGroups[index];
      const legacyPayments = legacyPaymentsGroups[index];

      return {
        ...transaction,
        concepto_adicional: getTransactionConcept(transaction, legacyPayments),
        proveedor: transaction.proveedor_id
          ? pageProviderSummaries.get(transaction.proveedor_id) ?? null
          : null,
        documentsCount: documents.filter(isTransactionDocument).length,
      };
    });

    return {
      items,
      total,
      matchedAmount,
      page: safePage,
      pageSize,
      totalPages,
    };
  },
});

export const listTableIdsByProyectoDef = queryDef({
  args: tableListFilterValidator,
  handler: async (ctx, args) => {
    if (!(await checkDesarrolloAccess(ctx, args.proyecto_id))) {
      throw new Error("No tienes acceso a este proyecto.");
    }

    const { filtered } = await listFilteredProjectTransactions(ctx, args);
    return filtered.map((transaction) => transaction._id);
  },
});

export const listTableGlobalDef = queryDef({
  args: {
    ...globalTableListFilterValidator,
    page: v.number(),
    pageSize: v.number(),
    sortField: v.union(v.literal("fecha"), v.literal("monto_total")),
    sortDirection: v.union(v.literal("asc"), v.literal("desc")),
  },
  handler: async (ctx, args) => {
    const pageSize = Math.min(Math.max(Math.trunc(args.pageSize), TABLE_PAGE_SIZE_MIN), TABLE_PAGE_SIZE_MAX);
    const page = Math.max(Math.trunc(args.page), 1);
    const { filtered, providerSummaries, projectsById, search } = await listFilteredGlobalTransactions(ctx, args);

    filtered.sort((a, b) => {
      const comparison = args.sortField === "monto_total"
        ? a.monto_total - b.monto_total
        : fechaSortValue(a.fecha) - fechaSortValue(b.fecha);
      return args.sortDirection === "asc" ? comparison : -comparison;
    });

    const total = filtered.length;
    const matchedAmount = filtered.reduce((sum, transaction) => sum + transaction.monto_total, 0);
    const totalPages = Math.max(Math.ceil(total / pageSize), 1);
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * pageSize;
    const pageRows = filtered.slice(start, start + pageSize);

    const pageProviderSummaries = search
      ? providerSummaries
      : await loadProviderSummaries(
          ctx,
          pageRows.flatMap((transaction) => (transaction.proveedor_id ? [transaction.proveedor_id] : [])),
        );

    const [pageDocumentsGroups, pagePaymentsGroups] = await Promise.all([
      mapReadBatches(
        pageRows,
        (transaction): Promise<Doc<"documentos">[]> =>
          ctx.db
            .query("documentos")
            .withIndex("by_transaccion", (q) => q.eq("transaccion_id", transaction._id))
            .collect(),
      ),
      mapReadBatches(
        pageRows,
        (transaction): Promise<Doc<"pagos">[]> =>
          ctx.db
            .query("pagos")
            .withIndex("by_transaccion", (q) => q.eq("transaccion_id", transaction._id))
            .collect(),
      ),
    ]);

    const items = pageRows.map((transaction, index) => {
      const documents = pageDocumentsGroups[index];
      const lineItems = pagePaymentsGroups[index];

      return {
        ...transaction,
        concepto_adicional: getTransactionConcept(transaction, lineItems),
        proyectoNombre: projectsById.get(transaction.proyecto)?.nombre,
        proveedor: transaction.proveedor_id
          ? pageProviderSummaries.get(transaction.proveedor_id) ?? null
          : null,
        lineItemsCount: lineItems.length,
        documentsCount: documents.filter(isTransactionDocument).length,
      };
    });

    return {
      items,
      total,
      matchedAmount,
      page: safePage,
      pageSize,
      totalPages,
    };
  },
});

export const listTableIdsGlobalDef = queryDef({
  args: globalTableListFilterValidator,
  handler: async (ctx, args) => {
    const { filtered } = await listFilteredGlobalTransactions(ctx, args);
    return filtered.map((transaction) => transaction._id);
  },
});

// Heavy per-row enrichment for compact dashboard views. The project transactions
// table uses listTableByProyecto instead of loading concepts, documents, and
// invoice analysis for every row.
export const getByProyectoWithDetailsDef = queryDef({
  args: {
    proyecto_id: v.id("desarrollos"),
  },
  handler: async (ctx, args) => {
    if (!(await checkDesarrolloAccess(ctx, args.proyecto_id))) {
      throw new Error("No tienes acceso a este proyecto.");
    }
    const transactions = await ctx.db
      .query("transacciones")
      .withIndex("by_proyecto", (q) => q.eq("proyecto", args.proyecto_id))
      .order("desc")
      .collect();

    return enrichTransactionsWithDetails(ctx, args.proyecto_id, transactions, {
      preloadedProjectWide: true,
    });
  },
});

export const getByProyectoWithDetailsPaginatedDef = queryDef({
  args: {
    proyecto_id: v.id("desarrollos"),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    if (!(await checkDesarrolloAccess(ctx, args.proyecto_id))) {
      throw new Error("No tienes acceso a este proyecto.");
    }
    const result = await ctx.db
      .query("transacciones")
      .withIndex("by_proyecto", (q) => q.eq("proyecto", args.proyecto_id))
      .order("desc")
      .paginate(args.paginationOpts);

    return {
      ...result,
      page: await enrichTransactionsWithDetails(ctx, args.proyecto_id, result.page),
    };
  },
});
