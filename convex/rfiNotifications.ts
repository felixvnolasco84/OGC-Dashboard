import {
  internalAction,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { mapReadBatches } from "./queryReads";
import {
  canUserAccessDesarrollo,
  withComputedPermissions,
} from "./permissions";
import { canViewRfi } from "./rfiRules";
import {
  createInAppNotifications,
  isActiveNotificationRecipient,
} from "./inAppNotifications";
import {
  getRfiEmailSubject,
  renderRfiEmail,
  RFI_EMAIL_NOTIFICATION_TYPES,
  type RfiEmailNotificationType,
  type RfiEmailTemplateData,
} from "./rfiEmailTemplates";

// New internal functions are absent from generated types until `convex dev` runs once.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const convexInternal = internal as any;

const rfiNotificationTypeValidator = v.union(
  ...RFI_EMAIL_NOTIFICATION_TYPES.map((type) => v.literal(type)),
);

const dispatchArgs = {
  rfiId: v.id("rfis"),
  type: rfiNotificationTypeValidator,
  actorId: v.optional(v.id("users")),
  recipientIds: v.optional(v.array(v.id("users"))),
  detail: v.optional(v.string()),
  occurredAt: v.number(),
  operationKey: v.string(),
};

const DUE_SCAN_BATCH_SIZE = 25;

function normalizedEmail(value: string) {
  return value.trim().toLowerCase();
}

function isValidEmail(value: string) {
  const email = normalizedEmail(value);
  return Boolean(email && !email.endsWith("@pending.invalid"));
}

function rfiCode(
  rfi: Pick<Doc<"rfis">, "prefix" | "number" | "revision_number">,
) {
  const base = `${rfi.prefix}-${String(rfi.number).padStart(3, "0")}`;
  return rfi.revision_number > 0 ? `${base}.R${rfi.revision_number}` : base;
}

function rfiStatusLabel(status: Doc<"rfis">["status"], type: RfiEmailNotificationType) {
  if (type === "overdue") return "Vencida";
  if (type === "due_today") return "Vence hoy";
  if (status === "pending_manager_review") return "En revisión";
  if (status === "closed") return "Cerrada";
  if (status === "draft") return "Borrador";
  return "Abierta";
}

function dateInMexicoCity(timestamp = Date.now()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(timestamp));
  const byType = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${byType.year}-${byType.month}-${byType.day}`;
}

function dayDifference(fromDate: string, toDate: string) {
  const from = Date.parse(`${fromDate}T12:00:00Z`);
  const to = Date.parse(`${toDate}T12:00:00Z`);
  return Math.round((to - from) / 86_400_000);
}

function addDaysIso(isoDate: string, days: number) {
  const targetMs = Date.parse(`${isoDate}T12:00:00Z`) + days * 86_400_000;
  return new Date(targetMs).toISOString().slice(0, 10);
}

function publicRfiUrl(
  appUrl: string,
  projectId: Id<"desarrollos">,
  rfiId: Id<"rfis">,
  type: RfiEmailNotificationType,
) {
  const base = appUrl.replace(/\/$/, "");
  const query =
    type === "response_added" || type === "official_response_selected"
      ? "?tab=responses"
      : "";
  return `${base}/proyecto/${projectId}/rfis/${rfiId}${query}`;
}

async function sendBatchWithResend(args: {
  apiKey: string;
  emails: Array<{
    from: string;
    to: string[];
    subject: string;
    html: string;
    tags?: Array<{ name: string; value: string }>;
  }>;
  idempotencyKey: string;
}) {
  const response = await fetch("https://api.resend.com/emails/batch", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${args.apiKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": args.idempotencyKey,
    },
    body: JSON.stringify(args.emails),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(result?.message || `Resend batch HTTP ${response.status}`);
  }
  return (result?.data || []) as Array<{ id?: string }>;
}

function stableKeyHash(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function defaultAudienceForRfi(rfi: Doc<"rfis">): Id<"users">[] {
  return Array.from(
    new Set([
      rfi.creator_id,
      ...(rfi.rfi_manager_id ? [rfi.rfi_manager_id] : []),
      ...rfi.assignee_ids,
      ...rfi.distribution_user_ids,
    ]),
  );
}

export const prepareRfiEmail = internalQuery({
  args: dispatchArgs,
  handler: async (ctx, args) => {
    const rfi = await ctx.db.get(args.rfiId);
    if (!rfi) return null;
    const project = await ctx.db.get(rfi.proyecto);
    if (!project) return null;

    const actor = args.actorId ? await ctx.db.get(args.actorId) : null;
    const candidateIds = args.recipientIds ?? defaultAudienceForRfi(rfi);
    const uniqueCandidateIds = Array.from(new Set(candidateIds));
    const candidates = await mapReadBatches(
      uniqueCandidateIds,
      (id): Promise<Doc<"users"> | null> => ctx.db.get(id),
    );

    const recipients = candidates
      .filter((candidate): candidate is Doc<"users"> => {
        if (!candidate) return false;
        if (!isActiveNotificationRecipient(candidate)) return false;
        if (!isValidEmail(candidate.email)) return false;
        if (args.actorId && candidate._id === args.actorId) return false;
        const effective = withComputedPermissions(candidate);
        return (
          canUserAccessDesarrollo(effective, project) &&
          canViewRfi(effective, rfi)
        );
      })
      .map((user) => ({
        id: user._id,
        name: user.name?.trim() || user.email,
        email: normalizedEmail(user.email),
      }));

    const recipientsByEmail = new Map(
      recipients.map((recipient) => [recipient.email, recipient]),
    );

    return {
      rfi: {
        id: rfi._id,
        projectId: rfi.proyecto,
        code: rfiCode(rfi),
        subject: rfi.subject,
        question: rfi.question,
        status: rfi.status,
        dueDate: rfi.due_date,
      },
      projectName: project.nombre || "Proyecto",
      actorName: actor?.name?.trim() || actor?.email || "OGC Dashboard",
      recipients: Array.from(recipientsByEmail.values()),
    };
  },
});

export const claimRfiEmailDelivery = internalMutation({
  args: {
    rfiId: v.id("rfis"),
    proyecto: v.id("desarrollos"),
    type: rfiNotificationTypeValidator,
    recipientUserId: v.id("users"),
    recipientEmail: v.string(),
    subject: v.string(),
    dedupeKey: v.string(),
    actorId: v.optional(v.id("users")),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("rfi_email_deliveries")
      .withIndex("by_dedupe_key", (q) => q.eq("dedupe_key", args.dedupeKey))
      .first();
    if (
      existing &&
      (existing.status !== "failed" || existing.attempt_count >= 3)
    ) {
      return null;
    }
    const now = Date.now();
    if (existing) {
      await ctx.db.patch(existing._id, {
        status: "sending",
        error: undefined,
        attempt_count: existing.attempt_count + 1,
        updated_at: now,
      });
      return existing._id;
    }
    return await ctx.db.insert("rfi_email_deliveries", {
      rfi_id: args.rfiId,
      proyecto: args.proyecto,
      type: args.type,
      recipient_user_id: args.recipientUserId,
      recipient_email: args.recipientEmail,
      actor_id: args.actorId,
      subject: args.subject,
      status: "sending",
      dedupe_key: args.dedupeKey,
      attempt_count: 1,
      created_at: now,
      updated_at: now,
    });
  },
});

export const finishRfiEmailDelivery = internalMutation({
  args: {
    deliveryId: v.id("rfi_email_deliveries"),
    status: v.union(v.literal("sent"), v.literal("failed")),
    providerMessageId: v.optional(v.string()),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.deliveryId, {
      status: args.status,
      provider_message_id: args.providerMessageId,
      error: args.error,
      sent_at: args.status === "sent" ? Date.now() : undefined,
      updated_at: Date.now(),
    });
  },
});

export const dispatchRfiEmail = internalAction({
  args: dispatchArgs,
  handler: async (ctx, args) => {
    const resendApiKey = process.env.RESEND_API_KEY;
    const resendFromEmail = process.env.RESEND_FROM_EMAIL;
    const appUrl = process.env.APP_URL || process.env.SITE_URL;
    if (!resendApiKey || !resendFromEmail || !appUrl) {
      throw new Error(
        "RFI email notifications require RESEND_API_KEY, RESEND_FROM_EMAIL and APP_URL",
      );
    }

    const prepared = await ctx.runQuery(
      convexInternal.rfiNotifications.prepareRfiEmail,
      args,
    );
    if (!prepared || prepared.recipients.length === 0) {
      return { sent: 0, failed: 0, skipped: prepared ? 0 : 1 };
    }

    const claimed = (
      await Promise.all(
        prepared.recipients.map(
          async (recipient: {
            id: Id<"users">;
            name: string;
            email: string;
          }) => {
            const templateData: RfiEmailTemplateData = {
              type: args.type,
              recipientName: recipient.name,
              actorName: prepared.actorName,
              projectName: prepared.projectName,
              rfiCode: prepared.rfi.code,
              rfiSubject: prepared.rfi.subject,
              rfiQuestion: prepared.rfi.question,
              statusLabel: rfiStatusLabel(prepared.rfi.status, args.type),
              dueDate: prepared.rfi.dueDate,
              detail: args.detail,
              rfiUrl: publicRfiUrl(
                appUrl,
                prepared.rfi.projectId,
                prepared.rfi.id,
                args.type,
              ),
              logoUrl: `${appUrl.replace(/\/$/, "")}/OGC-LOGO.svg`,
              occurredAt: args.occurredAt,
            };
            const subject = getRfiEmailSubject(templateData);
            const deliveryId: Id<"rfi_email_deliveries"> | null =
              await ctx.runMutation(
                convexInternal.rfiNotifications.claimRfiEmailDelivery,
                {
                  rfiId: args.rfiId,
                  proyecto: prepared.rfi.projectId,
                  type: args.type,
                  recipientUserId: recipient.id,
                  recipientEmail: recipient.email,
                  subject,
                  dedupeKey: `${args.operationKey}:${recipient.id}`,
                  actorId: args.actorId,
                },
              );
            if (!deliveryId) return null;
            return {
              deliveryId,
              recipientId: recipient.id,
              payload: {
                from: resendFromEmail,
                to: [recipient.email],
                subject,
                html: renderRfiEmail(templateData),
                tags: [
                  { name: "module", value: "rfis" },
                  { name: "template", value: args.type },
                  { name: "kind", value: "transactional" },
                ],
              },
            };
          },
        ),
      )
    ).filter((item) => item !== null);

    const skipped = prepared.recipients.length - claimed.length;
    if (claimed.length === 0) {
      return { sent: 0, failed: 0, skipped };
    }

    try {
      const responseItems = await sendBatchWithResend({
        apiKey: resendApiKey,
        emails: claimed.map((item) => item.payload),
        idempotencyKey: `rfi-${stableKeyHash(
          `${args.operationKey}:${claimed.map((item) => item.recipientId).join(",")}`,
        )}`,
      });
      if (responseItems.length !== claimed.length) {
        throw new Error(
          `Resend returned ${responseItems.length} ids for ${claimed.length} RFI emails`,
        );
      }
      await Promise.all(
        claimed.map(async (item, index) => {
          await ctx.runMutation(
            convexInternal.rfiNotifications.finishRfiEmailDelivery,
            {
              deliveryId: item.deliveryId,
              status: "sent",
              providerMessageId: responseItems[index]?.id,
            },
          );
        }),
      );
      return { sent: claimed.length, failed: 0, skipped };
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Unknown RFI email delivery error";
      await Promise.all(
        claimed.map(async (item) => {
          await ctx.runMutation(
            convexInternal.rfiNotifications.finishRfiEmailDelivery,
            {
              deliveryId: item.deliveryId,
              status: "failed",
              error: message,
            },
          );
        }),
      );
      return { sent: 0, failed: claimed.length, skipped };
    }
  },
});

export const getDueRfiCandidates = internalQuery({
  args: { today: v.string() },
  handler: async (ctx, args) => {
    const maxDueDate = addDaysIso(args.today, 3);
    const openRfis = await ctx.db
      .query("rfis")
      .withIndex("by_status_due_date", (q) =>
        q.eq("status", "open").gte("due_date", "0").lte("due_date", maxDueDate),
      )
      .collect();

    return openRfis.flatMap((rfi) => {
      if (!rfi.due_date) return [];
      const recipientIds = Array.from(
        new Set([
          ...(rfi.rfi_manager_id ? [rfi.rfi_manager_id] : []),
          ...rfi.assignee_ids,
        ]),
      );
      if (recipientIds.length === 0) return [];
      const days = dayDifference(args.today, rfi.due_date);
      const type: Extract<
        RfiEmailNotificationType,
        "due_soon" | "due_today" | "overdue"
      > | null =
        days < 0
          ? "overdue"
          : days === 0
            ? "due_today"
            : days <= 3
              ? "due_soon"
              : null;
      return type
        ? [
            {
              rfiId: rfi._id,
              proyecto: rfi.proyecto,
              code: rfiCode(rfi),
              subject: rfi.subject,
              type,
              recipientIds,
              dueDate: rfi.due_date,
            },
          ]
        : [];
    });
  },
});

export const recordDueRfiInAppNotifications = internalMutation({
  args: {
    candidates: v.array(
      v.object({
        rfiId: v.id("rfis"),
        type: v.union(
          v.literal("due_soon"),
          v.literal("due_today"),
          v.literal("overdue"),
        ),
        dueDate: v.string(),
        recipientIds: v.array(v.id("users")),
      }),
    ),
    occurredAt: v.number(),
  },
  handler: async (ctx, args) => {
    let inserted = 0;
    for (const candidate of args.candidates) {
      const rfi = await ctx.db.get(candidate.rfiId);
      if (!rfi || rfi.status !== "open") continue;
      const project = await ctx.db.get(rfi.proyecto);
      if (!project) continue;

      const users = await mapReadBatches(
        Array.from(new Set(candidate.recipientIds)),
        (id): Promise<Doc<"users"> | null> => ctx.db.get(id),
      );
      const eligibleIds = users
        .filter((user): user is Doc<"users"> => {
          if (!user || !isActiveNotificationRecipient(user)) return false;
          const effective = withComputedPermissions(user);
          return (
            canUserAccessDesarrollo(effective, project) &&
            canViewRfi(effective, rfi)
          );
        })
        .map((user) => user._id);
      if (eligibleIds.length === 0) continue;

      const title =
        candidate.type === "overdue"
          ? "RFI vencida"
          : candidate.type === "due_today"
            ? "RFI vence hoy"
            : "RFI próxima a vencer";

      inserted += await createInAppNotifications(ctx, {
        module: "rfis",
        eventType: candidate.type,
        proyecto: rfi.proyecto,
        sourceEntityId: String(rfi._id),
        targetTitle: `${rfiCode(rfi)} · ${rfi.subject}`,
        title,
        excerpt: `Fecha límite: ${candidate.dueDate}`,
        recipientIds: eligibleIds,
        actorName: "OGC Dashboard",
        dedupePrefix: `rfi-due:${candidate.type}:${rfi._id}:${candidate.dueDate}`,
        createdAt: args.occurredAt,
      });
    }
    return inserted;
  },
});

export const scanDueRfiNotifications = internalAction({
  args: {},
  handler: async (ctx) => {
    const today = dateInMexicoCity();
    const candidates: Array<{
      rfiId: Id<"rfis">;
      proyecto: Id<"desarrollos">;
      code: string;
      subject: string;
      type: "due_soon" | "due_today" | "overdue";
      recipientIds: Id<"users">[];
      dueDate: string;
    }> = await ctx.runQuery(convexInternal.rfiNotifications.getDueRfiCandidates, {
      today,
    });
    const scheduledAt = Date.now();
    if (candidates.length > 0) {
      await ctx.runMutation(
        convexInternal.rfiNotifications.recordDueRfiInAppNotifications,
        {
          candidates: candidates.map((candidate) => ({
            rfiId: candidate.rfiId,
            type: candidate.type,
            dueDate: candidate.dueDate,
            recipientIds: candidate.recipientIds,
          })),
          occurredAt: scheduledAt,
        },
      );
    }

    let batches = 0;
    for (
      let offset = 0;
      offset < candidates.length;
      offset += DUE_SCAN_BATCH_SIZE
    ) {
      const chunk = candidates.slice(offset, offset + DUE_SCAN_BATCH_SIZE);
      const delayMs = batches * 1000;
      await Promise.all(
        chunk.map((candidate) =>
          ctx.scheduler.runAfter(
            delayMs,
            convexInternal.rfiNotifications.dispatchRfiEmail,
            {
              rfiId: candidate.rfiId,
              type: candidate.type,
              recipientIds: candidate.recipientIds,
              occurredAt: scheduledAt,
              operationKey: `${candidate.type}:${candidate.rfiId}:${candidate.dueDate}`,
            },
          ),
        ),
      );
      batches += 1;
    }

    return {
      date: today,
      candidates: candidates.length,
      scheduled: candidates.length,
      batches,
      sent: 0,
      failed: 0,
      skipped: 0,
    };
  },
});
