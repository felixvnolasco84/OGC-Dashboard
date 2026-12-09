import { isTransactionDocument } from "../../transactionDocumentRules";
import { mapReadBatches } from "../../queryReads";
import type { QueryCtx } from "../../_generated/server";
import { loadProjectPagos } from "../../functions";
import { v } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import { isProviderComplete } from "../../providerUtils";
import {
  checkDesarrolloAccess,
  getCurrentUserOrThrow,
  getUserDesarrollos,
  hasGlobalAdminAccess,
} from "../../permissions";
import {
  canonicalTransactionStatus,
  normalizeCostCurrency,
  normalizeCostText,
  parseCostDate,
} from "../../costRules";
import { parseInvoiceIssuedDate } from "../../invoiceRules";
import { providerSummary } from "./lineItemHelpers";

export const TABLE_PAGE_SIZE_MIN = 25;

export const TABLE_PAGE_SIZE_MAX = 50;

const sharedTableFilterFields = {
  search: v.optional(v.string()),
  minAmount: v.optional(v.number()),
  maxAmount: v.optional(v.number()),
  dateFrom: v.optional(v.string()),
  dateTo: v.optional(v.string()),
  invoiceDateFrom: v.optional(v.string()),
  invoiceDateTo: v.optional(v.string()),
  status: v.optional(v.string()),
  tipoPago: v.optional(v.string()),
  categoria: v.optional(v.string()),
  moneda: v.optional(v.string()),
  proveedorId: v.optional(v.string()),
  missingDocuments: v.optional(v.boolean()),
};

export const tableListFilterValidator = {
  proyecto_id: v.id("desarrollos"),
  ...sharedTableFilterFields,
};

export const globalTableListFilterValidator = {
  proyecto_id: v.optional(v.id("desarrollos")),
  ...sharedTableFilterFields,
};

export type TableListFilterArgs = {
  proyecto_id: Id<"desarrollos">;
  search?: string;
  minAmount?: number;
  maxAmount?: number;
  dateFrom?: string;
  dateTo?: string;
  invoiceDateFrom?: string;
  invoiceDateTo?: string;
  status?: string;
  tipoPago?: string;
  categoria?: string;
  moneda?: string;
  proveedorId?: string;
  missingDocuments?: boolean;
};

export type GlobalTableListFilterArgs = Omit<TableListFilterArgs, "proyecto_id"> & {
  proyecto_id?: Id<"desarrollos">;
};

export function parseFechaParts(fecha: string): { day: number; month: number; year: number } | null {
  const parts = fecha.split("/");
  if (parts.length !== 3) return null;
  const day = Number(parts[0]);
  const month = Number(parts[1]);
  const year = Number(parts[2]);
  if (!Number.isFinite(day) || !Number.isFinite(month) || !Number.isFinite(year)) return null;
  return { day, month, year };
}

export function fechaSortValue(fecha: string): number {
  const parts = parseFechaParts(fecha);
  if (!parts) return 0;
  return parts.year * 10000 + parts.month * 100 + parts.day;
}

export function includesSearch(value: string | undefined, search: string): boolean {
  return Boolean(value && normalizeCostText(value).includes(search));
}

export async function loadProviderSummaries(
  ctx: QueryCtx,
  proveedorIds: Array<Id<"proveedores">>,
) {
  const uniqueIds = [...new Set(proveedorIds)];
  const proveedores = await mapReadBatches(
    uniqueIds,
    (id): Promise<Doc<"proveedores"> | null> => ctx.db.get(id),
  );
  const result = new Map<Id<"proveedores">, NonNullable<Awaited<ReturnType<typeof providerSummary>>>>();
  for (const proveedor of proveedores) {
    if (!proveedor) continue;
    const tipo = proveedor.tipo || "regular";
    result.set(proveedor._id, {
      _id: proveedor._id,
      razon_social: proveedor.razon_social,
      rfc: proveedor.rfc,
      tipo,
      is_complete: isProviderComplete({ ...proveedor, tipo }),
      is_archived: Boolean(proveedor.archived_at),
    });
  }
  return result;
}

