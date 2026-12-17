import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import {
  calculateContractSummary,
  calculateEstimacionBreakdown,
  formatEstimacionCode,
  type EstimacionTipo,
} from "../../estimacionRules";
import {
  canUserAccessDesarrollo,
  getCurrentUserOrThrow,
} from "../../permissions";
import { assertBudgetReady } from "../../budgetImportGuard";
import { assertWorkAdmin, assertWorkRecordAccess } from "../../autorizacionesPermissions";
import { roundMoney } from "../../estimacionRules";
import { assertBudgetReference } from "../../partidaReferences";
import { normalizeRequisitionFolio, reserveRequisicionFolio } from "../../requisicionFolio";
import { isRequisicionApproved } from "../../requisicionStateRules";
import { createMentionNotifications, mentionInputValidator } from "../../mentions";
import { resolveProjectDocumentFolder } from "../../projectDocumentFolders";
import { createBudgetTransactionRecord } from "../transacciones/writeMutations";
import { mutationDef, queryDef } from "../endpointDef";
import { syncLinkedEstimacionPaymentStatus } from "./estimacionSync";
import {
  recordAutomaticNotification,
  resolveRequisicionMentions,
} from "./helpers";
import { canCreateRequisicion } from "./lifecycleMutations";

const estimacionTipoValidator = v.union(
  v.literal("anticipo"),
  v.literal("avance"),
  v.literal("deductiva"),
  v.literal("finiquito"),
);

const documentAttachmentValidator = v.object({
  storage_id: v.id("_storage"),
  nombre: v.string(),
  type: v.string(),
  size: v.number(),
});

async function loadContractComputationInputs(
  ctx: MutationCtx,
  proyecto: Id<"desarrollos">,
  contract: Doc<"subcontratistas">,
) {
  const [ordenesCambio, estReqs, txs, partida] = await Promise.all([
    ctx.db
      .query("contrato_ordenes_cambio")
      .withIndex("by_subcontratista", (q) => q.eq("subcontratista_id", contract._id))
      .collect(),
    ctx.db
      .query("requisiciones")
      .withIndex("by_subcontratista", (q) => q.eq("subcontratista_id", contract._id))
      .collect(),
    ctx.db
      .query("transacciones")
      .withIndex("by_subcontratista", (q) => q.eq("subcontratista_id", contract._id))
      .collect(),
    contract.partida_id ? ctx.db.get(contract.partida_id) : null,
  ]);

  let totalContratadoEnPartida: number | undefined;
  if (contract.partida_id) {
    const siblingSubs = await ctx.db
      .query("subcontratistas")
      .withIndex("by_partida_id", (q) => q.eq("partida_id", contract.partida_id))
      .collect();
    let total = 0;
    for (const sub of siblingSubs) {
      if (sub.proyecto !== proyecto) continue;
      const subOcs =
        sub._id === contract._id
          ? ordenesCambio
          : await ctx.db
              .query("contrato_ordenes_cambio")
              .withIndex("by_subcontratista", (q) => q.eq("subcontratista_id", sub._id))
              .collect();
      const ocSum = subOcs
        .filter((oc) => oc.status === "aprobada")
        .reduce((s, oc) => s + oc.monto_sin_iva, 0);
      total += (sub.monto ?? 0) + ocSum;
    }
    totalContratadoEnPartida = total;
  }

  return {
    ordenesCambio,
    estReqs: estReqs.filter((r) => r.tipo === "estimacion"),
    txs,
    partida,
    totalContratadoEnPartida,
  };
}

function validateEstimacionInputs(args: {
  estimacion_tipo: EstimacionTipo;
  importe_bruto_sin_iva: number;
  deductivas_monto?: number;
  deductivas_concepto?: string;
  periodo_inicio?: string;
  periodo_fin?: string;
}) {
  if (
    !Number.isFinite(args.importe_bruto_sin_iva) ||
    args.importe_bruto_sin_iva < 0
  ) {
    throw new ConvexError("El importe sin IVA debe ser mayor o igual a cero.");
  }
  if (
    args.deductivas_monto !== undefined &&
    (!Number.isFinite(args.deductivas_monto) || args.deductivas_monto < 0)
  ) {
    throw new ConvexError("La deductiva debe ser un número mayor o igual a cero.");
  }
  const inicio = args.periodo_inicio?.trim();
  const fin = args.periodo_fin?.trim();
  if (inicio && fin && /^\d{4}-\d{2}-\d{2}$/.test(inicio) && /^\d{4}-\d{2}-\d{2}$/.test(fin)) {
    if (inicio > fin) {
      throw new ConvexError("La fecha final del período no puede ser anterior a la fecha inicial.");
    }
  }
  if (args.estimacion_tipo === "anticipo" && args.importe_bruto_sin_iva <= 0) {
    throw new ConvexError("El importe del anticipo debe ser mayor a cero.");
  }
  if (args.estimacion_tipo === "avance" && args.importe_bruto_sin_iva <= 0) {
    throw new ConvexError("El importe de la estimación de avance debe ser mayor a cero.");
  }
  if (args.estimacion_tipo === "deductiva") {
    const ded = args.deductivas_monto ?? args.importe_bruto_sin_iva;
    if (ded <= 0) {
      throw new ConvexError("El monto de la deductiva debe ser mayor a cero.");
    }
    if (!args.deductivas_concepto?.trim()) {
      throw new ConvexError("Especifica el concepto de la deductiva.");
    }
  }
  if ((args.deductivas_monto ?? 0) > 0 && !args.deductivas_concepto?.trim()) {
    throw new ConvexError("Especifica el concepto de la deductiva aplicada.");
  }
}

