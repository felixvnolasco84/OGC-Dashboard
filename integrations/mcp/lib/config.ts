import type { McpAuthOptions } from "@clerk/mcp-tools/next";

export function oauthOptions() {
  const url = new URL(process.env.MCP_RESOURCE_URL ?? "");
  const local = url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1");
  if ((!local && url.protocol !== "https:") || url.pathname !== "/mcp" || url.search || url.hash || url.username || url.password) {
    throw new Error("MCP_RESOURCE_URL debe ser la URL exacta de /mcp.");
  }
  return { resourceUrl: url.href, requiredScopes: ["ogc:read"], discoverable: false } satisfies McpAuthOptions;
}
