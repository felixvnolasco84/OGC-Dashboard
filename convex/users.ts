import { action, mutation, query } from "./workspaceServer";
import { api, internal } from "./_generated/api";
import { clerkRequest, hasClerkMembership } from "./workspaceClerk";
import { organizationClaim, workspaceModeEnabled } from "./workspaceContext";
import { Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { internalMutation } from "./functions";
import { v } from "convex/values";
import {
  getScopedOrganizationId,
  hasAdminAccess,
  hasGlobalAdminAccess,
  isSuperAdminEmail,
  withComputedPermissions,
} from "./permissions";

const TEMPLATE_DOWNLOAD_URL = "https://drive.google.com/drive/folders/1uzn_nHnoryv2M_syMDVjPqWabc-SyzQK?usp=sharing";
const convexApi = api as any;
const DEFAULT_PROJECT_SECTION_BY_ROLE: Record<string, string> = {
  contratista: "tareas",
  finance: "requisiciones",
  almacenista: "requisiciones",
};

// Get or create user from Clerk
export const getCurrentUser = query({
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      return null;
    }

    // Check if user exists
    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .first();
    
    return user ? withComputedPermissions(user) : null;
  },
});

// Store/update user in database when they first log in
export const storeUser = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new Error("Not authenticated");
    }

    const email = identity.email ?? "";
    const name = identity.name ?? "";

    // Check if user already exists
    const existingUser = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .first();

    if (existingUser) {
      const isSuperAdmin = !existingUser.workspace_id && isSuperAdminEmail(existingUser.email || email);
      // Update last login
      await ctx.db.patch(existingUser._id, {
        ...(isSuperAdmin ? { role: "admin" } : {}),
        last_login: Date.now(),
      });
      return existingUser._id;
    }

    // If an admin invited the email before Clerk had a user id, claim that
    // pending record instead of creating a duplicate permissions row.
    const pendingUser = email
      ? (await ctx.db
        .query("users")
        .withIndex("by_email", (q) => q.eq("email", email))
        .collect()).find((candidate) => candidate.invitation_status === "pending") ?? null
      : null;

    if (pendingUser) {
      const isSuperAdmin = isSuperAdminEmail(pendingUser.email || email);
      await ctx.db.patch(pendingUser._id, {
        clerkId: identity.subject,
        name: pendingUser.name || name,
        ...(isSuperAdmin ? { role: "admin" } : {}),
        invitation_status: "accepted",
        last_login: Date.now(),
      });
      return pendingUser._id;
    }

    // Create new user with default role and no project access
    const userId = await ctx.db.insert("users", {
      clerkId: identity.subject,
      email,
      name,
      role: isSuperAdminEmail(email) ? "admin" : "viewer", // Default role
      allowed_desarrollos: [], // No cost projects access by default
      allowed_sales_projects: [], // No sales projects access by default
      created_at: Date.now(),
      last_login: Date.now(),
    });

    return userId;
  },
});

export const createOrUpdateInvitedUser = mutation({
  args: {
    email: v.string(),
    name: v.string(),
    role: v.string(),
    allowed_desarrollos: v.array(v.id("desarrollos")),
    invitation_url: v.string(),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new Error("Not authenticated");
    }

    const currentUser = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .first();

    if (!currentUser || !hasAdminAccess(currentUser)) {
      throw new Error("Unauthorized: Admin access required");
    }

    if (workspaceModeEnabled()) throw new Error("Usa la invitación de la empresa activa.");

    const normalizedEmail = args.email.trim().toLowerCase();
    const existingUser = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", normalizedEmail))
      .first();

    const scopedOrganizationId = getScopedOrganizationId(currentUser);
    const organizationId = args.role === "admin"
      ? scopedOrganizationId || `org:${normalizedEmail}`
      : scopedOrganizationId;

    await assertDesarrollosInAdminScope(ctx, currentUser, args.allowed_desarrollos);

    const data = {
      email: normalizedEmail,
      name: args.name.trim() || normalizedEmail,
      role: args.role,
      organization_id: organizationId,
      allowed_desarrollos: args.allowed_desarrollos,
      allowed_sales_projects: [] as [],
      invitation_status: "pending",
      invited_at: Date.now(),
      invitation_url: args.invitation_url,
      invited_by: currentUser._id,
    };

    if (existingUser) {
      await ctx.db.patch(existingUser._id, data);
      return existingUser._id;
    }

    return await ctx.db.insert("users", {
      clerkId: `pending:${normalizedEmail}`,
      ...data,
      created_at: Date.now(),
    });
  },
});

