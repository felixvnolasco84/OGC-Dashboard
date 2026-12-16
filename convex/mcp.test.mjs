import { createHmac } from "node:crypto";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "./_generated/*.js"]);
const secret = "test-only-mcp-bridge-secret-with-more-than-32-characters";
const pilot = "user_pilot";
const route = "/integrations/mcp/read";

function signed(consulta, { actor = pilot, sentAt = Date.now(), sign = secret, auth } = {}) {
  const body = JSON.stringify({ actor, consulta, ...auth });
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
    const family = await db.insert("partidas", { ...budget, nombre: "Afirmado", nivel: 2, familia: "Afirmado", partida_nombre: "Cimentación" });
    const leaf = await db.insert("partidas", { ...budget, nombre: "Cimentación", nivel: 3, familia: "Afirmado", partida_nombre: "Cimentación", sub_partida: "Cemento", unidad: "bulto", precio_unitario: 12.5 });
    await db.insert("meticas_presupuesto", { proyecto: first, presupuesto_original: 0, presupuesto_aprobado: 0, gasto_total: 0, por_gastar: 0 });
    const schedule = await db.insert("programa_obra", { proyecto: first, partida_id: root, orden: 0, peso: 100 });
    await db.insert("programa_obra_detalle", { proyecto: first, programa_obra_id: schedule, nivel: 2, orden: 0,
      partida: "Cimentación", familia: "Afirmado", peso: 100, avance_porcentaje: 0, fecha_inicio: "01/01/2026", fecha_fin: "02/01/2026" });
    const req = { proyecto: first, tipo: "material", solicitante_nombre: "Privado", fecha_solicitud: "02/01/2026",
      status: "En proceso", status_revision: "Pendiente de revisión", descripcion: "Privado", created_at: 0 };
    const ownReq = await db.insert("requisiciones", { ...req, solicitante_id: actor, folio: "AL-REQ-0001" });
    await db.insert("requisiciones", { ...req, solicitante_id: another, folio: "AL-REQ-0002", status_entrega: "Parcial" });
    return { first, second, hidden, actor, another, ownReq, root, family, leaf };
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
  vi.stubEnv("OGC_MCP_READ_CLERK_IDS", "");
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
    const diagnosticId = "74d6a6a2-f955-465b-a2ef-aaa25cdb22c8";
    const request = signed(query);
    request.headers["X-OGC-Diagnostic-Id"] = diagnosticId;
    expect((await t.fetch(route, request)).headers.get("X-OGC-Diagnostic-Id")).toBe(diagnosticId);
    vi.stubEnv("OGC_MCP_ENABLED", "false");
    expect(await call(query)).toMatchObject({ status: 503, body: { codigo: "servicio_pausado" } });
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

  it("allows additional accounts to consult with their own project permissions and denies capture", async () => {
    const { t, ids, call } = await fixture("user");
    const observer = { actor: "user_other" };
    const clientId = "oauth_pilot";
    vi.stubEnv("OGC_MCP_READ_CLERK_IDS", " user_other, user_unlinked ");
    vi.stubEnv("MCP_RESOURCE_URL", "https://mcp.example.test/mcp");
    vi.stubEnv("MCP_CLERK_CLIENT_ID", clientId);
    vi.stubEnv("OGC_MCP_REQUISICIONES_WRITE_ENABLED", "true");
    await t.run(({ db }) => db.patch(ids.another, { allowed_desarrollos: [ids.second] }));

    const query = { herramienta: "listar_obras" };
    expect((await call(query, observer)).body.items.map(item => item.obra_id)).toEqual([ids.second]);
    expect((await call(query)).body.items.map(item => item.obra_id)).toEqual([ids.first, ids.second]);
    expect((await call(query, { actor: "user_unlinked" })).status).toBe(403);
    expect((await call({ herramienta: "consultar_presupuesto", obra_id: ids.first }, observer)).status).toBe(403);

    const connection = { herramienta: "verificar_conexion", clientId, captura_anunciada: true, captura_autorizada: true };
    expect((await call(connection, observer)).body).toMatchObject({ consultas: "autorizadas", captura: "sin_permiso" });
    expect((await call({ ...connection, clientId: "other_client" }, observer)).status).toBe(403);
    expect((await call(connection)).body.captura).toBe("autorizada");
    expect(await t.withIdentity({ subject: observer.actor }).query(api.mcpRequisitions.settings)).toMatchObject({ status: "ok", captura: false });

    const requestCapture = signed({ herramienta: "preparar_requisicion", obra_id: ids.second, tipo: "material", items: [] }, {
      ...observer, auth: { clientId, scopes: ["ogc:read", "ogc:requisiciones:write"] },
    });
    expect((await t.fetch("/integrations/mcp/write", requestCapture)).status).toBe(403);
    vi.stubEnv("OGC_MCP_READ_CLERK_IDS", "user_unlinked");
    expect((await call(query, observer)).status).toBe(403);
  });

  it("uses the linked Clerk identity when the dashboard retains a pending invitation", async () => {
    const { t, ids, call } = await fixture("viewer");
    await t.run(({ db }) => db.patch(ids.actor, { invitation_status: "pending" }));
    const query = { herramienta: "listar_obras" };
    const linked = await call(query);
    expect(linked.status).toBe(200);
    expect(linked.body.items.map(item => item.obra_id)).toEqual([ids.first, ids.second]);

    await t.run(({ db }) => db.patch(ids.actor, { clerkId: "pending:pilot@example.test" }));
    expect((await call(query)).status).toBe(403);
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

describe("MCP requisition pilot", () => {
  const writeRoute = "/integrations/mcp/write";
  const auth = { clientId: "oauth_pilot", scopes: ["ogc:read", "ogc:requisiciones:write"] };
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv("MCP_CLERK_CLIENT_ID", auth.clientId);
    vi.stubEnv("OGC_MCP_REQUISICIONES_WRITE_ENABLED", "true");
  });
  afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

  function draft(ids) {
    return {
      herramienta: "preparar_requisicion", obra_id: ids.first, tipo: "material",
      items: [{ partida_id: ids.root, familia_id: ids.family, insumo_id: ids.leaf, cantidad: 3 }],
    };
  }

  async function write(t, consulta, options = {}) {
    const response = await t.fetch(writeRoute, signed(consulta, { auth, ...options }));
    return { status: response.status, body: await response.json() };
  }

  it("validates scope and client, hides foreign currency prices, and creates exactly once", async () => {
    const { t, ids, call } = await fixture("user");
    await t.run(({ db }) => db.patch(ids.another, { role: "finance" }));
    const input = draft(ids);
    expect((await write(t, input, { auth: { ...auth, scopes: ["ogc:read"] } })).status).toBe(403);
    expect((await write(t, input, { auth: { ...auth, clientId: "other" } })).status).toBe(403);
    expect((await write(t, { ...input, obra_id: ids.hidden })).status).toBe(403);
    const catalog = { herramienta: "buscar_insumos_requisicion", obra_id: ids.first, partida_id: ids.root, familia_id: ids.family };
    expect((await call(catalog)).body.items).toMatchObject([{ nombre: "Cemento", precio_unitario_mxn: null }]);
    await t.run(({ db }) => db.patch(ids.first, { moneda_principal: "MXN" }));
    expect((await call(catalog)).body.items).toMatchObject([{ id: ids.leaf, precio_unitario_mxn: 12.5 }]);
    const prepared = (await write(t, input)).body;
    expect(prepared).toMatchObject({ estado: "pendiente_confirmacion", vista_previa: { items: [{ monto: 37.5, origen_precio: "catalogo" }] } });
    expect(await t.run(({ db }) => db.query("requisicion_history").collect())).toHaveLength(0);
    const confirm = { herramienta: "confirmar_requisicion", borrador_id: prepared.borrador_id, clave: prepared.clave };
    expect((await write(t, { ...confirm, clave: "0".repeat(64) })).status).toBe(403);
    const receipts = await Promise.all([write(t, confirm), write(t, confirm)]);
    expect(receipts[0].body).toMatchObject({ estado: "creada", folio: expect.any(String) });
    expect(receipts[0]).toEqual(receipts[1]);
    const created = await t.run(({ db }) => db.get(receipts[0].body.requisicion_id));
    expect(created).toMatchObject({ status_revision: "Pendiente de revisión", solicitante_id: ids.actor });
    const history = await t.run(({ db }) => db.query("requisicion_history").collect());
    expect(history).toHaveLength(1);
    expect(JSON.parse(history[0].new_value)).toMatchObject({ source: "mcp" });
    expect(await t.run(({ db }) => db.query("notification_events").collect())).toHaveLength(1);
    vi.stubEnv("OGC_MCP_REQUISICIONES_WRITE_ENABLED", "false");
    expect((await write(t, confirm)).status).toBe(403);
    expect((await call({ herramienta: "listar_obras" })).status).toBe(200);
  });

  it("requires a new preview for price changes, expiry and current permissions", async () => {
    const { t, ids, call } = await fixture("user");
    await t.run(({ db }) => db.patch(ids.first, { moneda_principal: "MXN" }));
    const prepare = () => write(t, draft(ids));
    const confirmation = body => ({ herramienta: "confirmar_requisicion", borrador_id: body.borrador_id, clave: body.clave });
    const first = confirmation((await prepare()).body);
    await t.run(({ db }) => db.patch(ids.leaf, { precio_unitario: 17 }));
    expect((await write(t, first)).body.estado).toBe("borrador_actualizado");
    const second = confirmation((await prepare()).body);
    vi.setSystemTime(Date.now() + 15 * 60_000 + 1);
    expect((await write(t, second)).body.estado).toBe("borrador_vencido");
    const third = confirmation((await prepare()).body);
    await t.run(({ db }) => db.patch(ids.actor, { allowed_desarrollos: [] }));
    expect((await write(t, third)).status).toBe(403);
    await t.run(({ db }) => db.patch(ids.actor, { role: "contratista", allowed_desarrollos: [ids.first] }));
    const catalog = (await call({
      herramienta: "buscar_insumos_requisicion", obra_id: ids.first, partida_id: ids.root, familia_id: ids.family,
    })).body.items;
    expect(catalog[0]).not.toHaveProperty("precio_unitario_mxn");
    expect((await prepare()).body.vista_previa.items[0].monto).toBeNull();
  });

  it("recovers a committed folio with read permission after capture is paused", async () => {
    const { t, ids, call } = await fixture("user");
    vi.stubEnv("OGC_MCP_READ_CLERK_IDS", "user_other");
    const draftConfirmed = (await write(t, draft(ids))).body;
    const confirm = { herramienta: "confirmar_requisicion", borrador_id: draftConfirmed.borrador_id, clave: draftConfirmed.clave };
    await write(t, confirm);
    const pending = (await write(t, { ...draft(ids), descripcion: "Una vista pendiente" })).body;
    const folio = await t.run(async ({ db }) => (await db.get(draftConfirmed.borrador_id)).folio);
    vi.stubEnv("OGC_MCP_REQUISICIONES_WRITE_ENABLED", "false");
    const status = { ...confirm, herramienta: "estado_borrador_requisicion", clientId: auth.clientId };
    expect((await call(status)).body).toMatchObject({ estado: "creada", folio });
    expect((await call({ ...status, borrador_id: pending.borrador_id, clave: pending.clave })).body.estado).toBe("captura_pausada");
    expect((await call(status, { actor: "user_other" })).status).toBe(403);
    expect((await call({ ...status, clientId: "other" })).status).toBe(403);
    expect((await call({ ...status, clave: "0".repeat(64) })).status).toBe(403);
    expect((await write(t, confirm)).status).toBe(403);
    const { clientId, ...legacyStatus } = status;
    expect((await write(t, legacyStatus, { auth: { clientId, scopes: ["ogc:read"] } })).body.folio).toBe(folio);
    expect(await t.run(({ db }) => db.query("requisicion_history").collect())).toHaveLength(1);
    await t.run(({ db }) => db.patch(ids.actor, { role: "viewer" }));
    expect((await call(status)).body.folio).toBe(folio);
    await t.run(({ db }) => db.patch(ids.actor, { allowed_desarrollos: [] }));
    expect((await call(status)).status).toBe(403);
  });

  it("supersedes duplicate drafts, discards server-side and requires a separate action to repeat a folio", async () => {
    const { t, ids } = await fixture("user");
    const input = draft(ids);
    const command = (herramienta, body) => write(t, { herramienta, borrador_id: body.borrador_id, clave: body.clave });
    const first = (await write(t, input)).body;
    const next = (await write(t, input)).body;
    expect((await command("confirmar_requisicion", first)).body.estado).toBe("borrador_sustituido");
    expect((await command("descartar_requisicion", next)).body.estado).toBe("descartado");
    expect((await command("confirmar_requisicion", next)).body.estado).toBe("descartado");
    const pending = (await write(t, input)).body;
    const confirmed = (await command("confirmar_requisicion", pending)).body;
    expect((await command("estado_borrador_requisicion", pending)).body).toEqual(confirmed);
    const duplicate = (await write(t, input)).body;
    expect(duplicate).toMatchObject({ estado: "repeticion_requerida", folio_previo: confirmed.folio });
    expect((await command("confirmar_requisicion", duplicate)).body.estado).toBe("repeticion_requerida");
    expect((await command("repetir_requisicion", duplicate)).body.estado).toBe("pendiente_confirmacion");
    const another = (await command("confirmar_requisicion", duplicate)).body;
    expect(another.estado).toBe("creada");
    expect(another.folio).not.toBe(confirmed.folio);
    await t.run(({ db }) => db.delete(confirmed.requisicion_id));
    expect((await command("estado_borrador_requisicion", pending)).body.estado).toBe("requisicion_eliminada");
  });

  it("accepts a valid 25-line Unicode draft and rejects a request exceeding 64 KiB", async () => {
    const { t, ids } = await fixture("user");
    const line = { partida_id: ids.root, familia_id: ids.family, descripcion: "漢".repeat(300), cantidad: 1, unidad: "漢".repeat(40) };
    const input = { ...draft(ids), descripcion: "漢".repeat(1000), items: Array.from({ length: 25 }, () => line) };
    expect(Buffer.byteLength(signed(input, { auth }).body)).toBeGreaterThan(24_576);
    expect((await write(t, input)).body.vista_previa.items).toHaveLength(25);
    const oversized = await write(t, { ...input, descripcion: "漢".repeat(22_000) });
    expect(oversized).toMatchObject({ status: 413, body: { estado: "cuerpo_demasiado_grande" } });
  });

  it("distinguishes a read-only grant, active capture and the server pause", async () => {
    const { call } = await fixture();
    const check = {
      herramienta: "verificar_conexion", clientId: auth.clientId, captura_anunciada: true, captura_autorizada: false,
    };
    expect((await call(check)).body).toMatchObject({ consultas: "autorizadas", captura: "requiere_autorizacion" });
    expect((await call({ ...check, captura_autorizada: true })).body.captura).toBe("autorizada");
    vi.stubEnv("OGC_MCP_REQUISICIONES_WRITE_ENABLED", "false");
    expect((await call({ ...check, captura_autorizada: true })).body.captura).toBe("pausada");
  });

  it("uses the same visibility, states and full totals in Claude and the dashboard export", async () => {
    const { t, ids, call } = await fixture("contratista");
    await t.run(async ({ db }) => {
      const own = await db.get(ids.ownReq);
      const { _id, _creationTime, ...values } = own;
      await db.patch(_id, { created_at: Date.parse("2026-12-12T21:00:00Z") });
      const second = await db.insert("requisiciones", { ...values, proyecto: ids.second, folio: "SEC-REQ-0001", created_at: Date.parse("2026-12-13T04:00:00Z") });
      const line = { partida_id: ids.root, familia: "OTRO", cantidad: 1, unidad: "pieza" };
      await db.insert("requisicion_items", { ...line, requisicion_id: _id, monto: 0 });
      await db.insert("requisicion_items", { ...line, requisicion_id: second });
    });
    const filtros = { revision: "Pendiente de revisión", pago: "En proceso", entrega: "Pendiente", desde: "2026-12-12", hasta: "2026-12-12" };
    const consulta = { herramienta: "seguimiento_requisiciones", ...filtros, limite: 1 };
    const page = (await call(consulta)).body;
    expect(page).toMatchObject({ total_requisiciones: 2, items: [{ folio: "SEC-REQ-0001", subtotal_estimado_mxn: null, renglones_por_cotizar: 1 }] });
    expect(page.por_obra).toHaveLength(2);
    const next = (await call({ ...consulta, cursor: page.siguiente_cursor })).body;
    expect(next.items).toMatchObject([{ folio: "AL-REQ-0001", subtotal_estimado_mxn: 0 }]);
    expect(next).toMatchObject({ resumen_estado: "no_solicitado", total_requisiciones: null, por_obra: null });
    const nextWithSummary = await call({ ...consulta, cursor: page.siguiente_cursor, incluir_resumen: true });
    expect(nextWithSummary.body.por_obra).toEqual(page.por_obra);
    const dashboard = await t.withIdentity({ subject: pilot }).query(api.requisitionTracking.report, { filtros, exportar: true });
    expect(dashboard.por_obra).toEqual(page.por_obra);
    expect(dashboard.items.map(item => item.folio)).toEqual(["SEC-REQ-0001", "AL-REQ-0001"]);
    expect((await call({ ...consulta, obras: [ids.hidden] })).status).toBe(403);
    const snapshot = await t.withIdentity({ subject: pilot }).query(api.requisitionTracking.report, { filtros });
    expect(dashboard.revision_reporte).toBe(snapshot.revision_reporte);
    expect(dashboard.fecha_generacion).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    await t.run(({ db }) => db.delete(dashboard.items[0].requisicion_id));
    expect((await call({ ...consulta, cursor: page.siguiente_cursor })).body.items).toMatchObject([{ folio: "AL-REQ-0001" }]);
    expect((await call({ ...consulta, cursor: page.siguiente_cursor, entrega: "Parcial" })).status).toBe(400);
  });

  it("pages across more than 500 matching rows on multiple works without inventing a total", async () => {
    const { t, ids, call } = await fixture("contratista");
    const inserted = await t.run(async ({ db }) => {
      const { _id, _creationTime, ...values } = await db.get(ids.ownReq);
      const own = [_id];
      for (let i = 0; i < 520; i++) {
        own.push(await db.insert("requisiciones", { ...values, proyecto: i % 2 ? ids.first : ids.second, created_at: Math.floor(i / 8) + 1 }));
      }
      await db.insert("requisiciones", { ...values, proyecto: ids.hidden, created_at: 100 });
      return own;
    });
    const query = { herramienta: "seguimiento_requisiciones", limite: 50 };
    const first = (await call(query)).body;
    expect(first).toMatchObject({ estado: "ok", resumen_estado: "limite_reporte", por_obra: null, total_requisiciones: null });
    expect(first.items).toHaveLength(50);
    const dashboard = t.withIdentity({ subject: pilot });
    expect((await dashboard.query(api.requisitionTracking.page, { filtros: {}, limite: 50 })).items).toHaveLength(50);
    expect((await dashboard.query(api.requisitionTracking.report, { filtros: {}, exportar: true })).estado).toBe("limite_reporte");
    const records = first.items.map(row => row.requisicion_id);
    let cursor = first.siguiente_cursor;
    for (let i = 0; i < 15 && cursor; i++) {
      const next = (await call({ ...query, cursor })).body;
      expect(next).toMatchObject({ resumen_estado: "no_solicitado", total_requisiciones: null });
      records.push(...next.items.map(row => row.requisicion_id));
      cursor = next.siguiente_cursor;
    }
    expect(cursor).toBeNull();
    expect(records).toHaveLength(inserted.length);
    expect(new Set(records)).toEqual(new Set(inserted));
    const changed = await call({ ...query, obras: [ids.first], cursor: first.siguiente_cursor });
    expect(changed.status).toBe(400);
  });

  it("finds a historical folio after normalization without scanning its 2,000 neighbors", async () => {
    const { t, ids, call } = await fixture("user");
    await t.run(async ({ db }) => {
      const own = await db.get(ids.ownReq);
      const { _id, _creationTime, ...values } = own;
      await db.patch(_id, { folio: " al-historico ", status_revision: "Aprobada" });
      for (let i = 0; i < 2_001; i++) {
        await db.insert("requisiciones", { ...values, folio: undefined, status: "Cancelado", created_at: i + 1 });
      }
    });
    const run = { herramienta: "seguimiento_requisiciones", obras: [ids.first] };
    const broad = (await call(run)).body;
    expect(broad).toMatchObject({ estado: "ok", resumen_estado: "limite_reporte", total_requisiciones: null });
    expect(broad.items).toHaveLength(25);
    expect(broad.siguiente_cursor).toEqual(expect.any(String));
    const deliveries = { ...run, pendiente_operativo: "entrega", incluir_resumen: false };
    let page = (await call(deliveries)).body;
    expect(page).toMatchObject({ estado: "ok", items: [], resumen_estado: "no_solicitado", siguiente_cursor: expect.any(String) });
    for (let i = 0; i < 5 && page.siguiente_cursor; i++) {
      page = (await call({ ...deliveries, cursor: page.siguiente_cursor })).body;
    }
    expect(page).toMatchObject({ items: [{ folio: " al-historico " }], siguiente_cursor: null });
    const migration = await t.mutation(internal.migrations.backfillRequisitionFolios, {});
    expect(migration.updated).toBeGreaterThanOrEqual(1);
    const result = (await call({ ...run, folio: "AL-HISTORICO" })).body;
    expect(result.items).toMatchObject([{ folio: " al-historico " }]);
  });

  it("treats cancelled, rejected and partially received requisitions according to the operational filter", async () => {
    const { t, ids, call } = await fixture("user");
    const idsByKind = await t.run(async ({ db }) => {
      const { _id, _creationTime, ...values } = await db.get(ids.ownReq);
      await db.patch(_id, { status: "Cancelado" });
      return {
        approved: await db.insert("requisiciones", { ...values, status_revision: "Parcialmente Aprobada", status_entrega: "Parcial" }),
        paid: await db.insert("requisiciones", { ...values, status_revision: "Aprobada", status: "Pagado" }),
        rejected: await db.insert("requisiciones", { ...values, status_revision: "Rechazada" }),
      };
    });
    const pending = async type => (await call({ herramienta: "seguimiento_requisiciones", pendiente_operativo: type })).body.items.map(row => row.requisicion_id);
    expect(await pending("revision")).not.toContain(ids.ownReq);
    expect(await pending("pago")).toEqual([idsByKind.approved]);
    expect(await pending("entrega")).toEqual(expect.arrayContaining([idsByKind.approved, idsByKind.paid]));
    expect(await pending("entrega")).not.toContain(idsByKind.rejected);
    expect((await call({ herramienta: "seguimiento_requisiciones", revision: "Pendiente de revisión", pago: "Cancelado" })).body.items)
      .toMatchObject([{ requisicion_id: ids.ownReq }]);
  });
});
