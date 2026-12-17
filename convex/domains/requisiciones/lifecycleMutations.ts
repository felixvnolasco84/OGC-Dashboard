import { ConvexError, v, type ObjectType } from "convex/values";
import type { MutationCtx } from "../../_generated/server";
import { canUserAccessDesarrollo, getCurrentUserOrThrow } from "../../permissions";
import { assertRequisicionBudgetItems } from "../../partidaReferences";
import { assertRequisicionStateChange } from "../../requisicionStateRules";
import { normalizeRequisitionFolio, reserveRequisicionFolio } from "../../requisicionFolio";
import { assertRequestedRequisicionItems, assertRequisicionType } from "../../requisicionInputRules";
import {
  canAddRemissionPhotos,
  isValidRemissionPhoto,
  notificationForStatusTransition,
  validateOnsitePaymentRequest,
} from "../../../src/lib/requisicionNotificationMatrix";
import { createMentionNotifications, mentionInputValidator } from "../../mentions";
import { mutationDef } from "../endpointDef";
import {
  createRequisicionHistoryDocuments,
  recordAutomaticNotification,
  requisicionStatusDocumentValidator,
  resolveRequisicionMentions,
} from "./helpers";

const createArgs = {
        proyecto: v.id("desarrollos"),
        tipo: v.string(),
        solicitante_id: v.id("users"),
        solicitante_nombre: v.string(),
        proveedor_id: v.optional(v.id("proveedores")),
        fecha_solicitud: v.string(),
        fecha_entrega: v.optional(v.string()),
        descripcion: v.optional(v.string()),
        items: v.array(v.object({
            partida_id: v.id("partidas"),
            familia: v.string(),
            sub_partida: v.optional(v.string()),
            cantidad: v.number(),
            unidad: v.string(),
            monto: v.optional(v.number()),
        })),
};

export function canCreateRequisicion(role: string) {
    return ["admin", "user", "contratista"].includes(role);
}

export const createDef = mutationDef({
    args: createArgs,
    handler: async (ctx, args) => {
        const actor = await getCurrentUserOrThrow(ctx);
        return createRequisicionForActor(ctx, actor, args);
    },
});

export async function createRequisicionForActor(
    ctx: MutationCtx,
    actor: Awaited<ReturnType<typeof getCurrentUserOrThrow>>,
    args: ObjectType<typeof createArgs>,
    source?: "mcp",
) {
        const project = await ctx.db.get(args.proyecto);
        if (!project || !canUserAccessDesarrollo(actor, project)) throw new ConvexError("No tienes acceso al proyecto de la requisición.");
        if (actor._id !== args.solicitante_id) throw new ConvexError("El solicitante no coincide con tu sesión. Recarga la página e inténtalo de nuevo.");
        if (!canCreateRequisicion(actor.role)) throw new ConvexError("Sin permisos para crear la requisición");
        const { items: requestedItems, ...requisicionData } = args;
        assertRequisicionType(args.tipo);
        if (args.tipo === "estimacion") throw new ConvexError("Usa el flujo de estimaciones para este tipo de requisición.");
        assertRequestedRequisicionItems(requestedItems);
        const items = await assertRequisicionBudgetItems(ctx, args.proyecto, requestedItems);
        const folio = await reserveRequisicionFolio(ctx, project);
        
        // Create requisicion with default statuses
        const requisicionId = await ctx.db.insert("requisiciones", {
            ...requisicionData,
            folio,
            folio_normalizado: normalizeRequisitionFolio(folio),
            status: "En proceso",
            status_entrega: "Pendiente",
            status_revision: "Pendiente de revisión",
            created_at: Date.now(),
        });
        
        // Create line items
        for (const item of items) {
            await ctx.db.insert("requisicion_items", {
                requisicion_id: requisicionId,
                partida_id: item.partida_id,
                familia: item.familia,
                sub_partida: item.sub_partida,
                cantidad: item.cantidad,
                unidad: item.unidad,
                monto: item.monto,
                status_revision: "pendiente",
            });
        }
        
        // Log history with detailed info
        const familias = [...new Set(items.map(i => i.familia))];
        const totalMonto = items.reduce((sum, i) => sum + (i.monto || 0), 0);
        const historyId = await ctx.db.insert("requisicion_history", {
            proyecto: args.proyecto,
            requisicion_id: requisicionId,
            action: "created",
            new_value: JSON.stringify({
                tipo: args.tipo,
                solicitante_id: args.solicitante_id,
                solicitante: args.solicitante_nombre,
                fecha_solicitud: args.fecha_solicitud,
                items_count: items.length,
                familias,
                total_monto: totalMonto,
                descripcion: args.descripcion || null,
                source,
            }),
            changed_by_id: args.solicitante_id,
            changed_by_name: args.solicitante_nombre,
            created_at: Date.now(),
        });
        const created = await ctx.db.get(requisicionId);
        if (created) await recordAutomaticNotification(ctx, { requisicion: created, type: "created", actor, historyId });
        
        return requisicionId;
}

