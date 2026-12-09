import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { assertSalesProjectAccess } from "./documentos";
import {
  canUserAccessDesarrollo,
  getCurrentUserOrThrow,
  hasAdminAccess,
} from "./permissions";
import {
  entityHistoryActionValidator,
  entityHistoryChangeValidator,
  entityHistoryTypeValidator,
} from "./schemas/changeHistory";

export {
  entityHistoryActionValidator,
  entityHistoryChangeValidator,
  entityHistoryTypeValidator,
};

export type EntityHistoryType =
  | "partida"
  | "transaccion"
  | "ingreso"
  | "proveedor"
  | "plano"
  | "sales_partida"
  | "sales_transaccion";

export type EntityHistoryAction =
  | "created"
  | "updated"
  | "deleted"
  | "status_changed"
  | "file_replaced"
  | "moved"
  | "archived"
  | "reactivated"
  | "merged"
  | "annotation_created"
  | "annotation_resolved"
  | "annotation_reopened"
  | "annotation_deleted";

export type EntityHistoryChange = {
  field: string;
  old_value?: string;
  new_value?: string;
};

const NON_FINANCIAL_ROLES = new Set(["contratista", "almacenista"]);
const PROJECT_AUDIT_FINANCIAL_TYPES: readonly EntityHistoryType[] = [
  "partida",
  "transaccion",
  "ingreso",
  "plano",
];
const SALES_AUDIT_TYPES: readonly EntityHistoryType[] = [
  "sales_partida",
  "sales_transaccion",
];

function sortObjectKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortObjectKeys);
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entryValue]) => entryValue !== undefined)
      .sort(([left], [right]) => left.localeCompare(right));
    return Object.fromEntries(entries.map(([key, entryValue]) => [key, sortObjectKeys(entryValue)]));
  }
  return value;
}

/** Converts an arbitrary field value into a deterministic string representation for diffs. */
export function serializeHistoryValue(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed === "" ? undefined : trimmed;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : undefined;
  }
  if (typeof value === "boolean") {
    return String(value);
  }
  return JSON.stringify(sortObjectKeys(value));
}

/** Computes changed field diffs between `before` and `after` snapshots. */
export function diffFields<T extends Record<string, unknown>>(
  before: Partial<T>,
  after: Partial<T>,
  fields: readonly (keyof T & string)[],
): EntityHistoryChange[] {
  const changes: EntityHistoryChange[] = [];
  for (const field of fields) {
    const oldValue = serializeHistoryValue(before[field]);
    const newValue = serializeHistoryValue(after[field]);
    if (oldValue !== newValue) {
      changes.push({
        field,
        ...(oldValue !== undefined ? { old_value: oldValue } : {}),
        ...(newValue !== undefined ? { new_value: newValue } : {}),
      });
    }
  }
  return changes;
}

/** Inserts an audit entry into `entity_change_history`, skipping empty no-op updates. */
export async function recordEntityHistory(
  ctx: MutationCtx,
  input: {
    entity_type: EntityHistoryType;
    entity_id: string;
    entity_label?: string;
    proyecto?: Id<"desarrollos">;
    sales_proyecto?: Id<"sales_projects">;
    organization_id?: string;
    action: EntityHistoryAction;
    changes?: EntityHistoryChange[];
    reason?: string;
    actor: { _id: Id<"users">; name: string };
  },
) {
  const reason = input.reason?.trim() || undefined;
  const changes = input.changes?.filter(
    (change) => change.old_value !== change.new_value,
  );
  if (input.action === "updated" && (!changes || changes.length === 0) && !reason) {
    return null;
  }

  return await ctx.db.insert("entity_change_history", {
    entity_type: input.entity_type,
    entity_id: input.entity_id,
    entity_label: input.entity_label?.trim() || undefined,
    proyecto: input.proyecto,
    sales_proyecto: input.sales_proyecto,
    organization_id: input.organization_id,
    action: input.action,
    changes: changes && changes.length > 0 ? changes : undefined,
    reason,
    actor_id: input.actor._id,
    actor_name: input.actor.name,
    created_at: Date.now(),
  });
}

async function resolveProyectoForEntity(
  ctx: QueryCtx,
  entityType: "partida" | "transaccion" | "ingreso" | "plano",
  entityId: string,
): Promise<Id<"desarrollos"> | null> {
  if (entityType === "partida") {
    const id = ctx.db.normalizeId("partidas", entityId);
    const doc = id ? await ctx.db.get(id) : null;
    if (doc?.proyecto) return doc.proyecto;
  } else if (entityType === "transaccion") {
    const id = ctx.db.normalizeId("transacciones", entityId);
    const doc = id ? await ctx.db.get(id) : null;
    if (doc?.proyecto) return doc.proyecto;
  } else if (entityType === "ingreso") {
    const id = ctx.db.normalizeId("ingresos", entityId);
    const doc = id ? await ctx.db.get(id) : null;
    if (doc?.proyecto) return doc.proyecto;
  } else if (entityType === "plano") {
    const id = ctx.db.normalizeId("planos", entityId);
    const doc = id ? await ctx.db.get(id) : null;
    if (doc?.proyecto) return doc.proyecto;
  }

  const latest = await ctx.db
    .query("entity_change_history")
    .withIndex("by_entity_created", (q) =>
      q.eq("entity_type", entityType).eq("entity_id", entityId),
    )
    .order("desc")
    .first();
  return latest?.proyecto ?? null;
}

