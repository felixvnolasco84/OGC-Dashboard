import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { mapReadBatches } from "./queryReads";

export type InAppModule = "rfis" | "planos";

export function isActiveNotificationRecipient(
  user: Pick<Doc<"users">, "clerkId" | "invitation_status"> | null | undefined,
): boolean {
  return Boolean(
    user &&
      user.invitation_status !== "pending" && user.invitation_status !== "revoked" &&
      !user.clerkId.startsWith("pending:"),
  );
}

export async function createInAppNotifications(
  ctx: MutationCtx,
  args: {
    module: InAppModule;
    eventType: string;
    proyecto: Id<"desarrollos">;
    sourceEntityId: string;
    sourceItemId?: string;
    sourceSubId?: string;
    targetTitle: string;
    title: string;
    excerpt?: string;
    recipientIds: Id<"users">[];
    actorId?: Id<"users">;
    actorName: string;
    excludeUserIds?: Id<"users">[];
    dedupePrefix?: string;
    createdAt: number;
  },
) {
  const excluded = new Set<string>(
    [
      ...(args.actorId ? [args.actorId] : []),
      ...(args.excludeUserIds ?? []),
    ].map(String),
  );
  const uniqueRecipientIds = Array.from(
    new Set(args.recipientIds.filter((id) => !excluded.has(String(id)))),
  );
  if (uniqueRecipientIds.length === 0) return 0;

  const recipients = await mapReadBatches(
    uniqueRecipientIds,
    (id): Promise<Doc<"users"> | null> => ctx.db.get(id),
  );
  const activeRecipients = recipients.filter(
    (user): user is Doc<"users"> =>
      user !== null && isActiveNotificationRecipient(user),
  );
  if (activeRecipients.length === 0) return 0;

  let inserted = 0;
  for (const recipient of activeRecipients) {
    const dedupeKey = args.dedupePrefix
      ? `${args.dedupePrefix}:${recipient._id}`
      : undefined;
    if (dedupeKey) {
      const existing = await ctx.db
        .query("in_app_notifications")
        .withIndex("by_dedupe_key", (q) => q.eq("dedupe_key", dedupeKey))
        .first();
      if (existing) continue;
    }
    await ctx.db.insert("in_app_notifications", {
      module: args.module,
      event_type: args.eventType,
      proyecto: args.proyecto,
      source_entity_id: args.sourceEntityId,
      source_item_id: args.sourceItemId,
      source_sub_id: args.sourceSubId,
      target_title: args.targetTitle,
      title: args.title,
      excerpt: args.excerpt,
      recipient_user_id: recipient._id,
      actor_id: args.actorId,
      actor_name: args.actorName,
      dedupe_key: dedupeKey,
      created_at: args.createdAt,
    });
    inserted += 1;
  }
  return inserted;
}

export async function markEntityInAppNotificationsRead(
  ctx: MutationCtx,
  args: {
    userId: Id<"users">;
    module: InAppModule;
    sourceEntityId: string;
    now?: number;
  },
) {
  const now = args.now ?? Date.now();
  const rows = await ctx.db
    .query("in_app_notifications")
    .withIndex("by_recipient_entity", (q) =>
      q
        .eq("recipient_user_id", args.userId)
        .eq("module", args.module)
        .eq("source_entity_id", args.sourceEntityId),
    )
    .collect();

  let updated = 0;
  for (const row of rows) {
    if (!row.read_at) {
      await ctx.db.patch(row._id, { read_at: now });
      updated += 1;
    }
  }
  return updated;
}

export async function removeInAppNotificationsByEntity(
  ctx: MutationCtx,
  module: InAppModule,
  sourceEntityId: string,
) {
  const rows = await ctx.db
    .query("in_app_notifications")
    .withIndex("by_source_entity", (q) =>
      q.eq("module", module).eq("source_entity_id", sourceEntityId),
    )
    .collect();
  for (const row of rows) {
    await ctx.db.delete(row._id);
  }
}

export async function removeInAppNotificationsByItem(
  ctx: MutationCtx,
  module: InAppModule,
  sourceEntityId: string,
  sourceItemId: string,
  matchSubId = false,
) {
  const rows = await ctx.db
    .query("in_app_notifications")
    .withIndex("by_source_entity", (q) =>
      q.eq("module", module).eq("source_entity_id", sourceEntityId),
    )
    .collect();
  for (const row of rows) {
    if (
      row.source_item_id === sourceItemId ||
      (matchSubId && row.source_sub_id === sourceItemId)
    ) {
      await ctx.db.delete(row._id);
    }
  }
}