// Update requisicion payment status
export const updateStatusDef = mutationDef({
    args: {
        id: v.id("requisiciones"),
        status: v.string(),
        expected_status: v.optional(v.string()),
        pago_confirmado: v.optional(v.object({ beneficiario: v.string(), importe: v.number() })),
        comentario: v.optional(v.string()),
        mentions: v.optional(v.array(mentionInputValidator)),
        documentos: v.optional(v.array(requisicionStatusDocumentValidator)),
        changed_by_id: v.id("users"),
        changed_by_name: v.string(),
    },
    handler: async (ctx, args) => {
        const actor = await getCurrentUserOrThrow(ctx);
        if (actor._id !== args.changed_by_id || !["admin", "finance"].includes(actor.role)) throw new Error("Sin permisos para actualizar el pago");
        const requisicion = await ctx.db.get(args.id);
        if (!requisicion) throw new Error("Requisicion not found");
        if (requisicion.tipo === "estimacion") {
            if (args.status === "Pagado") {
                throw new ConvexError("Registra el pago de la estimación desde el flujo de pagos para mantener trazabilidad.");
            }
            if (args.status === "Cancelado") {
                const linkedTxs = await ctx.db
                    .query("transacciones")
                    .withIndex("by_requisicion", (q) => q.eq("requisicion_id", requisicion._id))
                    .collect();
                if (linkedTxs.some((t) => t.status === "Pagado")) {
                    throw new ConvexError("No puedes cancelar una estimación que ya tiene pagos registrados.");
                }
            }
        }
        const project = await ctx.db.get(requisicion.proyecto);
        if (!project || !canUserAccessDesarrollo(actor, project)) throw new Error("Sin acceso al proyecto");
        if (!["En proceso", "Pagado", "Cancelado"].includes(args.status)) throw new Error("Estado de pago inválido");
        if (args.pago_confirmado && (args.status !== "Pagado" || !args.pago_confirmado.beneficiario.trim() || args.pago_confirmado.beneficiario.trim().length > 150 || !Number.isFinite(args.pago_confirmado.importe) || args.pago_confirmado.importe < 0 || Math.abs(args.pago_confirmado.importe * 100 - Math.round(args.pago_confirmado.importe * 100)) > 0.000001)) throw new Error("Registra el beneficiario y un importe pagado válido con hasta dos decimales");
        const transition = assertRequisicionStateChange(requisicion, { paymentStatus: args.status }, args.expected_status);
        if (!transition.changed) return { success: true, changed: false };
        const resolvedMentions = await resolveRequisicionMentions(ctx, requisicion.proyecto, args.comentario, args.mentions);
        
        const oldStatus = requisicion.status;
        const now = Date.now();
        
        await ctx.db.patch(args.id, {
            status: args.status,
            pago_confirmado: args.status === "Pagado" && args.pago_confirmado
                ? { beneficiario: args.pago_confirmado.beneficiario.trim(), importe: args.pago_confirmado.importe }
                : undefined,
            pago_obra: args.status === "Pagado" && requisicion.pago_obra?.estado === "pendiente"
                ? { ...requisicion.pago_obra, estado: "pagado" as const }
                : args.status === "Cancelado" && requisicion.pago_obra?.estado === "pendiente"
                    ? { ...requisicion.pago_obra, estado: "cancelada" as const }
                : requisicion.pago_obra,
            updated_at: now,
        });

        const documentoIds = await createRequisicionHistoryDocuments(ctx, {
            requisicion_id: args.id,
            proyecto: requisicion.proyecto,
            documentos: args.documentos,
            uploaded_by_id: args.changed_by_id,
            uploaded_by_name: args.changed_by_name,
        });
        
        // Log history with requisicion context
        const historyId = await ctx.db.insert("requisicion_history", {
            proyecto: requisicion.proyecto,
            requisicion_id: args.id,
            action: "status_changed",
            field_changed: "status",
            old_value: JSON.stringify({
                status: oldStatus,
                solicitante: requisicion.solicitante_nombre,
                tipo: requisicion.tipo,
            }),
            new_value: JSON.stringify({
                status: args.status,
                pago_confirmado: args.pago_confirmado,
                solicitante: requisicion.solicitante_nombre,
                tipo: requisicion.tipo,
                comentario: args.comentario,
                documentos: args.documentos?.map((doc) => ({
                    nombre: doc.nombre,
                    type: doc.type,
                    size: doc.size,
                })),
            }),
            comentario: args.comentario,
            ...(resolvedMentions.length > 0
                ? {
                    mentioned_user_ids: resolvedMentions.map((mention) => mention.user_id),
                    mentioned_users: resolvedMentions,
                }
                : {}),
            documento_ids: documentoIds.length > 0 ? documentoIds : undefined,
            changed_by_id: args.changed_by_id,
            changed_by_name: args.changed_by_name,
            created_at: now,
        });
        if (resolvedMentions.length > 0 && args.comentario) {
            await createMentionNotifications(ctx, {
                module: "requisiciones",
                proyecto: requisicion.proyecto,
                sourceEntityId: String(requisicion._id),
                sourceCommentId: String(historyId),
                targetTitle: requisicion.folio || `Requisición ${requisicion.tipo}`,
                actor,
                text: args.comentario,
                mentions: resolvedMentions,
                createdAt: now,
            });
        }
        if (notificationForStatusTransition("payment", oldStatus, args.status)) await recordAutomaticNotification(ctx, {
            requisicion, type: "payment", actor, historyId,
            message: args.comentario || "La requisición se marcó como pagada.",
        });
        
        return { success: true, changed: true };
    },
});

