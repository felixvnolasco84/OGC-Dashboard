import type { McpAuthOptions } from "@clerk/mcp-tools/next";

export const requisitionWriteScope = "ogc:requisiciones:write";
export const writeOAuthEnabled = () => process.env.MCP_REQUISICIONES_WRITE_OAUTH === "true";
export const workspaceOAuthEnabled = () => process.env.OGC_WORKSPACES_ENABLED === "true";

export function oauthOptions() {
  const url = new URL(process.env.MCP_RESOURCE_URL ?? "");
  const local = url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1");
  if ((!local && url.protocol !== "https:") || url.pathname !== "/mcp" || url.search || url.hash || url.username || url.password) {
    throw new Error("MCP_RESOURCE_URL debe ser la URL exacta de /mcp.");
  }
  return {
    resourceUrl: url.href, requiredScopes: ["ogc:read"], discoverable: false,
    challengeScopes: [...(workspaceOAuthEnabled() ? ["user:org:read"] : []), ...(writeOAuthEnabled() ? [requisitionWriteScope] : [])],
  } satisfies McpAuthOptions;
}