function assertValidBreakdownForType(
  tipo: EstimacionTipo,
  breakdown: ReturnType<typeof calculateEstimacionBreakdown>,
) {
  if (tipo === "avance" && breakdown.subtotal < 0) {
    throw new ConvexError(
      "Las deductivas superan el importe neto del avance. Registra una estimación tipo Deductiva o ajusta el monto.",
    );
  }
  if (
    tipo === "finiquito" &&
    breakdown.importeBrutoSinIva === 0 &&
    breakdown.devolucionFgMonto === 0 &&
    breakdown.deductivasMonto === 0 &&
    breakdown.amortizacionMonto === 0
  ) {
    throw new ConvexError(
      "El finiquito no tiene importes por liquidar ni fondo de garantía por liberar.",
    );
  }
}

function normalizeCanonicalPaymentType(
  raw: string,
): "TRANSFERENCIA" | "CHEQUE" | "EFECTIVO" | "TARJETA" {
  const normalized = raw
    .trim()
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  if (normalized === "TRANSFERENCIA" || normalized === "SPEI" || normalized === "TRASPASO") {
    return "TRANSFERENCIA";
  }
  if (normalized === "CHEQUE") return "CHEQUE";
  if (normalized === "EFECTIVO") return "EFECTIVO";
  if (normalized === "TARJETA") return "TARJETA";
  throw new ConvexError("Método de pago no válido. Usa Transferencia, Cheque, Efectivo o Tarjeta.");
}

async function resolveActiveProviderForPayment(
  ctx: MutationCtx,
  providerId: Id<"proveedores"> | undefined,
): Promise<Id<"proveedores"> | undefined> {
  let currentId = providerId;
  let hops = 0;
  while (currentId && hops < 5) {
    const prov = await ctx.db.get(currentId);
    if (!prov) return undefined;
    if (prov.merged_into) {
      currentId = prov.merged_into;
      hops += 1;
      continue;
    }
    if (prov.archived_at) {
      throw new ConvexError(
        "El proveedor del contrato está archivado. Actualiza el proveedor en los términos del contrato antes de registrar el pago.",
      );
    }
    return prov._id;
  }
  return currentId;
}

function buildEstimacionPayload(args: {
  tipo: EstimacionTipo;
  numero: number;
  periodo_inicio?: string;
  periodo_fin?: string;
  deductivas_concepto?: string;
  breakdown: ReturnType<typeof calculateEstimacionBreakdown>;
  amortizacion_ajustada_por_id?: Id<"users">;
  amortizacion_ajustada_por_nombre?: string;
  amortizacion_ajuste_nota?: string;
}) {
  const { breakdown } = args;
  return {
    tipo: args.tipo,
    numero: args.numero,
    codigo: formatEstimacionCode(args.tipo, args.numero),
    periodo_inicio: args.periodo_inicio?.trim() || undefined,
    periodo_fin: args.periodo_fin?.trim() || undefined,
    importe_bruto_sin_iva: breakdown.importeBrutoSinIva,
    amortizacion_porcentaje: breakdown.amortizacionPorcentaje,
    amortizacion_monto: breakdown.amortizacionMonto,
    fondo_garantia_porcentaje: breakdown.fondoGarantiaPorcentaje,
    fondo_garantia_monto: breakdown.fondoGarantiaMonto,
    devolucion_fg_monto:
      breakdown.devolucionFgMonto > 0 ? breakdown.devolucionFgMonto : undefined,
    deductivas_monto: breakdown.deductivasMonto,
    deductivas_concepto: args.deductivas_concepto?.trim() || undefined,
    subtotal: breakdown.subtotal,
    iva_tipo: breakdown.ivaTipo,
    iva_porcentaje: breakdown.ivaPorcentaje,
    iva_monto: breakdown.ivaMonto,
    retencion_iva_monto:
      breakdown.retencionIvaMonto > 0 ? breakdown.retencionIvaMonto : undefined,
    retencion_isr_monto:
      breakdown.retencionIsrMonto > 0 ? breakdown.retencionIsrMonto : undefined,
    neto_a_pagar: breakdown.netoAPagar,
    amortizacion_ajustada_por_id: args.amortizacion_ajustada_por_id,
    amortizacion_ajustada_por_nombre: args.amortizacion_ajustada_por_nombre,
    amortizacion_ajuste_nota: args.amortizacion_ajuste_nota,
    excede_contrato: breakdown.exceedsContract || undefined,
    excede_presupuesto: breakdown.exceedsPartidaBudget || undefined,
  };
}