export const createTemporaryViewerUser = internalMutation({
  args: {
    email: v.string(),
    name: v.optional(v.string()),
    desarrolloId: v.id("desarrollos"),
  },
  handler: async (ctx, args) => {
    const desarrollo = await ctx.db.get(args.desarrolloId);
    if (!desarrollo) {
      throw new Error("Proyecto no encontrado");
    }

    const normalizedEmail = args.email.trim().toLowerCase();
    if (!normalizedEmail) {
      throw new Error("Email requerido");
    }

    const existingUser = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", normalizedEmail))
      .first();

    const name = args.name?.trim() || existingUser?.name || normalizedEmail;
    const directViewerData = {
      email: normalizedEmail,
      name,
      role: "viewer",
      organization_id: desarrollo.organization_id || existingUser?.organization_id,
      allowed_desarrollos: [args.desarrolloId],
      allowed_sales_projects: [] as Id<"sales_projects">[],
      invitation_status: existingUser?.clerkId && !existingUser.clerkId.startsWith("pending:")
        ? "accepted"
        : "pending",
    };

    if (existingUser) {
      await ctx.db.patch(existingUser._id, directViewerData);
      return { success: true, userId: existingUser._id, created: false };
    }

    const userId = await ctx.db.insert("users", {
      clerkId: `pending:${normalizedEmail}`,
      ...directViewerData,
      created_at: Date.now(),
    });

    return { success: true, userId, created: true };
  },
});

export const validateInviteDesarrollos = query({
  args: {
    role: v.string(),
    allowed_desarrollos: v.array(v.id("desarrollos")),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new Error("Not authenticated");
    }

    const currentUser = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .first();

    if (!currentUser || !hasAdminAccess(currentUser)) {
      throw new Error("Unauthorized: Admin access required");
    }

    if (args.role !== "admin" && args.allowed_desarrollos.length === 0) {
      throw new Error("Selecciona al menos un proyecto");
    }

    await assertDesarrollosInAdminScope(ctx, currentUser, args.allowed_desarrollos);

    return { success: true };
  },
});

