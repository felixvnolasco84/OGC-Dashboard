import { createHmac } from "node:crypto";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "./_generated/*.js"]);
const secret = "test-only-mcp-bridge-secret-with-more-than-32-characters";
const pilot = "user_pilot";
const route = "/integrations/mcp/read";

function signed(consulta, { actor = pilot, sentAt = Date.now(), sign = secret } = {}) {
  const body = JSON.stringify({ actor, consulta });
  const signature = createHmac("sha256", sign).update(`${sentAt}\n${body}`).digest("hex");
  return { method: "POST", body, headers: { "X-OGC-MCP-Timestamp": String(sentAt), "X-OGC-MCP-Signature": signature } };
}

async function fixture(role = "admin") {
  const t = convexTest(schema, modules);
  const ids = await t.run(async ({ db }) => {
    const project = { descripcion: "campo interno", image: "", organization_id: "org" };
    const first = await db.insert("desarrollos", { ...project, nombre: "Torre Álamo", moneda_principal: "USD", honorarios_monto: 30 });
    const second = await db.insert("desarrollos", { ...project, nombre: "Torre Alamo Norte" });
    const hidden = await db.insert("desarrollos", { ...project, nombre: "Torre Álamo Este", organization_id: "other" });
    const user = { name: "Persona", email: "pilot@example.test", role, allowed_desarrollos: [first, second], organization_id: "org", created_at: 0 };
    const actor = await db.insert("users", { ...user, clerkId: pilot });
    const another = await db.insert("users", { ...user, email: "other@example.test", clerkId: "user_other" });
    const budget = { nivel: 1, familia: "", sub_partida: "", unidad: "", cantidad: 0, precio_unitario: 0,
      presupuesto_original: 100, presupuesto_aprobado: 100, pagado: 0, archivo_origen: "privado", proyecto: first };
    const root = await db.insert("partidas", { ...budget, nombre: "Cimentación" });
    await db.insert("partidas", { ...budget, nombre: "HONORARIOS", pagado: 19 });
    await db.insert("partidas", { ...budget, nombre: "Afirmado", nivel: 2, familia: "Afirmado", partida_nombre: "Cimentación" });
    await db.insert("meticas_presupuesto", { proyecto: first, presupuesto_original: 0, presupuesto_aprobado: 0, gasto_total: 0, por_gastar: 0 });
    const schedule = await db.insert("programa_obra", { proyecto: first, partida_id: root, orden: 0, peso: 100 });
    await db.insert("programa_obra_detalle", { proyecto: first, programa_obra_id: schedule, nivel: 2, orden: 0,
      partida: "Cimentación", familia: "Afirmado", peso: 100, avance_porcentaje: 0, fecha_inicio: "01/01/2026", fecha_fin: "02/01/2026" });
    const req = { proyecto: first, tipo: "material", solicitante_nombre: "Privado", fecha_solicitud: "02/01/2026",
      status: "En proceso", status_revision: "Pendiente de revisión", descripcion: "Privado", created_at: 0 };
    const ownReq = await db.insert("requisiciones", { ...req, solicitante_id: actor, folio: "AL-REQ-0001" });
    await db.insert("requisiciones", { ...req, solicitante_id: another, folio: "AL-REQ-0002", status_entrega: "Parcial" });
    return { first, second, hidden, actor, ownReq, root };
  });
  const call = async (consulta, options) => {
    const response = await t.fetch(route, signed(consulta, options));
    return { status: response.status, body: await response.json() };
  };
  return { t, ids, call };
}

beforeEach(() => {
  vi.stubEnv("OGC_MCP_ENABLED", "true");
  vi.stubEnv("OGC_MCP_PILOT_CLERK_ID", pilot);
  vi.stubEnv("OGC_MCP_BRIDGE_SECRET", secret);
  vi.stubEnv("APP_URL", "https://dashboard.example.test");
});
afterEach(() => vi.unstubAllEnvs());

