import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { httpAction, internalMutation, internalQuery } from "./_generated/server";
import { organizationClaim, requireWorkspace, workspaceForIdentity, workspaceModeEnabled } from "./workspaceContext";
import { filePermissions, verifyWorkspaceFileUrl } from "./workspaceFileLinks";
import { workspaceOwnsFile } from "./workspaceDatabase";

const maxUpload = 100 * 1024 * 1024;
const ticketArgs = { token: v.string() };

export const canRead = internalQuery({
  args: { storageId: v.id("_storage"), workspaceId: v.string(), actor: v.string(), permissions: v.string() },
  handler: async (ctx, args) => {
    const access = await workspaceForIdentity(ctx.db, args.actor, args.workspaceId);
    return Boolean(access?.workspaceId === args.workspaceId && await filePermissions(access.user) === args.permissions &&
      await workspaceOwnsFile(ctx.db, args.storageId, args.workspaceId));
  },
});

export const read = httpAction(async (ctx, request) => {
  const headers = { "Cache-Control": "private, no-store", "Access-Control-Allow-Origin": "*", "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "sandbox; default-src 'none'", "Referrer-Policy": "no-referrer" };
  try {
    const proof = await verifyWorkspaceFileUrl(new URL(request.url));
    if (!proof || !await ctx.runQuery(internal.workspaceFiles.canRead, proof)) return new Response(null, { status: 403, headers });
    const file = await ctx.storage.get(proof.storageId);
    return file ? new Response(file, { headers: { ...headers, "Content-Type": file.type || "application/octet-stream" } })
      : new Response(null, { status: 404, headers });
  } catch {
    return new Response(null, { status: 403, headers });
  }
});

export const getTicket = internalQuery({
  args: ticketArgs,
  handler: async (ctx, { token }) => {
    const ticket = await ctx.db.query("workspace_uploads").withIndex("by_token", q => q.eq("token", token)).unique();
    if (!ticket || ticket.expires_at < Date.now() || !await workspaceForIdentity(ctx.db, ticket.actor, ticket.workspace_id)) return null;
    return ticket;
  },
});

export const finishUpload = internalMutation({
  args: { ...ticketArgs, storageId: v.id("_storage") },
  handler: async (ctx, { token, storageId }) => {
    const ticket = await ctx.db.query("workspace_uploads").withIndex("by_token", q => q.eq("token", token)).unique();
    if (!ticket || ticket.expires_at < Date.now() || !await workspaceForIdentity(ctx.db, ticket.actor, ticket.workspace_id)) {
      throw new Error("La autorización de carga venció.");
    }
    if (ticket.storage_id) return ticket.storage_id;
    await ctx.db.insert("workspace_files", { storage_id: storageId, workspace_id: ticket.workspace_id });
    await ctx.db.patch(ticket._id, { storage_id: storageId });
    return storageId;
  },
});

export const registerBudgetFile = internalMutation({
  args: { attemptId: v.id("budget_creation_attempts"), storageId: v.id("_storage") },
  handler: async (ctx, args) => {
    if (!workspaceModeEnabled() && !organizationClaim(await ctx.auth.getUserIdentity())) return;
    const { workspaceId, user } = await requireWorkspace(ctx);
    if (!workspaceId) return;
    const attempt = await ctx.db.get(args.attemptId);
    if (user.role !== "admin" || attempt?.workspace_id !== workspaceId || attempt.created_by !== user._id) {
      throw new Error("El archivo no corresponde a esta empresa.");
    }
    const existing = await ctx.db.query("workspace_files").withIndex("by_storage", q => q.eq("storage_id", args.storageId)).unique();
    if (existing && existing.workspace_id !== workspaceId) throw new Error("El archivo pertenece a otra empresa.");
    if (!existing) await ctx.db.insert("workspace_files", { workspace_id: workspaceId, storage_id: args.storageId });
  },
});

export const registerReportFiles = internalMutation({
  args: { runId: v.id("report_runs"), storageIds: v.array(v.id("_storage")) },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.runId);
    if (!run?.workspace_id) return;
    const identity = await ctx.auth.getUserIdentity();
    if (identity && (await requireWorkspace(ctx)).workspaceId !== run.workspace_id) throw new Error("Reporte de otra empresa.");
    for (const storageId of args.storageIds) {
      const saved = await ctx.db.query("workspace_files").withIndex("by_storage", q => q.eq("storage_id", storageId)).unique();
      if (saved && saved.workspace_id !== run.workspace_id) throw new Error("El archivo pertenece a otra empresa.");
      if (!saved) await ctx.db.insert("workspace_files", { storage_id: storageId, workspace_id: run.workspace_id });
    }
  },
});

export const purgeUploadTickets = internalMutation({
  args: {},
  handler: async ctx => {
    const expired = await ctx.db.query("workspace_uploads").withIndex("by_expiry", q => q.lt("expires_at", Date.now())).take(200);
    for (const ticket of expired) await ctx.db.delete(ticket._id);
  },
});

export const upload = httpAction(async (ctx, request) => {
  const headers = {
    "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type", "Cache-Control": "no-store",
  };
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  const token = new URL(request.url).searchParams.get("ticket") ?? "";
  if (!/^[a-f0-9-]{36}$/.test(token)) return new Response(null, { status: 403, headers });
  const ticket = await ctx.runQuery(internal.workspaceFiles.getTicket, { token });
  if (!ticket) return new Response(null, { status: 403, headers });
  if (ticket.storage_id) return Response.json({ storageId: ticket.storage_id }, { headers });
  if (!request.body || Number(request.headers.get("Content-Length")) > maxUpload) return new Response(null, { status: 413, headers });
  const reader = request.body.getReader();
  const chunks: ArrayBuffer[] = [];
  let size = 0;
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.length;
    if (size > maxUpload) {
      await reader.cancel();
      return new Response(null, { status: 413, headers });
    }
    chunks.push(Uint8Array.from(chunk.value).buffer);
  }
  if (!size) return new Response(null, { status: 400, headers });
  let stored: Id<"_storage"> | undefined;
  try {
    stored = await ctx.storage.store(new Blob(chunks, { type: request.headers.get("Content-Type") ?? "application/octet-stream" }));
    const storageId = await ctx.runMutation(internal.workspaceFiles.finishUpload, { token, storageId: stored });
    if (stored !== storageId) await ctx.storage.delete(stored);
    return Response.json({ storageId }, { headers });
  } catch {
    // The mutation may have committed before its response was lost.
    const saved = await ctx.runQuery(internal.workspaceFiles.getTicket, { token });
    if (stored && saved?.storage_id !== stored) await ctx.storage.delete(stored);
    return saved?.storage_id ? Response.json({ storageId: saved.storage_id }, { headers }) : new Response(null, { status: 409, headers });
  }
});
