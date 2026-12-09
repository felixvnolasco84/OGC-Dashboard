import { mutation, query, type QueryCtx } from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { canUserAccessDesarrollo, getCurrentUserOrThrow } from "./permissions";
import { countUnreadRequisitionNotifications } from "../src/lib/requisicionNotificationMatrix";
import { markEntityMentionNotificationsRead } from "./mentions";
import { mapReadBatches } from "./queryReads";

type HistoryVisibilityEntry = {
  requisicion_id: Id<"requisiciones">;
  changed_by_id: Id<"users">;
  old_value?: string;
  new_value?: string;
};

function tryParsePayload(value: string | undefined): Record<string, unknown> | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value);
    return typeof parsed === "object" && parsed !== null ? parsed : null;
  } catch {
    return null;
  }
}

function payloadReferencesRequester(entry: HistoryVisibilityEntry, userId: Id<"users">) {
  const oldPayload = tryParsePayload(entry.old_value);
  const newPayload = tryParsePayload(entry.new_value);
  const userIdString = String(userId);

  return (
    String(oldPayload?.solicitante_id ?? "") === userIdString ||
    String(newPayload?.solicitante_id ?? "") === userIdString
  );
}

async function filterVisibleHistory<T extends HistoryVisibilityEntry>(
  ctx: QueryCtx,
  history: T[],
  userId?: Id<"users">,
  userRole?: string
) {
  if (userRole !== "contratista") return history;
  if (!userId || history.length === 0) return [];

  const requisicionIds = Array.from(new Set(history.map((entry) => entry.requisicion_id)));
  const requisiciones = await mapReadBatches(
    requisicionIds,
    (id): Promise<Doc<"requisiciones"> | null> => ctx.db.get(id),
  );
  const reqById = new Map(
    requisiciones.flatMap((req) => (req ? [[String(req._id), req] as const] : [])),
  );

  return history.filter((entry) => {
    const requisicion = reqById.get(String(entry.requisicion_id));
    if (requisicion) return requisicion.solicitante_id === userId;
    return entry.changed_by_id === userId || payloadReferencesRequester(entry, userId);
  });
}

async function batchWithDocumentUrls(
  ctx: QueryCtx,
  entries: readonly Doc<"requisicion_history">[],
) {
  const docIds = Array.from(
    new Set(entries.flatMap((entry) => entry.documento_ids || [])),
  );
  const docRows = await mapReadBatches(
    docIds,
    (id): Promise<Doc<"requisicion_documentos"> | null> => ctx.db.get(id),
  );
  const validDocs = docRows.filter((doc): doc is Doc<"requisicion_documentos"> => doc !== null);
  const storageIds = Array.from(new Set(validDocs.map((doc) => doc.storage_id)));
  const urls = await mapReadBatches(storageIds, (storageId) => ctx.storage.getUrl(storageId));
  const urlByStorageId = new Map(
    storageIds.map((id, idx) => [String(id), urls[idx]] as const),
  );
  const docById = new Map(
    validDocs.map((doc) => [
      String(doc._id),
      {
        nombre: doc.nombre,
        type: doc.type,
        size: doc.size,
        categoria: doc.categoria,
        url: urlByStorageId.get(String(doc.storage_id)) ?? null,
      },
    ] as const),
  );

  return entries.map((entry) => ({
    ...entry,
    documentos: (entry.documento_ids || [])
      .map((id) => docById.get(String(id)) ?? null)
      .filter((doc): doc is NonNullable<typeof doc> => doc !== null),
  }));
}

// Log a history entry for a requisicion change
export const logChange = mutation({
  args: {
    proyecto: v.id("desarrollos"),
    requisicion_id: v.id("requisiciones"),
    action: v.string(),
    field_changed: v.optional(v.string()),
    old_value: v.optional(v.string()),
    new_value: v.optional(v.string()),
    changed_by_id: v.id("users"),
    changed_by_name: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await getCurrentUserOrThrow(ctx);
    const requisicion = await ctx.db.get(args.requisicion_id);
    const project = await ctx.db.get(args.proyecto);
    if (user.role === "almacenista" || user._id !== args.changed_by_id || !requisicion || requisicion.proyecto !== args.proyecto || !project || !canUserAccessDesarrollo(user, project)) throw new Error("Sin permisos para registrar el cambio");
    return await ctx.db.insert("requisicion_history", {
      proyecto: args.proyecto,
      requisicion_id: args.requisicion_id,
      action: args.action,
      field_changed: args.field_changed,
      old_value: args.old_value,
      new_value: args.new_value,
      changed_by_id: args.changed_by_id,
      changed_by_name: args.changed_by_name,
      created_at: Date.now(),
    });
  },
});