export const createEstimacionDef = mutationDef({
  args: {
    proyecto: v.id("desarrollos"),
    subcontratista_id: v.id("subcontratistas"),
    solicitante_id: v.id("users"),
    solicitante_nombre: v.string(),
    fecha_solicitud: v.string(),
    estimacion_tipo: estimacionTipoValidator,
    periodo_inicio: v.optional(v.string()),
    periodo_fin: v.optional(v.string()),
    importe_bruto_sin_iva: v.number(),
    deductivas_monto: v.optional(v.number()),
    deductivas_concepto: v.optional(v.string()),
    liberar_fondo_garantia: v.optional(v.boolean()),
    descripcion: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await getCurrentUserOrThrow(ctx);
    const project = await ctx.db.get(args.proyecto);
    if (!project || !canUserAccessDesarrollo(actor, project)) {
      throw new ConvexError("No tienes acceso al proyecto de la estimación.");
    }
    if (actor._id !== args.solicitante_id) {
      throw new ConvexError(
        "El solicitante no coincide con tu sesión. Recarga la página e inténtalo de nuevo.",
      );
    }
    if (!canCreateRequisicion(actor.role)) {
      throw new ConvexError("Sin permisos para crear estimaciones.");
    }

    const contract = await ctx.db.get(args.subcontratista_id);
    if (!contract || contract.proyecto !== args.proyecto) {
      throw new ConvexError("El contrato seleccionado no existe en este proyecto.");
    }
    if (!contract.partida_id) {
      throw new ConvexError(
        "Este contrato aún no tiene una partida vinculada. Edita el contrato en Presupuestos y contratos primero.",
      );
    }
    await assertBudgetReference(ctx, contract.partida_id, args.proyecto, 1);
    validateEstimacionInputs(args);

    const { ordenesCambio, estReqs, txs, partida, totalContratadoEnPartida } =
      await loadContractComputationInputs(ctx, args.proyecto, contract);
    const summary = calculateContractSummary(contract, ordenesCambio, estReqs, txs);
    const numero = summary.nextSequenceNumbers[args.estimacion_tipo];
    const breakdown = calculateEstimacionBreakdown(
      {
        tipo: args.estimacion_tipo,
        importe_bruto_sin_iva: args.importe_bruto_sin_iva,
        deductivas_monto: args.deductivas_monto,
        liberar_fondo_garantia: args.liberar_fondo_garantia,
      },
      contract,
      summary,
      partida?.presupuesto_aprobado,
      totalContratadoEnPartida,
    );
    assertValidBreakdownForType(args.estimacion_tipo, breakdown);

    if (breakdown.exceedsContract && !args.descripcion?.trim()) {
      throw new ConvexError(
        "La estimación excede el monto contratado vigente. Agrega un comentario de justificación.",
      );
    }

    const estimacion = buildEstimacionPayload({
      tipo: args.estimacion_tipo,
      numero,
      periodo_inicio: args.periodo_inicio,
      periodo_fin: args.periodo_fin,
      deductivas_concepto: args.deductivas_concepto,
      breakdown,
    });

    const folio = await reserveRequisicionFolio(ctx, project);
    const now = Date.now();
    const requisicionId = await ctx.db.insert("requisiciones", {
      proyecto: args.proyecto,
      folio,
      folio_normalizado: normalizeRequisitionFolio(folio),
      tipo: "estimacion",
      solicitante_id: args.solicitante_id,
      solicitante_nombre: args.solicitante_nombre,
      proveedor_id: contract.proveedor_id,
      subcontratista_id: contract._id,
      partida_id: contract.partida_id,
      estimacion,
      fecha_solicitud: args.fecha_solicitud,
      descripcion: args.descripcion?.trim() || undefined,
      status: "En proceso",
      status_entrega: "Pendiente",
      status_revision: "Pendiente de revisión",
      created_at: now,
    });

    const historyId = await ctx.db.insert("requisicion_history", {
      proyecto: args.proyecto,
      requisicion_id: requisicionId,
      action: "created",
      new_value: JSON.stringify({
        tipo: "estimacion",
        estimacion_codigo: estimacion.codigo,
        estimacion_tipo: estimacion.tipo,
        contrato: contract.numero_contrato || contract.nombre,
        importe_bruto_sin_iva: estimacion.importe_bruto_sin_iva,
        neto_a_pagar: estimacion.neto_a_pagar,
        solicitante: args.solicitante_nombre,
        fecha_solicitud: args.fecha_solicitud,
      }),
      changed_by_id: args.solicitante_id,
      changed_by_name: args.solicitante_nombre,
      created_at: now,
    });

    const created = await ctx.db.get(requisicionId);
    if (created) {
      await recordAutomaticNotification(ctx, {
        requisicion: created,
        type: "created",
        actor,
        historyId,
        message: `Nueva estimación ${estimacion.codigo} (${contract.nombre}) por $${estimacion.neto_a_pagar.toLocaleString("es-MX", { minimumFractionDigits: 2 })}.`,
      });
    }

    return requisicionId;
  },
});

export const updateEstimacionDef = mutationDef({
  args: {
    id: v.id("requisiciones"),
    estimacion_tipo: estimacionTipoValidator,
    periodo_inicio: v.optional(v.string()),
    periodo_fin: v.optional(v.string()),
    importe_bruto_sin_iva: v.number(),
    deductivas_monto: v.optional(v.number()),
    deductivas_concepto: v.optional(v.string()),
    liberar_fondo_garantia: v.optional(v.boolean()),
    descripcion: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await getCurrentUserOrThrow(ctx);
    const requisicion = await ctx.db.get(args.id);
    if (!requisicion || requisicion.tipo !== "estimacion" || !requisicion.estimacion || !requisicion.subcontratista_id) {
      throw new ConvexError("Estimación no encontrada.");
    }
    const project = await ctx.db.get(requisicion.proyecto);
    const canManage =
      actor.role === "admin" ||
      actor.role === "user" ||
      (actor.role === "contratista" && requisicion.solicitante_id === actor._id);
    if (!project || !canUserAccessDesarrollo(actor, project) || !canManage) {
      throw new ConvexError("Sin permisos para editar esta estimación.");
    }
    if (
      requisicion.status === "Cancelado" ||
      requisicion.status === "Pagado"
    ) {
      throw new ConvexError("No puedes editar una estimación pagada o cancelada.");
    }
    if (
      requisicion.status_revision !== "Pendiente de revisión" &&
      requisicion.status_revision !== "Rechazada"
    ) {
      throw new ConvexError("Solo puedes editar estimaciones pendientes de revisión o rechazadas.");
    }
    validateEstimacionInputs(args);

    const contract = await ctx.db.get(requisicion.subcontratista_id);
    if (!contract) throw new ConvexError("Contrato no encontrado.");

    const { ordenesCambio, estReqs, txs, partida, totalContratadoEnPartida } =
      await loadContractComputationInputs(ctx, requisicion.proyecto, contract);
    const otherEsts = estReqs.filter((r) => r._id !== requisicion._id);
    const summary = calculateContractSummary(contract, ordenesCambio, otherEsts, txs);
    const numero =
      args.estimacion_tipo === requisicion.estimacion.tipo
        ? requisicion.estimacion.numero
        : summary.nextSequenceNumbers[args.estimacion_tipo];

    const breakdown = calculateEstimacionBreakdown(
      {
        tipo: args.estimacion_tipo,
        importe_bruto_sin_iva: args.importe_bruto_sin_iva,
        deductivas_monto: args.deductivas_monto,
        liberar_fondo_garantia: args.liberar_fondo_garantia,
      },
      contract,
      summary,
      partida?.presupuesto_aprobado,
      totalContratadoEnPartida,
    );
    assertValidBreakdownForType(args.estimacion_tipo, breakdown);

    if (breakdown.exceedsContract && !args.descripcion?.trim()) {
      throw new ConvexError(
        "La estimación excede el monto contratado vigente. Agrega un comentario de justificación.",
      );
    }

    const nextEstimacion = buildEstimacionPayload({
      tipo: args.estimacion_tipo,
      numero,
      periodo_inicio: args.periodo_inicio,
      periodo_fin: args.periodo_fin,
      deductivas_concepto: args.deductivas_concepto,
      breakdown,
    });

    const wasRejected = requisicion.status_revision === "Rechazada";
    const now = Date.now();
    await ctx.db.patch(requisicion._id, {
      estimacion: nextEstimacion,
      descripcion: args.descripcion?.trim() || undefined,
      updated_at: now,
      ...(wasRejected
        ? {
            status_revision: "Pendiente de revisión",
            nota_revision: undefined,
            nota_revision_mentioned_users: undefined,
            revisado_por_id: undefined,
            revisado_por_nombre: undefined,
            revisado_at: undefined,
          }
        : {}),
    });

    await ctx.db.insert("requisicion_history", {
      proyecto: requisicion.proyecto,
      requisicion_id: requisicion._id,
      action: wasRejected ? "resubmitted" : "updated",
      field_changed: "estimacion",
      old_value: JSON.stringify({
        codigo: requisicion.estimacion.codigo,
        neto_a_pagar: requisicion.estimacion.neto_a_pagar,
      }),
      new_value: JSON.stringify({
        codigo: nextEstimacion.codigo,
        neto_a_pagar: nextEstimacion.neto_a_pagar,
      }),
      changed_by_id: actor._id,
      changed_by_name: actor.name || actor.email,
      created_at: now,
    });

    return { success: true };
  },
});

