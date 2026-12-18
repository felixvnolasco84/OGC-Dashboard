import { isTransactionDocument } from "./transactionDocumentRules";
import { mutation, query } from "./workspaceServer";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { v } from "convex/values";
import {
    assertCanWrite,
    checkDesarrolloAccess,
    getCurrentUserOrThrow,
    getUserDesarrollos,
    hasAdminAccess,
    hasGlobalAdminAccess,
} from "./permissions";
import {
    assertNonProjectFolder,
    assertProjectFolder,
    assertSalesProjectFolder,
    ensureProjectDocumentRoot,
    ensureSalesProjectDocumentRoot,
    findProjectDocumentRoot,
    findSalesProjectDocumentRoot,
    resolveProjectDocumentFolder,
    resolveSalesProjectDocumentFolder,
} from "./projectDocumentFolders";
import { markLinkedInvoiceStaleForDocument } from "./invoiceIntegrity";
import { mapReadBatches } from "./queryReads";
import { paginationOptsValidator } from "convex/server";

export async function assertSalesProjectAccess(
    ctx: QueryCtx | MutationCtx,
    projectId: Id<"sales_projects">,
) {
    const user = await getCurrentUserOrThrow(ctx);
    const project = await ctx.db.get(projectId);
    if (!project) throw new Error("Proyecto de ventas no encontrado.");
    if (hasGlobalAdminAccess(user)) return user;
    if (
        hasAdminAccess(user) &&
        Boolean(user.organization_id) &&
        project.organization_id === user.organization_id
    ) {
        return user;
    }
    if (user.allowed_sales_projects?.includes(projectId)) return user;
    throw new Error("No tienes acceso al proyecto de ventas.");
}

export async function assertDocumentAccess(ctx: QueryCtx | MutationCtx, document: Doc<"documentos">) {
    if (document.proyecto) {
        if (!(await checkDesarrolloAccess(ctx, document.proyecto))) throw new Error("No tienes acceso al documento.");
        return;
    }
    if (document.sales_proyecto) {
        await assertSalesProjectAccess(ctx, document.sales_proyecto);
        return;
    }
    const user = await getCurrentUserOrThrow(ctx);
    if (!hasAdminAccess(user)) throw new Error("No tienes acceso al documento.");
}

export async function getAccessibleScopes(ctx: QueryCtx | MutationCtx) {
    const user = await getCurrentUserOrThrow(ctx);
    const isGlobalAdmin = hasGlobalAdminAccess(user);
    const proyectos = await getUserDesarrollos(ctx);

    let salesProjects: Doc<"sales_projects">[] = [];
    if (isGlobalAdmin) {
        salesProjects = await ctx.db.query("sales_projects").collect();
    } else if (hasAdminAccess(user) && user.organization_id) {
        const [orgSales, allowed] = await Promise.all([
            ctx.db
                .query("sales_projects")
                .withIndex("by_organization", (q) => q.eq("organization_id", user.organization_id))
                .collect(),
            mapReadBatches(user.allowed_sales_projects || [], (id) => ctx.db.get(id)),
        ]);
        const byId = new Map<string, Doc<"sales_projects">>();
        for (const p of [...orgSales, ...allowed]) {
            if (p) byId.set(p._id, p);
        }
        salesProjects = Array.from(byId.values());
    } else {
        const allowed = await mapReadBatches(user.allowed_sales_projects || [], (id) => ctx.db.get(id));
        salesProjects = allowed.filter((p): p is Doc<"sales_projects"> => Boolean(p));
    }

    return {
        user,
        isGlobalAdmin,
        allowedDesarrolloIds: new Set<string>(proyectos.map((p) => p._id)),
        allowedSalesProjectIds: new Set<string>(salesProjects.map((p) => p._id)),
        proyectos,
        salesProjects,
    };
}

type AccessibleScopes = Awaited<ReturnType<typeof getAccessibleScopes>>;

function canAccessDocumentRecord(doc: Doc<"documentos">, scopes: AccessibleScopes): boolean {
    if (doc.proyecto) return scopes.allowedDesarrolloIds.has(doc.proyecto);
    if (doc.sales_proyecto) return scopes.allowedSalesProjectIds.has(doc.sales_proyecto);
    return hasAdminAccess(scopes.user);
}

function canAccessFolderRecord(folder: Doc<"document_folders">, scopes: AccessibleScopes): boolean {
    if (folder.proyecto) return scopes.allowedDesarrolloIds.has(folder.proyecto);
    if (folder.sales_proyecto) return scopes.allowedSalesProjectIds.has(folder.sales_proyecto);
    return hasAdminAccess(scopes.user);
}

export async function deleteStorageIfUnreferenced(
    ctx: MutationCtx,
    storageId?: Id<"_storage">,
) {
    if (!storageId || typeof ctx.storage.delete !== "function") return;
    const [docRef, historyRef, planRevisionRef, financialHistoryRef, ingresoDocRef, incomeImportRef] = await Promise.all([
        ctx.db.query("documentos").withIndex("by_storage", (q) => q.eq("storage_id", storageId)).first(),
        ctx.db.query("documentos_historial").withIndex("by_storage", (q) => q.eq("storage_id", storageId)).first(),
        ctx.db.query("plano_revisiones").withIndex("by_storage", (q) => q.eq("storage_id", storageId)).first(),
        ctx.db.query("financial_document_history").withIndex("by_storage", (q) => q.eq("storage_id", storageId)).first(),
        ctx.db.query("ingresos_documentos").withIndex("by_storage", (q) => q.eq("storage_id", storageId)).first(),
        ctx.db.query("income_import_attempts").withIndex("by_storage", (q) => q.eq("storage_id", storageId)).first(),
    ]);
    if (docRef || historyRef || planRevisionRef || financialHistoryRef || ingresoDocRef || incomeImportRef) return;
    try {
        await ctx.storage.delete(storageId);
    } catch {
        // Storage entry may already be deleted or synthetic in tests.
    }
}

