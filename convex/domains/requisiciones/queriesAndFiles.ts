import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { mapReadBatches } from "../../queryReads";
import type { Doc } from "../../_generated/dataModel";
import { canUserAccessDesarrollo, getCurrentUserOrThrow } from "../../permissions";
import { canAddRemissionPhotos } from "../../../src/lib/requisicionNotificationMatrix";
import { mutationDef, mutationHandler, queryDef } from "../endpointDef";
import { enrichRequisiciones } from "./helpers";

// Generate upload URL for requisicion documents
export const generateUploadUrlHandler = mutationHandler(async (ctx) => {
    const actor = await getCurrentUserOrThrow(ctx);
    if (actor.role === "almacenista") throw new Error("Usa la carga de notas de remisión");
    return await ctx.storage.generateUploadUrl();
});

export const generateRemissionUploadUrlDef = mutationDef({
    args: { id: v.id("requisiciones") },
    handler: async (ctx, args) => {
        const actor = await getCurrentUserOrThrow(ctx);
        const requisicion = await ctx.db.get(args.id);
        const project = requisicion ? await ctx.db.get(requisicion.proyecto) : null;
        if (!requisicion || !canAddRemissionPhotos({
            role: actor.role,
            status: requisicion.status,
            hasProjectAccess: Boolean(project && canUserAccessDesarrollo(actor, project)),
        })) throw new Error("Sin permisos para agregar notas de remisión a esta requisición pagada");
        return await ctx.storage.generateUploadUrl();
    },
});

// Get document URL by storage ID
export const getDocumentUrlDef = queryDef({
    args: { storageId: v.id("_storage") },
    handler: async (ctx, args) => {
        const actor = await getCurrentUserOrThrow(ctx);
        const document = await ctx.db.query("requisicion_documentos")
            .withIndex("by_storage_id", q => q.eq("storage_id", args.storageId)).first();
        if (!document) return null;
        const requisicion = await ctx.db.get(document.requisicion_id);
        const project = await ctx.db.get(document.proyecto);
        if (!project || !canUserAccessDesarrollo(actor, project) || (actor.role === "contratista" && requisicion?.solicitante_id !== actor._id)) throw new Error("Sin acceso al documento");
        return await ctx.storage.getUrl(args.storageId);
    },
});

// Delete a requisicion document
export const deleteDocumentDef = mutationDef({
    args: { id: v.id("requisicion_documentos") },
    handler: async (ctx, args) => {
        const actor = await getCurrentUserOrThrow(ctx);
        const doc = await ctx.db.get(args.id);
        if (doc) {
            const requisicion = await ctx.db.get(doc.requisicion_id);
            const project = await ctx.db.get(doc.proyecto);
            if (!requisicion || !project || !canUserAccessDesarrollo(actor, project) || !(actor.role === "admin" || actor.role === "user" || (actor.role === "contratista" && requisicion.solicitante_id === actor._id))) throw new Error("Sin permisos para eliminar el documento");
            const history = await ctx.db.query("requisicion_history")
                .withIndex("by_requisicion", q => q.eq("requisicion_id", doc.requisicion_id)).collect();
            if (history.some(item => item.documento_ids?.includes(doc._id))) throw new Error("La evidencia del historial no se puede eliminar");
            // Delete from storage
            await ctx.storage.delete(doc.storage_id);
            // Delete record
            await ctx.db.delete(args.id);
        }
        return { success: true };
    },
});

// Get all requisiciones for a project
export const getByProyectoDef = queryDef({
    args: {
        proyecto: v.id("desarrollos"),
    },
    handler: async (ctx, args) => {
        const actor = await getCurrentUserOrThrow(ctx);
        const project = await ctx.db.get(args.proyecto);
        if (!project || !canUserAccessDesarrollo(actor, project)) throw new Error("Sin acceso al proyecto");
        const requisiciones = await ctx.db
            .query("requisiciones")
            .withIndex("by_proyecto", (q) => q.eq("proyecto", args.proyecto))
            .collect();
        const visibleRequisiciones = actor.role === "contratista" ? requisiciones.filter(req => req.solicitante_id === actor._id) : requisiciones;

        return enrichRequisiciones(ctx, visibleRequisiciones);
    },
});

export const getByProyectoPaginatedDef = queryDef({
    args: {
        proyecto: v.id("desarrollos"),
        status: v.optional(v.string()),
        paginationOpts: paginationOptsValidator,
    },
    handler: async (ctx, args) => {
        const actor = await getCurrentUserOrThrow(ctx);
        const project = await ctx.db.get(args.proyecto);
        if (!project || !canUserAccessDesarrollo(actor, project)) throw new Error("Sin acceso al proyecto");
        const statusFilter = args.status;
        const queryBuilder = statusFilter
            ? ctx.db
                .query("requisiciones")
                .withIndex("by_proyecto_status", (q) =>
                    q.eq("proyecto", args.proyecto).eq("status", statusFilter)
                )
            : ctx.db
                .query("requisiciones")
                .withIndex("by_proyecto", (q) => q.eq("proyecto", args.proyecto));
        const result = await queryBuilder.order("desc").paginate(args.paginationOpts);
        const visible = actor.role === "contratista"
            ? result.page.filter((req) => req.solicitante_id === actor._id)
            : result.page;

        return {
            ...result,
            page: await enrichRequisiciones(ctx, visible),
        };
    },
});