export const inviteUser = action({
  args: {
    email: v.string(),
    name: v.string(),
    role: v.string(),
    allowed_desarrollos: v.array(v.id("desarrollos")),
  },
  handler: async (ctx, args): Promise<{ success: boolean; emailId?: string; invitationUrl?: string }> => {
    const currentUser = await ctx.runQuery(api.users.getCurrentUser);
    if (!currentUser || !hasAdminAccess(currentUser)) {
      throw new Error("Unauthorized: Admin access required");
    }

    if (workspaceModeEnabled()) {
      await ctx.runQuery(convexApi.users.validateInviteDesarrollos, { role: args.role, allowed_desarrollos: args.allowed_desarrollos });
      const appUrl = (process.env.APP_URL || process.env.SITE_URL || "").replace(/\/$/, "");
      if (!appUrl) throw new Error("Falta configurar la dirección de OGC.");
      const reservation = await ctx.runMutation(internal.workspaces.reserveInvitation, args);
      const path = `/organizations/${encodeURIComponent(reservation.clerkOrg)}/invitations`;
      if (reservation.knownClerkId && !reservation.knownClerkId.startsWith("pending:") &&
        await hasClerkMembership(reservation.clerkOrg, reservation.knownClerkId)) {
        return { success: true, invitationUrl: `${appUrl}/proyectos?empresa=${reservation.clerkOrg}` };
      }
      if (reservation.pendingClerkId) {
        const prior = await clerkRequest<{ url?: string; status: string }>(`${path}/${encodeURIComponent(reservation.pendingClerkId)}`);
        if (prior.status === "pending") return { success: true, invitationUrl: prior.url };
      }
      const landing = getInvitationRedirectPath(args.role, args.allowed_desarrollos);
      const redirect = new URL(landing, appUrl);
      redirect.searchParams.set("empresa", reservation.clerkOrg);
      const invitation = await clerkRequest<{ id: string; url?: string }>(path, "POST", {
        email_address: args.email.trim().toLowerCase(), role: "org:member",
        redirect_url: buildAcceptInvitationUrl(appUrl, `${redirect.pathname}${redirect.search}`),
      });
      await ctx.runMutation(internal.workspaces.recordInvitation, { id: reservation.invitationId, clerkInvitation: invitation.id, url: invitation.url });
      return { success: true, invitationUrl: invitation.url };
    }

    const clerkSecretKey = process.env.CLERK_SECRET_KEY;
    const resendApiKey = process.env.RESEND_API_KEY;
    const resendFromEmail = process.env.RESEND_FROM_EMAIL;
    const appUrl = (process.env.APP_URL || process.env.SITE_URL || "").replace(/\/$/, "");

    if (!clerkSecretKey) {
      throw new Error("Missing CLERK_SECRET_KEY Convex environment variable");
    }
    if (!resendApiKey || !resendFromEmail) {
      throw new Error("Missing RESEND_API_KEY or RESEND_FROM_EMAIL Convex environment variable");
    }
    if (!appUrl) {
      throw new Error("Missing APP_URL Convex environment variable");
    }

    const normalizedEmail = args.email.trim().toLowerCase();
    const finalRedirectPath = getInvitationRedirectPath(args.role, args.allowed_desarrollos);
    const redirectUrl = buildAcceptInvitationUrl(appUrl, finalRedirectPath);

    await ctx.runQuery(convexApi.users.validateInviteDesarrollos, {
      role: args.role,
      allowed_desarrollos: args.allowed_desarrollos,
    });

    const invitationResponse = await fetch("https://api.clerk.com/v1/invitations", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${clerkSecretKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email_address: normalizedEmail,
        redirect_url: redirectUrl,
        notify: false,
        ignore_existing: true,
        public_metadata: {
          role: args.role,
          allowed_desarrollos: args.allowed_desarrollos,
        },
      }),
    });

    const invitation = await invitationResponse.json();
    if (!invitationResponse.ok) {
      throw new Error(invitation?.errors?.[0]?.message || "Unable to create Clerk invitation");
    }

    const invitationUrl = invitation.url || redirectUrl;
    await ctx.runMutation(api.users.createOrUpdateInvitedUser, {
      email: normalizedEmail,
      name: args.name,
      role: args.role,
      allowed_desarrollos: args.allowed_desarrollos,
      invitation_url: invitationUrl,
    });

    const html = args.role === "almacenista" ? renderWelcomeAlmacenistaEmail({
      name: args.name || normalizedEmail,
      loginUrl: invitationUrl,
      projectCount: args.allowed_desarrollos.length,
    }) : args.role === "viewer" ? renderWelcomeViewerEmail({
      name: args.name || normalizedEmail,
      loginUrl: invitationUrl,
      projectCount: args.allowed_desarrollos.length,
    }) : renderWelcomeAdminEmail({
      name: args.name || normalizedEmail,
      loginUrl: invitationUrl,
    });

    const emailResponse = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: resendFromEmail,
        to: [normalizedEmail],
        subject: "Bienvenido a OGC Dashboard",
        html,
      }),
    });

    const emailResult = await emailResponse.json();
    if (!emailResponse.ok) {
      throw new Error(emailResult?.message || "Unable to send welcome email");
    }

    return {
      success: true,
      emailId: emailResult.id,
      invitationUrl,
    };
  },
});

