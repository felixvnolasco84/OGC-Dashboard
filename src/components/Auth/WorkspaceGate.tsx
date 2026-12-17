import { useCallback, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useAuth, useClerk, useOrganizationList, useUser } from "@clerk/clerk-react";
import { useAction, useConvexAuth, useQuery } from "convex/react";
import { Building2, Check, ChevronDown, MailPlus, Plus } from "lucide-react";
import { Navigate, useLocation, useNavigate } from "react-router";
import { api } from "../../../convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageSkeleton } from "@/components/ui/page-skeleton";
import { rememberOfflineWorkspace } from "@/lib/bitacora-offline/db";
import { WorkspaceMenuContext } from "@/lib/workspace-context";

export const workspaceUiEnabled = import.meta.env.VITE_OGC_WORKSPACES_ENABLED === "true";

export function WorkspaceGate({ children }: { children: ReactNode }) {
  if (!workspaceUiEnabled) return children;
  return <ActiveWorkspaceGate>{children}</ActiveWorkspaceGate>;
}

function ActiveWorkspaceGate({ children }: { children: ReactNode }) {
  const { orgId, isLoaded, isSignedIn } = useAuth();
  const { user } = useUser();
  const clerk = useClerk();
  const { isAuthenticated, isLoading: checkingToken } = useConvexAuth();
  const state = useQuery(api.workspaces.session, isAuthenticated ? {} : "skip");
  const claim = useAction(api.workspaces.claim);
  const [clerkCompanies, setClerkCompanies] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const triedClaim = useRef<string | null>(null);
  const triedSelection = useRef<string | null>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const projectRoute = location.pathname.match(/^\/(proyecto|sales-proyecto)\/([^/]+)(?:\/|$)/);
  const linkedCompany = useQuery(api.workspaces.companyForProject, isAuthenticated && projectRoute
    ? { sales: projectRoute[1] === "sales-proyecto", projectId: projectRoute[2] } : "skip");
  const companies = useQuery(api.workspaces.available, isAuthenticated && loaded ? { organizations: clerkCompanies } : "skip");
  const { userInvitations } = useOrganizationList({ userInvitations: { status: "pending", pageSize: 50, infinite: true } });
  const { data: clerkInvitations, fetchNext, hasNextPage, isError, isFetching, revalidate } = userInvitations;
  const pendingInvitations = clerkInvitations?.filter(invitation =>
    invitation.status === "pending" && !clerkCompanies.includes(invitation.publicOrganizationData.id),
  ) ?? [];
  const invitedCompanies = useQuery(api.workspaces.available, isAuthenticated && loaded && pendingInvitations.length
    ? { organizations: [...new Set(pendingInvitations.map(invitation => invitation.publicOrganizationData.id))] } : "skip");

  useEffect(() => {
    if (hasNextPage && !isFetching && !isError) fetchNext?.();
  }, [fetchNext, hasNextPage, isError, isFetching]);

  function refreshInvitations() {
    void revalidate?.().catch(() => {});
  }

  useEffect(() => {
    if (!user) return;
    let current = true;
    void (async () => {
      const found: string[] = [];
      for (let offset = 0; ; offset += 50) {
        const page = await user.getOrganizationMemberships({ initialPage: offset / 50 + 1, pageSize: 50 });
        found.push(...page.data.map(({ organization }) => organization.id));
        if (!page.data.length || found.length >= page.total_count) break;
      }
      if (current) { setClerkCompanies(found); setLoaded(true); }
    })().catch(() => { if (current) { setLoaded(true); setError("No se pudieron cargar tus empresas."); } });
    return () => { current = false; };
  }, [user, orgId]);

  const switchCompany = useCallback(async (id: string, destination = "/proyectos") => {
    setBusy(true);
    setError("");
    try {
      await clerk.setActive({ organization: id, navigate: () => navigate(destination, { replace: true }) });
    } catch {
      setError("No se pudo cambiar de empresa. Intenta de nuevo.");
      throw new Error("No se pudo activar la empresa.");
    } finally {
      setBusy(false);
    }
  }, [clerk, navigate]);

  useEffect(() => {
    if (!loaded || !companies || !state?.enabled || busy) return;
    const params = new URLSearchParams(location.search);
    const explicitCompany = params.get("empresa");
    const requested = explicitCompany || linkedCompany;
    const next = requested && companies.some(company => company.id === requested) ? requested
      : !orgId && companies.length === 1 ? companies[0].id : undefined;
    if (!next || triedSelection.current === next) return;
    triedSelection.current = next;
    if (requested) {
      params.delete("empresa");
      const destination = `${location.pathname}${params.size ? `?${params}` : ""}${location.hash}`;
      if (next === orgId && explicitCompany) navigate(destination, { replace: true });
      else if (next === orgId) return;
      else void switchCompany(next, destination).catch(() => {});
    } else if (next !== orgId) {
      void switchCompany(next, location.pathname + location.search + location.hash).catch(() => {});
    }
  }, [busy, companies, linkedCompany, loaded, location, navigate, orgId, state?.enabled, switchCompany]);

  useEffect(() => {
    if (!orgId || state?.active?.clerkOrganizationId !== orgId || state.accessible || triedClaim.current === orgId) return;
    triedClaim.current = orgId;
    void claim({}).then(accepted => {
      if (!accepted) setError("Tu acceso a esta empresa todavía no está habilitado.");
    }).catch(() => setError("No se pudo validar la invitación a esta empresa."));
  }, [claim, orgId, state]);

  useEffect(() => {
    if (state?.accessible && state.active && state.active.clerkOrganizationId === orgId) {
      rememberOfflineWorkspace(state.active.clerkOrganizationId, state.active.workspaceId);
    }
  }, [state, orgId]);

  if (isLoaded && !isSignedIn) {
    const returnTo = encodeURIComponent(location.pathname + location.search + location.hash);
    return <Navigate to={`/sign-in?returnTo=${returnTo}`} replace />;
  }
  if (isLoaded && isSignedIn && !checkingToken && !isAuthenticated) return (
    <main className="grid min-h-svh place-items-center bg-card p-6">
      <div className="space-y-4">
        <p role="alert" className="font-medium">No se pudo verificar tu acceso a OGC.</p>
        <Button onClick={() => window.location.reload()}>Reintentar</Button>
        <Button variant="ghost" onClick={() => void clerk.signOut({ redirectUrl: "/sign-in" })}>Cerrar sesión</Button>
      </div>
    </main>
  );
  if (!state) return <PageSkeleton label="Verificando la empresa…" />;
  if (!state.enabled) return children;
  const active = state.active && state.active.clerkOrganizationId === orgId
    ? { id: state.active.clerkOrganizationId, name: state.active.name } : undefined;
  const invitations = (invitedCompanies ?? []).flatMap(company => {
    const invitation = pendingInvitations.find(candidate => candidate.publicOrganizationData.id === company.id);
    if (!invitation) return [];
    return [{ ...company, accept: async () => {
      setBusy(true);
      setError("");
      try {
        await invitation.accept();
      } catch {
        setError("No se pudo aceptar la invitación. Intenta de nuevo.");
        setBusy(false);
        refreshInvitations();
        return;
      }
      setClerkCompanies(ids => ids.includes(company.id) ? ids : [...ids, company.id]);
      refreshInvitations();
      await switchCompany(company.id).catch(() => {});
    } }];
  });
  const menu = { active, workspaceId: state.active?.workspaceId ?? undefined, companies: companies ?? [], invitations, canCreate: state.canCreate, busy, error, refreshInvitations, switchCompany };
  const hasChoices = menu.companies.length > 0 || invitations.length > 0 || state.canCreate;
  const loadingChoices = !companies || userInvitations.isLoading || (pendingInvitations.length > 0 && !invitedCompanies);
  const switchingForLink = linkedCompany && linkedCompany !== orgId && !error &&
    (!companies || companies.some(company => company.id === linkedCompany));
  if (projectRoute && (linkedCompany === undefined || switchingForLink)) {
    return <PageSkeleton label="Abriendo el proyecto…" />;
  }

  return <WorkspaceMenuContext.Provider value={menu}>
    {active && state.accessible && !busy ? children : (
      <main className="grid min-h-svh place-items-center bg-card p-6">
        <div className="w-full max-w-sm space-y-4">
          <h1 className="text-2xl font-semibold">Selecciona una empresa</h1>
          {hasChoices ? <WorkspaceSelector /> : !busy && !loadingChoices && !error && !isError && (
            <p className="text-sm text-muted-foreground">Solicita una invitación para acceder a una empresa.</p>
          )}
          {!hasChoices && !busy && !error && isError && (
            <>
              <p role="alert" className="text-sm text-destructive">No se pudieron cargar tus invitaciones.</p>
              <Button onClick={refreshInvitations}>Reintentar</Button>
            </>
          )}
          {!hasChoices && busy && <p role="status" className="text-sm text-muted-foreground">Activando empresa…</p>}
          {!hasChoices && error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button variant="ghost" onClick={() => void clerk.signOut({ redirectUrl: "/sign-in" })}>Cerrar sesión</Button>
        </div>
      </main>
    )}
  </WorkspaceMenuContext.Provider>;
}

export function WorkspaceSelector() {
  const menu = useContext(WorkspaceMenuContext);
  const { userId } = useAuth();
  const create = useAction(api.workspaces.create);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const attempt = useRef<{ name: string; requestId: string } | undefined>(undefined);
  if (!menu) return null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    const cleanName = name.trim();
    if (!cleanName || !menu || busy) return;
    const key = `ogc:workspace-provision:${userId}`;
    let saved = attempt.current;
    try { saved ??= JSON.parse(sessionStorage.getItem(key) || "null") ?? undefined; } catch { /* The in-memory attempt remains available. */ }
    const requestId = saved?.name === cleanName ? saved.requestId : crypto.randomUUID();
    attempt.current = { name: cleanName, requestId };
    try { sessionStorage.setItem(key, JSON.stringify(attempt.current)); } catch { /* The in-memory attempt remains available. */ }
    setBusy(true);
    setError("");
    try {
      const company = await create({ name: cleanName, requestId });
      await menu.switchCompany(company.clerkOrganizationId);
      try { sessionStorage.removeItem(key); } catch { /* The saved attempt is safe to retry. */ }
      setOpen(false);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "No se pudo crear la empresa.");
    } finally {
      setBusy(false);
    }
  }

  const invitationCount = menu.invitations.length;
  const inviteLabel = invitationCount === 1 ? "1 invitación pendiente" : `${invitationCount} invitaciones pendientes`;
  return <>
    <DropdownMenu onOpenChange={value => { if (value) menu.refreshInvitations(); }}>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className="w-full justify-start gap-2 px-2" disabled={menu.busy}
          aria-label={`Empresa activa: ${menu.active?.name ?? "Seleccionar empresa"}${invitationCount ? `, ${inviteLabel}` : ""}`}>
          <Building2 className="size-4 shrink-0" aria-hidden="true" />
          <span className="flex-1 truncate text-left group-data-[collapsible=icon]:hidden">{menu.active?.name ?? "Seleccionar empresa"}</span>
          {!!invitationCount && <MailPlus className="size-4 shrink-0 group-data-[collapsible=icon]:hidden" aria-hidden="true" />}
          <ChevronDown className="size-4 shrink-0 group-data-[collapsible=icon]:hidden" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-56">
        {menu.companies.map(company => <DropdownMenuItem key={company.id} onSelect={() => {
          if (company.id !== menu.active?.id) void menu.switchCompany(company.id).catch(() => {});
        }}>
          <span className="flex-1 truncate">{company.name}</span>{company.id === menu.active?.id && <Check aria-label="Activa" />}
        </DropdownMenuItem>)}
        {!!invitationCount && <>
          {!!menu.companies.length && <DropdownMenuSeparator />}
          <DropdownMenuLabel>Invitaciones pendientes</DropdownMenuLabel>
          {menu.invitations.map(invitation => <DropdownMenuItem key={invitation.id} onSelect={() => void invitation.accept()}>
            Aceptar invitación a {invitation.name}
          </DropdownMenuItem>)}
        </>}
        {menu.canCreate && <DropdownMenuItem onSelect={() => { setError(""); setOpen(true); }}><Plus aria-hidden="true" /> Nueva empresa</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
    {menu.busy && <p role="status" className="text-sm text-muted-foreground">Activando empresa…</p>}
    {menu.error && <p role="alert" className="text-sm text-destructive">{menu.error}</p>}
    <Dialog open={open} onOpenChange={value => { if (!busy) setOpen(value); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Nueva empresa</DialogTitle>
          <DialogDescription>Tu cuenta tendrá acceso de administrador a la empresa.</DialogDescription>
        </DialogHeader>
        <form onSubmit={event => void submit(event)} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="workspace-name">Nombre de la empresa</Label>
            <Input id="workspace-name" value={name} onChange={event => setName(event.target.value)} required maxLength={100} autoFocus disabled={busy} />
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" disabled={busy || !name.trim()}>{busy ? "Creando empresa…" : "Crear empresa"}</Button>
        </form>
      </DialogContent>
    </Dialog>
  </>;
}
