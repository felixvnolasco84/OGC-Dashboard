import { v } from "convex/values";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import {
  canUserAccessDesarrollo,
  getCurrentUserOrThrow,
  hasGlobalAdminAccess,
  withComputedPermissions,
} from "./permissions";
import { canViewRfi } from "./rfiRules";

type AppCtx = QueryCtx | MutationCtx;

export const MAX_MENTIONS_PER_COMMENT = 20;

export const mentionModuleValidator = v.union(
  v.literal("planos"),
  v.literal("tareas"),
  v.literal("rfis"),
  v.literal("bitacora_foto"),
  v.literal("programa_obra"),
  v.literal("requisiciones"),
);

export const mentionInputValidator = v.object({
  user_id: v.id("users"),
  start: v.number(),
  end: v.number(),
  label: v.string(),
});

export const storedMentionValidator = v.object({
  user_id: v.id("users"),
  name: v.string(),
  email: v.string(),
  start: v.optional(v.number()),
  end: v.optional(v.number()),
  label: v.optional(v.string()),
});

export type MentionModule =
  | "planos"
  | "tareas"
  | "rfis"
  | "bitacora_foto"
  | "programa_obra"
  | "requisiciones";

export type MentionInput = {
  user_id: Id<"users">;
  start: number;
  end: number;
  label: string;
};

export type ResolvedMention = {
  user_id: Id<"users">;
  name: string;
  email: string;
  start: number;
  end: number;
  label: string;
};

export type MentionableUser = {
  _id: Id<"users">;
  clerkId: string;
  name: string;
  email: string;
  role: string;
  identity_incomplete: boolean;
};

const MODULE_LABELS: Record<MentionModule, string> = {
  planos: "Planos",
  tareas: "Tareas",
  rfis: "RFIs",
  bitacora_foto: "Bitácora",
  programa_obra: "Programa de Obra",
  requisiciones: "Requisiciones",
};

function isPlaceholderEmail(value: string) {
  return !value || value.endsWith("@pending.invalid");
}

function fallbackNameFromEmail(email: string) {
  const localPart = email.split("@")[0]?.trim();
  if (!localPart) return "Usuario sin perfil";
  return localPart
    .replace(/[._-]+/g, " ")
    .trim()
    .split(/\s+/)
    .map((part) => part.charAt(0).toLocaleUpperCase("es") + part.slice(1))
    .join(" ");
}

export function formatMentionableUser(user: Doc<"users">): MentionableUser {
  const email = user.email.trim().toLocaleLowerCase("es");
  const storedName = user.name.trim();
  const hasPlaceholderName =
    !storedName || storedName === email || storedName.endsWith("@pending.invalid");
  return {
    _id: user._id,
    clerkId: user.clerkId,
    name: hasPlaceholderName ? fallbackNameFromEmail(email) : storedName,
    email: email || "Correo no disponible",
    role: user.role,
    identity_incomplete: hasPlaceholderName || isPlaceholderEmail(email),
  };
}

export function buildMentionExcerpt(text: string): string {
  const trimmed = text.trim();
  return trimmed.length > 180 ? `${trimmed.slice(0, 177)}...` : trimmed;
}

export async function getMentionableProjectUsers(
  ctx: AppCtx,
  proyecto: Id<"desarrollos">,
): Promise<MentionableUser[]> {
  const currentUser = await getCurrentUserOrThrow(ctx);
  const project = await ctx.db.get(proyecto);
  if (!project || !canUserAccessDesarrollo(currentUser, project)) {
    throw new Error("Proyecto no encontrado o sin acceso");
  }
  const users = await ctx.db.query("users").collect();
  return users
    .filter((candidate) => canUserAccessDesarrollo(withComputedPermissions(candidate), project))
    .map(formatMentionableUser)
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
}