export const enrichDocumentUrl = async (ctx: QueryCtx, doc: Doc<"documentos">) => {
    if (doc.storage_id) {
        const url = await ctx.storage.getUrl(doc.storage_id);
        return { ...doc, url };
    }

    return { ...doc, url: doc.image || null };
};

// Get all documents (with URLs, scoped to accessible projects)
export const getAll = query(async (ctx) => {
    const scopes = await getAccessibleScopes(ctx);
    const documents = (await ctx.db.query("documentos").collect()).filter((doc) =>
        canAccessDocumentRecord(doc, scopes),
    );

    return await mapReadBatches(documents, (doc) => enrichDocumentUrl(ctx, doc));
});

export const getFileManager = query({
    args: {
        folder_id: v.optional(v.id("document_folders")),
    },
    handler: async (ctx, args) => {
        const scopes = await getAccessibleScopes(ctx);
        if (args.folder_id) {
            const folder = await ctx.db.get(args.folder_id);
            if (!folder || !canAccessFolderRecord(folder, scopes)) {
                throw new Error("No tienes acceso a esta carpeta.");
            }
        }
        const [documents, allFolders] = await Promise.all([
            ctx.db
                .query("documentos")
                .withIndex("by_folder_uploaded", (q) => q.eq("folder_id", args.folder_id))
                .collect(),
            ctx.db.query("document_folders").collect(),
        ]);

        const accessibleDocs = documents.filter((doc) => canAccessDocumentRecord(doc, scopes));
        const documentos = await mapReadBatches(accessibleDocs, (doc) => enrichDocumentUrl(ctx, doc));
        const folders = allFolders.filter((folder) => canAccessFolderRecord(folder, scopes));

        return {
            documentos,
            folders,
            proyectos: scopes.proyectos,
            salesProjects: scopes.salesProjects,
        };
    },
});

const normalize = (value: string) => value.toLowerCase().trim();

export const getFileManagerMetadata = query({
    handler: async (ctx) => {
        const scopes = await getAccessibleScopes(ctx);
        const [allFolders, allDocuments] = await Promise.all([
            ctx.db.query("document_folders").collect(),
            ctx.db.query("documentos").collect(),
        ]);

        const folders = allFolders.filter((folder) => canAccessFolderRecord(folder, scopes));
        const documentCountsByFolder = allDocuments.reduce<Record<string, number>>((counts, doc) => {
            if (!canAccessDocumentRecord(doc, scopes)) return counts;
            const key = doc.folder_id || "root";
            counts[key] = (counts[key] || 0) + 1;
            return counts;
        }, {});

        return {
            folders,
            documentCountsByFolder,
            proyectos: scopes.proyectos,
            salesProjects: scopes.salesProjects,
        };
    },
});

export const getSalesFileManagerMetadata = query({
    handler: async (ctx) => {
        const scopes = await getAccessibleScopes(ctx);
        const [folderGroups, documentGroups] = await Promise.all([
            mapReadBatches(scopes.salesProjects, project => ctx.db.query("document_folders")
                .withIndex("by_sales_proyecto", q => q.eq("sales_proyecto", project._id)).collect()),
            mapReadBatches(scopes.salesProjects, project => ctx.db.query("documentos")
                .withIndex("by_sales_proyecto", q => q.eq("sales_proyecto", project._id)).collect()),
        ]);

        const folders = folderGroups.flat().sort((a, b) => a._creationTime - b._creationTime);
        const documentCountsByFolder = documentGroups.flat().reduce<Record<string, number>>((counts, doc) => {
            if (!doc.sales_proyecto || !scopes.allowedSalesProjectIds.has(doc.sales_proyecto)) return counts;
            const key = doc.folder_id || "root";
            counts[key] = (counts[key] || 0) + 1;
            return counts;
        }, {});

        return {
            folders,
            documentCountsByFolder,
            proyectos: [] as Doc<"desarrollos">[],
            salesProjects: scopes.salesProjects,
        };
    },
});

export const getProjectFileManagerMetadata = query({
    args: {
        proyecto: v.id("desarrollos"),
    },
    handler: async (ctx, args) => {
        if (!(await checkDesarrolloAccess(ctx, args.proyecto))) throw new Error("No tienes acceso al proyecto.");
        const root = await findProjectDocumentRoot(ctx, args.proyecto);
        const [projectFolders, documents, proyectos, salesProjects] = await Promise.all([
            ctx.db
                .query("document_folders")
                .withIndex("by_proyecto", (q) => q.eq("proyecto", args.proyecto))
                .collect(),
            ctx.db
                .query("documentos")
                .withIndex("by_proyecto_uploaded", (q) => q.eq("proyecto", args.proyecto))
                .collect(),
            ctx.db.query("desarrollos").collect(),
            ctx.db.query("sales_projects").collect(),
        ]);

        const folderById = new Map<string, Doc<"document_folders">>();
        const includeFolderIds = new Set<string>();

        projectFolders.forEach((folder) => {
            folderById.set(folder._id, folder);
            includeFolderIds.add(folder._id);
        });

        let pendingIds: string[] = [];
        for (const doc of documents) {
            if (doc.folder_id) pendingIds.push(doc.folder_id);
        }
        while (pendingIds.length > 0) {
            const nextIds: string[] = [];
            const missingIds: string[] = [];
            for (const folderId of pendingIds) {
                if (includeFolderIds.has(folderId)) continue;
                includeFolderIds.add(folderId);
                const cached = folderById.get(folderId);
                if (cached) {
                    if (cached.parent_folder_id) nextIds.push(cached.parent_folder_id);
                } else {
                    missingIds.push(folderId);
                }
            }
            if (missingIds.length > 0) {
                const fetched = await mapReadBatches(
                    missingIds,
                    (id) => ctx.db.get(id as Doc<"document_folders">["_id"]),
                );
                for (const folder of fetched) {
                    if (!folder) continue;
                    folderById.set(folder._id, folder);
                    if (folder.parent_folder_id) nextIds.push(folder.parent_folder_id);
                }
            }
            pendingIds = nextIds;
        }

        const documentCountsByFolder = documents.reduce<Record<string, number>>((counts, doc) => {
            const key = doc.folder_id || "root";
            counts[key] = (counts[key] || 0) + 1;
            return counts;
        }, {});

        return {
            projectRootFolderId: root?._id,
            folders: Array.from(includeFolderIds)
                .map((folderId) => folderById.get(folderId))
                .filter(Boolean),
            documentCountsByFolder,
            proyectos,
            salesProjects,
        };
    },
});