// Update requisicion delivery status
export const requestOnsitePaymentDef = mutationDef({
    args: { id: v.id("requisiciones"), importe: v.number(), motivo: v.string() },
    handler: async (ctx, args) => {
        const actor = await getCurrentUserOrThrow(ctx);
        const requisicion = await ctx.db.get(args.id);
        if (!requisicion) throw new Error("Requisición no encontrada");
        if (requisicion.tipo === "estimacion") {
            throw new ConvexError("Las estimaciones se pagan desde el flujo de estimaciones.");
        }
        const project = await ctx.db.get(requisicion.proyecto);
        if (!project || !canUserAccessDesarrollo(actor, project) || !(actor.role === "admin" || actor.role === "user" || (actor.role === "contratista" && requisicion.solicitante_id === actor._id))) throw new Error("Sin permisos para solicitar el pago");
        const motivo = validateOnsitePaymentRequest({ statusRevision: requisicion.status_revision, status: requisicion.status, paymentState: requisicion.pago_obra?.estado, amount: args.importe, reason: args.motivo });
        const now = Date.now();
        await ctx.db.patch(args.id, {
            pago_obra: { importe: args.importe, motivo, solicitado_por_id: actor._id, solicitado_por_nombre: actor.name || actor.email, solicitado_at: now, estado: "pendiente" },
            updated_at: now,
        });
        const historyId = await ctx.db.insert("requisicion_history", {
            proyecto: requisicion.proyecto,
            requisicion_id: args.id,
            action: "onsite_payment_requested",
            new_value: JSON.stringify({ importe: args.importe, motivo, moneda: "MXN" }),
            comentario: motivo,
            changed_by_id: actor._id,
            changed_by_name: actor.name || actor.email,
            created_at: now,
        });
        await recordAutomaticNotification(ctx, { requisicion, type: "onsite_payment_requested", actor, historyId, message: `Pago en obra por $${args.importe.toLocaleString("es-MX")} MXN. ${motivo}` });
        return { success: true };
    },
});

