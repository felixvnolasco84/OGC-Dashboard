import { v } from "convex/values";
import type { Infer } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { action, internalMutation, internalQuery, mutation, type ActionCtx, type QueryCtx } from "./_generated/server";
import { assertCanWrite, canUserAccessDesarrollo, hasAdminAccess, hasGlobalAdminAccess } from "./permissions";
import {
  documentAmountMatches,
  isBitacoraDocument,
  isFinancialDocumentType,
  isTransactionDocument,
  transactionDocumentEvidence,
  transactionDocumentName,
  transactionDocumentScope as scopeValidator,
  transactionMatchesDocument,
  type TransactionDocumentEvidence,
} from "./transactionDocumentRules";

type Scope = Infer<typeof scopeValidator>;

function pagination(cursor: string | null, numItems: number, maximumRowsRead: number): Infer<typeof paginationOptsValidator> {
  return { cursor, numItems, maximumRowsRead };
}

function scopedDocuments(ctx: QueryCtx, scope: Scope) {
  return "proyecto_id" in scope
    ? ctx.db.query("documentos").withIndex("by_proyecto_uploaded", q => q.eq("proyecto", scope.proyecto_id))
    : ctx.db.query("documentos").withIndex("by_sales_proyecto", q => q.eq("sales_proyecto", scope.sales_proyecto_id));
}

function inScope(doc: Doc<"documentos">, scope: Scope) {
  return "proyecto_id" in scope
    ? doc.proyecto === scope.proyecto_id && !doc.sales_proyecto
    : doc.sales_proyecto === scope.sales_proyecto_id && !doc.proyecto;
}

function transactionsForScope(ctx: QueryCtx, scope: Scope) {
  return "proyecto_id" in scope
    ? ctx.db.query("transacciones").withIndex("by_proyecto", q => q.eq("proyecto", scope.proyecto_id)).collect()
    : ctx.db.query("sales_transacciones").withIndex("by_sales_proyecto_status", q => q.eq("sales_proyecto", scope.sales_proyecto_id)).collect();
}

async function assertSyncAccess(ctx: QueryCtx, scope: Scope) {
  const user = await assertCanWrite(ctx);
  if ("proyecto_id" in scope) {
    const project = await ctx.db.get(scope.proyecto_id);
    if (project && canUserAccessDesarrollo(user, project)) return user.clerkId;
  } else {
    const project = await ctx.db.get(scope.sales_proyecto_id);
    if (project && (hasGlobalAdminAccess(user) ||
      (hasAdminAccess(user) ? project.organization_id === user.organization_id :
        user.allowed_sales_projects?.includes(project._id)))) return user.clerkId;
  }
  throw new Error("No tienes acceso para sincronizar documentos en este proyecto.");
}

function canVerify(doc: Doc<"documentos">, scope: Scope) {
  return inScope(doc, scope) && isTransactionDocument(doc) &&
    !doc.transaccion_id && !doc.sales_transaccion_id && !doc.invoice_id;
}

export const getVerificationDocument = internalQuery({
  args: { scope: scopeValidator, id: v.id("documentos") },
  handler: async (ctx, { scope, id }) => {
    const actor = await assertSyncAccess(ctx, scope);
    const doc = await ctx.db.get(id);
    return { actor, document: doc && canVerify(doc, scope) ? doc : null };
  },
});

export const getSyncPage = internalQuery({
  args: { scope: scopeValidator, cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { scope, cursor }) => {
    await assertSyncAccess(ctx, scope);
    const [transactions, result] = await Promise.all([
      transactionsForScope(ctx, scope),
      scopedDocuments(ctx, scope).filter(q => q.and(
        q.eq(q.field("bitacora_id"), undefined),
        q.eq(q.field("transaccion_id"), undefined),
        q.eq(q.field("sales_transaccion_id"), undefined),
        q.eq(q.field("invoice_id"), undefined),
        q.eq(q.field("deleted_at"), undefined),
        q.neq(q.field("type"), "bitacora_foto"),
        q.neq(q.field("type"), "bitacora_documento"),
      )).paginate(pagination(cursor, 8, 512)),
    ]);
    const names = new Set(transactions.flatMap(tx => [tx.factura, tx.comprobante].map(transactionDocumentName)).filter(Boolean));
    const candidates = result.page.filter(doc => canVerify(doc, scope) &&
      (isFinancialDocumentType(doc.type) || names.has(transactionDocumentName(doc.nombre))));
    return {
      cursor: result.isDone ? null : result.continueCursor,
      candidates: candidates.map(doc => ({ id: doc._id, name: doc.nombre, storageId: doc.storage_id })),
    };
  },
});

const verifiedDocument = v.object({
  id: v.id("documentos"),
  storageId: v.id("_storage"),
  name: v.string(),
  evidence: transactionDocumentEvidence,
});

