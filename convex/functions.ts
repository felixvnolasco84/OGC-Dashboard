import { feeBudgetConvert, getBudgetIndirectos } from "./indirectosBudget";
import { canonicalFeeConcepts } from "./feeConceptRules";
import { repairProjectPaymentTotals } from "./budgetMaintenance";
import { mutation as rawMutation, internalMutation as rawInternalMutation } from "./workspaceServer";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { DataModel, Doc, Id } from "./_generated/dataModel";
import { Triggers } from "convex-helpers/server/triggers";
import { customCtx, customMutation } from "convex-helpers/server/customFunctions";
import { calculateHonorariosFromRecords, getHonorariosModo, isHonorariosPartida } from "./honorariosRules";
import { calculatePresupuestoMetrics } from "./presupuestoRules";
import { approvedBudgetPatch } from "./budgetRollupRules";
import { calculateHierarchyPaymentTotals } from "./paymentHierarchyRules";
import { mapReadBatches } from "./queryReads";

// Initialize Triggers with table types from schema.ts
const triggers = new Triggers<DataModel>();
const wrappedDbs = new WeakSet<object>();

/**
 * Load all payments for a project using the `pagos.by_proyecto` index, falling
 * back in batches via `by_transaccion` only for historical rows lacking `proyecto_id`.
 */
export async function loadProjectPagos(
  ctx: { db: any },
  proyectoId: string,
  transactions: ReadonlyArray<{ _id: any }>,
): Promise<Doc<"pagos">[]> {
  const projectPayments: Doc<"pagos">[] = await ctx.db
    .query("pagos")
    .withIndex("by_proyecto_concepto", (q: any) => q.eq("proyecto_id", proyectoId))
    .collect();
  if (transactions.length === 0) return projectPayments;

  const indexedPaymentIds = new Set(projectPayments.map((pago) => String(pago._id)));
  const indexedTransactionIds = new Set(projectPayments.map((pago) => String(pago.transaccion_id)));
  const legacyTransactionIds = transactions
    .map((tx) => tx._id)
    .filter((txId) => !indexedTransactionIds.has(String(txId)));
  if (legacyTransactionIds.length === 0) return projectPayments;

  const legacyGroups = await mapReadBatches(legacyTransactionIds, (txId): Promise<Doc<"pagos">[]> =>
    ctx.db
      .query("pagos")
      .withIndex("by_transaccion", (q: any) => q.eq("transaccion_id", txId))
      .collect(),
  );
  const combined = [...projectPayments];
  for (const group of legacyGroups) {
    for (const pago of group) {
      if (!indexedPaymentIds.has(String(pago._id))) {
        indexedPaymentIds.add(String(pago._id));
        combined.push(pago);
      }
    }
  }
  return combined;
}

export function countTransactionCurrencies(transactions: ReadonlyArray<{ moneda?: string | null }>) {
  const counts = new Map<string, number>();
  for (const transaction of transactions) {
    if (!transaction) continue;
    const currency = (transaction.moneda || "MXN").trim() || "MXN";
    counts.set(currency, (counts.get(currency) || 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, count]) => count > 0)
    .map(([moneda, count]) => ({ moneda, count }));
}

function dominantCurrencyFromCounts(counts: ReadonlyArray<{ moneda: string; count: number }>) {
  let dominantCurrency = "MXN";
  let maxCount = 0;
  for (const entry of counts) {
    if (entry.count > maxCount) {
      maxCount = entry.count;
      dominantCurrency = entry.moneda;
    }
  }
  return dominantCurrency;
}

function partidaRootName(partida: Pick<Doc<"partidas">, "nivel" | "nombre" | "partida_nombre">) {
  return partida.nivel === 1 ? partida.nombre : (partida.partida_nombre || partida.nombre || "");
}

/**
 * Incrementally apply signed paid-amount deltas to each affected partida and
 * its direct family/root ancestors without reloading the entire subtree.
 * Returns true if any nivel 1 partida was patched.
 */