export const reviewEstimacionDef = mutationDef({
  args: {
    id: v.id("requisiciones"),
    decision: v.union(v.literal("Aprobada"), v.literal("Rechazada")),
    amortizacion_porcentaje_override: v.optional(v.number()),
    amortizacion_ajuste_nota: v.optional(v.string()),
    nota_revision: v.optional(v.string()),
    mentions: v.optional(v.array(mentionInputValidator)),
  },
  handler: async (ctx, args) => {
    const actor = await getCurrentUserOrThrow(ctx);
    if (!["admin", "finance"].includes(actor.role)) {
      throw new ConvexError("Solo administración o finanzas pueden revisar estimaciones.");
    }
    const requisicion = await ctx.db.get(args.id);
    if (!requisicion || requisicion.tipo !== "estimacion" || !requisicion.estimacion || !requisicion.subcontratista_id) {
      throw new ConvexError("Estimación no encontrada.");
    }
    const project = await ctx.db.get(requisicion.proyecto);
    if (!project || !canUserAccessDesarrollo(actor, project)) {
      throw new ConvexError("Sin acceso al proyecto.");
    }
    if (requisicion.status === "Cancelado" || requisicion.status === "Pagado") {
      throw new ConvexError("No puedes revisar una estimación ya pagada o cancelada.");
    }
    if (requisicion.status_revision !== "Pendiente de revisión") {
      throw new ConvexError("Esta estimación ya fue revisada.");
    }
    if (args.decision === "Rechazada" && !args.nota_revision?.trim()) {
      throw new ConvexError("Debes indicar el motivo del rechazo.");
    }
    if (
      args.amortizacion_porcentaje_override !== undefined &&
      (!Number.isFinite(args.amortizacion_porcentaje_override) ||
        args.amortizacion_porcentaje_override < 0 ||
        args.amortizacion_porcentaje_override > 100)
    ) {
      throw new ConvexError("El porcentaje de amortización debe estar entre 0 y 100.");
    }

    const contract = await ctx.db.get(requisicion.subcontratista_id);
    if (!contract) throw new ConvexError("Contrato no encontrado.");

    let updatedEstimacion = requisicion.estimacion;
    if (args.decision === "Aprobada") {
      const { ordenesCambio, estReqs, txs, partida, totalContratadoEnPartida } =
        await loadContractComputationInputs(ctx, requisicion.proyecto, contract);
      const otherEsts = estReqs.filter((r) => r._id !== requisicion._id);
      const summary = calculateContractSummary(contract, ordenesCambio, otherEsts, txs);
      const canUseOverride =
        args.amortizacion_porcentaje_override !== undefined &&
        (requisicion.estimacion.tipo === "avance" || requisicion.estimacion.tipo === "finiquito");
      const breakdown = calculateEstimacionBreakdown(
        {
          tipo: requisicion.estimacion.tipo,
          importe_bruto_sin_iva: requisicion.estimacion.importe_bruto_sin_iva,
          deductivas_monto: requisicion.estimacion.deductivas_monto,
          amortizacion_porcentaje_override: canUseOverride
            ? args.amortizacion_porcentaje_override
            : undefined,
          liberar_fondo_garantia: (requisicion.estimacion.devolucion_fg_monto ?? 0) > 0,
        },
        contract,
        summary,
        partida?.presupuesto_aprobado,
        totalContratadoEnPartida,
      );
      assertValidBreakdownForType(requisicion.estimacion.tipo, breakdown);
      updatedEstimacion = buildEstimacionPayload({
        tipo: requisicion.estimacion.tipo,
        numero: requisicion.estimacion.numero,
        periodo_inicio: requisicion.estimacion.periodo_inicio,
        periodo_fin: requisicion.estimacion.periodo_fin,
        deductivas_concepto: requisicion.estimacion.deductivas_concepto,
        breakdown,
        ...(canUseOverride
          ? {
              amortizacion_ajustada_por_id: actor._id,
              amortizacion_ajustada_por_nombre: actor.name || actor.email,
              amortizacion_ajuste_nota: args.amortizacion_ajuste_nota?.trim() || undefined,
            }
          : {}),
      });
    }

    const resolvedMentions = await resolveRequisicionMentions(
      ctx,
      requisicion.proyecto,
      args.nota_revision,
      args.mentions,
    );
    const now = Date.now();
    await ctx.db.patch(requisicion._id, {
      estimacion: updatedEstimacion,
      status_revision: args.decision,
      nota_revision: args.nota_revision?.trim() || undefined,
      nota_revision_mentioned_users: resolvedMentions.length > 0 ? resolvedMentions : undefined,
      revisado_por_id: actor._id,
      revisado_por_nombre: actor.name || actor.email,
      revisado_at: now,
      updated_at: now,
    });

    const historyId = await ctx.db.insert("requisicion_history", {
      proyecto: requisicion.proyecto,
      requisicion_id: requisicion._id,
      action: "reviewed",
      field_changed: "status_revision",
      old_value: JSON.stringify({
        status_revision: requisicion.status_revision,
        neto_a_pagar: requisicion.estimacion.neto_a_pagar,
        amortizacion_porcentaje: requisicion.estimacion.amortizacion_porcentaje,
      }),
      new_value: JSON.stringify({
        status_revision: args.decision,
        neto_a_pagar: updatedEstimacion.neto_a_pagar,
        amortizacion_porcentaje: updatedEstimacion.amortizacion_porcentaje,
        nota_revision: args.nota_revision?.trim() || null,
      }),
      comentario: args.nota_revision?.trim() || undefined,
      ...(resolvedMentions.length > 0
        ? {
            mentioned_user_ids: resolvedMentions.map((m) => m.user_id),
            mentioned_users: resolvedMentions,
          }
        : {}),
      changed_by_id: actor._id,
      changed_by_name: actor.name || actor.email,
      created_at: now,
    });

    if (resolvedMentions.length > 0 && args.nota_revision) {
      await createMentionNotifications(ctx, {
        module: "requisiciones",
        proyecto: requisicion.proyecto,
        sourceEntityId: String(requisicion._id),
        sourceCommentId: String(historyId),
        targetTitle: requisicion.folio || updatedEstimacion.codigo,
        actor,
        text: args.nota_revision,
        mentions: resolvedMentions,
        createdAt: now,
      });
    }

    await recordAutomaticNotification(ctx, {
      requisicion,
      type: "reviewed",
      actor,
      historyId,
      message: `La estimación ${updatedEstimacion.codigo} fue ${args.decision.toLowerCase()}. ${args.nota_revision?.trim() || ""}`,
    });

    return { success: true, status_revision: args.decision, estimacion: updatedEstimacion };
  },
});

