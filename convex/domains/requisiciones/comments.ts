import { v } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { commentOperation } from "../../commentOperations";
import {
  assertCommentRevision,
  commentError,
  commentText,
} from "../../commentRules";
import {
  createMentionNotifications,
  getMentionableRequisicionUsers,
  mentionInputValidator,
  mentionsEqual,
  removeMentionNotificationsByComment,
  resolveMentionsFromUsers,
  syncMentionNotificationsOnEdit,
  type ResolvedMention,
} from "../../mentions";
import { canUserAccessDesarrollo, getCurrentUserOrThrow } from "../../permissions";
import { mutationDef, queryDef } from "../endpointDef";

function canWriteRequisicionComment(role: string) {
  return role !== "viewer";
}

function canManageRequisicionComment(
  role: string,
  userId: Id<"users">,
  authorId: Id<"users">,
) {
  return role !== "viewer" && (role === "admin" || userId === authorId);
}

function requisicionTargetTitle(requisicion: Doc<"requisiciones">) {
  return requisicion.folio
    ? `Requisición ${requisicion.folio}`
    : "Requisición";
}

async function getAccessibleRequisicion(
  ctx: QueryCtx | MutationCtx,
  requisicionId: Id<"requisiciones">,
  actor: Doc<"users">,
) {
  const requisicion = await ctx.db.get(requisicionId);
  if (!requisicion) return null;
  const project = await ctx.db.get(requisicion.proyecto);
  if (!project || !canUserAccessDesarrollo(actor, project)) return null;
  if (actor.role === "contratista" && requisicion.solicitante_id !== actor._id) {
    return null;
  }
  return requisicion;
}

export const getCommentsDef = queryDef({
  args: {
    requisicion_id: v.id("requisiciones"),
  },
  handler: async (ctx, args) => {
    const actor = await getCurrentUserOrThrow(ctx);
    const requisicion = await getAccessibleRequisicion(
      ctx,
      args.requisicion_id,
      actor,
    );
    if (!requisicion) {
      return { available: false, canCreate: false, comments: [] };
    }
    const comments = await ctx.db
      .query("requisicion_comments")
      .withIndex("by_requisicion", (q) =>
        q.eq("requisicion_id", args.requisicion_id),
      )
      .collect();
    return {
      available: true,
      canCreate: canWriteRequisicionComment(actor.role),
      comments: comments
        .sort((a, b) => a.created_at - b.created_at)
        .map((comment) => ({
          ...comment,
          revision: comment.revision ?? 1,
          can_manage: canManageRequisicionComment(
            actor.role,
            actor._id,
            comment.user_id,
          ),
        })),
    };
  },
});

export const addCommentDef = mutationDef({
  args: {
    requisicion_id: v.id("requisiciones"),
    comment: v.string(),
    operationId: v.string(),
    mentions: v.optional(v.array(mentionInputValidator)),
  },
  handler: async (ctx, args) => {
    const actor = await getCurrentUserOrThrow(ctx);
    if (!canWriteRequisicionComment(actor.role)) {
      commentError(
        "FORBIDDEN",
        "No tienes permiso para publicar o modificar comentarios.",
      );
    }
    const requisicion = await getAccessibleRequisicion(
      ctx,
      args.requisicion_id,
      actor,
    );
    if (!requisicion) {
      commentError(
        "DESTINATION",
        "La requisición ya no está disponible o perdiste el acceso.",
      );
    }
    const text = commentText(args.comment);
    const resolvedMentions: ResolvedMention[] =
      args.mentions && args.mentions.length > 0
        ? resolveMentionsFromUsers(
            await getMentionableRequisicionUsers(ctx, requisicion._id),
            args.comment,
            text,
            args.mentions,
            (msg) => commentError("INVALID", msg),
          )
        : [];
    const fingerprint =
      resolvedMentions.length > 0
        ? JSON.stringify([
            "requisicion-add",
            args.requisicion_id,
            text,
            resolvedMentions,
          ])
        : JSON.stringify(["requisicion-add", args.requisicion_id, text]);

    return commentOperation(
      ctx,
      actor._id,
      requisicion.proyecto,
      args.operationId,
      fingerprint,
      async () => {
        const now = Date.now();
        const commentId = await ctx.db.insert("requisicion_comments", {
          requisicion_id: requisicion._id,
          proyecto: requisicion.proyecto,
          user_id: actor._id,
          user_name: actor.name || actor.email,
          comment: text,
          ...(resolvedMentions.length > 0
            ? {
                mentioned_user_ids: resolvedMentions.map((m) => m.user_id),
                mentioned_users: resolvedMentions,
              }
            : {}),
          created_at: now,
          revision: 1,
        });
        if (resolvedMentions.length > 0) {
          await createMentionNotifications(ctx, {
            module: "requisiciones",
            proyecto: requisicion.proyecto,
            sourceEntityId: String(requisicion._id),
            sourceCommentId: String(commentId),
            targetTitle: requisicionTargetTitle(requisicion),
            actor,
            text,
            mentions: resolvedMentions,
            createdAt: now,
          });
        }
        return commentId;
      },
    );
  },
});