export async function applyPagadoDeltaForPartidas(
  ctx: { db: any },
  proyectoDoc: Doc<"desarrollos"> | null,
  deltasByPartidaId: ReadonlyMap<string, number>,
  preloadedPartidas?: ReadonlyMap<string, Doc<"partidas">>,
): Promise<boolean> {
  if (!deltasByPartidaId.size) return false;
  const proyectoId = proyectoDoc?._id;
  const missingIds = [...deltasByPartidaId.keys()].filter((id) => !preloadedPartidas?.has(id));
  const fetchedPartidas = missingIds.length
    ? await mapReadBatches(missingIds, (id): Promise<Doc<"partidas"> | null> => ctx.db.get(id))
    : [];
  const partidaById = new Map<string, Doc<"partidas">>();
  if (preloadedPartidas) {
    for (const [id, doc] of preloadedPartidas.entries()) partidaById.set(id, doc);
  }
  for (let i = 0; i < missingIds.length; i++) {
    const doc = fetchedPartidas[i];
    if (doc) partidaById.set(missingIds[i], doc);
  }

  const familyCache = new Map<string, Doc<"partidas">[]>();
  const rootCache = new Map<string, Doc<"partidas">[]>();
  const pendingDeltas = new Map<string, { doc: Doc<"partidas">; delta: number }>();

  const accumulateDelta = (doc: Doc<"partidas">, delta: number) => {
    if (delta === 0) return;
    // When honorarios_monto is tracked on the project, HONORARIOS level 1 is
    // authoritative from honorarios_monto rather than direct payment sums.
    if (doc.nivel === 1 && isHonorariosPartida(doc) && proyectoDoc?.honorarios_monto !== undefined) {
      return;
    }
    const key = String(doc._id);
    const existing = pendingDeltas.get(key);
    if (existing) existing.delta += delta;
    else pendingDeltas.set(key, { doc, delta });
  };

  for (const [partidaId, delta] of deltasByPartidaId.entries()) {
    if (delta === 0) continue;
    const partida = partidaById.get(partidaId);
    if (!partida || (proyectoId && partida.proyecto !== proyectoId)) continue;

    accumulateDelta(partida, delta);
    const rootName = partidaRootName(partida);
    const targetProject = partida.proyecto;

    if (partida.nivel === 3 && rootName && partida.familia) {
      const famKey = `${targetProject}|${rootName}|${partida.familia}`;
      let families = familyCache.get(famKey);
      if (!families) {
        const rows: Doc<"partidas">[] = await ctx.db
          .query("partidas")
          .withIndex("by_proyecto_nivel_partida_familia", (q: any) =>
            q.eq("proyecto", targetProject).eq("nivel", 2).eq("partida_nombre", rootName).eq("familia", partida.familia),
          )
          .collect();
        families = rows;
        familyCache.set(famKey, rows);
      }
      for (const fam of families) accumulateDelta(fam, delta);
    }

    if ((partida.nivel === 2 || partida.nivel === 3) && rootName) {
      const rKey = `${targetProject}|${rootName}`;
      let roots = rootCache.get(rKey);
      if (!roots) {
        const rows: Doc<"partidas">[] = await ctx.db
          .query("partidas")
          .withIndex("by_proyecto_nivel_nombre", (q: any) =>
            q.eq("proyecto", targetProject).eq("nivel", 1).eq("nombre", rootName),
          )
          .collect();
        roots = rows;
        rootCache.set(rKey, rows);
      }
      for (const root of roots) accumulateDelta(root, delta);
    }
  }

  let patchedNivel1 = false;
  for (const { doc, delta } of pendingDeltas.values()) {
    if (delta === 0) continue;
    const pagado = (doc.pagado || 0) + delta;
    const por_gastar = (doc.presupuesto_aprobado || 0) - pagado;
    if (doc.pagado !== pagado || doc.por_gastar !== por_gastar) {
      await ctx.db.patch(doc._id, { pagado, por_gastar });
      if (doc.nivel === 1) patchedNivel1 = true;
    }
  }
  return patchedNivel1;
}

// Register trigger for pagos table to update pagado field in partidas
triggers.register("pagos", async (ctx, change) => {
  try {
    const newDoc = change.operation === "insert" || change.operation === "update" ? change.newDoc : null;
    const oldDoc = change.operation === "update" || change.operation === "delete" ? change.oldDoc : null;
    const payment = newDoc ?? oldDoc;

    if (!payment) {
      return;
    }

    if (
      change.operation === "update" &&
      oldDoc &&
      newDoc &&
      oldDoc.partida_id === newDoc.partida_id &&
      (oldDoc.monto || 0) === (newDoc.monto || 0) &&
      oldDoc.transaccion_id === newDoc.transaccion_id
    ) {
      return;
    }

    const newTx = newDoc ? await ctx.db.get(newDoc.transaccion_id) : null;
    const oldTx = oldDoc
      ? (newDoc && oldDoc.transaccion_id === newDoc.transaccion_id ? newTx : await ctx.db.get(oldDoc.transaccion_id))
      : null;

    const txForProject = (newTx || oldTx) as Doc<"transacciones"> | null;
    if (!txForProject?.proyecto) {
      return;
    }
    const proyectoId = txForProject.proyecto;
    const proyectoDoc = await ctx.db.get(proyectoId as Id<"desarrollos">);

    // Projects with configured automatic fee concepts rebuild all hierarchies and
    // allocations once inside repairProjectPaymentTotals.
    if (proyectoDoc?.fee_concepts?.length) {
      await updateHonorariosMonto(ctx, proyectoId);
      return;
    }

    const affectedIds = new Set<Id<"partidas">>();
    if (newDoc?.partida_id) affectedIds.add(newDoc.partida_id);
    if (oldDoc?.partida_id) affectedIds.add(oldDoc.partida_id);

    const affectedList = [...affectedIds];
    const fetchedAffected = affectedList.length
      ? await mapReadBatches(affectedList, (id): Promise<Doc<"partidas"> | null> => ctx.db.get(id))
      : [];
    const preloadedPartidas = new Map<string, Doc<"partidas">>();
    const affectedPartidas: Doc<"partidas">[] = [];
    for (const doc of fetchedAffected) {
      if (doc && doc.proyecto === proyectoId) {
        preloadedPartidas.set(String(doc._id), doc);
        affectedPartidas.push(doc);
      }
    }

    const deltasByPartidaId = new Map<string, number>();
    const oldPaidAmount =
      oldDoc?.partida_id && oldTx && oldTx.proyecto === proyectoId && oldTx.status === "Pagado"
        ? (oldDoc.monto || 0)
        : 0;
    const newPaidAmount =
      newDoc?.partida_id && newTx && newTx.proyecto === proyectoId && newTx.status === "Pagado"
        ? (newDoc.monto || 0)
        : 0;

    if (oldDoc?.partida_id && oldPaidAmount !== 0) {
      const key = String(oldDoc.partida_id);
      deltasByPartidaId.set(key, (deltasByPartidaId.get(key) || 0) - oldPaidAmount);
    }
    if (newDoc?.partida_id && newPaidAmount !== 0) {
      const key = String(newDoc.partida_id);
      deltasByPartidaId.set(key, (deltasByPartidaId.get(key) || 0) + newPaidAmount);
    }
    for (const [key, delta] of deltasByPartidaId.entries()) {
      if (delta === 0) deltasByPartidaId.delete(key);
    }

    const patchedNivel1 = deltasByPartidaId.size > 0
      ? await applyPagadoDeltaForPartidas(ctx, proyectoDoc, deltasByPartidaId, preloadedPartidas)
      : false;

    const manualMode = getHonorariosModo(proyectoDoc?.honorarios_modo) === "transacciones";
    const shouldRecalculate = manualMode
      ? affectedPartidas.some(isHonorariosPartida)
      : Boolean(proyectoDoc?.excluded_partidas_honorarios?.length);

    if (shouldRecalculate) {
      await updateHonorariosMonto(ctx, proyectoId);
    } else if (deltasByPartidaId.size > 0 && (!patchedNivel1 || !wrappedDbs.has(ctx.db))) {
      await updateMeticasPresupuesto(ctx, proyectoId);
    }
  } catch (error) {
    console.error("❌ Error in payment trigger:", error);
    throw error; // Re-throw to see the error in Convex logs
  }
});