describe("OGC MCP read gateway", () => {
  it("requires a current signature, the designated account and the pilot switch", async () => {
    const { t, call } = await fixture();
    const query = { herramienta: "listar_obras" };
    expect((await t.fetch(route, { method: "POST", body: "{}" })).status).toBe(401);
    expect((await call(query, { sign: "different" })).status).toBe(401);
    expect((await call(query, { sentAt: Date.now() - 61_000 })).status).toBe(401);
    expect((await call(query, { actor: "user_other" })).status).toBe(403);
    expect((await t.fetch(route, { ...signed(query), body: "{}" })).status).toBe(401);
    expect((await call({ ...query, actor: "user_other" })).status).toBe(400);
    expect((await call({ ...query, limite: 51 })).status).toBe(400);
    expect((await call({ herramienta: "crear_requisicion" })).status).toBe(400);
    vi.stubEnv("OGC_MCP_ENABLED", "false");
    expect((await call(query)).status).toBe(503);
  });

  it("searches only visible works, preserves ambiguous matches, and paginates", async () => {
    const { ids, call } = await fixture();
    const query = { herramienta: "listar_obras", buscar: "alamo", limite: 1 };
    const first = (await call(query)).body;
    expect(first.items).toEqual([{ obra_id: ids.first, nombre: "Torre Álamo", ubicacion: null, url: `https://dashboard.example.test/proyecto/${ids.first}/presupuesto` }]);
    const next = (await call({ ...query, cursor: first.siguiente_cursor })).body;
    expect(next.items.map(item => item.obra_id)).toEqual([ids.second]);
    expect(next.siguiente_cursor).toBeNull();
    expect((await call({ ...query, buscar: "imposible" })).body).toMatchObject({ estado: "sin_resultados", items: [] });
    for (const herramienta of ["consultar_presupuesto", "listar_partidas", "consultar_avance", "consultar_requisiciones"]) {
      expect((await call({ herramienta, obra_id: ids.hidden })).status).toBe(403);
    }
  });

  it("matches current budget calculations, preserves zero, and projects only authorized fields", async () => {
    const { t, ids, call } = await fixture();
    const query = { herramienta: "consultar_presupuesto", obra_id: ids.first };
    const screen = await t.query(api.meticas_presupuesto.getByProyecto, { proyecto_id: ids.first });
    expect((await call(query)).body).toMatchObject({ estado: "ok", moneda: "USD", datos: { gasto_total: 30, por_ejercer: screen.por_gastar } });
    expect((await call({ ...query, obra_id: ids.second })).body).toMatchObject({ estado: "sin_datos", datos: null });
    const lines = (await call({ herramienta: "listar_partidas", obra_id: ids.first, nivel: 2 })).body;
    expect(lines.items).toEqual([expect.objectContaining({ nombre: "Afirmado", pagado: 0, saldo: 100 })]);
    expect(lines.items[0]).not.toHaveProperty("archivo_origen");
    const root = { herramienta: "listar_partidas", obra_id: ids.first, limite: 1 };
    const page = (await call(root)).body;
    expect(page.items).toHaveLength(1);
    const next = (await call({ ...root, cursor: page.siguiente_cursor })).body;
    expect(next.items).toHaveLength(1);
    expect(next.items[0].partida_id).not.toBe(page.items[0].partida_id);
    expect([...page.items, ...next.items].find(row => row.nombre === "HONORARIOS")).toMatchObject({ pagado: 30, saldo: 70 });
    const progress = { herramienta: "consultar_avance", obra_id: ids.first };
    const program = await t.withIdentity({ subject: pilot }).query(api.programa_obra.getExecutionProgram, { proyecto: ids.first });
    expect((await call(progress)).body).toMatchObject({ estado: "ok", datos: { real_porcentaje: 0, previsto_porcentaje: program.summaries.overall.planned } });
    expect((await call({ ...progress, obra_id: ids.second })).body).toMatchObject({ estado: "sin_datos", datos: null });
  });

  it("restricts contractors to their requisitions and applies role changes on the next call", async () => {
    const { t, ids, call } = await fixture("contratista");
    const query = { herramienta: "consultar_requisiciones", obra_id: ids.first, revision: "Pendiente de revisión", pago: "En proceso" };
    expect((await call({ herramienta: "consultar_presupuesto", obra_id: ids.first })).status).toBe(403);
    const records = (await call({ ...query, entrega: "Pendiente" })).body.items;
    expect(records).toEqual([{
      requisicion_id: ids.ownReq, folio: "AL-REQ-0001", fecha_solicitud: "2026-01-02", fecha_entrega: null,
      revision: "Pendiente de revisión", pago: "En proceso", entrega: "Pendiente",
      url: `https://dashboard.example.test/proyecto/${ids.first}/requisiciones?requisicion=${encodeURIComponent(ids.ownReq)}`,
    }]);
    expect((await call({ ...query, folio: "AL-REQ-0002" })).body.items).toEqual([]);
    await t.run(({ db }) => db.patch(ids.actor, { role: "almacenista" }));
    expect((await call({ ...query, entrega: "Parcial" })).body.items.map(item => item.folio)).toEqual(["AL-REQ-0002"]);
    expect((await call({ herramienta: "consultar_avance", obra_id: ids.first })).status).toBe(403);
    await t.run(({ db }) => db.patch(ids.actor, { allowed_desarrollos: [] }));
    expect((await call(query)).status).toBe(403);
  });

  it("uses the dashboard payment calculation when automatic fees are configured", async () => {
    const { t, ids, call } = await fixture();
    await t.run(async ({ db }) => {
      await db.patch(ids.first, { indirectos_porcentaje: 0 });
      await db.patch(ids.root, { pagado: 999 });
    });
    const result = await call({ herramienta: "listar_partidas", obra_id: ids.first });
    expect(result.status).toBe(200);
    expect(result.body.items.find(row => row.partida_id === ids.root)).toMatchObject({ pagado: 0, saldo: 100 });
  });
});