// Get all users (admin only)
export const getAllUsers = query({
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new Error("Not authenticated");
    }

    // Check if current user is admin
    const currentUser = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .first();

    if (!currentUser || !hasAdminAccess(currentUser)) {
      throw new Error("Unauthorized: Admin access required");
    }

    if (hasGlobalAdminAccess(currentUser)) {
      return await ctx.db.query("users").collect();
    }

    return await ctx.db
      .query("users")
      .withIndex("by_organization", (q) => q.eq("organization_id", currentUser.organization_id))
      .collect();
  },
});

// Update user permissions (admin only)
export const updateUserPermissions = mutation({
  args: {
    userId: v.id("users"),
    role: v.optional(v.string()),
    allowed_desarrollos: v.optional(v.array(v.id("desarrollos"))),
    allowed_sales_projects: v.optional(v.array(v.id("sales_projects"))),
    can_upload_control_documents: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new Error("Not authenticated");
    }

    // Check if current user is admin
    const currentUser = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .first();

    if (!currentUser || !hasAdminAccess(currentUser)) {
      throw new Error("Unauthorized: Admin access required");
    }

    const targetUser = await ctx.db.get(args.userId);
    if (!targetUser) {
      throw new Error("Usuario no encontrado");
    }

    if (
      !hasGlobalAdminAccess(currentUser) &&
      currentUser.organization_id &&
      targetUser.organization_id !== currentUser.organization_id
    ) {
      throw new Error("Unauthorized: User belongs to another organization");
    }

    if (args.allowed_desarrollos !== undefined) {
      await assertDesarrollosInAdminScope(ctx, currentUser, args.allowed_desarrollos);
    }

    if (args.allowed_sales_projects !== undefined) {
      await assertSalesProjectsInAdminScope(ctx, currentUser, args.allowed_sales_projects);
    }

    // Build update object with only provided fields
    const role = args.role ?? targetUser.role;
    const updateData: {
      role?: string;
      organization_id?: string;
      allowed_desarrollos?: typeof args.allowed_desarrollos;
      allowed_sales_projects?: typeof args.allowed_sales_projects;
      can_upload_control_documents?: boolean;
    } = {};
    if (args.role !== undefined) {
      updateData.role = args.role;
    }

    const scopedOrganizationId = getScopedOrganizationId(currentUser);
    if (role === "admin" && !targetUser.organization_id) {
      updateData.organization_id = scopedOrganizationId || `org:${targetUser.email}`;
    } else if (scopedOrganizationId && !targetUser.organization_id) {
      updateData.organization_id = scopedOrganizationId;
    }
    
    if (args.allowed_desarrollos !== undefined) {
      updateData.allowed_desarrollos = args.allowed_desarrollos;
    }
    
    if (args.allowed_sales_projects !== undefined) {
      updateData.allowed_sales_projects = args.allowed_sales_projects;
    }

    if (role !== "user" && role !== "viewer") {
      updateData.can_upload_control_documents = undefined;
    } else if (args.can_upload_control_documents !== undefined) {
      updateData.can_upload_control_documents = args.can_upload_control_documents;
    }

    await ctx.db.patch(args.userId, updateData);

    return { success: true };
  },
});

// Remove a user from the dashboard access list (admin only)
export const removeUser = mutation({
  args: {
    userId: v.id("users"),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new Error("Not authenticated");
    }

    const currentUser = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .first();

    if (!currentUser || !hasAdminAccess(currentUser)) {
      throw new Error("Unauthorized: Admin access required");
    }

    if (currentUser._id === args.userId) {
      throw new Error("No puedes quitar tu propio usuario");
    }

    const userToRemove = await ctx.db.get(args.userId);
    if (!userToRemove) {
      throw new Error("Usuario no encontrado");
    }

    if (
      !hasGlobalAdminAccess(currentUser) &&
      currentUser.organization_id &&
      userToRemove.organization_id !== currentUser.organization_id
    ) {
      throw new Error("Unauthorized: User belongs to another organization");
    }

    if (workspaceModeEnabled() && organizationClaim(identity)) {
      await ctx.db.patch(args.userId, { invitation_status: "revoked" });
    } else {
      await ctx.db.delete(args.userId);
    }

    return { success: true };
  },
});

