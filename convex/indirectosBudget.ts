import type { QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { calculateIndirectosFromRecords } from "./indirectosRules";
import { calculateHonorariosFromRecords } from "./honorariosRules";
import { mapReadBatches } from "./queryReads";

// Budget amounts use the project's display currency; P&L converts to MXN.
export async function getBudgetIndirectos(
  ctx: Pick<QueryCtx, "db">,
  project: Doc<"desarrollos"> | null,
  records?: Partial<{ partidas: Doc<"partidas">[]; transactions: Doc<"transacciones">[]; pagos: Doc<"pagos">[] }>,
  allocate = true,
) {
  if (!project || (project.indirectos_porcentaje === undefined && !project.fee_concepts?.length)) {
    return { automaticos: 0, manualesSustituidos: 0, sustituidosPorPartida: {} as Record<string, number>, automaticosPorPartida: {} as Record<string, number>, porcentajesPorPartida: {} as Record<string, number>, concepts: [], honorariosPartidaId: undefined, honorariosMontoActual: undefined };
  }
  const [partidas, transactions] = await Promise.all([
    records?.partidas ?? ctx.db.query("partidas").withIndex("by_proyecto_nivel_nombre", q => q.eq("proyecto", project._id)).collect(),
    records?.transactions ?? ctx.db.query("transacciones").withIndex("by_proyecto", q => q.eq("proyecto", project._id)).collect(),
  ]);
  // Keep the transaction index: historical payments may lack proyecto_id.
  const pagos = records?.pagos ?? (await mapReadBatches(transactions.filter(t => t.status === "Pagado"), t => ctx.db.query("pagos")
    .withIndex("by_transaccion", q => q.eq("transaccion_id", t._id)).collect())).flat();
  const honorariosMontoActual = project.fee_concepts?.some(c => c.concepto === "honorarios")
    ? calculateHonorariosFromRecords({ proyectoId: String(project._id), modo: project.honorarios_modo,
      porcentaje: project.honorarios_porcentaje, excludedPartidas: project.excluded_partidas_honorarios,
      feeConcepts: project.fee_concepts, convert: feeBudgetConvert(project), partidas, transactions, pagos })
    : undefined;
  return { ...calculateBudgetIndirectos(project, partidas, transactions, pagos, allocate), honorariosMontoActual };
}

export function calculateBudgetIndirectos(
  project: Doc<"desarrollos"> | null,
  partidas: Doc<"partidas">[],
  transactions: Doc<"transacciones">[],
  pagos: Doc<"pagos">[],
  allocate = true,
) {
  return calculateIndirectosFromRecords({
    config: project || {}, partidas, transactions, pagos, allocate,
    excludedPartidas: project?.excluded_partidas_honorarios,
    convert: feeBudgetConvert(project),
  });
}

export function feeBudgetConvert(project: Pick<Doc<"desarrollos">, "moneda_principal"> | null) {
  const rates: Record<string, number> = { MXN: 1, USD: 17, EUR: 18.5 };
  const targetRate = rates[project?.moneda_principal || "MXN"] || 1;
  return (amount: number, transaction: { moneda?: string; tipo_cambio?: string | number }) => {
      const currency = (transaction.moneda || "MXN").toUpperCase();
      if (currency === (project?.moneda_principal || "MXN")) return amount;
      const rate = Number(String(transaction.tipo_cambio || "").replace(",", "."));
      return amount * (currency === "MXN" ? 1 : (rate > 0 && Number.isFinite(rate) ? rate : rates[currency] || 1)) / targetRate;
    };
}
