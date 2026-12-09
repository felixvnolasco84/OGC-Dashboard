import { v } from "convex/values";
import { mapReadBatches } from "../../queryReads";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { canUserAccessDesarrollo, getCurrentUserOrThrow } from "../../permissions";
import { renderRequisicionEmail } from "../../requisicionEmailTemplates";
import {
  getRequisicionNotificationConfig,
  requisitionDetailUrl,
  shouldNotifyRequisitionUser,
} from "../../../src/lib/requisicionNotificationMatrix";
import { actionDef, mutationDef, queryDef } from "../endpointDef";
import {
  canReceiveProjectNotification,
  convexApi,
  type RequisicionEmailRecipient,
  type RequisicionEmailUser,
} from "./helpers";

export const claimAutomaticEmailPayloadDef = mutationDef({
    args: { event_id: v.id("notification_events") },
    handler: async (ctx, args) => {
        const event = await ctx.db.get(args.event_id);
        if (!event || event.channel !== "app_email") return null;
        const project = await ctx.db.get(event.proyecto);
        const requisicion = event.requisicion_id ? await ctx.db.get(event.requisicion_id) : null;
        const deliveries = await ctx.db.query("notification_deliveries")
            .withIndex("by_event", q => q.eq("notification_event_id", args.event_id)).collect();
        const pendingIds = deliveries.filter((d) => d.channel === "email" && d.status === "pending");
        const recipientIds = Array.from(
            new Set(pendingIds.flatMap((d) => (d.recipient_user_id ? [d.recipient_user_id] : []))),
        );
        const recipients = await mapReadBatches(recipientIds, (id): Promise<Doc<"users"> | null> => ctx.db.get(id));
        const recipientById = new Map(
            recipients.flatMap((r) => (r ? [[String(r._id), r] as const] : [])),
        );
        await mapReadBatches(pendingIds, (delivery) => ctx.db.patch(delivery._id, { status: "sending" }));
        const pending = pendingIds.map((delivery) => {
            const recipient = delivery.recipient_user_id
                ? recipientById.get(String(delivery.recipient_user_id)) ?? null
                : null;
            return {
                ...delivery,
                canSend: Boolean(
                    requisicion &&
                    project &&
                    recipient &&
                    recipient.invitation_status !== "pending" &&
                    canUserAccessDesarrollo(recipient, project)
                ),
            };
        });
        return { event, projectName: project?.nombre || "Proyecto", requisicion, deliveries: pending };
    },
});

export const finishAutomaticEmailDef = mutationDef({
    args: {
        event_id: v.id("notification_events"),
        outcomes: v.array(v.object({
            delivery_id: v.id("notification_deliveries"),
            status: v.union(v.literal("sent"), v.literal("failed")),
            provider_message_id: v.optional(v.string()),
            error: v.optional(v.string()),
        })),
    },
    handler: async (ctx, args) => {
        let sent = 0;
        let failed = 0;
        const deliveryIds = Array.from(new Set(args.outcomes.map((outcome) => outcome.delivery_id)));
        const existingDeliveries = await mapReadBatches(
            deliveryIds,
            (id): Promise<Doc<"notification_deliveries"> | null> => ctx.db.get(id),
        );
        const deliveryById = new Map(
            existingDeliveries.flatMap((d) => (d ? [[String(d._id), d] as const] : [])),
        );
        const validOutcomes = args.outcomes.filter((outcome) => {
            const delivery = deliveryById.get(String(outcome.delivery_id));
            return Boolean(delivery && delivery.notification_event_id === args.event_id && delivery.status === "sending");
        });
        await mapReadBatches(validOutcomes, (outcome) =>
            ctx.db.patch(outcome.delivery_id, {
                status: outcome.status,
                provider_message_id: outcome.provider_message_id,
                error: outcome.error,
                sent_at: outcome.status === "sent" ? Date.now() : undefined,
            }),
        );
        for (const outcome of validOutcomes) {
            if (outcome.status === "sent") sent++;
            else failed++;
        }
        await ctx.db.patch(args.event_id, {
            status: failed ? sent ? "partial" : "failed" : "sent",
            sent_count: sent,
            failed_count: failed,
            sent_at: Date.now(),
        });
    },
});