export async function getMentionableOrganizationUsers(
  ctx: AppCtx,
  organizationId: string,
): Promise<MentionableUser[]> {
  const currentUser = await getCurrentUserOrThrow(ctx);
  if (!hasGlobalAdminAccess(currentUser) && currentUser.organization_id !== organizationId) {
    throw new Error("Unauthorized: No organization access");
  }
  const users = await ctx.db
    .query("users")
    .withIndex("by_organization", (q) => q.eq("organization_id", organizationId))
    .collect();
  return users
    .map(formatMentionableUser)
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
}

export async function getMentionableRfiUsers(
  ctx: AppCtx,
  rfiId: Id<"rfis">,
): Promise<MentionableUser[]> {
  const currentUser = await getCurrentUserOrThrow(ctx);
  const rfi = await ctx.db.get(rfiId);
  if (!rfi) {
    throw new Error("RFI no encontrada");
  }
  const project = await ctx.db.get(rfi.proyecto);
  if (!project || !canUserAccessDesarrollo(currentUser, project)) {
    throw new Error("Proyecto no encontrado o sin acceso");
  }
  if (!canViewRfi(currentUser, rfi)) {
    throw new Error("No tienes acceso a esta RFI");
  }
  const users = await ctx.db.query("users").collect();
  return users
    .filter((candidate) => {
      const effective = withComputedPermissions(candidate);
      return canUserAccessDesarrollo(effective, project) && canViewRfi(effective, rfi);
    })
    .map(formatMentionableUser)
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
}

export async function getMentionableRequisicionUsers(
  ctx: AppCtx,
  requisicionId: Id<"requisiciones">,
): Promise<MentionableUser[]> {
  const currentUser = await getCurrentUserOrThrow(ctx);
  const requisicion = await ctx.db.get(requisicionId);
  if (!requisicion) {
    throw new Error("Requisición no encontrada");
  }
  const project = await ctx.db.get(requisicion.proyecto);
  if (!project || !canUserAccessDesarrollo(currentUser, project)) {
    throw new Error("Proyecto no encontrado o sin acceso");
  }
  if (
    currentUser.role === "contratista" &&
    requisicion.solicitante_id !== currentUser._id
  ) {
    throw new Error("Sin acceso a la requisición");
  }
  const users = await ctx.db.query("users").collect();
  return users
    .filter((candidate) => {
      const effective = withComputedPermissions(candidate);
      if (!canUserAccessDesarrollo(effective, project)) return false;
      if (
        effective.role === "contratista" &&
        candidate._id !== requisicion.solicitante_id
      ) {
        return false;
      }
      return true;
    })
    .map(formatMentionableUser)
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
}

export function mentionsEqual(
  existing:
    | Array<{
        user_id: Id<"users">;
        start?: number;
        end?: number;
        label?: string;
      }>
    | undefined,
  next: ResolvedMention[],
): boolean {
  const prev = existing ?? [];
  if (prev.length !== next.length) return false;
  return prev.every(
    (item, index) =>
      item.user_id === next[index].user_id &&
      item.start === next[index].start &&
      item.end === next[index].end &&
      item.label === next[index].label,
  );
}

