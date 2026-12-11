import { validate } from "convex-helpers/validators";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { mcpRequestValidator } from "./mcpQueries";

const headers = { "Cache-Control": "no-store" };
const encoder = new TextEncoder();
const maxBodyBytes = 8_192;
const signatureLifetimeMs = 60_000;

async function readBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("Missing body");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let length = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    length += value.byteLength;
    if (length > maxBodyBytes) {
      await reader.cancel();
      throw new Error("Body too large");
    }
    text += decoder.decode(value, { stream: true });
  }
}

export const read = httpAction(async (ctx, request) => {
  const secret = process.env.OGC_MCP_BRIDGE_SECRET;
  const pilot = process.env.OGC_MCP_PILOT_CLERK_ID;
  if (process.env.OGC_MCP_ENABLED !== "true" || !secret || secret.length < 32 || !pilot) {
    return Response.json({ estado: "no_disponible" }, { headers, status: 503 });
  }

  const sentAt = request.headers.get("X-OGC-MCP-Timestamp") ?? "";
  const hexSignature = request.headers.get("X-OGC-MCP-Signature") ?? "";
  if (!/^\d{13}$/.test(sentAt) || Math.abs(Date.now() - Number(sentAt)) > signatureLifetimeMs || !/^[a-f0-9]{64}$/.test(hexSignature)) {
    return Response.json({ estado: "sin_acceso" }, { headers, status: 401 });
  }

  let body: string;
  try {
    body = await readBody(request);
  } catch {
    return Response.json({ estado: "entrada_invalida" }, { headers, status: 400 });
  }
  const signature = Uint8Array.from(hexSignature.match(/../g)!, hex => Number.parseInt(hex, 16));
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const verified = await crypto.subtle.verify("HMAC", key, signature, encoder.encode(`${sentAt}\n${body}`));
  if (!verified) return Response.json({ estado: "sin_acceso" }, { headers, status: 401 });

  let args: unknown;
  try {
    args = JSON.parse(body);
  } catch {
    return Response.json({ estado: "entrada_invalida" }, { headers, status: 400 });
  }
  if (!validate(mcpRequestValidator, args)) return Response.json({ estado: "entrada_invalida" }, { headers, status: 400 });
  if (args.actor !== pilot) return Response.json({ estado: "sin_acceso" }, { headers, status: 403 });

  try {
    const appUrl = new URL(process.env.APP_URL ?? "");
    if (appUrl.protocol !== "https:") return Response.json({ estado: "no_disponible" }, { headers, status: 503 });
    const result = await ctx.runQuery(internal.mcpQueries.read, {
      ...args, fechaConsulta: new Date().toISOString(), appOrigin: appUrl.origin,
    });
    const status = result.estado === "sin_acceso" ? 403 : result.estado === "entrada_invalida" ? 400 : 200;
    return Response.json(result, { headers, status });
  } catch (error) {
    // Convex rejects paginators from a different query or with a malformed cursor.
    if (error instanceof Error && /InvalidCursor|invalid (pagination )?cursor/i.test(error.message)) {
      return Response.json({ estado: "entrada_invalida" }, { headers, status: 400 });
    }
    return Response.json({ estado: "no_disponible" }, { headers, status: 503 });
  }
});