export const dispatchAutomaticEmailDef = actionDef({
    args: { event_id: v.id("notification_events") },
    handler: async (ctx, args) => {
        const payload = await ctx.runMutation(internal.requisiciones.claimAutomaticEmailPayload, args);
        if (!payload || payload.deliveries.length === 0) return;
        const resendApiKey = process.env.RESEND_API_KEY;
        const from = process.env.RESEND_FROM_EMAIL;
        const appUrl = (process.env.APP_URL || process.env.SITE_URL || "").replace(/\/$/, "");
        const config = getRequisicionNotificationConfig(payload.event.type);
        const ctaUrl = requisitionDetailUrl(appUrl, payload.event.proyecto, payload.event.requisicion_id);
        const html = renderRequisicionEmail({
            actorName: payload.event.actor_name,
            actionLabel: config.actionLabel,
            projectName: payload.projectName,
            requisicionTitle: payload.requisicion?.descripcion || "Requisición",
            statusLabel: config.label,
            message: payload.event.message || config.defaultMessage,
            ctaUrl,
            logoUrl: `${appUrl}/OGC-LOGO.svg`,
            occurredAt: payload.event.created_at,
        });
        const outcomes = await Promise.all(payload.deliveries.map(async (delivery) => {
            if (!delivery.canSend) return { delivery_id: delivery._id, status: "failed" as const, error: "Destinatario sin acceso vigente al proyecto" };
            if (!resendApiKey || !from || !appUrl) {
                return { delivery_id: delivery._id, status: "failed" as const, error: "Falta configurar Resend o APP_URL" };
            }
            try {
                const response = await fetch("https://api.resend.com/emails", {
                    method: "POST",
                    headers: { Authorization: `Bearer ${resendApiKey}`, "Content-Type": "application/json" },
                    body: JSON.stringify({ from, to: [delivery.recipient_email], subject: payload.event.subject, html }),
                });
                const result = await response.json().catch(() => null);
                if (!response.ok) throw new Error(result?.message || `Resend: ${response.status}`);
                return { delivery_id: delivery._id, status: "sent" as const, provider_message_id: result?.id as string | undefined };
            } catch (error) {
                return { delivery_id: delivery._id, status: "failed" as const, error: error instanceof Error ? error.message : "Error al enviar" };
            }
        }));
        await ctx.runMutation(internal.requisiciones.finishAutomaticEmail, { event_id: args.event_id, outcomes });
    },
});

export const getEmailRecipientsDef = queryDef({
    args: {
        proyecto: v.id("desarrollos"),
        requisicion_id: v.optional(v.id("requisiciones")),
        notification_type: v.optional(v.string()),
        exclude_current_user: v.optional(v.boolean()),
    },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) {
            throw new Error("Not authenticated");
        }

        const currentUser = await ctx.db
            .query("users")
            .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
            .first();

        if (!currentUser) {
            throw new Error("Unauthorized");
        }
        if (!["admin", "finance"].includes(currentUser.role)) throw new Error("Sin permisos para enviar avisos manuales");

        const project = await ctx.db.get(args.proyecto);
        if (!project || !canUserAccessDesarrollo(currentUser, project)) {
            throw new Error("Unauthorized");
        }

        const config = args.notification_type
            ? getRequisicionNotificationConfig(args.notification_type)
            : null;
        const requisicion = args.requisicion_id
            ? await ctx.db.get(args.requisicion_id)
            : null;

        if (args.requisicion_id && (!requisicion || requisicion.proyecto !== args.proyecto)) {
            throw new Error("La requisicion no pertenece al proyecto");
        }

        const users = (await ctx.db.query("users").collect()) as RequisicionEmailUser[];
        const recipients = users
            .filter((user) => canReceiveProjectNotification(user, project))
            .filter((user) => config ? shouldNotifyRequisitionUser({
                type: config.type,
                userId: String(user._id),
                actorId: args.exclude_current_user ? String(currentUser._id) : "",
                requesterId: String(requisicion?.solicitante_id || ""),
                role: user.role,
                email: user.email,
                invitationStatus: user.invitation_status,
                hasProjectAccess: canReceiveProjectNotification(user, project),
            }) : true);

        const recipientsByEmail = new Map<string, {
            _id: Id<"users">;
            name: string;
            email: string;
            role: string;
        }>();
        const currentUserEmail = currentUser.email.trim().toLowerCase();

        for (const user of recipients) {
            const normalizedEmail = user.email.trim().toLowerCase();
            if (args.exclude_current_user && normalizedEmail === currentUserEmail) {
                continue;
            }
            if (!recipientsByEmail.has(normalizedEmail)) {
                recipientsByEmail.set(normalizedEmail, {
                    _id: user._id,
                    name: user.name,
                    email: normalizedEmail,
                    role: user.role,
                });
            }
        }

        return Array.from(recipientsByEmail.values());
    },
});

