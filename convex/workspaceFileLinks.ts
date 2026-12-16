import type { Doc, Id } from "./_generated/dataModel";

const encoder = new TextEncoder();
const linkLifetime = 24 * 60 * 60_000;
const toHex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");

async function signingKey() {
  const secret = process.env.OGC_WORKSPACE_FILE_SECRET;
  if (!secret || secret.length < 32) throw new Error("Falta el secreto de archivos de OGC.");
  return await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export async function filePermissions(user: Doc<"users">) {
  const value = JSON.stringify([user._id, user.role, user.allowed_desarrollos, user.allowed_sales_projects, user.can_upload_control_documents]);
  return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))));
}

export async function workspaceFileUrl(storageId: Id<"_storage">, workspaceId: string, user: Doc<"users">) {
  const url = new URL("/workspace-files/read", process.env.CONVEX_SITE_URL);
  const payload = JSON.stringify([storageId, workspaceId, user.clerkId, await filePermissions(user), Date.now() + linkLifetime]);
  const signature = await crypto.subtle.sign("HMAC", await signingKey(), encoder.encode(payload));
  url.searchParams.set("file", payload);
  url.searchParams.set("sig", toHex(new Uint8Array(signature)));
  return url.href;
}

export async function verifyWorkspaceFileUrl(url: URL) {
  const payload = url.searchParams.get("file"), signature = url.searchParams.get("sig");
  if (!payload || payload.length > 600 || !signature || !/^[a-f0-9]{64}$/.test(signature)) return null;
  const bytes = Uint8Array.from(signature.match(/../g)!, byte => Number.parseInt(byte, 16));
  if (!await crypto.subtle.verify("HMAC", await signingKey(), bytes, encoder.encode(payload))) return null;
  const parsed: unknown = JSON.parse(payload);
  if (!Array.isArray(parsed)) return null;
  const [storageId, workspaceId, actor, permissions, expires] = parsed;
  if (typeof storageId !== "string" || typeof workspaceId !== "string" || typeof actor !== "string" ||
      typeof permissions !== "string" || typeof expires !== "number" || expires < Date.now()) return null;
  return { storageId: storageId as Id<"_storage">, workspaceId, actor, permissions };
}
