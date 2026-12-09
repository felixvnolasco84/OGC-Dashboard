import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { Link, MemoryRouter, Route, Routes } from "react-router";
import { Toaster } from "sonner";
import { Plus } from "lucide-react";
import { TooltipProvider } from "../../src/components/ui/tooltip";
import { Button } from "../../src/components/ui/button";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
} from "../../src/components/ui/Sidebar";
import { SidebarGlobalMenu } from "../../src/components/ui/sidebar/SidebarGlobalMenu";
import {
  RequisicionNotificationDot,
  RfiNotificationDot,
} from "../../src/components/ui/sidebar/SidebarNotificationDots";
import { getProjectMenuItemsForRole } from "../../src/components/ui/sidebar/sidebar-menus";
import NotificationCenter from "../../src/components/notifications/NotificationCenter";
import { useNotificationCenter } from "../../src/hooks/use-notification-center";
import RFIListPage from "../../src/pages/RFIs/RFIListPage";
import {
  buildRfiEmailMockData,
  renderRfiEmail,
} from "../../convex/rfiEmailTemplates";
import type { Id } from "../../convex/_generated/dataModel";
import "../../src/index.css";
import "../../src/responsive.css";

function CenterEvidenceView({
  initialFilter = "all",
  mode = "header",
}: {
  initialFilter?: "all" | "tareas";
  mode?: "header" | "tareas";
}) {
  const openCenter = useNotificationCenter((state) => state.openCenter);
  useEffect(() => {
    openCenter(initialFilter);
  }, [initialFilter, openCenter]);

  return (
    <div className="min-h-screen bg-card">
      <div className="flex h-11 items-center justify-between border-b border-border bg-card px-4">
        <span className="text-sm font-medium text-foreground">
          OGC · Torre Norte
        </span>
        <NotificationCenter global iconOnly />
      </div>

      {mode === "tareas" ? (
        <div className="px-10 py-8">
          <div className="flex items-end justify-between border-b border-border pb-6">
            <div>
              <p className="text-sm text-muted-foreground">General</p>
              <h1 className="mt-1 text-3xl font-normal text-foreground">
                Tareas
              </h1>
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="action"
                onClick={() => openCenter("tareas")}
                className="relative rounded-sm border-border bg-card font-normal text-muted-foreground shadow-none"
              >
                <span className="h-3 w-3 rounded-full bg-success" />
                Notificaciones
                <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-success px-1.5 text-xs font-medium text-on-color">
                  2
                </span>
              </Button>
              <Button
                variant="outline"
                size="action"
                className="rounded-sm border-border bg-card font-normal text-muted-foreground shadow-none"
              >
                <Plus className="h-5 w-5 text-muted-foreground" />
                Nueva tarea
              </Button>
            </div>
          </div>
          <div className="mt-6 space-y-2 text-sm text-muted-foreground">
            <div className="rounded-sm border border-border bg-card p-4">
              Validar estimación hidráulica · En progreso · Torre Norte
            </div>
            <div className="rounded-sm border border-border bg-card p-4">
              Minuta semanal de obra · Pendiente · Torre Norte
            </div>
          </div>
        </div>
      ) : (
        <main className="mx-auto max-w-4xl space-y-3 p-10">
          <h1 className="text-2xl font-normal text-foreground">
            Resumen del proyecto
          </h1>
          <p className="text-sm text-muted-foreground">
            Bandeja unificada de menciones, tareas, RFIs, requisiciones y planos.
          </p>
        </main>
      )}
    </div>
  );
}

function RfisSidebarEvidenceView() {
  const menuItems = getProjectMenuItemsForRole("admin");
  const projectId = "proj-1" as Id<"desarrollos">;

  return (
    <SidebarProvider className="bg-card">
      <Sidebar collapsible="none" className="border-r border-border bg-card">
        <SidebarHeader className="gap-3 p-4">
          <div className="flex items-center gap-2">
            <img src="/OGC-LOGO.svg" className="w-4 shrink-0" alt="OGC" />
            <span className="truncate text-sm font-medium text-foreground">
              Torre Norte
            </span>
          </div>
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup className="text-left">
            <SidebarGroupContent>
              <SidebarMenu>
                {menuItems.map((item) => (
                  <SidebarMenuItem key={item.id}>
                    <SidebarMenuButton
                      asChild
                      className={
                        item.id === "rfis"
                          ? "bg-muted px-3 py-2 text-sm font-medium text-foreground"
                          : "px-3 py-2 text-sm text-muted-foreground"
                      }
                    >
                      <Link to={`/proyecto/proj-1/${item.path}`}>
                        <item.icon className="h-4 w-4" />
                        <span className="flex w-full items-center justify-between">
                          {item.label}
                          {item.id === "requisiciones" && (
                            <RequisicionNotificationDot
                              proyectoId={projectId}
                              userId={"user-ana" as Id<"users">}
                              userRole="admin"
                            />
                          )}
                          {item.id === "rfis" && (
                            <RfiNotificationDot proyectoId={projectId} />
                          )}
                        </span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarGlobalMenu
          role="admin"
          isActive={(path) => path === "/proyecto/proj-1/rfis"}
        />
      </Sidebar>
      <main className="min-w-0 flex-1 overflow-auto">
        <Routes>
          <Route path="/proyecto/:proyectoId/rfis" element={<RFIListPage />} />
        </Routes>
      </main>
    </SidebarProvider>
  );
}

function EmailEvidenceView() {
  const data = buildRfiEmailMockData(
    "submitted_for_review",
    { current: 1, total: 9 },
    {
      recipientName: "Ana López",
      actorName: "Carla Ruiz",
      projectName: "Torre Norte",
      rfiCode: "RFI-014",
      rfiSubject: "Confirmación de armado en losa nivel 3",
      rfiQuestion:
        "Confirmar si se mantiene varilla del #5 @ 15 cm en zona norte según plano E-04.",
      statusLabel: "En revisión",
      dueDate: "2026-12-12",
      logoUrl: "/OGC-LOGO.svg",
      rfiUrl: "https://dashboard.ogc.mx/proyecto/proj-1/rfis/rfi-14",
      mockPosition: undefined,
    },
  );
  const html = renderRfiEmail(data);

  return (
    <iframe
      title="Vista previa de correo RFI"
      srcDoc={html}
      className="h-screen w-full border-0"
    />
  );
}

function PreviewApp() {
  const params = new URLSearchParams(window.location.search);
  const view = params.get("view") || "center";

  const initialEntry =
    view === "rfis" ? "/proyecto/proj-1/rfis?tab=unread" : "/";

  return (
    <TooltipProvider>
      <MemoryRouter initialEntries={[initialEntry]}>
        {view === "center" && <CenterEvidenceView initialFilter="all" mode="header" />}
        {view === "tareas" && <CenterEvidenceView initialFilter="tareas" mode="tareas" />}
        {view === "rfis" && <RfisSidebarEvidenceView />}
        {view === "email" && <EmailEvidenceView />}
      </MemoryRouter>
      <Toaster />
    </TooltipProvider>
  );
}

createRoot(document.getElementById("root")!).render(<PreviewApp />);
