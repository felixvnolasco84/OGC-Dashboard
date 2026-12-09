import { type QueryCtx } from "../../_generated/server";
import { mapReadBatches } from "../../queryReads";
import { v } from "convex/values";
import { Doc, Id } from "../../_generated/dataModel";
import {
  assertInvoiceReviewer,
  getCurrentUserOrThrow,
  hasInvoiceReviewAccess,
} from "../../permissions";
import {
  deriveMilestoneStatus,
  getAssistedMatchMode,
  getDaysUntil,
  getExpectedMilestoneAmount,
  getMexicoCityDateKey,
  getReminderDays,
  isActionableMilestone,
  isCompleteDeliveryStatus,
  isPaidStatus,
  isPartialDeliveryStatus,
  parseProgramDateToUtcDay,
  transactionMatchesMilestone,
  type ProgramaObraMilestoneKind,
} from "../../programaObraMilestoneRules";
import { mutationDef, queryDef } from "../endpointDef";
import { assertPartidaInProject, assertProjectAccess } from "./schedules";

// ============================================================
// OPERATIONAL MILESTONES
// ============================================================

export type MilestoneDecision = Doc<"programa_obra_hito_links">;

export type TransactionSource = {
  transaction: Doc<"transacciones">;
  pagos: Doc<"pagos">[];
  documents: Doc<"documentos">[];
};

export async function loadMilestoneContext(ctx: QueryCtx, proyectoId: Id<"desarrollos">) {
  const [schedules, partidas, transactions, requisitions, documents, requisitionDocuments, links] =
    await Promise.all([
      ctx.db.query("programa_obra").withIndex("by_proyecto_partida", (q) => q.eq("proyecto", proyectoId)).collect(),
      ctx.db.query("partidas").withIndex("by_proyecto_nivel_nombre", (q) => q.eq("proyecto", proyectoId)).collect(),
      ctx.db.query("transacciones").withIndex("by_proyecto", (q) => q.eq("proyecto", proyectoId)).collect(),
      ctx.db.query("requisiciones").withIndex("by_proyecto", (q) => q.eq("proyecto", proyectoId)).collect(),
      ctx.db.query("documentos").withIndex("by_proyecto_uploaded", (q) => q.eq("proyecto", proyectoId)).collect(),
      ctx.db.query("requisicion_documentos").withIndex("by_proyecto", (q) => q.eq("proyecto", proyectoId)).collect(),
      ctx.db.query("programa_obra_hito_links").withIndex("by_proyecto", (q) => q.eq("proyecto", proyectoId)).collect(),
    ]);

  const [pagoGroups, reqItemGroups] = await Promise.all([
    mapReadBatches(
      transactions,
      (transaction): Promise<Doc<"pagos">[]> =>
        ctx.db
          .query("pagos")
          .withIndex("by_transaccion", (q) => q.eq("transaccion_id", transaction._id))
          .collect(),
    ),
    mapReadBatches(
      requisitions,
      (requisition): Promise<Doc<"requisicion_items">[]> =>
        ctx.db
          .query("requisicion_items")
          .withIndex("by_requisicion", (q) => q.eq("requisicion_id", requisition._id))
          .collect(),
    ),
  ]);
  const docsByTx = new Map<string, Doc<"documentos">[]>();
  for (const doc of documents) {
    if (!doc.transaccion_id) continue;
    const key = String(doc.transaccion_id);
    const list = docsByTx.get(key) || [];
    list.push(doc);
    docsByTx.set(key, list);
  }
  const docsByReq = new Map<string, Doc<"requisicion_documentos">[]>();
  for (const doc of requisitionDocuments) {
    const key = String(doc.requisicion_id);
    const list = docsByReq.get(key) || [];
    list.push(doc);
    docsByReq.set(key, list);
  }
  const paymentRows = transactions.map((transaction, index) => ({
    transaction,
    pagos: pagoGroups[index],
    documents: docsByTx.get(String(transaction._id)) || [],
  }));
  const requisitionRows = requisitions.map((requisition, index) => ({
    requisition,
    items: reqItemGroups[index],
    documents: docsByReq.get(String(requisition._id)) || [],
  }));

  return { schedules, partidas, paymentRows, requisitionRows, links };
}

