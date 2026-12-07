import { useMemo, useRef, useState } from "react";
import { useQuery } from "convex/react";
import {
  ChevronRight,
  Edit3,
  Folder,
  FolderInput,
  MoreHorizontal,
  Trash2,
} from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from "@/components/ui/Sidebar";
import {
  useProjectDocumentNavigation,
  type ProjectDocumentFolderAction,
} from "@/hooks/project-document-navigation";
import {
  projectDocumentCounts,
  projectDocumentFolders,
} from "@/lib/project-document-folders";
import { cn } from "@/lib/utils";

type ProjectDocumentFolder = {
  _id: Id<"document_folders">;
  nombre: string;
  parent_folder_id?: Id<"document_folders">;
};

function DocumentFolderActionMenu({
  folder,
  onAction,
}: {
  folder: ProjectDocumentFolder;
  onAction: (
    folderId: Id<"document_folders">,
    action: ProjectDocumentFolderAction,
    trigger: HTMLButtonElement,
  ) => void;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const pendingAction = useRef<ProjectDocumentFolderAction | null>(null);
  const { isMobile } = useSidebar();
  const label = `Acciones de la carpeta ${folder.nombre}`;

  return (
    <DropdownMenu
      onOpenChange={(open) => {
        if (open) pendingAction.current = null;
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button
          ref={triggerRef}
          type="button"
          variant="ghost"
          size="icon"
          className="h-11 w-11 shrink-0 rounded-sm text-muted-foreground md:h-7 md:w-7"
          aria-label={label}
          onClick={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          <MoreHorizontal className="size-4" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={isMobile ? "end" : "start"}
        side={isMobile ? "bottom" : "right"}
        className="w-56 max-w-[calc(100vw-1rem)] rounded-sm"
        collisionPadding={8}
        aria-label={label}
        onCloseAutoFocus={(event) => {
          const action = pendingAction.current;
          pendingAction.current = null;
          const trigger = triggerRef.current;
          if (!action || !trigger?.isConnected) return;
          event.preventDefault();
          trigger.focus();
          onAction(folder._id, action, trigger);
        }}
      >
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
          Organizar
        </DropdownMenuLabel>
        <DropdownMenuGroup>
          <DropdownMenuItem
            className="min-h-11"
            onSelect={() => {
              pendingAction.current = "rename";
            }}
          >
            <Edit3 aria-hidden="true" />
            Renombrar
          </DropdownMenuItem>
          <DropdownMenuItem
            className="min-h-11"
            onSelect={() => {
              pendingAction.current = "move";
            }}
          >
            <FolderInput aria-hidden="true" />
            Mover
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="min-h-11"
          variant="destructive"
          onSelect={() => {
            pendingAction.current = "delete";
          }}
        >
          <Trash2 aria-hidden="true" />
          Eliminar
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function SidebarDocumentTreeSection({
  projectId,
  userRole,
  isVisible,
}: {
  projectId: Id<"desarrollos">;
  userRole?: string;
  isVisible: boolean;
}) {
  const documentNavigation = useProjectDocumentNavigation();
  const canReadProjectDocuments = useQuery(api.users.hasAccessToDesarrollo, {
    desarrolloId: projectId,
  });
  const documentMetadata = useQuery(
    api.documentos.getProjectFileManagerMetadata,
    canReadProjectDocuments === true ? { proyecto: projectId } : "skip",
  );

  const activeFolderId =
    documentNavigation.projectId === projectId
      ? documentNavigation.folderId
      : undefined;

  const folders = useMemo(
    () =>
      projectDocumentFolders(
        (documentMetadata?.folders || []) as ProjectDocumentFolder[],
        documentMetadata?.projectRootFolderId,
      ),
    [documentMetadata?.folders, documentMetadata?.projectRootFolderId],
  );

  const documentCountsByFolder = useMemo(
    () =>
      projectDocumentCounts(
        documentMetadata?.documentCountsByFolder || {},
        documentMetadata?.projectRootFolderId,
      ),
    [documentMetadata?.documentCountsByFolder, documentMetadata?.projectRootFolderId],
  );

  const [collapsedFolderIds, setCollapsedFolderIds] = useState<Set<string>>(
    () => new Set(),
  );

  const flattenedFolders = useMemo(() => {
    const foldersByParent = new Map<string, ProjectDocumentFolder[]>();
    folders.forEach((folder) => {
      const parentKey = folder.parent_folder_id || "root";
      const siblings = foldersByParent.get(parentKey) || [];
      siblings.push(folder);
      foldersByParent.set(parentKey, siblings);
    });
    foldersByParent.forEach((siblings) => {
      siblings.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
    });

    const result: Array<{ folder: ProjectDocumentFolder; level: number }> = [];
    const walk = (parentId: string, level: number) => {
      (foldersByParent.get(parentId) || []).forEach((folder) => {
        result.push({ folder, level });
        if (!collapsedFolderIds.has(folder._id)) {
          walk(folder._id, level + 1);
        }
      });
    };
    walk("root", 0);
    return result;
  }, [collapsedFolderIds, folders]);

  const childFolderCounts = useMemo(() => {
    const counts = new Map<string, number>();
    folders.forEach((folder) => {
      const parentKey = folder.parent_folder_id || "root";
      counts.set(parentKey, (counts.get(parentKey) || 0) + 1);
    });
    return counts;
  }, [folders]);

  const getItemCount = (folderId: string) =>
    (documentCountsByFolder[folderId] || 0) + (childFolderCounts.get(folderId) || 0);

  const toggleFolder = (folderId: string) => {
    setCollapsedFolderIds((current) => {
      const next = new Set(current);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  };

  const canOrganizeFolders =
    canReadProjectDocuments === true &&
    Boolean(userRole) &&
    userRole !== "viewer" &&
    userRole !== "almacenista";

  const isLoading = documentMetadata === undefined;

  return (
    <SidebarMenuSub
      className={cn(
        "mt-1 max-h-[min(45vh,28rem)] overflow-y-auto pr-1",
        !isVisible && "hidden",
      )}
    >
      {isLoading ? (
        <SidebarMenuSubItem className="px-2 py-1 text-xs text-subtle-foreground">
          Cargando carpetas...
        </SidebarMenuSubItem>
      ) : flattenedFolders.length === 0 ? (
        <SidebarMenuSubItem className="px-2 py-1 text-xs text-subtle-foreground">
          Sin carpetas
        </SidebarMenuSubItem>
      ) : (
        flattenedFolders.map(({ folder, level }) => {
          const hasChildren = (childFolderCounts.get(folder._id) || 0) > 0;
          const isExpanded = !collapsedFolderIds.has(folder._id);

          return (
            <SidebarMenuSubItem key={folder._id}>
              <SidebarMenuSubButton
                asChild
                size="sm"
                isActive={activeFolderId === folder._id}
              >
                <div
                  className="h-11 gap-0 px-1 md:h-8"
                  style={{ paddingLeft: `${0.25 + level * 0.75}rem` }}
                >
                  {hasChildren ? (
                    <button
                      type="button"
                      className="flex size-6 shrink-0 items-center justify-center rounded-sm text-subtle-foreground hover:bg-disabled hover:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                      onClick={() => toggleFolder(folder._id)}
                      aria-expanded={isExpanded}
                      aria-label={`${isExpanded ? "Colapsar" : "Expandir"} ${folder.nombre}`}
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
                    onClick={() =>
                      documentNavigation.setCurrentFolder(projectId, folder._id)
                    }
                    title={folder.nombre}
                  >
                    <Folder className="size-4 shrink-0" />
                    <span className="truncate">{folder.nombre}</span>
                    <span className="ml-auto text-2xs tabular-nums text-subtle-foreground">
                      {getItemCount(folder._id)}
                    </span>
                  </button>
                  {canOrganizeFolders && (
                    <DocumentFolderActionMenu
                      folder={folder}
                      onAction={(folderId, action, trigger) =>
                        documentNavigation.requestFolderAction({
                          projectId,
                          folderId,
                          action,
                          trigger,
                        })
                      }
                    />
                  )}
                </div>
              </SidebarMenuSubButton>
            </SidebarMenuSubItem>
          );
        })
      )}
    </SidebarMenuSub>
  );
}