// Get requisiciones by status
export const getByStatusDef = queryDef({
    args: {
        proyecto: v.id("desarrollos"),
        status: v.string(),
    },
    handler: async (ctx, args) => {
        const actor = await getCurrentUserOrThrow(ctx);
        const project = await ctx.db.get(args.proyecto);
        if (!project || !canUserAccessDesarrollo(actor, project)) throw new Error("Sin acceso al proyecto");
        const requisiciones = await ctx.db
            .query("requisiciones")
            .withIndex("by_proyecto_status", (q) => 
                q.eq("proyecto", args.proyecto).eq("status", args.status)
            )
            .collect();
        
        const visibleRequisiciones = actor.role === "contratista" ? requisiciones.filter(req => req.solicitante_id === actor._id) : requisiciones;
        const itemGroups = await mapReadBatches(
            visibleRequisiciones,
            (req): Promise<Doc<"requisicion_items">[]> =>
                ctx.db
                    .query("requisicion_items")
                    .withIndex("by_requisicion", (q) => q.eq("requisicion_id", req._id))
                    .collect(),
        );
        return visibleRequisiciones.map((req, index) => ({
            ...req,
            items: itemGroups[index],
        }));
    },
});

// Get single requisicion by ID
export const getByIdDef = queryDef({
    args: {
        id: v.id("requisiciones"),
    },
    handler: async (ctx, args) => {
        const actor = await getCurrentUserOrThrow(ctx);
        const requisicion = await ctx.db.get(args.id);
        if (!requisicion) return null;
        const project = await ctx.db.get(requisicion.proyecto);
        if (!project || !canUserAccessDesarrollo(actor, project) || (actor.role === "contratista" && requisicion.solicitante_id !== actor._id)) throw new Error("Sin acceso a la requisición");
        
        const items = await ctx.db
            .query("requisicion_items")
            .withIndex("by_requisicion", (q) => q.eq("requisicion_id", args.id))
            .collect();
        
        const documentos = await ctx.db
            .query("requisicion_documentos")
            .withIndex("by_requisicion", (q) => q.eq("requisicion_id", args.id))
            .collect();
        const history = await ctx.db.query("requisicion_history")
            .withIndex("by_requisicion", q => q.eq("requisicion_id", args.id)).collect();
        const lockedDocumentIds = new Set(history.flatMap(item => item.documento_ids || []).map(String));
        
        // Enrich documents with URLs
        const enrichedDocuments = await Promise.all(
            documentos.map(async (doc) => {
                const url = await ctx.storage.getUrl(doc.storage_id);
                return { ...doc, url, locked: lockedDocumentIds.has(String(doc._id)) };
            })
        );
        
        const proveedor = requisicion.proveedor_id
            ? await ctx.db.get(requisicion.proveedor_id)
            : null;
        
        // Enrich items with partida data
        const partidaIds = Array.from(new Set(items.map((item) => item.partida_id)));
        const partidas = await mapReadBatches(
            partidaIds,
            (id): Promise<Doc<"partidas"> | null> => ctx.db.get(id),
        );
        const partidaById = new Map(
            partidas.flatMap((p) => (p ? [[String(p._id), p] as const] : [])),
        );
        const enrichedItems = items.map((item) => ({
            ...item,
            partida: partidaById.get(String(item.partida_id)) ?? null,
        }));
        
        return {
            ...requisicion,
            items: enrichedItems,
            documentos: enrichedDocuments,
            proveedor,
        };
    },
});

// Get budget remaining for a partida/familia/sub_partida selection
export const getBudgetRemainingDef = queryDef({
    args: {
        proyecto: v.id("desarrollos"),
        partida_nombre: v.string(),
        familia: v.optional(v.string()),
        sub_partida: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        // Get partidas matching the selection
        let partida: Doc<"partidas"> | undefined;

        if (args.sub_partida) {
            const familia = args.familia;
            const candidates = familia !== undefined
                ? await ctx.db
                    .query("partidas")
                    .withIndex("by_proyecto_nivel_partida_familia", (q) =>
                        q
                            .eq("proyecto", args.proyecto)
                            .eq("nivel", 3)
                            .eq("partida_nombre", args.partida_nombre)
                            .eq("familia", familia)
                    )
                    .collect()
                : await ctx.db
                    .query("partidas")
                    .withIndex("by_proyecto_nivel_partida_familia", (q) =>
                        q
                            .eq("proyecto", args.proyecto)
                            .eq("nivel", 3)
                            .eq("partida_nombre", args.partida_nombre)
                    )
                    .collect();
            partida = candidates.find(
                (p) => p.familia === args.familia && p.sub_partida === args.sub_partida
            );
        } else if (args.familia) {
            const familia = args.familia;
            partida = (await ctx.db
                .query("partidas")
                .withIndex("by_proyecto_nivel_partida_familia", (q) =>
                    q
                        .eq("proyecto", args.proyecto)
                        .eq("nivel", 2)
                        .eq("partida_nombre", args.partida_nombre)
                        .eq("familia", familia)
                )
                .first()) ?? undefined;
        } else {
            partida = (await ctx.db
                .query("partidas")
                .withIndex("by_proyecto_nivel_nombre", (q) =>
                    q
                        .eq("proyecto", args.proyecto)
                        .eq("nivel", 1)
                        .eq("nombre", args.partida_nombre)
                )
                .first()) ?? undefined;
        }

        if (!partida) {
            return { presupuesto_aprobado: 0, pagado: 0, por_gastar: 0 };
        }
        return {
            presupuesto_aprobado: partida.presupuesto_aprobado,
            pagado: partida.pagado,
            por_gastar: partida.por_gastar ?? (partida.presupuesto_aprobado - partida.pagado),
            unidad: partida.unidad,
        };
    },
});
