import type { Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { roundMoney } from "../../estimacionRules";

export async function syncLinkedEstimacionPaymentStatus(
  ctx: MutationCtx,
  requisicionId: Id<"requisiciones">,
  actor: { _id: Id<"users">; name?: string; email: string },
  options?: {
    reason?: string;
    skipHistory?: boolean;
  },
): Promise<{
  totalPaid: number;
  isFullyPaid: boolean;
  oldStatus?: string;
  nextStatus?: string;
  changed: boolean;
}> {
  const requisicion = await ctx.db.get(requisicionId);
  if (
    !requisicion ||
    requisicion.tipo !== "estimacion" ||
    !requisicion.estimacion
  ) {
    return { totalPaid: 0, isFullyPaid: false, changed: false };
  }

  const linkedTxs = await ctx.db
    .query("transacciones")
    .withIndex("by_requisicion", (q) => q.eq("requisicion_id", requisicion._id))
    .collect();
  const totalPaid = roundMoney(
    linkedTxs
      .filter((t) => t.status === "Pagado")
      .reduce((sum, t) => sum + (t.monto_total || 0), 0),
  );

  if (requisicion.status === "Cancelado") {
    return {
      totalPaid,
      isFullyPaid: false,
      oldStatus: requisicion.status,
      nextStatus: requisicion.status,
      changed: false,
    };
  }

  const targetPayable = Math.max(0, requisicion.estimacion.neto_a_pagar);
  const isFullyPaid = targetPayable > 0 && totalPaid >= targetPayable - 0.01;
  const oldStatus = requisicion.status;
  const nextStatus = isFullyPaid ? "Pagado" : "En proceso";

  const contract = requisicion.subcontratista_id
    ? await ctx.db.get(requisicion.subcontratista_id)
    : null;

  const statusChanged = nextStatus !== oldStatus;
  const pagoConfirmadoNeedsUpdate = isFullyPaid
    ? requisicion.pago_confirmado?.importe !== totalPaid ||
      !requisicion.pago_confirmado?.beneficiario
    : requisicion.pago_confirmado !== undefined;

  if (statusChanged || pagoConfirmadoNeedsUpdate) {
    const now = Date.now();
    await ctx.db.patch(requisicion._id, {
      status: nextStatus,
      pago_confirmado: isFullyPaid
        ? {
            beneficiario:
              contract?.nombre ||
              requisicion.pago_confirmado?.beneficiario ||
              "Contratista",
            importe: totalPaid,
          }
        : undefined,
      updated_at: now,
    });

    if (statusChanged && !options?.skipHistory) {
      await ctx.db.insert("requisicion_history", {
        proyecto: requisicion.proyecto,
        requisicion_id: requisicion._id,
        action: "status_changed",
        field_changed: "status",
        old_value: JSON.stringify({ status: oldStatus }),
        new_value: JSON.stringify({
          status: nextStatus,
          total_pagado: totalPaid,
        }),
        comentario: options?.reason,
        changed_by_id: actor._id,
        changed_by_name: actor.name || actor.email,
        created_at: now,
      });
    }
  }

  return {
    totalPaid,
    isFullyPaid,
    oldStatus,
    nextStatus,
    changed: statusChanged,
  };
}
