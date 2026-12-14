import { createHmac } from "node:crypto";
import { z } from "zod";

export const resultSchema = z.looseObject({ estado: z.string() });
const maxBodyBytes = 64 * 1024;

export async function queryOgc(
  actor: string, consulta: Record<string, unknown>, writeAuth?: { clientId: string; scopes: string[] },
) {
  const site = new URL(process.env.CONVEX_SITE_URL ?? "");
  const secret = process.env.OGC_MCP_BRIDGE_SECRET;
  if (site.protocol !== "https:" || site.username || site.password || !secret || secret.length < 32) {
    throw new Error("Conexión con Convex incompleta.");
  }
  const body = JSON.stringify({ actor, consulta, ...writeAuth });
  if (Buffer.byteLength(body, "utf8") > maxBodyBytes) {
    return { estado: "cuerpo_demasiado_grande", mensaje: "La solicitud excede 64 KiB. Acorta las descripciones." };
  }
  const timestamp = String(Date.now());
  const signature = createHmac("sha256", secret).update(`${timestamp}\n${body}`).digest("hex");
  const response = await fetch(new URL(writeAuth ? "/integrations/mcp/write" : "/integrations/mcp/read", site), {
    method: "POST", body, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000),
    headers: {
      "Content-Type": "application/json",
      "X-OGC-MCP-Timestamp": timestamp,
      "X-OGC-MCP-Signature": signature,
    },
  });
  if (!response.ok && ![400, 403, 413].includes(response.status)) throw new Error("La consulta a Convex falló.");
  const result = resultSchema.parse(await response.json());
  if (result.mensaje === undefined && response.status === 403) result.mensaje = "La obra o consulta no está disponible para esta cuenta.";
  if (result.mensaje === undefined && response.status === 400) result.mensaje = "Revisa los datos o reinicia la consulta sin cursor.";
  return result;
}
