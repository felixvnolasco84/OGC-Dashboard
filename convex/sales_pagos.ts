import { query } from "./_generated/server";
import { v } from "convex/values";
import { Doc, Id } from "./_generated/dataModel";
import { mapReadBatches } from "./queryReads";

// Type for enriched sales payment with transaction and partida data
type EnrichedSalesPayment = Doc<"sales_pagos"> & {
  proyecto?: string;
  fecha?: string;
  tipo_pago?: string;
  moneda?: string;
  status?: string;
  nombre_cliente?: string;
  codigo_referencia?: string;
  partida?: string;
  familia?: string;
  sub_partida?: string;
  transaction?: Doc<"sales_transacciones"> | null;
};

async function enrichSalesPagosForPartidas(
  ctx: { db: any },
  salesProyectoId: Id<"sales_projects">,
  partidas: Doc<"sales_partidas">[],
): Promise<EnrichedSalesPayment[]> {
  if (partidas.length === 0) return [];

  const [transacciones, pagoGroups] = await Promise.all([
    ctx.db
      .query("sales_transacciones")
      .withIndex("by_sales_proyecto_status", (q: any) =>
        q.eq("sales_proyecto", salesProyectoId).eq("status", "Pagado")
      )
      .collect() as Promise<Doc<"sales_transacciones">[]>,
    mapReadBatches(
      partidas,
      (partida): Promise<Doc<"sales_pagos">[]> =>
        ctx.db
          .query("sales_pagos")
          .withIndex("by_sales_partida_id", (q: any) => q.eq("sales_partida_id", partida._id))
          .collect(),
    ),
  ]);

  const txById = new Map(transacciones.map((tx) => [String(tx._id), tx] as const));
  const allPagos: EnrichedSalesPayment[] = [];
  for (let i = 0; i < partidas.length; i++) {
    const partida = partidas[i];
    for (const pago of pagoGroups[i]) {
      const transaction = txById.get(String(pago.sales_transaccion_id));
      if (!transaction) continue;
      allPagos.push({
        ...pago,
        proyecto: transaction.sales_proyecto || "",
        fecha: transaction.fecha || "",
        tipo_pago: transaction.tipo_pago || "",
        moneda: transaction.moneda || "",
        status: transaction.status || "",
        nombre_cliente: transaction.nombre_cliente || "",
        codigo_referencia: transaction.codigo_referencia || "",
        partida: partida.nombre || "",
        familia: partida.familia || "",
        sub_partida: partida.sub_partida || "",
        transaction,
      });
    }
  }
  return allPagos;
}

// Get payments by sales_partida_id (for nivel 3 - sub-partidas)
export const getBySalesPartidaId = query({
  args: { sales_partida_id: v.id("sales_partidas") },
  handler: async (ctx, args) => {
    const [partida, pagos] = await Promise.all([
      ctx.db.get(args.sales_partida_id),
      ctx.db
        .query("sales_pagos")
        .withIndex("by_sales_partida_id", (q) => q.eq("sales_partida_id", args.sales_partida_id))
        .collect(),
    ]);

    const txIds = Array.from(new Set(pagos.map((p) => p.sales_transaccion_id)));
    const transactions = await mapReadBatches(
      txIds,
      (id): Promise<Doc<"sales_transacciones"> | null> => ctx.db.get(id),
    );
    const txById = new Map(
      transactions.flatMap((tx) => (tx ? [[String(tx._id), tx] as const] : [])),
    );

    return pagos.map((pago): EnrichedSalesPayment => {
      const transaction = txById.get(String(pago.sales_transaccion_id)) ?? null;
      return {
        ...pago,
        proyecto: transaction?.sales_proyecto || "",
        fecha: transaction?.fecha || "",
        tipo_pago: transaction?.tipo_pago || "",
        moneda: transaction?.moneda || "",
        status: transaction?.status || "",
        nombre_cliente: transaction?.nombre_cliente || "",
        codigo_referencia: transaction?.codigo_referencia || "",
        partida: partida?.nombre || "",
        familia: partida?.familia || "",
        sub_partida: partida?.sub_partida || "",
        transaction,
      };
    });
  },
});

// Get payments by partida name (for nivel 1 - partidas)
export const getByPartidaName = query({
  args: {
    partida_name: v.string(),
    sales_proyecto_id: v.id("sales_projects"),
  },
  handler: async (ctx, args) => {
    const partidas = await ctx.db
      .query("sales_partidas")
      .withIndex("by_nombre_sales_proyecto", (q) =>
        q.eq("nombre", args.partida_name).eq("sales_proyecto", args.sales_proyecto_id)
      )
      .collect();
    return enrichSalesPagosForPartidas(ctx, args.sales_proyecto_id, partidas);
  },
});

// Get payments by familia (for nivel 2 - familias)
export const getByFamilia = query({
  args: {
    partida_name: v.string(),
    familia_name: v.string(),
    sales_proyecto_id: v.id("sales_projects"),
  },
  handler: async (ctx, args) => {
    const partidas = await ctx.db
      .query("sales_partidas")
      .withIndex("by_nombre_familia_sales_proyecto", (q) =>
        q
          .eq("nombre", args.partida_name)
          .eq("familia", args.familia_name)
          .eq("sales_proyecto", args.sales_proyecto_id)
      )
      .collect();
    return enrichSalesPagosForPartidas(ctx, args.sales_proyecto_id, partidas);
  },
});
