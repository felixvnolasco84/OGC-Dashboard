import { v } from "convex/values";
import { internal } from "./_generated/api";
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./workspaceServer";
import type { Doc, Id } from "./_generated/dataModel";
import {
  canUserAccessDesarrollo,
  getCurrentUserOrThrow,
  withComputedPermissions,
} from "./permissions";
import { mapReadBatches } from "./queryReads";
import { deleteStorageIfUnreferenced } from "./documentos";
import { diffFields, recordEntityHistory } from "./changeHistory";
import { commentOperation } from "./commentOperations";
import {
  assertCommentRevision,
  commentError,
  commentText,
} from "./commentRules";
import {
  buildMentionExcerpt,
  createMentionNotifications as createUnifiedMentionNotifications,
  getMentionableProjectUsers,
  mentionInputValidator,
  mentionsEqual,
  removeMentionNotificationsByComment,
  removeMentionNotificationsByEntity,
  removePlanoAnnotationMentionNotifications,
  resolveMentionsFromUsers,
  syncMentionNotificationsOnEdit,
  type MentionInput,
  type ResolvedMention,
} from "./mentions";
import {
  createInAppNotifications,
  isActiveNotificationRecipient,
  removeInAppNotificationsByEntity,
  removeInAppNotificationsByItem,
} from "./inAppNotifications";

const MAX_FILE_SIZE = 50 * 1024 * 1024;
const ALLOWED_FILE_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
]);
const ALLOWED_ANNOTATION_COLORS = new Set([
  "#EFA3E7",
  "#DC2626",
  "#2563EB",
  "#D97706",
  "#16A34A",
  "#7C3AED",
  "#0891B2",
]);

function optionalAnnotationColor(value: string | undefined) {
  if (value === undefined) return undefined;
  const normalized = value.trim().toUpperCase();
  if (!normalized) return undefined;
  if (!ALLOWED_ANNOTATION_COLORS.has(normalized)) {
    throw new Error("El color de anotación no es válido");
  }
  return normalized;
}

type AppCtx = QueryCtx | MutationCtx;

async function ensureProjectAccess(
  ctx: AppCtx,
  proyecto: Id<"desarrollos">,
) {
  const user = await getCurrentUserOrThrow(ctx);
  const project = await ctx.db.get(proyecto);
  if (!project || !canUserAccessDesarrollo(user, project)) {
    throw new Error("Proyecto no encontrado o sin acceso");
  }
  return { user, project };
}

async function ensureProjectWriteAccess(
  ctx: MutationCtx,
  proyecto: Id<"desarrollos">,
) {
  const access = await ensureProjectAccess(ctx, proyecto);
  if (access.user.role === "viewer") {
    throw new Error("Unauthorized: Viewer role is read-only");
  }
  return access;
}

async function getPlanOrThrow(ctx: AppCtx, planoId: Id<"planos">) {
  const plano = await ctx.db.get(planoId);
  if (!plano) throw new Error("Plano no encontrado");
  await ensureProjectAccess(ctx, plano.proyecto);
  if (plano.deleting_at) throw new Error("El plano se está eliminando");
  return plano;
}

async function getWritablePlanOrThrow(
  ctx: MutationCtx,
  planoId: Id<"planos">,
) {
  const plano = await getPlanOrThrow(ctx, planoId);
  await ensureProjectWriteAccess(ctx, plano.proyecto);
  return plano;
}

function canManageRecord(user: Doc<"users">, ownerId: Id<"users">) {
  return user.role === "admin" || user._id === ownerId;
}

async function getWritablePlanForComment(
  ctx: MutationCtx,
  planoId: Id<"planos">,
) {
  const user = await getCurrentUserOrThrow(ctx);
  if (user.role === "viewer") {
    commentError(
      "FORBIDDEN",
      "No tienes permiso para publicar o modificar comentarios.",
    );
  }
  const plano = await ctx.db.get(planoId);
  if (!plano || plano.deleting_at) {
    commentError("DESTINATION", "El plano ya no está disponible.");
  }
  const project = await ctx.db.get(plano.proyecto);
  if (!project || !canUserAccessDesarrollo(user, project)) {
    commentError(
      "DESTINATION",
      "El plano ya no está disponible o perdiste el acceso.",
    );
  }
  return { user, plano };
}

function requiredText(value: string, label: string, maxLength: number) {
  const normalized = value.trim();
  if (!normalized) throw new Error(`${label} es obligatorio`);
  if (normalized.length > maxLength) {
    throw new Error(`${label} no puede exceder ${maxLength} caracteres`);
  }
  return normalized;
}

function optionalText(value: string | undefined, maxLength: number) {
  const normalized = value?.trim();
  if (!normalized) return undefined;
  if (normalized.length > maxLength) {
    throw new Error(`El valor no puede exceder ${maxLength} caracteres`);
  }
  return normalized;
}

function optionalRelativePath(value: string | undefined) {
  const normalized = value?.trim().replace(/\\/g, "/");
  if (!normalized) return undefined;
  if (normalized.length > 500) {
    throw new Error("La ruta relativa no puede exceder 500 caracteres");
  }
  const segments = normalized.split("/");
  if (
    normalized.startsWith("/") ||
    segments.some((segment) => !segment || segment === "." || segment === "..")
  ) {
    throw new Error("La ruta relativa del plano no es válida");
  }
  return normalized;
}

function normalizeFolderName(value: string) {
  return value.trim().toLocaleLowerCase("es");
}

function normalizedCoordinate(value: number | undefined, field: string) {
  if (value === undefined || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error(`${field} debe estar entre 0 y 1`);
  }
  return value;
}

async function resolveMentions(
  ctx: AppCtx,
  proyecto: Id<"desarrollos">,
  rawText: string,
  normalizedText: string,
  requestedMentions: MentionInput[],
) {
  if (requestedMentions.length === 0) return [];
  const mentionableUsers = await getMentionableProjectUsers(ctx, proyecto);
  return resolveMentionsFromUsers(
    mentionableUsers,
    rawText,
    normalizedText,
    requestedMentions,
  );
}

async function adjustPlanCounters(
  ctx: MutationCtx,
  planId: Id<"planos">,
  deltas: {
    annotations?: number;
    openAnnotations?: number;
    comments?: number;
  },
) {
  const plan = await ctx.db.get(planId);
  if (!plan) return;
  const patch: {
    annotation_count?: number;
    open_annotation_count?: number;
    comment_count?: number;
  } = {};
  if (deltas.annotations && typeof plan.annotation_count === "number") {
    patch.annotation_count = Math.max(0, plan.annotation_count + deltas.annotations);
  }
  if (deltas.openAnnotations && typeof plan.open_annotation_count === "number") {
    patch.open_annotation_count = Math.max(
      0,
      plan.open_annotation_count + deltas.openAnnotations,
    );
  }
  if (deltas.comments && typeof plan.comment_count === "number") {
    patch.comment_count = Math.max(0, plan.comment_count + deltas.comments);
  }
  if (Object.keys(patch).length > 0) await ctx.db.patch(planId, patch);
}

async function removeCommentNotifications(
  ctx: MutationCtx,
  planoId: Id<"planos">,
  commentId: Id<"plano_comentarios">,
) {
  const notifications = await ctx.db
    .query("plano_mention_notifications")
    .withIndex("by_comment", (q) => q.eq("comentario_id", commentId))
    .collect();
  for (const notification of notifications) await ctx.db.delete(notification._id);
  await removeMentionNotificationsByComment(ctx, "planos", String(commentId));
  await removeInAppNotificationsByItem(
    ctx,
    "planos",
    String(planoId),
    String(commentId),
  );
}

async function resolvePlanParticipants(
  ctx: MutationCtx,
  plano: Doc<"planos">,
  candidateIds: Id<"users">[],
  actorId: Id<"users">,
  excludeIds: Id<"users">[] = [],
) {
  const excluded = new Set<string>([actorId, ...excludeIds].map(String));
  const uniqueIds = Array.from(
    new Set(candidateIds.filter((id) => !excluded.has(String(id)))),
  );
  if (uniqueIds.length === 0) return [];
  const project = await ctx.db.get(plano.proyecto);
  if (!project) return [];
  const users = await mapReadBatches(
    uniqueIds,
    (id): Promise<Doc<"users"> | null> => ctx.db.get(id),
  );
  return users
    .filter((candidate): candidate is Doc<"users"> => {
      if (!candidate || !isActiveNotificationRecipient(candidate)) return false;
      return canUserAccessDesarrollo(
        withComputedPermissions(candidate),
        project,
      );
    })
    .map((candidate) => candidate._id);
}