export const adjustEstimacionAmortizacionDef = mutationDef({
  args: {
    id: v.id("requisiciones"),
    amortizacion_porcentaje: v.number(),
    nota: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await getCurrentUserOrThrow(ctx);
    if (!["admin", "finance"].includes(actor.role)) {
      throw new ConvexError("Sin permisos para ajustar la amortización.");
    }
    const requisicion = await ctx.db.get(args.id);
    if (!requisicion || requisicion.tipo !== "estimacion" || !requisicion.estimacion || !requisicion.subcontratista_id) {
      throw new ConvexError("Estimación no encontrada.");
    }
    const project = await ctx.db.get(requisicion.proyecto);
    if (!project || !canUserAccessDesarrollo(actor, project)) {
      throw new ConvexError("Sin acceso al proyecto.");
    }
    if (requisicion.status === "Pagado" || requisicion.status === "Cancelado") {
      throw new ConvexError("No se puede ajustar la amortización de una estimación ya pagada o cancelada.");
    }
    if (!["avance", "finiquito"].includes(requisicion.estimacion.tipo)) {
      throw new ConvexError("Solo las estimaciones de avance o finiquito permiten ajustar amortización.");
    }
    if (
      !Number.isFinite(args.amortizacion_porcentaje) ||
      args.amortizacion_porcentaje < 0 ||
      args.amortizacion_porcentaje > 100
    ) {
      throw new ConvexError("El porcentaje de amortización debe estar entre 0 y 100.");
    }

    const linkedPaidTx = await ctx.db
      .query("transacciones")
      .withIndex("by_requisicion", (q) => q.eq("requisicion_id", requisicion._id))
      .first();
    if (linkedPaidTx) {
      throw new ConvexError("Esta estimación ya tiene pagos vinculados. No se puede modificar su importe.");
    }

    const contract = await ctx.db.get(requisicion.subcontratista_id);
    if (!contract) throw new ConvexError("Contrato no encontrado.");
    const { ordenesCambio, estReqs, txs, partida, totalContratadoEnPartida } =
      await loadContractComputationInputs(ctx, requisicion.proyecto, contract);
    const otherEsts = estReqs.filter((r) => r._id !== requisicion._id);
    const summary = calculateContractSummary(contract, ordenesCambio, otherEsts, txs);
    const breakdown = calculateEstimacionBreakdown(
      {
        tipo: requisicion.estimacion.tipo,
        importe_bruto_sin_iva: requisicion.estimacion.importe_bruto_sin_iva,
        deductivas_monto: requisicion.estimacion.deductivas_monto,
        amortizacion_porcentaje_override: args.amortizacion_porcentaje,
        liberar_fondo_garantia: (requisicion.estimacion.devolucion_fg_monto ?? 0) > 0,
        devolucion_fg_override: requisicion.estimacion.devolucion_fg_monto,
      },
      contract,
      summary,
      partida?.presupuesto_aprobado,
      totalContratadoEnPartida,
    );

    const updatedEstimacion = buildEstimacionPayload({
      tipo: requisicion.estimacion.tipo,
      numero: requisicion.estimacion.numero,
      periodo_inicio: requisicion.estimacion.periodo_inicio,
      periodo_fin: requisicion.estimacion.periodo_fin,
      deductivas_concepto: requisicion.estimacion.deductivas_concepto,
      breakdown,
      amortizacion_ajustada_por_id: actor._id,
      amortizacion_ajustada_por_nombre: actor.name || actor.email,
      amortizacion_ajuste_nota: args.nota?.trim() || undefined,
    });

    const now = Date.now();
    await ctx.db.patch(requisicion._id, {
      estimacion: updatedEstimacion,
      updated_at: now,
    });

    await ctx.db.insert("requisicion_history", {
      proyecto: requisicion.proyecto,
      requisicion_id: requisicion._id,
      action: "updated",
      field_changed: "amortizacion_porcentaje",
      old_value: `${requisicion.estimacion.amortizacion_porcentaje}% ($${requisicion.estimacion.neto_a_pagar})`,
      new_value: `${updatedEstimacion.amortizacion_porcentaje}% ($${updatedEstimacion.neto_a_pagar})`,
      comentario: args.nota?.trim() || undefined,
      changed_by_id: actor._id,
      changed_by_name: actor.name || actor.email,
      created_at: now,
    });

    return { success: true, estimacion: updatedEstimacion };
  },
});