export const getSalesProjectFileManagerMetadata = query({
    args: {
        sales_proyecto: v.id("sales_projects"),
    },
    handler: async (ctx, args) => {
        await assertSalesProjectAccess(ctx, args.sales_proyecto);
        const root = await findSalesProjectDocumentRoot(ctx, args.sales_proyecto);
        const [projectFolders, documents, salesProjects] = await Promise.all([
            ctx.db
                .query("document_folders")
                .withIndex("by_sales_proyecto", (q) => q.eq("sales_proyecto", args.sales_proyecto))
                .collect(),
            ctx.db
                .query("documentos")
                .withIndex("by_sales_proyecto", (q) => q.eq("sales_proyecto", args.sales_proyecto))
                .collect(),
            ctx.db.query("sales_projects").collect(),
        ]);

        const folderById = new Map<string, Doc<"document_folders">>();
        const includeFolderIds = new Set<string>();

        projectFolders.forEach((folder) => {
            folderById.set(folder._id, folder);
            includeFolderIds.add(folder._id);
        });

        let pendingIds: string[] = [];
        for (const doc of documents) {
            if (doc.folder_id) pendingIds.push(doc.folder_id);
        }
        while (pendingIds.length > 0) {
            const nextIds: string[] = [];
            const missingIds: string[] = [];
            for (const folderId of pendingIds) {
                if (includeFolderIds.has(folderId)) continue;
                includeFolderIds.add(folderId);
                const cached = folderById.get(folderId);
                if (cached) {
                    if (cached.parent_folder_id) nextIds.push(cached.parent_folder_id);
                } else {
                    missingIds.push(folderId);
                }
            }
            if (missingIds.length > 0) {
                const fetched = await mapReadBatches(
                    missingIds,
                    (id) => ctx.db.get(id as Id<"document_folders">),
                );
                for (const folder of fetched) {
                    if (!folder) continue;
                    folderById.set(folder._id, folder);
                    if (folder.parent_folder_id) nextIds.push(folder.parent_folder_id);
                }
            }
            pendingIds = nextIds;
        }

        const documentCountsByFolder = documents.reduce<Record<string, number>>((counts, doc) => {
            const key = doc.folder_id || "root";
            counts[key] = (counts[key] || 0) + 1;
            return counts;
        }, {});

        return {
            projectRootFolderId: root?._id,
            folders: Array.from(includeFolderIds)
                .map((folderId) => folderById.get(folderId))
                .filter(Boolean),
            documentCountsByFolder,
            proyectos: [] as Doc<"desarrollos">[],
            salesProjects,
        };
    },
});