export async function collectRelatedSearchMatchIds(
  ctx: QueryCtx,
  proyectoId: Id<"desarrollos">,
  transactionIds: Array<Id<"transacciones">>,
  search: string,
  legacyConceptTransactionIds: ReadonlySet<Id<"transacciones">>,
) {
  const matchIds = new Set<string>();
  const [projectPayments, partidas, invoices] = await Promise.all([
    ctx.db.query("pagos").withIndex("by_proyecto_concepto", (q) => q.eq("proyecto_id", proyectoId)).collect(),
    ctx.db.query("partidas").withIndex("by_proyecto_nivel_nombre", (q) => q.eq("proyecto", proyectoId)).collect(),
    ctx.db
      .query("invoice_records")
      .withIndex("by_project_status", (q) => q.eq("proyecto", proyectoId).eq("status", "approved"))
      .collect(),
  ]);

  const matchingPartidaIds = new Set(
    partidas
      .filter((partida) =>
        includesSearch(partida.nombre, search) ||
        includesSearch(partida.familia, search) ||
        includesSearch(partida.sub_partida, search)
      )
      .map((partida) => partida._id),
  );

  // Older line items may predate pagos.proyecto_id. Retrieve those through the
  // transaction index so assistant evidence links keep working for historical
  // projects as well as newly created transactions.
  const indexedPaymentIds = new Set(projectPayments.map((pago) => String(pago._id)));
  const indexedTransactionIds = new Set(projectPayments.map((pago) => String(pago.transaccion_id)));
  const legacyTransactionIds = transactionIds.filter((transactionId) =>
    !indexedTransactionIds.has(String(transactionId))
  );
  const legacyPaymentGroups = await mapReadBatches(
    legacyTransactionIds,
    (transactionId): Promise<Doc<"pagos">[]> =>
      ctx.db
        .query("pagos")
        .withIndex("by_transaccion", (q) => q.eq("transaccion_id", transactionId))
        .collect(),
  );
  const pagos = [
    ...projectPayments,
    ...legacyPaymentGroups.flat().filter((pago) => !indexedPaymentIds.has(String(pago._id))),
  ];

  for (const pago of pagos) {
    const matchesText =
      (legacyConceptTransactionIds.has(pago.transaccion_id) && includesSearch(pago.concepto_adicional, search)) ||
      includesSearch(pago.concepto, search) ||
      includesSearch(pago.source_description_snapshot, search) ||
      includesSearch(pago.sub_partida_snapshot, search) ||
      includesSearch(pago.familia_snapshot, search) ||
      includesSearch(pago.partida_nombre_snapshot, search);
    if (matchesText || (pago.partida_id && matchingPartidaIds.has(pago.partida_id))) {
      matchIds.add(pago.transaccion_id);
    }
  }

  const categoryIds = [...new Set(invoices.flatMap((invoice) => invoice.approved_category_ids ?? []))];
  const categories = await mapReadBatches(
    categoryIds,
    (id): Promise<Doc<"invoice_cost_categories"> | null> => ctx.db.get(id),
  );
  const matchingCategoryIds = new Set(
    categories
      .filter((category): category is NonNullable<typeof category> =>
        Boolean(
          category &&
          (includesSearch(category.code, search) || includesSearch(category.label, search)),
        )
      )
      .map((category) => category._id),
  );

  for (const invoice of invoices) {
    const matchesText =
      includesSearch(invoice.folio, search) ||
      includesSearch(invoice.uuid, search) ||
      includesSearch(invoice.issuer_name, search);
    const matchesCategory = invoice.approved_category_ids?.some((id) => matchingCategoryIds.has(id));
    if (!matchesText && !matchesCategory) continue;
    if (invoice.primary_transaction_id) matchIds.add(invoice.primary_transaction_id);
    for (const transactionId of invoice.source_transaction_ids) {
      matchIds.add(transactionId);
    }
  }

  return matchIds;
}

export async function loadLinkedDocumentCounts(
  ctx: QueryCtx,
  proyectoId: Id<"desarrollos">,
) {
  const documents = await ctx.db
    .query("documentos")
    .withIndex("by_proyecto_uploaded", (q) => q.eq("proyecto", proyectoId))
    .collect();

  const counts = new Map<string, number>();
  for (const document of documents) {
    if (!document.transaccion_id || !isTransactionDocument(document)) continue;
    counts.set(document.transaccion_id, (counts.get(document.transaccion_id) ?? 0) + 1);
  }
  return counts;
}

