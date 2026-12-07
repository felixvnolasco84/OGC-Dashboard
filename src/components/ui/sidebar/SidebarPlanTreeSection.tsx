import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { ChevronRight, Folder, FolderOpen } from "lucide-react";
import { useNavigate } from "react-router";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from "@/components/ui/Sidebar";
import { useProjectPlanNavigation } from "@/hooks/project-plan-navigation";
import { planDirectorySegments, planPathsMatch } from "@/lib/plan-folder-navigation";
import { cn } from "@/lib/utils";

type ProjectPlanFolder = {
  _id: Id<"plano_carpetas">;
  nombre: string;
};

type ProjectPlan = {
  carpeta_id?: Id<"plano_carpetas">;
  ruta_relativa?: string;
};

type ProjectPlanFolderNode = {
  folderId: Id<"plano_carpetas">;
  key: string;
  level: number;
  name: string;
  path: string[];
};

export function SidebarPlanTreeSection({
  projectId,
  isVisible,
}: {
  projectId: Id<"desarrollos">;
  isVisible: boolean;
}) {
  const navigate = useNavigate();
  const planNavigation = useProjectPlanNavigation();
  const planFolders = useQuery(api.planos.getFoldersByProject, {
    proyecto: projectId,
  });
  const projectPlans = useQuery(api.planos.getByProject, {
    proyecto: projectId,
  });

  const activeFolderId =
    planNavigation.projectId === projectId ? planNavigation.folderId : undefined;
  const activePath =
    planNavigation.projectId === projectId ? planNavigation.path : [];

  const folders = (planFolders || []) as ProjectPlanFolder[];
  const plans = (projectPlans || []) as ProjectPlan[];
  const isLoading = planFolders === undefined || projectPlans === undefined;

  const [collapsedFolderKeys, setCollapsedFolderKeys] = useState<Set<string>>(
    () => new Set(),
  );

  const navigation = useMemo(() => {
    const childrenByParent = new Map<string, ProjectPlanFolderNode[]>();
    const directPlanCounts = new Map<string, number>();
    const nodeByKey = new Map<string, ProjectPlanFolderNode>();

    const addChild = (parentKey: string, node: ProjectPlanFolderNode) => {
      const siblings = childrenByParent.get(parentKey) || [];
      if (!siblings.some((sibling) => sibling.key === node.key)) {
        siblings.push(node);
        childrenByParent.set(parentKey, siblings);
      }
      nodeByKey.set(node.key, node);
    };

    folders.forEach((folder) => {
      addChild("root", {
        folderId: folder._id,
        key: folder._id,
        level: 0,
        name: folder.nombre,
        path: [],
      });
    });

    plans.forEach((plan) => {
      if (!plan.carpeta_id) {
        directPlanCounts.set("root", (directPlanCounts.get("root") || 0) + 1);
        return;
      }

      const rootNode = nodeByKey.get(plan.carpeta_id);
      if (!rootNode) return;
      const directory = planDirectorySegments(plan);
      if (directory.length === 0) {
        directPlanCounts.set(
          rootNode.key,
          (directPlanCounts.get(rootNode.key) || 0) + 1,
        );
        return;
      }

      let parentKey = rootNode.key;
      directory.forEach((segment, index) => {
        const path = directory.slice(0, index + 1);
        const key = `${plan.carpeta_id}/${path.join("/")}`;
        if (!nodeByKey.get(key)) {
          addChild(parentKey, {
            folderId: plan.carpeta_id!,
            key,
            level: index + 1,
            name: segment,
            path,
          });
        }
        parentKey = key;
      });
      directPlanCounts.set(parentKey, (directPlanCounts.get(parentKey) || 0) + 1);
    });

    childrenByParent.forEach((siblings) => {
      siblings.sort((left, right) => left.name.localeCompare(right.name, "es"));
    });

    const flattenedNodes: ProjectPlanFolderNode[] = [];
    const walk = (parentKey: string) => {
      (childrenByParent.get(parentKey) || []).forEach((node) => {
        flattenedNodes.push(node);
        if (!collapsedFolderKeys.has(node.key)) walk(node.key);
      });
    };
    walk("root");

    const getItemCount = (key: string) =>
      (directPlanCounts.get(key) || 0) + (childrenByParent.get(key)?.length || 0);

    return {
      childCounts: new Map(
        Array.from(childrenByParent, ([key, children]) => [key, children.length]),
      ),
      flattenedNodes,
      getItemCount,
    };
  }, [collapsedFolderKeys, folders, plans]);

  const toggleFolder = (key: string) => {
    setCollapsedFolderKeys((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleLocationSelect = (
    folderId?: Id<"plano_carpetas">,
    path?: string[],
  ) => {
    planNavigation.setCurrentLocation(projectId, folderId, path);
    navigate(`/proyecto/${projectId}/planos`);
  };

  return (
    <SidebarMenuSub
      className={cn(
        "mt-1 max-h-[min(45vh,28rem)] overflow-y-auto pr-1",
        !isVisible && "hidden",
      )}
    >
      <SidebarMenuSubItem>
        <SidebarMenuSubButton asChild size="sm" isActive={!activeFolderId}>
          <div className="gap-0 px-1">
            {(navigation.childCounts.get("root") || 0) > 0 ? (
              <button
                type="button"
                className="flex size-6 shrink-0 items-center justify-center rounded-sm text-subtle-foreground hover:bg-disabled hover:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                onClick={() => toggleFolder("root")}
                aria-expanded={!collapsedFolderKeys.has("root")}
                aria-label={`${collapsedFolderKeys.has("root") ? "Expandir" : "Colapsar"} Biblioteca de planos`}
              >
                <ChevronRight
                  className={cn(
                    "size-3.5 transition-transform",
                    !collapsedFolderKeys.has("root") && "rotate-90",
                  )}
                />
              </button>
            ) : (
              <span className="size-6 shrink-0" aria-hidden="true" />
            )}
            <button
              type="button"
              className="flex h-full min-w-0 flex-1 items-center gap-2 px-1 text-left text-xs"
              onClick={() => handleLocationSelect()}
            >
              <FolderOpen className="size-4 shrink-0" />
              <span className="truncate">Biblioteca</span>
              <span className="ml-auto text-2xs tabular-nums text-subtle-foreground">
                {navigation.getItemCount("root")}
              </span>
            </button>
          </div>
        </SidebarMenuSubButton>
      </SidebarMenuSubItem>

      {!collapsedFolderKeys.has("root") &&
        (isLoading ? (
          <SidebarMenuSubItem className="px-2 py-1 text-xs text-subtle-foreground">
            Cargando carpetas...
          </SidebarMenuSubItem>
        ) : navigation.flattenedNodes.length === 0 ? (
          <SidebarMenuSubItem className="px-2 py-1 text-xs text-subtle-foreground">
            Sin carpetas
          </SidebarMenuSubItem>
        ) : (
          navigation.flattenedNodes.map((node) => {
            const hasChildren = (navigation.childCounts.get(node.key) || 0) > 0;
            const isExpanded = !collapsedFolderKeys.has(node.key);
            const isActive =
              activeFolderId === node.folderId &&
              planPathsMatch(activePath, node.path);

            return (
              <SidebarMenuSubItem key={node.key}>
                <SidebarMenuSubButton asChild size="sm" isActive={isActive}>
                  <div
                    className="gap-0 px-1"
                    style={{ paddingLeft: `${0.25 + node.level * 0.75}rem` }}
                  >
                    {hasChildren ? (
                      <button
                        type="button"
                        className="flex size-6 shrink-0 items-center justify-center rounded-sm text-subtle-foreground hover:bg-disabled hover:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                        onClick={() => toggleFolder(node.key)}
                        aria-expanded={isExpanded}
                        aria-label={`${isExpanded ? "Colapsar" : "Expandir"} ${node.name}`}
                      >
                        <ChevronRight
                          className={cn(
                            "size-3.5 transition-transform",
                            isExpanded && "rotate-90",
                          )}
                        />
                      </button>
                    ) : (
                      <span className="size-6 shrink-0" aria-hidden="true" />
                    )}
                    <button
                      type="button"
                      className="flex h-full min-w-0 flex-1 items-center gap-2 px-1 text-left text-xs"
                      onClick={() => handleLocationSelect(node.folderId, node.path)}
                      title={node.name}
                    >
                      <Folder className="size-4 shrink-0" />
                      <span className="truncate">{node.name}</span>
                      <span className="ml-auto text-2xs tabular-nums text-subtle-foreground">
                        {navigation.getItemCount(node.key)}
                      </span>
                    </button>
                  </div>
                </SidebarMenuSubButton>
              </SidebarMenuSubItem>
            );
          })
        ))}
    </SidebarMenuSub>
  );
}
