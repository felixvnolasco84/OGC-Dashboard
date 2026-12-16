import { v } from "convex/values";
import { internal } from "./_generated/api";
import { action, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import {
  canCreateWorkspace, findWorkspace, findWorkspaceUser, organizationClaim, requireWorkspace,
  workspaceCreationEnabled, workspaceModeEnabled,
} from "./workspaceContext";
import { clerkRequest, ClerkRequestError, hasClerkMembership } from "./workspaceClerk";
import { canUserAccessDesarrollo, hasAdminAccess, hasGlobalAdminAccess } from "./permissions";

const normalizedEmail = (email: string) => email.trim().toLowerCase();
const organizationSlug = (name: string) => name.normalize("NFD").replace(/\p{M}/gu, "")
  .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40).replace(/-$/, "");

export const session = query({
  args: {},
  handler: async ctx => {
    const identity = await ctx.auth.getUserIdentity();
    const enabled = workspaceModeEnabled();
    const clerkOrganizationId = organizationClaim(identity);
    if (!enabled || !identity) return { enabled, canCreate: false, active: null, accessible: false };
    const active = clerkOrganizationId ? await findWorkspace(ctx.db, clerkOrganizationId) : null;
    const workspaceId = active?.legacy ? undefined : clerkOrganizationId;
    const user = active?.status === "active" ? await findWorkspaceUser(ctx.db, identity.subject, workspaceId) : null;
    return {
      enabled, canCreate: workspaceCreationEnabled() && canCreateWorkspace(identity),
      active: active?.status !== "active" ? null : { name: active.name, clerkOrganizationId: active.clerk_org_id!, workspaceId: workspaceId ?? null },
      accessible: !!user && user.invitation_status !== "pending" && user.invitation_status !== "revoked",
    };
  },
});

export const assertActive = internalQuery({ args: {}, handler: async ctx => { await requireWorkspace(ctx); return null; } });

export const legacyForConnector = internalQuery({
  args: {},
  handler: async ctx => {
    const workspace = await ctx.db.query("workspaces").withIndex("by_legacy", q => q.eq("legacy", true)).unique();
    return workspace?.status === "active" ? workspace.clerk_org_id ?? null : null;
  },
});

export const available = query({
  args: { organizations: v.array(v.string()) },
  handler: async (ctx, { organizations }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!workspaceModeEnabled() || !identity || organizations.length > 200) return [];
    const matches = await Promise.all([...new Set(organizations)].map(async orgId => {
      const workspace = await findWorkspace(ctx.db, orgId);
      if (workspace?.status !== "active") return null;
      const user = await findWorkspaceUser(ctx.db, identity.subject, workspace.legacy ? undefined : orgId);
      if (user && user.invitation_status !== "pending" && user.invitation_status !== "revoked") {
        return { id: orgId, name: workspace.name };
      }
      if (!identity.email || identity.emailVerified !== true) return null;
      const invitation = await ctx.db.query("workspace_invitations").withIndex("by_workspace_email", q =>
        q.eq("workspace_id", orgId).eq("email", normalizedEmail(identity.email!)),
      ).unique();
      return invitation ? { id: orgId, name: workspace.name } : null;
    }));
    return matches.filter(company => company !== null);
  },
});

export const companyForProject = query({
  args: { projectId: v.string(), sales: v.boolean() },
  handler: async (ctx, { projectId, sales }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!workspaceModeEnabled() || !identity) return null;
    const constructionKey = !sales ? ctx.db.normalizeId("desarrollos", projectId) : null;
    const projectKey = sales ? ctx.db.normalizeId("sales_projects", projectId) : constructionKey;
    const project = projectKey && await ctx.db.get(projectKey);
    if (!project) return null;
    const company = project.workspace_id ? await findWorkspace(ctx.db, project.workspace_id)
      : await ctx.db.query("workspaces").withIndex("by_legacy", q => q.eq("legacy", true)).unique();
    if (company?.status !== "active") return null;
    const user = await findWorkspaceUser(ctx.db, identity.subject, project.workspace_id);
    if (!user || user.invitation_status === "pending" || user.invitation_status === "revoked") return null;
    const allowed = constructionKey
      ? canUserAccessDesarrollo(user, { ...project, _id: constructionKey })
      : hasAdminAccess(user) ? hasGlobalAdminAccess(user) || user.organization_id === project.organization_id
        : user.allowed_sales_projects?.some(id => id === projectKey);
    return allowed ? company.clerk_org_id ?? null : null;
  },
});

export const setMcpEnabled = mutation({
  args: { enabled: v.boolean() },
  handler: async (ctx, { enabled }) => {
    const { workspace, user } = await requireWorkspace(ctx);
    if (workspace.legacy || user.role !== "admin") throw new Error("Se requiere acceso de administrador de esta empresa.");
    await ctx.db.patch(workspace._id, { mcp_enabled: enabled });
  },
});