// Get all history entries for a project (paginated, most recent first)
export const getByProyecto = query({
  args: {
    proyecto: v.id("desarrollos"),
    limit: v.optional(v.number()),
    user_id: v.optional(v.id("users")),
    user_role: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await getCurrentUserOrThrow(ctx);
    if (args.user_id && args.user_id !== user._id) throw new Error("Usuario no autorizado");
    const project = await ctx.db.get(args.proyecto);
    if (!project || !canUserAccessDesarrollo(user, project)) throw new Error("Sin acceso al proyecto");
    const limit = args.limit ?? 50;
    const history = await ctx.db
      .query("requisicion_history")
      .withIndex("by_proyecto_created", (q) => q.eq("proyecto", args.proyecto))
      .order("desc")
      .take(limit * 4);
    
    const visibleHistory = await filterVisibleHistory(ctx, history, user._id, user.role);
    return visibleHistory.slice(0, limit);
  },
});

// Get history entries for a specific requisicion
export const getByRequisicion = query({
  args: {
    requisicion_id: v.id("requisiciones"),
    user_id: v.optional(v.id("users")),
    user_role: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await getCurrentUserOrThrow(ctx);
    if (args.user_id && args.user_id !== user._id) throw new Error("Usuario no autorizado");
    const history = await ctx.db
      .query("requisicion_history")
      .withIndex("by_requisicion", (q) => q.eq("requisicion_id", args.requisicion_id))
      .order("desc")
      .collect();
    
    const requisicion = await ctx.db.get(args.requisicion_id);
    const projectId = requisicion?.proyecto || history[0]?.proyecto;
    const project = projectId ? await ctx.db.get(projectId) : null;
    if (!project || !canUserAccessDesarrollo(user, project)) throw new Error("Sin acceso al proyecto");
    const visible = await filterVisibleHistory(ctx, history, user._id, user.role);
    return batchWithDocumentUrls(ctx, visible);
  },
});

// Get unread count for a user in a specific project
export const getUnreadCount = query({
  args: {
    user_id: v.id("users"),
    proyecto: v.id("desarrollos"),
    user_role: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await getCurrentUserOrThrow(ctx);
    if (user._id !== args.user_id) throw new Error("Usuario no autorizado");
    const project = await ctx.db.get(args.proyecto);
    if (!project || !canUserAccessDesarrollo(user, project)) throw new Error("Sin acceso al proyecto");
    // Get user's last read timestamp
    const readStatus = await ctx.db
      .query("requisicion_read_status")
      .withIndex("by_user_proyecto", (q) => 
        q.eq("user_id", args.user_id).eq("proyecto", args.proyecto)
      )
      .first();
    
    const lastReadAt = readStatus?.last_read_at ?? 0;
    
    // Count history entries since last read
    const unreadHistory = await ctx.db
      .query("requisicion_history")
      .withIndex("by_proyecto_created", (q) =>
        q.eq("proyecto", args.proyecto).gt("created_at", lastReadAt)
      )
      .collect();
    
    const visibleUnreadHistory = await filterVisibleHistory(ctx, unreadHistory, args.user_id, args.user_role);
    return visibleUnreadHistory.length;
  },
});

// Get unread summary for sidebar notification dot
// Returns: { hasNew: boolean, hasUpdated: boolean, total: number }
export const getUnreadSummary = query({
  args: {
    user_id: v.id("users"),
    proyecto: v.id("desarrollos"),
    user_role: v.optional(v.string()), // "admin", "contratista", etc.
  },
  handler: async (ctx, args) => {
    const user = await getCurrentUserOrThrow(ctx);
    if (user._id !== args.user_id) throw new Error("Usuario no autorizado");
    const project = await ctx.db.get(args.proyecto);
    if (!project || !canUserAccessDesarrollo(user, project)) throw new Error("Sin acceso al proyecto");
    const deliveries = await ctx.db.query("notification_deliveries")
      .withIndex("by_recipient_proyecto_channel_status", q => q.eq("recipient_user_id", user._id).eq("proyecto", args.proyecto))
      .collect();
    const unread = deliveries.filter(d => d.channel === "in_app" && !d.read_at);
    const eventIds = Array.from(new Set(unread.map(d => d.notification_event_id)));
    const events = await mapReadBatches(eventIds, (id) => ctx.db.get(id));
    return {
      hasNew: events.some(e => e?.type === "created"),
      hasUpdated: events.some(e => Boolean(e && e.type !== "created")),
      total: unread.length,
    };
  },
});

export const getUnreadRequisiciones = query({
  args: { proyecto: v.id("desarrollos") },
  handler: async (ctx, args) => {
    const user = await getCurrentUserOrThrow(ctx);
    const project = await ctx.db.get(args.proyecto);
    if (!project || !canUserAccessDesarrollo(user, project)) throw new Error("Sin acceso al proyecto");
    const deliveries = await ctx.db.query("notification_deliveries")
      .withIndex("by_recipient_proyecto_channel_status", q => q.eq("recipient_user_id", user._id).eq("proyecto", args.proyecto))
      .collect();
    return countUnreadRequisitionNotifications(deliveries);
  },
});

