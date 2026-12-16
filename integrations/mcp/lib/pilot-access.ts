export function canWriteMcpPilot(actor: string) {
  return !!actor && actor === process.env.OGC_MCP_PILOT_CLERK_ID;
}

export function canReadMcpPilot(actor: string) {
  if (!actor || !process.env.OGC_MCP_PILOT_CLERK_ID) return false;
  return canWriteMcpPilot(actor)
    || (process.env.OGC_MCP_READ_CLERK_IDS ?? "").split(",").some(id => id.trim() === actor);
}