// Diagnostic query to inspect a user's record by email (admin only).
// Use from the Convex dashboard or a temporary debug page to verify
// that a user has a valid `name`, `role`, and `allowed_desarrollos`
// array in the database.
export const getUserByEmail = query({
  args: {
    email: v.string(),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new Error("Not authenticated");
    }

    const currentUser = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .first();

    if (!currentUser || !hasAdminAccess(currentUser)) {
      throw new Error("Unauthorized: Admin access required");
    }

    const user = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", args.email))
      .first();

    if (!user) {
      return { found: false, diagnostics: { email: args.email } };
    }

    return {
      found: true,
      diagnostics: {
        _id: user._id,
        clerkId: user.clerkId,
        email: user.email,
        name: user.name,
        name_is_empty: !user.name || user.name.trim() === "",
        name_length: user.name?.length ?? 0,
        role: user.role,
        allowed_desarrollos_count: user.allowed_desarrollos?.length ?? 0,
        allowed_desarrollos: user.allowed_desarrollos,
        created_at: user.created_at,
        last_login: user.last_login,
      },
    };
  },
});

// Helper to check if user has access to a desarrollo
export const hasAccessToDesarrollo = query({
  args: {
    desarrolloId: v.id("desarrollos"),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      return false;
    }

    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .first();

    if (!user) {
      return false;
    }

    if (hasAdminAccess(user)) {
      if (hasGlobalAdminAccess(user)) {
        return true;
      }

      const desarrollo = await ctx.db.get(args.desarrolloId);
      return desarrollo?.organization_id === user.organization_id ||
        user.allowed_desarrollos.includes(args.desarrolloId);
    }

    // Check if desarrollo is in allowed list
    return user.allowed_desarrollos.includes(args.desarrolloId);
  },
});

// Helper to check if user has access to a sales project
export const hasAccessToSalesProject = query({
  args: {
    salesProyectoId: v.id("sales_projects"),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      return false;
    }

    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .first();

    if (!user) {
      return false;
    }

    if (hasAdminAccess(user)) {
      if (hasGlobalAdminAccess(user)) {
        return true;
      }

      const salesProject = await ctx.db.get(args.salesProyectoId);
      return salesProject?.organization_id === user.organization_id;
    }

    const allowedSales = user.allowed_sales_projects || [];

    // Check if sales project is in allowed list
    return allowedSales.includes(args.salesProyectoId);
  },
});

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

async function assertDesarrollosInAdminScope(
  ctx: MutationCtx | QueryCtx,
  currentUser: { role: string; email: string; organization_id?: string },
  desarrolloIds: Id<"desarrollos">[]
) {
  if (hasGlobalAdminAccess(currentUser)) {
    return;
  }

  for (const desarrolloId of desarrolloIds) {
    const desarrollo = await ctx.db.get(desarrolloId);
    if (!desarrollo || desarrollo.organization_id !== currentUser.organization_id) {
      throw new Error("Unauthorized: Project belongs to another organization");
    }
  }
}

function getInvitationRedirectPath(role: string, allowedDesarrollos: Id<"desarrollos">[]) {
  const firstProjectId = allowedDesarrollos[0];
  if (!firstProjectId) {
    return "/";
  }

  const section = DEFAULT_PROJECT_SECTION_BY_ROLE[role] || "presupuesto";
  return `/proyecto/${firstProjectId}/${section}`;
}

