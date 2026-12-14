import type { Doc } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";

export function normalizeRequisitionFolio(folio?: string) {
  return folio?.trim().toUpperCase() || undefined;
}

function projectPrefix(name: string) {
  const words = name.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase().match(/[A-Z0-9]+/g) ?? [];
  const significant = words.filter(word => !["DE", "DEL", "LA", "LAS", "EL", "LOS", "Y", "TORRE"].includes(word));
  if (significant.length === 1) return significant[0].slice(0, 3);
  return significant.map(word => /^\d+$/.test(word) ? word : word[0]).join("").slice(0, 8) || "OGC";
}

export async function reserveRequisicionFolio(ctx: MutationCtx, project: Pick<Doc<"desarrollos">, "_id" | "nombre">) {
  const sequence = await ctx.db.query("requisicion_folio_sequences")
    .withIndex("by_proyecto", q => q.eq("proyecto", project._id)).unique();

  const base = projectPrefix(project.nombre);
  let prefix = sequence?.prefix ?? base;
  if (!sequence) {
    let suffix = 1;
    const isReserved = (candidate: string) => ctx.db.query("requisicion_folio_sequences")
      .withIndex("by_prefix", q => q.eq("prefix", candidate)).first();
    while (await isReserved(prefix)) {
      prefix = `${base}${++suffix}`;
    }
  }

  let number = sequence?.last_number ?? 0;
  let folio: string;
  do {
    folio = `${prefix}-REQ-${String(++number).padStart(4, "0")}`;
  } while (await ctx.db.query("requisiciones").withIndex("by_folio", q => q.eq("folio", folio)).first());

  // The reservation and the requisition write use the same transaction.
  if (sequence) await ctx.db.patch(sequence._id, { last_number: number });
  else await ctx.db.insert("requisicion_folio_sequences", { proyecto: project._id, prefix, last_number: number });
  return folio;
}