export const markRequisicionNotificationsRead = mutation({
  args: { requisicion_id: v.id("requisiciones") },
  handler: async (ctx, args) => {
    const user = await getCurrentUserOrThrow(ctx);
    const requisicion = await ctx.db.get(args.requisicion_id);
    if (!requisicion) throw new Error("Requisición no encontrada");
    const project = await ctx.db.get(requisicion.proyecto);
    if (!project || !canUserAccessDesarrollo(user, project) || (user.role === "contratista" && requisicion.solicitante_id !== user._id)) throw new Error("Sin acceso a la requisición");
    const deliveries = await ctx.db.query("notification_deliveries")
      .withIndex("by_recipient_proyecto_channel_status", q => q.eq("recipient_user_id", user._id).eq("proyecto", requisicion.proyecto))
      .collect();
    const now = Date.now();
    for (const delivery of deliveries) {
      if (delivery.channel === "in_app" && delivery.requisicion_id === requisicion._id && !delivery.read_at) {
        await ctx.db.patch(delivery._id, { status: "read", read_at: now });
      }
    }
    await markEntityMentionNotificationsRead(ctx, {
      userId: user._id,
      module: "requisiciones",
      sourceEntityId: String(requisicion._id),
      now,
    });
  },
});

// Mark requisiciones as read for a user in a project
export const markAsRead = mutation({
  args: {
    user_id: v.id("users"),
    proyecto: v.id("desarrollos"),
  },
  handler: async (ctx, args) => {
    const user = await getCurrentUserOrThrow(ctx);
    if (user._id !== args.user_id) throw new Error("Usuario no autorizado");
    const project = await ctx.db.get(args.proyecto);
    if (!project || !canUserAccessDesarrollo(user, project)) throw new Error("Sin acceso al proyecto");
    const now = Date.now();
    // Check if read status exists
    const existing = await ctx.db
      .query("requisicion_read_status")
      .withIndex("by_user_proyecto", (q) => 
        q.eq("user_id", args.user_id).eq("proyecto", args.proyecto)
      )
      .first();
    
    if (existing) {
      // Update existing
      await ctx.db.patch(existing._id, {
        last_read_at: now,
      });
    } else {
      // Create new
      await ctx.db.insert("requisicion_read_status", {
        user_id: args.user_id,
        proyecto: args.proyecto,
        last_read_at: now,
      });
    }

    const unreadDeliveries = (
      await ctx.db
        .query("notification_deliveries")
        .withIndex("by_recipient_proyecto_channel_status", (q) =>
          q
            .eq("recipient_user_id", args.user_id)
            .eq("proyecto", args.proyecto)
            .eq("channel", "in_app")
            .eq("status", "sent")
        )
        .collect()
    ).filter((delivery) => delivery.read_at === undefined);

    await Promise.all(
      unreadDeliveries.map((delivery) =>
        ctx.db.patch(delivery._id, {
          status: delivery.status === "sent" ? "read" : delivery.status,
          read_at: now,
        })
      )
    );

    const unreadMentions = await ctx.db
      .query("mention_notifications")
      .withIndex("by_recipient_project_read", (q) =>
        q
          .eq("recipient_user_id", user._id)
          .eq("proyecto", args.proyecto)
          .eq("read_at", undefined),
      )
      .collect();
    for (const mention of unreadMentions) {
      if (mention.module === "requisiciones") {
        await ctx.db.patch(mention._id, { read_at: now });
      }
    }
  },
});

// Get recent history with requisicion details (for history modal)
export const getRecentWithDetails = query({
  args: {
    proyecto: v.id("desarrollos"),
    limit: v.optional(v.number()),
    user_id: v.optional(v.id("users")),
    user_role: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await getCurrentUserOrThrow(ctx);
    if (args.user_id && args.user_id !== user._id) throw new Error("Usuario no autorizado");
    const project = await ctx.db.get(args.proyecto);
    if (!project || !canUserAccessDesarrollo(user, project)) throw new Error("Sin acceso al proyecto");
    const limit = args.limit ?? 50;
    
    const history = await ctx.db
      .query("requisicion_history")
      .withIndex("by_proyecto_created", (q) => q.eq("proyecto", args.proyecto))
      .order("desc")
      .take(limit * 4); // Get more to account for filtering
    
    const visibleHistory = await filterVisibleHistory(ctx, history, user._id, user.role);
    
    // Limit after filtering
    const limitedHistory = visibleHistory.slice(0, limit);
    const reqIds = Array.from(new Set(limitedHistory.map((h) => h.requisicion_id)));
    const [withDocs, requisiciones] = await Promise.all([
      batchWithDocumentUrls(ctx, limitedHistory),
      mapReadBatches(reqIds, (id): Promise<Doc<"requisiciones"> | null> => ctx.db.get(id)),
    ]);
    const reqById = new Map(
      requisiciones.flatMap((req) => (req ? [[String(req._id), req] as const] : [])),
    );

    return withDocs.map((entry) => {
      const requisicion = reqById.get(String(entry.requisicion_id));
      return {
        ...entry,
        requisicion: requisicion
          ? {
              _id: requisicion._id,
              tipo: requisicion.tipo,
              status: requisicion.status,
              status_entrega: requisicion.status_entrega,
              solicitante_nombre: requisicion.solicitante_nombre,
              fecha_solicitud: requisicion.fecha_solicitud,
            }
          : null,
      };
    });
  },
});