// Update requisicion delivery status
export const updateStatusEntregaDef = mutationDef({
    args: {
        id: v.id("requisiciones"),
        status_entrega: v.string(),
        expected_status_entrega: v.optional(v.string()),
        recibido_por_nombre: v.optional(v.string()),
        comentario: v.optional(v.string()),
        mentions: v.optional(v.array(mentionInputValidator)),
        documentos: v.optional(v.array(requisicionStatusDocumentValidator)),
        changed_by_id: v.id("users"),
        changed_by_name: v.string(),
    },
    handler: async (ctx, args) => {
        const actor = await getCurrentUserOrThrow(ctx);
        if (actor._id !== args.changed_by_id) throw new Error("Usuario no autorizado");
        const requisicion = await ctx.db.get(args.id);
        if (!requisicion) throw new Error("Requisicion not found");
        if (requisicion.tipo === "estimacion") {
            throw new ConvexError("Las estimaciones no manejan entregas de almacén.");
        }
        const project = await ctx.db.get(requisicion.proyecto);
        if (!project || !canUserAccessDesarrollo(actor, project) || !(actor.role === "admin" || actor.role === "user" || (actor.role === "contratista" && requisicion.solicitante_id === actor._id))) throw new Error("Sin permisos para registrar la entrega");
        if (!["Pendiente", "Parcial", "Completo"].includes(args.status_entrega)) throw new Error("Estado de entrega inválido");
        if (args.recibido_por_nombre !== undefined && (!args.recibido_por_nombre.trim() || args.recibido_por_nombre.trim().length > 150 || args.status_entrega === "Pendiente")) throw new Error("Registra el nombre de quien recibió los materiales");
        const transition = assertRequisicionStateChange(requisicion, { deliveryStatus: args.status_entrega }, args.expected_status_entrega);
        if (!transition.changed) return { success: true, changed: false };
        const resolvedMentions = await resolveRequisicionMentions(ctx, requisicion.proyecto, args.comentario, args.mentions);
        if (args.status_entrega === "Parcial" || args.status_entrega === "Completo") {
            for (const doc of args.documentos ?? []) {
                const metadata = await ctx.storage.getMetadata(doc.storage_id);
                if (!metadata || !isValidRemissionPhoto({ type: metadata.contentType || "", size: metadata.size })) throw new Error("La foto de remisión debe ser una imagen menor a 10 MB");
            }
        }
        
        const oldStatusEntrega = requisicion.status_entrega;
        const now = Date.now();
        
        await ctx.db.patch(args.id, {
            status_entrega: args.status_entrega,
            recibido_por_nombre: args.status_entrega === "Pendiente" ? undefined : args.recibido_por_nombre?.trim(),
            updated_at: now,
        });

        const documentoIds = await createRequisicionHistoryDocuments(ctx, {
            requisicion_id: args.id,
            proyecto: requisicion.proyecto,
            documentos: args.documentos,
            categoria: args.status_entrega === "Parcial" || args.status_entrega === "Completo" ? "nota_remision" : undefined,
            uploaded_by_id: args.changed_by_id,
            uploaded_by_name: args.changed_by_name,
        });
        
        // Log history with requisicion context
        const historyId = await ctx.db.insert("requisicion_history", {
            proyecto: requisicion.proyecto,
            requisicion_id: args.id,
            action: "status_entrega_changed",
            field_changed: "status_entrega",
            old_value: JSON.stringify({
                status_entrega: oldStatusEntrega,
                solicitante: requisicion.solicitante_nombre,
                tipo: requisicion.tipo,
            }),
            new_value: JSON.stringify({
                status_entrega: args.status_entrega,
                recibido_por_nombre: args.recibido_por_nombre?.trim(),
                solicitante: requisicion.solicitante_nombre,
                tipo: requisicion.tipo,
                comentario: args.comentario,
                documentos: args.documentos?.map((doc) => ({
                    nombre: doc.nombre,
                    type: doc.type,
                    size: doc.size,
                })),
            }),
            comentario: args.comentario,
            ...(resolvedMentions.length > 0
                ? {
                    mentioned_user_ids: resolvedMentions.map((mention) => mention.user_id),
                    mentioned_users: resolvedMentions,
                }
                : {}),
            documento_ids: documentoIds.length > 0 ? documentoIds : undefined,
            changed_by_id: args.changed_by_id,
            changed_by_name: args.changed_by_name,
            created_at: now,
        });
        if (resolvedMentions.length > 0 && args.comentario) {
            await createMentionNotifications(ctx, {
                module: "requisiciones",
                proyecto: requisicion.proyecto,
                sourceEntityId: String(requisicion._id),
                sourceCommentId: String(historyId),
                targetTitle: requisicion.folio || `Requisición ${requisicion.tipo}`,
                actor,
                text: args.comentario,
                mentions: resolvedMentions,
                createdAt: now,
            });
        }
        if (notificationForStatusTransition("delivery", oldStatusEntrega, args.status_entrega)) await recordAutomaticNotification(ctx, {
            requisicion, type: "delivery", actor, historyId,
            message: `Entrega ${args.status_entrega.toLowerCase()} registrada${args.documentos?.length ? " con nota de remisión" : ""}.`,
        });
        
        return { success: true, changed: true };
    },
});

