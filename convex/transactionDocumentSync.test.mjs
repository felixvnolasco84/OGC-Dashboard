import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "./_generated/*.js"]);
const uuid = "1e6ae71f-363d-4c64-a62d-b8c13546df16";
const basic = { monto_total: 93000, fecha: "30/07/2026", tipo_pago: "TRANSFERENCIA", moneda: "MXN", tipo_cambio: "1", status: "Pagado" };

function invoice(total = 93000) {
  return `<cfdi:Comprobante TipoDeComprobante="I" Serie="FP" Folio="314" Moneda="MXN" Total="${total}" Fecha="2026-07-29T10:00:00">
    <cfdi:Emisor Nombre="Instalaciones de prueba" Rfc="AAA010101AAA"/>
    <tfd:TimbreFiscalDigital UUID="${uuid}"/>
  </cfdi:Comprobante>`;
}

async function fixture() {
  const test = convexTest(schema, modules);
  const ids = await test.run(async ctx => {
    const project = await ctx.db.insert("desarrollos", { nombre: "Lote 77", descripcion: "", image: "" });
    const sales = await ctx.db.insert("sales_projects", { nombre: "Ventas", descripcion: "", image: "" });
    await ctx.db.insert("users", { name: "Finanzas", email: "finanzas@example.com", role: "finance", clerkId: "finance",
      allowed_desarrollos: [project], allowed_sales_projects: [sales], created_at: 0 });
    const provider = await ctx.db.insert("proveedores", { razon_social: "Instalaciones de prueba", rfc: "AAA010101AAA" });
    const tx = await ctx.db.insert("transacciones", { ...basic, proyecto: project, proveedor_id: provider, factura: "FP-314.pdf" });
    const salesTx = await ctx.db.insert("sales_transacciones", { ...basic, sales_proyecto: sales, status: "Cobrado",
      nombre_cliente: "Cliente de prueba", numero_transferencia: "SPEI260730123", comprobante: "transferencia.png" });
    return { project, sales, tx, salesTx, provider };
  });
  const actor = test.withIdentity({ subject: "finance" });
  const addDoc = (fields, contents, mime = "application/xml") => test.run(async ctx => {
    const storage_id = contents ? await ctx.storage.store(new Blob([contents], { type: mime })) : undefined;
    return ctx.db.insert("documentos", { descripcion: "", type: "Factura", proyecto: ids.project, ...fields, storage_id });
  });
  const sync = () => actor.action(api.sync.verifyTransactionDocuments, { proyecto_id: ids.project, cursor: null });
  const read = id => test.run(ctx => ctx.db.get(id));
  return { test, actor, ids, addDoc, sync, read };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("verified transaction document synchronization", () => {
  it("uses CFDI content and ignores Bitácora, incorrect totals and existing links", async () => {
    const { ids, addDoc, sync, read } = await fixture();
    const correct = await addDoc({ nombre: "archivo exportado.xml" }, invoice());
    const sameName = await addDoc({ nombre: "FP-314.xml" }, invoice(100));
    const log = await addDoc({ nombre: "FP-314.xml", type: "bitacora_foto" }, invoice());
    const assigned = await addDoc({ nombre: "vinculada.xml", transaccion_id: ids.tx }, invoice(500));
    await expect(sync()).resolves.toMatchObject({ linked: 1, unverified: ["FP-314.xml"] });
    expect((await read(correct)).transaccion_id).toBe(ids.tx);
    expect((await read(sameName)).transaccion_id).toBeUndefined();
    expect((await read(log)).transaccion_id).toBeUndefined();
    expect((await read(assigned)).transaccion_id).toBe(ids.tx);
    await expect(sync()).resolves.toMatchObject({ linked: 0 });
  });

  it("keeps a document unassigned if multiple transactions agree on the evidence", async () => {
    const { test, ids, addDoc, sync, read } = await fixture();
    await test.run(ctx => ctx.db.insert("transacciones", { ...basic, proyecto: ids.project, proveedor_id: ids.provider, factura: "FP314" }));
    const doc = await addDoc({ nombre: "renombrado.xml" }, invoice());
    await expect(sync()).resolves.toMatchObject({ linked: 0, unverified: ["renombrado.xml"] });
    expect((await read(doc)).transaccion_id).toBeUndefined();
  });

  it("ties a visual receipt to its paid sales transaction using the operation number", async () => {
    const { actor, ids, addDoc, read } = await fixture();
    const receiptEvidence = {
      kind: "payment", identifiers: ["SPEI260730123"], amount: 93000, currency: "MXN",
      date: "2026-07-30", partyName: "Cliente de prueba", partyRfc: null,
    };
    vi.stubEnv("OPENAI_API_KEY", "fixture");
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ output_text: JSON.stringify({ ...receiptEvidence, identifiers: ["SPEI000000000"] }) })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ output_text: JSON.stringify(receiptEvidence) }))));
    const fields = { type: "Comprobante", proyecto: undefined, sales_proyecto: ids.sales };
    const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
    const wrong = await addDoc({ ...fields, nombre: "transferencia.png" }, png, "image/png");
    const right = await addDoc({ ...fields, nombre: "otro nombre.png" }, png, "image/png");
    const result = await actor.action(api.sync.verifySalesTransactionDocuments, { sales_proyecto_id: ids.sales, cursor: null });
    expect(result).toMatchObject({ linked: 1, unverified: ["transferencia.png"] });
    expect((await read(right)).sales_transaccion_id).toBe(ids.salesTx);
    expect((await read(wrong)).sales_transaccion_id).toBeUndefined();
  });

  it("audits and unlinks only confirmed Bitácora files, preserving their storage", async () => {
    const { test, actor, ids, addDoc, read } = await fixture();
    const wrong = await addDoc({ nombre: "14.jpeg", type: "bitacora_foto", transaccion_id: ids.tx }, invoice());
    const right = await addDoc({ nombre: "factura.xml", type: "Factura", transaccion_id: ids.tx }, invoice());
    const before = await read(wrong);
    const scope = { proyecto_id: ids.project };
    const audit = await test.query(internal.sync.auditBitacoraTransactionLinks, { scope, cursor: null });
    expect(audit.links.map(doc => doc.id)).toEqual([wrong]);
    const visible = await actor.query(api.transacciones.getTransactionDocumentsById, { id: ids.tx });
    expect(visible.documents.map(doc => doc._id)).toEqual([right]);
    const links = [wrong, right].map(id => ({ id, transaccion_id: ids.tx }));
    expect(await test.mutation(internal.sync.removeBitacoraTransactionLinks, { scope, links })).toEqual([wrong]);
    expect(await read(wrong)).toEqual(Object.fromEntries(Object.entries(before).filter(([key]) => key !== "transaccion_id")));
    expect(await test.mutation(internal.sync.removeBitacoraTransactionLinks, { scope, links })).toEqual([]);
  });

  it("requires authenticated write access before opening files", async () => {
    const { test, ids } = await fixture();
    await expect(test.action(api.sync.verifyTransactionDocuments, { proyecto_id: ids.project, cursor: null }))
      .rejects.toThrow("Not authenticated");
  });
});
