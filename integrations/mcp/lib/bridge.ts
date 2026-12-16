import { createHmac } from "node:crypto";
import { z } from "zod";
import { diagnosticHeader, isServiceCode, serviceFailure } from "./diagnostics.ts";

export const resultSchema = z.looseObject({ estado: z.string() });
const maxBodyBytes = 64 * 1024;

export type BridgeContext = { diagnosticId: string; deadline: number; orgId?: string };
type WriteAuth = { clientId: string; scopes: string[] };

export async function queryOgc(actor: string, consulta: Record<string, unknown>, context: BridgeContext, writeAuth?: WriteAuth) {
  const site = URL.parse(process.env.CONVEX_SITE_URL ?? "");
  const secret = process.env.OGC_MCP_BRIDGE_SECRET;
  const unavailable = (code: Parameters<typeof serviceFailure>[0]) => serviceFailure(code, context.diagnosticId);
  if (!site || site.protocol !== "https:" || site.username || site.password || !secret || secret.length < 32) {
    return unavailable("configuracion_incompleta");
  }
  const body = JSON.stringify({ actor, orgId: context.orgId, consulta, ...writeAuth });
  if (Buffer.byteLength(body, "utf8") > maxBodyBytes) {
    return { estado: "cuerpo_demasiado_grande", mensaje: "La solicitud excede 64 KiB. Acorta las descripciones." };
  }
  const timestamp = String(Date.now());
  const signature = createHmac("sha256", secret).update(`${timestamp}\n${body}`).digest("hex");
  const remaining = context.deadline - Date.now();
  if (remaining <= 0) return unavailable("tiempo_agotado");
  const signal = AbortSignal.timeout(remaining);
  try {
    const response = await fetch(new URL(writeAuth ? "/integrations/mcp/write" : "/integrations/mcp/read", site), {
      method: "POST", body, cache: "no-store", redirect: "error", signal,
      headers: {
        "Content-Type": "application/json",
        [diagnosticHeader]: context.diagnosticId,
        "X-OGC-MCP-Timestamp": timestamp,
        "X-OGC-MCP-Signature": signature,
      },
    });
    if (response.status === 401) return unavailable("configuracion_incompleta");
    if (!response.ok && ![400, 403, 413, 503].includes(response.status)) return unavailable("servicio_indisponible");
    const result = resultSchema.parse(await response.json());
    if (response.status === 503 || result.estado === "no_disponible") {
      return unavailable(isServiceCode(result.codigo) ? result.codigo : "servicio_indisponible");
    }
    if (result.mensaje === undefined && response.status === 403) result.mensaje = "La obra o consulta no está disponible para esta cuenta.";
    if (result.mensaje === undefined && response.status === 400) result.mensaje = "Revisa los datos o reinicia la consulta sin cursor.";
    return result;
  } catch {
    return unavailable(signal.aborted ? "tiempo_agotado" : "servicio_indisponible");
  }
}