export function getDescendantPartidaIds(
  schedule: Doc<"programa_obra">,
  partidas: Doc<"partidas">[],
): Set<string> {
  const parent = partidas.find((partida) => partida._id === schedule.partida_id);
  const ids = new Set<string>([schedule.partida_id]);
  if (!parent) return ids;

  for (const partida of partidas) {
    if (
      partida._id === parent._id ||
      (partida.nivel > 1 &&
        (partida.partida_nombre === parent.nombre || partida.nombre === parent.nombre))
    ) {
      ids.add(partida._id);
    }
  }
  return ids;
}

export function getDecision(
  links: MilestoneDecision[],
  scheduleId: Id<"programa_obra">,
  kind: ProgramaObraMilestoneKind,
  sourceType: "transaccion" | "requisicion",
  sourceId: string,
) {
  return links.find(
    (link) =>
      link.programa_obra_id === scheduleId &&
      link.hito === kind &&
      link.source_type === sourceType &&
      (sourceType === "transaccion" ? link.transaccion_id === sourceId : link.requisicion_id === sourceId),
  )?.decision;
}

export function transactionEvidenceCount(source: TransactionSource): number {
  return source.documents.length +
    (source.transaction.comprobante ? 1 : 0) +
    (source.transaction.factura ? 1 : 0);
}

export function getAllocatedAmount(source: TransactionSource, partidaIds: Set<string>): number {
  const matchingAmount = source.pagos
    .filter((pago) => pago.partida_id && partidaIds.has(pago.partida_id))
    .reduce((sum, pago) => sum + pago.monto, 0);
  return Math.round(matchingAmount * 100) / 100;
}

