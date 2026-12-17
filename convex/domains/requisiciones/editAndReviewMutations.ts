import { v } from "convex/values";
import { mapReadBatches } from "../../queryReads";
import { canUserAccessDesarrollo, getCurrentUserOrThrow } from "../../permissions";
import { assertRequisicionBudgetItems } from "../../partidaReferences";
import {
  assertRequestedRequisicionItems,
  assertRequisicionType,
  requisicionItemsChanged,
} from "../../requisicionInputRules";
import { notificationForStatusTransition } from "../../../src/lib/requisicionNotificationMatrix";
import {
  createMentionNotifications,
  mentionInputValidator,
  removeMentionNotificationsByEntity,
} from "../../mentions";
import { mutationDef } from "../endpointDef";
import {
  createRequisicionHistoryDocuments,
  recordAutomaticNotification,
  requisicionStatusDocumentValidator,
  resolveRequisicionMentions,
} from "./helpers";

// Update requisicion
export const updateDef = mutationDef({
    args: {
        id: v.id("requisiciones"),
        tipo: v.optional(v.string()),
        proveedor_id: v.optional(v.id("proveedores")),
        fecha_entrega: v.optional(v.string()),
        descripcion: v.optional(v.string()),
        items: v.optional(v.array(v.object({
            partida_id: v.id("partidas"),
            familia: v.string(),
            sub_partida: v.optional(v.string()),
            cantidad: v.number(),
            unidad: v.string(),
            monto: v.optional(v.number()),
        }))),
        changed_by_id: v.id("users"),
        changed_by_name: v.string(),
    },
    handler: async (ctx, args) => {
        const { id, items: requestedItems, changed_by_id, changed_by_name, ...updateData } = args;
        const actor = await getCurrentUserOrThrow(ctx);
        if (actor._id !== changed_by_id) throw new Error("Usuario no autorizado");
        
        const requisicion = await ctx.db.get(id);
        if (!requisicion) throw new Error("Requisicion not found");
        if (requisicion.tipo === "estimacion" || updateData.tipo === "estimacion") {
            throw new Error("Usa el flujo de estimaciones para editar este tipo de requisición.");
        }
        const project = await ctx.db.get(requisicion.proyecto);
        if (!project || !canUserAccessDesarrollo(actor, project) || !(actor.role === "admin" || actor.role === "user" || (actor.role === "contratista" && requisicion.solicitante_id === actor._id))) throw new Error("Sin permisos para editar la requisición");
        
        // Fetch old items for comparison
        if (updateData.tipo !== undefined) assertRequisicionType(updateData.tipo);
        let items: typeof requestedItems;
        if (requestedItems !== undefined) {
            assertRequestedRequisicionItems(requestedItems);
            items = await assertRequisicionBudgetItems(ctx, requisicion.proyecto, requestedItems);
        }
        const oldItems = await ctx.db
            .query("requisicion_items")
            .withIndex("by_requisicion", (q) => q.eq("requisicion_id", id))
            .collect();
        const itemsChanged = items !== undefined && requisicionItemsChanged(oldItems, items);
        const typeChanged = updateData.tipo !== undefined && updateData.tipo !== requisicion.tipo;
        
        // Resolve old proveedor name
        let oldProveedorName: string | null = null;
        if (requisicion.proveedor_id) {
            const oldProv = await ctx.db.get(requisicion.proveedor_id);
            oldProveedorName = oldProv?.razon_social ?? null;
        }
        
        // Resolve new proveedor name
        let newProveedorName: string | null = null;
        if (updateData.proveedor_id) {
            const newProv = await ctx.db.get(updateData.proveedor_id);
            newProveedorName = newProv?.razon_social ?? null;
        }
        
        // Build per-field diffs
        const fieldDiffs: { field: string; old_val: string; new_val: string }[] = [];
        
        if (updateData.tipo && updateData.tipo !== requisicion.tipo) {
            fieldDiffs.push({ field: "tipo", old_val: requisicion.tipo, new_val: updateData.tipo });
        }
        if (updateData.proveedor_id && updateData.proveedor_id !== requisicion.proveedor_id) {
            fieldDiffs.push({ field: "proveedor", old_val: oldProveedorName || "Sin proveedor", new_val: newProveedorName || "Sin proveedor" });
        }
        if (updateData.fecha_entrega && updateData.fecha_entrega !== requisicion.fecha_entrega) {
            fieldDiffs.push({ field: "fecha_entrega", old_val: requisicion.fecha_entrega || "Sin fecha", new_val: updateData.fecha_entrega });
        }
        if (updateData.descripcion !== undefined && updateData.descripcion !== requisicion.descripcion) {
            fieldDiffs.push({ field: "descripcion", old_val: requisicion.descripcion || "Sin descripción", new_val: updateData.descripcion || "Sin descripción" });
        }
        if (itemsChanged && items) {
            // Build readable items summary
            const oldItemsSummary = oldItems.map(i => `${i.familia}${i.sub_partida ? ` > ${i.sub_partida}` : ""}: ${i.cantidad} ${i.unidad}${i.monto ? ` ($${i.monto.toLocaleString()})` : ""}`).join("; ");
            const newItemsSummary = items.map(i => `${i.familia}${i.sub_partida ? ` > ${i.sub_partida}` : ""}: ${i.cantidad} ${i.unidad}${i.monto ? ` ($${i.monto.toLocaleString()})` : ""}`).join("; ");
            fieldDiffs.push({ field: "items", old_val: oldItemsSummary || "Sin items", new_val: newItemsSummary });
        }
        
        // Check if this is a re-submission after review
        const wasRejected = requisicion.status_revision === "Rechazada";
        const resetReview = itemsChanged || typeChanged || (wasRejected && fieldDiffs.length > 0);
        
        // Update requisicion data
        const patchData: Record<string, unknown> = {
            ...updateData,
            updated_at: Date.now(),
        };
        
        // Reset review fields on re-submission
        if (resetReview) {
            patchData.status_revision = "Pendiente de revisión";
            patchData.nota_revision = undefined;
            patchData.nota_revision_mentioned_users = undefined;
            patchData.revisado_por_id = undefined;
            patchData.revisado_por_nombre = undefined;
            patchData.revisado_at = undefined;
        }
        
        await ctx.db.patch(id, patchData);
        
        // If items provided, delete old items and create new ones
        if (itemsChanged && items) {
            for (const item of oldItems) {
                await ctx.db.delete(item._id);
            }
            
            for (const item of items) {
                await ctx.db.insert("requisicion_items", {
                    requisicion_id: id,
                    partida_id: item.partida_id,
                    familia: item.familia,
                    sub_partida: item.sub_partida,
                    cantidad: item.cantidad,
                    unidad: item.unidad,
                    monto: item.monto,
                    status_revision: "pendiente",
                });
            }
        } else if (resetReview) {
            // Reset item review status even if items weren't changed
            for (const item of oldItems) {
                await ctx.db.patch(item._id, {
                    status_revision: "pendiente",
                    cantidad_aprobada: undefined,
                    nota_item: undefined,
                });
            }
        }
        
        // Log one history entry per changed field
        if (fieldDiffs.length > 0) {
            for (const diff of fieldDiffs) {
                const historyId = await ctx.db.insert("requisicion_history", {
                    proyecto: requisicion.proyecto,
                    requisicion_id: id,
                    action: "updated",
                    field_changed: diff.field,
                    old_value: diff.old_val,
                    new_value: diff.new_val,
                    changed_by_id: changed_by_id,
                    changed_by_name: changed_by_name,
                    created_at: Date.now(),
                });
                if (diff.field === "proveedor") await recordAutomaticNotification(ctx, {
                    requisicion, type: "assigned", actor, historyId,
                    message: `Se asignó el proveedor ${diff.new_val}.`,
                });
            }
        }
        
        // Log re-submission history
        if (resetReview && requisicion.status_revision !== "Pendiente de revisión") {
            await ctx.db.insert("requisicion_history", {
                proyecto: requisicion.proyecto,
                requisicion_id: id,
                action: "resubmitted",
                old_value: JSON.stringify({
                    previous_status_revision: requisicion.status_revision,
                    nota_revision: requisicion.nota_revision,
                    solicitante: requisicion.solicitante_nombre,
                    tipo: requisicion.tipo,
                }),
                new_value: JSON.stringify({
                    status_revision: "Pendiente de revisión",
                    solicitante: requisicion.solicitante_nombre,
                    tipo: requisicion.tipo,
                }),
                changed_by_id: changed_by_id,
                changed_by_name: changed_by_name,
                created_at: Date.now(),
            });
        }
        
        return { success: true };
    },
});

