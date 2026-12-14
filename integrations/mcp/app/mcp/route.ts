import { withClerkMcpAuth } from "@clerk/mcp-tools/next";
import { createClerkClient } from "@clerk/backend";
import type { AuthInfo } from "@modelcontextprotocol/server";
import { randomUUID } from "node:crypto";
import { oauthOptions } from "../../lib/config.ts";
import { authorizedActor, ogcHandler } from "../../lib/tools.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handle(request: Request) {
  const diagnosticId = randomUUID();
  const noCache = { "Cache-Control": "no-store", "X-OGC-Diagnostic-Id": diagnosticId };
  const log = (motivo: string, status: number) =>
    console.info(JSON.stringify({ evento: "ogc_mcp_peticion", diagnostico: diagnosticId, motivo, status }));
  try {
    const options = oauthOptions();
    const origin = request.headers.get("Origin");
    if (origin && origin !== "https://claude.ai" && origin !== new URL(options.resourceUrl).origin) {
      return Response.json({ error: "invalid_origin" }, { status: 403, headers: noCache });
    }
    const authenticated = withClerkMcpAuth(verifiedRequest => {
      const { auth } = verifiedRequest as Request & { auth?: AuthInfo };
      if (!authorizedActor(auth)) return Response.json({ error: "access_denied" }, { status: 403 });
      return ogcHandler(verifiedRequest);
    }, {
      ...options,
      clerkClient: () => createClerkClient({
        secretKey: process.env.CLERK_SECRET_KEY,
        publishableKey: process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
      }),
    });
    const response = await authenticated(request);
    if (response.status === 401 || response.status === 403) {
      const challenge = response.headers.get("WWW-Authenticate") ?? "";
      log(challenge.includes('error="insufficient_scope"') ? "permiso_insuficiente"
        : response.status === 401 ? "autenticacion_requerida" : "acceso_denegado", response.status);
    }
    const headers = new Headers(response.headers);
    for (const [name, value] of Object.entries(noCache)) headers.set(name, value);
    return new Response(response.body, { status: response.status, headers });
  } catch {
    log("no_disponible", 503);
    return Response.json({ error: "server_unavailable" }, { status: 503, headers: noCache });
  }
}

export { handle as GET, handle as POST, handle as DELETE };
