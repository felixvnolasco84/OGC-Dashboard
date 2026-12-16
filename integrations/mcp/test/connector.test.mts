import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test, type TestContext } from "node:test";
import { toClerkAuthInfo, withClerkMcpAuth, type McpAuthOptions } from "@clerk/mcp-tools/next";
import { POST } from "../app/mcp/route.ts";
import { GET as getMetadata } from "../app/.well-known/oauth-protected-resource/mcp/route.ts";
import { oauthOptions } from "../lib/config.ts";
import { queryOgc } from "../lib/bridge.ts";
import { authorizedActor, ogcHandler } from "../lib/tools.ts";
import { diagnosticHeader } from "../lib/diagnostics.ts";

const resource = "https://mcp.example.test/mcp";
const metadata = "https://mcp.example.test/.well-known/oauth-protected-resource/mcp";
const actor = "user_pilot";
const clientId = "oauth_client";
const secret = "test-only-bridge-secret-with-at-least-32-characters";
const token = "test-token";
process.env.MCP_RESOURCE_URL = resource;
process.env.MCP_CLERK_CLIENT_ID = clientId;
process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = `pk_test_${Buffer.from("issuer.clerk.accounts.dev$").toString("base64")}`;
process.env.CLERK_SECRET_KEY = "sk_test_fixture";
process.env.CONVEX_SITE_URL = "https://test.convex.site";
process.env.OGC_MCP_BRIDGE_SECRET = secret;

