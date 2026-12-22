import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./workspaceServer";
import {
  canUserAccessDesarrollo,
  getCurrentUserOrThrow,
} from "./permissions";
import { canViewRfi } from "./rfiRules";
import { deleteStorageIfUnreferenced } from "./documentos";
import { recordEntityHistory } from "./changeHistory";
import { mapReadBatches } from "./queryReads";

type AppCtx = QueryCtx | MutationCtx;

const MAX_PHOTO_SIZE = 20 * 1024 * 1024;
const ALLOWED_PHOTO_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const linkTargetTypeValidator = v.union(
  v.literal("tarea"),
  v.literal("rfi"),
  v.literal("plano"),
  v.literal("documento"),
  v.literal("foto"),
);

async function ensureProjectAccess(ctx: AppCtx, proyecto: Id<"desarrollos">) {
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

function canManageRecord(user: Doc<"users">, ownerId: Id<"users">) {
  return user.role === "admin" || user._id === ownerId;
}

async function getAnnotationAndPlan(
  ctx: AppCtx,
  anotacionId: Id<"plano_anotaciones">,
) {
  const annotation = await ctx.db.get(anotacionId);
  if (!annotation || annotation.deleting_at) {
    throw new Error("Anotación no encontrada");
  }
  const plano = await ctx.db.get(annotation.plano_id);
  if (!plano || plano.deleting_at) {
    throw new Error("Plano no encontrado");
  }
  const access = await ensureProjectAccess(ctx, plano.proyecto);
  return { annotation, plano, ...access };
}

async function adjustAnnotationLinkCount(
  ctx: MutationCtx,
  anotacionId: Id<"plano_anotaciones">,
  delta: number,
) {
  const annotation = await ctx.db.get(anotacionId);
  if (!annotation) return;
  const current = annotation.link_count ?? 0;
  await ctx.db.patch(anotacionId, {
    link_count: Math.max(0, current + delta),
  });
}

function optionalCaption(value: string | undefined) {
  const clean = value?.trim();
  if (!clean) return undefined;
  return clean.slice(0, 240);
}

export const getLinkableResources = query({
  args: { proyecto: v.id("desarrollos") },
  handler: async (ctx, args) => {
    const { user } = await ensureProjectAccess(ctx, args.proyecto);
    const [tareasRaw, rfisRaw, planosRaw, docsRaw] = await Promise.all([
      ctx.db
        .query("tareas")
        .withIndex("by_proyecto", (q) => q.eq("proyecto", args.proyecto))
        .collect(),
      ctx.db
        .query("rfis")
        .withIndex("by_proyecto_number", (q) => q.eq("proyecto", args.proyecto))
        .collect(),
      ctx.db
        .query("planos")
        .withIndex("by_proyecto_created", (q) => q.eq("proyecto", args.proyecto))
        .order("desc")
        .collect(),
      ctx.db
        .query("documentos")
        .withIndex("by_proyecto_uploaded", (q) => q.eq("proyecto", args.proyecto))
        .order("desc")
        .take(200),
    ]);

    const tareas = tareasRaw
      .filter((task) => task.status !== "Cancelada")
      .sort((a, b) => b.created_at - a.created_at)
      .slice(0, 150)
      .map((task) => ({
        _id: task._id,
        titulo: task.titulo,
        status: task.status,
        prioridad: task.prioridad,
        fecha_limite: task.fecha_limite,
      }));

    const rfis = rfisRaw
      .filter((rfi) => canViewRfi(user, rfi))
      .sort((a, b) => b.number - a.number || b.revision_number - a.revision_number)
      .slice(0, 150)
      .map((rfi) => ({
        _id: rfi._id,
        code: `${rfi.prefix}-${String(rfi.number).padStart(3, "0")}`,
        subject: rfi.subject,
        status: rfi.status,
        drawing_number: rfi.drawing_number,
      }));

    const planos = planosRaw
      .filter((plano) => !plano.deleting_at)
      .slice(0, 150)
      .map((plano) => ({
        _id: plano._id,
        titulo: plano.titulo,
        numero: plano.numero,
        disciplina: plano.disciplina,
        revision: plano.revision,
        status: plano.status,
      }));

    const activeDocs = docsRaw.filter((doc) => !doc.deleted_at);
    const documentos = activeDocs
      .filter((doc) => !doc.bitacora_id)
      .slice(0, 120)
      .map((doc) => ({
        _id: doc._id,
        nombre: doc.nombre,
        type: doc.mime_type || doc.type,
        size: doc.size,
      }));

    const fotoCandidates = activeDocs
      .filter(
        (doc) =>
          Boolean(doc.bitacora_id) ||
          (doc.mime_type || doc.type || "").toLowerCase().startsWith("image/"),
      )
      .slice(0, 80);

    const fotos = await mapReadBatches(fotoCandidates, async (doc) => ({
      _id: doc._id,
      nombre: doc.nombre,
      descripcion: doc.descripcion,
      url: doc.storage_id ? await ctx.storage.getUrl(doc.storage_id) : doc.image || null,
      uploaded_at: doc.uploaded_at,
    }));

    return { tareas, rfis, planos, documentos, fotos };
  },
});

export const getByPlan = query({
  args: { plano_id: v.id("planos") },
  handler: async (ctx, args) => {
    const plano = await ctx.db.get(args.plano_id);
    if (!plano || plano.deleting_at) throw new Error("Plano no encontrado");
    const { user } = await ensureProjectAccess(ctx, plano.proyecto);

    const links = await ctx.db
      .query("plano_anotacion_vinculos")
      .withIndex("by_plano", (q) => q.eq("plano_id", args.plano_id))
      .collect();

    const enriched = await mapReadBatches(links, async (link) => {
      if (link.target_type === "tarea") {
        const taskId = ctx.db.normalizeId("tareas", link.target_id);
        const task = taskId ? await ctx.db.get(taskId) : null;
        return {
          ...link,
          resolved: task
            ? {
                exists: true,
                title: task.titulo,
                subtitle: task.prioridad ? `Prioridad ${task.prioridad}` : undefined,
                status: task.status,
                url: null as string | null,
                mime_type: null as string | null,
              }
            : { exists: false, title: "Tarea eliminada", status: "Eliminada", url: null, mime_type: null },
        };
      }

      if (link.target_type === "rfi") {
        const rfiId = ctx.db.normalizeId("rfis", link.target_id);
        const rfi = rfiId ? await ctx.db.get(rfiId) : null;
        if (!rfi || !canViewRfi(user, rfi)) {
          return {
            ...link,
            resolved: {
              exists: false,
              title: rfi ? "RFI privado" : "RFI eliminado",
              status: rfi ? "Sin acceso" : "Eliminado",
              url: null as string | null,
              mime_type: null as string | null,
            },
          };
        }
        return {
          ...link,
          resolved: {
            exists: true,
            title: `${rfi.prefix}-${String(rfi.number).padStart(3, "0")} · ${rfi.subject}`,
            subtitle: rfi.drawing_number ? `Plano ${rfi.drawing_number}` : undefined,
            status: rfi.status,
            url: null as string | null,
            mime_type: null as string | null,
          },
        };
      }

      if (link.target_type === "plano") {
        const targetPlanId = ctx.db.normalizeId("planos", link.target_id);
        const targetPlan = targetPlanId ? await ctx.db.get(targetPlanId) : null;
        return {
          ...link,
          resolved:
            targetPlan && !targetPlan.deleting_at
              ? {
                  exists: true,
                  title: targetPlan.titulo,
                  subtitle: [
                    targetPlan.numero,
                    targetPlan.revision ? `Rev. ${targetPlan.revision}` : undefined,
                    link.target_page ? `Pág. ${link.target_page}` : undefined,
                  ]
                    .filter(Boolean)
                    .join(" · "),
                  status: targetPlan.status,
                  url: null as string | null,
                  mime_type: targetPlan.type,
                }
              : { exists: false, title: "Plano eliminado", status: "Eliminado", url: null, mime_type: null },
        };
      }

      if (link.target_type === "documento") {
        const docId = ctx.db.normalizeId("documentos", link.target_id);
        const doc = docId ? await ctx.db.get(docId) : null;
        const url = doc?.storage_id ? await ctx.storage.getUrl(doc.storage_id) : doc?.image || null;
        return {
          ...link,
          resolved:
            doc && !doc.deleted_at
              ? {
                  exists: true,
                  title: doc.nombre,
                  subtitle: doc.descripcion || undefined,
                  status: undefined as string | undefined,
                  url,
                  mime_type: doc.mime_type || doc.type,
                }
              : { exists: false, title: "Documento eliminado", status: "Eliminado", url: null, mime_type: null },
        };
      }

      // foto: either direct upload (storage_id) or existing documento from Bitácora
      if (link.storage_id) {
        const url = await ctx.storage.getUrl(link.storage_id);
        return {
          ...link,
          resolved: {
            exists: Boolean(url),
            title: link.caption || "Foto adjunta",
            subtitle: "Adjunta en anotación",
            status: undefined as string | undefined,
            url,
            mime_type: "image/*",
          },
        };
      }
      const photoDocId = ctx.db.normalizeId("documentos", link.target_id);
      const photoDoc = photoDocId ? await ctx.db.get(photoDocId) : null;
      const url = photoDoc?.storage_id
        ? await ctx.storage.getUrl(photoDoc.storage_id)
        : photoDoc?.image || null;
      return {
        ...link,
        resolved:
          photoDoc && !photoDoc.deleted_at
            ? {
                exists: true,
                title: link.caption || photoDoc.nombre,
                subtitle: photoDoc.bitacora_id ? "Foto de bitácora" : "Imagen del proyecto",
                status: undefined as string | undefined,
                url,
                mime_type: photoDoc.mime_type || photoDoc.type,
              }
            : { exists: false, title: "Foto eliminada", status: "Eliminada", url: null, mime_type: null },
      };
    });

    return enriched.sort((a, b) => b.created_at - a.created_at);
  },
});

export const getPlansLinkingToTarget = query({
  args: {
    proyecto: v.id("desarrollos"),
    target_type: linkTargetTypeValidator,
    target_id: v.string(),
  },
  handler: async (ctx, args) => {
    await ensureProjectAccess(ctx, args.proyecto);
    const links = await ctx.db
      .query("plano_anotacion_vinculos")
      .withIndex("by_proyecto_target", (q) =>
        q
          .eq("proyecto", args.proyecto)
          .eq("target_type", args.target_type)
          .eq("target_id", args.target_id),
      )
      .collect();

    const rows = await mapReadBatches(links, async (link) => {
      const [plano, annotation] = await Promise.all([
        ctx.db.get(link.plano_id),
        ctx.db.get(link.anotacion_id),
      ]);
      if (!plano || plano.deleting_at || !annotation || annotation.deleting_at) {
        return null;
      }
      return {
        link_id: link._id,
        plano_id: plano._id,
        plano_titulo: plano.titulo,
        plano_numero: plano.numero,
        plano_revision: plano.revision,
        anotacion_id: annotation._id,
        pagina: annotation.pagina,
        anotacion_comentario: annotation.comentario,
        anotacion_status: annotation.status,
      };
    });

    return rows.filter((row): row is NonNullable<typeof row> => row !== null);
  },
});

export const linkEntity = mutation({
  args: {
    anotacion_id: v.id("plano_anotaciones"),
    target_type: linkTargetTypeValidator,
    target_id: v.string(),
    target_page: v.optional(v.number()),
    caption: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { annotation, plano, user } = await getAnnotationAndPlan(ctx, args.anotacion_id);
    await ensureProjectWriteAccess(ctx, plano.proyecto);

    const targetId = args.target_id.trim();
    if (!targetId) throw new Error("El elemento a vincular es obligatorio");

    if (args.target_type === "tarea") {
      const id = ctx.db.normalizeId("tareas", targetId);
      const task = id ? await ctx.db.get(id) : null;
      if (!task || task.proyecto !== plano.proyecto) {
        throw new Error("La tarea no existe o no pertenece a este proyecto");
      }
    } else if (args.target_type === "rfi") {
      const id = ctx.db.normalizeId("rfis", targetId);
      const rfi = id ? await ctx.db.get(id) : null;
      if (!rfi || rfi.proyecto !== plano.proyecto) {
        throw new Error("El RFI no existe o no pertenece a este proyecto");
      }
    } else if (args.target_type === "plano") {
      const id = ctx.db.normalizeId("planos", targetId);
      const targetPlan = id ? await ctx.db.get(id) : null;
      if (!targetPlan || targetPlan.deleting_at || targetPlan.proyecto !== plano.proyecto) {
        throw new Error("El plano destino no existe o no pertenece a este proyecto");
      }
      if (args.target_page !== undefined && (!Number.isInteger(args.target_page) || args.target_page < 1)) {
        throw new Error("La página destino no es válida");
      }
    } else if (args.target_type === "documento" || args.target_type === "foto") {
      const id = ctx.db.normalizeId("documentos", targetId);
      const doc = id ? await ctx.db.get(id) : null;
      if (!doc || doc.deleted_at || doc.proyecto !== plano.proyecto) {
        throw new Error("El archivo no existe o no pertenece a este proyecto");
      }
    }

    const existingLinks = await ctx.db
      .query("plano_anotacion_vinculos")
      .withIndex("by_anotacion", (q) => q.eq("anotacion_id", annotation._id))
      .collect();
    const duplicate = existingLinks.find(
      (item) =>
        item.target_type === args.target_type &&
        item.target_id === targetId &&
        (item.target_page ?? undefined) === (args.target_page ?? undefined),
    );
    if (duplicate) return duplicate._id;

    const linkId = await ctx.db.insert("plano_anotacion_vinculos", {
      proyecto: plano.proyecto,
      plano_id: plano._id,
      anotacion_id: annotation._id,
      target_type: args.target_type,
      target_id: targetId,
      target_page: args.target_type === "plano" ? args.target_page ?? 1 : undefined,
      caption: optionalCaption(args.caption),
      created_by_id: user._id,
      created_by_name: user.name?.trim() || user.email,
      created_at: Date.now(),
    });

    await adjustAnnotationLinkCount(ctx, annotation._id, 1);
    await recordEntityHistory(ctx, {
      entity_type: "plano",
      entity_id: String(plano._id),
      entity_label: plano.titulo,
      proyecto: plano.proyecto,
      action: "updated",
      changes: [{
        field: "vinculo",
        new_value: `${args.target_type}: ${optionalCaption(args.caption) || targetId}`,
      }],
      actor: user,
    });
    return linkId;
  },
});

export const attachPhotoToAnnotation = mutation({
  args: {
    anotacion_id: v.id("plano_anotaciones"),
    storage_id: v.id("_storage"),
    nombre: v.string(),
    type: v.string(),
    size: v.number(),
    caption: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { annotation, plano, user } = await getAnnotationAndPlan(ctx, args.anotacion_id);
    await ensureProjectWriteAccess(ctx, plano.proyecto);

    if (!ALLOWED_PHOTO_TYPES.has(args.type)) {
      throw new Error("Formato de imagen no compatible. Usa JPG, PNG o WebP");
    }
    if (!Number.isFinite(args.size) || args.size <= 0 || args.size > MAX_PHOTO_SIZE) {
      throw new Error("La foto debe pesar menos de 20 MB");
    }

    const label = optionalCaption(args.caption) || optionalCaption(args.nombre) || "Foto adjunta";
    const linkId = await ctx.db.insert("plano_anotacion_vinculos", {
      proyecto: plano.proyecto,
      plano_id: plano._id,
      anotacion_id: annotation._id,
      target_type: "foto",
      target_id: String(args.storage_id),
      storage_id: args.storage_id,
      caption: label,
      created_by_id: user._id,
      created_by_name: user.name?.trim() || user.email,
      created_at: Date.now(),
    });

    await adjustAnnotationLinkCount(ctx, annotation._id, 1);
    await recordEntityHistory(ctx, {
      entity_type: "plano",
      entity_id: String(plano._id),
      entity_label: plano.titulo,
      proyecto: plano.proyecto,
      action: "updated",
      changes: [{ field: "foto_adjunta", new_value: label }],
      actor: user,
    });
    return linkId;
  },
});

export const unlinkEntity = mutation({
  args: { link_id: v.id("plano_anotacion_vinculos") },
  handler: async (ctx, args) => {
    const link = await ctx.db.get(args.link_id);
    if (!link) throw new Error("Vínculo no encontrado");
    const { user } = await ensureProjectWriteAccess(ctx, link.proyecto);
    const plano = await ctx.db.get(link.plano_id);
    const isPlanOwner = Boolean(plano && plano.uploaded_by_id === user._id);
    if (!canManageRecord(user, link.created_by_id) && !isPlanOwner) {
      throw new Error("Solo el autor o un administrador puede quitar este vínculo");
    }

    await ctx.db.delete(link._id);
    await adjustAnnotationLinkCount(ctx, link.anotacion_id, -1);
    if (link.storage_id) {
      await deleteStorageIfUnreferenced(ctx, link.storage_id);
    }
    return { removed: true };
  },
});