export const listFileManagerDocuments = query({
    args: {
        folder_id: v.optional(v.id("document_folders")),
        proyecto: v.optional(v.id("desarrollos")),
        sales_proyecto: v.optional(v.id("sales_projects")),
        scope: v.optional(v.union(v.literal("all"), v.literal("sales"))),
        type: v.optional(v.string()),
        search: v.optional(v.string()),
        page: v.number(),
        pageSize: v.number(),
    },
    handler: async (ctx, args) => {
        const search = normalize(args.search || "");
        const page = Math.max(args.page, 1);
        const pageSize = Math.min(Math.max(args.pageSize, 1), 100);

        let queryBuilder;
        let scopes: AccessibleScopes | undefined;
        let projectRootId: Id<"document_folders"> | undefined;
        let salesProjectRootId: Id<"document_folders"> | undefined;

        if (args.proyecto) {
            if (!(await checkDesarrolloAccess(ctx, args.proyecto))) throw new Error("No tienes acceso al proyecto.");
            projectRootId = (await findProjectDocumentRoot(ctx, args.proyecto))?._id;
            const proyecto = args.proyecto;
            const docType = args.type;
            queryBuilder = docType
                ? ctx.db
                    .query("documentos")
                    .withIndex("by_folder_proyecto_type", (q) =>
                        q.eq("folder_id", args.folder_id).eq("proyecto", proyecto).eq("type", docType)
                    )
                : ctx.db
                    .query("documentos")
                    .withIndex("by_folder_proyecto", (q) =>
                        q.eq("folder_id", args.folder_id).eq("proyecto", proyecto)
                    );
        } else if (args.sales_proyecto) {
            await assertSalesProjectAccess(ctx, args.sales_proyecto);
            salesProjectRootId = (await findSalesProjectDocumentRoot(ctx, args.sales_proyecto))?._id;
            const salesProyecto = args.sales_proyecto;
            const docType = args.type;
            queryBuilder = docType
                ? ctx.db
                    .query("documentos")
                    .withIndex("by_folder_sales_proyecto_type", (q) =>
                        q.eq("folder_id", args.folder_id).eq("sales_proyecto", salesProyecto).eq("type", docType)
                    )
                : ctx.db
                    .query("documentos")
                    .withIndex("by_folder_sales_proyecto", (q) =>
                        q.eq("folder_id", args.folder_id).eq("sales_proyecto", salesProyecto)
                    );
        } else {
            scopes = await getAccessibleScopes(ctx);
            if (args.folder_id) {
                const folder = await ctx.db.get(args.folder_id);
                if (!folder || !canAccessFolderRecord(folder, scopes)) {
                    throw new Error("No tienes acceso a esta carpeta.");
                }
            }
            if (args.type) {
                const type = args.type;
                queryBuilder = ctx.db
                    .query("documentos")
                    .withIndex("by_folder_type", (q) =>
                        q.eq("folder_id", args.folder_id).eq("type", type)
                    );
            } else {
                queryBuilder = ctx.db
                    .query("documentos")
                    .withIndex("by_folder_uploaded", (q) => q.eq("folder_id", args.folder_id));
            }
        }

        let documents = await queryBuilder.order("desc").collect();
        if (args.proyecto && !args.folder_id && projectRootId) {
            const rootDocuments = await ctx.db.query("documentos")
                .withIndex("by_folder_proyecto", q => q.eq("folder_id", projectRootId).eq("proyecto", args.proyecto))
                .collect();
            documents = [...documents, ...rootDocuments].sort((a, b) => b._creationTime - a._creationTime);
        }
        if (args.sales_proyecto && !args.folder_id && salesProjectRootId) {
            const rootDocuments = await ctx.db.query("documentos")
                .withIndex("by_folder_sales_proyecto", q => q.eq("folder_id", salesProjectRootId).eq("sales_proyecto", args.sales_proyecto))
                .collect();
            documents = [...documents, ...rootDocuments].sort((a, b) => b._creationTime - a._creationTime);
        }

        if (scopes) {
            documents = documents.filter((doc) => {
                if (args.scope === "sales" && !doc.sales_proyecto) return false;
                return canAccessDocumentRecord(doc, scopes!);
            });
        }

        const filteredDocuments = documents.filter((doc) => {
            if (args.type && doc.type !== args.type) return false;
            if (!search) return true;

            return normalize(`${doc.nombre} ${doc.type} ${doc.descripcion || ""}`).includes(search);
        });

        const total = filteredDocuments.length;
        const totalSize = filteredDocuments.reduce((sum, doc) => sum + (doc.size || 0), 0);
        const documentTypes = Array.from(new Set(documents.map((doc) => doc.type).filter(Boolean))).sort();
        const totalPages = Math.max(Math.ceil(total / pageSize), 1);
        const safePage = Math.min(page, totalPages);
        const start = (safePage - 1) * pageSize;
        const pageItems = filteredDocuments.slice(start, start + pageSize);
        const transaccionIds = pageItems.reduce<NonNullable<Doc<"documentos">["transaccion_id"]>[]>(
            (ids, doc) => {
                if (doc.transaccion_id && !ids.includes(doc.transaccion_id)) {
                    ids.push(doc.transaccion_id);
                }
                return ids;
            },
            []
        );
        const salesTransaccionIds = pageItems.reduce<NonNullable<Doc<"documentos">["sales_transaccion_id"]>[]>(
            (ids, doc) => {
                if (doc.sales_transaccion_id && !ids.includes(doc.sales_transaccion_id)) {
                    ids.push(doc.sales_transaccion_id);
                }
                return ids;
            },
            []
        );

        const [enrichedPage, transacciones, salesTransacciones] = await Promise.all([
            mapReadBatches(pageItems, (doc) => enrichDocumentUrl(ctx, doc)),
            mapReadBatches(transaccionIds, (id) => ctx.db.get(id)),
            mapReadBatches(salesTransaccionIds, (id) => ctx.db.get(id)),
        ]);

        return {
            documents: enrichedPage,
            transacciones: transacciones.filter(Boolean),
            salesTransacciones: salesTransacciones.filter(Boolean),
            total,
            totalSize,
            documentTypes,
            page: safePage,
            pageSize,
            totalPages,
        };
    },
});


// Get documents by transaction (with URLs)
export const getByTransaccion = query({
    args: {
        transaccion_id: v.id("transacciones"),
    },
    handler: async (ctx, args) => {
        const transaction = await ctx.db.get(args.transaccion_id);
        if (!transaction || !(await checkDesarrolloAccess(ctx, transaction.proyecto))) {
            throw new Error("No tienes acceso a la transacción.");
        }
        const documents = await ctx.db
            .query("documentos")
            .withIndex("by_transaccion", (q) => q.eq("transaccion_id", args.transaccion_id))
            .collect();
        
        // Enrich with URLs for Convex storage files
        return await mapReadBatches(documents.filter(isTransactionDocument), (doc) => enrichDocumentUrl(ctx, doc));
    },
});

// Get documents by proyecto (with URLs)
export const getByProyecto = query({
    args: {
        proyecto_id: v.id("desarrollos"),
    },
    handler: async (ctx, args) => {
        if (!(await checkDesarrolloAccess(ctx, args.proyecto_id))) throw new Error("No tienes acceso al proyecto.");
        const documents = await ctx.db
            .query("documentos")
            .withIndex("by_proyecto_uploaded", (q) => q.eq("proyecto", args.proyecto_id))
            .collect();
        
        // Enrich with URLs for Convex storage files
        return await mapReadBatches(documents, (doc) => enrichDocumentUrl(ctx, doc));
    },
});

