import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import schema from "./schema";
import { api } from "./_generated/api";
import { deriveFeeConcepts } from "./feeConceptRules";

const modules = import.meta.glob(["./**/*.ts", "./_generated/*.js"]);

async function setupBudgetFixture() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const project = await ctx.db.insert("desarrollos", {
      nombre: "Proyecto Delta",
      descripcion: "Pruebas delta",
      image: "",
      organization_id: "org-delta",
      honorarios_porcentaje: 10,
      honorarios_monto: 0,
      honorarios_modo: "automatico",
      initial_budget_status: "completed",
    });
    const user = await ctx.db.insert("users", {
      clerkId: "writer",
      email: "writer@delta.test",
      name: "Writer",
      role: "admin",
      organization_id: "org-delta",
      allowed_desarrollos: [project],
      created_at: 0,
    });
    const base = {
      proyecto: project,
      nombre: "OBRA",
      familia: "",
      sub_partida: "",
      nivel: 1,
      unidad: "pza",
      cantidad: 1,
      precio_unitario: 1000,
      presupuesto_original: 1000,
      presupuesto_aprobado: 1000,
      pagado: 0,
      por_gastar: 1000,
      archivo_origen: "",
    };
    const root = await ctx.db.insert("partidas", base);
    const family = await ctx.db.insert("partidas", {
      ...base,
      nivel: 2,
      partida_nombre: "OBRA",
      familia: "ACERO",
    });
    const leafA = await ctx.db.insert("partidas", {
      ...base,
      nivel: 3,
      partida_nombre: "OBRA",
      familia: "ACERO",
      sub_partida: "VARILLA",
    });
    const leafB = await ctx.db.insert("partidas", {
      ...base,
      nivel: 3,
      partida_nombre: "OBRA",
      familia: "ACERO",
      sub_partida: "ALAMBRON",
    });
    const fee = await ctx.db.insert("partidas", {
      ...base,
      nombre: "HONORARIOS",
    });
    const provider = await ctx.db.insert("proveedores", {
      razon_social: "Aceros SA",
      stats_transaction_count: 0,
      stats_total_amount: 0,
      stats_project_count: 0,
    });
    return { project, user, root, family, leafA, leafB, fee, provider };
  });
  const writer = t.withIdentity({ subject: "writer" });
  const get = (id) => t.run((ctx) => ctx.db.get(id));
  return { t, writer, ids, get };
}

