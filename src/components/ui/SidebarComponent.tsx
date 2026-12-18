import { useCallback, useMemo, useState } from "react";
import { useConvexAuth, useQuery } from "convex/react";
import { ChevronRight, X } from "lucide-react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { api } from "../../../convex/_generated/api";
import { Button } from "@/components/ui/button";
import { SheetClose } from "@/components/ui/sheet";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/Sidebar";
import { useProjectDocumentNavigation } from "@/hooks/project-document-navigation";
import { preloadRoute } from "@/lib/route-preload";
import { cn } from "@/lib/utils";
import {
  getFirstMenuItemForRole,
  getProjectMenuItemsForRole,
} from "./sidebar/sidebar-menus";
import { SidebarDocumentTreeSection } from "./sidebar/SidebarDocumentTreeSection";
import { SidebarGlobalMenu } from "./sidebar/SidebarGlobalMenu";
import { RequisicionNotificationDot, RfiNotificationDot } from "./sidebar/SidebarNotificationDots";
import { SidebarPlanTreeSection } from "./sidebar/SidebarPlanTreeSection";
import { SidebarProjectSelector } from "./sidebar/SidebarProjectSelector";
import { SidebarUserCard } from "./sidebar/SidebarUserCard";
import { WorkspaceSelector, workspaceUiEnabled } from "@/components/Auth/WorkspaceGate";
import RouteErrorBoundary from "@/components/ui/RouteErrorBoundary";