export const listPaginated = query({
    args: {
        folder_id: v.optional(v.id("document_folders")),
        proyecto: v.optional(v.id("desarrollos")),
        sales_proyecto: v.optional(v.id("sales_projects")),
        type: v.optional(v.string()),
        paginationOpts: paginationOptsValidator,
    },
    handler: async (ctx, args) => {
        if (args.proyecto) {
            if (!(await checkDesarrolloAccess(ctx, args.proyecto))) throw new Error("No tienes acceso al proyecto.");
        } else if (args.sales_proyecto) {
            await assertSalesProjectAccess(ctx, args.sales_proyecto);
        } else {
            const user = await getCurrentUserOrThrow(ctx);
            if (!hasAdminAccess(user)) throw new Error("No tienes acceso a estos documentos.");
        }

        const result = args.folder_id !== undefined
            ? args.proyecto
                ? args.type
                    ? await ctx.db
                        .query("documentos")
                        .withIndex("by_folder_proyecto_type", (q) =>
                            q.eq("folder_id", args.folder_id).eq("proyecto", args.proyecto).eq("type", args.type!)
                        )
                        .order("desc")
                        .paginate(args.paginationOpts)
                    : await ctx.db
                        .query("documentos")
                        .withIndex("by_folder_proyecto", (q) =>
                            q.eq("folder_id", args.folder_id).eq("proyecto", args.proyecto)
                        )
                        .order("desc")
                        .paginate(args.paginationOpts)
                : args.sales_proyecto
                    ? args.type
                        ? await ctx.db
                            .query("documentos")
                            .withIndex("by_folder_sales_proyecto_type", (q) =>
                                q.eq("folder_id", args.folder_id).eq("sales_proyecto", args.sales_proyecto).eq("type", args.type!)
                            )
                            .order("desc")
                            .paginate(args.paginationOpts)
                        : await ctx.db
                            .query("documentos")
                            .withIndex("by_folder_sales_proyecto", (q) =>
                                q.eq("folder_id", args.folder_id).eq("sales_proyecto", args.sales_proyecto)
                            )
                            .order("desc")
                            .paginate(args.paginationOpts)
                    : args.type
                        ? await ctx.db
                            .query("documentos")
                            .withIndex("by_folder_type", (q) =>
                                q.eq("folder_id", args.folder_id).eq("type", args.type!)
                            )
                            .order("desc")
                            .paginate(args.paginationOpts)
                        : await ctx.db
                            .query("documentos")
                            .withIndex("by_folder_uploaded", (q) => q.eq("folder_id", args.folder_id))
                            .order("desc")
                            .paginate(args.paginationOpts)
            : args.proyecto
                ? await ctx.db
                    .query("documentos")
                    .withIndex("by_proyecto_uploaded", (q) => q.eq("proyecto", args.proyecto))
                    .order("desc")
                    .paginate(args.paginationOpts)
                : args.sales_proyecto
                    ? await ctx.db
                        .query("documentos")
                        .withIndex("by_sales_proyecto", (q) => q.eq("sales_proyecto", args.sales_proyecto))
                        .order("desc")
                        .paginate(args.paginationOpts)
                    : await ctx.db.query("documentos").order("desc").paginate(args.paginationOpts);

        const transaccionIds = Array.from(
            new Set(result.page.flatMap((doc) => (doc.transaccion_id ? [doc.transaccion_id] : []))),
        );
        const [documents, transacciones] = await Promise.all([
            mapReadBatches(result.page, (doc) => enrichDocumentUrl(ctx, doc)),
            mapReadBatches(transaccionIds, (id) => ctx.db.get(id)),
        ]);

        return {
            ...result,
            page: documents,
            transacciones: transacciones.filter(Boolean),
        };
    },
});

export const getByProyectoPaginated = query({
    args: {
        proyecto_id: v.id("desarrollos"),
        search: v.optional(v.string()),
        page: v.number(),
        pageSize: v.number(),
    },
    handler: async (ctx, args) => {
        if (!(await checkDesarrolloAccess(ctx, args.proyecto_id))) throw new Error("No tienes acceso al proyecto.");
        const search = normalize(args.search || "");
        const page = Math.max(args.page, 1);
        const pageSize = Math.min(Math.max(args.pageSize, 1), 100);

        const documents = await ctx.db
            .query("documentos")
            .withIndex("by_proyecto_uploaded", (q) => q.eq("proyecto", args.proyecto_id))
            .order("desc")
            .collect();

        const filteredDocuments = documents.filter((doc) => {
            if (!search) return true;
            return normalize(`${doc.nombre} ${doc.type} ${doc.descripcion || ""}`).includes(search);
        });

        const total = filteredDocuments.length;
        const totalSize = filteredDocuments.reduce((sum, doc) => sum + (doc.size || 0), 0);
        const documentTypes = Array.from(new Set(documents.map((doc) => doc.type).filter(Boolean))).sort();
        const totalPages = Math.max(Math.ceil(total / pageSize), 1);
        const safePage = Math.min(page, totalPages);
        const start = (safePage - 1) * pageSize;
        const pageItems = filteredDocuments.slice(start, start + pageSize);

        const transaccionIds = pageItems.reduce<NonNullable<Doc<"documentos">["transaccion_id"]>[]>(
            (ids, doc) => {
                if (doc.transaccion_id && !ids.includes(doc.transaccion_id)) {
                    ids.push(doc.transaccion_id);
                }
                return ids;
            },
            []
        );

        const [documentos, transacciones] = await Promise.all([
            mapReadBatches(pageItems, (doc) => enrichDocumentUrl(ctx, doc)),
            mapReadBatches(transaccionIds, (id) => ctx.db.get(id)),
        ]);

        return {
            documentos,
            transacciones: transacciones.filter(Boolean),
            total,
            totalSize,
            documentTypes,
            page: safePage,
            pageSize,
            totalPages,
        };
    },
});

// Get document by ID
export const getById = query({
    args: {
        id: v.id("documentos"),
    },
    handler: async (ctx, args) => {
        const document = await ctx.db.get(args.id);
        if (!document) return null;
        await assertDocumentAccess(ctx, document);
        return document;
    },
});

// Get file URL from storage
export const getUrl = query({
    args: {
        storage_id: v.id("_storage"),
    },
    handler: async (ctx, args) => {
        const document = await ctx.db
            .query("documentos")
            .withIndex("by_storage", (q) => q.eq("storage_id", args.storage_id))
            .first();
        if (!document) throw new Error("Documento no encontrado.");
        await assertDocumentAccess(ctx, document);
        return await ctx.storage.getUrl(args.storage_id);
    },
});

// Generate upload URL for file upload
export const generateUploadUrl = mutation({
    handler: async (ctx) => {
        await assertCanWrite(ctx);
        return await ctx.storage.generateUploadUrl();
    },
});

