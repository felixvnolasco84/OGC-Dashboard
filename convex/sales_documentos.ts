import { query, mutation } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { v } from "convex/values";
import { assertCanWrite } from "./permissions";
import { mapReadBatches } from "./queryReads";
import {
  assertSalesProjectAccess,
  deleteStorageIfUnreferenced,
  enrichDocumentUrl,
  getAccessibleScopes,
} from "./documentos";

// Get all sales documents accessible to the current user
export const getAll = query({
  args: {},
  handler: async (ctx) => {
    const scopes = await getAccessibleScopes(ctx);
    const documentos = (await ctx.db.query("documentos").collect()).filter(
      (doc) =>
        Boolean(doc.sales_proyecto) &&
        scopes.allowedSalesProjectIds.has(doc.sales_proyecto!),
    );

    return await mapReadBatches(documentos, (doc) => enrichDocumentUrl(ctx, doc));
  },
});

// Get all documents for a sales project
export const getBySalesProyecto = query({
  args: { sales_proyecto_id: v.id("sales_projects") },
  handler: async (ctx, args) => {
    await assertSalesProjectAccess(ctx, args.sales_proyecto_id);
    const documentos = await ctx.db
      .query("documentos")
      .withIndex("by_sales_proyecto", (q) => q.eq("sales_proyecto", args.sales_proyecto_id))
      .collect();

    return await mapReadBatches(documentos, (doc) => enrichDocumentUrl(ctx, doc));
  },
});

// Delete a sales document safely
export const deleteDocument = mutation({
  args: { id: v.id("documentos") },
  handler: async (ctx, args) => {
    await assertCanWrite(ctx);
    const documento = await ctx.db.get(args.id);
    if (!documento) {
      throw new Error("Documento no encontrado.");
    }
    if (!documento.sales_proyecto) {
      throw new Error("El documento no pertenece a un proyecto de ventas.");
    }
    await assertSalesProjectAccess(ctx, documento.sales_proyecto);

    const historyEntries = await ctx.db
      .query("documentos_historial")
      .withIndex("by_documento_replaced", (q) => q.eq("documento_id", args.id))
      .collect();
    const candidateStorageIds = new Set<Id<"_storage">>();
    if (documento.storage_id) candidateStorageIds.add(documento.storage_id);
    for (const entry of historyEntries) {
      if (entry.storage_id) candidateStorageIds.add(entry.storage_id);
      await ctx.db.delete(entry._id);
    }

    await ctx.db.delete(args.id);

    for (const storageId of candidateStorageIds) {
      await deleteStorageIfUnreferenced(ctx, storageId);
    }

    return { success: true };
  },
});
