import { internal } from "./_generated/api";
import { customAction, customCtx, customMutation, customQuery } from "convex-helpers/server/customFunctions";
import {
  action as baseAction,
  internalMutation as baseInternalMutation,
  internalQuery as baseInternalQuery,
  mutation as baseMutation,
  query as baseQuery,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { requireWorkspace, workspaceModeEnabled } from "./workspaceContext";
import { workspaceJobWriter, workspaceServices } from "./workspaceDatabase";

export type * from "./_generated/server";
export { httpAction, internalAction } from "./_generated/server";

async function withWorkspace<Context extends QueryCtx | MutationCtx>(ctx: Context, internal = false) {
  if (!workspaceModeEnabled()) return ctx;
  const identity = await ctx.auth.getUserIdentity();
  if (internal && !identity) {
    const db = ctx.db;
    return "insert" in db ? { ...ctx, db: workspaceJobWriter(db) } : ctx;
  }
  return workspaceServices(ctx, await requireWorkspace(ctx));
}

export const query = customQuery(baseQuery, customCtx(ctx => withWorkspace(ctx))) as typeof baseQuery;
export const mutation = customMutation(baseMutation, customCtx(ctx => withWorkspace(ctx))) as typeof baseMutation;
export const internalQuery = customQuery(baseInternalQuery, customCtx(ctx => withWorkspace(ctx, true))) as typeof baseInternalQuery;
export const internalMutation = customMutation(baseInternalMutation, customCtx(ctx => withWorkspace(ctx, true))) as typeof baseInternalMutation;
export const action = customAction(baseAction, customCtx(async ctx => {
  if (workspaceModeEnabled()) {
    await ctx.runQuery(internal.workspaces.assertActive, {});
  }
  return {};
})) as typeof baseAction;