// Create new document with Convex storage
export const createWithStorage = mutation({
    args: {
        nombre: v.string(),
        descripcion: v.string(),
        storage_id: v.id("_storage"),
        type: v.string(),
        size: v.number(),
        mime_type: v.optional(v.string()),
        proyecto: v.optional(v.id("desarrollos")),
        transaccion_id: v.optional(v.id("transacciones")),
        sales_proyecto: v.optional(v.id("sales_projects")),
        sales_transaccion_id: v.optional(v.id("sales_transacciones")),
        folder_id: v.optional(v.id("document_folders")),
    },
    handler: async (ctx, args) => {
        await assertCanWrite(ctx);
        if (args.proyecto && !(await checkDesarrolloAccess(ctx, args.proyecto))) {
            throw new Error("No tienes acceso al proyecto.");
        }
        if (args.transaccion_id) {
            const transaction = await ctx.db.get(args.transaccion_id);
            if (!transaction || !args.proyecto || transaction.proyecto !== args.proyecto) {
                throw new Error("La transacción no pertenece al proyecto del documento.");
            }
        }
        if (args.sales_proyecto) await assertSalesProjectAccess(ctx, args.sales_proyecto);
        if (args.sales_transaccion_id) {
            const transaction = await ctx.db.get(args.sales_transaccion_id);
            if (!transaction || !args.sales_proyecto || transaction.sales_proyecto !== args.sales_proyecto) {
                throw new Error("La transacción no pertenece al proyecto de ventas del documento.");
            }
        }
        if (args.proyecto && args.sales_proyecto) throw new Error("Selecciona un solo proyecto.");
        if (!args.proyecto && !args.sales_proyecto && args.folder_id) {
            await assertNonProjectFolder(ctx, args.folder_id);
        }
        const location = args.proyecto
            ? await resolveProjectDocumentFolder(ctx, args.proyecto, args.type, args.folder_id)
            : args.sales_proyecto
                ? await resolveSalesProjectDocumentFolder(ctx, args.sales_proyecto, args.type, args.folder_id)
                : {};
        const documento = await ctx.db.insert("documentos", {
            nombre: args.nombre,
            descripcion: args.descripcion,
            storage_id: args.storage_id,
            type: args.type,
            size: args.size,
            mime_type: args.mime_type,
            proyecto: args.proyecto,
            transaccion_id: args.transaccion_id,
            sales_proyecto: args.sales_proyecto,
            sales_transaccion_id: args.sales_transaccion_id,
            folder_id: args.folder_id,
            ...location,
            uploaded_at: Date.now(),
        });
        return documento;
    },
});

// Legacy: Create new document (kept for backward compatibility with Appwrite)
export const create = mutation({
    args: {
        nombre: v.string(),
        descripcion: v.string(),
        image: v.string(), // Appwrite file ID
        type: v.string(),
        proyecto: v.id("desarrollos"),
        transaccion_id: v.id("transacciones"),
    },
    handler: async (ctx, args) => {
        await assertCanWrite(ctx);
        if (!(await checkDesarrolloAccess(ctx, args.proyecto))) throw new Error("No tienes acceso al proyecto.");
        const transaction = await ctx.db.get(args.transaccion_id);
        if (!transaction || transaction.proyecto !== args.proyecto) throw new Error("La transacción no pertenece al proyecto.");
        const location = args.proyecto
            ? await resolveProjectDocumentFolder(ctx, args.proyecto, args.type)
            : {};
        const documento = await ctx.db.insert("documentos", {
            nombre: args.nombre,
            descripcion: args.descripcion,
            image: args.image,
            type: args.type,
            proyecto: args.proyecto,
            transaccion_id: args.transaccion_id,
            ...location,
            uploaded_at: Date.now(),
        });
        return documento;
    },
});

// Update document
export const update = mutation({
    args: {
        id: v.id("documentos"),
        nombre: v.optional(v.string()),
        descripcion: v.optional(v.string()),
        image: v.optional(v.string()),
        type: v.optional(v.string()),
        proyecto: v.optional(v.id("desarrollos")),
        transaccion_id: v.optional(v.id("transacciones")),
        folder_id: v.optional(v.id("document_folders")),
    },
    handler: async (ctx, args) => {
        await assertCanWrite(ctx);
        const existing = await ctx.db.get(args.id);
        if (!existing) throw new Error("Documento no encontrado.");
        await assertDocumentAccess(ctx, existing);
        if (args.proyecto && !(await checkDesarrolloAccess(ctx, args.proyecto))) throw new Error("No tienes acceso al proyecto destino.");
        const targetProject = args.proyecto || existing.proyecto;
        const targetTransactionId = args.transaccion_id || existing.transaccion_id;
        if (targetTransactionId) {
            const transaction = await ctx.db.get(targetTransactionId);
            if (!transaction || !targetProject || transaction.proyecto !== targetProject) {
                throw new Error("La transacción no pertenece al proyecto del documento.");
            }
        }
        const sourceRelationshipChanged = Boolean(
            existing.invoice_id && (
                (args.proyecto !== undefined && args.proyecto !== existing.proyecto) ||
                (args.transaccion_id !== undefined && args.transaccion_id !== existing.transaccion_id) ||
                (args.type !== undefined && args.type !== existing.type) ||
                (args.nombre !== undefined && args.nombre !== existing.nombre) ||
                (args.image !== undefined && args.image !== existing.image)
            )
        );
        const { id, ...updateData } = args;
        
        // Filter out undefined values
        const cleanUpdateData = Object.fromEntries(
            Object.entries(updateData).filter(([, value]) => value !== undefined)
        );
        
        if (targetProject) {
            const projectChanged = targetProject !== existing.proyecto;
            if (args.folder_id) {
                Object.assign(cleanUpdateData, await resolveProjectDocumentFolder(ctx, targetProject, args.type ?? existing.type, args.folder_id));
            } else if (projectChanged || (args.type !== undefined && existing.folder_assignment === "automatic")) {
                Object.assign(cleanUpdateData, await resolveProjectDocumentFolder(ctx, targetProject, args.type ?? existing.type));
            }
        } else if (existing.sales_proyecto) {
            if (args.folder_id) {
                Object.assign(cleanUpdateData, await resolveSalesProjectDocumentFolder(ctx, existing.sales_proyecto, args.type ?? existing.type, args.folder_id));
            } else if (args.type !== undefined && existing.folder_assignment === "automatic") {
                Object.assign(cleanUpdateData, await resolveSalesProjectDocumentFolder(ctx, existing.sales_proyecto, args.type ?? existing.type));
            }
        } else if (args.folder_id) {
            await assertNonProjectFolder(ctx, args.folder_id);
        }
        const result = await ctx.db.patch(id, cleanUpdateData);
        if (sourceRelationshipChanged) await markLinkedInvoiceStaleForDocument(ctx, existing._id);
        return result;
    },
});