// Helper to calculate pagado for a specific set of partida IDs (only "Pagado" transactions)
async function calculatePagadoForPartidas(ctx: { db: any }, partidaIds: any[], proyectoId: string): Promise<Map<string, number>> {
  const pagadoMap = new Map<string, number>();
  if (partidaIds.length === 0) return pagadoMap;

  const pagosArrays = await mapReadBatches(partidaIds, (id): Promise<Doc<"pagos">[]> =>
    ctx.db
      .query("pagos")
      .withIndex("by_partida_id", (q: any) => q.eq("partida_id", id))
      .collect(),
  );

  const uniqueTxIds = new Set<string>();
  for (const pagos of pagosArrays) {
    for (const pago of pagos) {
      if (pago.transaccion_id) uniqueTxIds.add(String(pago.transaccion_id));
    }
  }

  const txIdList = [...uniqueTxIds];
  const txDocs = txIdList.length
    ? await mapReadBatches(txIdList, (id): Promise<Doc<"transacciones"> | null> => ctx.db.get(id))
    : [];
  const txById = new Map<string, any>();
  for (let i = 0; i < txIdList.length; i++) {
    if (txDocs[i]) txById.set(txIdList[i], txDocs[i]);
  }

  for (let i = 0; i < partidaIds.length; i++) {
    const partidaId = partidaIds[i];
    const pagos = pagosArrays[i];
    let total = 0;

    for (const pago of pagos) {
      const transaction = txById.get(String(pago.transaccion_id));
      if (transaction && transaction.proyecto === proyectoId && transaction.status === "Pagado") {
        total += (pago.monto || 0);
      }
    }

    pagadoMap.set(partidaId, total);
  }

  return pagadoMap;
}

// Recalculate from direct payments at every level, including parent payments
// even when the parent also has children. Cached parent totals are never summed.
async function updatePagadoForHierarchy(
  ctx: { db: any },
  context: { partida: string; familia: string; sub_partida: string; nivel: number; proyecto: string },
) {
  const { partida, familia, sub_partida, nivel, proyecto } = context;
  const [roots, families, leaves, project] = await Promise.all([
    ctx.db.query("partidas").withIndex("by_proyecto_nivel_nombre", (q: any) =>
      q.eq("proyecto", proyecto).eq("nivel", 1).eq("nombre", partida)).collect(),
    ctx.db.query("partidas").withIndex("by_proyecto_nivel_partida_familia", (q: any) =>
      q.eq("proyecto", proyecto).eq("nivel", 2).eq("partida_nombre", partida)).collect(),
    ctx.db.query("partidas").withIndex("by_proyecto_nivel_partida_familia", (q: any) =>
      q.eq("proyecto", proyecto).eq("nivel", 3).eq("partida_nombre", partida)).collect(),
    ctx.db.get(proyecto),
  ]);
  const allPartidas: Doc<"partidas">[] = [...roots, ...families, ...leaves];
  const directPayments = await calculatePagadoForPartidas(ctx, allPartidas.map((item) => item._id), proyecto);
  const totals = calculateHierarchyPaymentTotals(allPartidas, directPayments, project?.honorarios_monto);
  for (const item of allPartidas) {
    const affected = item.nivel === 1 ||
      (item.nivel === 2 && item.familia === familia) ||
      (item.nivel === 3 && nivel === 3 && item.familia === familia && item.sub_partida === sub_partida);
    if (!affected) continue;
    const pagado = totals.get(String(item._id)) || 0;
    const por_gastar = item.presupuesto_aprobado - pagado;
    if (item.pagado !== pagado || item.por_gastar !== por_gastar) {
      await ctx.db.patch(item._id, { pagado, por_gastar });
    }
  }
}