export const configureWhatsAppSender = internalMutation({
  args: { orgId: v.string(), senderId: v.string() },
  handler: async (ctx, { orgId, senderId }) => {
    const workspace = await findWorkspace(ctx.db, orgId);
    if (!workspace || workspace.legacy || workspace.status !== "active" || !/^\d+$/.test(senderId) || senderId === process.env.WHATSAPP_SENDER_ID) {
      throw new Error("Verifica la empresa y el identificador de emisor de WhatsApp.");
    }
    const existing = await ctx.db.query("workspace_channels").withIndex("by_whatsapp_sender", q => q.eq("whatsapp_sender_id", senderId)).unique();
    if (existing && existing.workspace_id !== orgId) throw new Error("El emisor ya pertenece a otra empresa.");
    const prior = await ctx.db.query("workspace_channels").withIndex("by_workspace", q => q.eq("workspace_id", orgId)).unique();
    if (prior) await ctx.db.patch(prior._id, { whatsapp_sender_id: senderId });
    else await ctx.db.insert("workspace_channels", { workspace_id: orgId, whatsapp_sender_id: senderId });
  },
});

export const reserve = internalMutation({
  args: { name: v.string(), requestId: v.string() },
  handler: async (ctx, { name, requestId }): Promise<Doc<"workspaces">> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity || !workspaceCreationEnabled() || !canCreateWorkspace(identity)) {
      throw new Error("Tu cuenta no tiene permiso para crear empresas.");
    }
    const existing = await ctx.db.query("workspaces").withIndex("by_creator_request", q =>
      q.eq("creator_clerk_id", identity.subject).eq("request_id", requestId),
    ).unique();
    if (existing) {
      if (existing.name !== name) throw new Error("El intento ya está asociado a otro nombre.");
      return existing;
    }
    const slug = `${organizationSlug(name) || "empresa"}-${requestId}`;
    const id = await ctx.db.insert("workspaces", {
      name, slug, creator_clerk_id: identity.subject, request_id: requestId, legacy: false, status: "provisioning",
    });
    return (await ctx.db.get(id))!;
  },
});

export const finishProvisioning = internalMutation({
  args: { workspace: v.id("workspaces"), clerkOrg: v.string() },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    const workspace = await ctx.db.get(args.workspace);
    if (!identity || !canCreateWorkspace(identity) || !workspace || workspace.creator_clerk_id !== identity.subject || workspace.status === "disabled") {
      throw new Error("Alta de empresa inválida.");
    }
    if (workspace.status === "active") {
      if (workspace.clerk_org_id !== args.clerkOrg) throw new Error("La empresa ya tiene una organización asignada.");
      return;
    }
    if (await findWorkspace(ctx.db, args.clerkOrg)) throw new Error("La organización ya está registrada.");
    await ctx.db.insert("users", {
      workspace_id: args.clerkOrg, organization_id: args.clerkOrg, clerkId: identity.subject,
      email: normalizedEmail(identity.email!), name: identity.name || identity.email!,
      role: "admin", allowed_desarrollos: [], allowed_sales_projects: [], invitation_status: "accepted", created_at: Date.now(),
    });
    await ctx.db.patch(workspace._id, { clerk_org_id: args.clerkOrg, status: "active" });
  },
});

type ClerkOrganization = { id: string; private_metadata?: { ogc_workspace?: string } };

export const create = action({
  args: { name: v.string(), requestId: v.string() },
  handler: async (ctx, args): Promise<{ clerkOrganizationId: string }> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity || !workspaceCreationEnabled() || !canCreateWorkspace(identity)) throw new Error("Tu cuenta no tiene permiso para crear empresas.");
    const name = args.name.trim();
    if (!name || name.length > 100 || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(args.requestId)) {
      throw new Error("Escribe un nombre válido para la empresa.");
    }
    const workspace = await ctx.runMutation(internal.workspaces.reserve, { name, requestId: args.requestId.toLowerCase() });
    if (workspace.status === "active" && workspace.clerk_org_id) return { clerkOrganizationId: workspace.clerk_org_id };
    if (workspace.status !== "provisioning") throw new Error("El alta de esta empresa está deshabilitada.");
    let organization: ClerkOrganization;
    try {
      organization = await clerkRequest<ClerkOrganization>("/organizations", "POST", {
        name, slug: workspace.slug, created_by: identity.subject,
        private_metadata: { ogc_workspace: workspace._id },
      });
    } catch (error) {
      if (error instanceof ClerkRequestError && ![409, 422].includes(error.status)) throw error;
      organization = await clerkRequest<ClerkOrganization>(`/organizations/${encodeURIComponent(workspace.slug)}`);
      if (organization.private_metadata?.ogc_workspace !== workspace._id) throw error;
    }
    await ctx.runMutation(internal.workspaces.finishProvisioning, { workspace: workspace._id, clerkOrg: organization.id });
    return { clerkOrganizationId: organization.id };
  },
});

export const claim = action({
  args: {},
  handler: async (ctx): Promise<boolean> => {
    const identity = await ctx.auth.getUserIdentity();
    const orgId = organizationClaim(identity);
    if (!workspaceModeEnabled() || !identity || !orgId || !identity.email || identity.emailVerified !== true) return false;
    if (!await hasClerkMembership(orgId, identity.subject)) return false;
    return await ctx.runMutation(internal.workspaces.claimVerified, {});
  },
});