export async function listFilteredProjectTransactions(
  ctx: QueryCtx,
  args: TableListFilterArgs,
) {
  const search = normalizeCostText(args.search);
  const transactions = await ctx.db
    .query("transacciones")
    .withIndex("by_proyecto", (q) => q.eq("proyecto", args.proyecto_id))
    .collect();

  const providerSummaries = search
    ? await loadProviderSummaries(
        ctx,
        transactions.flatMap((transaction) => transaction.proveedor_id ? [transaction.proveedor_id] : []),
      )
    : new Map<Id<"proveedores">, NonNullable<Awaited<ReturnType<typeof providerSummary>>>>();
  const relatedMatchIds = search
    ? await collectRelatedSearchMatchIds(
        ctx,
        args.proyecto_id,
        transactions.map((transaction) => transaction._id),
        search,
        new Set(transactions.filter(transaction => transaction.concepto_adicional === undefined).map(transaction => transaction._id)),
      )
    : null;
  const documentCounts = args.missingDocuments !== undefined
    ? await loadLinkedDocumentCounts(ctx, args.proyecto_id)
    : null;

  const approvedInvoiceDates = new Map<string, Set<string>>();
  if (args.invoiceDateFrom || args.invoiceDateTo) {
    const approvedInvoices = await ctx.db
      .query("invoice_records")
      .withIndex("by_project_status", (q) => q.eq("proyecto", args.proyecto_id).eq("status", "approved"))
      .collect();
    for (const invoice of approvedInvoices) {
      const issuedDate = parseInvoiceIssuedDate(invoice.issued_at);
      if (!issuedDate) continue;
      for (const transactionId of invoice.source_transaction_ids) {
        const key = String(transactionId);
        const dates = approvedInvoiceDates.get(key) || new Set<string>();
        dates.add(issuedDate);
        approvedInvoiceDates.set(key, dates);
      }
    }
  }

  const filtered = transactions.filter((transaction) =>
    matchesTransactionTableFilters(transaction, args, {
      search,
      providerSummaries,
      relatedMatchIds,
      documentCounts,
      approvedInvoiceDates,
    }),
  );

  return { filtered, providerSummaries, search };
}

function matchesTransactionTableFilters(
  transaction: Doc<"transacciones">,
  args: Omit<TableListFilterArgs, "proyecto_id">,
  context: {
    search: string;
    providerSummaries: ReadonlyMap<Id<"proveedores">, NonNullable<Awaited<ReturnType<typeof providerSummary>>>>;
    relatedMatchIds: ReadonlySet<string> | null;
    documentCounts: ReadonlyMap<string, number> | null;
    approvedInvoiceDates: ReadonlyMap<string, ReadonlySet<string>>;
    projectName?: string;
  },
): boolean {
  const { search, providerSummaries, relatedMatchIds, documentCounts, approvedInvoiceDates, projectName } = context;
  if (search) {
    const providerName = transaction.proveedor_id
      ? providerSummaries.get(transaction.proveedor_id)?.razon_social
      : undefined;
    const matchesText =
      includesSearch(projectName, search) ||
      includesSearch(transaction.concepto_adicional, search) ||
      includesSearch(transaction.factura, search) ||
      includesSearch(transaction.codigo_referencia, search) ||
      includesSearch(transaction.tipo_pago, search) ||
      includesSearch(transaction.categoria, search) ||
      includesSearch(transaction.banco, search) ||
      includesSearch(providerName, search);
    if (!matchesText && !relatedMatchIds?.has(transaction._id)) return false;
  }

  if (args.minAmount != null && Number.isFinite(args.minAmount) && transaction.monto_total < args.minAmount) {
    return false;
  }
  if (args.maxAmount != null && Number.isFinite(args.maxAmount) && transaction.monto_total > args.maxAmount) {
    return false;
  }

  const transactionYmd = parseCostDate(transaction.fecha);
  if (args.dateFrom && (!transactionYmd || transactionYmd < args.dateFrom)) return false;
  if (args.dateTo && (!transactionYmd || transactionYmd > args.dateTo)) return false;

  const invoiceDates = approvedInvoiceDates.get(String(transaction._id));
  if ((args.invoiceDateFrom || args.invoiceDateTo) && !invoiceDates?.size) return false;
  if (
    invoiceDates &&
    ![...invoiceDates].some(
      (invoiceYmd) =>
        (!args.invoiceDateFrom || invoiceYmd >= args.invoiceDateFrom) &&
        (!args.invoiceDateTo || invoiceYmd <= args.invoiceDateTo),
    )
  ) {
    return false;
  }

  if (args.status && canonicalTransactionStatus(transaction.status) !== canonicalTransactionStatus(args.status)) {
    return false;
  }
  if (args.tipoPago && transaction.tipo_pago?.toLowerCase() !== args.tipoPago.toLowerCase()) return false;
  if (args.categoria && transaction.categoria?.toLowerCase() !== args.categoria.toLowerCase()) return false;
  if (args.moneda && normalizeCostCurrency(transaction.moneda) !== normalizeCostCurrency(args.moneda)) {
    return false;
  }

  if (args.proveedorId === "unassigned") {
    if (transaction.proveedor_id) return false;
  } else if (args.proveedorId && transaction.proveedor_id !== args.proveedorId) {
    return false;
  }

  if (args.missingDocuments && (documentCounts?.get(transaction._id) ?? 0) > 0) {
    return false;
  }
  if (args.missingDocuments === false && (documentCounts?.get(transaction._id) ?? 0) === 0) {
    return false;
  }

  return true;
}