// Helper function to cascade presupuesto_aprobado updates up the hierarchy
async function cascadePresupuestoAprobadoUpdate(
  ctx: { db: any },
  updatedPartida: any,
) {
  const { nivel, proyecto, partida_nombre, familia } = updatedPartida;

  try {
    // If nivel 3 (sub_partida) was updated, recalculate nivel 2 (familia)
    if (nivel === 3 && partida_nombre && familia) {
      const nivel3Items = await ctx.db
        .query("partidas")
        .withIndex("by_proyecto_nivel_partida_familia", (q: any) =>
          q.eq("proyecto", proyecto).eq("nivel", 3).eq("partida_nombre", partida_nombre).eq("familia", familia),
        )
        .collect();

      const totalPresupuestoAprobado = nivel3Items.reduce(
        (sum: number, item: any) => sum + (item.presupuesto_aprobado || 0),
        0,
      );

      const nivel2Items = await ctx.db
        .query("partidas")
        .withIndex("by_proyecto_nivel_partida_familia", (q: any) =>
          q.eq("proyecto", proyecto).eq("nivel", 2).eq("partida_nombre", partida_nombre).eq("familia", familia),
        )
        .collect();

      for (const item of nivel2Items) {
        const pagado = item.pagado || 0;
        await ctx.db.patch(item._id, approvedBudgetPatch(totalPresupuestoAprobado, pagado));
      }
    }

    // If nivel 2 (familia) was updated, recalculate nivel 1 (partida)
    if ((nivel === 2 || nivel === 3) && partida_nombre) {
      const nivel2Items = await ctx.db
        .query("partidas")
        .withIndex("by_proyecto_nivel_partida_familia", (q: any) =>
          q.eq("proyecto", proyecto).eq("nivel", 2).eq("partida_nombre", partida_nombre),
        )
        .collect();

      const totalPresupuestoAprobado = nivel2Items.reduce(
        (sum: number, item: any) => sum + (item.presupuesto_aprobado || 0),
        0,
      );

      const nivel1Items = await ctx.db
        .query("partidas")
        .withIndex("by_proyecto_nivel_nombre", (q: any) =>
          q.eq("proyecto", proyecto).eq("nivel", 1).eq("nombre", partida_nombre),
        )
        .collect();

      for (const item of nivel1Items) {
        const pagado = item.pagado || 0;
        await ctx.db.patch(item._id, approvedBudgetPatch(totalPresupuestoAprobado, pagado));
      }
    }
  } catch (error) {
    console.error("❌ Error cascading presupuesto_aprobado update:", error);
    throw error;
  }
}

// Register trigger for partidas table to cascade presupuesto_aprobado updates
triggers.register("partidas", async (ctx, change) => {
  try {
    let partida;
    if (change.operation === "insert" || change.operation === "update") {
      partida = change.newDoc;
    } else if (change.operation === "delete") {
      partida = change.oldDoc;
    }

    if (!partida || !partida.proyecto) {
      return;
    }

    // Update por_gastar if presupuesto_aprobado changed
    if (change.operation === "update" && change.oldDoc) {
      const oldAprobado = change.oldDoc.presupuesto_aprobado;
      const newAprobado = change.newDoc.presupuesto_aprobado;
      const newPagado = change.newDoc.pagado;

      if (oldAprobado !== newAprobado) {
        const newPorGastar = newAprobado - (newPagado || 0);
        await ctx.db.patch(change.id, { por_gastar: newPorGastar });

        await cascadePresupuestoAprobadoUpdate(ctx, partida);
        const project = await ctx.db.get(partida.proyecto);
        if (project?.fee_concepts?.length) await repairProjectPaymentTotals(ctx, partida.proyecto);

        await updateMeticasPresupuesto(ctx, partida.proyecto);
      } else if (partida.nivel === 1 && (
        change.oldDoc.pagado !== newPagado ||
        change.oldDoc.presupuesto_original !== change.newDoc.presupuesto_original
      )) {
        await updateMeticasPresupuesto(ctx, partida.proyecto);
      }
    }

    // On insert, calculate initial por_gastar
    if (change.operation === "insert") {
      const porGastar = partida.presupuesto_aprobado - (partida.pagado || 0);
      if (partida.por_gastar !== porGastar) {
        await ctx.db.patch(change.id, { por_gastar: porGastar });
      }
    }
    if (change.operation !== "update") {
      const project = await ctx.db.get(partida.proyecto);
      if (project?.fee_concepts?.length) await repairProjectPaymentTotals(ctx, partida.proyecto);
      if (partida.nivel === 1) await updateMeticasPresupuesto(ctx, partida.proyecto);
    }
    if (change.operation === "update" && change.oldDoc?.presupuesto_original !== partida.presupuesto_original) {
      const project = await ctx.db.get(partida.proyecto);
      if (project?.fee_concepts?.length) await repairProjectPaymentTotals(ctx, partida.proyecto);
    }
  } catch (error) {
    console.error("❌ Error in partida trigger:", error);
    throw error;
  }
});

// Helper function to update or create meticas_presupuesto for a proyecto
async function updateMeticasPresupuesto(
  ctx: { db: any },
  proyectoId: string,
) {
  try {
    const proyecto = await ctx.db.get(proyectoId);
    const needsFeeRecords =
      proyecto?.indirectos_porcentaje !== undefined || Boolean(proyecto?.fee_concepts?.length);
    const partidas = needsFeeRecords
      ? await ctx.db
          .query("partidas")
          .withIndex("by_proyecto_nivel_nombre", (q: any) => q.eq("proyecto", proyectoId))
          .collect()
      : await ctx.db
          .query("partidas")
          .withIndex("by_nivel_proyecto", (q: any) =>
            q.eq("nivel", 1).eq("proyecto", proyectoId),
          )
          .collect();

    const indirectos = await getBudgetIndirectos(ctx, proyecto, { partidas }, false);
    const honorariosActual = indirectos.honorariosMontoActual ?? proyecto?.honorarios_monto;
    const { presupuesto_original, presupuesto_aprobado, gasto_total, por_gastar } =
      calculatePresupuestoMetrics(partidas, honorariosActual, indirectos);

    const existingMetrics = await ctx.db
      .query("meticas_presupuesto")
      .withIndex("by_proyecto", (q: any) => q.eq("proyecto", proyectoId))
      .first();

    if (existingMetrics) {
      await ctx.db.patch(existingMetrics._id, {
        presupuesto_original,
        presupuesto_aprobado,
        gasto_total,
        por_gastar,
      });
    } else {
      await ctx.db.insert("meticas_presupuesto", {
        proyecto: proyectoId,
        presupuesto_original,
        presupuesto_aprobado,
        gasto_total,
        por_gastar,
      });
    }
  } catch (error) {
    console.error("❌ Error updating meticas_presupuesto:", error);
    throw error;
  }
}