async function canSeeProject(
  ctx: AppCtx,
  user: Doc<"users">,
  proyecto: Id<"desarrollos">,
) {
  const project = await ctx.db.get(proyecto);
  return Boolean(project && canUserAccessDesarrollo(user, project));
}

export const getMentionableUsers = query({
  args: { proyecto: v.id("desarrollos") },
  handler: async (ctx, args) => getMentionableProjectUsers(ctx, args.proyecto),
});

export const getMentionNotifications = query({
  args: {
    proyecto: v.optional(v.id("desarrollos")),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = args.proyecto
      ? (await ensureProjectAccess(ctx, args.proyecto)).user
      : await getCurrentUserOrThrow(ctx);
    const limit = Math.min(Math.max(args.limit ?? 40, 1), 100);
    const candidates = args.proyecto
      ? await ctx.db
          .query("plano_mention_notifications")
          .withIndex("by_recipient_project", (q) =>
            q.eq("recipient_user_id", user._id).eq("proyecto", args.proyecto!),
          )
          .order("desc")
          .take(limit)
      : await ctx.db
          .query("plano_mention_notifications")
          .withIndex("by_recipient", (q) => q.eq("recipient_user_id", user._id))
          .order("desc")
          .take(200);

    const visible = [];
    for (const notification of candidates) {
      if (args.proyecto || (await canSeeProject(ctx, user, notification.proyecto))) {
        visible.push(notification);
      }
      if (visible.length === limit) break;
    }

    const planoIds = Array.from(new Set(visible.map((n) => n.plano_id)));
    const anotacionIds = Array.from(
      new Set(visible.flatMap((n) => (n.anotacion_id ? [n.anotacion_id] : []))),
    );
    const proyectoIds = Array.from(new Set(visible.map((n) => n.proyecto)));
    const [planosDocs, anotacionDocs, proyectoDocs] = await Promise.all([
      mapReadBatches(planoIds, (id): Promise<Doc<"planos"> | null> => ctx.db.get(id)),
      mapReadBatches(anotacionIds, (id): Promise<Doc<"plano_anotaciones"> | null> => ctx.db.get(id)),
      mapReadBatches(proyectoIds, (id): Promise<Doc<"desarrollos"> | null> => ctx.db.get(id)),
    ]);
    const planoById = new Map(planosDocs.flatMap((p) => (p ? [[String(p._id), p] as const] : [])));
    const anotacionById = new Map(anotacionDocs.flatMap((a) => (a ? [[String(a._id), a] as const] : [])));
    const proyectoById = new Map(proyectoDocs.flatMap((p) => (p ? [[String(p._id), p] as const] : [])));

    return visible.map((notification) => {
      const plano = planoById.get(String(notification.plano_id)) ?? null;
      const annotation = notification.anotacion_id
        ? anotacionById.get(String(notification.anotacion_id)) ?? null
        : null;
      const project = proyectoById.get(String(notification.proyecto)) ?? null;
      return {
        ...notification,
        plano_titulo: plano?.titulo || "Plano no disponible",
        proyecto_nombre: project?.nombre || "Proyecto no disponible",
        pagina: annotation?.pagina,
        is_unread: !notification.read_at,
      };
    });
  },
});

export const getUnreadMentionCount = query({
  args: { proyecto: v.optional(v.id("desarrollos")) },
  handler: async (ctx, args) => {
    const user = args.proyecto
      ? (await ensureProjectAccess(ctx, args.proyecto)).user
      : await getCurrentUserOrThrow(ctx);
    const candidates = args.proyecto
      ? await ctx.db
          .query("plano_mention_notifications")
          .withIndex("by_recipient_project_read", (q) =>
            q
              .eq("recipient_user_id", user._id)
              .eq("proyecto", args.proyecto!)
              .eq("read_at", undefined),
          )
          .take(100)
      : await ctx.db
          .query("plano_mention_notifications")
          .withIndex("by_recipient_read", (q) =>
            q.eq("recipient_user_id", user._id).eq("read_at", undefined),
          )
          .take(200);

    if (args.proyecto) return candidates.length;
    let count = 0;
    for (const notification of candidates) {
      if (await canSeeProject(ctx, user, notification.proyecto)) count += 1;
      if (count === 100) break;
    }
    return count;
  },
});

export const markMentionNotificationsRead = mutation({
  args: {
    proyecto: v.optional(v.id("desarrollos")),
    notification_ids: v.optional(v.array(v.id("plano_mention_notifications"))),
  },
  handler: async (ctx, args) => {
    const user = args.proyecto
      ? (await ensureProjectAccess(ctx, args.proyecto)).user
      : await getCurrentUserOrThrow(ctx);
    if ((args.notification_ids?.length || 0) > 100) {
      throw new Error("Solo se pueden actualizar 100 notificaciones por lote");
    }

    const candidates = args.notification_ids
      ? (await mapReadBatches(args.notification_ids, (id): Promise<Doc<"plano_mention_notifications"> | null> => ctx.db.get(id)))
          .filter(
            (item): item is Doc<"plano_mention_notifications"> =>
              Boolean(
                item &&
                  item.recipient_user_id === user._id &&
                  (!args.proyecto || item.proyecto === args.proyecto),
              ),
          )
      : args.proyecto
        ? await ctx.db
            .query("plano_mention_notifications")
            .withIndex("by_recipient_project_read", (q) =>
              q
                .eq("recipient_user_id", user._id)
                .eq("proyecto", args.proyecto!)
                .eq("read_at", undefined),
            )
            .take(100)
        : await ctx.db
            .query("plano_mention_notifications")
            .withIndex("by_recipient_read", (q) =>
              q.eq("recipient_user_id", user._id).eq("read_at", undefined),
            )
            .take(200);

    const notifications = [];
    for (const notification of candidates) {
      if (args.proyecto || (await canSeeProject(ctx, user, notification.proyecto))) {
        notifications.push(notification);
      }
      if (notifications.length === 100) break;
    }

    const now = Date.now();
    for (const notification of notifications) {
      if (!notification.read_at) await ctx.db.patch(notification._id, { read_at: now });
    }
    return {
      success: true,
      updated: notifications.length,
      has_more: !args.notification_ids && notifications.length === 100,
    };
  },
});

export const getByProject = query({
  args: { proyecto: v.id("desarrollos") },
  handler: async (ctx, args) => {
    await ensureProjectAccess(ctx, args.proyecto);
    const planos = await ctx.db
      .query("planos")
      .withIndex("by_proyecto_created", (q) => q.eq("proyecto", args.proyecto))
      .order("desc")
      .collect();

    return Promise.all(
      planos
        .filter((plano) => !plano.deleting_at)
        .map(async (plano) => {
          const hasCounters =
            typeof plano.annotation_count === "number" &&
            typeof plano.open_annotation_count === "number" &&
            typeof plano.comment_count === "number";
          const [annotations, comments, url] = await Promise.all([
            hasCounters
              ? Promise.resolve([])
              : ctx.db
                  .query("plano_anotaciones")
                  .withIndex("by_plano_pagina", (q) => q.eq("plano_id", plano._id))
                  .collect(),
            hasCounters
              ? Promise.resolve([])
              : ctx.db
                  .query("plano_comentarios")
                  .withIndex("by_plano", (q) => q.eq("plano_id", plano._id))
                  .collect(),
            ctx.storage.getUrl(plano.storage_id),
          ]);
          const visibleAnnotations = annotations.filter((item) => !item.deleting_at);
          return {
            ...plano,
            url,
            annotation_count: plano.annotation_count ?? visibleAnnotations.length,
            open_annotation_count:
              plano.open_annotation_count ??
              visibleAnnotations.filter((item) => item.status === "Abierta").length,
            comment_count: plano.comment_count ?? comments.length,
          };
        }),
    );
  },
});

