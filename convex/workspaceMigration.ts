import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { clerkRequest, ClerkRequestError, hasClerkMembership } from "./workspaceClerk";
import { findWorkspace, findWorkspaceUser } from "./workspaceContext";

const legacyIdentityArgs = { recordId: v.id("users"), clerkId: v.string() };

export const getLegacyAccount = internalQuery({
  args: { recordId: v.id("users") },
  handler: async (ctx, { recordId }) => {
    const row = await ctx.db.get(recordId);
    if (!row || row.workspace_id || row.invitation_status === "revoked") throw new Error("Registro histórico fuera del ámbito de OGC.");
    return { email: row.email.trim().toLowerCase(), clerkId: row.clerkId, lastLogin: row.last_login };
  },
});

export const reconcileLegacyAccount = internalAction({
  args: legacyIdentityArgs,
  handler: async (ctx, args): Promise<true> => {
    if (!/^user_[a-zA-Z0-9]+$/.test(args.clerkId)) throw new Error("La identidad nueva debe ser un usuario de Clerk.");
    const original = await ctx.runQuery(internal.workspaceMigration.getLegacyAccount, { recordId: args.recordId });
    const verified = await clerkRequest<{
      id: string;
      primary_email_address_id: string;
      email_addresses: { id: string; email_address: string; verification?: { status?: string } }[];
      last_sign_in_at?: number;
      last_active_at?: number;
    }>(`/users/${encodeURIComponent(args.clerkId)}`);
    const email = verified.email_addresses.find(address => address.id === verified.primary_email_address_id);
    if (verified.id !== args.clerkId || email?.verification?.status !== "verified" ||
      email.email_address.trim().toLowerCase() !== original.email || !(original.lastLogin || verified.last_sign_in_at || verified.last_active_at)) {
      throw new Error("No se pudo comprobar el correo principal y el acceso previo de este registro.");
    }
    if (original.clerkId !== args.clerkId && original.clerkId.startsWith("user_")) {
      try {
        await clerkRequest(`/users/${encodeURIComponent(original.clerkId)}`);
        throw new Error("La identidad histórica todavía existe en Clerk y requiere revisión.");
      } catch (error) {
        if (!(error instanceof ClerkRequestError && error.status === 404)) throw error;
      }
    }
    await ctx.runMutation(internal.workspaceMigration.linkVerifiedLegacyAccount, { ...args, expectedClerkId: original.clerkId, expectedEmail: original.email });
    return true;
  },
});

export const linkVerifiedLegacyAccount = internalMutation({
  args: { ...legacyIdentityArgs, expectedClerkId: v.string(), expectedEmail: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.recordId);
    if (!row || row.workspace_id || row.invitation_status === "revoked" || row.email.trim().toLowerCase() !== args.expectedEmail ||
      (row.clerkId !== args.expectedClerkId && row.clerkId !== args.clerkId)) throw new Error("El registro histórico cambió durante la revisión.");
    const linked = await findWorkspaceUser(ctx.db, args.clerkId);
    const sameEmail = await ctx.db.query("users").withIndex("by_email", q => q.eq("email", row.email)).take(2);
    if ((linked && linked._id !== row._id) || sameEmail.filter(user => !user.workspace_id).some(user => user._id !== row._id)) {
      throw new Error("La cuenta o el correo ya están asociados con otro registro histórico.");
    }
    await ctx.db.patch(row._id, { clerkId: args.clerkId, invitation_status: "accepted" });
  },
});

export const registerLegacy = internalMutation({
  args: { clerkOrg: v.string() },
  handler: async (ctx, { clerkOrg }) => {
    if (!/^org_[a-zA-Z0-9]+$/.test(clerkOrg)) throw new Error("Indica el ID de la organización OGC en Clerk.");
    const legacy = await ctx.db.query("workspaces").withIndex("by_legacy", q => q.eq("legacy", true)).unique();
    if (legacy) {
      if (legacy.clerk_org_id !== clerkOrg) throw new Error("OGC ya está vinculada a otra organización.");
      return legacy._id;
    }
    if (await findWorkspace(ctx.db, clerkOrg)) throw new Error("La organización ya está registrada.");
    return await ctx.db.insert("workspaces", { name: "OGC", slug: "ogc", legacy: true, status: "provisioning", clerk_org_id: clerkOrg });
  },
});