// Cancel requisicion
export const cancelDef = mutationDef({
    args: {
        id: v.id("requisiciones"),
        changed_by_id: v.id("users"),
        changed_by_name: v.string(),
    },
    handler: async (ctx, args) => {
        const actor = await getCurrentUserOrThrow(ctx);
        if (actor._id !== args.changed_by_id) throw new Error("Usuario no autorizado");
        const requisicion = await ctx.db.get(args.id);
        if (!requisicion) throw new Error("Requisicion not found");
        if (requisicion.tipo === "estimacion") {
            throw new ConvexError("Las estimaciones no manejan entregas de almacén.");
        }
        const project = await ctx.db.get(requisicion.proyecto);
        if (!project || !canUserAccessDesarrollo(actor, project) || !(actor.role === "admin" || requisicion.solicitante_id === actor._id)) throw new Error("Sin permisos para cancelar la requisición");
        if (requisicion.status === "Cancelado") return { success: true };
        
        const oldStatus = requisicion.status;
        
        await ctx.db.patch(args.id, {
            status: "Cancelado",
            pago_obra: requisicion.pago_obra?.estado === "pendiente" ? { ...requisicion.pago_obra, estado: "cancelada" as const } : requisicion.pago_obra,
            updated_at: Date.now(),
        });
        
        // Log history
        await ctx.db.insert("requisicion_history", {
            proyecto: requisicion.proyecto,
            requisicion_id: args.id,
            action: "cancelled",
            field_changed: "status",
            old_value: oldStatus,
            new_value: "Cancelado",
            changed_by_id: args.changed_by_id,
            changed_by_name: args.changed_by_name,
            created_at: Date.now(),
        });
        
        return { success: true };
    },
});