export function resolveMentionsFromUsers(
  mentionableUsers: MentionableUser[],
  rawText: string,
  normalizedText: string,
  requestedMentions: MentionInput[],
  onError?: (message: string) => never,
): ResolvedMention[] {
  const fail = (message: string): never => {
    if (onError) return onError(message);
    throw new Error(message);
  };

  if (requestedMentions.length === 0) return [];

  if (requestedMentions.length > MAX_MENTIONS_PER_COMMENT) {
    fail(`Puedes mencionar hasta ${MAX_MENTIONS_PER_COMMENT} integrantes por comentario`);
  }

  const leadingWhitespace = rawText.length - rawText.trimStart().length;
  const normalizedMentions = requestedMentions
    .map((mention) => ({
      ...mention,
      start: mention.start - leadingWhitespace,
      end: mention.end - leadingWhitespace,
    }))
    .sort((a, b) => a.start - b.start);

  const uniqueMentionedUserIds = new Set<string>();
  let previousMentionEnd = -1;
  for (const mention of normalizedMentions) {
    if (
      !Number.isInteger(mention.start) ||
      !Number.isInteger(mention.end) ||
      mention.start < 0 ||
      mention.end <= mention.start ||
      mention.end > normalizedText.length
    ) {
      fail("La posición de una mención no es válida");
    }
    if (mention.start < previousMentionEnd) {
      fail("Las menciones no pueden superponerse");
    }
    if (normalizedText.slice(mention.start, mention.end) !== mention.label) {
      fail("El texto de una mención fue modificado");
    }
    if (uniqueMentionedUserIds.has(mention.user_id)) {
      fail("No puedes mencionar dos veces al mismo integrante");
    }
    uniqueMentionedUserIds.add(mention.user_id);
    previousMentionEnd = mention.end;
  }

  const mentionableUsersById = new Map(
    mentionableUsers.map((user) => [user._id, user]),
  );

  return normalizedMentions.map((mention) => {
    const mentionedUser = mentionableUsersById.get(mention.user_id);
    if (!mentionedUser) {
      return fail("Solo puedes mencionar integrantes con acceso al proyecto");
    }

    const normalizedLabel = mention.label.toLocaleLowerCase("es");
    const validLabels = [mentionedUser.name, mentionedUser.email]
      .map((value) => value.trim())
      .filter(Boolean)
      .map((value) => `@${value}`.toLocaleLowerCase("es"));
    const labelName = mention.label.startsWith("@")
      ? mention.label.slice(1).trim()
      : "";
    const canUseIdentityFallback =
      mentionedUser.identity_incomplete &&
      Boolean(labelName) &&
      labelName.length <= 160 &&
      !/[\r\n]/.test(labelName);
    if (!validLabels.includes(normalizedLabel) && !canUseIdentityFallback) {
      fail(`La etiqueta de ${mentionedUser.name} ya no coincide con su perfil`);
    }

    return {
      user_id: mentionedUser._id,
      name: validLabels.includes(normalizedLabel)
        ? mentionedUser.name
        : labelName,
      email: mentionedUser.email,
      start: mention.start,
      end: mention.end,
      label: mention.label,
    };
  });
}

export async function createMentionNotifications(
  ctx: MutationCtx,
  args: {
    module: MentionModule;
    proyecto?: Id<"desarrollos">;
    organization_id?: string;
    sourceEntityId: string;
    sourceCommentId: string;
    sourceSubId?: string;
    targetTitle: string;
    actor: Pick<Doc<"users">, "_id" | "name" | "email">;
    text: string;
    mentions: Array<{ user_id: Id<"users"> }>;
    createdAt: number;
  },
) {
  if (args.mentions.length === 0) return;
  const excerpt = buildMentionExcerpt(args.text);
  const actorName = args.actor.name.trim() || args.actor.email;
  const seenRecipients = new Set<string>();
  for (const mentionedUser of args.mentions) {
    if (mentionedUser.user_id === args.actor._id) continue;
    const recipientKey = String(mentionedUser.user_id);
    if (seenRecipients.has(recipientKey)) continue;
    seenRecipients.add(recipientKey);
    await ctx.db.insert("mention_notifications", {
      module: args.module,
      proyecto: args.proyecto,
      organization_id: args.organization_id,
      source_entity_id: args.sourceEntityId,
      source_comment_id: args.sourceCommentId,
      source_sub_id: args.sourceSubId,
      target_title: args.targetTitle,
      recipient_user_id: mentionedUser.user_id,
      actor_id: args.actor._id,
      actor_name: actorName,
      comment_excerpt: excerpt,
      created_at: args.createdAt,
    });
  }
}