function request(method: string, params?: object, bearer = true) {
  const headers = new Headers({
    "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-11-25",
  });
  if (bearer) headers.set("Authorization", `Bearer ${token}`);
  return new Request(resource, { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
}

function clerkAuth(userId = actor, oauthClient = clientId, scopes = ["ogc:read"]) {
  return { isAuthenticated: true, tokenType: "oauth_token", id: "fixture-id", userId, subject: userId, clientId: oauthClient, scopes, getToken: async () => token };
}

async function rpcResult(response: Response) {
  if (!response.headers.get("Content-Type")?.startsWith("text/event-stream")) return response.json();
  const text = await response.text();
  const message = text.split(/\r?\n/).find(line => line.startsWith("data: ") && line.length > 6);
  assert.ok(message);
  return JSON.parse(message.slice(6));
}

type BridgeBody = { actor: string; consulta: { herramienta: string; captura_autorizada?: boolean }; clientId?: string; scopes?: string[] };
function connection(captura: string) {
  return Response.json({ estado: "ok", consultas: "autorizadas", captura, url: "https://dashboard.example.test/configuracion/integraciones/mcp" });
}

function mockBridge(t: TestContext, capability: (body: BridgeBody) => Response, operation: (body: BridgeBody, url: URL, headers: Headers) => Response) {
  let calls = 0;
  let diagnosticId: string | null = null;
  t.mock.method(globalThis, "fetch", async (url: URL, init: RequestInit) => {
    const headers = new Headers(init.headers);
    assert.equal(headers.has("Authorization"), false);
    const payload = String(init.body);
    const signature = createHmac("sha256", secret).update(`${headers.get("X-OGC-MCP-Timestamp")}\n${payload}`).digest("hex");
    assert.equal(headers.get("X-OGC-MCP-Signature"), signature);
    const body: BridgeBody = JSON.parse(payload);
    const id = headers.get(diagnosticHeader);
    assert.match(id ?? "", /^[a-f0-9-]{36}$/);
    if (body.consulta.herramienta === "verificar_conexion") {
      assert.equal(url.pathname, "/integrations/mcp/read");
      diagnosticId = id;
      return capability(body);
    }
    assert.equal(id, diagnosticId);
    calls++;
    return operation(body, url, headers);
  });
  return { calls: () => calls, diagnosticId: () => diagnosticId };
}

test("publishes the exact protected resource metadata and requires OAuth", async () => {
  const response = await getMetadata(new Request(metadata));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.resource, resource);
  assert.deepEqual(body.scopes_supported, ["ogc:read"]);
  assert.ok(body.authorization_servers.includes("https://issuer.clerk.accounts.dev"));
  const anonymous = await POST(request("tools/list", undefined, false));
  assert.equal(anonymous.status, 401);
  assert.equal(anonymous.headers.get("X-OGC-Reason"), "autenticacion_requerida");
  assert.match(anonymous.headers.get("WWW-Authenticate") ?? "", /oauth-protected-resource\/mcp/);
  assert.match(anonymous.headers.get("X-OGC-Diagnostic-Id") ?? "", /^[a-f0-9-]{36}$/);
  const foreign = request("tools/list", undefined, false);
  foreign.headers.set("Origin", "https://unknown.example.test");
  assert.equal((await POST(foreign)).status, 403);
});

test("requires the dedicated OAuth client, verified identity and read scope at the edge", () => {
  assert.equal(authorizedActor(toClerkAuthInfo(clerkAuth(), token)), actor);
  assert.equal(authorizedActor(toClerkAuthInfo(clerkAuth("user_other"), token)), "user_other");
  assert.equal(authorizedActor(toClerkAuthInfo(clerkAuth(actor, "client_other"), token)), null);
  assert.equal(authorizedActor(toClerkAuthInfo(clerkAuth(actor, clientId, []), token)), null);
  assert.equal(authorizedActor({ token, scopes: ["ogc:read"], clientId, extra: { userId: actor } }), null);
});

test("rejects an OAuth token issued for another resource before it reaches Convex", async t => {
  const convex = t.mock.method(globalThis, "fetch", async () => { throw new Error("Unexpected backend call"); });
  const handler = withClerkMcpAuth(ogcHandler, {
    ...oauthOptions(), clerkClient: () => ({
      async authenticateRequest(_request, options) {
        assert.equal(options.audience, resource);
        return { isAuthenticated: false as const, reason: "token-invalid", message: "Invalid audience" };
      },
    }),
  });
  const response = await handler(request("tools/list"));
  assert.equal(response.status, 401);
  assert.match(response.headers.get("WWW-Authenticate") ?? "", /invalid_token/);
  assert.equal(convex.mock.callCount(), 0);
});

test("offers only reads to an additional pilot account even with the write OAuth scope", async t => {
  const secondary = "user_observer";
  process.env.MCP_REQUISICIONES_WRITE_OAUTH = "true";
  t.after(() => { delete process.env.MCP_REQUISICIONES_WRITE_OAUTH; });
  let accessGranted = true;
  const handler = withClerkMcpAuth(ogcHandler, {
    ...oauthOptions(),
    clerkClient: () => ({
      async authenticateRequest() {
        return { isAuthenticated: true as const, toAuth: () => clerkAuth(secondary, clientId, ["ogc:read", "ogc:requisiciones:write"]) };
      },
    }),
  });
  const convex = mockBridge(t, body => {
    assert.equal(body.actor, secondary);
    return accessGranted ? connection("sin_permiso") : Response.json({ estado: "sin_acceso" }, { status: 403 });
  }, (body, url) => {
    assert.equal(url.pathname, "/integrations/mcp/read");
    assert.deepEqual(body, { actor: secondary, consulta: { herramienta: "listar_obras" } });
    return Response.json({ estado: "sin_resultados", items: [] });
  });
  const list = (await rpcResult(await handler(request("tools/list")))).result.tools;
  assert.ok(list.some((tool: { name: string }) => tool.name === "listar_obras"));
  assert.ok(list.every((tool: { annotations: { readOnlyHint: boolean } }) => tool.annotations.readOnlyHint));
  assert.ok(list.every((tool: { name: string }) => !["preparar_requisicion", "confirmar_requisicion"].includes(tool.name)));
  const write = await rpcResult(await handler(request("tools/call", { name: "preparar_requisicion", arguments: {} })));
  assert.ok(write.error || write.result?.isError);
  assert.equal(convex.calls(), 0);
  const read = await rpcResult(await handler(request("tools/call", { name: "listar_obras", arguments: {} })));
  assert.equal(read.result.structuredContent.estado, "sin_resultados");
  assert.equal(convex.calls(), 1);
  accessGranted = false;
  assert.equal((await handler(request("tools/list"))).status, 403);
});

test("lists read tools and signs a structured tool request without passing the OAuth token", async t => {
  const convex = mockBridge(t, () => connection("pausada"), (body, url) => {
    assert.equal(url.href, "https://test.convex.site/integrations/mcp/read");
    assert.deepEqual(body, { actor, consulta: { obra_id: "test-obra", herramienta: "consultar_presupuesto" } });
    return Response.json({ estado: "ok", datos: { gasto_total: 0 }, url: "https://dashboard.example.test" });
  });
  const stubClerk = (scopes: string[]) => ({
    async authenticateRequest(_request: Request, options: { audience: string | string[] }) {
      assert.equal(options.audience, resource);
      return { isAuthenticated: true as const, toAuth: () => clerkAuth(actor, clientId, scopes) };
    },
  } satisfies NonNullable<McpAuthOptions["clerkClient"]>);
  const unauthorized = withClerkMcpAuth(ogcHandler, { ...oauthOptions(), clerkClient: stubClerk([]) });
  assert.equal((await unauthorized(request("tools/list"))).status, 403);
  const handler = withClerkMcpAuth(ogcHandler, { ...oauthOptions(), clerkClient: stubClerk(["ogc:read"]) });
  const list = await handler(request("tools/list"));
  assert.equal(list.status, 200);
  const tools = (await rpcResult(list)).result.tools;
  assert.deepEqual(tools.map((tool: { name: string }) => tool.name).sort(), [
    "buscar_insumos_requisicion", "consultar_avance", "consultar_presupuesto", "consultar_requisiciones",
    "estado_borrador_requisicion", "listar_obras", "listar_partidas", "seguimiento_requisiciones", "verificar_conexion",
  ]);
  assert.ok(tools.every((tool: { annotations: { readOnlyHint: boolean } }) => tool.annotations.readOnlyHint));
  const invalid = await handler(request("tools/call", { name: "listar_obras", arguments: { limite: 51, actor: "user_other" } }));
  const invalidBody = await rpcResult(invalid);
  assert.ok(invalidBody.error || invalidBody.result?.isError);
  assert.equal(convex.calls(), 0);
  const call = await handler(request("tools/call", { name: "consultar_presupuesto", arguments: { obra_id: "test-obra" } }));
  assert.equal(call.status, 200);
  assert.equal((await rpcResult(call)).result.structuredContent.datos.gasto_total, 0);
  assert.equal(convex.calls(), 1);
});

test("keeps read credentials valid and returns the confirmation key only as app metadata", async t => {
  process.env.MCP_REQUISICIONES_WRITE_OAUTH = "true";
  t.after(() => { delete process.env.MCP_REQUISICIONES_WRITE_OAUTH; });
  const scope = "ogc:requisiciones:write";
  const key = "a".repeat(64);
  const metadataResult = await getMetadata(new Request(metadata));
  assert.deepEqual((await metadataResult.json()).scopes_supported, ["ogc:read", scope]);
  const convex = mockBridge(t, body => connection(body.consulta.captura_autorizada ? "autorizada" : "requiere_autorizacion"), (body, url) => {
    assert.equal(url.href, "https://test.convex.site/integrations/mcp/write");
    assert.equal(body.actor, actor);
    assert.equal(body.clientId, clientId);
    assert.deepEqual(body.scopes, ["ogc:read", scope]);
    assert.equal(body.consulta.herramienta, "preparar_requisicion");
    return Response.json({ estado: "pendiente_confirmacion", borrador_id: "borrador", clave: key, url: "https://dashboard.example.test" });
  });
  const handlerWithScopes = (scopes: string[]) => withClerkMcpAuth(ogcHandler, {
    ...oauthOptions(),
    clerkClient: () => ({
      async authenticateRequest() {
        return { isAuthenticated: true as const, toAuth: () => clerkAuth(actor, clientId, scopes) };
      },
    }),
  });
  const args = { name: "preparar_requisicion", arguments: {
    obra_id: "obra", tipo: "material", items: [{ partida_id: "partida", cantidad: 1, unidad: "pieza", descripcion: "Material" }],
  } };
  const readOnly = handlerWithScopes(["ogc:read"]);
  assert.equal((await readOnly(request("tools/list"))).status, 200);
  const denied = await readOnly(request("tools/call", args));
  assert.equal(denied.status, 403);
  assert.match(denied.headers.get("WWW-Authenticate") ?? "", /ogc:requisiciones:write/);
  assert.equal(convex.calls(), 0);

  const withWrite = handlerWithScopes(["ogc:read", scope]);
  const list = (await rpcResult(await withWrite(request("tools/list")))).result.tools;
  const confirm = list.find((tool: { name: string }) => tool.name === "confirmar_requisicion");
  assert.deepEqual(confirm._meta.ui.visibility, ["app"]);
  for (const name of ["descartar_requisicion", "repetir_requisicion", "estado_borrador_requisicion"]) {
    assert.deepEqual(list.find((tool: { name: string }) => tool.name === name)._meta.ui.visibility, ["app"]);
  }
  const resource = (await rpcResult(await withWrite(request("resources/read", { uri: confirm._meta.ui.resourceUri })))).result.contents[0];
  assert.equal(resource.mimeType, "text/html;profile=mcp-app");
  assert.match(resource.text, /Crear requisición/);
  const result = (await rpcResult(await withWrite(request("tools/call", args)))).result;
  assert.equal(result.structuredContent.borrador_id, "borrador");
  assert.equal(result._meta.clave, key);
  assert.equal(JSON.stringify([result.content, result.structuredContent]).includes(key), false);
  assert.equal(convex.calls(), 1);
});

test("diagnoses the write grant from verified OAuth scopes and authenticates the check as a read", async t => {
  process.env.MCP_REQUISICIONES_WRITE_OAUTH = "true";
  t.after(() => { delete process.env.MCP_REQUISICIONES_WRITE_OAUTH; });
  const scope = "ogc:requisiciones:write";
  let authorized = false;
  let paused = false;
  const convex = mockBridge(t, body => {
    assert.deepEqual(body, {
      actor, consulta: { herramienta: "verificar_conexion", clientId, captura_anunciada: true, captura_autorizada: authorized },
    });
    return connection(paused ? "pausada" : authorized ? "autorizada" : "requiere_autorizacion");
  }, () => { throw new Error("Connection check should reuse the capability response"); });
  const handler = withClerkMcpAuth(ogcHandler, {
    ...oauthOptions(),
    clerkClient: () => ({
      async authenticateRequest() {
        return { isAuthenticated: true as const, toAuth: () => clerkAuth(actor, clientId, authorized ? ["ogc:read", scope] : ["ogc:read"]) };
      },
    }),
  });
  const check = async () => (await rpcResult(await handler(request("tools/call", { name: "verificar_conexion", arguments: {} })))).result.structuredContent.captura;
  assert.equal(await check(), "requiere_autorizacion");
  authorized = true;
  assert.equal(await check(), "autorizada");
  paused = true;
  assert.equal(await check(), "pausada");
  const list = (await rpcResult(await handler(request("tools/list")))).result.tools;
  assert.ok(list.every((tool: { annotations: { readOnlyHint: boolean } }) => tool.annotations.readOnlyHint));
  assert.equal(convex.calls(), 0);
});

test("recovers the app-only receipt over the read bridge with capture paused", async t => {
  const key = "a".repeat(64);
  const convex = mockBridge(t, () => connection("pausada"), (body, url) => {
    assert.equal(url.pathname, "/integrations/mcp/read");
    assert.deepEqual(body, { actor, consulta: { herramienta: "estado_borrador_requisicion", clientId, borrador_id: "draft", clave: key } });
    return Response.json({ estado: "creada", folio: "OBRA-REQ-007", url: "https://dashboard.example.test/requisiciones" });
  });
  const handler = withClerkMcpAuth(ogcHandler, { ...oauthOptions(), clerkClient: () => ({
    async authenticateRequest() { return { isAuthenticated: true as const, toAuth: () => clerkAuth() }; },
  }) });
  const list = (await rpcResult(await handler(request("tools/list")))).result.tools;
  assert.ok(list.every((tool: { annotations: { readOnlyHint: boolean } }) => tool.annotations.readOnlyHint));
  const receipt = list.find((tool: { name: string }) => tool.name === "estado_borrador_requisicion");
  assert.deepEqual(receipt._meta.ui.visibility, ["app"]);
  assert.ok((await rpcResult(await handler(request("resources/read", { uri: receipt._meta.ui.resourceUri })))).result.contents.length);
  const result = (await rpcResult(await handler(request("tools/call", { name: receipt.name, arguments: { borrador_id: "draft", clave: key } })))).result;
  assert.equal(result.structuredContent.folio, "OBRA-REQ-007");
  assert.equal(JSON.stringify(result).includes(key), false);
  assert.equal(convex.calls(), 1);
});

test("keeps the OAuth session when Convex is unavailable and includes diagnostic IDs in service errors", async t => {
  let databaseDown = true;
  const convex = mockBridge(t, () => databaseDown ? Response.json({ estado: "no_disponible" }, { status: 503 }) : connection("pausada"),
    () => Response.json({ estado: "no_disponible", codigo: "servicio_pausado" }, { status: 503 }));
  const handler = withClerkMcpAuth(ogcHandler, {
    ...oauthOptions(), clerkClient: () => ({
      async authenticateRequest() { return { isAuthenticated: true as const, toAuth: () => clerkAuth() }; },
    }),
  });
  const unavailable = await handler(request("tools/list"));
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.headers.has("WWW-Authenticate"), false);
  assert.equal((await unavailable.json()).diagnostico, convex.diagnosticId());
  databaseDown = false;
  const call = await rpcResult(await handler(request("tools/call", { name: "listar_obras", arguments: {} })));
  assert.equal(call.result.structuredContent.codigo, "servicio_pausado");
  assert.equal(call.result.structuredContent.diagnostico, convex.diagnosticId());
  assert.equal(convex.calls(), 1);
});

test("shares the time budget across requests to Convex", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => { throw new Error("Unexpected backend call"); });
  const result = await queryOgc(actor, { herramienta: "listar_obras" }, { diagnosticId: "fixture", deadline: Date.now() - 1 });
  assert.equal(result.estado, "no_disponible");
  assert.equal(result.codigo, "tiempo_agotado");
  assert.equal(fetch.mock.callCount(), 0);
});
