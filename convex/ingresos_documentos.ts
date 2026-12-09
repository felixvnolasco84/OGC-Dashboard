import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import { assertIncomeManager, assertIncomeProjectAccess } from "./permissions";
import { recordEntityHistory } from "./changeHistory";
import { deleteStorageIfUnreferenced } from "./documentos";
import type { MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";

async function isOriginalExcel(ctx: MutationCtx, storageId: Id<"_storage">) {
  return Boolean(await ctx.db.query("income_import_attempts").withIndex("by_storage", q => q.eq("storage_id", storageId)).first());
}

// ============================================
// QUERIES
// ============================================

// Get all documents for an ingreso (with URLs)
export const getByIngreso = query({
  args: { ingreso_id: v.id("ingresos") },
  handler: async (ctx, args) => {
    const ingreso = await ctx.db.get(args.ingreso_id);
    if (!ingreso) throw new Error("Ingreso no encontrado.");
    await assertIncomeProjectAccess(ctx, ingreso.proyecto);
    const documents = await ctx.db
      .query("ingresos_documentos")
      .withIndex("by_ingreso", (q) => q.eq("ingreso_id", args.ingreso_id))
      .collect();

    // Enrich with URLs for Convex storage files
    return await Promise.all(
      documents.map(async (doc) => {
        const url = await ctx.storage.getUrl(doc.storage_id);
        return { ...doc, url };
      })
    );
  },
});

// Get all documents for a proyecto (with URLs)
export const getByProyecto = query({
  args: { proyecto_id: v.id("desarrollos") },
  handler: async (ctx, args) => {
    await assertIncomeProjectAccess(ctx, args.proyecto_id);
    const documents = await ctx.db
      .query("ingresos_documentos")
      .withIndex("by_proyecto", (q) => q.eq("proyecto", args.proyecto_id))
      .collect();

    // Enrich with URLs for Convex storage files
    return await Promise.all(
      documents.map(async (doc) => {
        const url = await ctx.storage.getUrl(doc.storage_id);
        return { ...doc, url };
      })
    );
  },
});

// Get document by ID (with URL)
export const getById = query({
  args: { id: v.id("ingresos_documentos") },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.id);
    if (!doc) return null;
    await assertIncomeProjectAccess(ctx, doc.proyecto);

    const url = await ctx.storage.getUrl(doc.storage_id);
    return { ...doc, url };
  },
});

// Get file URL from storage
export const getUrl = query({
  args: { storage_id: v.id("_storage") },
  handler: async (ctx, args) => {
    const doc = await ctx.db.query("ingresos_documentos")
      .withIndex("by_storage", (q) => q.eq("storage_id", args.storage_id))
      .first();
    if (!doc) return null;
    await assertIncomeProjectAccess(ctx, doc.proyecto);
    return await ctx.storage.getUrl(args.storage_id);
  },
});

// Get version history for a specific ingreso document
export const getHistory = query({
  args: { documento_id: v.id("ingresos_documentos") },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documento_id);
    if (!doc) return [];
    await assertIncomeProjectAccess(ctx, doc.proyecto);

    const rows = await ctx.db
      .query("financial_document_history")
      .withIndex("by_parent_replaced", (q) =>
        q.eq("parent_type", "ingreso_documento").eq("parent_id", String(args.documento_id)),
      )
      .order("desc")
      .collect();

    return await Promise.all(
      rows.map(async (row) => ({
        ...row,
        url: await ctx.storage.getUrl(row.storage_id),
      })),
    );
  },
});

// Get version history across documents of an ingreso
export const getHistoryByIngreso = query({
  args: { ingreso_id: v.id("ingresos") },
  handler: async (ctx, args) => {
    const ingreso = await ctx.db.get(args.ingreso_id);
    if (!ingreso) return [];
    await assertIncomeProjectAccess(ctx, ingreso.proyecto);

    const rows = await ctx.db
      .query("financial_document_history")
      .withIndex("by_ingreso_replaced", (q) => q.eq("ingreso_id", args.ingreso_id))
      .order("desc")
      .collect();

    return await Promise.all(
      rows.map(async (row) => ({
        ...row,
        url: await ctx.storage.getUrl(row.storage_id),
      })),
    );
  },
});

// ============================================
// MUTATIONS
// ============================================