// Delete requisicion and operational line items while preserving audit history.
export const deleteRequisicionDef = mutationDef({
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
            throw new Error("Usa el flujo de revisión de estimaciones.");
        }
        const project = await ctx.db.get(requisicion.proyecto);
        if (!project || !canUserAccessDesarrollo(actor, project) || !(actor.role === "admin" || (actor.role === "contratista" && requisicion.solicitante_id === actor._id))) throw new Error("Sin permisos para eliminar la requisición");

        if (requisicion.tipo === "estimacion") {
            const linkedTx = await ctx.db
                .query("transacciones")
                .withIndex("by_requisicion", (q) => q.eq("requisicion_id", args.id))
                .first();
            if (linkedTx) {
                throw new Error("No puedes eliminar una estimación que ya tiene pagos vinculados.");
            }
        }

        const items = await ctx.db
            .query("requisicion_items")
            .withIndex("by_requisicion", (q) => q.eq("requisicion_id", args.id))
            .collect();

        const documentos = await ctx.db
            .query("requisicion_documentos")
            .withIndex("by_requisicion", (q) => q.eq("requisicion_id", args.id))
            .collect();

        const totalMonto =
            requisicion.tipo === "estimacion"
                ? (requisicion.estimacion?.neto_a_pagar ?? 0)
                : items.reduce((sum, item) => sum + (item.monto || 0), 0);

        // Log history before deletion and keep it for audit after the requisicion is gone.
        await ctx.db.insert("requisicion_history", {
            proyecto: requisicion.proyecto,
            requisicion_id: args.id,
            action: "deleted",
            old_value: JSON.stringify({
                tipo: requisicion.tipo,
                estimacion_codigo: requisicion.estimacion?.codigo ?? null,
                status: requisicion.status,
                status_revision: requisicion.status_revision,
                status_entrega: requisicion.status_entrega,
                solicitante_id: requisicion.solicitante_id,
                solicitante_nombre: requisicion.solicitante_nombre,
                fecha_solicitud: requisicion.fecha_solicitud,
                descripcion: requisicion.descripcion || null,
                items_count: items.length,
                documentos_count: documentos.length,
                total_monto: totalMonto,
                documentos: documentos.map((doc) => ({
                    nombre: doc.nombre,
                    type: doc.type,
                    size: doc.size,
                })),
            }),
            changed_by_id: args.changed_by_id,
            changed_by_name: args.changed_by_name,
            created_at: Date.now(),
        });

        // Delete operational items. Documents and history stay available for audit context.
        for (const item of items) {
            await ctx.db.delete(item._id);
        }

        const comments = await ctx.db.query("requisicion_comments")
            .withIndex("by_requisicion", q => q.eq("requisicion_id", args.id)).collect();
        for (const comment of comments) {
            await ctx.db.delete(comment._id);
        }
        
        // Delete the requisicion
        const notificationDeliveries = await ctx.db.query("notification_deliveries")
            .withIndex("by_requisicion", q => q.eq("requisicion_id", args.id)).collect();
        for (const delivery of notificationDeliveries) {
            if (delivery.channel === "in_app" && !delivery.read_at) await ctx.db.patch(delivery._id, { status: "read", read_at: Date.now() });
        }
        await removeMentionNotificationsByEntity(ctx, "requisiciones", String(args.id));
        await ctx.db.delete(args.id);
        
        return {
            success: true,
            preserved_history: true,
            preserved_documentos: documentos.length,
        };
    },
});