function renderWelcomeAlmacenistaEmail({ name, loginUrl, projectCount }: { name: string; loginUrl: string; projectCount: number }) {
  const safeName = escapeHtml(name);
  const safeUrl = escapeHtml(loginUrl);
  return `<!doctype html><html><head><meta charset="utf-8" /><title>Tu acceso a OGC Dashboard</title></head>
  <body style="font-family:Arial,Helvetica,sans-serif;color:#242424;line-height:1.5;padding:32px;">
    <h1>Tu acceso a OGC Dashboard ya está listo</h1>
    <p>Hola ${safeName}, tienes acceso a Requisiciones en ${projectCount} proyecto(s) asignado(s).</p>
    <p>Recibirás avisos cuando se confirme un pago y podrás agregar fotos de notas de remisión a las requisiciones pagadas.</p>
    <p><a href="${safeUrl}" style="color:#1D2436;font-weight:700;">Iniciar sesión y ver requisiciones</a></p>
    <p>Si el enlace no funciona, copia esta dirección: ${safeUrl}</p>
  </body></html>`;
}

function buildAcceptInvitationUrl(appUrl: string, redirectPath: string) {
  const url = new URL("/accept-invitation", appUrl);
  url.searchParams.set("redirect_url", redirectPath);
  return url.toString();
}

async function assertSalesProjectsInAdminScope(
  ctx: MutationCtx,
  currentUser: { role: string; email: string; organization_id?: string },
  salesProjectIds: Id<"sales_projects">[]
) {
  if (hasGlobalAdminAccess(currentUser)) {
    return;
  }

  for (const salesProjectId of salesProjectIds) {
    const salesProject = await ctx.db.get(salesProjectId);
    if (!salesProject || salesProject.organization_id !== currentUser.organization_id) {
      throw new Error("Unauthorized: Sales project belongs to another organization");
    }
  }
}