function AuthenticatedSidebar() {
  const location = useLocation();
  const navigate = useNavigate();
  const { isMobile } = useSidebar();
  const { proyectoId } = useParams<{ proyectoId?: string }>();
  const [isDocumentsNavigationExpanded, setIsDocumentsNavigationExpanded] =
    useState(true);
  const [isPlansNavigationExpanded, setIsPlansNavigationExpanded] =
    useState(true);

  const desarrollos = useQuery(api.desarrollos.getAll);
  const currentUser = useQuery(api.users.getCurrentUser);
  const setCurrentDocumentFolder = useProjectDocumentNavigation(
    (state) => state.setCurrentFolder,
  );

  const filteredProjects = useMemo(
    () =>
      (desarrollos || []).filter((proyecto) => {
        if (currentUser?.role === "admin") return true;
        if (
          currentUser?.role === "user" ||
          currentUser?.role === "contratista" ||
          currentUser?.role === "finance" ||
          currentUser?.role === "almacenista" ||
          currentUser?.role === "viewer"
        ) {
          return (currentUser?.allowed_desarrollos || []).includes(proyecto._id);
        }
        return true;
      }),
    [currentUser?.allowed_desarrollos, currentUser?.role, desarrollos],
  );

  const currentProject = useMemo(
    () => filteredProjects.find((project) => project._id === proyectoId),
    [filteredProjects, proyectoId],
  );

  const isCurrentProjectDocuments = Boolean(
    currentProject &&
      location.pathname.startsWith(`/proyecto/${currentProject._id}/documentos`),
  );
  const isCurrentProjectPlans = Boolean(
    currentProject &&
      location.pathname.startsWith(`/proyecto/${currentProject._id}/planos`),
  );

  const currentProjectMenuItems = useMemo(
    () => getProjectMenuItemsForRole(currentUser?.role),
    [currentUser?.role],
  );

  const handleProjectSelect = useCallback(
    (id: string) => {
      navigate(`/proyecto/${id}/${getFirstMenuItemForRole(currentUser?.role)}`);
    },
    [currentUser?.role, navigate],
  );

  const isActive = useCallback(
    (path: string) => {
      if (path === "/") return location.pathname === "/";
      return location.pathname.startsWith(path);
    },
    [location.pathname],
  );

  return (
    <Sidebar collapsible="icon" className="bg-card border-r border-border">
      <SidebarHeader className="p-4 gap-3 group-data-[collapsible=icon]:p-2">
        {workspaceUiEnabled && <WorkspaceSelector />}
        <div className="flex items-center space-x-2 group-data-[collapsible=icon]:flex-col group-data-[collapsible=icon]:space-x-0 group-data-[collapsible=icon]:space-y-2">
          <img src="/OGC-LOGO.svg" className="w-4 shrink-0" alt="Logo" />

          <SidebarProjectSelector
            activeProject={currentProject}
            filteredProjects={filteredProjects}
            activeProjectId={proyectoId}
            onProjectSelect={handleProjectSelect}
          />

          {isMobile && (
            <SheetClose asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Cerrar menú"
                className="h-11 w-11 shrink-0 lg:hidden"
              >
                <X className="h-4 w-4" />
              </Button>
            </SheetClose>
          )}
        </div>
      </SidebarHeader>

      <SidebarContent>
        {currentProject && (
          <SidebarGroup className="text-left">
            <SidebarGroupContent>
              <SidebarMenu>
                {currentProjectMenuItems.map((item) => {
                  const isExpandableDocumentsItem =
                    item.id === "documentos" && isCurrentProjectDocuments;
                  const isExpandablePlansItem =
                    item.id === "planos" && isCurrentProjectPlans;
                  const isExpandableItem =
                    isExpandableDocumentsItem || isExpandablePlansItem;
                  const isNavigationExpanded = isExpandableDocumentsItem
                    ? isDocumentsNavigationExpanded
                    : isPlansNavigationExpanded;

                  return (
                    <SidebarMenuItem key={item.id}>
                      <SidebarMenuButton
                        asChild
                        tooltip={item.label}
                        className={cn(
                          "px-3 py-2 text-sm transition-colors",
                          isExpandableItem && "gap-0",
                          item.disabled
                            ? "text-disabled-foreground cursor-not-allowed"
                            : "",
                          isActive(`/proyecto/${currentProject._id}/${item.path}`)
                            ? "text-foreground bg-muted font-medium"
                            : "text-muted-foreground hover:text-foreground hover:bg-background",
                        )}
                      >
                        {isExpandableItem ? (
                          <div>
                            <Link
                              className="flex h-full min-w-0 flex-1 items-center gap-2 text-sm"
                              to={`/proyecto/${currentProject._id}/${item.path}`}
                              onMouseEnter={() =>
                                preloadRoute(
                                  `/proyecto/${currentProject._id}/${item.path}`,
                                )
                              }
                              onFocus={() =>
                                preloadRoute(
                                  `/proyecto/${currentProject._id}/${item.path}`,
                                )
                              }
                              onClick={() => {
                                if (isExpandableDocumentsItem) {
                                  setCurrentDocumentFolder(
                                    currentProject._id,
                                    undefined,
                                  );
                                }
                              }}
                            >
                              <item.icon className="size-4 shrink-0" />
                              <span className="min-w-0 flex-1 truncate">
                                {item.label}
                              </span>
                            </Link>
                            <button
                              type="button"
                              className="flex size-6 shrink-0 items-center justify-center rounded-sm text-subtle-foreground hover:bg-disabled hover:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                              onClick={() => {
                                if (isExpandableDocumentsItem) {
                                  setIsDocumentsNavigationExpanded(
                                    (current) => !current,
                                  );
                                } else {
                                  setIsPlansNavigationExpanded(
                                    (current) => !current,
                                  );
                                }
                              }}
                              aria-expanded={isNavigationExpanded}
                              aria-label={`${isNavigationExpanded ? "Colapsar" : "Expandir"} ${item.label}`}
                            >
                              <ChevronRight
                                className={cn(
                                  "size-3.5 transition-transform",
                                  isNavigationExpanded && "rotate-90",
                                )}
                              />
                            </button>
                          </div>
                        ) : (
                          <Link
                            to={`/proyecto/${currentProject._id}/${item.path}`}
                            onMouseEnter={() =>
                              preloadRoute(
                                `/proyecto/${currentProject._id}/${item.path}`,
                              )
                            }
                            onFocus={() =>
                              preloadRoute(
                                `/proyecto/${currentProject._id}/${item.path}`,
                              )
                            }
                            onClick={() => {
                              if (item.id === "documentos") {
                                setCurrentDocumentFolder(
                                  currentProject._id,
                                  undefined,
                                );
                              }
                            }}
                          >
                            <item.icon className="w-4 h-4" />
                            <span className="flex items-center justify-between w-full">
                              {item.label}
                              {item.id === "requisiciones" && (
                                <RouteErrorBoundary fallback={null} resetKey={currentProject._id}>
                                  <RequisicionNotificationDot
                                    proyectoId={currentProject._id}
                                    userId={currentUser?._id}
                                    userRole={currentUser?.role}
                                  />
                                </RouteErrorBoundary>
                              )}
                              {item.id === "rfis" && (
                                <RouteErrorBoundary fallback={null} resetKey={currentProject._id}>
                                  <RfiNotificationDot proyectoId={currentProject._id} />
                                </RouteErrorBoundary>
                              )}
                            </span>
                          </Link>
                        )}
                      </SidebarMenuButton>
                      {isExpandableDocumentsItem && (
                        <RouteErrorBoundary fallback={null} resetKey={currentProject._id}>
                          <SidebarDocumentTreeSection
                            projectId={currentProject._id}
                            userRole={currentUser?.role}
                            isVisible={isDocumentsNavigationExpanded}
                          />
                        </RouteErrorBoundary>
                      )}
                      {isExpandablePlansItem && (
                        <RouteErrorBoundary fallback={null} resetKey={currentProject._id}>
                          <SidebarPlanTreeSection
                            projectId={currentProject._id}
                            isVisible={isPlansNavigationExpanded}
                          />
                        </RouteErrorBoundary>
                      )}
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}
      </SidebarContent>

      <SidebarGlobalMenu role={currentUser?.role} isActive={isActive} />

      <SidebarFooter
        className={cn(
          "border-t border-border p-2",
          currentUser?.role === "admin" && "mt-6",
        )}
      >
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarUserCard role={currentUser?.role} />
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

export default function SidebarComponent() {
  const { isAuthenticated, isLoading: authLoading } = useConvexAuth();

  if (!isAuthenticated && !authLoading) {
    return null;
  }

  if (authLoading) {
    return (
      <Sidebar collapsible="icon" className="bg-card border-r border-border">
        <SidebarHeader className="p-4 gap-3 group-data-[collapsible=icon]:p-2">
          <div className="flex items-center space-x-2">
            <img src="/OGC-LOGO.svg" className="w-4 shrink-0" alt="Logo" />
          </div>
        </SidebarHeader>
        <SidebarContent />
        <SidebarRail />
      </Sidebar>
    );
  }

  return <AuthenticatedSidebar />;
}