// Review requisicion - Finance/Admin approve, partially approve, or reject
export const reviewRequisicionDef = mutationDef({
    args: {
        id: v.id("requisiciones"),
        reviewer_id: v.id("users"),
        reviewer_name: v.string(),
        nota_revision: v.optional(v.string()),
        comentario: v.optional(v.string()),
        mentions: v.optional(v.array(mentionInputValidator)),
        documentos: v.optional(v.array(requisicionStatusDocumentValidator)),
        items: v.array(v.object({
            item_id: v.id("requisicion_items"),
            status_revision: v.string(), // "aprobado" | "rechazado"
            cantidad_aprobada: v.optional(v.number()),
            nota_item: v.optional(v.string()),
        })),
    },
    handler: async (ctx, args) => {
        const actor = await getCurrentUserOrThrow(ctx);
        if (actor._id !== args.reviewer_id || !["admin", "finance"].includes(actor.role)) throw new Error("Sin permisos para revisar la requisición");
        const requisicion = await ctx.db.get(args.id);
        if (!requisicion) throw new Error("Requisicion not found");
        if (requisicion.tipo === "estimacion") {
            throw new Error("Usa el flujo de revisión de estimaciones.");
        }
        const project = await ctx.db.get(requisicion.proyecto);
        if (!project || !canUserAccessDesarrollo(actor, project)) throw new Error("Sin acceso al proyecto");
        
        const existingItems = await ctx.db.query("requisicion_items")
            .withIndex("by_requisicion", q => q.eq("requisicion_id", args.id)).collect();
        if (!existingItems.length || args.items.length !== existingItems.length || new Set(args.items.map(i => i.item_id)).size !== existingItems.length) {
            throw new Error("Revisa todos los materiales de la requisición una sola vez.");
        }
        const existingItemById = new Map(existingItems.map((item) => [String(item._id), item] as const));
        for (const decision of args.items) {
            const item = existingItemById.get(String(decision.item_id));
            if (!item) throw new Error("El material no pertenece a la requisición");
            if (!["aprobado", "rechazado"].includes(decision.status_revision)) throw new Error("Decisión de revisión inválida");
            if (decision.status_revision === "aprobado" && (!Number.isFinite(decision.cantidad_aprobada ?? item.cantidad) || (decision.cantidad_aprobada ?? item.cantidad) <= 0)) {
                throw new Error("La cantidad aprobada debe ser mayor a cero");
            }
        }

        // Patch each item with review decision
        await mapReadBatches(args.items, async (itemDecision) => {
            const item = existingItemById.get(String(itemDecision.item_id));
            if (!item) return;

            await ctx.db.patch(itemDecision.item_id, {
                status_revision: itemDecision.status_revision,
                cantidad_aprobada: itemDecision.status_revision === "aprobado"
                    ? (itemDecision.cantidad_aprobada ?? item.cantidad)
                    : undefined,
                nota_item: itemDecision.nota_item,
            });
        });

        // Compute overall status_revision
        const approvedCount = args.items.filter(i => i.status_revision === "aprobado").length;
        const rejectedCount = args.items.filter(i => i.status_revision === "rechazado").length;
        const totalCount = args.items.length;

        let overallStatus: string;
        if (approvedCount === totalCount) {
            const hasModifiedQty = args.items.some((itemDecision) => {
                if (itemDecision.cantidad_aprobada === undefined) return false;
                const item = existingItemById.get(String(itemDecision.item_id));
                return Boolean(item && itemDecision.cantidad_aprobada !== item.cantidad);
            });
            overallStatus = hasModifiedQty ? "Parcialmente Aprobada" : "Aprobada";
        } else if (rejectedCount === totalCount) {
            overallStatus = "Rechazada";
        } else {
            overallStatus = "Parcialmente Aprobada";
        }
        
        const reviewText = args.nota_revision ?? args.comentario;
        const resolvedMentions = await resolveRequisicionMentions(
            ctx,
            requisicion.proyecto,
            reviewText,
            args.mentions,
        );
        const now = Date.now();

        // Update requisicion with review result
        await ctx.db.patch(args.id, {
            status_revision: overallStatus,
            nota_revision: args.nota_revision,
            nota_revision_mentioned_users: resolvedMentions.length > 0 ? resolvedMentions : undefined,
            revisado_por_id: args.reviewer_id,
            revisado_por_nombre: args.reviewer_name,
            revisado_at: now,
            updated_at: now,
        });
        
        // Fetch items for history details
        const allItems = await ctx.db
            .query("requisicion_items")
            .withIndex("by_requisicion", (q) => q.eq("requisicion_id", args.id))
            .collect();

        const documentoIds = await createRequisicionHistoryDocuments(ctx, {
            requisicion_id: args.id,
            proyecto: requisicion.proyecto,
            documentos: args.documentos,
            uploaded_by_id: args.reviewer_id,
            uploaded_by_name: args.reviewer_name,
        });
        
        // Build detailed history
        const itemDetails = allItems.map(item => {
            const decision = args.items.find(d => d.item_id === item._id);
            return {
                familia: item.familia,
                sub_partida: item.sub_partida,
                cantidad_solicitada: item.cantidad,
                cantidad_aprobada: item.cantidad_aprobada,
                unidad: item.unidad,
                monto: item.monto,
                status_revision: item.status_revision,
                nota_item: decision?.nota_item,
            };
        });
        
        const historyId = await ctx.db.insert("requisicion_history", {
            proyecto: requisicion.proyecto,
            requisicion_id: args.id,
            action: "reviewed",
            field_changed: "status_revision",
            new_value: JSON.stringify({
                status_revision: overallStatus,
                nota_revision: args.nota_revision,
                solicitante: requisicion.solicitante_nombre,
                tipo: requisicion.tipo,
                items_approved: approvedCount,
                items_rejected: rejectedCount,
                items_total: totalCount,
                items: itemDetails,
                comentario: args.comentario,
                documentos: args.documentos?.map((doc) => ({
                    nombre: doc.nombre,
                    type: doc.type,
                    size: doc.size,
                })),
            }),
            old_value: JSON.stringify({
                status_revision: requisicion.status_revision,
                solicitante: requisicion.solicitante_nombre,
                tipo: requisicion.tipo,
            }),
            comentario: args.comentario,
            ...(resolvedMentions.length > 0
                ? {
                    mentioned_user_ids: resolvedMentions.map((mention) => mention.user_id),
                    mentioned_users: resolvedMentions,
                }
                : {}),
            documento_ids: documentoIds.length > 0 ? documentoIds : undefined,
            changed_by_id: args.reviewer_id,
            changed_by_name: args.reviewer_name,
            created_at: now,
        });
        if (resolvedMentions.length > 0 && reviewText) {
            await createMentionNotifications(ctx, {
                module: "requisiciones",
                proyecto: requisicion.proyecto,
                sourceEntityId: String(requisicion._id),
                sourceCommentId: String(historyId),
                targetTitle: requisicion.folio || `Requisición ${requisicion.tipo}`,
                actor,
                text: reviewText,
                mentions: resolvedMentions,
                createdAt: now,
            });
        }
        if (notificationForStatusTransition("review", requisicion.status_revision, overallStatus)) await recordAutomaticNotification(ctx, {
            requisicion, type: "reviewed", actor, historyId,
            message: `La requisición fue ${overallStatus.toLowerCase()}. ${args.nota_revision || args.comentario || "Consulta el detalle de la revisión."}`,
        });
        
        return { success: true, status_revision: overallStatus };
    },
});