export const registerEstimacionPaymentDef = mutationDef({
  args: {
    id: v.id("requisiciones"),
    mode: v.union(v.literal("create"), v.literal("link_existing")),
    // Mode "create"
    monto_total: v.optional(v.number()),
    fecha: v.optional(v.string()),
    tipo_pago: v.optional(v.string()),
    moneda: v.optional(v.string()),
    proveedor_id: v.optional(v.id("proveedores")),
    payment_account_id: v.optional(v.id("payment_accounts")),
    banco: v.optional(v.string()),
    numero_cuenta: v.optional(v.string()),
    clabe: v.optional(v.string()),
    codigo_referencia: v.optional(v.string()),
    concepto_adicional: v.optional(v.string()),
    line_partida_id: v.optional(v.id("partidas")),
    factura_folio: v.optional(v.string()),
    factura_doc: v.optional(documentAttachmentValidator),
    comprobante_doc: v.optional(documentAttachmentValidator),
    // Mode "link_existing"
    existing_transaccion_id: v.optional(v.id("transacciones")),
    comentario: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await getCurrentUserOrThrow(ctx);
    if (!["admin", "finance"].includes(actor.role)) {
      throw new ConvexError("Solo administración o finanzas pueden registrar pagos de estimación.");
    }

    const requisicion = await ctx.db.get(args.id);
    if (
      !requisicion ||
      requisicion.tipo !== "estimacion" ||
      !requisicion.estimacion ||
      !requisicion.subcontratista_id
    ) {
      throw new ConvexError("Estimación no encontrada.");
    }
    const project = await ctx.db.get(requisicion.proyecto);
    if (!project || !canUserAccessDesarrollo(actor, project)) {
      throw new ConvexError("Sin acceso al proyecto.");
    }
    if (!isRequisicionApproved(requisicion)) {
      throw new ConvexError("La estimación debe estar autorizada antes de registrar el pago.");
    }
    if (requisicion.status === "Cancelado") {
      throw new ConvexError("No puedes registrar pagos a una estimación cancelada.");
    }
    if (requisicion.estimacion.neto_a_pagar <= 0) {
      throw new ConvexError("Esta estimación no genera un importe a pagar (crédito o deductiva).");
    }

    const contract = await ctx.db.get(requisicion.subcontratista_id);
    if (!contract) throw new ConvexError("Contrato no encontrado.");

    let transaccionId: Id<"transacciones">;
    let linkedAmount = 0;

    if (args.mode === "create") {
      await assertBudgetReady(ctx, requisicion.proyecto);
      const monto = args.monto_total ?? 0;
      if (!Number.isFinite(monto) || monto <= 0) {
        throw new ConvexError("El monto del pago debe ser mayor a cero.");
      }
      if (!args.fecha?.trim() || !args.tipo_pago?.trim()) {
        throw new ConvexError("Indica la fecha y método de pago.");
      }
      const canonicalTipoPago = normalizeCanonicalPaymentType(args.tipo_pago);
      const targetPartidaId = args.line_partida_id ?? requisicion.partida_id ?? contract.partida_id;
      if (!targetPartidaId) {
        throw new ConvexError("No se encontró la partida presupuestal para imputar el pago.");
      }
      const linePartida = await ctx.db.get(targetPartidaId);
      if (!linePartida || linePartida.proyecto !== requisicion.proyecto) {
        throw new ConvexError("La partida imputada no pertenece a este proyecto.");
      }
      const contractRootPartidaId = requisicion.partida_id ?? contract.partida_id;
      if (contractRootPartidaId && targetPartidaId !== contractRootPartidaId) {
        const contractRootPartida = await ctx.db.get(contractRootPartidaId);
        const rootNombre =
          linePartida.nivel === 1 ? linePartida.nombre : linePartida.partida_nombre;
        if (contractRootPartida && rootNombre !== contractRootPartida.nombre) {
          throw new ConvexError("La partida seleccionada no corresponde a la partida del contrato.");
        }
      }

      const resolvedProviderId = await resolveActiveProviderForPayment(
        ctx,
        args.proveedor_id ?? requisicion.proveedor_id ?? contract.proveedor_id,
      );

      const facturaLabel =
        args.factura_folio?.trim() || args.factura_doc?.nombre || undefined;
      const comprobanteLabel = args.comprobante_doc?.nombre || undefined;
      const conceptoDefault = `${requisicion.estimacion.codigo} · ${contract.nombre}${requisicion.estimacion.periodo_inicio && requisicion.estimacion.periodo_fin ? ` (${requisicion.estimacion.periodo_inicio} - ${requisicion.estimacion.periodo_fin})` : ""}`;

      const txResult = await createBudgetTransactionRecord(ctx, {
        proyecto: requisicion.proyecto,
        proveedor_id: resolvedProviderId,
        requisicion_id: requisicion._id,
        subcontratista_id: contract._id,
        concepto_adicional: args.concepto_adicional?.trim() || conceptoDefault,
        monto_total: monto,
        fecha: args.fecha,
        tipo_pago: canonicalTipoPago,
        moneda: args.moneda || project.moneda_principal || "MXN",
        tipo_cambio: "1",
        status: "Pagado",
        categoria: requisicion.estimacion.tipo === "anticipo" ? "ANTICIPO" : "ESTIMACION",
        banco: canonicalTipoPago !== "EFECTIVO" ? args.banco : undefined,
        clabe: canonicalTipoPago !== "EFECTIVO" ? args.clabe : undefined,
        numero_cuenta: canonicalTipoPago !== "EFECTIVO" ? args.numero_cuenta : undefined,
        payment_account_id: args.payment_account_id,
        codigo_referencia: args.codigo_referencia?.trim() || requisicion.estimacion.codigo,
        factura: facturaLabel,
        comprobante: comprobanteLabel,
        lineItems: [
          {
            partida_id: targetPartidaId,
            partida: contract.partida_nombre || "",
            familia: "",
            sub_partida: "",
            monto,
          },
        ],
      });
      transaccionId = txResult.transaccionId;
      linkedAmount = monto;

      const attachments: Array<{ docType: "factura" | "comprobante"; file: typeof args.factura_doc }> = [
        { docType: "factura", file: args.factura_doc },
        { docType: "comprobante", file: args.comprobante_doc },
      ];
      for (const { docType, file } of attachments) {
        if (!file) continue;
        const folderMeta = await resolveProjectDocumentFolder(ctx, requisicion.proyecto, docType);
        await ctx.db.insert("documentos", {
          nombre: file.nombre,
          descripcion: `${docType === "factura" ? "Factura" : "Comprobante"} de ${requisicion.estimacion.codigo} — ${contract.nombre}`,
          storage_id: file.storage_id,
          type: docType,
          size: file.size,
          mime_type: file.type,
          proyecto: requisicion.proyecto,
          transaccion_id: transaccionId,
          ...folderMeta,
          uploaded_at: Date.now(),
        });
      }
    } else {
      if (!args.existing_transaccion_id) {
        throw new ConvexError("Selecciona una transacción existente para vincular.");
      }
      const existingTx = await ctx.db.get(args.existing_transaccion_id);
      if (!existingTx || existingTx.proyecto !== requisicion.proyecto) {
        throw new ConvexError("La transacción seleccionada no pertenece a este proyecto.");
      }
      if (existingTx.status !== "Pagado") {
        throw new ConvexError("Solo puedes vincular transacciones con estatus Pagado.");
      }
      if (existingTx.subcontratista_id && existingTx.subcontratista_id !== contract._id) {
        throw new ConvexError("La transacción seleccionada ya pertenece a otro contrato.");
      }
      if (existingTx.requisicion_id && existingTx.requisicion_id !== requisicion._id) {
        throw new ConvexError("La transacción seleccionada ya está vinculada a otra estimación.");
      }
      await ctx.db.patch(existingTx._id, {
        requisicion_id: requisicion._id,
        subcontratista_id: contract._id,
      });
      transaccionId = existingTx._id;
      linkedAmount = existingTx.monto_total;
    }

    const syncResult = await syncLinkedEstimacionPaymentStatus(ctx, requisicion._id, actor, {
      skipHistory: true,
    });
    const totalPaid = syncResult.totalPaid;
    const isFullyPaid = syncResult.isFullyPaid;
    const oldStatus = syncResult.oldStatus ?? requisicion.status;
    const nextStatus = syncResult.nextStatus ?? requisicion.status;
    const now = Date.now();

    const historyId = await ctx.db.insert("requisicion_history", {
      proyecto: requisicion.proyecto,
      requisicion_id: requisicion._id,
      action: "status_changed",
      field_changed: "status",
      old_value: JSON.stringify({ status: oldStatus }),
      new_value: JSON.stringify({
        status: nextStatus,
        transaccion_id: transaccionId,
        monto_registrado: linkedAmount,
        total_pagado: totalPaid,
        factura: args.factura_folio?.trim() || args.factura_doc?.nombre || null,
      }),
      comentario: args.comentario?.trim() || undefined,
      changed_by_id: actor._id,
      changed_by_name: actor.name || actor.email,
      created_at: now,
    });

    if (oldStatus !== "Pagado" && nextStatus === "Pagado") {
      await recordAutomaticNotification(ctx, {
        requisicion,
        type: "payment",
        actor,
        historyId,
        message: `Se registró el pago completo de ${requisicion.estimacion.codigo} (${contract.nombre}) por $${totalPaid.toLocaleString("es-MX", { minimumFractionDigits: 2 })}.`,
      });
    }

    return {
      success: true,
      transaccionId,
      totalPaid,
      isFullyPaid,
    };
  },
});

