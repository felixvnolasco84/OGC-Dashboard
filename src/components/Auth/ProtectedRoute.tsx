import { ReactNode } from "react";
import { Navigate, useLocation, useParams } from "react-router";
import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { useConvexAuth } from "convex/react";
import { useOptionalBitacoraRepository } from "@/lib/bitacora-offline/context";
import { hasRoleAccess, type RequiredRole } from "@/lib/access-roles";

interface ProtectedRouteProps {
  children: ReactNode;
  requiredRole?: RequiredRole;
  allowedRoles?: readonly string[];
  redirectTo?: string;
}

export default function ProtectedRoute({ 
  children, 
  requiredRole = "viewer",
  allowedRoles,
  redirectTo = "/sign-in" 
}: ProtectedRouteProps) {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const currentUser = useQuery(api.users.getCurrentUser);
  const bitacora = useOptionalBitacoraRepository();
  const { pathname, search, hash } = useLocation();

  // Detect project/sales project routes from URL params
  const { proyectoId, salesProyectoId } = useParams<{
    proyectoId?: string;
    salesProyectoId?: string;
  }>();

  // Check access to regular proyectos when applicable
  const hasDesarrolloAccess = useQuery(
    api.users.hasAccessToDesarrollo,
    isAuthenticated && currentUser && proyectoId ? { desarrolloId: proyectoId } : "skip"
  );

  // Check access to sales projects when applicable
  const hasSalesProjectAccess = useQuery(
    api.users.hasAccessToSalesProject,
    isAuthenticated && currentUser && salesProyectoId ? { salesProyectoId } : "skip"
  );

  const isProjectRoute = !!proyectoId || !!salesProyectoId;
  const hasPreparedBitacora = Boolean(bitacora?.isReady && bitacora.projectId === proyectoId && bitacora.profile?.clerkId === currentUser?.clerkId);
  const isProjectAccessLoading =
    (!!proyectoId && hasDesarrolloAccess === undefined && !hasPreparedBitacora) ||
    (!!salesProyectoId && hasSalesProjectAccess === undefined);

  // Show loading state while checking authentication and project access
  if (
    isLoading ||
    (isAuthenticated && currentUser === undefined) ||
    (isAuthenticated && currentUser && isProjectRoute && isProjectAccessLoading)
  ) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-card">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-foreground mx-auto mb-4"></div>
          <p className="text-muted-foreground">Verificando permisos...</p>
        </div>
      </div>
    );
  }

  // Redirect if not authenticated
  if (!isAuthenticated) {
    const query = new URLSearchParams({ returnTo: pathname + search + hash });
    return <Navigate to={redirectTo === "/sign-in" ? `${redirectTo}?${query}` : redirectTo} replace />;
  }

  if (currentUser === null) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-card">
        <div className="space-y-4 text-center" role="status">
          <p className="text-muted-foreground">Preparando tu acceso a la plataforma…</p>
          <button type="button" className="underline underline-offset-4" onClick={() => window.location.reload()}>
            Reintentar
          </button>
        </div>
      </div>
    );
  }

  // Redirect if user doesn't have required role
  if (currentUser && !hasRoleAccess(currentUser.role, { requiredRole, allowedRoles })) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-card">
        <div className="text-center max-w-md px-4">
          <div className="text-6xl mb-4">🔒</div>
          <h1 className="text-2xl font-semibold text-foreground mb-2">
            Acceso Denegado
          </h1>
          <p className="text-muted-foreground mb-6">
            No tienes permisos para acceder a esta página.
          </p>
          <a
            href="/proyectos"
            className="inline-block px-6 py-2 bg-inverse text-on-color rounded-lg hover:bg-inverse transition-colors"
          >
            Volver al Inicio
          </a>
        </div>
      </div>
    );
  }

  // Project-level access checks are enforced for every role. Global admins pass
  // through the Convex permission helpers; organization admins are scoped.
  if (currentUser) {
    // Regular proyectos
    if (proyectoId && hasDesarrolloAccess === false) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-card">
          <div className="text-center max-w-md px-4">
            <div className="text-6xl mb-4">🔒</div>
            <h1 className="text-2xl font-semibold text-foreground mb-2">
              Acceso Denegado
            </h1>
            <p className="text-muted-foreground mb-6">
              No tienes permisos para acceder a esta página.
            </p>
            <a
              href="/proyectos"
              className="inline-block px-6 py-2 bg-inverse text-on-color rounded-lg hover:bg-inverse transition-colors"
            >
              Volver al Inicio
            </a>
          </div>
        </div>
      );
    }

    // Sales proyectos
    if (salesProyectoId && hasSalesProjectAccess === false) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-card">
          <div className="text-center max-w-md px-4">
            <div className="text-6xl mb-4">🔒</div>
            <h1 className="text-2xl font-semibold text-foreground mb-2">
              Acceso Denegado
            </h1>
            <p className="text-muted-foreground mb-6">
              No tienes permisos para acceder a esta página.
            </p>
            <a
              href="/sales-proyectos"
              className="inline-block px-6 py-2 bg-inverse text-on-color rounded-lg hover:bg-inverse transition-colors"
            >
              Volver al Inicio
            </a>
          </div>
        </div>
      );
    }
  }

  return <>{children}</>;
}
