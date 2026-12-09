import { type MutationCtx, type QueryCtx } from "../../_generated/server";
import { paginationOptsValidator } from "convex/server";
import {
  assertCommentRevision,
  canWriteProgramComments,
  commentDates,
  commentError,
  commentText,
} from "../../commentRules";
import { commentOperation } from "../../commentOperations";
import {
  createMentionNotifications,
  getMentionableProjectUsers,
  mentionInputValidator,
  removeMentionNotificationsByComment,
  resolveMentionsFromUsers,
  syncMentionNotificationsOnEdit,
  type ResolvedMention,
} from "../../mentions";
import { v } from "convex/values";
import { Doc, Id } from "../../_generated/dataModel";
import {
  assertCanWrite,
  checkDesarrolloAccess,
  getCurrentUserOrThrow,
} from "../../permissions";
import { mutationDef, queryDef } from "../endpointDef";
import { assertProjectAccess } from "./schedules";

export function programMentionsEqual(
  existing: Array<{ user_id: Id<"users">; start?: number; end?: number; label?: string }> | undefined,
  next: ResolvedMention[],
) {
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

// ============================================================
// COMENTARIOS (programa_obra_comentarios table)
// ============================================================

// Get all comentarios for a project
export async function commentParent(ctx: QueryCtx | MutationCtx, proyecto: Id<"desarrollos">, parentType: string, parentId: string) {
  const id = parentType === "partida" ? ctx.db.normalizeId("programa_obra", parentId)
    : parentType === "familia" ? ctx.db.normalizeId("programa_obra_detalle", parentId) : null;
  const parent = id ? await ctx.db.get(id) : null;
  if (!parent || parent.proyecto !== proyecto || parent.archived) return null;
  if (parentType === "familia" && "programa_obra_id" in parent) {
    const schedule = await ctx.db.get(parent.programa_obra_id);
    if (parent.nivel !== 2 || !schedule || schedule.archived || schedule.proyecto !== proyecto) return null;
  }
  return parent;
}

export async function commentTargetTitle(
  ctx: QueryCtx | MutationCtx,
  parentType: string,
  parent: Doc<"programa_obra"> | Doc<"programa_obra_detalle">,
) {
  if (parentType === "partida" && "partida_id" in parent) {
    const partida = await ctx.db.get(parent.partida_id);
    return partida?.nombre || "Partida del programa";
  }
  if ("familia" in parent) {
    return parent.partida ? `${parent.familia} · ${parent.partida}` : parent.familia;
  }
  return "Programa de Obra";
}

export const getComentarioContextDef = queryDef({
  args: { proyecto: v.id("desarrollos"), parent_type: v.string(), parent_id: v.string() },
  handler: async (ctx, args) => {
    const user = await getCurrentUserOrThrow(ctx);
    if (!await checkDesarrolloAccess(ctx, args.proyecto)) return { available: false, canWrite: false };
    const parent = await commentParent(ctx, args.proyecto, args.parent_type, args.parent_id);
    return { available: Boolean(parent), canWrite: Boolean(parent && canWriteProgramComments(user.role)) };
  },
});

export const getComentariosByProyectoDef = queryDef({
  args: {
    proyecto_id: v.id("desarrollos"),
  },
  handler: async (ctx, args) => {
    if (!await checkDesarrolloAccess(ctx, args.proyecto_id)) return [];
    return await ctx.db
      .query("programa_obra_comentarios")
      .withIndex("by_proyecto", (q) => q.eq("proyecto", args.proyecto_id))
      .collect();
  },
});

export const getComentariosByProyectoPaginatedDef = queryDef({
  args: {
    proyecto_id: v.id("desarrollos"),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    if (!await checkDesarrolloAccess(ctx, args.proyecto_id)) {
      return { page: [], isDone: true, continueCursor: "" };
    }
    return await ctx.db
      .query("programa_obra_comentarios")
      .withIndex("by_proyecto", (q) => q.eq("proyecto", args.proyecto_id))
      .order("desc")
      .paginate(args.paginationOpts);
  },
});

// Add a comentario to a partida (level 0) or familia (level 1)
export const addComentarioDef = mutationDef({
  args: {
    proyecto: v.id("desarrollos"),
    parent_type: v.string(), // "partida" | "familia"
    parent_id: v.string(),
    comentario: v.string(),
    fecha_inicio: v.string(), // DD/MM/YYYY
    fecha_fin: v.string(), // DD/MM/YYYY
    operation_id: v.string(),
    mentions: v.optional(v.array(mentionInputValidator)),
  },
  handler: async (ctx, args) => {
    const actor = await assertCanWrite(ctx);
    await assertProjectAccess(ctx, args.proyecto);
    if (args.parent_type !== "partida" && args.parent_type !== "familia") {
      throw new Error("Tipo de comentario inválido.");
    }
    const parent = await commentParent(ctx, args.proyecto, args.parent_type, args.parent_id);
    if (!parent) commentError("DESTINATION", "La partida o familia ya no está disponible en este proyecto.");
    const text = commentText(args.comentario);
    const dates = commentDates(args.fecha_inicio, args.fecha_fin);
    const resolvedMentions: ResolvedMention[] =
      args.mentions && args.mentions.length > 0
        ? resolveMentionsFromUsers(
            await getMentionableProjectUsers(ctx, args.proyecto),
            args.comentario,
            text,
            args.mentions,
            (msg) => commentError("INVALID", msg),
          )
        : [];
    const targetTitle = resolvedMentions.length > 0
      ? await commentTargetTitle(ctx, args.parent_type, parent)
      : "";

    const user = await ctx.auth.getUserIdentity();
    let userId: Id<"users"> | undefined;
    let userName: string | undefined;
    if (user) {
      const dbUser = await ctx.db
        .query("users")
        .withIndex("by_clerk_id", (q) => q.eq("clerkId", user.subject))
        .first();
      if (dbUser) {
        userId = dbUser._id;
        userName = dbUser.name;
      }
    }
    const fingerprint = resolvedMentions.length > 0
      ? JSON.stringify(["program-add", args.parent_type, args.parent_id, text, dates, resolvedMentions])
      : JSON.stringify(["program-add", args.parent_type, args.parent_id, text, dates]);
    return commentOperation(ctx, actor._id, args.proyecto, args.operation_id,
      fingerprint, async () => {
        const now = Date.now();
        const commentId = await ctx.db.insert("programa_obra_comentarios", {
          proyecto: args.proyecto,
          parent_type: args.parent_type,
          parent_id: args.parent_id,
          comentario: text,
          ...(resolvedMentions.length > 0
            ? {
                mentioned_user_ids: resolvedMentions.map((mention) => mention.user_id),
                mentioned_users: resolvedMentions,
              }
            : {}),
          ...dates,
          created_by_id: userId,
          created_by_name: userName,
          created_at: now,
          revision: 1,
        });
        if (resolvedMentions.length > 0) {
          await createMentionNotifications(ctx, {
            module: "programa_obra",
            proyecto: args.proyecto,
            sourceEntityId: args.parent_id,
            sourceCommentId: String(commentId),
            sourceSubId: args.parent_type,
            targetTitle,
            actor,
            text,
            mentions: resolvedMentions,
            createdAt: now,
          });
        }
        return commentId;
      });
  },
});

// Update a comentario (text and/or dates)
export const updateComentarioDef = mutationDef({
  args: {
    comentario_id: v.id("programa_obra_comentarios"),
    comentario: v.optional(v.string()),
    fecha_inicio: v.optional(v.string()),
    fecha_fin: v.optional(v.string()),
    proyecto: v.id("desarrollos"),
    parent_type: v.string(),
    parent_id: v.string(),
    expected_revision: v.number(),
    operation_id: v.string(),
    mentions: v.optional(v.array(mentionInputValidator)),
  },
  handler: async (ctx, args) => {
    const actor = await assertCanWrite(ctx);
    await assertProjectAccess(ctx, args.proyecto);
    const parent = await commentParent(ctx, args.proyecto, args.parent_type, args.parent_id);
    if (!parent) commentError("DESTINATION", "La partida o familia ya no está disponible en este proyecto.");
    const hasMentionsArg = args.mentions !== undefined;
    const mentionableUsers =
      hasMentionsArg && args.mentions && args.mentions.length > 0
        ? await getMentionableProjectUsers(ctx, args.proyecto)
        : null;
    const fingerprint = hasMentionsArg && args.mentions && args.mentions.length > 0
      ? JSON.stringify(["program-edit", args.parent_type, args.parent_id, args.comentario_id, args.expected_revision, args.comentario ?? null, args.fecha_inicio ?? null, args.fecha_fin ?? null, args.mentions])
      : JSON.stringify(["program-edit", args.parent_type, args.parent_id, args.comentario_id, args.expected_revision, args.comentario ?? null, args.fecha_inicio ?? null, args.fecha_fin ?? null]);
    await commentOperation(ctx, actor._id, args.proyecto, args.operation_id,
      fingerprint, async () => {
      const existing = await ctx.db.get(args.comentario_id);
      if (!existing) commentError("DELETED", "El comentario ya fue eliminado.");
      if (existing.proyecto !== args.proyecto || existing.parent_type !== args.parent_type || existing.parent_id !== args.parent_id) commentError("DESTINATION", "El comentario pertenece a otra partida o familia.");
      assertCommentRevision(existing.revision, args.expected_revision);
      const rawText = args.comentario ?? existing.comentario;
      const text = commentText(rawText);
      const dates = commentDates(args.fecha_inicio ?? existing.fecha_inicio, args.fecha_fin ?? existing.fecha_fin);
      const resolvedMentions: ResolvedMention[] =
        hasMentionsArg && args.mentions && args.mentions.length > 0
          ? resolveMentionsFromUsers(
              mentionableUsers!,
              rawText,
              text,
              args.mentions,
              (msg) => commentError("INVALID", msg),
            )
          : [];
      const mentionsChanged =
        hasMentionsArg && !programMentionsEqual(existing.mentioned_users, resolvedMentions);
      if (text !== existing.comentario || dates.fecha_inicio !== existing.fecha_inicio || dates.fecha_fin !== existing.fecha_fin || mentionsChanged) {
        const patch: {
          comentario: string;
          fecha_inicio: string;
          fecha_fin: string;
          revision: number;
          mentioned_user_ids?: Id<"users">[];
          mentioned_users?: ResolvedMention[];
        } = {
          comentario: text,
          ...dates,
          revision: (existing.revision ?? 1) + 1,
        };
        if (hasMentionsArg) {
          patch.mentioned_user_ids = resolvedMentions.length > 0 ? resolvedMentions.map((m) => m.user_id) : undefined;
          patch.mentioned_users = resolvedMentions.length > 0 ? resolvedMentions : undefined;
        }
        await ctx.db.patch(existing._id, patch);
        if (resolvedMentions.length > 0 || (existing.mentioned_user_ids?.length ?? 0) > 0) {
          const targetTitle = await commentTargetTitle(ctx, args.parent_type, parent);
          await syncMentionNotificationsOnEdit(ctx, {
            module: "programa_obra",
            proyecto: args.proyecto,
            sourceEntityId: args.parent_id,
            sourceCommentId: String(existing._id),
            sourceSubId: args.parent_type,
            targetTitle,
            actor,
            text,
            mentions: hasMentionsArg
              ? resolvedMentions
              : (existing.mentioned_users ?? []).map((m) => ({ user_id: m.user_id })),
            updatedAt: Date.now(),
          });
        }
      }
      return existing._id;
    });
    return { success: true };
  },
});

// Delete a comentario
export const deleteComentarioDef = mutationDef({
  args: {
    comentario_id: v.id("programa_obra_comentarios"),
    proyecto: v.id("desarrollos"),
    parent_type: v.string(),
    parent_id: v.string(),
    expected_revision: v.number(),
    operation_id: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await assertCanWrite(ctx);
    await assertProjectAccess(ctx, args.proyecto);
    if (!await commentParent(ctx, args.proyecto, args.parent_type, args.parent_id)) commentError("DESTINATION", "La partida o familia ya no está disponible en este proyecto.");
    await commentOperation(ctx, actor._id, args.proyecto, args.operation_id,
      JSON.stringify(["program-delete", args.parent_type, args.parent_id, args.comentario_id, args.expected_revision]), async () => {
      const existing = await ctx.db.get(args.comentario_id);
      if (!existing) commentError("DELETED", "El comentario ya fue eliminado.");
      if (existing.proyecto !== args.proyecto || existing.parent_type !== args.parent_type || existing.parent_id !== args.parent_id) commentError("DESTINATION", "El comentario pertenece a otra partida o familia.");
      assertCommentRevision(existing.revision, args.expected_revision);
      await removeMentionNotificationsByComment(ctx, "programa_obra", String(args.comentario_id));
      await ctx.db.delete(args.comentario_id);
      return args.comentario_id;
    });
    return { success: true };
  },
});