export async function syncMentionNotificationsOnEdit(
  ctx: MutationCtx,
  args: {
    module: MentionModule;
    proyecto?: Id<"desarrollos">;
    organization_id?: string;
    sourceEntityId: string;
    sourceCommentId: string;
    sourceSubId?: string;
    targetTitle: string;
    actor: Pick<Doc<"users">, "_id" | "name" | "email">;
    text: string;
    mentions: Array<{ user_id: Id<"users"> }>;
    updatedAt: number;
  },
) {
  const existing = await ctx.db
    .query("mention_notifications")
    .withIndex("by_source_comment", (q) =>
      q.eq("module", args.module).eq("source_comment_id", args.sourceCommentId),
    )
    .collect();

  const desiredRecipientIds = new Set(
    args.mentions
      .filter((mention) => mention.user_id !== args.actor._id)
      .map((mention) => String(mention.user_id)),
  );
  const excerpt = buildMentionExcerpt(args.text);
  const keptRecipients = new Set<string>();

  for (const notification of existing) {
    const recipientKey = String(notification.recipient_user_id);
    if (!desiredRecipientIds.has(recipientKey) || keptRecipients.has(recipientKey)) {
      await ctx.db.delete(notification._id);
      continue;
    }
    keptRecipients.add(recipientKey);
    if (
      notification.comment_excerpt !== excerpt ||
      notification.target_title !== args.targetTitle
    ) {
      await ctx.db.patch(notification._id, {
        comment_excerpt: excerpt,
        target_title: args.targetTitle,
      });
    }
  }

  const newMentions = args.mentions.filter(
    (mention) =>
      mention.user_id !== args.actor._id &&
      !keptRecipients.has(String(mention.user_id)),
  );

  if (newMentions.length > 0) {
    await createMentionNotifications(ctx, {
      module: args.module,
      proyecto: args.proyecto,
      organization_id: args.organization_id,
      sourceEntityId: args.sourceEntityId,
      sourceCommentId: args.sourceCommentId,
      sourceSubId: args.sourceSubId,
      targetTitle: args.targetTitle,
      actor: args.actor,
      text: args.text,
      mentions: newMentions,
      createdAt: args.updatedAt,
    });
  }
}

export async function removeMentionNotificationsByComment(
  ctx: MutationCtx,
  module: MentionModule,
  sourceCommentId: string,
) {
  const existing = await ctx.db
    .query("mention_notifications")
    .withIndex("by_source_comment", (q) =>
      q.eq("module", module).eq("source_comment_id", sourceCommentId),
    )
    .collect();
  for (const notification of existing) {
    await ctx.db.delete(notification._id);
  }
}

export async function removeMentionNotificationsByEntity(
  ctx: MutationCtx,
  module: MentionModule,
  sourceEntityId: string,
) {
  const existing = await ctx.db
    .query("mention_notifications")
    .withIndex("by_source_entity", (q) =>
      q.eq("module", module).eq("source_entity_id", sourceEntityId),
    )
    .collect();
  for (const notification of existing) {
    await ctx.db.delete(notification._id);
  }
}

export async function removePlanoAnnotationMentionNotifications(
  ctx: MutationCtx,
  planoId: Id<"planos">,
  annotationId: Id<"plano_anotaciones">,
) {
  const existing = await ctx.db
    .query("mention_notifications")
    .withIndex("by_source_entity", (q) =>
      q.eq("module", "planos").eq("source_entity_id", String(planoId)),
    )
    .collect();
  const targetId = String(annotationId);
  for (const notification of existing) {
    if (
      notification.source_comment_id === targetId ||
      notification.source_sub_id === targetId
    ) {
      await ctx.db.delete(notification._id);
    }
  }
}

export async function markEntityMentionNotificationsRead(
  ctx: MutationCtx,
  args: {
    userId: Id<"users">;
    module: MentionModule;
    sourceEntityId: string;
    now?: number;
  },
) {
  const now = args.now ?? Date.now();
  const unifiedRows = await ctx.db
    .query("mention_notifications")
    .withIndex("by_source_entity", (q) =>
      q.eq("module", args.module).eq("source_entity_id", args.sourceEntityId),
    )
    .collect();

  let updated = 0;
  for (const row of unifiedRows) {
    if (row.recipient_user_id === args.userId && !row.read_at) {
      await ctx.db.patch(row._id, { read_at: now });
      updated += 1;
    }
  }

  if (args.module === "planos") {
    const planoId = ctx.db.normalizeId("planos", args.sourceEntityId);
    if (planoId) {
      const legacyRows = await ctx.db
        .query("plano_mention_notifications")
        .withIndex("by_plano", (q) => q.eq("plano_id", planoId))
        .collect();
      for (const row of legacyRows) {
        if (row.recipient_user_id === args.userId && !row.read_at) {
          await ctx.db.patch(row._id, { read_at: now });
          updated += 1;
        }
      }
    }
  }

  return updated;
}