// Helper function to calculate and update honorarios monto for a proyecto
async function updateHonorariosMonto(
  ctx: { db: any },
  proyectoId: string,
) {
  try {
    const proyecto = await ctx.db.get(proyectoId);
    if (!proyecto) {
      return;
    }
    if (proyecto.fee_concepts?.length) {
      await repairProjectPaymentTotals(ctx, proyectoId as Id<"desarrollos">);
      return;
    }

    const modo = getHonorariosModo(proyecto.honorarios_modo);
    let roundedHonorariosMonto: number;
    let nivel1Partidas: Doc<"partidas">[] | undefined;

    if (modo === "transacciones") {
      // Only honorarios partidas and their linked payments/transactions matter.
      const partidas: Doc<"partidas">[] = await ctx.db
        .query("partidas")
        .withIndex("by_proyecto_nivel_nombre", (q: any) => q.eq("proyecto", proyectoId))
        .collect();
      nivel1Partidas = partidas.filter((p) => p.nivel === 1);
      const honorariosPartidas = partidas.filter(isHonorariosPartida);
      const pagos: Doc<"pagos">[] = honorariosPartidas.length
        ? (await mapReadBatches(honorariosPartidas, (p): Promise<Doc<"pagos">[]> =>
          ctx.db
            .query("pagos")
            .withIndex("by_partida_id", (q: any) => q.eq("partida_id", p._id))
            .collect(),
        )).flat()
        : [];
      const txIds = [...new Set(pagos.map((p) => String(p.transaccion_id)).filter(Boolean))];
      const txDocs = txIds.length ? await mapReadBatches(txIds, (id): Promise<Doc<"transacciones"> | null> => ctx.db.get(id)) : [];
      const transactions = txDocs.filter((tx): tx is Doc<"transacciones"> => Boolean(tx && tx.proyecto === proyectoId));
      roundedHonorariosMonto = calculateHonorariosFromRecords({
        proyectoId,
        modo: proyecto.honorarios_modo,
        porcentaje: proyecto.honorarios_porcentaje,
        feeConcepts: proyecto.fee_concepts,
        convert: feeBudgetConvert(proyecto),
        excludedPartidas: proyecto.excluded_partidas_honorarios,
        transactions,
        partidas,
        pagos,
      });
    } else if (!(proyecto.honorarios_porcentaje && proyecto.honorarios_porcentaje > 0)) {
      roundedHonorariosMonto = 0;
    } else {
      const transactions = await ctx.db
        .query("transacciones")
        .withIndex("by_proyecto", (q: any) => q.eq("proyecto", proyectoId))
        .collect();
      const hasExclusions = Boolean(proyecto.excluded_partidas_honorarios?.length);
      const partidas = hasExclusions
        ? await ctx.db
          .query("partidas")
          .withIndex("by_proyecto_nivel_nombre", (q: any) => q.eq("proyecto", proyectoId))
          .collect()
        : [];
      const pagos = hasExclusions ? await loadProjectPagos(ctx, proyectoId, transactions) : [];
      roundedHonorariosMonto = calculateHonorariosFromRecords({
        proyectoId,
        modo: proyecto.honorarios_modo,
        porcentaje: proyecto.honorarios_porcentaje,
        feeConcepts: proyecto.fee_concepts,
        convert: feeBudgetConvert(proyecto),
        excludedPartidas: proyecto.excluded_partidas_honorarios,
        transactions,
        partidas,
        pagos,
      });
    }

    if (proyecto.honorarios_monto !== roundedHonorariosMonto) {
      await ctx.db.patch(proyectoId, {
        honorarios_monto: roundedHonorariosMonto,
      });
    }

    const patchedFeeRoot = await updateHonorariosPartida(ctx, proyectoId, roundedHonorariosMonto, proyecto, nivel1Partidas);
    if (!patchedFeeRoot || !wrappedDbs.has(ctx.db)) {
      await updateMeticasPresupuesto(ctx, proyectoId);
    }
  } catch (error) {
    console.error("❌ Error updating honorarios_monto:", error);
    throw error;
  }
}

// Helper function to update the HONORARIOS partida with honorarios_monto
// Handles different case variations: "HONORARIOS", "Honorarios", "honorarios"
async function updateHonorariosPartida(
  ctx: { db: any },
  proyectoId: string,
  honorariosMonto: number,
  preloadedProject?: Doc<"desarrollos"> | null,
  preloadedNivel1Partidas?: Doc<"partidas">[],
): Promise<boolean> {
  try {
    const nivel1Partidas = preloadedNivel1Partidas ?? await ctx.db
      .query("partidas")
      .withIndex("by_nivel_proyecto", (q: any) =>
        q.eq("nivel", 1).eq("proyecto", proyectoId),
      )
      .collect();

    const project = preloadedProject !== undefined ? preloadedProject : await ctx.db.get(proyectoId);
    const sourceId = project?.fee_concepts?.find((c: { concepto: string; partida_id: string }) => c.concepto === "honorarios")?.partida_id;
    const honorariosPartida = nivel1Partidas.find((p: Doc<"partidas">) => sourceId ? p._id === sourceId : isHonorariosPartida(p));

    if (honorariosPartida) {
      const presupuestoAprobado = honorariosPartida.presupuesto_aprobado || 0;
      const porGastar = presupuestoAprobado - honorariosMonto;
      if (honorariosPartida.pagado !== honorariosMonto || honorariosPartida.por_gastar !== porGastar) {
        await ctx.db.patch(honorariosPartida._id, {
          pagado: honorariosMonto,
          por_gastar: porGastar,
        });
        return true;
      }
    }
    return false;
  } catch (error) {
    console.error("❌ Error updating HONORARIOS partida:", error);
    throw error;
  }
}

