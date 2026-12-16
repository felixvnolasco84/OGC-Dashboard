import type { UserIdentity } from "convex/server";
import type { Doc } from "./_generated/dataModel";
import type { DatabaseReader, QueryCtx } from "./_generated/server";

export const workspaceModeEnabled = () => process.env.OGC_WORKSPACES_ENABLED === "true";
export const workspaceCreationEnabled = () => workspaceModeEnabled() && process.env.OGC_WORKSPACE_CREATION_ENABLED === "true";

export const organizationClaim = (identity: UserIdentity | null) =>
  typeof identity?.org_id === "string" && identity.org_id ? identity.org_id : undefined;

export const canCreateWorkspace = (identity: UserIdentity | null) =>
  identity?.emailVerified === true && (
    identity.email?.trim().toLowerCase() === "rodrigo@ogc.mx" ||
    identity.email?.trim().toLowerCase() === "felix@polygonag.com"
  );

export async function findWorkspace(db: DatabaseReader, orgId: string) {
  return await db.query("workspaces").withIndex("by_clerk_org", q => q.eq("clerk_org_id", orgId)).unique();
}

export async function findWorkspaceUser(db: DatabaseReader, clerkId: string, workspaceId?: string) {
  return await db.query("users").withIndex("by_workspace_clerk", q =>
    q.eq("workspace_id", workspaceId).eq("clerkId", clerkId),
  ).unique();
}

export type WorkspaceContext = {
  workspace: Doc<"workspaces">;
  workspaceId: string | undefined;
  user: Doc<"users">;
};

export async function workspaceForIdentity(db: DatabaseReader, clerkId: string, orgId: string): Promise<WorkspaceContext | null> {
  const workspace = await findWorkspace(db, orgId);
  if (workspace?.status !== "active") return null;
  const workspaceId = workspace.legacy ? undefined : orgId;
  const user = await findWorkspaceUser(db, clerkId, workspaceId);
  if (!user || user.invitation_status === "pending" || user.invitation_status === "revoked") return null;
  return { workspace, workspaceId, user };
}

export async function requireWorkspace(ctx: Pick<QueryCtx, "auth" | "db">) {
  const identity = await ctx.auth.getUserIdentity();
  const orgId = organizationClaim(identity);
  const workspace = identity && orgId ? await workspaceForIdentity(ctx.db, identity.subject, orgId) : null;
  if (!workspace) throw new Error("Selecciona una empresa a la que tengas acceso.");
  return workspace;
}