export const claimVerified = internalMutation({
  args: {},
  handler: async ctx => {
    const identity = await ctx.auth.getUserIdentity();
    const orgId = organizationClaim(identity);
    if (!identity || !orgId || !identity.email || identity.emailVerified !== true) return false;
    const workspace = await findWorkspace(ctx.db, orgId);
    if (workspace?.status !== "active") return false;
    const workspaceId = workspace.legacy ? undefined : orgId;
    const existing = await findWorkspaceUser(ctx.db, identity.subject, workspaceId);
    if (existing && existing.invitation_status !== "pending" && existing.invitation_status !== "revoked") return true;
    const email = normalizedEmail(identity.email);
    const invitation = await ctx.db.query("workspace_invitations").withIndex("by_workspace_email", q =>
      q.eq("workspace_id", orgId).eq("email", email),
    ).unique();
    const target = invitation ? await ctx.db.get(invitation.user_id) : null;
    if (!target || target.workspace_id !== workspaceId || target.email !== email || target.invitation_status !== "pending") return false;
    if (existing && existing._id !== target._id) throw new Error("La invitación requiere revisión de usuarios.");
    await ctx.db.patch(target._id, { clerkId: identity.subject, invitation_status: "accepted", last_login: Date.now() });
    if (invitation) await ctx.db.delete(invitation._id);
    return true;
  },
});

export const reserveInvitation = internalMutation({
  args: { email: v.string(), name: v.string(), role: v.string(), allowed_desarrollos: v.array(v.id("desarrollos")) },
  handler: async (ctx, args) => {
    const { user, workspaceId, workspace } = await requireWorkspace(ctx);
    if (user.role !== "admin" || !workspace.clerk_org_id) throw new Error("Se requiere acceso de administrador.");
    const email = normalizedEmail(args.email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !["admin", "user", "viewer", "contratista", "finance", "almacenista"].includes(args.role)) {
      throw new Error("Correo o rol inválido.");
    }
    for (const id of args.allowed_desarrollos) {
      const project = await ctx.db.get(id);
      if (!project || project.workspace_id !== workspaceId || (workspaceId && project.organization_id !== workspaceId)) {
        throw new Error("Uno de los proyectos pertenece a otra empresa.");
      }
    }
    const existing = (await ctx.db.query("users").withIndex("by_email", q => q.eq("email", email)).collect())
      .find(candidate => candidate.workspace_id === workspaceId);
    if (existing && existing.invitation_status !== "pending" && existing.invitation_status !== "revoked") {
      throw new Error("El usuario ya pertenece a esta empresa. Edita sus permisos desde Usuarios.");
    }
    const membership = {
      email, name: args.name.trim() || email, role: args.role, workspace_id: workspaceId,
      organization_id: workspaceId ?? user.organization_id, allowed_desarrollos: args.allowed_desarrollos,
      allowed_sales_projects: [], invitation_status: "pending", invited_at: Date.now(), invited_by: user._id,
    };
    const userId = existing?._id ?? await ctx.db.insert("users", {
      ...membership, clerkId: `pending:${email}`, created_at: Date.now(),
    });
    if (existing) await ctx.db.patch(userId, membership);
    const prior = await ctx.db.query("workspace_invitations").withIndex("by_workspace_email", q =>
      q.eq("workspace_id", workspace.clerk_org_id!).eq("email", email),
    ).unique();
    const invitationId = prior?._id ?? await ctx.db.insert("workspace_invitations", {
      workspace_id: workspace.clerk_org_id, email, user_id: userId,
    });
    return { clerkOrg: workspace.clerk_org_id, invitationId, pendingClerkId: prior?.clerk_invitation_id, knownClerkId: existing?.clerkId };
  },
});

export const recordInvitation = internalMutation({
  args: { id: v.id("workspace_invitations"), clerkInvitation: v.string(), url: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { workspace } = await requireWorkspace(ctx);
    const invitation = await ctx.db.get(args.id);
    if (!invitation || invitation.workspace_id !== workspace.clerk_org_id) return;
    await ctx.db.patch(invitation._id, { clerk_invitation_id: args.clerkInvitation });
    await ctx.db.patch(invitation.user_id, { invitation_url: args.url });
  },
});

export const revokeFromClerk = internalMutation({
  args: { orgId: v.string(), clerkId: v.optional(v.string()) },
  handler: async (ctx, { orgId, clerkId }) => {
    const workspace = await findWorkspace(ctx.db, orgId);
    if (!workspace) return;
    if (!clerkId) {
      await ctx.db.patch(workspace._id, { status: "disabled" });
      return;
    }
    const user = await findWorkspaceUser(ctx.db, clerkId, workspace.legacy ? undefined : orgId);
    if (user) await ctx.db.patch(user._id, { invitation_status: "revoked" });
  },
});