export async function listFilteredGlobalTransactions(
  ctx: QueryCtx,
  args: GlobalTableListFilterArgs,
) {
  const user = await getCurrentUserOrThrow(ctx);
  const accessibleProjects = await getUserDesarrollos(ctx);
  const projectsById = new Map(accessibleProjects.map((project) => [project._id, project]));

  if (args.proyecto_id) {
    if (!(await checkDesarrolloAccess(ctx, args.proyecto_id))) {
      throw new Error("No tienes acceso a este proyecto.");
    }
    const projectResult = await listFilteredProjectTransactions(ctx, {
      ...args,
      proyecto_id: args.proyecto_id,
    });
    return { ...projectResult, projectsById };
  }

  const search = normalizeCostText(args.search);
  if (accessibleProjects.length === 0) {
    return {
      filtered: [] as Doc<"transacciones">[],
      providerSummaries: new Map<Id<"proveedores">, NonNullable<Awaited<ReturnType<typeof providerSummary>>>>(),
      projectsById,
      search,
    };
  }

  const transactions = hasGlobalAdminAccess(user)
    ? await ctx.db.query("transacciones").collect()
    : (
        await mapReadBatches(accessibleProjects, (project) =>
          ctx.db
            .query("transacciones")
            .withIndex("by_proyecto", (q) => q.eq("proyecto", project._id))
            .collect(),
        )
      ).flat();

  const scopedTransactions = transactions.filter((transaction) => projectsById.has(transaction.proyecto));

  const providerSummaries = search
    ? await loadProviderSummaries(
        ctx,
        scopedTransactions.flatMap((transaction) => (transaction.proveedor_id ? [transaction.proveedor_id] : [])),
      )
    : new Map<Id<"proveedores">, NonNullable<Awaited<ReturnType<typeof providerSummary>>>>();

  const approvedInvoiceDates = new Map<string, Set<string>>();
  if (args.invoiceDateFrom || args.invoiceDateTo) {
    const invoiceGroups = await mapReadBatches(accessibleProjects, (project) =>
      ctx.db
        .query("invoice_records")
        .withIndex("by_project_status", (q) => q.eq("proyecto", project._id).eq("status", "approved"))
        .collect(),
    );
    for (const invoice of invoiceGroups.flat()) {
      const issuedDate = parseInvoiceIssuedDate(invoice.issued_at);
      if (!issuedDate) continue;
      for (const transactionId of invoice.source_transaction_ids) {
        const key = String(transactionId);
        const dates = approvedInvoiceDates.get(key) || new Set<string>();
        dates.add(issuedDate);
        approvedInvoiceDates.set(key, dates);
      }
    }
  }

  const preDocumentFiltered = scopedTransactions.filter((transaction) =>
    matchesTransactionTableFilters(transaction, { ...args, missingDocuments: undefined }, {
      search,
      providerSummaries,
      relatedMatchIds: null,
      documentCounts: null,
      approvedInvoiceDates,
      projectName: projectsById.get(transaction.proyecto)?.nombre,
    }),
  );

  if (args.missingDocuments === undefined) {
    return { filtered: preDocumentFiltered, providerSummaries, projectsById, search };
  }

  const documentCounts = new Map<string, number>();
  if (preDocumentFiltered.length <= 150) {
    const documentGroups = await mapReadBatches(preDocumentFiltered, (transaction) =>
      ctx.db
        .query("documentos")
        .withIndex("by_transaccion", (q) => q.eq("transaccion_id", transaction._id))
        .collect(),
    );
    preDocumentFiltered.forEach((transaction, index) => {
      documentCounts.set(transaction._id, documentGroups[index].filter(isTransactionDocument).length);
    });
  } else {
    const projectCounts = await mapReadBatches(accessibleProjects, (project) =>
      loadLinkedDocumentCounts(ctx, project._id),
    );
    for (const counts of projectCounts) {
      for (const [txId, count] of counts.entries()) {
        documentCounts.set(txId, count);
      }
    }
  }

  const filtered = preDocumentFiltered.filter((transaction) => {
    const count = documentCounts.get(transaction._id) ?? 0;
    return args.missingDocuments ? count === 0 : count > 0;
  });

  return { filtered, providerSummaries, projectsById, search };
}

