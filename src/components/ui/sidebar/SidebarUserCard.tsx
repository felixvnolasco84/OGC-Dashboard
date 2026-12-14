import { useState } from "react";
import { useClerk, useUser } from "@clerk/clerk-react";
import { Bookmark, ClipboardList, Home, LogOut, Plug, Upload, Users } from "lucide-react";
import { useNavigate } from "react-router";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarMenuButton } from "@/components/ui/Sidebar";
import { bitacoraDb, clearOfflineUser } from "@/lib/bitacora-offline/db";
import { hasRoleAccess, projectModuleRoles } from "@/lib/access-roles";
import { trackingPath } from "@/lib/requisition-tracking";

export function SidebarUserCard({ role }: { role?: string }) {
  const { user } = useUser();
  const { signOut } = useClerk();
  const navigate = useNavigate();
  const isAdmin = role === "admin";

  const displayName = user?.fullName || user?.firstName || "Usuario";
  const email = user?.primaryEmailAddress?.emailAddress || "";
  const avatarUrl = user?.imageUrl;
  const [confirmSignOutOpen, setConfirmSignOutOpen] = useState(false);
  const [pendingOutboxCount, setPendingOutboxCount] = useState(0);

  const finishSignOut = async () => {
    if (user?.id) {
      await clearOfflineUser(user.id);
    }
    await signOut({ redirectUrl: "/" });
  };

  const handleSignOut = async () => {
    if (user?.id) {
      const pending = await bitacoraDb.outbox.where("userId").equals(user.id).count();
      if (pending > 0) {
        setPendingOutboxCount(pending);
        setConfirmSignOutOpen(true);
        return;
      }
      await clearOfflineUser(user.id);
    }
    await signOut({ redirectUrl: "/" });
  };

  return (
    <>
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <SidebarMenuButton size="lg" className="w-full data-[state=open]:bg-muted">
          <div className="h-8 w-8 rounded-lg bg-disabled overflow-hidden shrink-0">
            {avatarUrl ? (
              <img src={avatarUrl} alt={displayName} className="h-full w-full object-cover" />
            ) : (
              <div className="h-full w-full flex items-center justify-center text-xs font-medium text-muted-foreground">
                {displayName.charAt(0).toUpperCase()}
              </div>
            )}
          </div>
          <div className="flex flex-col gap-0.5 leading-none text-left">
            <span className="font-semibold text-sm truncate">{displayName}</span>
            <span className="text-xs text-muted-foreground truncate">{email}</span>
          </div>
        </SidebarMenuButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        className="w-[--radix-dropdown-menu-trigger-width] min-w-56"
        side="top"
        align="start"
        sideOffset={4}
      >
        <DropdownMenuLabel className="p-0 font-normal">
          <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
            <div className="h-8 w-8 rounded-lg bg-disabled overflow-hidden shrink-0">
              {avatarUrl ? (
                <img src={avatarUrl} alt={displayName} className="h-full w-full object-cover" />
              ) : (
                <div className="h-full w-full flex items-center justify-center text-xs font-medium text-muted-foreground">
                  {displayName.charAt(0).toUpperCase()}
                </div>
              )}
            </div>
            <div className="flex flex-col gap-0.5 leading-none">
              <span className="font-semibold text-sm">{displayName}</span>
              <span className="text-xs text-muted-foreground">{email}</span>
            </div>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />

        <DropdownMenuItem onClick={() => navigate("/")} className="gap-2">
          <Home className="w-4 h-4" />
          Inicio
        </DropdownMenuItem>

        {role && hasRoleAccess(role, projectModuleRoles.requisiciones) && (
          <>
            <DropdownMenuItem onClick={() => navigate(trackingPath)} className="gap-2">
              <ClipboardList className="w-4 h-4" />
              Seguimiento de requisiciones
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => navigate("/configuracion/integraciones/mcp")} className="gap-2">
              <Plug className="w-4 h-4" />
              Integraciones · MCP
            </DropdownMenuItem>
          </>
        )}

        {isAdmin && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-xs">Proyectos de Obra</DropdownMenuLabel>
            <DropdownMenuItem onClick={() => navigate("/proyectos")} className="gap-2">
              <Bookmark className="w-4 h-4" />
              Ver proyectos
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => navigate("/admin/flujo")} className="gap-2">
              <Upload className="w-4 h-4" />
              Cargar flujo
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => navigate("/usuarios")} className="gap-2">
              <Users className="w-4 h-4" />
              Gestionar usuarios
            </DropdownMenuItem>
          </>
        )}

        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => void handleSignOut()} className="gap-2">
          <LogOut className="w-4 h-4" />
          Cerrar Sesión
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    <AlertDialog open={confirmSignOutOpen} onOpenChange={setConfirmSignOutOpen}>
      <AlertDialogContent data-square-modal="">
        <AlertDialogHeader>
          <AlertDialogTitle>Operaciones de Bitácora sin sincronizar</AlertDialogTitle>
          <AlertDialogDescription>
            Hay {pendingOutboxCount} operación{pendingOutboxCount === 1 ? "" : "es"} de Bitácora sin sincronizar. Si cierras sesión ahora se descartarán los datos locales pendientes; si cancelas conservarás todo para volver a Bitácora y sincronizar.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            onClick={() => {
              setConfirmSignOutOpen(false);
              void finishSignOut();
            }}
          >
            Descartar y cerrar sesión
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </>
  );
}