// Add document to requisicion
export const addDocumentDef = mutationDef({
    args: {
        requisicion_id: v.id("requisiciones"),
        proyecto: v.id("desarrollos"),
        categoria: v.optional(v.string()),
        storage_id: v.id("_storage"),
        nombre: v.string(),
        type: v.string(),
        size: v.number(),
        uploaded_by_id: v.id("users"),
        uploaded_by_name: v.string(),
    },
    handler: async (ctx, args) => {
        const actor = await getCurrentUserOrThrow(ctx);
        const requisicion = await ctx.db.get(args.requisicion_id);
        const project = await ctx.db.get(args.proyecto);
        if (actor._id !== args.uploaded_by_id || !requisicion || requisicion.proyecto !== args.proyecto || !project || !canUserAccessDesarrollo(actor, project) || !(actor.role === "admin" || actor.role === "user" || (actor.role === "contratista" && requisicion.solicitante_id === actor._id))) throw new Error("Sin permisos para adjuntar el documento");
        const docId = await ctx.db.insert("requisicion_documentos", {
            requisicion_id: args.requisicion_id,
            proyecto: args.proyecto,
            categoria: args.categoria,
            storage_id: args.storage_id,
            nombre: args.nombre,
            type: args.type,
            size: args.size,
            uploaded_at: Date.now(),
            uploaded_by_id: args.uploaded_by_id,
            uploaded_by_name: args.uploaded_by_name,
        });
        
        // Log history
        await ctx.db.insert("requisicion_history", {
            proyecto: args.proyecto,
            requisicion_id: args.requisicion_id,
            action: "document_added",
            new_value: args.nombre,
            changed_by_id: args.uploaded_by_id,
            changed_by_name: args.uploaded_by_name,
            created_at: Date.now(),
        });
        
        return docId;
    },
});

// Add delivery evidence without changing the delivery status.
export const addRemissionPhotosDef = mutationDef({
    args: {
        id: v.id("requisiciones"),
        documentos: v.array(requisicionStatusDocumentValidator),
    },
    handler: async (ctx, args) => {
        const actor = await getCurrentUserOrThrow(ctx);
        const requisicion = await ctx.db.get(args.id);
        if (!requisicion) throw new Error("Requisición no encontrada");
        if (requisicion.tipo === "estimacion") {
            throw new ConvexError("Las estimaciones se pagan desde el flujo de estimaciones.");
        }
        const project = await ctx.db.get(requisicion.proyecto);
        if (!canAddRemissionPhotos({
            role: actor.role,
            status: requisicion.status,
            hasProjectAccess: Boolean(project && canUserAccessDesarrollo(actor, project)),
        })) throw new Error("Sin permisos para agregar notas de remisión a esta requisición pagada");
        if (args.documentos.length === 0) throw new Error("Selecciona al menos una foto de la nota de remisión");

        const documentos = [];
        for (const documento of args.documentos) {
            const metadata = await ctx.storage.getMetadata(documento.storage_id);
            if (!metadata || !isValidRemissionPhoto({ type: metadata.contentType || "", size: metadata.size })) {
                throw new Error("Cada nota de remisión debe ser una imagen menor a 10 MB");
            }
            documentos.push({
                storage_id: documento.storage_id,
                nombre: documento.nombre,
                type: metadata.contentType || "",
                size: metadata.size,
            });
        }

        const uploadedByName = actor.name || actor.email;
        const documentoIds = await createRequisicionHistoryDocuments(ctx, {
            requisicion_id: requisicion._id,
            proyecto: requisicion.proyecto,
            documentos,
            categoria: "nota_remision",
            uploaded_by_id: actor._id,
            uploaded_by_name: uploadedByName,
        });
        await ctx.db.insert("requisicion_history", {
            proyecto: requisicion.proyecto,
            requisicion_id: requisicion._id,
            action: "remission_photos_added",
            new_value: `${documentos.length} foto(s) de nota de remisión`,
            documento_ids: documentoIds,
            changed_by_id: actor._id,
            changed_by_name: uploadedByName,
            created_at: Date.now(),
        });
        return { success: true, uploaded: documentoIds.length };
    },
});