export const getUnlinkedProjectTransactionsDef = queryDef({
  args: {
    proyecto: v.id("desarrollos"),
    proveedor_id: v.optional(v.id("proveedores")),
  },
  handler: async (ctx, args) => {
    const actor = await getCurrentUserOrThrow(ctx);
    if (!["admin", "finance"].includes(actor.role)) {
      return [];
    }
    const project = await ctx.db.get(args.proyecto);
    if (!project || !canUserAccessDesarrollo(actor, project)) {
      return [];
    }

    const txs = await ctx.db
      .query("transacciones")
      .withIndex("by_proyecto", (q) => q.eq("proyecto", args.proyecto))
      .collect();

    const unlinked = txs
      .filter((tx) => !tx.requisicion_id && tx.status === "Pagado")
      .sort((a, b) => {
        const aMatch = args.proveedor_id && a.proveedor_id === args.proveedor_id ? 1 : 0;
        const bMatch = args.proveedor_id && b.proveedor_id === args.proveedor_id ? 1 : 0;
        if (aMatch !== bMatch) return bMatch - aMatch;
        return b._creationTime - a._creationTime;
      })
      .slice(0, 40);

    return unlinked.map((tx) => ({
      _id: tx._id,
      monto_total: tx.monto_total,
      fecha: tx.fecha,
      moneda: tx.moneda,
      tipo_pago: tx.tipo_pago,
      categoria: tx.categoria,
      concepto_adicional: tx.concepto_adicional,
      factura: tx.factura,
      codigo_referencia: tx.codigo_referencia,
      proveedor_id: tx.proveedor_id,
    }));
  },
});