export type VisibilityCache = {
  projects: Map<string, Doc<"desarrollos"> | null>;
  rfis: Map<string, Doc<"rfis"> | null>;
  requisiciones: Map<string, Doc<"requisiciones"> | null>;
};

export function createVisibilityCache(): VisibilityCache {
  return {
    projects: new Map(),
    rfis: new Map(),
    requisiciones: new Map(),
  };
}

export async function getCachedProject(
  ctx: AppCtx,
  cache: VisibilityCache,
  projectId: Id<"desarrollos">,
) {
  const key = String(projectId);
  if (!cache.projects.has(key)) {
    cache.projects.set(key, await ctx.db.get(projectId));
  }
  return cache.projects.get(key) ?? null;
}

export async function canSeeProjectCached(
  ctx: AppCtx,
  cache: VisibilityCache,
  user: Doc<"users">,
  projectId: Id<"desarrollos">,
) {
  const project = await getCachedProject(ctx, cache, projectId);
  return Boolean(project && canUserAccessDesarrollo(user, project));
}

export async function canSeeUnifiedNotification(
  ctx: AppCtx,
  cache: VisibilityCache,
  user: Doc<"users">,
  notification: Doc<"mention_notifications">,
) {
  if (notification.proyecto) {
    const canProject = await canSeeProjectCached(ctx, cache, user, notification.proyecto);
    if (!canProject) return false;
  } else if (
    !hasGlobalAdminAccess(user) &&
    (!notification.organization_id || user.organization_id !== notification.organization_id)
  ) {
    return false;
  }

  if (notification.module === "rfis") {
    const key = notification.source_entity_id;
    if (!cache.rfis.has(key)) {
      const rfiId = ctx.db.normalizeId("rfis", key);
      cache.rfis.set(key, rfiId ? await ctx.db.get(rfiId) : null);
    }
    const rfi = cache.rfis.get(key);
    if (!rfi || !canViewRfi(user, rfi)) return false;
  }

  if (notification.module === "requisiciones" && user.role === "contratista") {
    const key = notification.source_entity_id;
    if (!cache.requisiciones.has(key)) {
      const reqId = ctx.db.normalizeId("requisiciones", key);
      cache.requisiciones.set(key, reqId ? await ctx.db.get(reqId) : null);
    }
    const req = cache.requisiciones.get(key);
    if (!req || req.solicitante_id !== user._id) return false;
  }

  return true;
}

export function buildTargetUrl(notification: Doc<"mention_notifications">): string {
  switch (notification.module) {
    case "planos":
      return `/proyecto/${notification.proyecto}/planos/${notification.source_entity_id}${
        notification.source_sub_id
          ? `?annotation=${notification.source_sub_id}`
          : "?tab=comments"
      }`;
    case "tareas":
      return notification.proyecto
        ? `/proyecto/${notification.proyecto}/tareas?tarea=${notification.source_entity_id}`
        : `/tareas?tarea=${notification.source_entity_id}`;
    case "rfis":
      return `/proyecto/${notification.proyecto}/rfis/${notification.source_entity_id}?tab=responses`;
    case "bitacora_foto":
      return `/proyecto/${notification.proyecto}/bitacora?photo=${notification.source_entity_id}`;
    case "programa_obra":
      return `/proyecto/${notification.proyecto}/programa?commentType=${encodeURIComponent(
        notification.source_sub_id || "partida",
      )}&commentParent=${encodeURIComponent(notification.source_entity_id)}`;
    case "requisiciones":
      return `/proyecto/${notification.proyecto}/requisiciones?requisicion=${notification.source_entity_id}`;
  }
}