export const editCommentDef = mutationDef({
  args: {
    commentId: v.id("requisicion_comments"),
    requisicion_id: v.id("requisiciones"),
    comment: v.string(),
    expectedRevision: v.number(),
    operationId: v.string(),
    mentions: v.optional(v.array(mentionInputValidator)),
  },
  handler: async (ctx, args) => {
    const actor = await getCurrentUserOrThrow(ctx);
    if (!canWriteRequisicionComment(actor.role)) {
      commentError(
        "FORBIDDEN",
        "No tienes permiso para editar comentarios.",
      );
    }
    const requisicion = await getAccessibleRequisicion(
      ctx,
      args.requisicion_id,
      actor,
    );
    if (!requisicion) {
      commentError(
        "DESTINATION",
        "La requisición ya no está disponible o perdiste el acceso.",
      );
    }
    const text = commentText(args.comment);
    const hasMentionsArg = args.mentions !== undefined;
    const resolvedMentions: ResolvedMention[] =
      hasMentionsArg && args.mentions && args.mentions.length > 0
        ? resolveMentionsFromUsers(
            await getMentionableRequisicionUsers(ctx, requisicion._id),
            args.comment,
            text,
            args.mentions,
            (msg) => commentError("INVALID", msg),
          )
        : [];
    const fingerprint =
      hasMentionsArg && resolvedMentions.length > 0
        ? JSON.stringify([
            "requisicion-edit",
            args.requisicion_id,
            args.commentId,
            args.expectedRevision,
            text,
            resolvedMentions,
          ])
        : JSON.stringify([
            "requisicion-edit",
            args.requisicion_id,
            args.commentId,
            args.expectedRevision,
            text,
          ]);

    return commentOperation(
      ctx,
      actor._id,
      requisicion.proyecto,
      args.operationId,
      fingerprint,
      async () => {
        const existing = await ctx.db.get(args.commentId);
        if (!existing) {
          commentError("DELETED", "El comentario ya fue eliminado.");
        }
        if (existing.requisicion_id !== requisicion._id) {
          commentError(
            "DESTINATION",
            "El comentario pertenece a otra requisición.",
          );
        }
        if (
          !canManageRequisicionComment(actor.role, actor._id, existing.user_id)
        ) {
          commentError(
            "FORBIDDEN",
            "Solo el autor o un administrador puede editar este comentario.",
          );
        }
        assertCommentRevision(existing.revision, args.expectedRevision);
        const mentionsChanged =
          hasMentionsArg &&
          !mentionsEqual(existing.mentioned_users, resolvedMentions);
        if (existing.comment !== text || mentionsChanged) {
          const now = Date.now();
          const patch: {
            comment: string;
            revision: number;
            updated_at: number;
            mentioned_user_ids?: Id<"users">[];
            mentioned_users?: ResolvedMention[];
          } = {
            comment: text,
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
          await ctx.db.patch(args.commentId, patch);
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
              module: "requisiciones",
              proyecto: requisicion.proyecto,
              sourceEntityId: String(requisicion._id),
              sourceCommentId: String(existing._id),
              targetTitle: requisicionTargetTitle(requisicion),
              actor,
              text,
              mentions: nextMentions,
              updatedAt: now,
            });
          }
        }
        return args.commentId;
      },
    );
  },
});

export const deleteCommentDef = mutationDef({
  args: {
    commentId: v.id("requisicion_comments"),
    requisicion_id: v.id("requisiciones"),
    expectedRevision: v.number(),
    operationId: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await getCurrentUserOrThrow(ctx);
    if (!canWriteRequisicionComment(actor.role)) {
      commentError(
        "FORBIDDEN",
        "No tienes permiso para eliminar comentarios.",
      );
    }
    const requisicion = await getAccessibleRequisicion(
      ctx,
      args.requisicion_id,
      actor,
    );
    if (!requisicion) {
      commentError(
        "DESTINATION",
        "La requisición ya no está disponible o perdiste el acceso.",
      );
    }
    return commentOperation(
      ctx,
      actor._id,
      requisicion.proyecto,
      args.operationId,
      JSON.stringify([
        "requisicion-delete",
        args.requisicion_id,
        args.commentId,
        args.expectedRevision,
      ]),
      async () => {
        const comment = await ctx.db.get(args.commentId);
        if (!comment) {
          commentError("DELETED", "El comentario ya fue eliminado.");
        }
        if (comment.requisicion_id !== requisicion._id) {
          commentError(
            "DESTINATION",
            "El comentario pertenece a otra requisición.",
          );
        }
        if (
          !canManageRequisicionComment(actor.role, actor._id, comment.user_id)
        ) {
          commentError(
            "FORBIDDEN",
            "Solo el autor o un administrador puede eliminar este comentario.",
          );
        }
        assertCommentRevision(comment.revision, args.expectedRevision);
        await removeMentionNotificationsByComment(
          ctx,
          "requisiciones",
          String(args.commentId),
        );
        await ctx.db.delete(args.commentId);
        return args.commentId;
      },
    );
  },
});
