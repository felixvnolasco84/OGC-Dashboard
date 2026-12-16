import type { MutationCtx, QueryCtx } from "./_generated/server";
import { getUserByClerkId } from "./permissions";
import { workspaceModeEnabled, workspaceForIdentity } from "./workspaceContext";
import { workspaceServices } from "./workspaceDatabase";
import { canReadMcpPilot } from "../integrations/mcp/lib/pilot-access";

export async function mcpWorkspace<Context extends QueryCtx | MutationCtx>(ctx: Context, actor: string, orgId?: string) {
  if (!workspaceModeEnabled()) {
    const user = canReadMcpPilot(actor) ? await getUserByClerkId(ctx, actor) : null;
    return user && !user.workspace_id ? { ctx, user } : null;
  }
  const scope = orgId ? await workspaceForIdentity(ctx.db, actor, orgId) : null;
  if (!scope || (scope.workspace.legacy ? !canReadMcpPilot(actor) : !scope.workspace.mcp_enabled)) return null;
  return { ctx: workspaceServices(ctx, scope), user: scope.user };
}
