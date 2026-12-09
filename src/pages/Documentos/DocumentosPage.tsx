import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useSearchParams } from "react-router";
import { api } from "../../../convex/_generated/api";
import { Id } from "../../../convex/_generated/dataModel";
import { formatDate as formatDisplayDate } from "@/lib/format";
import { DOCUMENT_UPLOAD_RULE, uploadFileToConvexStorage } from "@/lib/attachments";
import { toast } from "sonner";
import {
  ChevronLeft,
  ChevronRight,
  Edit3,
  Eye,
  File,
  FileArchive,
  FileImage,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderInput,
  FolderOpen,
  History,
  MoreVertical,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
  Command,
  CommandGroup,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  DocumentFolderSidebar,
  MoveLocationDialog,
} from "@/components/documents/DocumentFolderNavigation";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useUploadDocumentsModal } from "@/hooks/upload-documents-modal";
import { DocumentAddMenu, DocumentViewToggle } from "@/components/documents/DocumentHeaderControls";
import { DocumentPreviewDialog, type PreviewDocumentItem } from "@/components/documents/DocumentPreviewDialog";
import { DocumentHistoryDialog, type DocumentVersionEntry } from "@/components/documents/DocumentHistoryDialog";

type FolderId = Id<"document_folders">;
type DocumentId = Id<"documentos">;

type FolderItem = {
  _id: FolderId;
  nombre: string;
  parent_folder_id?: FolderId;
  created_at: number;
  updated_at?: number;
};

type DocumentItem = {
  _id: DocumentId;
  nombre: string;
  descripcion: string;
  type: string;
  size?: number;
  mime_type?: string;
  url?: string | null;
  folder_id?: FolderId;
  uploaded_at?: number;
  _creationTime: number;
  proyecto?: Id<"desarrollos">;
  sales_proyecto?: Id<"sales_projects">;
  transaccion_id?: Id<"transacciones">;
  sales_transaccion_id?: Id<"sales_transacciones">;
};

type MenuTarget =
  | { kind: "document"; item: DocumentItem }
  | { kind: "folder"; item: FolderItem };

type ContextMenuState = {
  x: number;
  y: number;
  target: MenuTarget;
} | null;

const ROOT_VALUE = "root";
const PAGE_SIZE = 25;


const fileIconClass = "h-5 w-5 shrink-0";