// Helper function to update proyecto's primary currency based on transaction history
async function updateProyectoMonedaPrincipal(ctx: { db: any }, proyectoId: string) {
  const transactions = await ctx.db
    .query("transacciones")
    .withIndex("by_proyecto", (q: any) => q.eq("proyecto", proyectoId))
    .collect();

  const moneda_counts = countTransactionCurrencies(transactions);
  const dominantCurrency = dominantCurrencyFromCounts(moneda_counts);
  await ctx.db.patch(proyectoId, { moneda_principal: dominantCurrency, moneda_counts });
  console.log(`✅ Updated proyecto ${proyectoId} currency to ${dominantCurrency}`);
}

/**
 * Incrementally update `desarrollos.moneda_counts` and `moneda_principal` by
 * applying signed currency count deltas, falling back to full computation once
 * when `moneda_counts` has not been initialized yet.
 */
export async function applyProyectoMonedaCountDeltas(
  ctx: { db: any },
  proyectoId: string,
  deltas: ReadonlyArray<readonly [string | undefined | null, number]>,
) {
  const project = await ctx.db.get(proyectoId);
  if (!project) return;
  if (!project.moneda_counts) {
    await updateProyectoMonedaPrincipal(ctx, proyectoId);
    return;
  }
  const counts = new Map<string, number>();
  for (const entry of project.moneda_counts as Array<{ moneda: string; count: number }>) {
    if (entry.count > 0) counts.set(entry.moneda, entry.count);
  }
  let changed = false;
  for (const [rawCurrency, delta] of deltas) {
    if (!delta) continue;
    const currency = (rawCurrency || "MXN").trim() || "MXN";
    const next = Math.max(0, (counts.get(currency) || 0) + delta);
    if (next !== (counts.get(currency) || 0)) changed = true;
    if (next > 0) counts.set(currency, next);
    else counts.delete(currency);
  }
  if (!changed) return;
  const moneda_counts = [...counts.entries()].map(([moneda, count]) => ({ moneda, count }));
  const dominantCurrency = dominantCurrencyFromCounts(moneda_counts);
  await ctx.db.patch(proyectoId, {
    moneda_counts,
    ...(project.moneda_principal !== dominantCurrency ? { moneda_principal: dominantCurrency } : {}),
  });
}

async function refreshTransactionHierarchies(
  ctx: { db: any },
  transaction: any,
  direction: 1 | -1,
  proyectoDoc: Doc<"desarrollos"> | null,
) {
  const payments: Doc<"pagos">[] = await ctx.db
    .query("pagos")
    .withIndex("by_transaccion", (q: any) => q.eq("transaccion_id", transaction._id))
    .collect();
  const deltasByPartidaId = new Map<string, number>();
  for (const payment of payments) {
    if (!payment.partida_id || !payment.monto) continue;
    const key = String(payment.partida_id);
    deltasByPartidaId.set(key, (deltasByPartidaId.get(key) || 0) + direction * payment.monto);
  }
  for (const [key, delta] of deltasByPartidaId.entries()) {
    if (delta === 0) deltasByPartidaId.delete(key);
  }
  if (deltasByPartidaId.size > 0) {
    await applyPagadoDeltaForPartidas(ctx, proyectoDoc, deltasByPartidaId);
  }
}

// Register trigger for transacciones table to update honorarios monto and currency
triggers.register("transacciones", async (ctx, change) => {
  try {
    const newDoc = change.operation === "insert" || change.operation === "update" ? change.newDoc : null;
    const oldDoc = change.operation === "update" || change.operation === "delete" ? change.oldDoc : null;
    const transaction = newDoc ?? oldDoc;

    if (!transaction || !transaction.proyecto) {
      return;
    }

    if (change.operation === "update" && oldDoc && newDoc) {
      const montoChanged = oldDoc.monto_total !== newDoc.monto_total;
      const monedaChanged = oldDoc.moneda !== newDoc.moneda;
      const statusChanged = oldDoc.status !== newDoc.status;
      const fechaChanged = oldDoc.fecha !== newDoc.fecha;
      const rateChanged = oldDoc.tipo_cambio !== newDoc.tipo_cambio;

      if (!montoChanged && !monedaChanged && !statusChanged && !fechaChanged && !rateChanged) {
        return;
      }

      if (monedaChanged) {
        await applyProyectoMonedaCountDeltas(ctx, transaction.proyecto, [
          [oldDoc.moneda, -1],
          [newDoc.moneda, 1],
        ]);
      }

      const wasPaid = oldDoc.status === "Pagado";
      const isPaid = newDoc.status === "Pagado";
      if (statusChanged && wasPaid !== isPaid) {
        const proyectoDoc = await ctx.db.get(transaction.proyecto as Id<"desarrollos">);
        if (!proyectoDoc?.fee_concepts?.length) {
          await refreshTransactionHierarchies(ctx, transaction, isPaid ? 1 : -1, proyectoDoc);
        }
      }
    } else if (change.operation === "insert" && newDoc) {
      await applyProyectoMonedaCountDeltas(ctx, transaction.proyecto, [[newDoc.moneda, 1]]);
    } else if (change.operation === "delete" && oldDoc) {
      await applyProyectoMonedaCountDeltas(ctx, transaction.proyecto, [[oldDoc.moneda, -1]]);
    }

    await updateHonorariosMonto(ctx, transaction.proyecto);
  } catch (error) {
    console.error("❌ Error in transaction trigger:", error);
    throw error;
  }
});

