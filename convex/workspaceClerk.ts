export class ClerkRequestError extends Error {
  constructor(readonly status: number) {
    super(`Clerk no pudo completar la solicitud (${status}).`);
  }
}

export async function clerkRequest<Result>(path: string, method = "GET", body?: unknown): Promise<Result> {
  const secret = process.env.CLERK_SECRET_KEY;
  if (!secret) throw new Error("Falta configurar Clerk en el servidor.");
  const response = await fetch(`https://api.clerk.com/v1${path}`, {
    method, headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new ClerkRequestError(response.status);
  return await response.json() as Result;
}

export async function hasClerkMembership(orgId: string, clerkId: string) {
  const params = new URLSearchParams({ user_id: clerkId, limit: "1" });
  const result = await clerkRequest<{ data: { public_user_data?: { user_id?: string } }[] }>(
    `/organizations/${encodeURIComponent(orgId)}/memberships?${params}`,
  );
  return result.data.some(member => member.public_user_data?.user_id === clerkId);
}
