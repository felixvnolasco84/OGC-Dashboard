import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import {
  checkDesarrolloAccess,
  getCurrentUserOrThrow,
  hasGlobalAdminAccess,
} from "../../permissions";
import { isOgcIncome } from "../../ogcClassificationRules";
import { queryDef } from "../endpointDef";
import {
  assertMovementAccess,
  enrichOgcMovements,
  isActiveMovement,
  loadVisibleOgcMovements,
} from "./helpers";

export const getAllDef = queryDef({
  args: {
    includeInactive: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const user = await getCurrentUserOrThrow(ctx);
    const includeInactive = args.includeInactive ?? true;
    const visibleMovements = await loadVisibleOgcMovements(ctx, user, includeInactive);
    return enrichOgcMovements(ctx, visibleMovements);
  },
});

export const getPaginatedDef = queryDef({
  args: {
    includeInactive: v.optional(v.boolean()),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const user = await getCurrentUserOrThrow(ctx);
    const includeInactive = args.includeInactive ?? true;

    if (hasGlobalAdminAccess(user) && includeInactive) {
      const page = await ctx.db
        .query("ogc_movimientos")
        .withIndex("by_created_at")
        .order("desc")
        .paginate(args.paginationOpts);
      return {
        ...page,
        page: await enrichOgcMovements(ctx, page.page),
      };
    }

    const visibleMovements = await loadVisibleOgcMovements(ctx, user, includeInactive);
    const numItems = Math.min(Math.max(args.paginationOpts.numItems, 1), 100);
    const offset = args.paginationOpts.cursor ? Number.parseInt(args.paginationOpts.cursor, 10) || 0 : 0;
    const slice = visibleMovements.slice(offset, offset + numItems);
    const nextOffset = offset + slice.length;
    return {
      page: await enrichOgcMovements(ctx, slice),
      isDone: nextOffset >= visibleMovements.length,
      continueCursor: nextOffset >= visibleMovements.length ? "" : String(nextOffset),
    };
  },
});

export const getIncomeTotalsByProyectoDef = queryDef({
  args: { proyecto_id: v.id("desarrollos") },
  handler: async (ctx, args) => {
    const hasAccess = await checkDesarrolloAccess(ctx, args.proyecto_id);
    if (!hasAccess) {
      throw new Error("No tienes acceso a esta obra.");
    }

    const movements = await ctx.db
      .query("ogc_movimientos")
      .withIndex("by_proyecto", (q) => q.eq("proyecto", args.proyecto_id))
      .collect();

    const activeIncomeMovements = movements.filter((movement) => (
      isOgcIncome(movement) && isActiveMovement(movement)
    ));

    const total_ingresos = activeIncomeMovements.reduce((sum, movement) => {
      const monto = Math.abs(movement.monto || 0);
      const moneda = (movement.moneda || "MXN").toUpperCase();
      if (moneda === "MXN") return sum + monto;
      return sum + monto * (movement.tipo_cambio || 0);
    }, 0);

    return {
      proyecto: args.proyecto_id,
      total_ingresos,
      total_count: activeIncomeMovements.length,
      last_updated: Date.now(),
    };
  },
});

export const getIncomeByProyectoDef = queryDef({
  args: { proyecto_id: v.id("desarrollos") },
  handler: async (ctx, args) => {
    const hasAccess = await checkDesarrolloAccess(ctx, args.proyecto_id);
    if (!hasAccess) {
      throw new Error("No tienes acceso a esta obra.");
    }

    const movements = await ctx.db
      .query("ogc_movimientos")
      .withIndex("by_proyecto", (q) => q.eq("proyecto", args.proyecto_id))
      .collect();

    return movements
      .filter((movement) => isOgcIncome(movement) && isActiveMovement(movement))
      .sort((a, b) => (b.created_at || 0) - (a.created_at || 0));
  },
});

export const getInvoiceProofUrlDef = queryDef({
  args: { movimiento_id: v.id("ogc_movimientos") },
  handler: async (ctx, args) => {
    const user = await getCurrentUserOrThrow(ctx);
    const movement = await ctx.db.get(args.movimiento_id);
    if (!movement) return null;
    await assertMovementAccess(ctx, movement, user);
    return movement.factura_comprobante
      ? await ctx.storage.getUrl(movement.factura_comprobante.storage_id)
      : null;
  },
});

export const getInvoiceProofHistoryDef = queryDef({
  args: { movimiento_id: v.id("ogc_movimientos") },
  handler: async (ctx, args) => {
    const user = await getCurrentUserOrThrow(ctx);
    const movement = await ctx.db.get(args.movimiento_id);
    if (!movement) return [];
    await assertMovementAccess(ctx, movement, user);

    const rows = await ctx.db
      .query("financial_document_history")
      .withIndex("by_parent_replaced", (q) =>
        q.eq("parent_type", "ogc_factura_comprobante").eq("parent_id", String(args.movimiento_id)),
      )
      .order("desc")
      .collect();

    return await Promise.all(
      rows.map(async (row) => ({
        ...row,
        url: await ctx.storage.getUrl(row.storage_id),
      })),
    );
  },
});

export const getAuditDef = queryDef({
  args: {
    movimiento_id: v.id("ogc_movimientos"),
  },
  handler: async (ctx, args) => {
    const user = await getCurrentUserOrThrow(ctx);
    const movement = await ctx.db.get(args.movimiento_id);
    if (!movement) return [];

    await assertMovementAccess(ctx, movement, user);

    const rows = await ctx.db
      .query("ogc_movimientos_audit")
      .withIndex("by_movimiento", (q) => q.eq("movimiento_id", args.movimiento_id))
      .collect();

    return rows.sort((a, b) => b.created_at - a.created_at);
  },
});