// Recalculate honorarios when the project calculation settings change.
triggers.register("desarrollos", async (ctx, change) => {
  try {
    if (change.operation === "update" && change.oldDoc) {
      const modeChanged = getHonorariosModo(change.oldDoc.honorarios_modo) !==
        getHonorariosModo(change.newDoc.honorarios_modo);
      const oldPercentage = change.oldDoc.honorarios_porcentaje;
      const newPercentage = change.newDoc.honorarios_porcentaje;
      const oldExcludedPartidas = JSON.stringify(change.oldDoc.excluded_partidas_honorarios || []);
      const newExcludedPartidas = JSON.stringify(change.newDoc.excluded_partidas_honorarios || []);

      const percentageChanged = oldPercentage !== newPercentage;
      const excludedPartidasChanged = oldExcludedPartidas !== newExcludedPartidas;

      if (modeChanged || percentageChanged || excludedPartidasChanged ||
          JSON.stringify(canonicalFeeConcepts(change.oldDoc.fee_concepts)) !== JSON.stringify(canonicalFeeConcepts(change.newDoc.fee_concepts)) ||
          change.oldDoc.indirectos_porcentaje !== change.newDoc.indirectos_porcentaje ||
          change.oldDoc.indirectos_fecha_inicio !== change.newDoc.indirectos_fecha_inicio) {
        if (change.oldDoc.fee_concepts?.length && !change.newDoc.fee_concepts?.length) {
          await repairProjectPaymentTotals(ctx, change.id);
          return;
        }
        await updateHonorariosMonto(ctx, change.id);
      }
    }
  } catch (error) {
    console.error("❌ Error in desarrollo trigger:", error);
    throw error;
  }
});

// Helper function to update sales project's primary currency based on transaction history
async function updateSalesProyectoMonedaPrincipal(ctx: { db: any }, salesProyectoId: string) {
  const transactions = await ctx.db
    .query("sales_transacciones")
    .withIndex("by_sales_proyecto_status", (q: any) => q.eq("sales_proyecto", salesProyectoId))
    .collect();

  const moneda_counts = countTransactionCurrencies(transactions);
  const dominantCurrency = dominantCurrencyFromCounts(moneda_counts);
  await ctx.db.patch(salesProyectoId, { moneda_principal: dominantCurrency, moneda_counts });
}

async function applySalesProyectoMonedaCountDeltas(
  ctx: { db: any },
  salesProyectoId: string,
  deltas: ReadonlyArray<readonly [string | undefined | null, number]>,
) {
  const project = await ctx.db.get(salesProyectoId);
  if (!project) return;
  if (!project.moneda_counts) {
    await updateSalesProyectoMonedaPrincipal(ctx, salesProyectoId);
    return;
  }
  const counts = new Map<string, number>();
  for (const entry of project.moneda_counts as Array<{ moneda: string; count: number }>) {
    if (entry.count > 0) counts.set(entry.moneda, entry.count);
  }
  let changed = false;
  for (const [rawCurrency, delta] of deltas) {
    if (!delta) continue;
    const currency = (rawCurrency || "MXN").trim() || "MXN";
    const next = Math.max(0, (counts.get(currency) || 0) + delta);
    if (next !== (counts.get(currency) || 0)) changed = true;
    if (next > 0) counts.set(currency, next);
    else counts.delete(currency);
  }
  if (!changed) return;
  const moneda_counts = [...counts.entries()].map(([moneda, count]) => ({ moneda, count }));
  const dominantCurrency = dominantCurrencyFromCounts(moneda_counts);
  await ctx.db.patch(salesProyectoId, {
    moneda_counts,
    ...(project.moneda_principal !== dominantCurrency ? { moneda_principal: dominantCurrency } : {}),
  });
}

// Register trigger for sales_transacciones table to update currency
triggers.register("sales_transacciones", async (ctx, change) => {
  try {
    const newDoc = change.operation === "insert" || change.operation === "update" ? change.newDoc : null;
    const oldDoc = change.operation === "update" || change.operation === "delete" ? change.oldDoc : null;
    const transaction = newDoc ?? oldDoc;

    if (!transaction || !transaction.sales_proyecto) {
      return;
    }

    if (change.operation === "update" && oldDoc && newDoc) {
      if (oldDoc.moneda !== newDoc.moneda) {
        await applySalesProyectoMonedaCountDeltas(ctx, transaction.sales_proyecto, [
          [oldDoc.moneda, -1],
          [newDoc.moneda, 1],
        ]);
      }
    } else if (change.operation === "insert" && newDoc) {
      await applySalesProyectoMonedaCountDeltas(ctx, transaction.sales_proyecto, [[newDoc.moneda, 1]]);
    } else if (change.operation === "delete" && oldDoc) {
      await applySalesProyectoMonedaCountDeltas(ctx, transaction.sales_proyecto, [[oldDoc.moneda, -1]]);
    }
  } catch (error) {
    console.error("❌ Error in sales transaction trigger:", error);
    throw error;
  }
});