export const listLegacyUsers = internalQuery({
  args: { cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { cursor }) => {
    const legacy = await ctx.db.query("workspaces").withIndex("by_legacy", q => q.eq("legacy", true)).unique();
    if (!legacy?.clerk_org_id) throw new Error("Primero registra la organización OGC.");
    const page = await ctx.db.query("users").withIndex("by_workspace", q => q.eq("workspace_id", undefined)).paginate({ cursor, numItems: 20 });
    const users = await Promise.all(page.page.map(async user => {
      if (user.invitation_status === "revoked") return { id: user._id, clerkId: user.clerkId, state: "revoked" } as const;
      const duplicate = (await ctx.db.query("users").withIndex("by_workspace_clerk", q =>
        q.eq("workspace_id", undefined).eq("clerkId", user.clerkId),
      ).take(2)).length > 1;
      const pending = user.invitation_status === "pending" || user.clerkId.startsWith("pending:");
      const review = duplicate || (!pending && !/^user_[a-zA-Z0-9]+$/.test(user.clerkId));
      return { id: user._id, clerkId: user.clerkId, state: review ? "review" : pending ? "pending" : "active" } as const;
    }));
    return { ...page, page: users, orgId: legacy.clerk_org_id };
  },
});

export const syncLegacyMembershipPage = internalAction({
  args: { cursor: v.union(v.string(), v.null()), apply: v.optional(v.boolean()) },
  handler: async (ctx, args): Promise<{ isDone: boolean; continueCursor: string; linked: string[]; review: string[]; pending: string[] }> => {
    const page: { page: { id: string; clerkId: string; state: "review" | "pending" | "active" | "revoked" }[]; orgId: string; isDone: boolean; continueCursor: string } =
      await ctx.runQuery(internal.workspaceMigration.listLegacyUsers, { cursor: args.cursor });
    const linked: string[] = [], review: string[] = [], pending: string[] = [];
    for (const user of page.page) {
      if (user.state === "revoked") continue;
      if (user.state === "review") { review.push(user.id); continue; }
      if (user.state === "pending") { pending.push(user.id); continue; }
      let linkedInClerk = await hasClerkMembership(page.orgId, user.clerkId);
      if (!linkedInClerk && args.apply) {
        try {
          await clerkRequest(`/organizations/${encodeURIComponent(page.orgId)}/memberships`, "POST", { user_id: user.clerkId, role: "org:member" });
          linkedInClerk = true;
        } catch {
          linkedInClerk = await hasClerkMembership(page.orgId, user.clerkId);
        }
      }
      (linkedInClerk ? linked : review).push(user.id);
    }
    return { isDone: page.isDone, continueCursor: page.continueCursor, linked, pending, review };
  },
});

export const auditLegacyProjects = internalQuery({
  args: { cursor: v.union(v.string(), v.null()), sales: v.boolean() },
  handler: async (ctx, args) => {
    const page = await ctx.db.query(args.sales ? "sales_projects" : "desarrollos")
      .withIndex("by_workspace", q => q.eq("workspace_id", undefined)).paginate({ cursor: args.cursor, numItems: 100 });
    return { isDone: page.isDone, continueCursor: page.continueCursor, projects: page.page.map(project => ({
      id: project._id, scope: project.organization_id ?? null,
    })) };
  },
});

export const activateLegacy = internalMutation({
  args: { clerkOrg: v.string() },
  handler: async (ctx, { clerkOrg }): Promise<Doc<"workspaces">["_id"]> => {
    const legacy = await findWorkspace(ctx.db, clerkOrg);
    if (!legacy?.legacy || legacy.status === "disabled") throw new Error("Organización OGC inválida.");
    await ctx.db.patch(legacy._id, { status: "active" });
    return legacy._id;
  },
});
