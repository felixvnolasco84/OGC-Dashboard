import { type MutationCtx, type QueryCtx } from "../../_generated/server";
import { v } from "convex/values";
import { mapReadBatches } from "../../queryReads";
import { api, internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { canUserAccessDesarrollo } from "../../permissions";
import { recordWhatsappNotification } from "../../whatsapp";
import {
  getRequisicionNotificationConfig,
  shouldNotifyRequisitionUser,
  type RequisicionNotificationType,
} from "../../../src/lib/requisicionNotificationMatrix";
import {
  getMentionableProjectUsers,
  resolveMentionsFromUsers,
  type MentionInput,
  type ResolvedMention,
} from "../../mentions";

export async function resolveRequisicionMentions(
    ctx: MutationCtx,
    proyecto: Id<"desarrollos">,
    rawText: string | undefined,
    mentions: MentionInput[] | undefined,
): Promise<ResolvedMention[]> {
    if (!rawText || !mentions || mentions.length === 0) return [];
    const normalizedText = rawText.trim();
    if (!normalizedText) return [];
    const mentionableUsers = await getMentionableProjectUsers(ctx, proyecto);
    return resolveMentionsFromUsers(mentionableUsers, rawText, normalizedText, mentions);
}

// Convex self-references in actions can create circular inference without this narrowed escape hatch.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const convexApi = api as any;

export type RequisicionEmailUser = {
    _id: Id<"users">;
    name: string;
    email: string;
    role: string;
    allowed_desarrollos: Id<"desarrollos">[];
    invitation_status?: string;
    organization_id?: string;
};

export type RequisicionEmailRecipient = {
    _id: Id<"users">;
    name: string;
    email: string;
    role: string;
};

export function canReceiveProjectNotification(user: RequisicionEmailUser, proyecto: Doc<"desarrollos">) {
    if (!user.email?.trim()) return false;
    if (user.invitation_status === "pending") return false;
    return canUserAccessDesarrollo(user, proyecto);
}

export async function recordAutomaticNotification(ctx: MutationCtx, args: {
    requisicion: Doc<"requisiciones">;
    type: RequisicionNotificationType;
    actor: Doc<"users">;
    historyId: Id<"requisicion_history">;
    message?: string;
}) {
    const config = getRequisicionNotificationConfig(args.type);
    const project = await ctx.db.get(args.requisicion.proyecto);
    if (!project) return;
    const users = await ctx.db.query("users").collect();
    await recordWhatsappNotification(ctx, { ...args, project, users });
    const actorEmail = args.actor.email.trim().toLowerCase();
    const recipientsByEmail = new Map<string, Doc<"users">>();
    for (const user of users) {
        const email = user.email.trim().toLowerCase();
        if (email === actorEmail || !shouldNotifyRequisitionUser({
            type: args.type,
            userId: String(user._id),
            actorId: String(args.actor._id),
            requesterId: String(args.requisicion.solicitante_id),
            role: user.role,
            email,
            invitationStatus: user.invitation_status,
            hasProjectAccess: canUserAccessDesarrollo(user, project),
        })) continue;
        if (!recipientsByEmail.has(email)) recipientsByEmail.set(email, user);
    }
    const recipients = [...recipientsByEmail.values()];
    if (recipients.length === 0) return;
    const now = Date.now();
    const eventId = await ctx.db.insert("notification_events", {
        proyecto: args.requisicion.proyecto,
        requisicion_id: args.requisicion._id,
        source_history_id: args.historyId,
        type: args.type,
        subject: `${config.subject} - ${project.nombre}`,
        message: args.message || config.defaultMessage,
        actor_id: args.actor._id,
        actor_name: args.actor.name || args.actor.email,
        channel: "app_email",
        status: "pending",
        recipient_count: recipients.length,
        sent_count: 0,
        failed_count: 0,
        created_at: now,
    });
    for (const user of recipients) {
        for (const channel of ["in_app", "email"] as const) {
            await ctx.db.insert("notification_deliveries", {
                notification_event_id: eventId,
                proyecto: args.requisicion.proyecto,
                requisicion_id: args.requisicion._id,
                recipient_user_id: user._id,
                recipient_name: user.name || user.email,
                recipient_email: user.email.trim().toLowerCase(),
                channel,
                status: channel === "in_app" ? "sent" : "pending",
                created_at: now,
                sent_at: channel === "in_app" ? now : undefined,
            });
        }
    }
    await ctx.scheduler.runAfter(0, internal.requisiciones.dispatchAutomaticEmail, { event_id: eventId });
}

export const requisicionStatusDocumentValidator = v.object({
    storage_id: v.id("_storage"),
    nombre: v.string(),
    type: v.string(),
    size: v.number(),
});

export async function createRequisicionHistoryDocuments(
    ctx: MutationCtx,
    args: {
        requisicion_id: Id<"requisiciones">;
        proyecto: Id<"desarrollos">;
        documentos?: Array<{
            storage_id: Id<"_storage">;
            nombre: string;
            type: string;
            size: number;
        }>;
        categoria?: string;
        uploaded_by_id: Id<"users">;
        uploaded_by_name: string;
    }
) {
    const documentoIds: Id<"requisicion_documentos">[] = [];

    for (const documento of args.documentos ?? []) {
        const documentoId = await ctx.db.insert("requisicion_documentos", {
            requisicion_id: args.requisicion_id,
            proyecto: args.proyecto,
            categoria: args.categoria,
            storage_id: documento.storage_id,
            nombre: documento.nombre,
            type: documento.type,
            size: documento.size,
            uploaded_at: Date.now(),
            uploaded_by_id: args.uploaded_by_id,
            uploaded_by_name: args.uploaded_by_name,
        });
        documentoIds.push(documentoId);
    }

    return documentoIds;
}

export async function enrichRequisiciones(
    ctx: QueryCtx,
    requisiciones: readonly Doc<"requisiciones">[],
) {
    if (requisiciones.length === 0) return [];
    const proveedorIds = Array.from(
        new Set(requisiciones.flatMap((req) => (req.proveedor_id ? [req.proveedor_id] : []))),
    );
    const [itemGroups, docGroups, proveedores] = await Promise.all([
        mapReadBatches(
            requisiciones,
            (req): Promise<Doc<"requisicion_items">[]> =>
                ctx.db
                    .query("requisicion_items")
                    .withIndex("by_requisicion", (q) => q.eq("requisicion_id", req._id))
                    .collect(),
        ),
        mapReadBatches(
            requisiciones,
            (req): Promise<Doc<"requisicion_documentos">[]> =>
                ctx.db
                    .query("requisicion_documentos")
                    .withIndex("by_requisicion", (q) => q.eq("requisicion_id", req._id))
                    .collect(),
        ),
        mapReadBatches(proveedorIds, (id): Promise<Doc<"proveedores"> | null> => ctx.db.get(id)),
    ]);

    const partidaIds = Array.from(
        new Set(itemGroups.flat().map((item) => item.partida_id)),
    );
    const storageIds = Array.from(
        new Set(docGroups.flat().map((doc) => doc.storage_id)),
    );
    const [partidas, storageUrls] = await Promise.all([
        mapReadBatches(partidaIds, (id): Promise<Doc<"partidas"> | null> => ctx.db.get(id)),
        mapReadBatches(storageIds, (storageId) => ctx.storage.getUrl(storageId)),
    ]);

    const partidaById = new Map(partidas.flatMap((p) => (p ? [[String(p._id), p] as const] : [])));
    const proveedorById = new Map(proveedores.flatMap((p) => (p ? [[String(p._id), p] as const] : [])));
    const urlByStorageId = new Map(storageIds.map((id, idx) => [String(id), storageUrls[idx]] as const));

    return requisiciones.map((req, index) => {
        const items = itemGroups[index].map((item) => {
            const partida = partidaById.get(String(item.partida_id)) ?? null;
            return {
                ...item,
                precio_unitario: partida?.precio_unitario ?? 0,
                presupuesto_aprobado: partida?.presupuesto_aprobado ?? 0,
                pagado: partida?.pagado ?? 0,
            };
        });
        const proveedor = req.proveedor_id ? proveedorById.get(String(req.proveedor_id)) ?? null : null;
        const enrichedDocumentos = docGroups[index].map((doc) => ({
            ...doc,
            url: urlByStorageId.get(String(doc.storage_id)) ?? null,
        }));
        return {
            ...req,
            items,
            proveedor,
            documentos: enrichedDocumentos,
        };
    });
}
