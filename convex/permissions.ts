import type { ActionCtx, QueryCtx, MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { assertIncomeManagementRole } from "./ingresoRules";
import { assertProviderManagementRole } from "./providerRules";

const SUPER_ADMIN_EMAILS = new Set([
  "ops@ogc.mx",
  "felix@polygonag.com",
]);

export function isSuperAdminEmail(email?: string | null): boolean {
  return SUPER_ADMIN_EMAILS.has((email ?? "").trim().toLowerCase());
}

type RoleIdentity = { role: string; email: string; workspace_id?: string };

export function hasAdminAccess(user?: RoleIdentity | null): boolean {
  return user?.role === "admin" || (!user?.workspace_id && isSuperAdminEmail(user?.email));
}

export function hasInvoiceReviewAccess(user?: RoleIdentity | null): boolean {
  return hasAdminAccess(user) || user?.role === "finance";
}

export async function assertIncomeManager(ctx: QueryCtx | MutationCtx) {
  const user = await getCurrentUserOrThrow(ctx);
  assertIncomeManagementRole(user);
  return user;
}

export async function assertProviderManager(ctx: QueryCtx | MutationCtx) {
  const user = await getCurrentUserOrThrow(ctx);
  assertProviderManagementRole(user);
  return user;
}

export async function assertIncomeProjectAccess(
  ctx: QueryCtx | MutationCtx,
  proyecto: Id<"desarrollos">,
) {
  if (!(await checkDesarrolloAccess(ctx, proyecto))) {
    throw new Error("No tienes acceso al proyecto del ingreso.");
  }
}

export function hasGlobalAdminAccess(
  user?: (RoleIdentity & { organization_id?: string }) | null
): boolean {
  return !user?.workspace_id && hasAdminAccess(user) && (!user?.organization_id || isSuperAdminEmail(user.email));
}

export function getScopedOrganizationId(
  user: RoleIdentity & { organization_id?: string }
): string | undefined {
  return hasGlobalAdminAccess(user) ? undefined : user.organization_id;
}

export function withComputedPermissions<T extends RoleIdentity & { organization_id?: string }>(
  user: T
) {
  const isSuperAdmin = !user.workspace_id && isSuperAdminEmail(user.email);

  return {
    ...user,
    role: isSuperAdmin ? "admin" : user.role,
    is_super_admin: isSuperAdmin,
  };
}

type ProjectAccessUser = {
  role: string;
  email: string;
  workspace_id?: string;
  invitation_status?: string;
  organization_id?: string;
  allowed_desarrollos: Id<"desarrollos">[];
};

type ProjectAccessRecord = {
  _id: Id<"desarrollos">;
  workspace_id?: string;
  organization_id?: string;
};

/**
 * Fuente única de verdad para acceso a proyectos. También se usa al volver a
 * validar destinatarios justo antes de enviar un reporte programado.
 */
export function canUserAccessDesarrollo(
  user: ProjectAccessUser,
  desarrollo: ProjectAccessRecord,
): boolean {
  if (user.invitation_status === "revoked" || user.workspace_id !== desarrollo.workspace_id) return false;
  if (hasGlobalAdminAccess(user)) return true;

  if (
    hasAdminAccess(user) &&
    Boolean(user.organization_id) &&
    desarrollo.organization_id === user.organization_id
  ) {
    return true;
  }

  return user.allowed_desarrollos.includes(desarrollo._id);
}

export function canUserReceiveProjectReport(
  user: ProjectAccessUser & { invitation_status?: string },
  desarrollo: ProjectAccessRecord,
): boolean {
  return Boolean(
    user.email.trim() &&
    user.invitation_status !== "pending" && user.invitation_status !== "revoked" &&
    canUserAccessDesarrollo(user, desarrollo),
  );
}

export function getUserByClerkId(ctx: QueryCtx | MutationCtx, clerkId: string) {
  return ctx.db.query("users").withIndex("by_clerk_id", q => q.eq("clerkId", clerkId)).first();
}

// Get current user or throw error
export async function getCurrentUserOrThrow(
  ctx: QueryCtx | MutationCtx
) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) {
    throw new Error("Not authenticated");
  }

  const user = await getUserByClerkId(ctx, identity.subject);

  if (!user) {
    throw new Error("User not found in database");
  }

  return withComputedPermissions(user);
}

// Check if user has access to a specific desarrollo
export async function checkDesarrolloAccess(
  ctx: QueryCtx | MutationCtx,
  desarrolloId: Id<"desarrollos">
): Promise<boolean> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) {
    return false;
  }

  const user = await getUserByClerkId(ctx, identity.subject);

  if (!user) {
    return false;
  }

  const desarrollo = await ctx.db.get(desarrolloId);
  return desarrollo ? canUserAccessDesarrollo(user, desarrollo) : false;
}

// Get all desarrollos the user has access to
export async function getUserDesarrollos(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) {
    return [];
  }

  const user = await getUserByClerkId(ctx, identity.subject);
  return user ? getDesarrollosForUser(ctx, user) : [];
}

export async function getDesarrollosForUser(ctx: QueryCtx | MutationCtx, user: ProjectAccessUser) {
  if (hasAdminAccess(user)) {
    if (hasGlobalAdminAccess(user)) {
      return await ctx.db.query("desarrollos").collect();
    }

    const organizationProjects = await ctx.db
      .query("desarrollos")
      .withIndex("by_organization", (q) => q.eq("organization_id", user.organization_id))
      .collect();

    const allowedProjects = await Promise.all(
      user.allowed_desarrollos.map((id) => ctx.db.get(id))
    );

    const projectsById = new Map(
      [...organizationProjects, ...allowedProjects.filter((d) => d !== null)]
        .map((project) => [project._id, project])
    );

    return Array.from(projectsById.values());
  }

  // Return only allowed desarrollos
  const desarrollos = await Promise.all(
    user.allowed_desarrollos.map((id) => ctx.db.get(id))
  );

  return desarrollos.filter((d) => d !== null);
}

// Check if user is admin
export async function isAdmin(ctx: QueryCtx | MutationCtx): Promise<boolean> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) {
    return false;
  }

  const user = await ctx.db
    .query("users")
    .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
    .first();

  return hasAdminAccess(user);
}

export async function assertAdmin(ctx: QueryCtx | MutationCtx | ActionCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) {
    throw new Error("Not authenticated");
  }

  if (!("db" in ctx)) {
    return identity;
  }

  const user = await ctx.db
    .query("users")
    .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
    .first();

  if (!user || !hasAdminAccess(user)) {
    throw new Error("Unauthorized: Admin access required");
  }

  return withComputedPermissions(user);
}

export async function assertCanWrite(ctx: QueryCtx | MutationCtx) {
  const user = await getCurrentUserOrThrow(ctx);

  if (user.role === "viewer" || user.role === "almacenista") {
    throw new Error("Unauthorized: Role is read-only outside permitted actions");
  }

  return user;
}

export async function assertInvoiceReviewer(ctx: QueryCtx | MutationCtx) {
  const user = await getCurrentUserOrThrow(ctx);
  if (!hasInvoiceReviewAccess(user)) {
    throw new Error("Unauthorized: Admin or finance access required");
  }
  return user;
}
