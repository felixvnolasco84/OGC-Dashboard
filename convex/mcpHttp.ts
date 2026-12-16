import { validate } from "convex-helpers/validators";
import { internal } from "./_generated/api";
import { httpAction, type ActionCtx } from "./_generated/server";
import { mcpRequestValidator } from "./mcpQueries";
import { receiptRequest, writeRequest } from "./mcpRequisitionInputs";
import { enabledFor, requisitionWriteScope } from "./mcpRequisitions";
import { canReadMcpPilot } from "../integrations/mcp/lib/pilot-access";
import { workspaceModeEnabled } from "./workspaceContext";
import { hasClerkMembership } from "./workspaceClerk";
import { diagnosticHeader, readDiagnosticId, serviceFailure } from "../integrations/mcp/lib/diagnostics";

const headers = { "Cache-Control": "no-store" };
const encoder = new TextEncoder();
const maxBodyBytes = 64 * 1024;
const signatureLifetimeMs = 60_000;
class BodyTooLarge extends Error {}

function appOrigin() {
  try {
    const url = new URL(process.env.OGC_MCP_APP_URL ?? process.env.APP_URL ?? "");
    return url.protocol === "https:" && !url.username && !url.password ? url.origin : null;
  } catch {
    return null;
  }
}

type BridgeResult = { estado: string; codigo?: string };
type Reply = <T extends BridgeResult>(result: T, status?: number) => Response;

function gateway(operation: "lectura" | "captura", handler: (ctx: ActionCtx, request: Request, reply: Reply) => Promise<Response>) {
  return httpAction(async (ctx, request) => {
    const started = Date.now();
    const diagnostico = readDiagnosticId(request.headers);
    const responseHeaders = diagnostico ? { ...headers, [diagnosticHeader]: diagnostico } : headers;
    const reply: Reply = (result, status = result.estado === "sin_acceso" ? 403 : result.estado === "entrada_invalida" ? 400 : 200) => {
      console.info(JSON.stringify({ evento: "ogc_mcp_convex", diagnostico, operacion: operation, resultado: result.estado,
        codigo: result.codigo, status, duracion_ms: Date.now() - started }));
      return Response.json(result, { headers: responseHeaders, status });
    };
    try {
      return await handler(ctx, request, reply);
    } catch {
      return reply(serviceFailure("servicio_indisponible"), 503);
    }
  });
}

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

async function authenticateBridge(request: Request, reply: Reply) {
  const secret = process.env.OGC_MCP_BRIDGE_SECRET;
  const pilot = process.env.OGC_MCP_PILOT_CLERK_ID;
  if (!secret || secret.length < 32 || !pilot) {
    return reply(serviceFailure("configuracion_incompleta"), 503);
  }

  const sentAt = request.headers.get("X-OGC-MCP-Timestamp") ?? "";
  const hexSignature = request.headers.get("X-OGC-MCP-Signature") ?? "";
  if (!/^\d{13}$/.test(sentAt) || Math.abs(Date.now() - Number(sentAt)) > signatureLifetimeMs || !/^[a-f0-9]{64}$/.test(hexSignature)) {
    return reply({ estado: "sin_acceso" }, 401);
  }

  let body: string;
  try {
    body = await readBody(request);
  } catch (error) {
    if (error instanceof BodyTooLarge) {
      return reply({ estado: "cuerpo_demasiado_grande", mensaje: "La solicitud excede 64 KiB. Acorta las descripciones." }, 413);
    }
    return reply({ estado: "entrada_invalida" });
  }
  const signature = Uint8Array.from(hexSignature.match(/../g)!, hex => Number.parseInt(hex, 16));
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const verified = await crypto.subtle.verify("HMAC", key, signature, encoder.encode(`${sentAt}\n${body}`));
  if (!verified) return reply({ estado: "sin_acceso" }, 401);
  if (process.env.OGC_MCP_ENABLED !== "true") return reply(serviceFailure("servicio_pausado"), 503);

  let args: unknown;
  try {
    args = JSON.parse(body);
  } catch {
    return reply({ estado: "entrada_invalida" });
  }
  return { args };
}

async function verifiedCompany(ctx: ActionCtx, actor: string, requested: string | undefined) {
  if (!workspaceModeEnabled()) return canReadMcpPilot(actor) ? {} : null;
  const orgId = requested ?? (canReadMcpPilot(actor) ? await ctx.runQuery(internal.workspaces.legacyForConnector, {}) : null);
  return orgId && await hasClerkMembership(orgId, actor) ? { orgId } : null;
}