export const createFolder = mutation({
    args: {
        nombre: v.string(),
        parent_folder_id: v.optional(v.id("document_folders")),
        proyecto: v.optional(v.id("desarrollos")),
        sales_proyecto: v.optional(v.id("sales_projects")),
    },
    handler: async (ctx, args) => {
        const user = await assertCanWrite(ctx);
        if (args.proyecto && !(await checkDesarrolloAccess(ctx, args.proyecto))) throw new Error("No tienes acceso al proyecto.");
        if (args.sales_proyecto) await assertSalesProjectAccess(ctx, args.sales_proyecto);
        const name = args.nombre.trim();
        if (!name) throw new Error("Folder name is required");

        if (args.proyecto && args.sales_proyecto) throw new Error("Selecciona un solo proyecto.");
        let targetProyecto = args.proyecto;
        let targetSalesProyecto = args.sales_proyecto;
        let parentId = args.parent_folder_id;

        if (targetProyecto) {
            if (parentId) await assertProjectFolder(ctx, parentId, targetProyecto);
            else parentId = await ensureProjectDocumentRoot(ctx, targetProyecto);
        } else if (targetSalesProyecto) {
            if (parentId) await assertSalesProjectFolder(ctx, parentId, targetSalesProyecto);
            else parentId = await ensureSalesProjectDocumentRoot(ctx, targetSalesProyecto);
        } else if (parentId) {
            const parent = await ctx.db.get(parentId);
            if (!parent) throw new Error("Carpeta padre no encontrada.");
            if (parent.proyecto) {
                if (!(await checkDesarrolloAccess(ctx, parent.proyecto))) throw new Error("No tienes acceso al proyecto.");
                await assertProjectFolder(ctx, parentId, parent.proyecto);
                targetProyecto = parent.proyecto;
            } else if (parent.sales_proyecto) {
                await assertSalesProjectAccess(ctx, parent.sales_proyecto);
                await assertSalesProjectFolder(ctx, parentId, parent.sales_proyecto);
                targetSalesProyecto = parent.sales_proyecto;
            } else if (!hasAdminAccess(user)) {
                throw new Error("No tienes acceso a esta carpeta.");
            }
        } else if (!hasAdminAccess(user)) {
            throw new Error("No tienes permisos para crear carpetas globales.");
        }

        return await ctx.db.insert("document_folders", {
            nombre: name,
            parent_folder_id: parentId,
            proyecto: targetProyecto,
            sales_proyecto: targetSalesProyecto,
            created_at: Date.now(),
        });
    },
});

export const renameFolder = mutation({
    args: {
        id: v.id("document_folders"),
        nombre: v.string(),
    },
    handler: async (ctx, args) => {
        const user = await assertCanWrite(ctx);
        const folder = await ctx.db.get(args.id);
        if (!folder) throw new Error("Carpeta no encontrada.");
        if (folder.system_kind === "project_root") throw new Error("La raíz se administra desde el proyecto.");
        if (folder.proyecto) {
            if (!(await checkDesarrolloAccess(ctx, folder.proyecto))) throw new Error("No tienes acceso al proyecto.");
        } else if (folder.sales_proyecto) {
            await assertSalesProjectAccess(ctx, folder.sales_proyecto);
        } else if (!hasAdminAccess(user)) {
            throw new Error("No tienes acceso a esta carpeta.");
        }
        const name = args.nombre.trim();
        if (!name) throw new Error("Folder name is required");

        return await ctx.db.patch(args.id, {
            nombre: name,
            updated_at: Date.now(),
        });
    },
});

export const moveDocument = mutation({
    args: {
        id: v.id("documentos"),
        folder_id: v.optional(v.id("document_folders")),
    },
    handler: async (ctx, args) => {
        await assertCanWrite(ctx);
        const document = await ctx.db.get(args.id);
        if (!document) throw new Error("Documento no encontrado.");
        await assertDocumentAccess(ctx, document);
        const folderId = document.proyecto
            ? args.folder_id || await ensureProjectDocumentRoot(ctx, document.proyecto)
            : document.sales_proyecto
                ? args.folder_id || await ensureSalesProjectDocumentRoot(ctx, document.sales_proyecto)
                : args.folder_id;
        if (document.proyecto && folderId) await assertProjectFolder(ctx, folderId, document.proyecto);
        else if (document.sales_proyecto && folderId) await assertSalesProjectFolder(ctx, folderId, document.sales_proyecto);
        else if (folderId) await assertNonProjectFolder(ctx, folderId);
        return await ctx.db.patch(args.id, { folder_id: folderId, folder_assignment: "manual" });
    },
});

export const renameDocument = mutation({
    args: {
        id: v.id("documentos"),
        nombre: v.string(),
    },
    handler: async (ctx, args) => {
        await assertCanWrite(ctx);
        const document = await ctx.db.get(args.id);
        if (!document) throw new Error("Documento no encontrado.");
        await assertDocumentAccess(ctx, document);
        const name = args.nombre.trim();
        if (!name) throw new Error("Document name is required");

        if (name !== document.nombre) {
            await markLinkedInvoiceStaleForDocument(ctx, document._id);
        }
        return await ctx.db.patch(args.id, { nombre: name });
    },
});