export const createNotificationEventDef = mutationDef({
    args: {
        proyecto: v.id("desarrollos"),
        requisicion_id: v.optional(v.id("requisiciones")),
        type: v.string(),
        subject: v.string(),
        message: v.optional(v.string()),
        actor_id: v.id("users"),
        actor_name: v.string(),
        channel: v.string(),
        status: v.optional(v.string()),
        recipients: v.array(v.object({
            recipient_user_id: v.optional(v.id("users")),
            recipient_name: v.string(),
            recipient_email: v.string(),
        })),
    },
    handler: async (ctx, args) => {
        const now = Date.now();
        const eventId = await ctx.db.insert("notification_events", {
            proyecto: args.proyecto,
            requisicion_id: args.requisicion_id,
            type: args.type,
            subject: args.subject,
            message: args.message,
            actor_id: args.actor_id,
            actor_name: args.actor_name,
            channel: args.channel,
            status: args.status ?? "pending",
            recipient_count: args.recipients.length,
            sent_count: 0,
            failed_count: 0,
            created_at: now,
        });

        const deliveries = await Promise.all(
            args.recipients.map(async (recipient) => {
                const deliveryId = await ctx.db.insert("notification_deliveries", {
                    notification_event_id: eventId,
                    proyecto: args.proyecto,
                    requisicion_id: args.requisicion_id,
                    recipient_user_id: recipient.recipient_user_id,
                    recipient_name: recipient.recipient_name,
                    recipient_email: recipient.recipient_email,
                    channel: args.channel,
                    status: "pending",
                    created_at: now,
                });

                return {
                    delivery_id: deliveryId,
                    recipient_email: recipient.recipient_email,
                };
            })
        );

        return { eventId, deliveries };
    },
});

export const finalizeNotificationEventDef = mutationDef({
    args: {
        event_id: v.id("notification_events"),
        deliveries: v.array(v.object({
            delivery_id: v.id("notification_deliveries"),
            status: v.string(),
            provider_message_id: v.optional(v.string()),
            error: v.optional(v.string()),
            sent_at: v.optional(v.number()),
        })),
    },
    handler: async (ctx, args) => {
        const now = Date.now();
        let sentCount = 0;
        let failedCount = 0;

        for (const delivery of args.deliveries) {
            if (delivery.status === "sent") sentCount += 1;
            if (delivery.status === "failed") failedCount += 1;

            await ctx.db.patch(delivery.delivery_id, {
                status: delivery.status,
                provider_message_id: delivery.provider_message_id,
                error: delivery.error,
                sent_at: delivery.sent_at,
            });
        }

        const event = await ctx.db.get(args.event_id);
        const status =
            (event?.recipient_count ?? args.deliveries.length) === 0
                ? "no_recipients"
                : sentCount > 0 && failedCount > 0
                    ? "partial"
                    : sentCount > 0
                        ? "sent"
                        : "failed";

        await ctx.db.patch(args.event_id, {
            status,
            sent_count: sentCount,
            failed_count: failedCount,
            sent_at: now,
        });

        return { status, sentCount, failedCount };
    },
});