async function resolveSalesProyectoForEntity(
  ctx: QueryCtx,
  entityType: "sales_partida" | "sales_transaccion",
  entityId: string,
): Promise<Id<"sales_projects"> | null> {
  if (entityType === "sales_partida") {
    const id = ctx.db.normalizeId("sales_partidas", entityId);
    const doc = id ? await ctx.db.get(id) : null;
    if (doc?.sales_proyecto) return doc.sales_proyecto;
  } else {
    const id = ctx.db.normalizeId("sales_transacciones", entityId);
    const doc = id ? await ctx.db.get(id) : null;
    if (doc?.sales_proyecto) return doc.sales_proyecto;
  }

  const latest = await ctx.db
    .query("entity_change_history")
    .withIndex("by_entity_created", (q) =>
      q.eq("entity_type", entityType).eq("entity_id", entityId),
    )
    .order("desc")
    .first();
  return latest?.sales_proyecto ?? null;
}

function clampHistoryLimit(limit: number | undefined, defaultLimit = 100, maxLimit = 250) {
  return Math.min(Math.max(limit ?? defaultLimit, 1), maxLimit);
}

export const getEntityHistory = query({
  args: {
    entity_type: entityHistoryTypeValidator,
    entity_id: v.string(),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await getCurrentUserOrThrow(ctx);

    if (args.entity_type === "proveedor") {
      if (!hasAdminAccess(user)) {
        throw new Error("No tienes permisos para consultar el historial de proveedores.");
      }
    } else if (
      args.entity_type === "partida" ||
      args.entity_type === "transaccion" ||
      args.entity_type === "ingreso" ||
      args.entity_type === "plano"
    ) {
      if (args.entity_type !== "plano" && NON_FINANCIAL_ROLES.has(user.role)) {
        throw new Error("No tienes permisos para consultar este historial.");
      }
      const proyectoId = await resolveProyectoForEntity(
        ctx,
        args.entity_type,
        args.entity_id,
      );
      if (!proyectoId) return [];
      const desarrollo = await ctx.db.get(proyectoId);
      if (!desarrollo || !canUserAccessDesarrollo(user, desarrollo)) {
        throw new Error("No tienes acceso al proyecto de este historial.");
      }
    } else {
      if (NON_FINANCIAL_ROLES.has(user.role)) {
        throw new Error("No tienes permisos para consultar este historial.");
      }
      const salesProyectoId = await resolveSalesProyectoForEntity(
        ctx,
        args.entity_type,
        args.entity_id,
      );
      if (!salesProyectoId) return [];
      await assertSalesProjectAccess(ctx, salesProyectoId);
    }

    return await ctx.db
      .query("entity_change_history")
      .withIndex("by_entity_created", (q) =>
        q.eq("entity_type", args.entity_type).eq("entity_id", args.entity_id),
      )
      .order("desc")
      .take(clampHistoryLimit(args.limit, 100, 250));
  },
});

export const getProjectAuditHistory = query({
  args: {
    proyecto: v.id("desarrollos"),
    entity_types: v.optional(v.array(entityHistoryTypeValidator)),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await getCurrentUserOrThrow(ctx);
    const desarrollo = await ctx.db.get(args.proyecto);
    if (!desarrollo || !canUserAccessDesarrollo(user, desarrollo)) {
      throw new Error("No tienes acceso al proyecto.");
    }

    if (user.role === "almacenista") {
      throw new Error("No tienes permisos para consultar la auditoría del proyecto.");
    }

    const allowedForRole: readonly EntityHistoryType[] =
      user.role === "contratista" ? ["plano"] : PROJECT_AUDIT_FINANCIAL_TYPES;
    const requestedTypes = args.entity_types?.length
      ? new Set(args.entity_types)
      : null;
    const allowedSet = new Set(
      allowedForRole.filter((type) => !requestedTypes || requestedTypes.has(type)),
    );

    if (allowedSet.size === 0) return [];

    const limit = clampHistoryLimit(args.limit, 150, 300);
    const rows = await ctx.db
      .query("entity_change_history")
      .withIndex("by_proyecto_created", (q) => q.eq("proyecto", args.proyecto))
      .order("desc")
      .take(limit * 2);

    return rows.filter((row) => allowedSet.has(row.entity_type)).slice(0, limit);
  },
});

export const getSalesProjectAuditHistory = query({
  args: {
    sales_proyecto: v.id("sales_projects"),
    entity_types: v.optional(v.array(entityHistoryTypeValidator)),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await getCurrentUserOrThrow(ctx);
    if (NON_FINANCIAL_ROLES.has(user.role)) {
      throw new Error("No tienes permisos para consultar la auditoría del proyecto de ventas.");
    }
    await assertSalesProjectAccess(ctx, args.sales_proyecto);

    const requestedTypes = args.entity_types?.length
      ? new Set(args.entity_types)
      : null;
    const allowedSet = new Set(
      SALES_AUDIT_TYPES.filter((type) => !requestedTypes || requestedTypes.has(type)),
    );
    if (allowedSet.size === 0) return [];

    const limit = clampHistoryLimit(args.limit, 150, 300);
    const rows = await ctx.db
      .query("entity_change_history")
      .withIndex("by_sales_proyecto_created", (q) =>
        q.eq("sales_proyecto", args.sales_proyecto),
      )
      .order("desc")
      .take(limit * 2);

    return rows.filter((row) => allowedSet.has(row.entity_type)).slice(0, limit);
  },
});