export const moveFolder = mutation({
    args: {
        id: v.id("document_folders"),
        parent_folder_id: v.optional(v.id("document_folders")),
    },
    handler: async (ctx, args) => {
        const user = await assertCanWrite(ctx);
        const moving = await ctx.db.get(args.id);
        if (!moving) throw new Error("Carpeta no encontrada.");
        if (moving.system_kind === "project_root") throw new Error("La raíz del proyecto no se puede mover.");
        let nextParentId = args.parent_folder_id;
        if (moving.proyecto) {
            if (!(await checkDesarrolloAccess(ctx, moving.proyecto))) throw new Error("No tienes acceso al proyecto.");
            nextParentId ||= await ensureProjectDocumentRoot(ctx, moving.proyecto);
            await assertProjectFolder(ctx, nextParentId, moving.proyecto);
        } else if (moving.sales_proyecto) {
            await assertSalesProjectAccess(ctx, moving.sales_proyecto);
            nextParentId ||= await ensureSalesProjectDocumentRoot(ctx, moving.sales_proyecto);
            await assertSalesProjectFolder(ctx, nextParentId, moving.sales_proyecto);
        } else {
            if (!hasAdminAccess(user)) throw new Error("No tienes acceso a esta carpeta.");
            if (nextParentId) await assertNonProjectFolder(ctx, nextParentId);
        }
        if (args.id === nextParentId) {
            throw new Error("A folder cannot be moved into itself");
        }

        const folders = await ctx.db.query("document_folders").collect();
        let nextParent = nextParentId;

        const visited = new Set<string>();
        while (nextParent) {
            if (visited.has(nextParent)) throw new Error("La jerarquía contiene un ciclo.");
            visited.add(nextParent);
            if (nextParent === args.id) {
                throw new Error("A folder cannot be moved into one of its children");
            }

            const parent = folders.find((folder) => folder._id === nextParent);
            nextParent = parent?.parent_folder_id;
        }

        return await ctx.db.patch(args.id, {
            parent_folder_id: nextParentId,
            updated_at: Date.now(),
        });
    },
});

export const deleteFolder = mutation({
    args: {
        id: v.id("document_folders"),
    },
    handler: async (ctx, args) => {
        const user = await assertCanWrite(ctx);
        const folder = await ctx.db.get(args.id);
        if (!folder) throw new Error("Carpeta no encontrada.");
        if (folder.system_kind === "project_root") throw new Error("La raíz se administra desde el proyecto.");
        if (folder.proyecto) {
            if (!(await checkDesarrolloAccess(ctx, folder.proyecto))) throw new Error("No tienes acceso al proyecto.");
        } else if (folder.sales_proyecto) {
            await assertSalesProjectAccess(ctx, folder.sales_proyecto);
        } else if (!hasAdminAccess(user)) {
            throw new Error("No tienes acceso a esta carpeta.");
        }
        const childFolder = await ctx.db
            .query("document_folders")
            .withIndex("by_parent_folder", (q) => q.eq("parent_folder_id", args.id))
            .first();
        const childDocument = await ctx.db
            .query("documentos")
            .withIndex("by_folder_uploaded", (q) => q.eq("folder_id", args.id))
            .first();

        if (childFolder || childDocument) {
            throw new Error("Folder must be empty before deleting");
        }

        await ctx.db.delete(args.id);
        return { success: true };
    },
});

export const replaceDocumentFile = mutation({
    args: {
        id: v.id("documentos"),
        storage_id: v.id("_storage"),
        nombre: v.string(),
        size: v.number(),
        mime_type: v.optional(v.string()),
        type: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        const actor = await assertCanWrite(ctx);
        const existing = await ctx.db.get(args.id);
        if (!existing) throw new Error("Documento no encontrado.");
        await assertDocumentAccess(ctx, existing);

        const nextName = args.nombre.trim();
        if (!nextName) throw new Error("El nombre del archivo es obligatorio.");
        if (!Number.isFinite(args.size) || args.size <= 0) {
            throw new Error("El tamaño del archivo no es válido.");
        }

        if (existing.storage_id || existing.image) {
            await ctx.db.insert("documentos_historial", {
                documento_id: existing._id,
                proyecto: existing.proyecto,
                sales_proyecto: existing.sales_proyecto,
                storage_id: existing.storage_id,
                image: existing.image,
                nombre: existing.nombre,
                type: existing.type,
                size: existing.size,
                mime_type: existing.mime_type,
                sha256: existing.sha256,
                replaced_at: Date.now(),
                replaced_by_id: actor._id,
                replaced_by_name: actor.name || actor.email,
            });
        }

        await ctx.db.patch(existing._id, {
            storage_id: args.storage_id,
            image: undefined,
            nombre: nextName,
            size: args.size,
            mime_type: args.mime_type,
            ...(args.type ? { type: args.type } : {}),
            uploaded_at: Date.now(),
        });

        if (existing.invoice_id) {
            await markLinkedInvoiceStaleForDocument(ctx, existing._id);
        }

        return existing._id;
    },
});

export const getDocumentHistory = query({
    args: {
        documento_id: v.id("documentos"),
    },
    handler: async (ctx, args) => {
        const document = await ctx.db.get(args.documento_id);
        if (!document) return [];
        await assertDocumentAccess(ctx, document);

        const history = await ctx.db
            .query("documentos_historial")
            .withIndex("by_documento_replaced", (q) => q.eq("documento_id", args.documento_id))
            .order("desc")
            .collect();

        return await mapReadBatches(history, async (entry) => ({
            ...entry,
            url: entry.storage_id
                ? await ctx.storage.getUrl(entry.storage_id)
                : entry.image || null,
        }));
    },
});

// Delete document (cleans up history rows and unreferenced storage blobs)
export const deleteDocument = mutation({
    args: {
        id: v.id("documentos"),
    },
    handler: async (ctx, args) => {
        await assertCanWrite(ctx);
        const documento = await ctx.db.get(args.id);
        if (!documento) {
            throw new Error("Document not found");
        }
        await assertDocumentAccess(ctx, documento);

        await markLinkedInvoiceStaleForDocument(ctx, documento._id);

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

        return {
            success: true,
            fileId: documento.image,
        };
    },
});