describe("Bloque 1: incremental trigger deltas and unified bulk reconciliation", () => {
  it("applies pagos deltas incrementally on createTransaction and status transitions", async () => {
    const f = await setupBudgetFixture();

    // 1. Create a Pagado transaction with 2 line items on leafA and leafB
    const created = await f.writer.mutation(api.transacciones.createTransaction, {
      proyecto: f.ids.project,
      proveedor_id: f.ids.provider,
      monto_total: 300,
      fecha: "2026-10-05",
      tipo_pago: "TRANSFERENCIA",
      moneda: "USD",
      tipo_cambio: "20",
      status: "Pagado",
      lineItems: [
        { partida_id: f.ids.leafA, partida: "OBRA", familia: "ACERO", sub_partida: "VARILLA", monto: 100 },
        { partida_id: f.ids.leafB, partida: "OBRA", familia: "ACERO", sub_partida: "ALAMBRON", monto: 200 },
      ],
    });

    expect(await f.get(f.ids.leafA)).toMatchObject({ pagado: 100, por_gastar: 900 });
    expect(await f.get(f.ids.leafB)).toMatchObject({ pagado: 200, por_gastar: 800 });
    expect(await f.get(f.ids.family)).toMatchObject({ pagado: 300, por_gastar: 700 });
    expect(await f.get(f.ids.root)).toMatchObject({ pagado: 300, por_gastar: 700 });
    expect(await f.get(f.ids.project)).toMatchObject({
      moneda_principal: "USD",
      moneda_counts: [{ moneda: "USD", count: 1 }],
      honorarios_monto: 30,
    });
    expect(await f.get(f.ids.fee)).toMatchObject({ pagado: 30, por_gastar: 970 });

    // 2. Flip status from Pagado -> Por pagar via trigger-wrapped updateTransaction
    await f.writer.mutation(api.transacciones.updateTransaction, {
      id: created.transaccionId,
      status: "Por pagar",
    });

    expect(await f.get(f.ids.leafA)).toMatchObject({ pagado: 0, por_gastar: 1000 });
    expect(await f.get(f.ids.leafB)).toMatchObject({ pagado: 0, por_gastar: 1000 });
    expect(await f.get(f.ids.family)).toMatchObject({ pagado: 0, por_gastar: 1000 });
    expect(await f.get(f.ids.root)).toMatchObject({ pagado: 0, por_gastar: 1000 });

    // 3. Flip back Por pagar -> Pagado
    await f.writer.mutation(api.transacciones.updateTransaction, {
      id: created.transaccionId,
      status: "Pagado",
    });
    expect(await f.get(f.ids.root)).toMatchObject({ pagado: 300, por_gastar: 700 });
  });

  it("maintains moneda_counts and moneda_principal incrementally across inserts, edits, and deletes", async () => {
    const f = await setupBudgetFixture();

    const tx1 = await f.writer.mutation(api.transacciones.createTransaction, {
      proyecto: f.ids.project,
      monto_total: 100,
      fecha: "2026-10-05",
      tipo_pago: "EFECTIVO",
      moneda: "USD",
      tipo_cambio: "20",
      status: "Pagado",
      lineItems: [{ partida_id: f.ids.leafA, partida: "OBRA", familia: "ACERO", sub_partida: "VARILLA", monto: 100 }],
    });
    const tx2 = await f.writer.mutation(api.transacciones.createTransaction, {
      proyecto: f.ids.project,
      monto_total: 200,
      fecha: "2026-10-06",
      tipo_pago: "EFECTIVO",
      moneda: "MXN",
      tipo_cambio: "1",
      status: "Pagado",
      lineItems: [{ partida_id: f.ids.leafA, partida: "OBRA", familia: "ACERO", sub_partida: "VARILLA", monto: 200 }],
    });
    const tx3 = await f.writer.mutation(api.transacciones.createTransaction, {
      proyecto: f.ids.project,
      monto_total: 300,
      fecha: "2026-10-07",
      tipo_pago: "EFECTIVO",
      moneda: "MXN",
      tipo_cambio: "1",
      status: "Pagado",
      lineItems: [{ partida_id: f.ids.leafA, partida: "OBRA", familia: "ACERO", sub_partida: "VARILLA", monto: 300 }],
    });

    expect(await f.get(f.ids.project)).toMatchObject({
      moneda_principal: "MXN",
      moneda_counts: [
        { moneda: "USD", count: 1 },
        { moneda: "MXN", count: 2 },
      ],
    });

    // Change tx2 from MXN -> EUR (now 1 USD, 1 MXN, 1 EUR) then tx3 MXN -> EUR (now 1 USD, 2 EUR)
    await f.writer.mutation(api.transacciones.updateTransaction, { id: tx2.transaccionId, moneda: "EUR" });
    await f.writer.mutation(api.transacciones.updateTransaction, { id: tx3.transaccionId, moneda: "EUR" });

    expect(await f.get(f.ids.project)).toMatchObject({
      moneda_principal: "EUR",
      moneda_counts: [
        { moneda: "USD", count: 1 },
        { moneda: "EUR", count: 2 },
      ],
    });

    // Delete tx2 & tx3 -> only USD remains
    await f.writer.mutation(api.transacciones.deleteTransaction, { id: tx2.transaccionId });
    await f.writer.mutation(api.transacciones.deleteTransaction, { id: tx3.transaccionId });
    expect(await f.get(f.ids.project)).toMatchObject({
      moneda_principal: "USD",
      moneda_counts: [{ moneda: "USD", count: 1 }],
    });

    // Delete last transaction -> defaults to MXN with empty counts
    await f.writer.mutation(api.transacciones.deleteTransaction, { id: tx1.transaccionId });
    expect(await f.get(f.ids.project)).toMatchObject({
      moneda_principal: "MXN",
      moneda_counts: [],
    });
  });

  it("updates ingresos_totals incrementally on insert, update, and delete", async () => {
    const f = await setupBudgetFixture();

    const id1 = await f.writer.mutation(api.ingresos.create, {
      proyecto: f.ids.project,
      monto: 500,
      fecha: "05/10/2026",
      moneda: "MXN",
    });
    const id2 = await f.writer.mutation(api.ingresos.create, {
      proyecto: f.ids.project,
      monto: 250,
      fecha: "06/10/2026",
      moneda: "MXN",
    });

    let totals = await f.writer.query(api.ingresos.getTotalsByProyecto, { proyecto_id: f.ids.project });
    expect(totals).toMatchObject({ total_ingresos: 750, total_count: 2 });

    // Non-monto update keeps total identical
    await f.writer.mutation(api.ingresos.update, { id: id1, descripcion: "Anticipo" });
    totals = await f.writer.query(api.ingresos.getTotalsByProyecto, { proyecto_id: f.ids.project });
    expect(totals).toMatchObject({ total_ingresos: 750, total_count: 2 });

    // Monto update adjusts delta (+150)
    await f.writer.mutation(api.ingresos.update, { id: id1, monto: 650 });
    totals = await f.writer.query(api.ingresos.getTotalsByProyecto, { proyecto_id: f.ids.project });
    expect(totals).toMatchObject({ total_ingresos: 900, total_count: 2 });

    // Delete adjusts delta (-250, count -1)
    await f.writer.mutation(api.ingresos.remove, { id: id2 });
    totals = await f.writer.query(api.ingresos.getTotalsByProyecto, { proyecto_id: f.ids.project });
    expect(totals).toMatchObject({ total_ingresos: 650, total_count: 1 });
  });

  it("keeps bulk creation consistent for standard and fee_concepts projects", async () => {
    const f = await setupBudgetFixture();

    await f.writer.mutation(api.transacciones.createTransactionBulk, {
      proyecto: f.ids.project,
      monto_total: 400,
      fecha: "2026-10-10",
      tipo_pago: "TRANSFERENCIA",
      moneda: "MXN",
      tipo_cambio: "1",
      status: "Pagado",
      lineItems: [
        { partida_id: f.ids.leafA, partida: "OBRA", familia: "ACERO", sub_partida: "VARILLA", monto: 150 },
        { partida_id: f.ids.leafB, partida: "OBRA", familia: "ACERO", sub_partida: "ALAMBRON", monto: 250 },
      ],
    });

    expect(await f.get(f.ids.leafA)).toMatchObject({ pagado: 150, por_gastar: 850 });
    expect(await f.get(f.ids.leafB)).toMatchObject({ pagado: 250, por_gastar: 750 });
    expect(await f.get(f.ids.family)).toMatchObject({ pagado: 400, por_gastar: 600 });
    expect(await f.get(f.ids.root)).toMatchObject({ pagado: 400, por_gastar: 600 });
    expect(await f.get(f.ids.project)).toMatchObject({
      moneda_principal: "MXN",
      moneda_counts: [{ moneda: "MXN", count: 1 }],
      honorarios_monto: 40,
    });
    expect(await f.get(f.ids.fee)).toMatchObject({ pagado: 40, por_gastar: 960 });

    // Enable fee_concepts and bulk-create another transaction
    await f.t.run(async (ctx) => {
      const partidas = await ctx.db.query("partidas").withIndex("by_proyecto_nivel_nombre", (q) => q.eq("proyecto", f.ids.project)).collect();
      const fee_concepts = deriveFeeConcepts(
        [{ concepto: "honorarios", partida_id: f.ids.fee, excluded_partidas: [f.ids.fee] }],
        partidas,
      );
      await ctx.db.patch(f.ids.project, { fee_concepts });
    });

    await f.writer.mutation(api.transacciones.createTransactionBulk, {
      proyecto: f.ids.project,
      monto_total: 100,
      fecha: "2026-10-11",
      tipo_pago: "TRANSFERENCIA",
      moneda: "MXN",
      tipo_cambio: "1",
      status: "Pagado",
      lineItems: [
        { partida_id: f.ids.leafA, partida: "OBRA", familia: "ACERO", sub_partida: "VARILLA", monto: 100 },
      ],
    });

    expect(await f.get(f.ids.root)).toMatchObject({ pagado: 500, por_gastar: 500 });
    // Fee concept rate: honorarios original 1000 / approved base 1000 = 100% of 500 = 500
    expect(await f.get(f.ids.fee)).toMatchObject({ pagado: 500, por_gastar: 500 });
  });

  it("computes honorarios accurately in transacciones mode without scanning all transactions", async () => {
    const f = await setupBudgetFixture();
    await f.t.run(async (ctx) => {
      await ctx.db.patch(f.ids.project, { honorarios_modo: "transacciones" });
    });

    await f.writer.mutation(api.transacciones.createTransaction, {
      proyecto: f.ids.project,
      monto_total: 350,
      fecha: "2026-10-12",
      tipo_pago: "TRANSFERENCIA",
      moneda: "MXN",
      tipo_cambio: "1",
      status: "Pagado",
      lineItems: [
        { partida_id: f.ids.leafA, partida: "OBRA", familia: "ACERO", sub_partida: "VARILLA", monto: 200 },
        { partida_id: f.ids.fee, partida: "HONORARIOS", familia: "", sub_partida: "", monto: 150 },
      ],
    });

    expect(await f.get(f.ids.project)).toMatchObject({ honorarios_monto: 150 });
    expect(await f.get(f.ids.fee)).toMatchObject({ pagado: 150, por_gastar: 850 });
    const metrics = await f.writer.query(api.meticas_presupuesto.getByProyecto, { proyecto_id: f.ids.project });
    expect(metrics).toMatchObject({ gasto_total: 350 });
  });
});