// Review a single item immediately (inline review)
export const reviewSingleItemDef = mutationDef({
    args: {
        item_id: v.id("requisicion_items"),
        status_revision: v.string(), // "aprobado" | "rechazado"
        cantidad_aprobada: v.optional(v.number()),
        reviewer_id: v.id("users"),
        reviewer_name: v.string(),
    },
    handler: async (ctx, args) => {
        const actor = await getCurrentUserOrThrow(ctx);
        if (actor._id !== args.reviewer_id || !["admin", "finance"].includes(actor.role)) throw new Error("Sin permisos para revisar la requisición");
        const item = await ctx.db.get(args.item_id);
        if (!item) throw new Error("Item not found");
        const target = await ctx.db.get(item.requisicion_id);
        const project = target ? await ctx.db.get(target.proyecto) : null;
        if (!target || !project || !canUserAccessDesarrollo(actor, project)) throw new Error("Sin acceso al proyecto");
        if (!["aprobado", "rechazado"].includes(args.status_revision)) throw new Error("Decisión de revisión inválida");
        const approvedQuantity = args.cantidad_aprobada ?? item.cantidad;
        if (args.status_revision === "aprobado" && (!Number.isFinite(approvedQuantity) || approvedQuantity <= 0)) throw new Error("La cantidad aprobada debe ser mayor a cero");
        if (item.status_revision === args.status_revision && (args.status_revision === "rechazado" || item.cantidad_aprobada === approvedQuantity)) return { allReviewed: false };
        
        // Update this item
        await ctx.db.patch(args.item_id, {
            status_revision: args.status_revision,
            cantidad_aprobada: args.status_revision === "aprobado"
                ? (args.cantidad_aprobada ?? item.cantidad)
                : undefined,
        });
        
        // Check if ALL items for this requisicion have been reviewed
        const allItems = await ctx.db
            .query("requisicion_items")
            .withIndex("by_requisicion", (q) => q.eq("requisicion_id", item.requisicion_id))
            .collect();
        
        const allReviewed = allItems.every(i => {
            if (i._id === args.item_id) return true;
            return i.status_revision === "aprobado" || i.status_revision === "rechazado";
        });
        
        if (!allReviewed) return { allReviewed: false };
        
        // All items reviewed - compute overall status
        const approvedCount = allItems.filter(i =>
            i._id === args.item_id
                ? args.status_revision === "aprobado"
                : i.status_revision === "aprobado"
        ).length;
        const totalCount = allItems.length;
        
        const hasModifiedQuantity = allItems.some(i => i.status_revision === "aprobado" && (i.cantidad_aprobada ?? i.cantidad) !== i.cantidad);
        const overallStatus = approvedCount === totalCount && !hasModifiedQuantity ? "Aprobada" : approvedCount === 0 ? "Rechazada" : "Parcialmente Aprobada";
        
        const requisicion = await ctx.db.get(item.requisicion_id);
        
        await ctx.db.patch(item.requisicion_id, {
            status_revision: overallStatus,
            revisado_por_id: args.reviewer_id,
            revisado_por_nombre: args.reviewer_name,
            revisado_at: Date.now(),
            updated_at: Date.now(),
        });
        
        // Build history
        if (requisicion) {
            const itemDetails = allItems.map(i => ({
                familia: i.familia,
                sub_partida: i.sub_partida,
                cantidad_solicitada: i.cantidad,
                cantidad_aprobada: i._id === args.item_id
                    ? (args.status_revision === "aprobado" ? (args.cantidad_aprobada ?? i.cantidad) : undefined)
                    : i.cantidad_aprobada,
                unidad: i.unidad,
                monto: i.monto,
                status_revision: i._id === args.item_id ? args.status_revision : i.status_revision,
            }));
            
            const historyId = await ctx.db.insert("requisicion_history", {
                proyecto: requisicion.proyecto,
                requisicion_id: item.requisicion_id,
                action: "reviewed",
                field_changed: "status_revision",
                new_value: JSON.stringify({
                    status_revision: overallStatus,
                    solicitante: requisicion.solicitante_nombre,
                    tipo: requisicion.tipo,
                    items_approved: approvedCount,
                    items_rejected: totalCount - approvedCount,
                    items_total: totalCount,
                    items: itemDetails,
                }),
                old_value: JSON.stringify({
                    status_revision: requisicion.status_revision,
                }),
                changed_by_id: args.reviewer_id,
                changed_by_name: args.reviewer_name,
                created_at: Date.now(),
            });
            if (notificationForStatusTransition("review", requisicion.status_revision, overallStatus)) await recordAutomaticNotification(ctx, {
                requisicion, type: "reviewed", actor, historyId,
                message: `La requisición fue ${overallStatus.toLowerCase()}. Consulta el resultado de la revisión.`,
            });
        }
        
        return { allReviewed: true, status_revision: overallStatus };
    },
});