export const getMentionableUsers = query({
  args: {
    proyecto: v.optional(v.id("desarrollos")),
    organization_id: v.optional(v.string()),
    rfi_id: v.optional(v.id("rfis")),
    requisicion_id: v.optional(v.id("requisiciones")),
  },
  handler: async (ctx, args) => {
    if (args.rfi_id) {
      return getMentionableRfiUsers(ctx, args.rfi_id);
    }
    if (args.requisicion_id) {
      return getMentionableRequisicionUsers(ctx, args.requisicion_id);
    }
    if (args.proyecto) {
      return getMentionableProjectUsers(ctx, args.proyecto);
    }
    if (args.organization_id) {
      return getMentionableOrganizationUsers(ctx, args.organization_id);
    }
    await getCurrentUserOrThrow(ctx);
    return [];
  },
});

export const getNotifications = query({
  args: {
    proyecto: v.optional(v.id("desarrollos")),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await getCurrentUserOrThrow(ctx);
    if (args.proyecto) {
      const project = await ctx.db.get(args.proyecto);
      if (!project || !canUserAccessDesarrollo(user, project)) {
        throw new Error("Proyecto no encontrado o sin acceso");
      }
    }

    const limit = Math.min(Math.max(args.limit ?? 60, 1), 100);
    const scanLimit = args.proyecto ? limit : 200;

    const [unifiedCandidates, legacyPlanoCandidates] = await Promise.all([
      args.proyecto
        ? ctx.db
            .query("mention_notifications")
            .withIndex("by_recipient_project", (q) =>
              q.eq("recipient_user_id", user._id).eq("proyecto", args.proyecto!),
            )
            .order("desc")
            .take(scanLimit)
        : ctx.db
            .query("mention_notifications")
            .withIndex("by_recipient", (q) => q.eq("recipient_user_id", user._id))
            .order("desc")
            .take(scanLimit),
      args.proyecto
        ? ctx.db
            .query("plano_mention_notifications")
            .withIndex("by_recipient_project", (q) =>
              q.eq("recipient_user_id", user._id).eq("proyecto", args.proyecto!),
            )
            .order("desc")
            .take(scanLimit)
        : ctx.db
            .query("plano_mention_notifications")
            .withIndex("by_recipient", (q) => q.eq("recipient_user_id", user._id))
            .order("desc")
            .take(scanLimit),
    ]);

    const cache = createVisibilityCache();
    const visibleUnified: Doc<"mention_notifications">[] = [];
    for (const candidate of unifiedCandidates) {
      if (await canSeeUnifiedNotification(ctx, cache, user, candidate)) {
        visibleUnified.push(candidate);
      }
    }

    const visibleLegacy: Doc<"plano_mention_notifications">[] = [];
    for (const candidate of legacyPlanoCandidates) {
      if (args.proyecto || (await canSeeProjectCached(ctx, cache, user, candidate.proyecto))) {
        visibleLegacy.push(candidate);
      }
    }

    const [hydratedUnified, hydratedLegacy] = await Promise.all([
      Promise.all(
        visibleUnified.map(async (notification) => {
          const project = notification.proyecto
            ? await getCachedProject(ctx, cache, notification.proyecto)
            : null;
          let targetTitle = notification.target_title;
          let contextLabel: string | undefined;

          if (notification.module === "planos") {
            const planoId = ctx.db.normalizeId("planos", notification.source_entity_id);
            const annotationId = notification.source_sub_id
              ? ctx.db.normalizeId("plano_anotaciones", notification.source_sub_id)
              : null;
            const [plano, annotation] = await Promise.all([
              planoId ? ctx.db.get(planoId) : Promise.resolve(null),
              annotationId ? ctx.db.get(annotationId) : Promise.resolve(null),
            ]);
            if (plano?.titulo) targetTitle = plano.titulo;
            if (annotation?.pagina) contextLabel = `Página ${annotation.pagina}`;
          } else if (notification.module === "programa_obra") {
            contextLabel =
              notification.source_sub_id === "familia" ? "Familia" : "Partida";
          } else if (notification.module === "bitacora_foto") {
            contextLabel = "Fotografía";
          }

          return {
            _id: String(notification._id),
            source_table: "mention_notifications" as const,
            module: notification.module,
            module_label: MODULE_LABELS[notification.module],
            proyecto: notification.proyecto,
            proyecto_nombre: project?.nombre,
            target_title: targetTitle,
            context_label: contextLabel,
            target_url: buildTargetUrl(notification),
            actor_id: notification.actor_id,
            actor_name: notification.actor_name,
            comment_excerpt: notification.comment_excerpt,
            created_at: notification.created_at,
            read_at: notification.read_at,
            is_unread: !notification.read_at,
          };
        }),
      ),
      Promise.all(
        visibleLegacy.map(async (notification) => {
          const planoId = notification.plano_id;
          const [plano, annotation, project] = await Promise.all([
            ctx.db.get(planoId),
            notification.anotacion_id
              ? ctx.db.get(notification.anotacion_id)
              : Promise.resolve(null),
            getCachedProject(ctx, cache, notification.proyecto),
          ]);
          return {
            _id: String(notification._id),
            source_table: "plano_mention_notifications" as const,
            module: "planos" as const,
            module_label: MODULE_LABELS.planos,
            proyecto: notification.proyecto,
            proyecto_nombre: project?.nombre || "Proyecto no disponible",
            target_title: plano?.titulo || "Plano no disponible",
            context_label: annotation?.pagina
              ? `Página ${annotation.pagina}`
              : undefined,
            target_url: `/proyecto/${notification.proyecto}/planos/${notification.plano_id}${
              notification.anotacion_id
                ? `?annotation=${notification.anotacion_id}`
                : "?tab=comments"
            }`,
            actor_id: notification.actor_id,
            actor_name: notification.actor_name,
            comment_excerpt: notification.comment_excerpt,
            created_at: notification.created_at,
            read_at: notification.read_at,
            is_unread: !notification.read_at,
          };
        }),
      ),
    ]);

    return [...hydratedUnified, ...hydratedLegacy]
      .sort((a, b) => b.created_at - a.created_at)
      .slice(0, limit);
  },
});