export function buildMilestone(
  context: Awaited<ReturnType<typeof loadMilestoneContext>>,
  schedule: Doc<"programa_obra">,
  kind: ProgramaObraMilestoneKind,
  canViewFinancial: boolean,
  todayKey: string,
) {
  const parent = context.partidas.find((partida) => partida._id === schedule.partida_id);
  const plannedDate = kind === "anticipo"
    ? schedule.anticipo_fecha
    : kind === "suministro"
      ? schedule.suministro_fecha
      : schedule.finiquito_fecha;
  if (!plannedDate) return null;

  const configuredReminder = kind === "anticipo"
    ? schedule.anticipo_recordatorio_dias
    : kind === "suministro"
      ? schedule.suministro_recordatorio_dias
      : schedule.finiquito_recordatorio_dias;
  const reminderDays = getReminderDays(kind, configuredReminder);
  const partidaIds = getDescendantPartidaIds(schedule, context.partidas);
  const scheduleLinks = context.links.filter(
    (link) => link.programa_obra_id === schedule._id && link.hito === kind,
  );

  const relevantTransactions = context.paymentRows
    .filter((source) => source.pagos.some((pago) => pago.partida_id && partidaIds.has(pago.partida_id)))
    .map((source) => ({
      ...source,
      amount: getAllocatedAmount(source, partidaIds),
      evidenceCount: transactionEvidenceCount(source),
      decision: getDecision(context.links, schedule._id, kind, "transaccion", source.transaction._id),
      exactCategory: transactionMatchesMilestone(source.transaction.categoria, kind),
    }));

  for (const link of scheduleLinks) {
    if (link.source_type !== "transaccion" || !link.transaccion_id) continue;
    if (relevantTransactions.some((source) => source.transaction._id === link.transaccion_id)) continue;
    const linkedSource = context.paymentRows.find((source) => source.transaction._id === link.transaccion_id);
    if (!linkedSource) continue;
    relevantTransactions.push({
      ...linkedSource,
      amount: linkedSource.transaction.monto_total,
      evidenceCount: transactionEvidenceCount(linkedSource),
      decision: link.decision,
      exactCategory: transactionMatchesMilestone(linkedSource.transaction.categoria, kind),
    });
  }

  const eligibleTransactions = relevantTransactions.filter((source) => source.decision !== "rejected");
  const confirmedTransactions = eligibleTransactions.filter((source) => source.decision === "confirmed");
  const exactTransactions = eligibleTransactions.filter((source) => source.exactCategory);
  const manualFiniquitoCandidates = kind === "finiquito"
    ? eligibleTransactions.filter(
        (source) =>
          !source.exactCategory &&
          !transactionMatchesMilestone(source.transaction.categoria, "anticipo") &&
          !transactionMatchesMilestone(source.transaction.categoria, "suministro"),
      )
    : [];

  const requisitionCandidates = kind === "suministro"
    ? context.requisitionRows
        .filter((source) =>
          source.items.some(
            (item) => item.partida_id === schedule.partida_id || partidaIds.has(item.partida_id),
          ),
        )
        .map((source) => ({
          ...source,
          amount: source.items.reduce((sum, item) => sum + (item.monto ?? 0), 0),
          evidenceCount: source.documents.length,
          decision: getDecision(context.links, schedule._id, kind, "requisicion", source.requisition._id),
        }))
    : [];

  for (const link of scheduleLinks) {
    if (link.source_type !== "requisicion" || !link.requisicion_id || kind !== "suministro") continue;
    if (requisitionCandidates.some((source) => source.requisition._id === link.requisicion_id)) continue;
    const linkedSource = context.requisitionRows.find((source) => source.requisition._id === link.requisicion_id);
    if (!linkedSource) continue;
    requisitionCandidates.push({
      ...linkedSource,
      amount: linkedSource.items.reduce((sum, item) => sum + (item.monto ?? 0), 0),
      evidenceCount: linkedSource.documents.length,
      decision: link.decision,
    });
  }

  const eligibleRequisitions = requisitionCandidates.filter((source) => source.decision !== "rejected");
  const confirmedRequisitions = eligibleRequisitions.filter((source) => source.decision === "confirmed");
  const initialTemporalStatus = deriveMilestoneStatus({
    plannedDate,
    reminderDays,
    todayKey,
    completed: false,
  });
  const matchMode = getAssistedMatchMode({
    kind,
    confirmedCount: confirmedTransactions.length + confirmedRequisitions.length,
    exactCount: kind === "suministro"
      ? exactTransactions.length + eligibleRequisitions.length
      : exactTransactions.length,
    manualCandidateCount: manualFiniquitoCandidates.length,
    withinReminderWindow: initialTemporalStatus !== "scheduled",
  });
  const selectedTransactions = matchMode === "confirmed"
    ? confirmedTransactions
    : matchMode === "automatic"
      ? exactTransactions
      : [];
  const selectedRequisitions = kind === "suministro"
    ? matchMode === "confirmed"
      ? confirmedRequisitions
      : matchMode === "automatic"
        ? eligibleRequisitions
        : []
    : [];
  const completed = kind === "suministro"
    ? selectedRequisitions.length > 0 && selectedRequisitions.every((source) => isCompleteDeliveryStatus(source.requisition.status_entrega))
    : selectedTransactions.length > 0 && selectedTransactions.every((source) => isPaidStatus(source.transaction.status));
  const partial = kind === "suministro" &&
    !completed &&
    selectedRequisitions.some(
      (source) => isPartialDeliveryStatus(source.requisition.status_entrega) || isCompleteDeliveryStatus(source.requisition.status_entrega),
    );
  const evidenceCount = kind === "suministro"
    ? selectedRequisitions.reduce((sum, source) => sum + source.evidenceCount, 0) +
      selectedTransactions.reduce((sum, source) => sum + source.evidenceCount, 0)
    : selectedTransactions.reduce((sum, source) => sum + source.evidenceCount, 0);
  const temporalStatus = deriveMilestoneStatus({
    plannedDate,
    reminderDays,
    todayKey,
    completed,
    partial,
    evidencePresent: evidenceCount > 0,
  });
  const withinReminderWindow = temporalStatus !== "scheduled";
  const reviewRequired = matchMode === "review" && withinReminderWindow;
  const status = deriveMilestoneStatus({
    plannedDate,
    reminderDays,
    todayKey,
    completed,
    partial,
    reviewRequired,
    evidencePresent: evidenceCount > 0,
  });
  const expectedAmount = getExpectedMilestoneAmount(
    parent?.presupuesto_aprobado ?? 0,
    kind === "anticipo" ? schedule.anticipo_porcentaje : kind === "finiquito" ? schedule.finiquito_porcentaje : undefined,
  );
  const actualAmount = selectedTransactions.reduce((sum, source) => sum + source.amount, 0);
  const actualDates = kind === "suministro"
    ? [
        ...selectedRequisitions.map((source) => source.requisition.fecha_entrega).filter(Boolean) as string[],
        ...selectedTransactions.map((source) => source.transaction.fecha).filter(Boolean),
      ]
    : selectedTransactions.map((source) => source.transaction.fecha).filter(Boolean);
  const transactionCandidates = kind === "finiquito"
    ? relevantTransactions.filter(
        (source) =>
          source.exactCategory ||
          manualFiniquitoCandidates.some((candidate) => candidate.transaction._id === source.transaction._id) ||
          source.decision != null,
      )
    : relevantTransactions.filter((source) => source.exactCategory || source.decision != null);
  const latestActualDate = actualDates.reduce<string | undefined>((latest, current) => {
    if (!latest) return current;
    const latestDay = parseProgramDateToUtcDay(latest);
    const currentDay = parseProgramDateToUtcDay(current);
    if (currentDay == null) return latest;
    return latestDay == null || currentDay > latestDay ? current : latest;
  }, undefined);

  return {
    scheduleId: schedule._id,
    partidaId: schedule.partida_id,
    partidaName: parent?.nombre ?? "Partida",
    kind,
    plannedDate,
    reminderDays,
    status,
    actionable: isActionableMilestone(status),
    daysUntil: getDaysUntil(plannedDate, todayKey),
    sourceCount: selectedRequisitions.length + selectedTransactions.length,
    candidateCount: kind === "suministro"
      ? requisitionCandidates.length + transactionCandidates.length
      : exactTransactions.length + manualFiniquitoCandidates.length,
    evidenceCount,
    actualDate: latestActualDate,
    canViewFinancial,
    expectedAmount: canViewFinancial && kind !== "suministro" ? expectedAmount ?? undefined : undefined,
    actualAmount: canViewFinancial ? Math.round(actualAmount * 100) / 100 : undefined,
    variance: canViewFinancial && expectedAmount != null
      ? Math.round((actualAmount - expectedAmount) * 100) / 100
      : undefined,
    transactionCandidates,
    requisitionCandidates,
    selectedTransactionIds: new Set(selectedTransactions.map((source) => source.transaction._id)),
    selectedRequisitionIds: new Set(selectedRequisitions.map((source) => source.requisition._id)),
  };
}