// Generate upload URL for file upload
export const generateUploadUrl = mutation({
  handler: async (ctx) => {
    await assertIncomeManager(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});

// Create new ingreso document with Convex storage
export const create = mutation({
  args: {
    ingreso_id: v.id("ingresos"),
    proyecto: v.id("desarrollos"),
    nombre: v.string(),
    descripcion: v.optional(v.string()),
    storage_id: v.id("_storage"),
    type: v.string(),
    size: v.number(),
    clerk_id: v.optional(v.string()), // Legacy argument; attribution comes from the session.
  },
  handler: async (ctx, args) => {
    const user = await assertIncomeManager(ctx);
    const ingreso = await ctx.db.get(args.ingreso_id);
    if (!ingreso || ingreso.proyecto !== args.proyecto) {
      throw new Error("El ingreso no pertenece al proyecto del documento.");
    }
    await assertIncomeProjectAccess(ctx, ingreso.proyecto);

    if (await isOriginalExcel(ctx, args.storage_id)) throw new Error("El Excel fuente se conserva en el historial; no puede usarse como comprobante individual.");
    const documentId = await ctx.db.insert("ingresos_documentos", {
      ingreso_id: args.ingreso_id,
      proyecto: args.proyecto,
      nombre: args.nombre,
      descripcion: args.descripcion,
      storage_id: args.storage_id,
      type: args.type,
      size: args.size,
      uploaded_at: Date.now(),
      uploaded_by_id: user._id,
      uploaded_by_name: user.name,
    });

    await recordEntityHistory(ctx, {
      entity_type: "ingreso",
      entity_id: String(args.ingreso_id),
      entity_label: ingreso.descripcion || "Ingreso",
      proyecto: args.proyecto,
      action: "updated",
      changes: [{ field: "documento", new_value: args.nombre }],
      actor: user,
    });

    return documentId;
  },
});

// Replace an existing ingreso document while preserving version history
export const replace = mutation({
  args: {
    id: v.id("ingresos_documentos"),
    storage_id: v.id("_storage"),
    nombre: v.string(),
    descripcion: v.optional(v.string()),
    type: v.optional(v.string()),
    size: v.number(),
  },
  handler: async (ctx, args) => {
    const user = await assertIncomeManager(ctx);
    const doc = await ctx.db.get(args.id);
    if (!doc) {
      throw new Error("Documento no encontrado.");
    }
    await assertIncomeProjectAccess(ctx, doc.proyecto);
    if (await isOriginalExcel(ctx, args.storage_id)) {
      throw new Error("El Excel fuente se conserva en el historial; no puede usarse como comprobante individual.");
    }

    const now = Date.now();
    await ctx.db.insert("financial_document_history", {
      parent_type: "ingreso_documento",
      parent_id: String(doc._id),
      ingreso_id: doc.ingreso_id,
      proyecto: doc.proyecto,
      storage_id: doc.storage_id,
      nombre: doc.nombre,
      type: doc.type,
      size: doc.size,
      replaced_at: now,
      replaced_by_id: user._id,
      replaced_by_name: user.name,
    });

    await ctx.db.patch(doc._id, {
      storage_id: args.storage_id,
      nombre: args.nombre,
      descripcion: args.descripcion ?? doc.descripcion,
      type: args.type ?? doc.type,
      size: args.size,
      uploaded_at: now,
      uploaded_by_id: user._id,
      uploaded_by_name: user.name,
    });

    const ingreso = await ctx.db.get(doc.ingreso_id);
    await recordEntityHistory(ctx, {
      entity_type: "ingreso",
      entity_id: String(doc.ingreso_id),
      entity_label: ingreso?.descripcion || "Ingreso",
      proyecto: doc.proyecto,
      action: "file_replaced",
      changes: [{ field: "documento", old_value: doc.nombre, new_value: args.nombre }],
      actor: user,
    });

    return doc._id;
  },
});

// Delete ingreso document (also deletes from storage if unreferenced)
export const remove = mutation({
  args: { id: v.id("ingresos_documentos") },
  handler: async (ctx, args) => {
    const user = await assertIncomeManager(ctx);
    const doc = await ctx.db.get(args.id);
    if (!doc) {
      throw new Error("Document not found");
    }
    await assertIncomeProjectAccess(ctx, doc.proyecto);

    const [historyRows, ingreso] = await Promise.all([
      ctx.db
        .query("financial_document_history")
        .withIndex("by_parent_replaced", (q) =>
          q.eq("parent_type", "ingreso_documento").eq("parent_id", String(doc._id)),
        )
        .collect(),
      ctx.db.get(doc.ingreso_id),
    ]);

    const storageCandidates = new Set<Id<"_storage">>([doc.storage_id]);
    for (const row of historyRows) {
      storageCandidates.add(row.storage_id);
      await ctx.db.delete(row._id);
    }

    await ctx.db.delete(args.id);

    for (const storageId of storageCandidates) {
      if (!(await isOriginalExcel(ctx, storageId))) {
        await deleteStorageIfUnreferenced(ctx, storageId);
      }
    }

    await recordEntityHistory(ctx, {
      entity_type: "ingreso",
      entity_id: String(doc.ingreso_id),
      entity_label: ingreso?.descripcion || "Ingreso",
      proyecto: doc.proyecto,
      action: "updated",
      changes: [{ field: "documento", old_value: doc.nombre }],
      actor: user,
    });

    return { success: true };
  },
});

// Delete all documents for an ingreso (called when ingreso is deleted)
export const removeByIngreso = mutation({
  args: { ingreso_id: v.id("ingresos") },
  handler: async (ctx, args) => {
    await assertIncomeManager(ctx);
    const ingreso = await ctx.db.get(args.ingreso_id);
    if (!ingreso) throw new Error("Ingreso no encontrado.");
    await assertIncomeProjectAccess(ctx, ingreso.proyecto);
    const [documents, historyRows] = await Promise.all([
      ctx.db
        .query("ingresos_documentos")
        .withIndex("by_ingreso", (q) => q.eq("ingreso_id", args.ingreso_id))
        .collect(),
      ctx.db
        .query("financial_document_history")
        .withIndex("by_ingreso_replaced", (q) => q.eq("ingreso_id", args.ingreso_id))
        .collect(),
    ]);

    const storageCandidates = new Set<Id<"_storage">>();
    for (const row of historyRows) {
      storageCandidates.add(row.storage_id);
      await ctx.db.delete(row._id);
    }
    for (const doc of documents) {
      storageCandidates.add(doc.storage_id);
      await ctx.db.delete(doc._id);
    }

    for (const storageId of storageCandidates) {
      if (!(await isOriginalExcel(ctx, storageId))) {
        await deleteStorageIfUnreferenced(ctx, storageId);
      }
    }

    return { success: true, deletedCount: documents.length };
  },
});
