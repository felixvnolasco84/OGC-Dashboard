import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { hasClerkMembership } from "./workspaceClerk";

const encoder = new TextEncoder();
const decodeBase64 = (value: string) => Uint8Array.from(atob(value), char => char.charCodeAt(0));

export const clerkWorkspaceWebhook = httpAction(async (ctx, request) => {
  const secret = process.env.CLERK_WEBHOOK_SIGNING_SECRET;
  const id = request.headers.get("svix-id");
  const timestamp = request.headers.get("svix-timestamp");
  const signatures = request.headers.get("svix-signature");
  if (!secret?.startsWith("whsec_") || !id || !timestamp || !/^\d+$/.test(timestamp) || !signatures ||
    Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return new Response(null, { status: 401 });
  const body = await request.text();
  if (body.length > 256 * 1024) return new Response(null, { status: 413 });
  const key = await crypto.subtle.importKey("raw", decodeBase64(secret.slice(6)), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const message = encoder.encode(`${id}.${timestamp}.${body}`);
  const valid = await Promise.all(signatures.split(" ").filter(value => value.startsWith("v1,")).map(async value => {
    try { return await crypto.subtle.verify("HMAC", key, decodeBase64(value.slice(3)), message); } catch { return false; }
  }));
  if (!valid.some(Boolean)) return new Response(null, { status: 401 });

  const event = JSON.parse(body) as {
    type: string;
    data: { id?: string; organization?: { id?: string }; public_user_data?: { user_id?: string } };
  };
  if (event.type === "organization.deleted" && event.data.id) {
    await ctx.runMutation(internal.workspaces.revokeFromClerk, { orgId: event.data.id });
  }
  if (event.type === "organizationMembership.deleted") {
    const orgId = event.data.organization?.id, clerkId = event.data.public_user_data?.user_id;
    if (orgId && clerkId && !await hasClerkMembership(orgId, clerkId)) {
      await ctx.runMutation(internal.workspaces.revokeFromClerk, { orgId, clerkId });
    }
  }
  return new Response(null, { status: 204 });
});
