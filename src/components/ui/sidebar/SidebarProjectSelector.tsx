import { useMemo } from "react";
import { useQuery } from "convex/react";
import { ChevronRight, ChevronsUpDown, Folder, MapPin } from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from "@/components/ui/Sidebar";
import {
  DEFAULT_PROJECT_LOCATIONS,
  NO_PROJECT_LOCATION,
  NO_PROJECT_LOCATION_LABEL,
  type ProjectLocationOption,
} from "@/lib/project-locations";
import { cn } from "@/lib/utils";

export type ProjectOption = {
  _id: string;
  nombre: string;
  ubicacion?: string;
};

type LocationProjectGroup = {
  id: string;
  title: string;
  projects: ProjectOption[];
};

function groupProjectsByLocation(
  projects: ProjectOption[],
  locations: readonly ProjectLocationOption[],
): LocationProjectGroup[] {
  const locationOptions: ProjectLocationOption[] = [
    ...locations,
    { key: NO_PROJECT_LOCATION, name: NO_PROJECT_LOCATION_LABEL, order: Number.MAX_SAFE_INTEGER },
  ];

  return locationOptions
    .map((location) => {
      const groupedProjects = projects
        .filter((project) =>
          location.key === NO_PROJECT_LOCATION
            ? !project.ubicacion
            : project.ubicacion === location.key,
        )
        .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));

      return {
        id: location.key,
        title: location.name,
        projects: groupedProjects,
      };
    })
    .filter((group) => group.projects.length > 0);
}

function ProjectMenuItems({
  projects,
  activeProjectId,
  onProjectSelect,
}: {
  projects: ProjectOption[];
  activeProjectId?: string;
  onProjectSelect: (id: string) => void;
}) {
  return (
    <SidebarMenuSub className="mb-1 ml-5 mr-0 mt-1">
      {projects.map((project) => (
        <SidebarMenuSubItem key={project._id}>
          <DropdownMenuItem asChild>
            <SidebarMenuSubButton
              asChild
              isActive={project._id === activeProjectId}
              size="md"
              className="h-8 cursor-pointer"
            >
              <button type="button" onClick={() => onProjectSelect(project._id)}>
                <Folder className="h-4 w-4" />
                <span>{project.nombre}</span>
              </button>
            </SidebarMenuSubButton>
          </DropdownMenuItem>
        </SidebarMenuSubItem>
      ))}
    </SidebarMenuSub>
  );
}

function ProjectSelectorDropdownContent({
  filteredProjects,
  activeProjectId,
  onProjectSelect,
}: {
  filteredProjects: ProjectOption[];
  activeProjectId?: string;
  onProjectSelect: (id: string) => void;
}) {
  const projectLocations = useQuery(api.project_locations.list);
  const groups = useMemo(
    () =>
      groupProjectsByLocation(
        filteredProjects,
        projectLocations || DEFAULT_PROJECT_LOCATIONS,
      ),
    [filteredProjects, projectLocations],
  );

  if (filteredProjects.length === 0) {
    return null;
  }

  return (
    <>
      <DropdownMenuLabel>Proyectos</DropdownMenuLabel>
      <SidebarMenu className="gap-0.5 px-1">
        {groups.map((group, index) => {
          const hasActiveProject = group.projects.some(
            (project) => project._id === activeProjectId,
          );

          return (
            <Collapsible
              key={group.id}
              asChild
              defaultOpen={hasActiveProject || (!activeProjectId && index === 0)}
              className="group/location-collapsible"
            >
              <SidebarMenuItem>
                <CollapsibleTrigger asChild>
                  <SidebarMenuButton
                    type="button"
                    tooltip={group.title}
                    className="h-auto min-h-10 items-start py-2"
                  >
                    <MapPin className="mt-0.5 h-4 w-4 text-muted-foreground" />
                    <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
                      <span className="w-full truncate text-sm font-medium text-foreground">
                        {group.title}
                      </span>
                      <span className="w-full truncate text-xs font-normal text-muted-foreground">
                        {group.projects.length} proyecto{group.projects.length === 1 ? "" : "s"}
                      </span>
                    </span>
                    <ChevronRight className="ml-auto mt-0.5 h-4 w-4 text-subtle-foreground transition-transform group-data-[state=open]/location-collapsible:rotate-90" />
                  </SidebarMenuButton>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <ProjectMenuItems
                    projects={group.projects}
                    activeProjectId={activeProjectId}
                    onProjectSelect={onProjectSelect}
                  />
                </CollapsibleContent>
              </SidebarMenuItem>
            </Collapsible>
          );
        })}
      </SidebarMenu>
    </>
  );
}

export function SidebarProjectSelector({
  activeProject,
  filteredProjects,
  activeProjectId,
  onProjectSelect,
}: {
  activeProject?: ProjectOption;
  filteredProjects: ProjectOption[];
  activeProjectId?: string;
  onProjectSelect: (id: string) => void;
}) {
  return (
    <SidebarMenu className="min-w-0">
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              aria-label={activeProject?.nombre || "Seleccionar proyecto"}
              tooltip={activeProject?.nombre || "Seleccionar proyecto"}
              className={cn(
                "data-[state=open]:bg-muted",
                activeProject ? "w-full" : "h-9 w-9 justify-center",
              )}
            >
              <Folder className="w-4 h-4 text-muted-foreground flex-shrink-0" />
              {activeProject && (
                <>
                  <div className="flex min-w-0 flex-col gap-0.5 leading-none text-left group-data-[collapsible=icon]:hidden">
                    <span className="font-semibold truncate text-sm">
                      {activeProject.nombre}
                    </span>
                    <span className="text-xs text-muted-foreground">Proyecto</span>
                  </div>
                  <ChevronsUpDown className="ml-auto w-4 h-4 text-subtle-foreground group-data-[collapsible=icon]:hidden" />
                </>
              )}
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="max-h-[72vh] w-[--radix-dropdown-menu-trigger-width] min-w-56 overflow-y-auto"
            side="bottom"
            align="start"
            sideOffset={4}
          >
            <ProjectSelectorDropdownContent
              filteredProjects={filteredProjects}
              activeProjectId={activeProjectId}
              onProjectSelect={onProjectSelect}
            />
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