export async function enrichTransactionsWithDetails(
  ctx: QueryCtx,
  proyectoId: Id<"desarrollos">,
  transactions: readonly Doc<"transacciones">[],
  options?: { preloadedProjectWide?: boolean },
) {
  if (transactions.length === 0) return [];

  const [providerSummaries, approvedInvoices, lineItemsByTx, docsByTx] = await Promise.all([
    loadProviderSummaries(
      ctx,
      transactions.flatMap((t) => (t.proveedor_id ? [t.proveedor_id] : [])),
    ),
    ctx.db
      .query("invoice_records")
      .withIndex("by_project_status", (q) => q.eq("proyecto", proyectoId).eq("status", "approved"))
      .collect(),
    options?.preloadedProjectWide
      ? loadProjectPagos(ctx, proyectoId, transactions).then((allPagos) => {
          const map = new Map<string, Doc<"pagos">[]>();
          for (const pago of allPagos) {
            const key = String(pago.transaccion_id);
            const list = map.get(key) || [];
            list.push(pago);
            map.set(key, list);
          }
          return map;
        })
      : mapReadBatches(
          transactions,
          (t): Promise<Doc<"pagos">[]> =>
            ctx.db
              .query("pagos")
              .withIndex("by_transaccion", (q) => q.eq("transaccion_id", t._id))
              .collect(),
        ).then((groups) => new Map(transactions.map((t, i) => [String(t._id), groups[i]] as const))),
    options?.preloadedProjectWide
      ? ctx.db
          .query("documentos")
          .withIndex("by_proyecto_uploaded", (q) => q.eq("proyecto", proyectoId))
          .collect()
          .then((allDocs) => {
            const map = new Map<string, Doc<"documentos">[]>();
            for (const doc of allDocs) {
              if (!doc.transaccion_id) continue;
              const key = String(doc.transaccion_id);
              const list = map.get(key) || [];
              list.push(doc);
              map.set(key, list);
            }
            return map;
          })
      : mapReadBatches(
          transactions,
          (t): Promise<Doc<"documentos">[]> =>
            ctx.db
              .query("documentos")
              .withIndex("by_transaccion", (q) => q.eq("transaccion_id", t._id))
              .collect(),
        ).then((groups) => new Map(transactions.map((t, i) => [String(t._id), groups[i]] as const))),
  ]);

  const approvedInvoiceByTxId = new Map<string, Doc<"invoice_records">>();
  for (const invoice of [...approvedInvoices].sort((a, b) => b._creationTime - a._creationTime)) {
    if (!invoice.primary_transaction_id) continue;
    const key = String(invoice.primary_transaction_id);
    if (!approvedInvoiceByTxId.has(key)) approvedInvoiceByTxId.set(key, invoice);
  }

  const allPartidaIds = Array.from(
    new Set(
      transactions.flatMap((t) =>
        (lineItemsByTx.get(String(t._id)) || []).flatMap((item) => (item.partida_id ? [item.partida_id] : [])),
      ),
    ),
  );
  const allRunIds = Array.from(
    new Set(
      transactions.flatMap((t) => {
        const inv = approvedInvoiceByTxId.get(String(t._id));
        return inv?.active_run_id ? [inv.active_run_id] : [];
      }),
    ),
  );
  const firstDocStorageIds = Array.from(
    new Set(
      transactions.flatMap((t) => {
        const firstDoc = (docsByTx.get(String(t._id)) || []).find(isTransactionDocument);
        return firstDoc?.storage_id ? [firstDoc.storage_id] : [];
      }),
    ),
  );

  const [partidas, invoiceItemGroups, firstDocUrls] = await Promise.all([
    mapReadBatches(allPartidaIds, (id): Promise<Doc<"partidas"> | null> => ctx.db.get(id)),
    mapReadBatches(
      allRunIds,
      (runId): Promise<Doc<"invoice_items">[]> =>
        ctx.db
          .query("invoice_items")
          .withIndex("by_run", (q) => q.eq("run_id", runId))
          .collect(),
    ),
    mapReadBatches(firstDocStorageIds, (storageId) => ctx.storage.getUrl(storageId)),
  ]);

  const partidaById = new Map(partidas.flatMap((p) => (p ? [[String(p._id), p] as const] : [])));
  const itemsByRunId = new Map(allRunIds.map((runId, i) => [String(runId), invoiceItemGroups[i]] as const));
  const urlByStorageId = new Map(firstDocStorageIds.map((id, i) => [String(id), firstDocUrls[i]] as const));

  const categoryIds = Array.from(
    new Set(invoiceItemGroups.flat().flatMap((item) => (item.category_id ? [item.category_id] : []))),
  );
  const categories = await mapReadBatches(
    categoryIds,
    (id): Promise<Doc<"invoice_cost_categories"> | null> => ctx.db.get(id),
  );
  const categoryById = new Map(categories.flatMap((c) => (c ? [[String(c._id), c] as const] : [])));

  return transactions.map((transaction) => {
    const proveedor = transaction.proveedor_id
      ? providerSummaries.get(transaction.proveedor_id) ?? null
      : null;
    const approvedInvoice = approvedInvoiceByTxId.get(String(transaction._id));
    const lineItems = lineItemsByTx.get(String(transaction._id)) || [];
    const documents = docsByTx.get(String(transaction._id)) || [];

    const partidaNames: string[] = [];
    const costConcepts: string[] = [];
    for (const item of lineItems) {
      const partida = item.partida_id ? partidaById.get(String(item.partida_id)) ?? null : null;
      const label = item.concepto || partida?.sub_partida || partida?.familia || partida?.nombre || "Sin nombre";
      partidaNames.push(label);
      costConcepts.push(
        ...[
          item.concepto,
          item.sub_partida_snapshot,
          item.familia_snapshot,
          item.partida_nombre_snapshot,
          partida?.sub_partida,
          partida?.familia,
          partida?.nombre,
        ].flatMap((value) => (value?.trim() ? [value.trim()] : [])),
      );
    }

    const firstDoc = documents.find(isTransactionDocument);
    const firstDocumentUrl = firstDoc
      ? firstDoc.storage_id
        ? urlByStorageId.get(String(firstDoc.storage_id)) ?? null
        : firstDoc.image ?? null
      : null;

    const invoiceAnalysisTerms: string[] = [];
    if (approvedInvoice?.active_run_id) {
      const approvedItems = itemsByRunId.get(String(approvedInvoice.active_run_id)) || [];
      invoiceAnalysisTerms.push(
        ...approvedItems.map((item) => item.canonical_label),
        ...approvedItems.flatMap((item) => {
          const category = item.category_id ? categoryById.get(String(item.category_id)) : undefined;
          return category ? [category.code, category.label] : [];
        }),
        ...(approvedInvoice.folio ? [approvedInvoice.folio] : []),
        ...(approvedInvoice.uuid ? [approvedInvoice.uuid] : []),
      );
    }

    return {
      ...transaction,
      proveedor,
      lineItemsCount: lineItems.length,
      documentsCount: documents.filter(isTransactionDocument).length,
      partidaNames: partidaNames.slice(0, 3),
      costConcepts: [...new Set(costConcepts)],
      invoiceAnalysisTerms: [...new Set(invoiceAnalysisTerms)],
      invoiceIssuedAt: approvedInvoice?.issued_at,
      documentUrl: firstDocumentUrl,
    };
  });
}