export const commitVerifiedDocuments = internalMutation({
  args: { scope: scopeValidator, documents: v.array(verifiedDocument) },
  handler: async (ctx, { scope, documents }) => {
    await assertSyncAccess(ctx, scope);
    const transactions = await transactionsForScope(ctx, scope);
    const providers = new Map<string, Doc<"proveedores"> | null>();
    const linked: string[] = [];
    const unverified: string[] = [];
    for (const input of documents) {
      const doc = await ctx.db.get(input.id);
      if (!doc || !canVerify(doc, scope) || doc.nombre !== input.name || doc.storage_id !== input.storageId) {
        unverified.push(input.name);
        continue;
      }
      const matches: (typeof transactions)[number][] = [];
      for (const tx of transactions) {
        if (!documentAmountMatches(tx, input.evidence)) continue;
        let party;
        if ("proyecto" in tx) {
          const providerId = tx.proveedor_id;
          if (providerId && !providers.has(providerId)) providers.set(providerId, await ctx.db.get(providerId));
          const provider = providerId ? providers.get(providerId) : null;
          party = { name: provider?.razon_social || tx.proveedor, rfc: provider?.rfc };
        } else {
          party = { name: tx.nombre_cliente };
        }
        if (transactionMatchesDocument(tx, doc.nombre, input.evidence, party)) matches.push(tx);
        if (matches.length > 1) break;
      }
      const [match] = matches;
      if (matches.length !== 1) {
        unverified.push(input.name);
        continue;
      }
      await ctx.db.patch(doc._id, "proyecto" in match
        ? { transaccion_id: match._id }
        : { sales_transaccion_id: match._id });
      linked.push(input.name);
    }
    return { linked, unverified };
  },
});

type SyncResult = { linked: number; unverified: string[]; cursor: string | null };

async function syncPage(ctx: ActionCtx, scope: Scope, cursor: string | null): Promise<SyncResult> {
  const page = await ctx.runQuery(internal.sync.getSyncPage, { scope, cursor });
  const verified: Infer<typeof verifiedDocument>[] = [];
  const unverified: string[] = [];

  // Bound concurrent file reads and PDF/image extraction calls.
  for (let offset = 0; offset < page.candidates.length; offset += 2) {
    const batch = page.candidates.slice(offset, offset + 2);
    const results = await Promise.all(batch.map(async candidate => {
      const { id, name, storageId } = candidate;
      if (!storageId) return null;
      try {
        const evidence: TransactionDocumentEvidence = await ctx.runAction(internal.invoiceProcessing.readTransactionDocumentEvidence, {
          id, storageId, scope,
        });
        return { id, name, storageId, evidence };
      } catch {
        return null;
      }
    }));
    results.forEach((result, index) => {
      if (result) verified.push(result);
      else unverified.push(batch[index].name);
    });
  }

  const committed = verified.length ? await ctx.runMutation(internal.sync.commitVerifiedDocuments, {
    scope, documents: verified,
  }) : { linked: [], unverified: [] };
  return {
    linked: committed.linked.length,
    unverified: [...unverified, ...committed.unverified],
    cursor: page.cursor,
  };
}

export const verifyTransactionDocuments = action({
  args: { proyecto_id: v.id("desarrollos"), cursor: v.union(v.string(), v.null()) },
  handler: (ctx, { proyecto_id, cursor }): Promise<SyncResult> => syncPage(ctx, { proyecto_id }, cursor),
});

export const verifySalesTransactionDocuments = action({
  args: { sales_proyecto_id: v.id("sales_projects"), cursor: v.union(v.string(), v.null()) },
  handler: (ctx, { sales_proyecto_id, cursor }): Promise<SyncResult> => syncPage(ctx, { sales_proyecto_id }, cursor),
});

// Older web builds still call these mutations. Prevent filename-only writes from those clients.
export const syncTransactionsWithDocuments = mutation({
  args: { proyecto_id: v.id("desarrollos") },
  handler: () => { throw new Error("Actualiza la aplicación para sincronizar documentos con verificación de contenido."); },
});

export const syncSalesTransactionsWithDocuments = mutation({
  args: { sales_proyecto_id: v.id("sales_projects") },
  handler: () => { throw new Error("Actualiza la aplicación para sincronizar documentos con verificación de contenido."); },
});

const bitacoraLink = v.object({
  id: v.id("documentos"),
  transaccion_id: v.optional(v.id("transacciones")),
  sales_transaccion_id: v.optional(v.id("sales_transacciones")),
});

export const auditBitacoraTransactionLinks = internalQuery({
  args: { scope: scopeValidator, cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { scope, cursor }) => {
    const { page, isDone, continueCursor } = await scopedDocuments(ctx, scope)
      .filter(q => q.or(q.neq(q.field("transaccion_id"), undefined), q.neq(q.field("sales_transaccion_id"), undefined)))
      .paginate(pagination(cursor, 100, 1000));
    return {
      cursor: isDone ? null : continueCursor,
      links: page.filter(isBitacoraDocument).map(doc => ({
        id: doc._id, nombre: doc.nombre, type: doc.type,
        transaccion_id: doc.transaccion_id, sales_transaccion_id: doc.sales_transaccion_id,
      })),
    };
  },
});

export const removeBitacoraTransactionLinks = internalMutation({
  args: { scope: scopeValidator, links: v.array(bitacoraLink) },
  handler: async (ctx, { scope, links }) => {
    if (links.length > 100) throw new Error("El lote de limpieza excede 100 documentos.");
    const removed = [];
    for (const link of links) {
      const doc = await ctx.db.get(link.id);
      const sameProject = doc && ("proyecto_id" in scope
        ? doc.proyecto === scope.proyecto_id : doc.sales_proyecto === scope.sales_proyecto_id);
      if (!doc || !sameProject || !isBitacoraDocument(doc) || (!doc.transaccion_id && !doc.sales_transaccion_id) ||
        doc.transaccion_id !== link.transaccion_id || doc.sales_transaccion_id !== link.sales_transaccion_id) continue;
      await ctx.db.patch(doc._id, { transaccion_id: undefined, sales_transaccion_id: undefined });
      removed.push(doc._id);
    }
    return removed;
  },
});