export const getNotificationEventsByProyectoDef = queryDef({
    args: {
        proyecto: v.id("desarrollos"),
        limit: v.optional(v.number()),
    },
    handler: async (ctx, args) => {
        const actor = await getCurrentUserOrThrow(ctx);
        if (!["admin", "finance"].includes(actor.role)) throw new Error("Sin permisos para consultar los envíos");
        const project = await ctx.db.get(args.proyecto);
        if (!project || !canUserAccessDesarrollo(actor, project)) throw new Error("Sin acceso al proyecto");
        const events = await ctx.db
            .query("notification_events")
            .withIndex("by_proyecto_created", (q) => q.eq("proyecto", args.proyecto))
            .order("desc")
            .take(args.limit ?? 10);

        return await Promise.all(
            events.map(async (event) => {
                const deliveries = await ctx.db
                    .query("notification_deliveries")
                    .withIndex("by_event", (q) => q.eq("notification_event_id", event._id))
                    .collect();

                return { ...event, deliveries };
            })
        );
    },
});

export const sendEmailNotificationDef = actionDef({
    args: {
        proyecto: v.id("desarrollos"),
        requisicion_id: v.optional(v.id("requisiciones")),
        notification_type: v.string(),
        message: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        if (args.notification_type === "onsite_payment_requested") throw new Error("El pago en obra se solicita desde la requisición");
        const config = getRequisicionNotificationConfig(args.notification_type);

        const currentUser = await ctx.runQuery(convexApi.users.getCurrentUser);
        if (!currentUser) {
            throw new Error("Not authenticated");
        }
        if (!["admin", "finance"].includes(currentUser.role)) throw new Error("Sin permisos para enviar avisos manuales");

        const proyecto = await ctx.runQuery(convexApi.desarrollos.getById, { id: args.proyecto });
        if (!proyecto) {
            throw new Error("Project not found");
        }

        const requisicion = args.requisicion_id
            ? await ctx.runQuery(convexApi.requisiciones.getById, { id: args.requisicion_id })
            : null;

        if (config.requiresRequisition && !requisicion) {
            throw new Error("Selecciona una requisicion para este tipo de notificacion");
        }

        if (requisicion && requisicion.proyecto !== args.proyecto) {
            throw new Error("La requisicion no pertenece al proyecto");
        }

        const recipients: RequisicionEmailRecipient[] = await ctx.runQuery(convexApi.requisiciones.getEmailRecipients, {
            proyecto: args.proyecto,
            requisicion_id: args.requisicion_id,
            notification_type: args.notification_type,
            exclude_current_user: true,
        });

        const actorEmail = currentUser.email?.trim().toLowerCase();
        const recipientsToNotify = recipients.filter((recipient) => recipient.email.trim().toLowerCase() !== actorEmail);
        const requisicionTitle = requisicion
            ? `${requisicion.tipo === "equipo" ? "Equipo" : "Material"} solicitado`
            : "Requisiciones";
        const statusLabel = requisicion?.status_revision || requisicion?.status || "On Going";
        const message = args.message?.trim() || requisicion?.descripcion || config.defaultMessage;
        const subject = `${config.subject} - ${proyecto.nombre}`;

        const notificationEvent: {
            eventId: Id<"notification_events">;
            deliveries: Array<{
                delivery_id: Id<"notification_deliveries">;
                recipient_email: string;
            }>;
        } = await ctx.runMutation(internal.requisiciones.createNotificationEvent, {
            proyecto: args.proyecto,
            requisicion_id: args.requisicion_id,
            type: args.notification_type,
            subject,
            message,
            actor_id: currentUser._id,
            actor_name: currentUser.name || currentUser.email,
            channel: "email",
            status: recipientsToNotify.length === 0 ? "no_recipients" : "pending",
            recipients: recipientsToNotify.map((recipient) => ({
                recipient_user_id: recipient._id,
                recipient_name: recipient.name,
                recipient_email: recipient.email,
            })),
        });

        if (recipientsToNotify.length === 0) {
            await ctx.runMutation(internal.requisiciones.finalizeNotificationEvent, {
                event_id: notificationEvent.eventId,
                deliveries: [],
            });
            return { success: true, sent: 0, failed: 0, emailIds: [], failures: [] };
        }

        const resendApiKey = process.env.RESEND_API_KEY;
        const resendFromEmail = process.env.RESEND_FROM_EMAIL;
        const appUrl = (process.env.APP_URL || process.env.SITE_URL || "").replace(/\/$/, "");
        const configurationError = !resendApiKey || !resendFromEmail
            ? "Missing RESEND_API_KEY or RESEND_FROM_EMAIL Convex environment variable"
            : !appUrl
                ? "Missing APP_URL Convex environment variable"
                : null;

        if (configurationError) {
            await ctx.runMutation(internal.requisiciones.finalizeNotificationEvent, {
                event_id: notificationEvent.eventId,
                deliveries: notificationEvent.deliveries.map((delivery) => ({
                    delivery_id: delivery.delivery_id,
                    status: "failed",
                    error: configurationError,
                })),
            });
            throw new Error(configurationError);
        }

        const ctaUrl = requisitionDetailUrl(appUrl, args.proyecto, args.requisicion_id);
        const html = renderRequisicionEmail({
            actorName: currentUser.name || currentUser.email,
            actionLabel: config.actionLabel,
            projectName: proyecto.nombre,
            requisicionTitle,
            statusLabel,
            message,
            ctaUrl,
            logoUrl: `${appUrl}/OGC-LOGO.svg`,
            occurredAt: Date.now(),
        });

        const emailResults = await Promise.allSettled(
            notificationEvent.deliveries.map(async (delivery) => {
                const recipient = recipientsToNotify.find((item) => item.email === delivery.recipient_email);
                if (!recipient) {
                    throw new Error(`Destinatario no encontrado para ${delivery.recipient_email}`);
                }

                const emailResponse = await fetch("https://api.resend.com/emails", {
                    method: "POST",
                    headers: {
                        Authorization: `Bearer ${resendApiKey}`,
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        from: resendFromEmail,
                        to: [recipient.email],
                        subject,
                        html,
                    }),
                });

                const emailResult = await emailResponse.json().catch(() => null);
                if (!emailResponse.ok) {
                    throw new Error(emailResult?.message || `Unable to send requisicion email notification to ${recipient.email}`);
                }
                return { delivery_id: delivery.delivery_id, emailResult };
            })
        );

        const sentResults = emailResults.filter((result) => result.status === "fulfilled");
        const failedResults = emailResults.filter((result) => result.status === "rejected");
        const sentAt = Date.now();

        await ctx.runMutation(internal.requisiciones.finalizeNotificationEvent, {
            event_id: notificationEvent.eventId,
            deliveries: emailResults.map((result, index) => {
                const delivery = notificationEvent.deliveries[index];
                if (result.status === "fulfilled") {
                    return {
                        delivery_id: result.value.delivery_id,
                        status: "sent",
                        provider_message_id: result.value.emailResult?.id,
                        sent_at: sentAt,
                    };
                }

                return {
                    delivery_id: delivery.delivery_id,
                    status: "failed",
                    error: result.reason instanceof Error ? result.reason.message : "Error desconocido",
                };
            }),
        });

        if (sentResults.length === 0 && failedResults.length > 0) {
            const firstFailure = failedResults[0];
            throw new Error(firstFailure.reason instanceof Error ? firstFailure.reason.message : "No se pudo enviar la notificacion");
        }

        return {
            success: true,
            sent: sentResults.length,
            failed: failedResults.length,
            emailIds: sentResults.map((result) => result.value?.emailResult?.id).filter(Boolean),
            failures: failedResults.map((result) =>
                result.reason instanceof Error ? result.reason.message : "Error desconocido"
            ),
        };
    },
});