export default function DocumentosPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [searchTerm, setSearchTerm] = useState(() => searchParams.get("search") || "");
  const [currentFolderId, setCurrentFolderIdState] = useState<FolderId | undefined>(
    () => (searchParams.get("folder") as FolderId | null) || undefined,
  );
  const [foldersOpen, setFoldersOpen] = useState(false);
  const isCompact = useIsMobile();
  const [selectedProject, setSelectedProject] = useState<string>(ROOT_VALUE);
  const [selectedType, setSelectedType] = useState<string>(ROOT_VALUE);
  const [viewMode, setViewModeState] = useState<"list" | "grid">(() =>
    searchParams.get("view") === "grid" ? "grid" : "list",
  );
  const [contextMenu, setContextMenu] = useState<ContextMenuState>(null);
  const [selectedTarget, setSelectedTarget] = useState<MenuTarget | null>(null);
  const [folderDialogOpen, setFolderDialogOpen] = useState(false);
  const [renameDialogOpen, setRenameDialogOpen] = useState(false);
  const [moveDialogOpen, setMoveDialogOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<MenuTarget | null>(null);
  const [draftName, setDraftName] = useState("");
  const [folderDialogParentId, setFolderDialogParentId] = useState<FolderId | undefined>();
  const [targetFolderId, setTargetFolderId] = useState<string>(ROOT_VALUE);
  const [page, setPage] = useState(1);
  const [previewState, setPreviewState] = useState<{ open: boolean; index: number }>({
    open: false,
    index: 0,
  });
  const [historyDocument, setHistoryDocument] = useState<DocumentItem | null>(null);
  const actionTriggerRef = useRef<HTMLElement | null>(null);
  const invalidFolderToastRef = useRef<string | null>(null);

  useEffect(() => {
    const urlFolder = (searchParams.get("folder") as FolderId | null) || undefined;
    const urlSearch = searchParams.get("search") || "";
    const urlView: "list" | "grid" = searchParams.get("view") === "grid" ? "grid" : "list";
    setCurrentFolderIdState((current) => (current === urlFolder ? current : urlFolder));
    setSearchTerm((current) => (current === urlSearch ? current : urlSearch));
    setViewModeState((current) => (current === urlView ? current : urlView));
  }, [searchParams]);

  const setCurrentFolderId = (folderId?: FolderId) => {
    setCurrentFolderIdState(folderId);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (folderId) next.set("folder", folderId);
        else next.delete("folder");
        return next;
      },
      { replace: true },
    );
  };

  const handleSearchChange = (value: string) => {
    setSearchTerm(value);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value.trim()) next.set("search", value);
        else next.delete("search");
        return next;
      },
      { replace: true },
    );
  };

  const setViewMode = (mode: "list" | "grid") => {
    setViewModeState(mode);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (mode === "grid") next.set("view", "grid");
        else next.delete("view");
        return next;
      },
      { replace: true },
    );
  };

  const currentUser = useQuery(api.users.getCurrentUser);
  const uploadModal = useUploadDocumentsModal();
  const metadata = useQuery(api.documentos.getFileManagerMetadata);

  const selectedProjectIds = useMemo(() => {
    const isRegularProject = metadata?.proyectos?.some((project) => project._id === selectedProject);
    const isSalesProject = metadata?.salesProjects?.some((project) => project._id === selectedProject);

    return {
      proyecto: isRegularProject ? (selectedProject as Id<"desarrollos">) : undefined,
      sales_proyecto: isSalesProject ? (selectedProject as Id<"sales_projects">) : undefined,
    };
  }, [metadata?.proyectos, metadata?.salesProjects, selectedProject]);

  const documentsPage = useQuery(api.documentos.listFileManagerDocuments, {
    folder_id: currentFolderId,
    proyecto: selectedProjectIds.proyecto,
    sales_proyecto: selectedProjectIds.sales_proyecto,
    type: selectedType === ROOT_VALUE ? undefined : selectedType,
    search: searchTerm,
    page,
    pageSize: PAGE_SIZE,
  });

  const createFolder = useMutation(api.documentos.createFolder);
  const renameFolder = useMutation(api.documentos.renameFolder);
  const renameDocument = useMutation(api.documentos.renameDocument);
  const moveFolder = useMutation(api.documentos.moveFolder);
  const moveDocument = useMutation(api.documentos.moveDocument);
  const deleteFolder = useMutation(api.documentos.deleteFolder);
  const deleteDocument = useMutation(api.documentos.deleteDocument);
  const generateUploadUrl = useMutation(api.documentos.generateUploadUrl);
  const replaceDocumentFile = useMutation(api.documentos.replaceDocumentFile);
  const historyRows = useQuery(
    api.documentos.getDocumentHistory,
    historyDocument ? { documento_id: historyDocument._id } : "skip",
  );

  useEffect(() => {
    const closeMenu = () => setContextMenu(null);
    window.addEventListener("click", closeMenu);
    window.addEventListener("scroll", closeMenu, true);
    return () => {
      window.removeEventListener("click", closeMenu);
      window.removeEventListener("scroll", closeMenu, true);
    };
  }, []);

  useEffect(() => {
    setPage(1);
  }, [currentFolderId, searchTerm, selectedProject, selectedType]);

  useEffect(() => {
    if (documentsPage && page !== documentsPage.page) {
      setPage(documentsPage.page);
    }
  }, [documentsPage, page]);

  const folders = (metadata?.folders || []) as FolderItem[];

  useEffect(() => {
    if (!currentFolderId) {
      invalidFolderToastRef.current = null;
      return;
    }
    if (!metadata) return;
    if (metadata.folders.some((folder) => folder?._id === currentFolderId)) {
      invalidFolderToastRef.current = null;
      return;
    }
    if (invalidFolderToastRef.current !== currentFolderId) {
      invalidFolderToastRef.current = currentFolderId;
      toast.error("No se encontró la carpeta solicitada.");
    }
    setCurrentFolderIdState(undefined);
    setSearchParams(
      (prev) => {
        if (!prev.has("folder")) return prev;
        const next = new URLSearchParams(prev);
        next.delete("folder");
        return next;
      },
      { replace: true },
    );
  }, [currentFolderId, metadata, setSearchParams]);
  const documentos = (documentsPage?.documents || []) as DocumentItem[];
  const previewItems = useMemo<PreviewDocumentItem[]>(
    () =>
      documentos.map((doc) => ({
        id: doc._id,
        name: doc.nombre,
        url: doc.url,
        mimeType: doc.mime_type,
        type: doc.type,
        size: doc.size,
        subtitle: doc.descripcion || undefined,
      })),
    [documentos],
  );
  const canEditDocuments =
    Boolean(currentUser?.role) &&
    currentUser?.role !== "viewer" &&
    currentUser?.role !== "almacenista";

  const openDocumentPreview = (docId: DocumentId) => {
    const index = documentos.findIndex((item) => item._id === docId);
    setPreviewState({ open: true, index: Math.max(0, index) });
  };

  const projectById = useMemo(() => {
    const map = new Map<string, string>();
    metadata?.proyectos?.forEach((project) => map.set(project._id, project.nombre));
    metadata?.salesProjects?.forEach((project) => map.set(project._id, `${project.nombre} (Ventas)`));
    return map;
  }, [metadata?.proyectos, metadata?.salesProjects]);

  const folderById = useMemo(() => {
    return new Map(folders.map((folder) => [folder._id, folder]));
  }, [folders]);

  const folderItemCount = useMemo(() => {
    const counts = new Map<string, number>();
    folders.forEach((folder) => {
      const key = folder.parent_folder_id || ROOT_VALUE;
      counts.set(key, (counts.get(key) || 0) + 1);
    });

    Object.entries((metadata?.documentCountsByFolder || {}) as Record<string, number>).forEach(([folderId, count]) => {
      counts.set(folderId, (counts.get(folderId) || 0) + count);
    });

    return counts;
  }, [folders, metadata?.documentCountsByFolder]);

  const folderOptions = useMemo(() => flattenFolders(folders), [folders]);

  const currentFolder = currentFolderId ? folderById.get(currentFolderId) : undefined;

  const breadcrumbs = useMemo(() => {
    const items: FolderItem[] = [];
    let cursor = currentFolder;

    while (cursor) {
      items.unshift(cursor);
      cursor = cursor.parent_folder_id ? folderById.get(cursor.parent_folder_id) : undefined;
    }

    return items;
  }, [currentFolder, folderById]);

  const documentTypes = useMemo(() => {
    return documentsPage?.documentTypes || [];
  }, [documentsPage?.documentTypes]);

  const visibleFolders = useMemo(() => {
    return folders
      .filter((folder) => (folder.parent_folder_id || undefined) === currentFolderId)
      .filter((folder) => normalize(folder.nombre).includes(normalize(searchTerm)))
      .sort((a, b) => a.nombre.localeCompare(b.nombre));
  }, [currentFolderId, folders, searchTerm]);

  const visibleDocuments = useMemo(() => {
    return documentos;
  }, [documentos]);

  const totalSize = documentsPage?.totalSize || 0;
  const selectedTargetLabel = selectedTarget?.item.nombre || "";
  const deleteDialogTarget = deleteTarget ?? selectedTarget;
  const isLoading = !metadata || !documentsPage;
  const hasFilters = Boolean(searchTerm || selectedProject !== ROOT_VALUE || selectedType !== ROOT_VALUE);

  const openContextMenu = (event: React.MouseEvent, target: MenuTarget) => {
    event.preventDefault();
    setSelectedTarget(target);
    setContextMenu({ x: event.clientX, y: event.clientY, target });
  };

  const startRename = (target: MenuTarget) => {
    actionTriggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setContextMenu(null);
    setSelectedTarget(target);
    setDraftName(target.item.nombre);
    setRenameDialogOpen(true);
  };

  const startMove = (target: MenuTarget) => {
    actionTriggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setContextMenu(null);
    setSelectedTarget(target);
    const folderId = target.kind === "document" ? target.item.folder_id : target.item.parent_folder_id;
    setTargetFolderId(folderId || ROOT_VALUE);
    setMoveDialogOpen(true);
  };

  const handleCreateFolder = async () => {
    try {
      await createFolder({
        nombre: draftName,
        parent_folder_id: folderDialogParentId ?? currentFolderId,
      });
      setFolderDialogOpen(false);
      setDraftName("");
      setFolderDialogParentId(undefined);
      toast.success("Carpeta creada");
    } catch (error) {
      toast.error("No se pudo crear la carpeta", {
        description: getErrorMessage(error),
      });
    }
  };

  const handleCreateMoveFolder = async (name: string, parentFolderId?: FolderId) => {
    try {
      const folderId = await createFolder({
        nombre: name,
        parent_folder_id: parentFolderId,
      });
      toast.success("Carpeta creada");
      return folderId;
    } catch (error) {
      toast.error("No se pudo crear la carpeta", {
        description: getErrorMessage(error),
      });
    }
  };

  const handleRename = async () => {
    if (!selectedTarget) return;

    try {
      if (selectedTarget.kind === "folder") {
        await renameFolder({ id: selectedTarget.item._id, nombre: draftName });
      } else {
        await renameDocument({ id: selectedTarget.item._id, nombre: draftName });
      }

      setRenameDialogOpen(false);
      setDraftName("");
      toast.success("Nombre actualizado");
    } catch (error) {
      toast.error("No se pudo renombrar", {
        description: getErrorMessage(error),
      });
    }
  };

  const handleMove = async () => {
    if (!selectedTarget) return;

    const folderId = targetFolderId === ROOT_VALUE ? undefined : (targetFolderId as FolderId);

    try {
      if (selectedTarget.kind === "folder") {
        await moveFolder({ id: selectedTarget.item._id, parent_folder_id: folderId });
      } else {
        await moveDocument({ id: selectedTarget.item._id, folder_id: folderId });
      }

      setMoveDialogOpen(false);
      toast.success("Ubicacion actualizada");
    } catch (error) {
      toast.error("No se pudo mover", {
        description: getErrorMessage(error),
      });
    }
  };

  const requestDelete = (target: MenuTarget) => {
    actionTriggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSelectedTarget(target);
    setDeleteTarget(target);
    setContextMenu(null);
  };

  const restoreActionFocus = (event: Event) => {
    if (actionTriggerRef.current?.isConnected) {
      event.preventDefault();
      actionTriggerRef.current.focus();
    }
    actionTriggerRef.current = null;
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;

    try {
      if (deleteTarget.kind === "folder") {
        await deleteFolder({ id: deleteTarget.item._id });
        if (currentFolderId === deleteTarget.item._id) setCurrentFolderId(undefined);
        toast.success("Carpeta eliminada");
      } else {
        await deleteDocument({ id: deleteTarget.item._id });
        toast.success("Documento eliminado");
      }

      setDeleteTarget(null);
    } catch (error) {
      toast.error("No se pudo eliminar", {
        description:
          deleteTarget.kind === "folder"
            ? "La carpeta debe estar vacia antes de eliminarse."
            : getErrorMessage(error),
      });
    }
  };


  const availableMoveFolders = useMemo(() => {
    if (selectedTarget?.kind !== "folder") return folderOptions;

    const blocked = new Set<string>([selectedTarget.item._id]);
    collectDescendants(folders, selectedTarget.item._id, blocked);
    return folderOptions.filter((option) => !blocked.has(option.id));
  }, [folderOptions, folders, selectedTarget]);

  return (
    <TooltipProvider>
      <div className="min-h-screen bg-card text-left">
        <div className="border-b border-border px-4 py-6 sm:px-6 lg:px-12 lg:py-8">
          <div className="flex flex-col gap-6">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between lg:gap-6">
              <div className="min-w-0">
                <p className="mb-1 text-base text-muted-foreground">Gestion documental</p>
                <h1 className="text-2xl font-normal text-foreground">Documentos</h1>
              </div>

              <div className="w-full sm:w-auto">
                <DocumentAddMenu
                  dialogOpen={folderDialogOpen || uploadModal.isOpen}
                  disabled={!canEditDocuments}
                  onNewFolder={() => {
                    setDraftName("");
                    setFolderDialogParentId(undefined);
                    setFolderDialogOpen(true);
                  }}
                  onUpload={() => uploadModal.onOpen({ folderId: currentFolderId })}
                />
              </div>
            </div>

            <div className="responsive-filters">
              <div className="relative" data-viewer-readonly-allow="true">
                <Search className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-subtle-foreground" aria-hidden="true" />
                <Input
                  value={searchTerm}
                  onChange={(event) => handleSearchChange(event.target.value)}
                  placeholder="Buscar por nombre, tipo o descripcion"
                  className="h-12 rounded-none border-border-strong pl-12"
                />
              </div>

              <div data-viewer-readonly-allow="true">
                <Select value={selectedProject} onValueChange={setSelectedProject}>
                  <SelectTrigger className="h-12 rounded-none">
                    <SelectValue placeholder="Proyecto" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ROOT_VALUE}>Todos los proyectos</SelectItem>
                    {metadata?.proyectos?.map((project) => (
                      <SelectItem key={project._id} value={project._id}>
                        {project.nombre}
                      </SelectItem>
                    ))}
                    {metadata?.salesProjects?.map((project) => (
                      <SelectItem key={project._id} value={project._id}>
                        {project.nombre} (Ventas)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div data-viewer-readonly-allow="true">
                <Select value={selectedType} onValueChange={setSelectedType}>
                  <SelectTrigger className="h-12 rounded-none">
                    <SelectValue placeholder="Tipo" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ROOT_VALUE}>Todos los tipos</SelectItem>
                    {documentTypes.map((type) => (
                      <SelectItem key={type} value={type}>
                        {type}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <DocumentViewToggle viewMode={viewMode} onViewModeChange={setViewMode} />
            </div>
          </div>
        </div>

        <div className="flex min-h-[calc(100vh-225px)]">
          {!isCompact && <DocumentFolderSidebar
            activeFolderId={currentFolderId}
            folderOptions={folderOptions}
            folderItemCount={folderItemCount}
            foldersCount={folders.length}
            metrics={[
              { label: "Archivos", value: (documentsPage?.total || 0).toString() },
              { label: "Carpetas", value: folders.length.toString() },
              { label: "Almacenamiento", value: formatBytes(totalSize) },
            ]}
            onFolderSelect={setCurrentFolderId}
            onFolderContextMenu={(event, id) => {
              const item = folderById.get(id);
              if (item) openContextMenu(event, { kind: "folder", item });
            }}
            visibleLimit={12}
          />}

          <Sheet open={foldersOpen && isCompact} onOpenChange={setFoldersOpen}>
            <SheetContent side="left" className="flex w-full flex-col p-0 sm:max-w-sm">
              <SheetHeader className="px-4 py-5"><SheetTitle>Carpetas</SheetTitle></SheetHeader>
              <DocumentFolderSidebar
                activeFolderId={currentFolderId}
                folderOptions={folderOptions}
                folderItemCount={folderItemCount}
                foldersCount={folders.length}
                metrics={[]}
                onFolderSelect={(id) => { setCurrentFolderId(id); setFoldersOpen(false); }}
                onFolderContextMenu={(event, id) => {
                  const item = folderById.get(id);
                  if (item) openContextMenu(event, { kind: "folder", item });
                }}
                visibleLimit={folders.length}
              />
            </SheetContent>
          </Sheet>

          <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-12 lg:py-8">
            <Button
              variant="outline"
              data-viewer-readonly-allow="true"
              className="mb-4 min-h-11 lg:hidden"
              onClick={() => setFoldersOpen(true)}
            >
              <FolderOpen className="mr-2 h-4 w-4" />Carpetas
            </Button>
            <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="min-w-0">
                <div className="mb-2 flex items-center gap-2 text-sm text-muted-foreground" data-viewer-readonly-allow="true">
                  <button
                    type="button"
                    className="hover:text-foreground"
                    onClick={() => setCurrentFolderId(undefined)}
                  >
                    Biblioteca
                  </button>
                  {breadcrumbs.map((folder) => (
                    <span key={folder._id} className="flex min-w-0 items-center gap-2">
                      <ChevronRight className="h-4 w-4 text-subtle-foreground" aria-hidden="true" />
                      <button
                        type="button"
                        className="truncate hover:text-foreground"
                        onClick={() => setCurrentFolderId(folder._id)}
                      >
                        {folder.nombre}
                      </button>
                    </span>
                  ))}
                </div>
                <h2 className="text-3xl font-normal text-foreground">
                  {currentFolder?.nombre || "Biblioteca de documentos"}
                </h2>
              </div>

              {(searchTerm || selectedProject !== ROOT_VALUE || selectedType !== ROOT_VALUE) && (
                <Button
                  variant="ghost"
                  data-viewer-readonly-allow="true"
                  className="rounded-none text-muted-foreground"
                  onClick={() => {
                    handleSearchChange("");
                    setSelectedProject(ROOT_VALUE);
                    setSelectedType(ROOT_VALUE);
                  }}
                >
                  Limpiar filtros
                  <X className="h-4 w-4" />
                </Button>
              )}
            </div>

            {isLoading ? (
              <div className="flex min-h-[360px] items-center justify-center text-muted-foreground">
                Cargando documentos...
              </div>
            ) : visibleFolders.length === 0 && visibleDocuments.length === 0 ? (
              <EmptyState
                hasFilters={hasFilters}
                onCreateFolder={() => {
                  setDraftName("");
                  setFolderDialogParentId(undefined);
                  setFolderDialogOpen(true);
                }}
              />
            ) : (
              <>
                {viewMode === "list" ? (
                  <DocumentList
                    folders={visibleFolders}
                    documents={visibleDocuments}
                    projectById={projectById}
                    folderItemCount={folderItemCount}
                    onOpenFolder={setCurrentFolderId}
                    onPreviewDocument={openDocumentPreview}
                    onOpenHistory={(doc) => setHistoryDocument(doc)}
                    onContextMenu={openContextMenu}
                    onRename={startRename}
                    onMove={startMove}
                    onDelete={requestDelete}
                  />
                ) : (
                  <DocumentGrid
                    folders={visibleFolders}
                    documents={visibleDocuments}
                    projectById={projectById}
                    onOpenFolder={setCurrentFolderId}
                    onPreviewDocument={openDocumentPreview}
                    onOpenHistory={(doc) => setHistoryDocument(doc)}
                    onContextMenu={openContextMenu}
                    onRename={startRename}
                    onMove={startMove}
                    onDelete={requestDelete}
                  />
                )}
                <PaginationControls
                  page={documentsPage.page}
                  pageSize={documentsPage.pageSize}
                  total={documentsPage.total}
                  totalPages={documentsPage.totalPages}
                  onPageChange={setPage}
                />
              </>
            )}
          </main>
        </div>

        {contextMenu && (
          <div
            className="fixed z-50 w-72 overflow-hidden border border-border bg-card shadow-lg"
            style={{ left: contextMenu.x, top: contextMenu.y }}
            onClick={(event) => event.stopPropagation()}
          >
            <ActionCommand
              target={contextMenu.target}
              onOpen={() => {
                if (contextMenu.target.kind === "folder") {
                  setCurrentFolderId(contextMenu.target.item._id);
                } else {
                  openDocumentPreview(contextMenu.target.item._id);
                }
                setContextMenu(null);
              }}
              onHistory={
                contextMenu.target.kind === "document"
                  ? () => {
                      setHistoryDocument(contextMenu.target.item as DocumentItem);
                      setContextMenu(null);
                    }
                  : undefined
              }
              onRename={() => startRename(contextMenu.target)}
              onMove={() => startMove(contextMenu.target)}
              onDelete={() => requestDelete(contextMenu.target)}
            />
          </div>
        )}

        <Dialog open={folderDialogOpen} onOpenChange={setFolderDialogOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle className="font-normal">Nueva carpeta</DialogTitle>
              <DialogDescription>
                Crea una carpeta dentro de{" "}
                {(folderDialogParentId ? folderById.get(folderDialogParentId)?.nombre : currentFolder?.nombre) ||
                  "Biblioteca"}.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="folder-name">Nombre</Label>
              <Input
                id="folder-name"
                value={draftName}
                onChange={(event) => setDraftName(event.target.value)}
                className="rounded-none"
                autoFocus
              />
            </div>
            <DialogFooter>
              <Button variant="outline" size="field" onClick={() => setFolderDialogOpen(false)}>
                Cancelar
              </Button>
              <Button size="field" onClick={handleCreateFolder} disabled={!draftName.trim()}>
                Crear carpeta
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={renameDialogOpen} onOpenChange={setRenameDialogOpen}>
          <DialogContent onCloseAutoFocus={restoreActionFocus}>
            <DialogHeader>
              <DialogTitle className="font-normal">Renombrar</DialogTitle>
              <DialogDescription>{selectedTargetLabel}</DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="rename-name">Nombre</Label>
              <Input
                id="rename-name"
                value={draftName}
                onChange={(event) => setDraftName(event.target.value)}
                className="rounded-none"
                autoFocus
              />
            </div>
            <DialogFooter>
              <Button variant="outline" className="rounded-none" onClick={() => setRenameDialogOpen(false)}>
                Cancelar
              </Button>
              <Button className="rounded-none" onClick={handleRename} disabled={!draftName.trim()}>
                Guardar
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <MoveLocationDialog
          open={moveDialogOpen}
          onOpenChange={setMoveDialogOpen}
          onCloseAutoFocus={restoreActionFocus}
          footerClassName="flex-col items-stretch gap-3 px-4 sm:flex-row sm:items-center sm:gap-0 sm:px-9"
          itemName={selectedTargetLabel}
          currentLocationId={
            selectedTarget?.kind === "document"
              ? selectedTarget.item.folder_id
              : selectedTarget?.item.parent_folder_id
          }
          folders={folders}
          folderOptions={availableMoveFolders}
          targetFolderId={targetFolderId}
          onTargetFolderChange={setTargetFolderId}
          onMove={handleMove}
          onCreateFolder={handleCreateMoveFolder}
        />

        <AlertDialog
          open={Boolean(deleteTarget)}
          onOpenChange={(open) => {
            if (!open) setDeleteTarget(null);
          }}
        >
          <AlertDialogContent onCloseAutoFocus={restoreActionFocus}>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {deleteDialogTarget?.kind === "folder" ? "Eliminar carpeta" : "Eliminar documento"}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {deleteDialogTarget?.kind === "folder"
                  ? `Se eliminará la carpeta "${deleteDialogTarget.item.nombre}". La carpeta debe estar vacía para poder eliminarla.`
                  : `Se eliminará el documento "${deleteDialogTarget?.item.nombre}". Esta acción no se puede deshacer.`}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel onClick={() => setDeleteTarget(null)}>Cancelar</AlertDialogCancel>
              <AlertDialogAction
                onClick={handleDelete}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                Eliminar
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <DocumentPreviewDialog
          open={previewState.open}
          onOpenChange={(open) => setPreviewState((prev) => ({ ...prev, open }))}
          items={previewItems}
          initialIndex={previewState.index}
        />

        {historyDocument && (
          <DocumentHistoryDialog
            open={Boolean(historyDocument)}
            onOpenChange={(open) => {
              if (!open) setHistoryDocument(null);
            }}
            title={historyDocument.nombre}
            subtitle="Historial de versiones y reemplazo de archivo"
            currentFile={{
              name: historyDocument.nombre,
              url: historyDocument.url,
              mimeType: historyDocument.mime_type,
              typeLabel: historyDocument.type,
              size: historyDocument.size,
              updatedAt: historyDocument.uploaded_at || historyDocument._creationTime,
            }}
            versions={
              historyRows
                ? (historyRows.map((entry) => ({
                    id: entry._id,
                    name: entry.nombre,
                    url: entry.url,
                    mimeType: entry.mime_type,
                    typeLabel: entry.type,
                    size: entry.size,
                    replacedAt: entry.replaced_at,
                    replacedByName: entry.replaced_by_name,
                  })) as DocumentVersionEntry[])
                : undefined
            }
            canReplace={canEditDocuments}
            onReplaceFile={async ({ file }) => {
              const { storageId, contentType } = await uploadFileToConvexStorage(
                file,
                () => generateUploadUrl(),
                DOCUMENT_UPLOAD_RULE,
              );
              await replaceDocumentFile({
                id: historyDocument._id,
                storage_id: storageId,
                nombre: file.name,
                size: file.size,
                mime_type: contentType,
              });
              setHistoryDocument((current) =>
                current
                  ? {
                      ...current,
                      nombre: file.name,
                      size: file.size,
                      mime_type: contentType,
                      uploaded_at: Date.now(),
                    }
                  : null,
              );
            }}
          />
        )}
      </div>
    </TooltipProvider>
  );
}

function DocumentList({
  folders,
  documents,
  projectById,
  folderItemCount,
  onOpenFolder,
  onPreviewDocument,
  onOpenHistory,
  onContextMenu,
  onRename,
  onMove,
  onDelete,
}: {
  folders: FolderItem[];
  documents: DocumentItem[];
  projectById: Map<string, string>;
  folderItemCount: Map<string, number>;
  onOpenFolder: (id: FolderId) => void;
  onPreviewDocument: (id: DocumentId) => void;
  onOpenHistory: (doc: DocumentItem) => void;
  onContextMenu: (event: React.MouseEvent, target: MenuTarget) => void;
  onRename: (target: MenuTarget) => void;
  onMove: (target: MenuTarget) => void;
  onDelete: (target: MenuTarget) => void;
}) {
  return (
    <div className="overflow-hidden border border-border">
      <table className="block w-full table-fixed border-collapse text-sm lg:table">
        <colgroup className="hidden lg:table-column-group">
          <col className="w-[32%]" />
          <col className="w-[20%]" />
          <col className="w-[14%]" />
          <col className="w-[14%]" />
          <col className="w-[8%]" />
          <col className="w-[12%]" />
        </colgroup>
        <thead className="hidden border-b border-border lg:table-header-group">
          <tr className="hover:bg-transparent">
            <th className="h-12 px-4 text-left font-normal text-muted-foreground lg:px-6">Nombre</th>
            <th className="h-12 px-3 text-left font-normal text-muted-foreground">Proyecto</th>
            <th className="h-12 px-3 text-left font-normal text-muted-foreground">Tipo</th>
            <th className="h-12 px-3 text-left font-normal text-muted-foreground">Modificado</th>
            <th className="h-12 px-3 text-left font-normal text-muted-foreground">Tamano</th>
            <th className="h-12 px-2" />
          </tr>
        </thead>
        <tbody className="block divide-y divide-border lg:table-row-group">
          {folders.map((folder) => (
            <tr
              key={folder._id}
              className="block cursor-pointer p-4 hover:bg-background lg:table-row lg:p-0"
              onDoubleClick={() => onOpenFolder(folder._id)}
              onContextMenu={(event) => onContextMenu(event, { kind: "folder", item: folder })}
            >
              <td className="block pb-4 lg:table-cell lg:px-6 lg:py-4">
                <button
                  type="button"
                  data-viewer-readonly-allow="true"
                  className="flex min-w-0 items-center gap-3 text-left"
                  onClick={() => onOpenFolder(folder._id)}
                >
                  <Folder className="h-5 w-5 shrink-0 fill-muted-foreground text-foreground" aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block break-words font-medium text-foreground lg:line-clamp-2">{folder.nombre}</span>
                    <span className="block truncate text-xs text-subtle-foreground">
                      {folderItemCount.get(folder._id) || 0} elementos
                    </span>
                  </span>
                </button>
              </td>
              <td className="flex items-start justify-between gap-4 py-2 text-muted-foreground lg:table-cell lg:px-3 lg:py-4">
                <span className="flex-none text-xs font-medium uppercase tracking-wide text-subtle-foreground lg:hidden">
                  Proyecto
                </span>
                <span className="min-w-0 break-words text-right lg:text-left">Biblioteca</span>
              </td>
              <td className="flex items-start justify-between gap-4 py-2 text-muted-foreground lg:table-cell lg:px-3 lg:py-4">
                <span className="flex-none text-xs font-medium uppercase tracking-wide text-subtle-foreground lg:hidden">
                  Tipo
                </span>
                <span className="min-w-0 break-words text-right lg:text-left">Carpeta</span>
              </td>
              <td className="flex items-start justify-between gap-4 py-2 text-muted-foreground lg:table-cell lg:px-3 lg:py-4">
                <span className="flex-none text-xs font-medium uppercase tracking-wide text-subtle-foreground lg:hidden">
                  Modificado
                </span>
                <span className="min-w-0 break-words text-right lg:text-left">
                  {formatDate(folder.updated_at || folder.created_at)}
                </span>
              </td>
              <td className="flex items-start justify-between gap-4 py-2 text-muted-foreground lg:table-cell lg:px-3 lg:py-4">
                <span className="flex-none text-xs font-medium uppercase tracking-wide text-subtle-foreground lg:hidden">
                  Tamano
                </span>
                <span className="min-w-0 break-words text-right lg:text-left">--</span>
              </td>
              <td className="block pt-3 lg:table-cell lg:px-2 lg:py-4">
                <InlineActions
                  target={{ kind: "folder", item: folder }}
                  onRename={onRename}
                  onMove={onMove}
                  onDelete={onDelete}
                />
              </td>
            </tr>
          ))}

          {documents.map((doc) => (
            <tr
              key={doc._id}
              className="block p-4 hover:bg-background lg:table-row lg:p-0"
              onContextMenu={(event) => onContextMenu(event, { kind: "document", item: doc })}
            >
              <td className="block pb-4 lg:table-cell lg:px-6 lg:py-4">
                <div className="flex min-w-0 items-start gap-3">
                  {getFileIcon(doc)}
                  <div className="min-w-0">
                    <button
                      type="button"
                      data-viewer-readonly-allow="true"
                      className="break-words text-left text-sm font-medium text-foreground hover:underline lg:line-clamp-2"
                      onClick={() => onPreviewDocument(doc._id)}
                    >
                      {doc.nombre}
                    </button>
                    <p className="line-clamp-2 break-words text-xs text-subtle-foreground">{doc.descripcion || doc.type}</p>
                  </div>
                </div>
              </td>
              <td className="flex items-start justify-between gap-4 py-2 text-muted-foreground lg:table-cell lg:px-3 lg:py-4">
                <span className="flex-none text-xs font-medium uppercase tracking-wide text-subtle-foreground lg:hidden">
                  Proyecto
                </span>
                <span className="min-w-0 break-words text-right lg:text-left">
                  {projectById.get(doc.proyecto || doc.sales_proyecto || "") || "--"}
                </span>
              </td>
              <td className="flex items-start justify-between gap-4 py-2 text-muted-foreground lg:table-cell lg:px-3 lg:py-4">
                <span className="flex-none text-xs font-medium uppercase tracking-wide text-subtle-foreground lg:hidden">
                  Tipo
                </span>
                <span className="min-w-0 break-words text-right lg:text-left">{doc.type || "--"}</span>
              </td>
              <td className="flex items-start justify-between gap-4 py-2 text-muted-foreground lg:table-cell lg:px-3 lg:py-4">
                <span className="flex-none text-xs font-medium uppercase tracking-wide text-subtle-foreground lg:hidden">
                  Modificado
                </span>
                <span className="min-w-0 break-words text-right lg:text-left">
                  {formatDate(doc.uploaded_at || doc._creationTime)}
                </span>
              </td>
              <td className="flex items-start justify-between gap-4 py-2 text-muted-foreground lg:table-cell lg:px-3 lg:py-4">
                <span className="flex-none text-xs font-medium uppercase tracking-wide text-subtle-foreground lg:hidden">
                  Tamano
                </span>
                <span className="min-w-0 break-words text-right lg:text-left">{formatBytes(doc.size)}</span>
              </td>
              <td className="block pt-3 lg:table-cell lg:px-2 lg:py-4">
                <div className="flex items-center justify-end gap-1">
                  {doc.url && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      data-viewer-readonly-allow="true"
                      className="h-9 w-9 rounded-none"
                      aria-label={`Vista previa de ${doc.nombre}`}
                      title={`Vista previa de ${doc.nombre}`}
                      onClick={() => onPreviewDocument(doc._id)}
                    >
                      <Eye className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    </Button>
                  )}
                  <InlineActions
                    target={{ kind: "document", item: doc }}
                    onHistory={() => onOpenHistory(doc)}
                    onRename={onRename}
                    onMove={onMove}
                    onDelete={onDelete}
                  />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PaginationControls({
  page,
  pageSize,
  total,
  totalPages,
  onPageChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  onPageChange: (page: number) => void;
}) {
  if (total <= pageSize) return null;

  const firstItem = (page - 1) * pageSize + 1;
  const lastItem = Math.min(page * pageSize, total);
  const pages = getPaginationPages(page, totalPages);

  return (
    <div
      data-viewer-readonly-allow="true"
      className="mt-5 flex flex-col gap-3 border border-border px-4 py-3 text-sm text-muted-foreground md:flex-row md:items-center md:justify-between"
    >
      <span>
        Mostrando {firstItem}-{lastItem} de {total} documentos
      </span>
      <div className="flex items-center gap-1">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Página anterior"
          className="h-9 w-9 rounded-none"
          onClick={() => onPageChange(page - 1)}
          disabled={page <= 1}
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </Button>
        {pages.map((item, index) =>
          item === "ellipsis" ? (
            <span key={`${item}-${index}`} className="px-2 text-subtle-foreground">
              ...
            </span>
          ) : (
            <Button
              key={item}
              type="button"
              variant={item === page ? "default" : "ghost"}
              className="h-9 w-9 rounded-none px-0"
              onClick={() => onPageChange(item)}
            >
              {item}
            </Button>
          )
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Página siguiente"
          className="h-9 w-9 rounded-none"
          onClick={() => onPageChange(page + 1)}
          disabled={page >= totalPages}
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

function DocumentGrid({
  folders,
  documents,
  projectById,
  onOpenFolder,
  onPreviewDocument,
  onOpenHistory,
  onContextMenu,
  onRename,
  onMove,
  onDelete,
}: {
  folders: FolderItem[];
  documents: DocumentItem[];
  projectById: Map<string, string>;
  onOpenFolder: (id: FolderId) => void;
  onPreviewDocument: (id: DocumentId) => void;
  onOpenHistory: (doc: DocumentItem) => void;
  onContextMenu: (event: React.MouseEvent, target: MenuTarget) => void;
  onRename: (target: MenuTarget) => void;
  onMove: (target: MenuTarget) => void;
  onDelete: (target: MenuTarget) => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
      {folders.map((folder) => (
        <div
          key={folder._id}
          className="min-h-32 border border-border p-4 text-left hover:bg-background"
          onDoubleClick={() => onOpenFolder(folder._id)}
          onClick={() => onOpenFolder(folder._id)}
          onContextMenu={(event) => onContextMenu(event, { kind: "folder", item: folder })}
        >
          <div className="mb-6 flex items-center justify-between">
            <Folder className="h-8 w-8 fill-muted-foreground text-foreground" />
            <InlineActions
              target={{ kind: "folder", item: folder }}
              onRename={onRename}
              onMove={onMove}
              onDelete={onDelete}
            />
          </div>
          <button
            type="button"
            data-viewer-readonly-allow="true"
            className="max-w-full truncate text-left font-medium text-foreground hover:underline"
            onClick={(event) => {
              event.stopPropagation();
              onOpenFolder(folder._id);
            }}
          >
            {folder.nombre}
          </button>
          <p className="mt-1 text-xs text-muted-foreground">{formatDate(folder.updated_at || folder.created_at)}</p>
        </div>
      ))}

      {documents.map((doc) => (
        <div
          key={doc._id}
          className="min-h-40 border border-border p-4 hover:bg-background"
          onContextMenu={(event) => onContextMenu(event, { kind: "document", item: doc })}
        >
          <div className="mb-6 flex items-center justify-between">
            {getFileIcon(doc, "h-8 w-8")}
            <div className="flex items-center gap-1">
              {doc.url && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  data-viewer-readonly-allow="true"
                  className="h-9 w-9 rounded-none"
                  aria-label={`Vista previa de ${doc.nombre}`}
                  title={`Vista previa de ${doc.nombre}`}
                  onClick={() => onPreviewDocument(doc._id)}
                >
                  <Eye className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                </Button>
              )}
              <InlineActions
                target={{ kind: "document", item: doc }}
                onHistory={() => onOpenHistory(doc)}
                onRename={onRename}
                onMove={onMove}
                onDelete={onDelete}
              />
            </div>
          </div>
          <button
            type="button"
            data-viewer-readonly-allow="true"
            className="line-clamp-2 text-left font-medium text-foreground hover:underline"
            onClick={() => onPreviewDocument(doc._id)}
          >
            {doc.nombre}
          </button>
          <div className="mt-3 flex flex-wrap gap-2">
            <Badge variant="outline" className="rounded-xl font-normal">
              {doc.type}
            </Badge>
            <span className="text-xs text-muted-foreground">{formatBytes(doc.size)}</span>
          </div>
          <p className="mt-3 truncate text-xs text-muted-foreground">
            {projectById.get(doc.proyecto || doc.sales_proyecto || "") || "Sin proyecto"}
          </p>
        </div>
      ))}
    </div>
  );
}

function ActionCommand({
  target,
  onOpen,
  onHistory,
  onRename,
  onMove,
  onDelete,
}: {
  target: MenuTarget;
  onOpen: () => void;
  onHistory?: () => void;
  onRename: () => void;
  onMove: () => void;
  onDelete: () => void;
}) {
  return (
    <Command className="rounded-none">
      <CommandList>
        <CommandGroup heading={target.kind === "folder" ? "Carpeta" : "Documento"}>
          <CommandItem onSelect={onOpen}>
            {target.kind === "folder" ? <FolderOpen /> : <Eye />}
            {target.kind === "folder" ? "Abrir" : "Vista previa"}
          </CommandItem>
          {onHistory && target.kind === "document" && (
            <CommandItem onSelect={onHistory}>
              <History />
              Historial y reemplazo
            </CommandItem>
          )}
          <CommandItem onSelect={onRename}>
            <Edit3 />
            Renombrar
            <CommandShortcut>Ctrl+E</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={onMove}>
            <FolderInput />
            Mover
          </CommandItem>
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup>
          <CommandItem onSelect={onDelete} className="text-destructive data-[selected=true]:text-destructive">
            <Trash2 />
            Eliminar
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </Command>
  );
}

function InlineActions({
  target,
  onHistory,
  onRename,
  onMove,
  onDelete,
}: {
  target: MenuTarget;
  onHistory?: () => void;
  onRename: (target: MenuTarget) => void;
  onMove: (target: MenuTarget) => void;
  onDelete: (target: MenuTarget) => void;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const pendingAction = useRef<(() => void) | null>(null);
  const label = `Acciones ${target.kind === "folder" ? "de la carpeta" : "del archivo"} ${target.item.nombre}`;

  return (
    <div className="flex items-center justify-end">
      <Tooltip>
        <DropdownMenu onOpenChange={(open) => { if (open) pendingAction.current = null; }}>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button ref={triggerRef} type="button" variant="ghost" size="icon" className="h-11 w-11 shrink-0 rounded-none" aria-label={label}>
                <MoreVertical className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <DropdownMenuContent
            align="end"
            className="w-56 max-w-[calc(100vw-2rem)] rounded-none"
            aria-label={label}
            onCloseAutoFocus={(event) => {
              const action = pendingAction.current;
              pendingAction.current = null;
              if (!action || !triggerRef.current?.isConnected) return;
              // Let the menu release its overlay before mounting a dialog.
              event.preventDefault();
              triggerRef.current.focus();
              action();
            }}
          >
            <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Organizar</DropdownMenuLabel>
            <DropdownMenuGroup>
              {onHistory && target.kind === "document" && (
                <DropdownMenuItem className="min-h-11" onSelect={() => { pendingAction.current = onHistory; }}>
                  <History className="h-4 w-4" aria-hidden="true" />
                  Historial y reemplazo
                </DropdownMenuItem>
              )}
              <DropdownMenuItem className="min-h-11" onSelect={() => { pendingAction.current = () => onRename(target); }}>
                <Edit3 className="h-4 w-4" aria-hidden="true" />
                Renombrar
              </DropdownMenuItem>
              <DropdownMenuItem className="min-h-11" onSelect={() => { pendingAction.current = () => onMove(target); }}>
                <FolderInput className="h-4 w-4" aria-hidden="true" />
                Mover
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => { pendingAction.current = () => onDelete(target); }}
              variant="destructive"
              className="min-h-11"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Eliminar
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    </div>
  );
}

function EmptyState({
  hasFilters,
  onCreateFolder,
}: {
  hasFilters: boolean;
  onCreateFolder: () => void;
}) {
  return (
    <div className="flex min-h-[360px] flex-col items-center justify-center border border-dashed border-border-strong px-6 text-center">
      <FolderOpen className="mb-4 h-10 w-10 text-subtle-foreground" aria-hidden="true" />
      <h3 className="text-lg font-normal text-foreground">
        {hasFilters ? "No hay resultados" : "Esta ubicacion esta vacia"}
      </h3>
      <p className="mt-2 max-w-md text-sm text-muted-foreground">
        {hasFilters
          ? "Ajusta la busqueda o limpia los filtros para ver mas documentos."
          : "Crea carpetas para organizar contratos, facturas, comprobantes y soportes por flujo de trabajo."}
      </p>
      {!hasFilters && (
        <Button variant="outline" className="mt-6 rounded-none" onClick={onCreateFolder}>
          Crear carpeta
          <Plus className="h-4 w-4" />
        </Button>
      )}
    </div>
  );
}

function flattenFolders(folders: FolderItem[]) {
  const byParent = new Map<string, FolderItem[]>();
  folders.forEach((folder) => {
    const key = folder.parent_folder_id || ROOT_VALUE;
    const siblings = byParent.get(key) || [];
    siblings.push(folder);
    byParent.set(key, siblings);
  });

  byParent.forEach((siblings) => siblings.sort((a, b) => a.nombre.localeCompare(b.nombre)));

  const result: { id: FolderId; name: string; level: number }[] = [];
  const walk = (parentId: string, level: number) => {
    (byParent.get(parentId) || []).forEach((folder) => {
      result.push({ id: folder._id, name: folder.nombre, level });
      walk(folder._id, level + 1);
    });
  };

  walk(ROOT_VALUE, 0);
  return result;
}

function collectDescendants(folders: FolderItem[], folderId: FolderId, blocked: Set<string>) {
  folders
    .filter((folder) => folder.parent_folder_id === folderId)
    .forEach((folder) => {
      blocked.add(folder._id);
      collectDescendants(folders, folder._id, blocked);
    });
}

function getPaginationPages(page: number, totalPages: number) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }

  const pages: Array<number | "ellipsis"> = [1];
  const start = Math.max(2, page - 1);
  const end = Math.min(totalPages - 1, page + 1);

  if (start > 2) pages.push("ellipsis");

  for (let item = start; item <= end; item += 1) {
    pages.push(item);
  }

  if (end < totalPages - 1) pages.push("ellipsis");

  pages.push(totalPages);
  return pages;
}

function getFileIcon(doc: DocumentItem, className = fileIconClass) {
  const text = `${doc.type} ${doc.nombre}`.toLowerCase();

  if (text.includes("image") || text.match(/\.(png|jpg|jpeg|webp|gif)$/)) {
    return <FileImage className={cn(className, "text-info")} />;
  }

  if (text.includes("sheet") || text.match(/\.(xls|xlsx|csv)$/)) {
    return <FileSpreadsheet className={cn(className, "text-success")} />;
  }

  if (text.match(/\.(zip|rar|7z)$/)) {
    return <FileArchive className={cn(className, "text-warning")} />;
  }

  if (text.includes("pdf") || text.includes("contrato") || text.includes("factura")) {
    return <FileText className={cn(className, "text-danger")} />;
  }

  return <File className={cn(className, "text-muted-foreground")} />;
}

function formatDate(timestamp?: number) {
  return formatDisplayDate(timestamp, { fallback: "--" });
}

function formatBytes(bytes?: number) {
  if (!bytes) return "--";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function normalize(value: string) {
  return value.toLowerCase().trim();
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Intenta de nuevo.";
}