export function toPublicMilestone(milestone: NonNullable<ReturnType<typeof buildMilestone>>) {
  return {
    scheduleId: milestone.scheduleId,
    partidaId: milestone.partidaId,
    partidaName: milestone.partidaName,
    kind: milestone.kind,
    plannedDate: milestone.plannedDate,
    reminderDays: milestone.reminderDays,
    status: milestone.status,
    actionable: milestone.actionable,
    daysUntil: milestone.daysUntil,
    sourceCount: milestone.sourceCount,
    candidateCount: milestone.candidateCount,
    evidenceCount: milestone.evidenceCount,
    actualDate: milestone.actualDate,
    canViewFinancial: milestone.canViewFinancial,
    expectedAmount: milestone.expectedAmount,
    actualAmount: milestone.actualAmount,
    variance: milestone.variance,
  };
}

export const getMilestoneDashboardDef = queryDef({
  args: { proyecto_id: v.id("desarrollos") },
  handler: async (ctx, args) => {
    await assertProjectAccess(ctx, args.proyecto_id);
    const user = await getCurrentUserOrThrow(ctx);
    const canViewFinancial = hasInvoiceReviewAccess(user);
    const context = await loadMilestoneContext(ctx, args.proyecto_id);
    const todayKey = getMexicoCityDateKey();
    return context.schedules.flatMap((schedule) =>
      (["anticipo", "suministro", "finiquito"] as ProgramaObraMilestoneKind[])
        .map((kind) => buildMilestone(context, schedule, kind, canViewFinancial, todayKey))
        .filter((milestone): milestone is NonNullable<typeof milestone> => milestone !== null)
        .map(toPublicMilestone),
    );
  },
});