export const getFoldersByProject = query({
  args: { proyecto: v.id("desarrollos") },
  handler: async (ctx, args) => {
    await ensureProjectAccess(ctx, args.proyecto);
    const [folders, plans] = await Promise.all([
      ctx.db
        .query("plano_carpetas")
        .withIndex("by_proyecto_created", (q) => q.eq("proyecto", args.proyecto))
        .order("desc")
        .collect(),
      ctx.db
        .query("planos")
        .withIndex("by_proyecto_created", (q) => q.eq("proyecto", args.proyecto))
        .collect(),
    ]);
    const planCountByFolder = new Map<string, number>();
    for (const plan of plans) {
      if (!plan.carpeta_id || plan.deleting_at) continue;
      planCountByFolder.set(
        plan.carpeta_id,
        (planCountByFolder.get(plan.carpeta_id) || 0) + 1,
      );
    }
    return folders
      .map((folder) => ({
        ...folder,
        plan_count: planCountByFolder.get(folder._id) || 0,
      }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  },
});

export const getDetail = query({
  args: { plano_id: v.id("planos") },
  handler: async (ctx, args) => {
    const plano = await getPlanOrThrow(ctx, args.plano_id);
    const user = await getCurrentUserOrThrow(ctx);
    const [annotations, comments, url] = await Promise.all([
      ctx.db
        .query("plano_anotaciones")
        .withIndex("by_plano_pagina", (q) => q.eq("plano_id", args.plano_id))
        .collect(),
      ctx.db
        .query("plano_comentarios")
        .withIndex("by_plano", (q) => q.eq("plano_id", args.plano_id))
        .collect(),
      ctx.storage.getUrl(plano.storage_id),
    ]);
    const commentCountByAnnotation = new Map<string, number>();
    for (const comment of comments) {
      if (!comment.anotacion_id) continue;
      commentCountByAnnotation.set(
        comment.anotacion_id,
        (commentCountByAnnotation.get(comment.anotacion_id) || 0) + 1,
      );
    }
    return {
      ...plano,
      url,
      annotations: annotations
        .filter((annotation) => !annotation.deleting_at)
        .map((annotation) => ({
          ...annotation,
          comment_count: commentCountByAnnotation.get(annotation._id) || 0,
        }))
        .sort((a, b) => {
          if (a.status !== b.status) return a.status === "Abierta" ? -1 : 1;
          return b.created_at - a.created_at;
        }),
      comments: comments
        .sort((a, b) => a.created_at - b.created_at)
        .map((comment) => ({
          ...comment,
          revision: comment.revision ?? 1,
          can_manage:
            user.role !== "viewer" && canManageRecord(user, comment.user_id),
        })),
    };
  },
});

export const generateUploadUrl = mutation({
  args: { proyecto: v.id("desarrollos") },
  handler: async (ctx, args) => {
    await ensureProjectWriteAccess(ctx, args.proyecto);
    return ctx.storage.generateUploadUrl();
  },
});

export const createFolder = mutation({
  args: {
    proyecto: v.id("desarrollos"),
    nombre: v.string(),
  },
  handler: async (ctx, args) => {
    const { user } = await ensureProjectWriteAccess(ctx, args.proyecto);
    const nombre = requiredText(args.nombre, "El nombre de la carpeta", 160);
    if (/[\\/:*?"<>|]/.test(nombre)) {
      throw new Error("El nombre de la carpeta contiene caracteres no permitidos");
    }
    const normalizedName = normalizeFolderName(nombre);
    const folders = await ctx.db
      .query("plano_carpetas")
      .withIndex("by_proyecto_created", (q) => q.eq("proyecto", args.proyecto))
      .collect();
    const existing = folders.find(
      (folder) => normalizeFolderName(folder.nombre) === normalizedName,
    );
    if (existing) return existing._id;

    return ctx.db.insert("plano_carpetas", {
      proyecto: args.proyecto,
      nombre,
      created_by_id: user._id,
      created_by_name: user.name,
      created_at: Date.now(),
    });
  },
});

export const renameFolder = mutation({
  args: {
    carpeta_id: v.id("plano_carpetas"),
    nombre: v.string(),
  },
  handler: async (ctx, args) => {
    const folder = await ctx.db.get(args.carpeta_id);
    if (!folder) throw new Error("Carpeta no encontrada");
    await ensureProjectWriteAccess(ctx, folder.proyecto);
    const nombre = requiredText(args.nombre, "El nombre de la carpeta", 160);
    if (/[\\/:*?"<>|]/.test(nombre)) {
      throw new Error("El nombre de la carpeta contiene caracteres no permitidos");
    }
    const normalizedName = normalizeFolderName(nombre);
    const folders = await ctx.db
      .query("plano_carpetas")
      .withIndex("by_proyecto_created", (q) => q.eq("proyecto", folder.proyecto))
      .collect();
    const duplicate = folders.find(
      (candidate) =>
        candidate._id !== folder._id &&
        normalizeFolderName(candidate.nombre) === normalizedName,
    );
    if (duplicate) {
      throw new Error("Ya existe otra carpeta con ese nombre en este proyecto");
    }
    await ctx.db.patch(args.carpeta_id, {
      nombre,
      updated_at: Date.now(),
    });
    return args.carpeta_id;
  },
});

export const deleteFolder = mutation({
  args: {
    carpeta_id: v.id("plano_carpetas"),
  },
  handler: async (ctx, args) => {
    const folder = await ctx.db.get(args.carpeta_id);
    if (!folder) throw new Error("Carpeta no encontrada");
    const { user } = await ensureProjectWriteAccess(ctx, folder.proyecto);
    if (!canManageRecord(user, folder.created_by_id)) {
      throw new Error("Solo el autor o un administrador puede eliminar la carpeta");
    }
    const plansInFolder = await ctx.db
      .query("planos")
      .withIndex("by_carpeta", (q) => q.eq("carpeta_id", args.carpeta_id))
      .collect();
    if (plansInFolder.some((plan) => !plan.deleting_at)) {
      throw new Error("Vacía o mueve los planos de esta carpeta antes de eliminarla");
    }
    await ctx.db.delete(args.carpeta_id);
    return { deleted: true };
  },
});

export const movePlanToFolder = mutation({
  args: {
    plano_id: v.id("planos"),
    carpeta_id: v.optional(v.id("plano_carpetas")),
    subruta: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const plano = await getWritablePlanOrThrow(ctx, args.plano_id);
    const { user } = await ensureProjectWriteAccess(ctx, plano.proyecto);
    if (!canManageRecord(user, plano.uploaded_by_id)) {
      throw new Error("Solo el autor o un administrador puede mover el plano");
    }

    let nextFolderId: Id<"plano_carpetas"> | undefined;
    let nextRelativePath: string | undefined;
    const now = Date.now();

    if (args.carpeta_id) {
      const targetFolder = await ctx.db.get(args.carpeta_id);
      if (!targetFolder || targetFolder.proyecto !== plano.proyecto) {
        throw new Error("La carpeta no pertenece a este proyecto");
      }
      if (plano.type !== "application/pdf") {
        throw new Error("Las carpetas de planos solo admiten archivos PDF");
      }
      nextFolderId = args.carpeta_id;
      const cleanedSubruta = args.subruta
        ?.trim()
        .replace(/\\/g, "/")
        .replace(/^\/+|\/+$/g, "");
      nextRelativePath = optionalRelativePath(
        cleanedSubruta ? `${cleanedSubruta}/${plano.nombre_archivo}` : plano.nombre_archivo,
      );
      await ctx.db.patch(targetFolder._id, { updated_at: now });
    }

    if (plano.carpeta_id && plano.carpeta_id !== nextFolderId) {
      const prevFolder = await ctx.db.get(plano.carpeta_id);
      if (prevFolder) {
        await ctx.db.patch(prevFolder._id, { updated_at: now });
      }
    }

    await ctx.db.patch(plano._id, {
      carpeta_id: nextFolderId,
      ruta_relativa: nextRelativePath,
      updated_at: now,
    });
    const updatedPlano = await ctx.db.get(plano._id);
    if (updatedPlano) {
      const changes = diffFields(plano, updatedPlano, ["carpeta_id", "ruta_relativa"]);
      await recordEntityHistory(ctx, {
        entity_type: "plano",
        entity_id: String(plano._id),
        entity_label: updatedPlano.titulo,
        proyecto: plano.proyecto,
        action: "moved",
        changes,
        actor: user,
      });
    }
    return plano._id;
  },
});

export const recordPlanView = mutation({
  args: {
    plano_id: v.id("planos"),
  },
  handler: async (ctx, args) => {
    const plano = await getPlanOrThrow(ctx, args.plano_id);
    const user = await getCurrentUserOrThrow(ctx);
    const now = Date.now();
    const existing = await ctx.db
      .query("plano_vistas")
      .withIndex("by_plano_user", (q) =>
        q.eq("plano_id", plano._id).eq("user_id", user._id),
      )
      .unique();
    const payload = {
      plano_id: plano._id,
      proyecto: plano.proyecto,
      user_id: user._id,
      user_name: user.name?.trim() || user.email,
      revision: plano.revision,
      storage_id: plano.storage_id,
      viewed_at: now,
    };
    if (existing) {
      await ctx.db.patch(existing._id, {
        user_name: payload.user_name,
        revision: payload.revision,
        storage_id: payload.storage_id,
        viewed_at: now,
      });
      return existing._id;
    }
    return ctx.db.insert("plano_vistas", payload);
  },
});

export const getCalibrations = query({
  args: { plano_id: v.id("planos") },
  handler: async (ctx, args) => {
    await getPlanOrThrow(ctx, args.plano_id);
    return ctx.db
      .query("plano_calibraciones")
      .withIndex("by_plano", (q) => q.eq("plano_id", args.plano_id))
      .collect();
  },
});

export const setCalibration = mutation({
  args: {
    plano_id: v.id("planos"),
    pagina: v.number(),
    point_a: v.object({ x: v.number(), y: v.number() }),
    point_b: v.object({ x: v.number(), y: v.number() }),
    aspect_ratio: v.number(),
    known_distance: v.number(),
    unit: v.union(
      v.literal("m"),
      v.literal("cm"),
      v.literal("mm"),
      v.literal("ft"),
    ),
  },
  handler: async (ctx, args) => {
    const plano = await getWritablePlanOrThrow(ctx, args.plano_id);
    const user = await getCurrentUserOrThrow(ctx);
    if (!Number.isInteger(args.pagina) || args.pagina < 1 || args.pagina > 10000) {
      throw new Error("La página no es válida");
    }
    const ax = normalizedCoordinate(args.point_a.x, "point_a.x");
    const ay = normalizedCoordinate(args.point_a.y, "point_a.y");
    const bx = normalizedCoordinate(args.point_b.x, "point_b.x");
    const by = normalizedCoordinate(args.point_b.y, "point_b.y");
    if (!Number.isFinite(args.aspect_ratio) || args.aspect_ratio <= 0) {
      throw new Error("La relación de aspecto no es válida");
    }
    if (Math.hypot((bx - ax) * args.aspect_ratio, by - ay) < 0.005) {
      throw new Error("La línea de calibración es demasiado corta");
    }
    if (!Number.isFinite(args.known_distance) || args.known_distance <= 0) {
      throw new Error("La distancia conocida debe ser mayor a 0");
    }
    const existing = await ctx.db
      .query("plano_calibraciones")
      .withIndex("by_plano_pagina", (q) =>
        q.eq("plano_id", plano._id).eq("pagina", args.pagina),
      )
      .unique();
    const payload = {
      plano_id: plano._id,
      proyecto: plano.proyecto,
      pagina: args.pagina,
      point_a: { x: ax, y: ay },
      point_b: { x: bx, y: by },
      aspect_ratio: args.aspect_ratio,
      known_distance: args.known_distance,
      unit: args.unit,
      updated_by_id: user._id,
      updated_by_name: user.name?.trim() || user.email,
      updated_at: Date.now(),
    };
    if (existing) {
      await ctx.db.patch(existing._id, payload);
      return existing._id;
    }
    return ctx.db.insert("plano_calibraciones", payload);
  },
});

export const clearCalibration = mutation({
  args: {
    plano_id: v.id("planos"),
    pagina: v.number(),
  },
  handler: async (ctx, args) => {
    const plano = await getWritablePlanOrThrow(ctx, args.plano_id);
    const existing = await ctx.db
      .query("plano_calibraciones")
      .withIndex("by_plano_pagina", (q) =>
        q.eq("plano_id", plano._id).eq("pagina", args.pagina),
      )
      .unique();
    if (existing) {
      await ctx.db.delete(existing._id);
      return { cleared: true };
    }
    return { cleared: false };
  },
});

export const getPlanViews = query({
  args: {
    plano_id: v.id("planos"),
  },
  handler: async (ctx, args) => {
    const plano = await getPlanOrThrow(ctx, args.plano_id);
    const views = await ctx.db
      .query("plano_vistas")
      .withIndex("by_plano_viewed", (q) => q.eq("plano_id", plano._id))
      .order("desc")
      .take(100);
    return views.map((view) => ({
      ...view,
      is_current_revision: view.storage_id === plano.storage_id,
    }));
  },
});

export const create = mutation({
  args: {
    proyecto: v.id("desarrollos"),
    carpeta_id: v.optional(v.id("plano_carpetas")),
    ruta_relativa: v.optional(v.string()),
    storage_id: v.id("_storage"),
    nombre_archivo: v.string(),
    titulo: v.string(),
    numero: v.optional(v.string()),
    disciplina: v.optional(v.string()),
    revision: v.optional(v.string()),
    status: v.string(),
    type: v.string(),
    size: v.number(),
  },
  handler: async (ctx, args) => {
    const { user } = await ensureProjectWriteAccess(ctx, args.proyecto);
    if (args.carpeta_id) {
      const folder = await ctx.db.get(args.carpeta_id);
      if (!folder || folder.proyecto !== args.proyecto) {
        throw new Error("La carpeta no pertenece a este proyecto");
      }
      if (args.type !== "application/pdf") {
        throw new Error("Las carpetas de planos solo admiten archivos PDF");
      }
    }
    if (!ALLOWED_FILE_TYPES.has(args.type)) {
      throw new Error("Formato no compatible. Usa PDF, JPG, PNG o WebP");
    }
    if (!Number.isFinite(args.size) || args.size <= 0 || args.size > MAX_FILE_SIZE) {
      throw new Error("El archivo debe pesar menos de 50 MB");
    }

    const planoId = await ctx.db.insert("planos", {
      proyecto: args.proyecto,
      carpeta_id: args.carpeta_id,
      ruta_relativa: optionalRelativePath(args.ruta_relativa),
      storage_id: args.storage_id,
      nombre_archivo: requiredText(args.nombre_archivo, "El nombre del archivo", 240),
      titulo: requiredText(args.titulo, "El título", 160),
      numero: optionalText(args.numero, 80),
      disciplina: optionalText(args.disciplina, 80),
      revision: optionalText(args.revision, 40),
      status: args.status === "Borrador" ? "Borrador" : "Vigente",
      type: args.type,
      size: args.size,
      uploaded_by_id: user._id,
      uploaded_by_name: user.name,
      annotation_count: 0,
      open_annotation_count: 0,
      comment_count: 0,
      created_at: Date.now(),
    });
    const createdPlano = await ctx.db.get(planoId);
    if (createdPlano) {
      await recordEntityHistory(ctx, {
        entity_type: "plano",
        entity_id: String(planoId),
        entity_label: createdPlano.titulo,
        proyecto: args.proyecto,
        action: "created",
        changes: diffFields(
          {},
          createdPlano,
          ["numero", "disciplina", "revision", "status", "nombre_archivo"],
        ),
        actor: user,
      });
    }
    return planoId;
  },
});

export const updateMetadata = mutation({
  args: {
    plano_id: v.id("planos"),
    titulo: v.string(),
    numero: v.optional(v.string()),
    disciplina: v.optional(v.string()),
    revision: v.optional(v.string()),
    status: v.string(),
  },
  handler: async (ctx, args) => {
    const plano = await getWritablePlanOrThrow(ctx, args.plano_id);
    const user = await getCurrentUserOrThrow(ctx);
    if (!canManageRecord(user, plano.uploaded_by_id)) {
      throw new Error("Solo el autor o un administrador puede editar el plano");
    }
    await ctx.db.patch(args.plano_id, {
      titulo: requiredText(args.titulo, "El título", 160),
      numero: optionalText(args.numero, 80),
      disciplina: optionalText(args.disciplina, 80),
      revision: optionalText(args.revision, 40),
      status:
        args.status === "Vigente" ||
        args.status === "Borrador" ||
        args.status === "Archivado"
          ? args.status
          : plano.status,
      updated_at: Date.now(),
    });
    const updatedPlano = await ctx.db.get(args.plano_id);
    if (updatedPlano) {
      const changes = diffFields(
        plano,
        updatedPlano,
        ["titulo", "numero", "disciplina", "revision", "status"],
      );
      await recordEntityHistory(ctx, {
        entity_type: "plano",
        entity_id: String(args.plano_id),
        entity_label: updatedPlano.titulo,
        proyecto: plano.proyecto,
        action: changes.length === 1 && changes[0].field === "status" ? "status_changed" : "updated",
        changes,
        actor: user,
      });
    }
  },
});

export const getRevisions = query({
  args: { plano_id: v.id("planos") },
  handler: async (ctx, args) => {
    await getPlanOrThrow(ctx, args.plano_id);
    const revisions = await ctx.db
      .query("plano_revisiones")
      .withIndex("by_plano_replaced", (q) => q.eq("plano_id", args.plano_id))
      .order("desc")
      .collect();

    return mapReadBatches(revisions, async (revision) => ({
      ...revision,
      url: await ctx.storage.getUrl(revision.storage_id),
    }));
  },
});

export const replacePlanFile = mutation({
  args: {
    plano_id: v.id("planos"),
    storage_id: v.id("_storage"),
    nombre_archivo: v.string(),
    type: v.string(),
    size: v.number(),
    revision: v.optional(v.string()),
    nota: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const plano = await getWritablePlanOrThrow(ctx, args.plano_id);
    const { user } = await ensureProjectWriteAccess(ctx, plano.proyecto);
    if (!canManageRecord(user, plano.uploaded_by_id)) {
      throw new Error("Solo el autor o un administrador puede reemplazar el archivo del plano");
    }
    if (!ALLOWED_FILE_TYPES.has(args.type)) {
      throw new Error("Formato no compatible. Usa PDF, JPG, PNG o WebP");
    }
    if (plano.carpeta_id && args.type !== "application/pdf") {
      throw new Error("Las carpetas de planos solo admiten archivos PDF");
    }
    if (!Number.isFinite(args.size) || args.size <= 0 || args.size > MAX_FILE_SIZE) {
      throw new Error("El archivo debe pesar menos de 50 MB");
    }

    const now = Date.now();
    await ctx.db.insert("plano_revisiones", {
      plano_id: plano._id,
      proyecto: plano.proyecto,
      storage_id: plano.storage_id,
      nombre_archivo: plano.nombre_archivo,
      revision: plano.revision,
      type: plano.type,
      size: plano.size,
      nota: optionalText(args.nota, 300),
      replaced_at: now,
      replaced_by_id: user._id,
      replaced_by_name: user.name || user.email,
    });

    await ctx.db.patch(plano._id, {
      storage_id: args.storage_id,
      nombre_archivo: requiredText(args.nombre_archivo, "El nombre del archivo", 240),
      type: args.type,
      size: args.size,
      ...(args.revision !== undefined ? { revision: optionalText(args.revision, 40) } : {}),
      updated_at: now,
    });
    const updatedPlano = await ctx.db.get(plano._id);
    if (updatedPlano) {
      await recordEntityHistory(ctx, {
        entity_type: "plano",
        entity_id: String(plano._id),
        entity_label: updatedPlano.titulo,
        proyecto: plano.proyecto,
        action: "file_replaced",
        reason: optionalText(args.nota, 300),
        changes: diffFields(plano, updatedPlano, ["nombre_archivo", "revision"]),
        actor: user,
      });
    }

    return plano._id;
  },
});

export const remove = mutation({
  args: { plano_id: v.id("planos") },
  handler: async (ctx, args) => {
    const plano = await getWritablePlanOrThrow(ctx, args.plano_id);
    const user = await getCurrentUserOrThrow(ctx);
    if (!canManageRecord(user, plano.uploaded_by_id)) {
      throw new Error("Solo el autor o un administrador puede eliminar el plano");
    }
    if (!plano.deleting_at) {
      await ctx.db.patch(args.plano_id, { deleting_at: Date.now() });
      await recordEntityHistory(ctx, {
        entity_type: "plano",
        entity_id: String(args.plano_id),
        entity_label: plano.titulo,
        proyecto: plano.proyecto,
        action: "deleted",
        changes: diffFields(plano, {}, ["numero", "revision", "nombre_archivo"]),
        actor: user,
      });
    }
    await ctx.scheduler.runAfter(0, internal.planos.removePlanBatch, {
      plano_id: args.plano_id,
    });
    return { scheduled: true };
  },
});

export const removePlanBatch = internalMutation({
  args: { plano_id: v.id("planos") },
  handler: async (ctx, args): Promise<null> => {
    const plano = await ctx.db.get(args.plano_id);
    if (!plano) return null;
    const [annotations, comments, notifications, revisions, views, links, calibrations] = await Promise.all([
      ctx.db
        .query("plano_anotaciones")
        .withIndex("by_plano_pagina", (q) => q.eq("plano_id", args.plano_id))
        .take(50),
      ctx.db
        .query("plano_comentarios")
        .withIndex("by_plano", (q) => q.eq("plano_id", args.plano_id))
        .take(50),
      ctx.db
        .query("plano_mention_notifications")
        .withIndex("by_plano", (q) => q.eq("plano_id", args.plano_id))
        .take(50),
      ctx.db
        .query("plano_revisiones")
        .withIndex("by_plano_replaced", (q) => q.eq("plano_id", args.plano_id))
        .take(50),
      ctx.db
        .query("plano_vistas")
        .withIndex("by_plano_viewed", (q) => q.eq("plano_id", args.plano_id))
        .take(50),
      ctx.db
        .query("plano_anotacion_vinculos")
        .withIndex("by_plano", (q) => q.eq("plano_id", args.plano_id))
        .take(50),
      ctx.db
        .query("plano_calibraciones")
        .withIndex("by_plano", (q) => q.eq("plano_id", args.plano_id))
        .take(50),
    ]);
    for (const notification of notifications) await ctx.db.delete(notification._id);
    for (const comment of comments) await ctx.db.delete(comment._id);
    for (const annotation of annotations) await ctx.db.delete(annotation._id);
    for (const view of views) await ctx.db.delete(view._id);
    for (const cal of calibrations) await ctx.db.delete(cal._id);
    const linkStorageIds = new Set<Id<"_storage">>();
    for (const link of links) {
      if (link.storage_id) linkStorageIds.add(link.storage_id);
      await ctx.db.delete(link._id);
    }
    for (const storageId of linkStorageIds) {
      await deleteStorageIfUnreferenced(ctx, storageId);
    }
    const revisionStorageIds = new Set<Id<"_storage">>();
    for (const revision of revisions) {
      revisionStorageIds.add(revision.storage_id);
      await ctx.db.delete(revision._id);
    }
    for (const storageId of revisionStorageIds) {
      if (storageId !== plano.storage_id) {
        await deleteStorageIfUnreferenced(ctx, storageId);
      }
    }

    if (
      annotations.length ||
      comments.length ||
      notifications.length ||
      revisions.length ||
      views.length ||
      links.length ||
      calibrations.length
    ) {
      await ctx.scheduler.runAfter(0, internal.planos.removePlanBatch, args);
      return null;
    }
    await removeMentionNotificationsByEntity(ctx, "planos", String(args.plano_id));
    await removeInAppNotificationsByEntity(ctx, "planos", String(args.plano_id));
    await ctx.db.delete(args.plano_id);
    await deleteStorageIfUnreferenced(ctx, plano.storage_id);
    return null;
  },
});

export const createAnnotation = mutation({
  args: {
    plano_id: v.id("planos"),
    pagina: v.number(),
    tipo: v.union(
      v.literal("pin"),
      v.literal("rectangle"),
      v.literal("cloud"),
      v.literal("freehand"),
      v.literal("arrow"),
      v.literal("text"),
      v.literal("measurement_line"),
      v.literal("measurement_area"),
    ),
    x: v.optional(v.number()),
    y: v.optional(v.number()),
    end_x: v.optional(v.number()),
    end_y: v.optional(v.number()),
    width: v.optional(v.number()),
    height: v.optional(v.number()),
    puntos: v.optional(v.array(v.object({ x: v.number(), y: v.number() }))),
    color: v.optional(v.string()),
    label: v.optional(v.string()),
    measure_value: v.optional(v.number()),
    measure_unit: v.optional(v.string()),
    comentario: v.string(),
    mentions: v.optional(v.array(mentionInputValidator)),
  },
  handler: async (ctx, args) => {
    const plano = await getWritablePlanOrThrow(ctx, args.plano_id);
    const user = await getCurrentUserOrThrow(ctx);
    if (!Number.isInteger(args.pagina) || args.pagina < 1 || args.pagina > 10000) {
      throw new Error("La página no es válida");
    }

    const geometry: {
      x?: number;
      y?: number;
      end_x?: number;
      end_y?: number;
      width?: number;
      height?: number;
      puntos?: Array<{ x: number; y: number }>;
    } = {};
    if (args.tipo === "pin" || args.tipo === "text") {
      geometry.x = normalizedCoordinate(args.x, "x");
      geometry.y = normalizedCoordinate(args.y, "y");
    }
    if (args.tipo === "rectangle" || args.tipo === "cloud") {
      geometry.x = normalizedCoordinate(args.x, "x");
      geometry.y = normalizedCoordinate(args.y, "y");
      geometry.width = normalizedCoordinate(args.width, "width");
      geometry.height = normalizedCoordinate(args.height, "height");
      if (geometry.width < 0.01 || geometry.height < 0.01) {
        throw new Error(
          args.tipo === "rectangle"
            ? "El rectángulo es demasiado pequeño"
            : "La nube es demasiado pequeña",
        );
      }
      if (geometry.x + geometry.width > 1.001 || geometry.y + geometry.height > 1.001) {
        throw new Error("La anotación debe permanecer dentro del plano");
      }
    }
    if (args.tipo === "arrow") {
      geometry.x = normalizedCoordinate(args.x, "x");
      geometry.y = normalizedCoordinate(args.y, "y");
      geometry.end_x = normalizedCoordinate(args.end_x, "end_x");
      geometry.end_y = normalizedCoordinate(args.end_y, "end_y");
      if (Math.hypot(geometry.end_x - geometry.x, geometry.end_y - geometry.y) < 0.01) {
        throw new Error("La flecha es demasiado corta");
      }
    }
    if (args.tipo === "freehand") {
      if (!args.puntos || args.puntos.length < 2 || args.puntos.length > 600) {
        throw new Error("El trazo debe contener entre 2 y 600 puntos");
      }
      geometry.puntos = args.puntos.map((point) => ({
        x: normalizedCoordinate(point.x, "x"),
        y: normalizedCoordinate(point.y, "y"),
      }));
    }
    if (args.tipo === "measurement_line") {
      if (!args.puntos || args.puntos.length < 2 || args.puntos.length > 100) {
        throw new Error("La medición lineal debe contener al menos 2 puntos");
      }
      geometry.puntos = args.puntos.map((point) => ({
        x: normalizedCoordinate(point.x, "x"),
        y: normalizedCoordinate(point.y, "y"),
      }));
    }
    if (args.tipo === "measurement_area") {
      if (!args.puntos || args.puntos.length < 3 || args.puntos.length > 100) {
        throw new Error("La medición de área debe contener al menos 3 puntos");
      }
      geometry.puntos = args.puntos.map((point) => ({
        x: normalizedCoordinate(point.x, "x"),
        y: normalizedCoordinate(point.y, "y"),
      }));
    }

    const isMeasurement =
      args.tipo === "measurement_line" || args.tipo === "measurement_area";
    const measureValue =
      isMeasurement && args.measure_value !== undefined
        ? (() => {
            if (!Number.isFinite(args.measure_value) || args.measure_value <= 0) {
              throw new Error("El valor de medición debe ser mayor a 0");
            }
            return args.measure_value;
          })()
        : undefined;
    const measureUnit = isMeasurement ? optionalText(args.measure_unit, 16) : undefined;

    const comment = requiredText(args.comentario, "El comentario", 2000);
    const color = optionalAnnotationColor(args.color);
    const label =
      args.tipo === "text"
        ? optionalText(args.label, 120) ?? comment.slice(0, 80)
        : optionalText(args.label, 120);
    const mentionedUsers = await resolveMentions(
      ctx,
      plano.proyecto,
      args.comentario,
      comment,
      args.mentions || [],
    );
    const now = Date.now();
    const annotationId = await ctx.db.insert("plano_anotaciones", {
      plano_id: plano._id,
      proyecto: plano.proyecto,
      pagina: args.pagina,
      tipo: args.tipo,
      ...geometry,
      ...(color ? { color } : {}),
      ...(label ? { label } : {}),
      ...(measureValue !== undefined ? { measure_value: measureValue } : {}),
      ...(measureUnit ? { measure_unit: measureUnit } : {}),
      ...(plano.revision ? { revision_creada: plano.revision } : {}),
      revision_storage_id: plano.storage_id,
      link_count: 0,
      comentario: comment,
      mentioned_user_ids: mentionedUsers.map((mention) => mention.user_id),
      mentioned_users: mentionedUsers,
      status: "Abierta",
      created_by_id: user._id,
      created_by_name: user.name,
      created_at: now,
    });
    await adjustPlanCounters(ctx, plano._id, {
      annotations: 1,
      openAnnotations: 1,
    });
    await recordEntityHistory(ctx, {
      entity_type: "plano",
      entity_id: String(plano._id),
      entity_label: plano.titulo,
      proyecto: plano.proyecto,
      action: "annotation_created",
      changes: [{
        field: "anotacion",
        new_value: `Pág. ${args.pagina}: ${comment.slice(0, 140)}`,
      }],
      actor: user,
    });
    await createUnifiedMentionNotifications(ctx, {
      module: "planos",
      proyecto: plano.proyecto,
      sourceEntityId: String(plano._id),
      sourceCommentId: String(annotationId),
      sourceSubId: String(annotationId),
      targetTitle: plano.titulo,
      actor: user,
      text: comment,
      mentions: mentionedUsers,
      createdAt: now,
    });
    const participantIds = await resolvePlanParticipants(
      ctx,
      plano,
      [plano.uploaded_by_id],
      user._id,
      mentionedUsers.map((mention) => mention.user_id),
    );
    if (participantIds.length > 0) {
      await createInAppNotifications(ctx, {
        module: "planos",
        eventType: "annotation_created",
        proyecto: plano.proyecto,
        sourceEntityId: String(plano._id),
        sourceItemId: String(annotationId),
        sourceSubId: String(annotationId),
        targetTitle: plano.titulo,
        title: `creó una anotación en página ${args.pagina}`,
        excerpt: buildMentionExcerpt(comment),
        recipientIds: participantIds,
        actorId: user._id,
        actorName: user.name?.trim() || user.email,
        dedupePrefix: `plano:annotation:${annotationId}`,
        createdAt: now,
      });
    }
    return annotationId;
  },
});

export const updateAnnotation = mutation({
  args: {
    anotacion_id: v.id("plano_anotaciones"),
    comentario: v.string(),
    color: v.optional(v.string()),
    label: v.optional(v.string()),
    mentions: v.optional(v.array(mentionInputValidator)),
  },
  handler: async (ctx, args) => {
    const annotation = await ctx.db.get(args.anotacion_id);
    if (!annotation || annotation.deleting_at) {
      throw new Error("Anotación no encontrada");
    }
    const plano = await getWritablePlanOrThrow(ctx, annotation.plano_id);
    const user = await getCurrentUserOrThrow(ctx);
    if (!canManageRecord(user, annotation.created_by_id)) {
      throw new Error("Solo el autor o un administrador puede editar la anotación");
    }

    const comment = requiredText(args.comentario, "El comentario", 2000);
    const nextColor =
      args.color !== undefined
        ? optionalAnnotationColor(args.color)
        : annotation.color;
    const nextLabel =
      args.label !== undefined
        ? optionalText(args.label, 120) ??
          (annotation.tipo === "text" ? comment.slice(0, 80) : undefined)
        : annotation.label;
    const hasMentionsArg = args.mentions !== undefined;
    const resolvedMentions =
      hasMentionsArg && args.mentions && args.mentions.length > 0
        ? await resolveMentions(
            ctx,
            plano.proyecto,
            args.comentario,
            comment,
            args.mentions,
          )
        : [];
    const mentionsChanged =
      hasMentionsArg &&
      !mentionsEqual(annotation.mentioned_users, resolvedMentions);

    const now = Date.now();
    const patch: {
      comentario: string;
      color?: string;
      label?: string;
      updated_at: number;
      mentioned_user_ids?: Id<"users">[];
      mentioned_users?: ResolvedMention[];
    } = {
      comentario: comment,
      color: nextColor,
      label: nextLabel,
      updated_at: now,
    };
    if (hasMentionsArg) {
      patch.mentioned_user_ids =
        resolvedMentions.length > 0
          ? resolvedMentions.map((m) => m.user_id)
          : undefined;
      patch.mentioned_users =
        resolvedMentions.length > 0 ? resolvedMentions : undefined;
    }

    await ctx.db.patch(args.anotacion_id, patch);

    if (
      mentionsChanged ||
      (annotation.comentario !== comment &&
        (annotation.mentioned_user_ids?.length ?? 0) > 0)
    ) {
      const nextMentions = hasMentionsArg
        ? resolvedMentions
        : (annotation.mentioned_users ?? []).map((m) => ({
            user_id: m.user_id,
          }));
      await syncMentionNotificationsOnEdit(ctx, {
        module: "planos",
        proyecto: plano.proyecto,
        sourceEntityId: String(plano._id),
        sourceCommentId: String(annotation._id),
        sourceSubId: String(annotation._id),
        targetTitle: plano.titulo,
        actor: user,
        text: comment,
        mentions: nextMentions,
        updatedAt: now,
      });
    }

    const updated = await ctx.db.get(args.anotacion_id);
    if (updated) {
      const changes = diffFields(annotation, updated, ["comentario", "color", "label"]);
      await recordEntityHistory(ctx, {
        entity_type: "plano",
        entity_id: String(plano._id),
        entity_label: plano.titulo,
        proyecto: plano.proyecto,
        action: "updated",
        changes,
        actor: user,
      });
    }
    return args.anotacion_id;
  },
});

export const setAnnotationStatus = mutation({
  args: {
    anotacion_id: v.id("plano_anotaciones"),
    status: v.union(v.literal("Abierta"), v.literal("Resuelta")),
  },
  handler: async (ctx, args) => {
    const annotation = await ctx.db.get(args.anotacion_id);
    if (!annotation || annotation.deleting_at) {
      throw new Error("Anotación no encontrada");
    }
    const plano = await getWritablePlanOrThrow(ctx, annotation.plano_id);
    const user = await getCurrentUserOrThrow(ctx);
    const now = Date.now();
    const isResolved = args.status === "Resuelta";
    await ctx.db.patch(args.anotacion_id, {
      status: args.status,
      updated_at: now,
      resolved_at: isResolved ? now : undefined,
      resolved_by_id: isResolved ? user._id : undefined,
    });
    if (annotation.status !== args.status) {
      await recordEntityHistory(ctx, {
        entity_type: "plano",
        entity_id: String(plano._id),
        entity_label: plano.titulo,
        proyecto: plano.proyecto,
        action: isResolved ? "annotation_resolved" : "annotation_reopened",
        reason: annotation.comentario.slice(0, 140),
        changes: [{
          field: "anotacion_status",
          old_value: annotation.status,
          new_value: args.status,
        }],
        actor: user,
      });
      await adjustPlanCounters(ctx, annotation.plano_id, {
        openAnnotations: args.status === "Abierta" ? 1 : -1,
      });
      const annotationComments = await ctx.db
        .query("plano_comentarios")
        .withIndex("by_anotacion", (q) => q.eq("anotacion_id", annotation._id))
        .collect();
      const participantIds = await resolvePlanParticipants(
        ctx,
        plano,
        [
          plano.uploaded_by_id,
          annotation.created_by_id,
          ...annotationComments.map((comment) => comment.user_id),
        ],
        user._id,
      );
      if (participantIds.length > 0) {
        await createInAppNotifications(ctx, {
          module: "planos",
          eventType: isResolved ? "annotation_resolved" : "annotation_reopened",
          proyecto: plano.proyecto,
          sourceEntityId: String(plano._id),
          sourceItemId: String(annotation._id),
          sourceSubId: String(annotation._id),
          targetTitle: plano.titulo,
          title: isResolved
            ? `resolvió una anotación en página ${annotation.pagina}`
            : `reabrió una anotación en página ${annotation.pagina}`,
          excerpt: buildMentionExcerpt(annotation.comentario),
          recipientIds: participantIds,
          actorId: user._id,
          actorName: user.name?.trim() || user.email,
          dedupePrefix: `plano:status:${annotation._id}:${args.status}:${now}`,
          createdAt: now,
        });
      }
    }
  },
});

export const removeAnnotation = mutation({
  args: { anotacion_id: v.id("plano_anotaciones") },
  handler: async (ctx, args) => {
    const annotation = await ctx.db.get(args.anotacion_id);
    if (!annotation) throw new Error("Anotación no encontrada");
    await getWritablePlanOrThrow(ctx, annotation.plano_id);
    const user = await getCurrentUserOrThrow(ctx);
    if (!canManageRecord(user, annotation.created_by_id)) {
      throw new Error("Solo el autor o un administrador puede eliminar la anotación");
    }
    if (!annotation.deleting_at) {
      await ctx.db.patch(args.anotacion_id, { deleting_at: Date.now() });
      await recordEntityHistory(ctx, {
        entity_type: "plano",
        entity_id: String(annotation.plano_id),
        proyecto: annotation.proyecto,
        action: "annotation_deleted",
        changes: [{
          field: "anotacion",
          old_value: `Pág. ${annotation.pagina}: ${annotation.comentario.slice(0, 140)}`,
        }],
        actor: user,
      });
      await ctx.scheduler.runAfter(0, internal.planos.removeAnnotationBatch, {
        anotacion_id: args.anotacion_id,
        deleted_comments: 0,
      });
    }
    return { scheduled: true };
  },
});

export const removeAnnotationBatch = internalMutation({
  args: {
    anotacion_id: v.id("plano_anotaciones"),
    deleted_comments: v.number(),
  },
  handler: async (ctx, args): Promise<null> => {
    const annotation = await ctx.db.get(args.anotacion_id);
    if (!annotation) return null;
    const [comments, notifications, links] = await Promise.all([
      ctx.db
        .query("plano_comentarios")
        .withIndex("by_anotacion", (q) => q.eq("anotacion_id", args.anotacion_id))
        .take(50),
      ctx.db
        .query("plano_mention_notifications")
        .withIndex("by_annotation", (q) => q.eq("anotacion_id", args.anotacion_id))
        .take(50),
      ctx.db
        .query("plano_anotacion_vinculos")
        .withIndex("by_anotacion", (q) => q.eq("anotacion_id", args.anotacion_id))
        .take(50),
    ]);
    for (const notification of notifications) await ctx.db.delete(notification._id);
    for (const comment of comments) await ctx.db.delete(comment._id);
    const linkStorageIds = new Set<Id<"_storage">>();
    for (const link of links) {
      if (link.storage_id) linkStorageIds.add(link.storage_id);
      await ctx.db.delete(link._id);
    }
    for (const storageId of linkStorageIds) {
      await deleteStorageIfUnreferenced(ctx, storageId);
    }
    const deletedComments = args.deleted_comments + comments.length;
    if (comments.length || notifications.length || links.length) {
      await ctx.scheduler.runAfter(0, internal.planos.removeAnnotationBatch, {
        anotacion_id: args.anotacion_id,
        deleted_comments: deletedComments,
      });
      return null;
    }
    await removePlanoAnnotationMentionNotifications(
      ctx,
      annotation.plano_id,
      args.anotacion_id,
    );
    await removeInAppNotificationsByItem(
      ctx,
      "planos",
      String(annotation.plano_id),
      String(args.anotacion_id),
      true,
    );
    await ctx.db.delete(args.anotacion_id);
    await adjustPlanCounters(ctx, annotation.plano_id, {
      annotations: -1,
      openAnnotations: annotation.status === "Abierta" ? -1 : 0,
      comments: -deletedComments,
    });
    return null;
  },
});

export const addComment = mutation({
  args: {
    plano_id: v.id("planos"),
    anotacion_id: v.optional(v.id("plano_anotaciones")),
    comentario: v.string(),
    operationId: v.string(),
    mentions: v.optional(v.array(mentionInputValidator)),
  },
  handler: async (ctx, args) => {
    const { user, plano } = await getWritablePlanForComment(ctx, args.plano_id);
    const text = commentText(args.comentario);
    let targetAnnotation: Doc<"plano_anotaciones"> | null = null;
    if (args.anotacion_id) {
      const annotation = await ctx.db.get(args.anotacion_id);
      if (
        !annotation ||
        annotation.deleting_at ||
        annotation.plano_id !== plano._id
      ) {
        commentError(
          "DESTINATION",
          "La anotación ya no está disponible en este plano.",
        );
      }
      targetAnnotation = annotation;
    }
    const resolvedMentions: ResolvedMention[] =
      args.mentions && args.mentions.length > 0
        ? resolveMentionsFromUsers(
            await getMentionableProjectUsers(ctx, plano.proyecto),
            args.comentario,
            text,
            args.mentions,
            (msg) => commentError("INVALID", msg),
          )
        : [];
    const fingerprint =
      resolvedMentions.length > 0
        ? JSON.stringify([
            "plano-add",
            args.plano_id,
            args.anotacion_id ?? null,
            text,
            resolvedMentions,
          ])
        : JSON.stringify([
            "plano-add",
            args.plano_id,
            args.anotacion_id ?? null,
            text,
          ]);
    return commentOperation(
      ctx,
      user._id,
      plano.proyecto,
      args.operationId,
      fingerprint,
      async () => {
        const now = Date.now();
        const commentId = await ctx.db.insert("plano_comentarios", {
          plano_id: plano._id,
          anotacion_id: args.anotacion_id,
          proyecto: plano.proyecto,
          user_id: user._id,
          user_name: user.name,
          comentario: text,
          mentioned_user_ids: resolvedMentions.map((mention) => mention.user_id),
          mentioned_users: resolvedMentions,
          created_at: now,
          revision: 1,
        });
        await adjustPlanCounters(ctx, plano._id, { comments: 1 });
        await createUnifiedMentionNotifications(ctx, {
          module: "planos",
          proyecto: plano.proyecto,
          sourceEntityId: String(plano._id),
          sourceCommentId: String(commentId),
          sourceSubId: args.anotacion_id ? String(args.anotacion_id) : undefined,
          targetTitle: plano.titulo,
          actor: user,
          text,
          mentions: resolvedMentions,
          createdAt: now,
        });
        const priorComments = args.anotacion_id
          ? await ctx.db
              .query("plano_comentarios")
              .withIndex("by_anotacion", (q) => q.eq("anotacion_id", args.anotacion_id))
              .collect()
          : (
              await ctx.db
                .query("plano_comentarios")
                .withIndex("by_plano", (q) => q.eq("plano_id", plano._id))
                .collect()
            ).filter((item) => !item.anotacion_id);
        const candidateParticipantIds = [
          plano.uploaded_by_id,
          ...(targetAnnotation ? [targetAnnotation.created_by_id] : []),
          ...priorComments
            .filter((item) => item._id !== commentId)
            .map((item) => item.user_id),
        ];
        const participantIds = await resolvePlanParticipants(
          ctx,
          plano,
          candidateParticipantIds,
          user._id,
          resolvedMentions.map((mention) => mention.user_id),
        );
        if (participantIds.length > 0) {
          await createInAppNotifications(ctx, {
            module: "planos",
            eventType: "comment_added",
            proyecto: plano.proyecto,
            sourceEntityId: String(plano._id),
            sourceItemId: String(commentId),
            sourceSubId: args.anotacion_id ? String(args.anotacion_id) : undefined,
            targetTitle: plano.titulo,
            title: targetAnnotation
              ? `comentó en anotación (página ${targetAnnotation.pagina})`
              : "comentó en el plano",
            excerpt: buildMentionExcerpt(text),
            recipientIds: participantIds,
            actorId: user._id,
            actorName: user.name?.trim() || user.email,
            dedupePrefix: `plano:comment:${commentId}`,
            createdAt: now,
          });
        }
        return commentId;
      },
    );
  },
});

export const editComment = mutation({
  args: {
    comentario_id: v.id("plano_comentarios"),
    plano_id: v.id("planos"),
    comentario: v.string(),
    expectedRevision: v.number(),
    operationId: v.string(),
    mentions: v.optional(v.array(mentionInputValidator)),
  },
  handler: async (ctx, args) => {
    const { user, plano } = await getWritablePlanForComment(ctx, args.plano_id);
    const text = commentText(args.comentario);
    const hasMentionsArg = args.mentions !== undefined;
    const resolvedMentions: ResolvedMention[] =
      hasMentionsArg && args.mentions && args.mentions.length > 0
        ? resolveMentionsFromUsers(
            await getMentionableProjectUsers(ctx, plano.proyecto),
            args.comentario,
            text,
            args.mentions,
            (msg) => commentError("INVALID", msg),
          )
        : [];
    const fingerprint =
      hasMentionsArg && resolvedMentions.length > 0
        ? JSON.stringify([
            "plano-edit",
            args.plano_id,
            args.comentario_id,
            args.expectedRevision,
            text,
            resolvedMentions,
          ])
        : JSON.stringify([
            "plano-edit",
            args.plano_id,
            args.comentario_id,
            args.expectedRevision,
            text,
          ]);
    return commentOperation(
      ctx,
      user._id,
      plano.proyecto,
      args.operationId,
      fingerprint,
      async () => {
        const existing = await ctx.db.get(args.comentario_id);
        if (!existing) {
          commentError("DELETED", "El comentario ya fue eliminado.");
        }
        if (existing.plano_id !== plano._id) {
          commentError("DESTINATION", "El comentario pertenece a otro plano.");
        }
        if (existing.anotacion_id) {
          const annotation = await ctx.db.get(existing.anotacion_id);
          if (
            !annotation ||
            annotation.deleting_at ||
            annotation.plano_id !== plano._id
          ) {
            commentError(
              "DESTINATION",
              "La anotación del comentario ya no está disponible.",
            );
          }
        }
        if (!canManageRecord(user, existing.user_id)) {
          commentError(
            "FORBIDDEN",
            "Solo el autor o un administrador puede editar este comentario.",
          );
        }
        assertCommentRevision(existing.revision, args.expectedRevision);
        const mentionsChanged =
          hasMentionsArg &&
          !mentionsEqual(existing.mentioned_users, resolvedMentions);
        if (existing.comentario !== text || mentionsChanged) {
          const now = Date.now();
          const patch: {
            comentario: string;
            revision: number;
            updated_at: number;
            mentioned_user_ids?: Id<"users">[];
            mentioned_users?: ResolvedMention[];
          } = {
            comentario: text,
            revision: (existing.revision ?? 1) + 1,
            updated_at: now,
          };
          if (hasMentionsArg) {
            patch.mentioned_user_ids =
              resolvedMentions.length > 0
                ? resolvedMentions.map((m) => m.user_id)
                : undefined;
            patch.mentioned_users =
              resolvedMentions.length > 0 ? resolvedMentions : undefined;
          }
          await ctx.db.patch(args.comentario_id, patch);
          if (
            resolvedMentions.length > 0 ||
            (existing.mentioned_user_ids?.length ?? 0) > 0
          ) {
            const nextMentions = hasMentionsArg
              ? resolvedMentions
              : (existing.mentioned_users ?? []).map((m) => ({
                  user_id: m.user_id,
                }));
            await syncMentionNotificationsOnEdit(ctx, {
              module: "planos",
              proyecto: plano.proyecto,
              sourceEntityId: String(plano._id),
              sourceCommentId: String(existing._id),
              sourceSubId: existing.anotacion_id
                ? String(existing.anotacion_id)
                : undefined,
              targetTitle: plano.titulo,
              actor: user,
              text,
              mentions: nextMentions,
              updatedAt: now,
            });
          }
        }
        return args.comentario_id;
      },
    );
  },
});

export const removeComment = mutation({
  args: {
    comentario_id: v.id("plano_comentarios"),
    plano_id: v.id("planos"),
    expectedRevision: v.number(),
    operationId: v.string(),
  },
  handler: async (ctx, args) => {
    const { user, plano } = await getWritablePlanForComment(ctx, args.plano_id);
    return commentOperation(
      ctx,
      user._id,
      plano.proyecto,
      args.operationId,
      JSON.stringify([
        "plano-delete",
        args.plano_id,
        args.comentario_id,
        args.expectedRevision,
      ]),
      async () => {
        const comment = await ctx.db.get(args.comentario_id);
        if (!comment) {
          commentError("DELETED", "El comentario ya fue eliminado.");
        }
        if (comment.plano_id !== plano._id) {
          commentError("DESTINATION", "El comentario pertenece a otro plano.");
        }
        if (!canManageRecord(user, comment.user_id)) {
          commentError(
            "FORBIDDEN",
            "Solo el autor o un administrador puede eliminar este comentario.",
          );
        }
        assertCommentRevision(comment.revision, args.expectedRevision);
        await removeCommentNotifications(ctx, plano._id, comment._id);
        await ctx.db.delete(args.comentario_id);
        await adjustPlanCounters(ctx, comment.plano_id, { comments: -1 });
        return args.comentario_id;
      },
    );
  },
});
