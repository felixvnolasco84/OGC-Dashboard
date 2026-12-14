import { validate } from "convex-helpers/validators";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { mcpRequestValidator } from "./mcpQueries";
import { writeRequest } from "./mcpRequisitionInputs";
import { requisitionWriteScope } from "./mcpRequisitions";

const headers = { "Cache-Control": "no-store" };
const encoder = new TextEncoder();
const maxBodyBytes = 64 * 1024;
const signatureLifetimeMs = 60_000;
class BodyTooLarge extends Error {}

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
      throw new BodyTooLarge();
    }
    text += decoder.decode(value, { stream: true });
  }
}

async function authenticateBridge(request: Request) {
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
  } catch (error) {
    if (error instanceof BodyTooLarge) {
      return Response.json({ estado: "cuerpo_demasiado_grande", mensaje: "La solicitud excede 64 KiB. Acorta las descripciones." }, { headers, status: 413 });
    }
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
  return { args, pilot };
}

function responseFor<T extends { estado: string }>(result: T) {
  const status = result.estado === "sin_acceso" ? 403 : result.estado === "entrada_invalida" ? 400 : 200;
  return Response.json(result, { headers, status });
}

export const read = httpAction(async (ctx, request) => {
  const bridge = await authenticateBridge(request);
  if (bridge instanceof Response) return bridge;
  const { args, pilot } = bridge;
  if (!validate(mcpRequestValidator, args)) return Response.json({ estado: "entrada_invalida" }, { headers, status: 400 });
  if (args.actor !== pilot) return Response.json({ estado: "sin_acceso" }, { headers, status: 403 });
  try {
    const appUrl = new URL(process.env.OGC_MCP_APP_URL ?? process.env.APP_URL ?? "");
    if (appUrl.protocol !== "https:") return Response.json({ estado: "no_disponible" }, { headers, status: 503 });
    const result = await ctx.runQuery(internal.mcpQueries.read, {
      ...args, fechaConsulta: new Date().toISOString(), appOrigin: appUrl.origin,
    });
    return responseFor(result);
  } catch (error) {
    // Convex rejects paginators from a different query or with a malformed cursor.
    if (error instanceof Error && /InvalidCursor|invalid (pagination )?cursor/i.test(error.message)) {
      return Response.json({ estado: "entrada_invalida" }, { headers, status: 400 });
    }
    return Response.json({ estado: "no_disponible" }, { headers, status: 503 });
  }
});

async function hashProof(value: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

export const write = httpAction(async (ctx, request) => {
  const bridge = await authenticateBridge(request);
  if (bridge instanceof Response) return bridge;
  const { args, pilot } = bridge;
  if (!validate(writeRequest, args)) return Response.json({ estado: "entrada_invalida" }, { headers, status: 400 });
  if (args.actor !== pilot || !args.clientId || args.clientId !== process.env.MCP_CLERK_CLIENT_ID
      || !args.scopes.includes("ogc:read") || !args.scopes.includes(requisitionWriteScope)
      || process.env.OGC_MCP_REQUISICIONES_WRITE_ENABLED !== "true") {
    return Response.json({ estado: "sin_acceso", mensaje: "La captura desde Claude no está habilitada para esta conexión." }, { headers, status: 403 });
  }
  const { actor, clientId, consulta } = args;
  try {
    const appUrl = new URL(process.env.OGC_MCP_APP_URL ?? process.env.APP_URL ?? "");
    if (appUrl.protocol !== "https:") return Response.json({ estado: "no_disponible" }, { headers, status: 503 });
    if (consulta.herramienta === "preparar_requisicion") {
      const { herramienta, obra_id, ...form } = consulta;
      const clave = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");
      const result = await ctx.runMutation(internal.mcpRequisitions.prepare, {
        actor, clientId, obra_id, form, proofHash: await hashProof(clave), appOrigin: appUrl.origin,
      });
      return responseFor("borrador_id" in result ? { ...result, clave } : result);
    }
    if (!/^[a-f0-9]{64}$/.test(consulta.clave)) return Response.json({ estado: "sin_acceso" }, { headers, status: 403 });
    const commands = {
      confirmar_requisicion: "confirmar", descartar_requisicion: "descartar",
      repetir_requisicion: "repetir", estado_borrador_requisicion: "estado",
    } as const;
    const result = await ctx.runMutation(internal.mcpRequisitions.manageDraft, {
      actor, clientId, command: commands[consulta.herramienta], borrador_id: consulta.borrador_id,
      proofHash: await hashProof(consulta.clave), appOrigin: appUrl.origin,
    });
    return responseFor(result);
  } catch {
    return Response.json({ estado: "no_disponible" }, { headers, status: 503 });
  }
});