export const getUnreadCount = query({
  args: { proyecto: v.optional(v.id("desarrollos")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUserOrThrow(ctx);
    if (args.proyecto) {
      const project = await ctx.db.get(args.proyecto);
      if (!project || !canUserAccessDesarrollo(user, project)) {
        throw new Error("Proyecto no encontrado o sin acceso");
      }
    }

    const scanLimit = args.proyecto ? 100 : 200;
    const [unifiedCandidates, legacyCandidates] = await Promise.all([
      args.proyecto
        ? ctx.db
            .query("mention_notifications")
            .withIndex("by_recipient_project_read", (q) =>
              q
                .eq("recipient_user_id", user._id)
                .eq("proyecto", args.proyecto!)
                .eq("read_at", undefined),
            )
            .take(scanLimit)
        : ctx.db
            .query("mention_notifications")
            .withIndex("by_recipient_read", (q) =>
              q.eq("recipient_user_id", user._id).eq("read_at", undefined),
            )
            .take(scanLimit),
      args.proyecto
        ? ctx.db
            .query("plano_mention_notifications")
            .withIndex("by_recipient_project_read", (q) =>
              q
                .eq("recipient_user_id", user._id)
                .eq("proyecto", args.proyecto!)
                .eq("read_at", undefined),
            )
            .take(scanLimit)
        : ctx.db
            .query("plano_mention_notifications")
            .withIndex("by_recipient_read", (q) =>
              q.eq("recipient_user_id", user._id).eq("read_at", undefined),
            )
            .take(scanLimit),
    ]);

    const cache = createVisibilityCache();
    let count = 0;
    for (const candidate of unifiedCandidates) {
      if (await canSeeUnifiedNotification(ctx, cache, user, candidate)) {
        count += 1;
        if (count >= 100) return 100;
      }
    }
    for (const candidate of legacyCandidates) {
      if (args.proyecto || (await canSeeProjectCached(ctx, cache, user, candidate.proyecto))) {
        count += 1;
        if (count >= 100) return 100;
      }
    }
    return count;
  },
});

export const markRead = mutation({
  args: {
    proyecto: v.optional(v.id("desarrollos")),
    notification_ids: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const user = await getCurrentUserOrThrow(ctx);
    if (args.proyecto) {
      const project = await ctx.db.get(args.proyecto);
      if (!project || !canUserAccessDesarrollo(user, project)) {
        throw new Error("Proyecto no encontrado o sin acceso");
      }
    }
    if ((args.notification_ids?.length || 0) > 100) {
      throw new Error("Solo se pueden actualizar 100 notificaciones por lote");
    }

    const now = Date.now();
    const cache = createVisibilityCache();

    if (args.notification_ids) {
      let updated = 0;
      for (const rawId of args.notification_ids) {
        const unifiedId = ctx.db.normalizeId("mention_notifications", rawId);
        if (unifiedId) {
          const item = await ctx.db.get(unifiedId);
          if (
            item &&
            item.recipient_user_id === user._id &&
            (!args.proyecto || item.proyecto === args.proyecto) &&
            (await canSeeUnifiedNotification(ctx, cache, user, item)) &&
            !item.read_at
          ) {
            await ctx.db.patch(item._id, { read_at: now });
            updated += 1;
          }
          continue;
        }
        const legacyId = ctx.db.normalizeId("plano_mention_notifications", rawId);
        if (legacyId) {
          const item = await ctx.db.get(legacyId);
          if (
            item &&
            item.recipient_user_id === user._id &&
            (!args.proyecto || item.proyecto === args.proyecto) &&
            (args.proyecto || (await canSeeProjectCached(ctx, cache, user, item.proyecto))) &&
            !item.read_at
          ) {
            await ctx.db.patch(item._id, { read_at: now });
            updated += 1;
          }
        }
      }
      return { success: true, updated, has_more: false };
    }

    const scanLimit = args.proyecto ? 100 : 200;
    const [unifiedCandidates, legacyCandidates] = await Promise.all([
      args.proyecto
        ? ctx.db
            .query("mention_notifications")
            .withIndex("by_recipient_project_read", (q) =>
              q
                .eq("recipient_user_id", user._id)
                .eq("proyecto", args.proyecto!)
                .eq("read_at", undefined),
            )
            .take(scanLimit)
        : ctx.db
            .query("mention_notifications")
            .withIndex("by_recipient_read", (q) =>
              q.eq("recipient_user_id", user._id).eq("read_at", undefined),
            )
            .take(scanLimit),
      args.proyecto
        ? ctx.db
            .query("plano_mention_notifications")
            .withIndex("by_recipient_project_read", (q) =>
              q
                .eq("recipient_user_id", user._id)
                .eq("proyecto", args.proyecto!)
                .eq("read_at", undefined),
            )
            .take(scanLimit)
        : ctx.db
            .query("plano_mention_notifications")
            .withIndex("by_recipient_read", (q) =>
              q.eq("recipient_user_id", user._id).eq("read_at", undefined),
            )
            .take(scanLimit),
    ]);

    type PendingPatch =
      | { kind: "unified"; doc: Doc<"mention_notifications"> }
      | { kind: "legacy"; doc: Doc<"plano_mention_notifications"> };

    const pending: PendingPatch[] = [];
    for (const item of unifiedCandidates) {
      if (await canSeeUnifiedNotification(ctx, cache, user, item)) {
        pending.push({ kind: "unified", doc: item });
      }
    }
    for (const item of legacyCandidates) {
      if (args.proyecto || (await canSeeProjectCached(ctx, cache, user, item.proyecto))) {
        pending.push({ kind: "legacy", doc: item });
      }
    }

    pending.sort((a, b) => b.doc.created_at - a.doc.created_at);
    const batch = pending.slice(0, 100);
    for (const entry of batch) {
      if (!entry.doc.read_at) {
        await ctx.db.patch(entry.doc._id, { read_at: now });
      }
    }

    return {
      success: true,
      updated: batch.length,
      has_more: pending.length > 100,
    };
  },
});
