import { createHmac } from "node:crypto";
import { z } from "zod";

export const resultSchema = z.looseObject({ estado: z.string() });

export async function queryOgc(actor: string, consulta: Record<string, unknown>) {
  const site = new URL(process.env.CONVEX_SITE_URL ?? "");
  const secret = process.env.OGC_MCP_BRIDGE_SECRET;
  if (site.protocol !== "https:" || site.username || site.password || !secret || secret.length < 32) {
    throw new Error("Conexión con Convex incompleta.");
  }
  const body = JSON.stringify({ actor, consulta });
  const timestamp = String(Date.now());
  const signature = createHmac("sha256", secret).update(`${timestamp}\n${body}`).digest("hex");
  const response = await fetch(new URL("/integrations/mcp/read", site), {
    method: "POST", body, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000),
    headers: {
      "Content-Type": "application/json",
      "X-OGC-MCP-Timestamp": timestamp,
      "X-OGC-MCP-Signature": signature,
    },
  });
  if (response.status === 403) return { estado: "sin_acceso", mensaje: "La obra o consulta no está disponible para esta cuenta." };
  if (response.status === 400) return { estado: "entrada_invalida", mensaje: "Revisa los filtros o reinicia la consulta sin cursor." };
  if (!response.ok) throw new Error("La consulta a Convex falló.");
  return resultSchema.parse(await response.json());
}