function renderWelcomeAdminEmail({
  name,
  loginUrl,
}: {
  name: string;
  loginUrl: string;
}) {
  const safeName = escapeHtml(name);
  const safeUrl = escapeHtml(loginUrl);
  const safeTemplateUrl = escapeHtml(TEMPLATE_DOWNLOAD_URL);
  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Tu acceso a OGC Dashboard ya está listo</title>
  </head>
  <body style="margin:0;background:#ffffff;font-family:Arial,Helvetica,sans-serif;color:#242424;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#ffffff;padding:56px 16px 40px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:660px;">
            <tr>
              <td style="padding:0 38px 70px;">
                <table role="presentation" cellspacing="0" cellpadding="0">
                  <tr>
                    <td style="padding-right:16px;vertical-align:middle;"><img src="https://www.ogc.mx/Logo.svg" alt="OGC" height="40" style="display:block;height:40px;width:auto;" /></td>
                    <td style="font-size:22px;line-height:1.2;font-weight:500;color:#242424;vertical-align:middle;">Build smarter. Spend better.</td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:0 38px;">
                <h1 style="margin:0 0 22px;font-size:31px;line-height:1.2;font-weight:500;color:#242424;letter-spacing:-.2px;">Tu acceso<br />ya está listo.</h1>
                <p style="margin:0 0 56px;color:#3f3f3f;font-size:18px;line-height:1.45;font-weight:400;">Hola ${safeName}, configuramos tu cuenta en la plataforma. Desde hoy puedes administrar los proyectos de tu organización: presupuesto, avance de obra, documentos y permisos de usuarios, todo en un solo lugar.</p>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 44px;">
                  <tr>
                    <td valign="top" width="36" style="color:#b7b7b7;font-size:18px;line-height:1.5;padding:0 0 32px;">01</td>
                    <td style="color:#3f3f3f;font-size:15px;line-height:1.55;padding:0 0 32px;"><strong style="color:#242424;font-weight:700;">Inicia sesión</strong> y crea o carga los proyectos de tu organización.</td>
                  </tr>
                  <tr>
                    <td valign="top" width="36" style="color:#b7b7b7;font-size:18px;line-height:1.5;padding:0 0 32px;">02</td>
                    <td style="color:#3f3f3f;font-size:15px;line-height:1.55;padding:0 0 32px;"><strong style="color:#242424;font-weight:700;">Invita a tu equipo</strong> con el rol que corresponda para que cada usuario vea solo la información que necesita.</td>
                  </tr>
                  <tr>
                    <td valign="top" width="36" style="color:#b7b7b7;font-size:18px;line-height:1.5;padding:0;">03</td>
                    <td style="color:#3f3f3f;font-size:15px;line-height:1.55;padding:0;"><strong style="color:#242424;font-weight:700;">Trabaja por organización</strong>: tus usuarios solo verán los proyectos creados dentro de este espacio.</td>
                  </tr>
                </table>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                  <tr>
                    <td align="center" style="padding:0 0 48px;">
                      <a href="${safeUrl}" style="display:inline-block;width:260px;max-width:100%;background:#dfff00;color:#242424;text-decoration:none;border-radius:6px;padding:15px 20px;font-size:13px;font-weight:700;text-align:center;">Entrar a mi cuenta</a>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:0 0 10px;">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #e8e8e8;border-radius:7px;background:#fbfbfb;">
                  <tr>
                    <td style="padding:48px 56px 56px;">
                      <p style="margin:0 0 20px;color:#3f3f3f;font-size:17px;line-height:1.45;">Para que la plataforma funcione desde el primer día, necesitamos que cargues la información de tu organización en los formatos correctos. Preparamos dos templates listos para llenar:</p>
                      <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                        <tr>
                          <td align="center" style="padding:4px 0 58px;">
                            <a href="${safeTemplateUrl}" style="display:inline-block;width:260px;max-width:100%;background:#ffffff;color:#8b8b8b;text-decoration:none;border:1px solid #cfcfcf;border-radius:6px;padding:13px 18px;font-size:13px;font-weight:700;text-align:center;">Descargar templates</a>
                          </td>
                        </tr>
                      </table>
                      <p style="margin:0 0 4px;color:#242424;font-size:16px;line-height:1.45;font-weight:700;">Template 1 — Presupuesto de obra</p>
                      <p style="margin:0 0 28px;color:#3f3f3f;font-size:16px;line-height:1.45;">Captura tus partidas, subpartidas y montos aprobados por proyecto. Este archivo es la base del control financiero; sin él, no hay presupuesto contra qué comparar.</p>
                      <p style="margin:0 0 4px;color:#242424;font-size:16px;line-height:1.45;font-weight:700;">Template 2 — Carga de transacciones</p>
                      <p style="margin:0 0 28px;color:#3f3f3f;font-size:16px;line-height:1.45;">Registra tus gastos, pagos a proveedores y movimientos de obra. Puedes exportar directo de tu sistema contable o llenarlo manualmente.</p>
                      <p style="margin:0;color:#3f3f3f;font-size:16px;line-height:1.45;">Si tienes dudas sobre cómo llenar algún campo, escríbeme antes de nuestra llamada y lo resolvemos juntos.</p>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:24px 38px 0;">
                <p style="margin:0;color:#8b8b8b;font-size:12px;line-height:1.5;">Si el botón no funciona, copia y pega este enlace en tu navegador:</p>
                <p style="margin:6px 0 0;color:#6f6f6f;font-size:12px;line-height:1.5;word-break:break-all;">${safeUrl}</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
	  </body>
	</html>`;
}

function renderWelcomeViewerEmail({
  name,
  loginUrl,
  projectCount,
}: {
  name: string;
  loginUrl: string;
  projectCount: number;
}) {
  const safeName = escapeHtml(name);
  const safeUrl = escapeHtml(loginUrl);
  const projectCopy = projectCount === 1
    ? "el proyecto asignado a tu cuenta"
    : "los proyectos asignados a tu cuenta";

  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Tu acceso a OGC Dashboard ya está listo</title>
  </head>
  <body style="margin:0;background:#ffffff;font-family:Arial,Helvetica,sans-serif;color:#242424;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#ffffff;padding:56px 16px 40px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:660px;">
            <tr>
              <td style="padding:0 38px 70px;">
                <table role="presentation" cellspacing="0" cellpadding="0">
                  <tr>
                    <td style="padding-right:16px;vertical-align:middle;"><img src="https://www.ogc.mx/Logo.svg" alt="OGC" height="40" style="display:block;height:40px;width:auto;" /></td>
                    <td style="font-size:22px;line-height:1.2;font-weight:500;color:#242424;vertical-align:middle;">Build smarter. Spend better.</td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:0 38px;">
                <h1 style="margin:0 0 22px;font-size:31px;line-height:1.2;font-weight:500;color:#242424;letter-spacing:-.2px;">Tu acceso<br />ya está listo.</h1>
                <p style="margin:0 0 56px;color:#3f3f3f;font-size:18px;line-height:1.45;font-weight:400;">Hola ${safeName}, configuramos tu cuenta en la plataforma. Desde hoy puedes consultar la información de ${escapeHtml(projectCopy)}: presupuesto, avance de obra, documentos y bitácora, todo en un solo lugar.</p>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 44px;">
                  <tr>
                    <td valign="top" width="36" style="color:#b7b7b7;font-size:18px;line-height:1.5;padding:0 0 32px;">01</td>
                    <td style="color:#3f3f3f;font-size:15px;line-height:1.55;padding:0 0 32px;"><strong style="color:#242424;font-weight:700;">Inicia sesión</strong> con el botón de este correo.</td>
                  </tr>
                  <tr>
                    <td valign="top" width="36" style="color:#b7b7b7;font-size:18px;line-height:1.5;padding:0 0 32px;">02</td>
                    <td style="color:#3f3f3f;font-size:15px;line-height:1.55;padding:0 0 32px;"><strong style="color:#242424;font-weight:700;">Explora tus proyectos</strong> y consulta la información disponible en modo de solo lectura.</td>
                  </tr>
                  <tr>
                    <td valign="top" width="36" style="color:#b7b7b7;font-size:18px;line-height:1.5;padding:0;">03</td>
                    <td style="color:#3f3f3f;font-size:15px;line-height:1.55;padding:0;"><strong style="color:#242424;font-weight:700;">Reporta cualquier duda</strong> con tu administrador si necesitas acceso a otro proyecto o notas algún dato pendiente.</td>
                  </tr>
                </table>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                  <tr>
                    <td align="center" style="padding:0 0 48px;">
                      <a href="${safeUrl}" style="display:inline-block;width:260px;max-width:100%;background:#dfff00;color:#242424;text-decoration:none;border-radius:6px;padding:15px 20px;font-size:13px;font-weight:700;text-align:center;">Entrar a mi cuenta</a>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:0 0 10px;">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #e8e8e8;border-radius:7px;background:#fbfbfb;">
                  <tr>
                    <td style="padding:48px 56px 56px;">
                      <p style="margin:0 0 4px;color:#242424;font-size:16px;line-height:1.45;font-weight:700;">Tu acceso es de consulta</p>
                      <p style="margin:0 0 28px;color:#3f3f3f;font-size:16px;line-height:1.45;">Tu perfil viewer está pensado para revisar información sin modificarla. Podrás navegar por los proyectos asignados y ver el avance actualizado que el equipo administrador cargue en la plataforma.</p>
                      <p style="margin:0 0 4px;color:#242424;font-size:16px;line-height:1.45;font-weight:700;">Qué puedes revisar</p>
                      <p style="margin:0 0 28px;color:#3f3f3f;font-size:16px;line-height:1.45;">Presupuesto, control financiero, programa de obra, bitácora y documentos del proyecto, según los permisos asignados a tu cuenta.</p>
                      <p style="margin:0;color:#3f3f3f;font-size:16px;line-height:1.45;">Si algo no aparece como esperabas, responde este correo o contacta a tu administrador para revisar tus permisos.</p>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:24px 38px 0;">
                <p style="margin:0;color:#8b8b8b;font-size:12px;line-height:1.5;">Si el botón no funciona, copia y pega este enlace en tu navegador:</p>
                <p style="margin:6px 0 0;color:#6f6f6f;font-size:12px;line-height:1.5;word-break:break-all;">${safeUrl}</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}