export const getMilestoneDetailDef = queryDef({
  args: {
    schedule_id: v.id("programa_obra"),
    hito: v.union(v.literal("anticipo"), v.literal("suministro"), v.literal("finiquito")),
  },
  handler: async (ctx, args) => {
    const schedule = await ctx.db.get(args.schedule_id);
    if (!schedule) return null;
    await assertProjectAccess(ctx, schedule.proyecto);
    const user = await getCurrentUserOrThrow(ctx);
    const canViewFinancial = hasInvoiceReviewAccess(user);
    const context = await loadMilestoneContext(ctx, schedule.proyecto);
    const milestone = buildMilestone(context, schedule, args.hito, canViewFinancial, getMexicoCityDateKey());
    if (!milestone) return null;

    const transactions = canViewFinancial
      ? await Promise.all(milestone.transactionCandidates.map(async (source) => ({
          id: source.transaction._id,
          fecha: source.transaction.fecha,
          status: source.transaction.status,
          categoria: source.transaction.categoria,
          proveedor: source.transaction.proveedor,
          moneda: source.transaction.moneda,
          amount: source.amount,
          decision: source.decision,
          selected: milestone.selectedTransactionIds.has(source.transaction._id),
          exactCategory: source.exactCategory,
          evidence: await Promise.all(source.documents.map(async (document) => ({
            id: document._id,
            name: document.nombre,
            type: document.type,
            url: document.storage_id ? await ctx.storage.getUrl(document.storage_id) : document.image ?? null,
          }))),
          hasLegacyReceipt: Boolean(source.transaction.comprobante || source.transaction.factura),
        })))
      : [];
    const requisitions = args.hito === "suministro"
      ? await Promise.all(milestone.requisitionCandidates.map(async (source) => ({
          id: source.requisition._id,
          fechaSolicitud: source.requisition.fecha_solicitud,
          fechaEntrega: source.requisition.fecha_entrega,
          status: source.requisition.status,
          statusEntrega: source.requisition.status_entrega,
          solicitante: source.requisition.solicitante_nombre,
          itemCount: source.items.length,
          amount: canViewFinancial ? source.amount : undefined,
          decision: source.decision,
          selected: milestone.selectedRequisitionIds.has(source.requisition._id),
          evidence: await Promise.all(source.documents.map(async (document) => ({
            id: document._id,
            name: document.nombre,
            type: document.type,
            url: await ctx.storage.getUrl(document.storage_id),
          }))),
        })))
      : [];

    return {
      ...toPublicMilestone(milestone),
      canManageLinks: canViewFinancial,
      transactions,
      requisitions,
    };
  },
});

export const setMilestoneLinkDecisionDef = mutationDef({
  args: {
    schedule_id: v.id("programa_obra"),
    hito: v.union(v.literal("anticipo"), v.literal("suministro"), v.literal("finiquito")),
    source_type: v.union(v.literal("transaccion"), v.literal("requisicion")),
    transaccion_id: v.optional(v.id("transacciones")),
    requisicion_id: v.optional(v.id("requisiciones")),
    decision: v.union(v.literal("confirmed"), v.literal("rejected")),
  },
  handler: async (ctx, args) => {
    const reviewer = await assertInvoiceReviewer(ctx);
    const schedule = await ctx.db.get(args.schedule_id);
    if (!schedule) throw new Error("El programa de obra ya no existe.");
    await assertProjectAccess(ctx, schedule.proyecto);
    await assertPartidaInProject(ctx, schedule.partida_id, schedule.proyecto);

    const hasTransaction = args.source_type === "transaccion" && Boolean(args.transaccion_id) && !args.requisicion_id;
    const hasRequisition = args.source_type === "requisicion" && Boolean(args.requisicion_id) && !args.transaccion_id;
    if (!hasTransaction && !hasRequisition) {
      throw new Error("Selecciona exactamente una fuente válida para el hito.");
    }
    if (args.transaccion_id) {
      const transaction = await ctx.db.get(args.transaccion_id);
      if (!transaction || transaction.proyecto !== schedule.proyecto) {
        throw new Error("La transacción no pertenece al proyecto.");
      }
      const partidas = await ctx.db
        .query("partidas")
        .withIndex("by_proyecto_nivel_nombre", (q) => q.eq("proyecto", schedule.proyecto))
        .collect();
      const partidaIds = getDescendantPartidaIds(schedule, partidas);
      const pagos = await ctx.db
        .query("pagos")
        .withIndex("by_transaccion", (q) => q.eq("transaccion_id", transaction._id))
        .collect();
      if (!pagos.some((pago) => pago.partida_id && partidaIds.has(pago.partida_id))) {
        throw new Error("La transacción no está asignada a esta partida ni a sus descendientes.");
      }
      const validCategory = args.hito === "finiquito"
        ? !transactionMatchesMilestone(transaction.categoria, "anticipo") &&
          !transactionMatchesMilestone(transaction.categoria, "suministro")
        : transactionMatchesMilestone(transaction.categoria, args.hito);
      if (!validCategory) {
        throw new Error("La categoría de la transacción no corresponde al hito seleccionado.");
      }
    }
    if (args.requisicion_id) {
      if (args.hito !== "suministro") {
        throw new Error("Las requisiciones solo pueden asociarse al hito de suministro.");
      }
      const requisition = await ctx.db.get(args.requisicion_id);
      if (!requisition || requisition.proyecto !== schedule.proyecto) {
        throw new Error("La requisición no pertenece al proyecto.");
      }
      const partidas = await ctx.db
        .query("partidas")
        .withIndex("by_proyecto_nivel_nombre", (q) => q.eq("proyecto", schedule.proyecto))
        .collect();
      const partidaIds = getDescendantPartidaIds(schedule, partidas);
      const items = await ctx.db
        .query("requisicion_items")
        .withIndex("by_requisicion", (q) => q.eq("requisicion_id", requisition._id))
        .collect();
      if (!items.some((item) => partidaIds.has(item.partida_id))) {
        throw new Error("La requisición no contiene conceptos de esta partida ni de sus descendientes.");
      }
    }

    const links = await ctx.db
      .query("programa_obra_hito_links")
      .withIndex("by_programa_hito", (q) => q.eq("programa_obra_id", schedule._id).eq("hito", args.hito))
      .collect();
    const existing = links.find((link) =>
      args.source_type === "transaccion"
        ? link.source_type === "transaccion" && link.transaccion_id === args.transaccion_id
        : link.source_type === "requisicion" && link.requisicion_id === args.requisicion_id,
    );
    const now = Date.now();
    if (existing) {
      await ctx.db.patch(existing._id, {
        decision: args.decision,
        decided_by_id: reviewer._id,
        decided_by_name: reviewer.name,
        updated_at: now,
      });
      return existing._id;
    }
    return await ctx.db.insert("programa_obra_hito_links", {
      proyecto: schedule.proyecto,
      programa_obra_id: schedule._id,
      partida_id: schedule.partida_id,
      hito: args.hito,
      source_type: args.source_type,
      transaccion_id: args.transaccion_id,
      requisicion_id: args.requisicion_id,
      decision: args.decision,
      decided_by_id: reviewer._id,
      decided_by_name: reviewer.name,
      created_at: now,
      updated_at: now,
    });
  },
});

