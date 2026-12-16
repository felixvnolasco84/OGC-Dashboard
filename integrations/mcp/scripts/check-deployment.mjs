const resource = new URL(process.argv[2] ?? process.env.MCP_RESOURCE_URL ?? "");
if (resource.protocol !== "https:" || resource.pathname !== "/mcp" || resource.search || resource.hash || resource.username || resource.password) {
  throw new Error("Indica la URL HTTPS exacta del conector, incluido /mcp.");
}

const metadataUrl = new URL("/.well-known/oauth-protected-resource/mcp", resource);
const options = { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15_000) };
const [metadata, anonymous] = await Promise.all([
  fetch(metadataUrl, options),
  fetch(resource, {
    ...options,
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-11-25" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  }),
]);

const document = metadata.ok ? await metadata.json() : {};
const challenge = anonymous.headers.get("WWW-Authenticate") ?? "";
const checks = {
  metadatos: metadata.status === 200 && document.resource === resource.href,
  permisos: ["ogc:read", "ogc:requisiciones:write"].every(scope => document.scopes_supported?.includes(scope)),
  exigeOAuth: anonymous.status === 401 && /^Bearer\b/i.test(challenge) && challenge.includes(metadataUrl.href),
  referencia: /^[0-9a-f-]{36}$/i.test(anonymous.headers.get("X-OGC-Diagnostic-Id") ?? ""),
};
console.log(JSON.stringify(checks));
if (!Object.values(checks).every(Boolean)) process.exitCode = 1;
