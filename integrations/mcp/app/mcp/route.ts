import { withClerkMcpAuth } from "@clerk/mcp-tools/next";
import { createClerkClient } from "@clerk/backend";
import { randomUUID } from "node:crypto";
import { oauthOptions, workspaceOAuthEnabled } from "../../lib/config.ts";
import { diagnosticHeader, serviceFailure } from "../../lib/diagnostics.ts";
import { ogcHandler } from "../../lib/tools.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handle(request: Request) {
  const diagnosticId = randomUUID();
  const deadline = Date.now() + 10_000;
  const noCache = { "Cache-Control": "no-store", [diagnosticHeader]: diagnosticId };
  let reachedOgc = false;
  let invalidSession = false;
  const log = (motivo: string, status: number) =>
    console.info(JSON.stringify({ evento: "ogc_mcp_peticion", diagnostico: diagnosticId, motivo, status }));
  try {
    const options = oauthOptions();
    const origin = request.headers.get("Origin");
    if (origin && origin !== "https://claude.ai" && origin !== new URL(options.resourceUrl).origin) {
      log("origen_no_permitido", 403);
      return Response.json({ error: "invalid_origin", diagnostico: diagnosticId }, { status: 403, headers: noCache });
    }
    const clerk = () => createClerkClient({
      secretKey: process.env.CLERK_SECRET_KEY,
      publishableKey: process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
    });
    const authenticated = withClerkMcpAuth(async verifiedRequest => {
      reachedOgc = true;
      let orgId: string | undefined;
      if (workspaceOAuthEnabled()) {
        const session = await clerk().authenticateRequest(verifiedRequest, { acceptsToken: "oauth_token", audience: options.resourceUrl });
        const auth = session.toAuth();
        if (auth && "orgId" in auth && typeof auth.orgId === "string") orgId = auth.orgId;
      }
      return ogcHandler(verifiedRequest, { diagnosticId, deadline, orgId });
    }, {
      ...options,
      onAuthFailure: failure => { invalidSession = failure.reason === "invalid_token" || failure.reason === "malformed_token"; },
      clerkClient: clerk,
    });
    const response = await authenticated(request);
    const headers = new Headers(response.headers);
    for (const [name, value] of Object.entries(noCache)) headers.set(name, value);
    if (!reachedOgc && (response.status >= 500 || response.status === 429)) {
      log("autenticacion_indisponible", response.status);
      return Response.json({ error: "server_unavailable", ...serviceFailure("autenticacion_indisponible", diagnosticId) },
        { status: 503, headers: noCache });
    }
    if (response.status === 401 || response.status === 403) {
      const challenge = response.headers.get("WWW-Authenticate") ?? "";
      const scopeChallenge = challenge.includes('error="insufficient_scope"');
      const reason = scopeChallenge ? (reachedOgc ? "captura_requiere_autorizacion" : "permiso_insuficiente")
        : invalidSession ? "sesion_no_valida" : response.status === 401 ? "autenticacion_requerida" : "acceso_denegado";
      log(reason, response.status);
      headers.set("X-OGC-Reason", reason);
    }
    return new Response(response.body, { status: response.status, headers });
  } catch {
    const code = reachedOgc ? "servicio_indisponible" : "configuracion_incompleta";
    log(code, 503);
    return Response.json({ error: "server_unavailable", ...serviceFailure(code, diagnosticId) }, { status: 503, headers: noCache });
  }
}

export { handle as GET, handle as POST, handle as DELETE };
