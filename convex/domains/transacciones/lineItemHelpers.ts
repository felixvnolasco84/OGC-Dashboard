import { mapReadBatches } from "../../queryReads";
import { assertBudgetReady } from "../../budgetImportGuard";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import type { Doc, Id } from "../../_generated/dataModel";
import { assertCanWrite, checkDesarrolloAccess } from "../../permissions";
import { isProviderComplete } from "../../providerUtils";
import { moneyDelta, mostSpecificCostLabel } from "../../costRules";

export type TransactionLineItemInput = {
  partida_id: Id<"partidas">;
  partida: string;
  familia: string;
  sub_partida: string;
  monto: number;
};

export type PreparedTransactionLineItem = TransactionLineItemInput & {
  partidaDoc: Doc<"partidas">;
  concepto: string;
  partida_nombre_snapshot: string;
  familia_snapshot: string;
  sub_partida_snapshot: string;
};

export function assertTransactionTotal(montoTotal: number, lineItems: Array<{ monto: number }>) {
  if (!Number.isFinite(montoTotal)) throw new Error("El monto total no es válido.");
  if (!lineItems.length) throw new Error("La transacción debe incluir al menos un concepto.");
  if (lineItems.some((item) => !Number.isFinite(item.monto))) {
    throw new Error("Todos los conceptos deben tener un monto válido.");
  }
  const lineItemsTotal = lineItems.reduce((sum, item) => sum + item.monto, 0);
  if (Math.abs(moneyDelta(montoTotal, lineItemsTotal)) > 0.01) {
    throw new Error("El monto total debe coincidir con la suma de los conceptos.");
  }
}

export async function prepareTransactionLineItems(
  ctx: MutationCtx,
  proyecto: Id<"desarrollos">,
  montoTotal: number,
  lineItems: TransactionLineItemInput[],
): Promise<PreparedTransactionLineItem[]> {
  assertTransactionTotal(montoTotal, lineItems);
  const partidaIds = [...new Set(lineItems.map((item) => item.partida_id))];
  const partidas = await Promise.all(partidaIds.map((id) => ctx.db.get(id)));
  const partidasById = new Map(
    partidas
      .filter((partida): partida is Doc<"partidas"> => Boolean(partida))
      .map((partida) => [String(partida._id), partida]),
  );

  return lineItems.map((item) => {
    const partidaDoc = partidasById.get(String(item.partida_id));
    if (!partidaDoc || partidaDoc.proyecto !== proyecto) {
      throw new Error("Uno de los conceptos no pertenece al proyecto de la transacción.");
    }
    const partidaNombre = String(
      partidaDoc.nivel === 1
        ? partidaDoc.nombre
        : partidaDoc.partida_nombre || partidaDoc.nombre || "",
    ).trim();
    const familia = String(partidaDoc.familia || "").trim();
    const subPartida = String(partidaDoc.sub_partida || "").trim();
    const concepto = mostSpecificCostLabel({
      sub_partida: subPartida,
      familia,
      partida: partidaNombre,
      nombre: partidaDoc.nombre,
    });
    return {
      ...item,
      // Derive hierarchy labels from Convex. Client labels are display-only and
      // are intentionally ignored for persistence and rollup updates.
      partida: partidaNombre,
      familia,
      sub_partida: subPartida,
      partidaDoc,
      concepto,
      partida_nombre_snapshot: partidaNombre,
      familia_snapshot: familia,
      sub_partida_snapshot: subPartida,
    };
  });
}

export async function validateTransactionWrite(
  ctx: MutationCtx,
  proyecto: Id<"desarrollos">,
  proveedorId?: Id<"proveedores"> | null,
  initialBudgetImport = false
) {
  const user = await assertCanWrite(ctx);
  if (!initialBudgetImport) await assertBudgetReady(ctx, proyecto);
  if (!(await checkDesarrolloAccess(ctx, proyecto))) {
    throw new Error("No tienes acceso para modificar este proyecto.");
  }
  if (!proveedorId) return { user, proveedor: null };
  const proveedor = await ctx.db.get(proveedorId);
  if (!proveedor || proveedor.merged_into) throw new Error("Proveedor no encontrado.");
  if (proveedor.archived_at) throw new Error("No se puede asignar un proveedor archivado.");
  return { user, proveedor };
}

export async function enrichLineItemsWithPartidas(
  ctx: QueryCtx,
  pagos: readonly Doc<"pagos">[],
) {
  const partidaIds = [...new Set(pagos.flatMap((pago) => pago.partida_id ? [pago.partida_id] : []))];
  const partidas = await mapReadBatches(
    partidaIds,
    (partidaId): Promise<Doc<"partidas"> | null> => ctx.db.get(partidaId),
  );
  const partidasById = new Map(
    partidas
      .filter((partida): partida is NonNullable<typeof partida> => partida !== null)
      .map((partida) => [partida._id, partida]),
  );
  return pagos.map((pago) => {
    const partida = pago.partida_id ? partidasById.get(pago.partida_id) : undefined;
    return {
      ...pago,
      partida: partida ? {
        _id: partida._id,
        nombre: partida.nombre,
        familia: partida.familia,
        sub_partida: partida.sub_partida,
      } : undefined,
    };
  });
}

export async function hydratePagosForMatchingPartidas(
  ctx: QueryCtx,
  matchingPartidas: readonly Doc<"partidas">[],
  proyectoId?: Id<"desarrollos">,
) {
  if (matchingPartidas.length === 0) return [];
  const pagoGroups = await mapReadBatches(
    matchingPartidas,
    (partida): Promise<Doc<"pagos">[]> =>
      ctx.db
        .query("pagos")
        .withIndex("by_partida_id", (q) => q.eq("partida_id", partida._id))
        .collect(),
  );
  const flatPairs = matchingPartidas.flatMap((partida, index) =>
    pagoGroups[index].map((pago) => ({ partida, pago })),
  );
  const txIds = [...new Set(flatPairs.map((item) => item.pago.transaccion_id))];
  const txs = await mapReadBatches(
    txIds,
    (id): Promise<Doc<"transacciones"> | null> => ctx.db.get(id),
  );
  const txById = new Map(
    txs.flatMap((tx) => (tx ? [[String(tx._id), tx] as const] : [])),
  );

  const allPayments = [];
  for (const { partida, pago } of flatPairs) {
    const transaction = txById.get(String(pago.transaccion_id)) ?? null;
    if (!proyectoId || transaction?.proyecto === proyectoId) {
      allPayments.push({
        ...pago,
        partida: partida.nombre,
        familia: partida.familia,
        sub_partida: partida.sub_partida,
        transaction,
      });
    }
  }
  return allPayments;
}

export async function providerSummary(ctx: QueryCtx, proveedorId?: Id<"proveedores">) {
  if (!proveedorId) return null;
  const proveedor = await ctx.db.get(proveedorId);
  if (!proveedor) return null;
  const tipo = proveedor.tipo || "regular";
  return {
    _id: proveedor._id,
    razon_social: proveedor.razon_social,
    rfc: proveedor.rfc,
    tipo,
    is_complete: isProviderComplete({ ...proveedor, tipo }),
    is_archived: Boolean(proveedor.archived_at),
  };
}