export const read = gateway("lectura", async (ctx, request, reply) => {
  const bridge = await authenticateBridge(request, reply);
  if (bridge instanceof Response) return bridge;
  const { args } = bridge;
  if (validate(receiptRequest, args)) return readReceipt(ctx, args.actor, args.orgId, args.consulta, reply);
  if (!validate(mcpRequestValidator, args)) return reply({ estado: "entrada_invalida" });
  const company = await verifiedCompany(ctx, args.actor, args.orgId);
  if (!company) return reply({ estado: "sin_acceso" });
  const origin = appOrigin();
  if (!origin) return reply(serviceFailure("configuracion_incompleta"), 503);
  try {
    const requestArgs = { ...args, orgId: company.orgId, fechaConsulta: new Date().toISOString(), appOrigin: origin };
    if (args.consulta.herramienta === "seguimiento_requisiciones") {
      const withSummary = args.consulta.incluir_resumen ?? !args.consulta.cursor;
      const [result, summary] = await Promise.all([
        ctx.runQuery(internal.mcpQueries.read, requestArgs),
        withSummary ? ctx.runQuery(internal.mcpQueries.read, { ...requestArgs, soloResumen: true }).catch(() => null) : null,
      ]);
      if (result.estado !== "ok" && result.estado !== "sin_resultados") return reply(result);
      if (summary?.estado === "resumen_completo") {
        const { total_requisiciones, por_obra } = summary;
        return reply({ ...result, resumen_estado: "completo", total_requisiciones, por_obra });
      }
      return reply({ ...result, resumen_estado: !withSummary ? "no_solicitado" : summary?.estado === "limite_reporte" ? "limite_reporte" : "no_disponible",
        total_requisiciones: null, por_obra: null });
    }
    const result = await ctx.runQuery(internal.mcpQueries.read, requestArgs);
    return reply(result);
  } catch (error) {
    // Convex rejects paginators from a different query or with a malformed cursor.
    if (error instanceof Error && /InvalidCursor|invalid (pagination )?cursor/i.test(error.message)) {
      return reply({ estado: "entrada_invalida" });
    }
    throw error;
  }
});

async function hashProof(value: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

async function readReceipt(ctx: ActionCtx, actor: string, orgId: string | undefined, args: { clientId: string; borrador_id: string; clave: string }, reply: Reply) {
  if (!/^[a-f0-9]{64}$/.test(args.clave)) return reply({ estado: "sin_acceso" });
  const company = await verifiedCompany(ctx, actor, orgId);
  if (!company) return reply({ estado: "sin_acceso" });
  const origin = appOrigin();
  if (!origin) return reply(serviceFailure("configuracion_incompleta"), 503);
  return reply(await ctx.runQuery(internal.mcpRequisitions.receipt, {
    actor, orgId: company.orgId, clientId: args.clientId, borrador_id: args.borrador_id, proofHash: await hashProof(args.clave), appOrigin: origin,
  }));
}

export const write = gateway("captura", async (ctx, request, reply) => {
  const bridge = await authenticateBridge(request, reply);
  if (bridge instanceof Response) return bridge;
  const { args } = bridge;
  if (!validate(writeRequest, args)) return reply({ estado: "entrada_invalida" });
  const { actor, orgId, clientId, consulta } = args;
  if (consulta.herramienta === "estado_borrador_requisicion") {
    if (!args.scopes.includes("ogc:read")) return reply({ estado: "sin_acceso" });
    return readReceipt(ctx, actor, orgId, { ...consulta, clientId }, reply);
  }
  const company = await verifiedCompany(ctx, actor, orgId);
  if (!company || !enabledFor(args.actor, args.clientId, company.orgId)
      || !args.scopes.includes("ogc:read") || !args.scopes.includes(requisitionWriteScope)) {
    return reply({ estado: "sin_acceso", mensaje: "La captura desde Claude no está habilitada para esta conexión." });
  }
  const origin = appOrigin();
  if (!origin) return reply(serviceFailure("configuracion_incompleta"), 503);
  if (consulta.herramienta === "preparar_requisicion") {
    const { obra_id, tipo, fecha_entrega, descripcion, items } = consulta;
    const clave = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");
    const result = await ctx.runMutation(internal.mcpRequisitions.prepare, {
      actor, orgId: company.orgId, clientId, obra_id, form: { tipo, fecha_entrega, descripcion, items }, proofHash: await hashProof(clave), appOrigin: origin,
    });
    return reply("borrador_id" in result ? { ...result, clave } : result);
  }
  if (!/^[a-f0-9]{64}$/.test(consulta.clave)) return reply({ estado: "sin_acceso" });
  const commands = {
    confirmar_requisicion: "confirmar", descartar_requisicion: "descartar",
    repetir_requisicion: "repetir",
  } as const;
  const result = await ctx.runMutation(internal.mcpRequisitions.manageDraft, {
    actor, orgId: company.orgId, clientId, command: commands[consulta.herramienta], borrador_id: consulta.borrador_id,
    proofHash: await hashProof(consulta.clave), appOrigin: origin,
  });
  return reply(result);
});
