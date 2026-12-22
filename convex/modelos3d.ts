import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./workspaceServer";
import {
  canUserAccessDesarrollo,
  getCurrentUserOrThrow,
} from "./permissions";
import { deleteStorageIfUnreferenced } from "./documentos";
import { mapReadBatches } from "./queryReads";

type AppCtx = QueryCtx | MutationCtx;

const MAX_MODEL_SIZE = 150 * 1024 * 1024;
const NATIVE_FORMATS = new Set(["ifc", "glb", "gltf", "obj"]);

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

function requiredText(value: string, label: string, maxLength: number) {
  const clean = value.trim();
  if (!clean) throw new Error(`${label} es obligatorio`);
  if (clean.length > maxLength) {
    throw new Error(`${label} no puede exceder ${maxLength} caracteres`);
  }
  return clean;
}

function optionalText(value: string | undefined, maxLength: number) {
  const clean = value?.trim();
  if (!clean) return undefined;
  if (clean.length > maxLength) {
    throw new Error(`El valor no puede exceder ${maxLength} caracteres`);
  }
  return clean;
}

export const getByProject = query({
  args: { proyecto: v.id("desarrollos") },
  handler: async (ctx, args) => {
    await ensureProjectAccess(ctx, args.proyecto);
    const models = await ctx.db
      .query("modelos_3d")
      .withIndex("by_proyecto_created", (q) => q.eq("proyecto", args.proyecto))
      .order("desc")
      .collect();

    return mapReadBatches(models, async (model) => ({
      ...model,
      url: await ctx.storage.getUrl(model.storage_id),
    }));
  },
});

export const getById = query({
  args: { modelo_id: v.id("modelos_3d") },
  handler: async (ctx, args) => {
    const model = await ctx.db.get(args.modelo_id);
    if (!model) return null;
    await ensureProjectAccess(ctx, model.proyecto);
    return {
      ...model,
      url: await ctx.storage.getUrl(model.storage_id),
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

export const create = mutation({
  args: {
    proyecto: v.id("desarrollos"),
    storage_id: v.id("_storage"),
    nombre_archivo: v.string(),
    nombre: v.string(),
    disciplina: v.optional(v.string()),
    revision: v.optional(v.string()),
    formato: v.union(
      v.literal("ifc"),
      v.literal("glb"),
      v.literal("gltf"),
      v.literal("obj"),
      v.literal("rvt"),
      v.literal("skp"),
    ),
    size: v.number(),
  },
  handler: async (ctx, args) => {
    const { user } = await ensureProjectWriteAccess(ctx, args.proyecto);
    if (!NATIVE_FORMATS.has(args.formato)) {
      throw new Error(
        `El formato .${args.formato.toUpperCase()} requiere Autodesk APS. Exporta el modelo a .IFC o .GLB para abrirlo en el visor 3D nativo.`,
      );
    }
    if (!Number.isFinite(args.size) || args.size <= 0 || args.size > MAX_MODEL_SIZE) {
      throw new Error("El modelo debe pesar menos de 150 MB");
    }

    return ctx.db.insert("modelos_3d", {
      proyecto: args.proyecto,
      nombre: requiredText(args.nombre, "El nombre del modelo", 160),
      disciplina: optionalText(args.disciplina, 80),
      revision: optionalText(args.revision, 40),
      formato: args.formato,
      provider: "native_3d",
      storage_id: args.storage_id,
      nombre_archivo: requiredText(args.nombre_archivo, "El nombre del archivo", 240),
      size: args.size,
      translation_status: "ready",
      uploaded_by_id: user._id,
      uploaded_by_name: user.name?.trim() || user.email,
      created_at: Date.now(),
    });
  },
});

export const updateMetadata = mutation({
  args: {
    modelo_id: v.id("modelos_3d"),
    nombre: v.string(),
    disciplina: v.optional(v.string()),
    revision: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const model = await ctx.db.get(args.modelo_id);
    if (!model) throw new Error("Modelo 3D no encontrado");
    const { user } = await ensureProjectWriteAccess(ctx, model.proyecto);
    if (!canManageRecord(user, model.uploaded_by_id)) {
      throw new Error("Solo el autor o un administrador puede editar este modelo");
    }
    await ctx.db.patch(model._id, {
      nombre: requiredText(args.nombre, "El nombre del modelo", 160),
      disciplina: optionalText(args.disciplina, 80),
      revision: optionalText(args.revision, 40),
      updated_at: Date.now(),
    });
    return model._id;
  },
});

export const remove = mutation({
  args: { modelo_id: v.id("modelos_3d") },
  handler: async (ctx, args) => {
    const model = await ctx.db.get(args.modelo_id);
    if (!model) throw new Error("Modelo 3D no encontrado");
    const { user } = await ensureProjectWriteAccess(ctx, model.proyecto);
    if (!canManageRecord(user, model.uploaded_by_id)) {
      throw new Error("Solo el autor o un administrador puede eliminar este modelo");
    }
    await ctx.db.delete(model._id);
    await deleteStorageIfUnreferenced(ctx, model.storage_id);
    return { deleted: true };
  },
});
