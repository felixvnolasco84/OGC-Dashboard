import { defineTable } from "convex/server";
import { v, type GenericValidator } from "convex/values";

export function defineWorkspaceTable<Fields extends Record<string, GenericValidator>>(fields: Fields) {
  return defineTable({ ...fields, workspace_id: v.optional(v.string()) })
    .index("by_workspace", ["workspace_id"]);
}

export const workspaceTables = {
  workspace_channels: defineWorkspaceTable({ whatsapp_sender_id: v.string() })
    .index("by_whatsapp_sender", ["whatsapp_sender_id"]),
  workspaces: defineTable({
    name: v.string(),
    slug: v.string(),
    clerk_org_id: v.optional(v.string()),
    legacy: v.boolean(),
    status: v.union(v.literal("provisioning"), v.literal("active"), v.literal("disabled")),
    creator_clerk_id: v.optional(v.string()),
    request_id: v.optional(v.string()),
    mcp_enabled: v.optional(v.boolean()),
  }).index("by_clerk_org", ["clerk_org_id"])
    .index("by_legacy", ["legacy"])
    .index("by_slug", ["slug"])
    .index("by_creator_request", ["creator_clerk_id", "request_id"]),
  workspace_invitations: defineTable({
    workspace_id: v.string(), email: v.string(), user_id: v.id("users"),
    clerk_invitation_id: v.optional(v.string()),
  }).index("by_workspace_email", ["workspace_id", "email"]),
  workspace_files: defineTable({ workspace_id: v.string(), storage_id: v.id("_storage") })
    .index("by_storage", ["storage_id"]),
  workspace_uploads: defineTable({
    workspace_id: v.string(), actor: v.string(), token: v.string(), expires_at: v.number(),
    storage_id: v.optional(v.id("_storage")),
  }).index("by_token", ["token"]).index("by_expiry", ["expires_at"]),
};
