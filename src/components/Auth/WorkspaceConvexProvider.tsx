import { useAuth } from "@clerk/clerk-react";
import { ConvexReactClient } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import BitacoraOnlineStartup from "@/components/Bitacora/BitacoraOnlineStartup";
import { workspaceUiEnabled } from "./WorkspaceGate";

type Props = { children: ReactNode; legacyClient: ConvexReactClient; projectId?: string; routePath?: string };

export function WorkspaceConvexProvider(props: Props) {
  const { orgId, userId } = useAuth();
  if (!workspaceUiEnabled) return <Connection {...props} client={props.legacyClient} />;
  return <ScopedConnection key={`${userId || "anonymous"}:${orgId || "none"}`} {...props} />;
}

function ScopedConnection(props: Props) {
  const [client] = useState(() => new ConvexReactClient(import.meta.env.VITE_CONVEX_URL as string));
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    clearTimeout(closeTimer.current);
    return () => { closeTimer.current = setTimeout(() => void client.close(), 0); };
  }, [client]);
  return <Connection {...props} client={client} />;
}

function Connection({ children, client, projectId, routePath }: Props & { client: ConvexReactClient }) {
  return <BitacoraOnlineStartup client={client} projectId={projectId} routePath={routePath}>
    <ConvexProviderWithClerk client={client} useAuth={workspaceUiEnabled ? useWorkspaceAuth : useAuth}>{children}</ConvexProviderWithClerk>
  </BitacoraOnlineStartup>;
}

function useWorkspaceAuth() {
  const auth = useAuth();
  const { getToken, orgId, userId } = auth;
  const getScopedToken = useCallback(async (options: Parameters<typeof getToken>[0]) => {
    const token = await getToken(options);
    if (!token) return null;
    try {
      const encoded = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      const claims = JSON.parse(atob(encoded)) as { sub?: string; org_id?: string };
      return claims.sub === userId && (claims.org_id || null) === (orgId || null) ? token : null;
    } catch {
      return null;
    }
  }, [getToken, orgId, userId]);
  return { ...auth, getToken: getScopedToken };
}