export const generateOrdenCambioUploadUrlDef = mutationDef({
  args: { subcontratista_id: v.id("subcontratistas") },
  handler: async (ctx, args) => {
    const actor = await getCurrentUserOrThrow(ctx);
    if (!["admin", "user"].includes(actor.role)) {
      throw new Error("Sin permisos para subir archivos de órdenes de cambio.");
    }
    await assertWorkRecordAccess(ctx, args.subcontratista_id);
    return await ctx.storage.generateUploadUrl();
  },
});

export const createOrdenCambioDef = mutationDef({
  args: {
    subcontratista_id: v.id("subcontratistas"),
    titulo: v.string(),
    descripcion: v.optional(v.string()),
    monto_sin_iva: v.number(),
    documento_storage_id: v.optional(v.id("_storage")),
    documento_nombre: v.optional(v.string()),
    documento_size: v.optional(v.number()),
    documento_type: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await getCurrentUserOrThrow(ctx);
    if (!["admin", "user"].includes(actor.role)) {
      throw new Error("Solo administración o residente pueden levantar órdenes de cambio.");
    }
    const contract = await assertWorkRecordAccess(ctx, args.subcontratista_id);
    const titulo = args.titulo.trim();
    if (!titulo) throw new Error("El título de la orden de cambio es obligatorio.");
    if (!Number.isFinite(args.monto_sin_iva) || args.monto_sin_iva === 0) {
      throw new Error("El monto sin IVA debe ser distinto de cero.");
    }

    const existing = await ctx.db
      .query("contrato_ordenes_cambio")
      .withIndex("by_subcontratista", (q) => q.eq("subcontratista_id", args.subcontratista_id))
      .collect();
    const approvedSum = existing
      .filter((oc) => oc.status === "aprobada")
      .reduce((sum, oc) => sum + oc.monto_sin_iva, 0);
    const currentMontoVigente = roundMoney((contract.monto ?? 0) + approvedSum);
    if (args.monto_sin_iva < 0 && roundMoney(currentMontoVigente + args.monto_sin_iva) < 0) {
      throw new ConvexError(
        "La orden de cambio deductiva dejaría el monto contratado vigente por debajo de cero.",
      );
    }
    const nextNum = existing.reduce((max, oc) => Math.max(max, oc.numero), 0) + 1;
    const codigo = `OC-${String(nextNum).padStart(2, "0")}`;
    const now = Date.now();

    return await ctx.db.insert("contrato_ordenes_cambio", {
      proyecto: contract.proyecto,
      subcontratista_id: args.subcontratista_id,
      numero: nextNum,
      codigo,
      titulo,
      descripcion: args.descripcion?.trim() || undefined,
      monto_sin_iva: roundMoney(args.monto_sin_iva),
      status: "pendiente",
      documento_storage_id: args.documento_storage_id,
      documento_nombre: args.documento_nombre,
      documento_size: args.documento_size,
      documento_type: args.documento_type,
      creado_por_id: actor._id,
      creado_por_name: actor.name || actor.email,
      created_at: now,
      updated_at: now,
    });
  },
});

export const reviewOrdenCambioDef = mutationDef({
  args: {
    id: v.id("contrato_ordenes_cambio"),
    status: v.union(v.literal("aprobada"), v.literal("rechazada")),
    nota_revision: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await getCurrentUserOrThrow(ctx);
    if (!["admin", "finance"].includes(actor.role)) {
      throw new Error("Solo administración o finanzas pueden autorizar órdenes de cambio.");
    }
    const oc = await assertWorkRecordAccess(ctx, args.id);
    if (oc.status !== "pendiente") {
      throw new ConvexError("Esta orden de cambio ya fue revisada.");
    }
    if (args.status === "rechazada" && !args.nota_revision?.trim()) {
      throw new Error("Indica el motivo del rechazo de la orden de cambio.");
    }
    if (args.status === "aprobada" && oc.monto_sin_iva < 0) {
      const contract = await ctx.db.get(oc.subcontratista_id);
      const siblingOcs = await ctx.db
        .query("contrato_ordenes_cambio")
        .withIndex("by_subcontratista", (q) => q.eq("subcontratista_id", oc.subcontratista_id))
        .collect();
      const approvedSum = siblingOcs
        .filter((item) => item.status === "aprobada")
        .reduce((sum, item) => sum + item.monto_sin_iva, 0);
      const currentMontoVigente = roundMoney((contract?.monto ?? 0) + approvedSum);
      if (roundMoney(currentMontoVigente + oc.monto_sin_iva) < 0) {
        throw new ConvexError(
          "Aprobar esta deductiva dejaría el monto contratado vigente por debajo de cero.",
        );
      }
    }
    const now = Date.now();
    await ctx.db.patch(args.id, {
      status: args.status,
      nota_revision: args.nota_revision?.trim() || undefined,
      revisado_por_id: actor._id,
      revisado_por_name: actor.name || actor.email,
      revisado_at: now,
      updated_at: now,
    });
    return { success: true, status: args.status, proyecto: oc.proyecto };
  },
});

export const deleteOrdenCambioDef = mutationDef({
  args: { id: v.id("contrato_ordenes_cambio") },
  handler: async (ctx, args) => {
    await assertWorkAdmin(ctx);
    const oc = await assertWorkRecordAccess(ctx, args.id);
    if (oc.status === "aprobada") {
      throw new Error("No se puede eliminar una orden de cambio ya aprobada.");
    }
    await ctx.db.delete(args.id);
    return { success: true };
  },
});