// Register trigger for ingresos table to update totals when income entries change
triggers.register("ingresos", async (ctx, change) => {
  try {
    if (change.operation === "insert" && change.newDoc) {
      if (!change.newDoc.proyecto) return;
      await applyIngresosTotalsDelta(ctx, change.newDoc.proyecto, change.newDoc.monto || 0, 1);
      return;
    }
    if (change.operation === "delete" && change.oldDoc) {
      if (!change.oldDoc.proyecto) return;
      await applyIngresosTotalsDelta(ctx, change.oldDoc.proyecto, -(change.oldDoc.monto || 0), -1);
      return;
    }
    if (change.operation === "update" && change.oldDoc && change.newDoc) {
      const oldProject = change.oldDoc.proyecto;
      const newProject = change.newDoc.proyecto;
      if (oldProject === newProject) {
        if (!newProject) return;
        const deltaMonto = (change.newDoc.monto || 0) - (change.oldDoc.monto || 0);
        if (deltaMonto === 0) return;
        await applyIngresosTotalsDelta(ctx, newProject, deltaMonto, 0);
      } else {
        if (oldProject) await applyIngresosTotalsDelta(ctx, oldProject, -(change.oldDoc.monto || 0), -1);
        if (newProject) await applyIngresosTotalsDelta(ctx, newProject, change.newDoc.monto || 0, 1);
      }
    }
  } catch (error) {
    console.error("❌ Error in ingreso trigger:", error);
    throw error;
  }
});

/**
 * Incrementally update `ingresos_totals` with signed monto/count deltas,
 * initializing from the `ingresos` table only when the summary row is missing.
 */
export async function applyIngresosTotalsDelta(
  ctx: { db: any },
  proyectoId: string,
  deltaMonto: number,
  deltaCount: number,
) {
  const existingTotals = await ctx.db
    .query("ingresos_totals")
    .withIndex("by_proyecto", (q: any) => q.eq("proyecto", proyectoId))
    .first();

  if (!existingTotals) {
    await updateIngresosTotalsInternal(ctx, proyectoId);
    return;
  }

  await ctx.db.patch(existingTotals._id, {
    total_ingresos: existingTotals.total_ingresos + deltaMonto,
    total_count: Math.max(0, existingTotals.total_count + deltaCount),
    last_updated: Date.now(),
  });
}

// Helper function to update ingresos_totals (internal implementation for trigger)
export async function updateIngresosTotalsInternal(
  ctx: { db: any },
  proyectoId: string,
) {
  try {
    const ingresos = await ctx.db
      .query("ingresos")
      .withIndex("by_proyecto", (q: any) => q.eq("proyecto", proyectoId))
      .collect();

    const total_ingresos = ingresos.reduce(
      (sum: number, i: any) => sum + (i.monto || 0),
      0,
    );
    const total_count = ingresos.length;

    const existingTotals = await ctx.db
      .query("ingresos_totals")
      .withIndex("by_proyecto", (q: any) => q.eq("proyecto", proyectoId))
      .first();

    if (existingTotals) {
      await ctx.db.patch(existingTotals._id, {
        total_ingresos,
        total_count,
        last_updated: Date.now(),
      });
    } else {
      await ctx.db.insert("ingresos_totals", {
        proyecto: proyectoId,
        total_ingresos,
        total_count,
        last_updated: Date.now(),
      });
    }
  } catch (error) {
    console.error("❌ Error updating ingresos_totals:", error);
    throw error;
  }
}

/**
 * Unified post-write reconciliation for bulk transaction creation that bypasses
 * per-item triggers. Updates currency counts first, then either runs a full
 * fee-concept repair or applies incremental paid deltas + honorarios/metrics once.
 */
export async function syncAfterBulkTransactionCreate(
  ctx: { db: any },
  args: {
    proyecto: Id<"desarrollos">;
    moneda?: string;
    status: string;
    lineItems: ReadonlyArray<{ partida_id: Id<"partidas">; partidaDoc: Doc<"partidas">; monto: number }>;
  },
) {
  const proyectoStr = args.proyecto as string;
  await applyProyectoMonedaCountDeltas(ctx, proyectoStr, [[args.moneda || "MXN", 1]]);
  const project = await ctx.db.get(args.proyecto);
  if (project?.fee_concepts?.length) {
    await repairProjectPaymentTotals(ctx, args.proyecto);
    return;
  }
  if (args.status === "Pagado") {
    const deltasByPartidaId = new Map<string, number>();
    const preloadedPartidas = new Map<string, Doc<"partidas">>();
    for (const item of args.lineItems) {
      if (!item.monto) continue;
      const key = String(item.partida_id);
      deltasByPartidaId.set(key, (deltasByPartidaId.get(key) || 0) + item.monto);
      preloadedPartidas.set(key, item.partidaDoc);
    }
    await applyPagadoDeltaForPartidas(ctx, project, deltasByPartidaId, preloadedPartidas);
  }
  await updateHonorariosMonto(ctx, proyectoStr);
}

// Create wrappers that replace the built-in `mutation` and `internalMutation`
// The wrappers override `ctx` so that `ctx.db.insert`, `ctx.db.patch`, etc. run registered trigger functions
export const mutation = customMutation(
  rawMutation,
  customCtx((ctx) => {
    const wrapped = triggers.wrapDB(ctx);
    wrappedDbs.add(wrapped.db);
    return wrapped;
  }),
);
export const internalMutation = customMutation(
  rawInternalMutation,
  customCtx((ctx) => {
    const wrapped = triggers.wrapDB(ctx);
    wrappedDbs.add(wrapped.db);
    return wrapped;
  }),
);

// Export helper functions for bulk operations that bypass per-item triggers
export { updatePagadoForHierarchy, updateMeticasPresupuesto, updateHonorariosMonto, updateProyectoMonedaPrincipal };