// ============================================================
// PAYMENT DISTRIBUTION (Phase 5)
// ============================================================

// Distribute a payment amount among familias based on ponderación weights.
// If no weights are configured (all 0%), the full amount goes to the nivel 1 partida directly.
// Returns an array of { partida_id, monto } line items to be used in transaction creation.
export const distributePaymentByPonderacionDef = queryDef({
  args: {
    proyecto_id: v.id("desarrollos"),
    partida_nombre: v.string(), // Nivel 1 partida name
    monto: v.number(), // Total amount to distribute
  },
  handler: async (ctx, args) => {
    await assertProjectAccess(ctx, args.proyecto_id);
    // Get ponderaciones for children of this partida
    const ponderaciones = await ctx.db
      .query("programa_obra_ponderacion")
      .withIndex("by_proyecto_parent", (q) =>
        q.eq("proyecto", args.proyecto_id).eq("parent_partida_nombre", args.partida_nombre)
      )
      .collect();

    // If no weights configured, return null to indicate direct payment
    const totalWeight = ponderaciones.reduce((s, p) => s + p.peso, 0);
    if (ponderaciones.length === 0 || totalWeight === 0) {
      return null; // Caller should assign to nivel 1 partida directly
    }

    const partidaIds = Array.from(new Set(ponderaciones.map((pond) => pond.partida_id)));
    const partidas = await mapReadBatches(
      partidaIds,
      (id): Promise<Doc<"partidas"> | null> => ctx.db.get(id),
    );
    const partidaById = new Map(
      partidas.flatMap((p) => (p ? [[String(p._id), p] as const] : [])),
    );

    // Distribute proportionally
    const lineItems = [];
    let distributed = 0;

    for (let i = 0; i < ponderaciones.length; i++) {
      const pond = ponderaciones[i];
      const isLast = i === ponderaciones.length - 1;

      // Last item gets the remainder to avoid floating-point rounding issues
      const amount = isLast
        ? args.monto - distributed
        : Math.round((pond.peso / totalWeight) * args.monto * 100) / 100;

      const partida = partidaById.get(String(pond.partida_id)) ?? null;
      if (partida) {
        lineItems.push({
          partida_id: partida._id,
          partida: partida.nombre,
          familia: partida.familia,
          sub_partida: partida.sub_partida,
          monto: amount,
        });
        distributed += amount;
      }
    }

    return lineItems;
  },
});
