import { BudgetCreationHistory } from "@/components/Presupuesto/BudgetOriginal";
import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { Id } from "../../../convex/_generated/dataModel";
import { formatDate as formatDisplayDate } from "@/lib/format";
import { getDocumentTypeBadgeClass } from "@/lib/document-badges";
import { DOCUMENT_UPLOAD_RULE, uploadFileToConvexStorage } from "@/lib/attachments";
import { toast } from "sonner";
import {
  ChevronLeft,
  ChevronRight,
  Download,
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
  Search,
  Trash2,
  Upload,
} from "lucide-react";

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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TooltipProvider } from "@/components/ui/tooltip";
import { DocumentAddMenu, DocumentViewToggle } from "@/components/documents/DocumentHeaderControls";
import { cn } from "@/lib/utils";
import { MoveLocationDialog } from "@/components/documents/DocumentFolderNavigation";
import { DocumentPreviewDialog, type PreviewDocumentItem } from "@/components/documents/DocumentPreviewDialog";
import { DocumentHistoryDialog, type DocumentVersionEntry } from "@/components/documents/DocumentHistoryDialog";
import { useUploadProyectoDocumentsModal } from "@/hooks/upload-proyecto-documents-modal";
import { projectDocumentFolders, projectDocumentCounts } from "@/lib/project-document-folders";
import { useProjectDocumentNavigation } from "@/hooks/project-document-navigation";
import styles from "./ProyectoDocumentosPage.module.css";

type FolderId = Id<"document_folders">;
type DocumentId = Id<"documentos">;

type FolderItem = {
  _id: FolderId;
  nombre: string;
  parent_folder_id?: FolderId;
  proyecto?: Id<"desarrollos">;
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
  transaccion_id?: Id<"transacciones">;
};

type TransaccionItem = {
  _id: Id<"transacciones">;
  banco?: string;
  factura?: string;
  codigo_referencia?: string;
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

export default function ProyectoDocumentosPage() {
  const { isAuthenticated } = useConvexAuth();
  const { proyectoId } = useParams<{ proyectoId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const projectId = proyectoId as Id<"desarrollos"> | undefined;
  const uploadModal = useUploadProyectoDocumentsModal();
  const documentNavigation = useProjectDocumentNavigation();
  const urlFolderParam = searchParams.get("folder") as FolderId | null;
  const currentFolderId =
    documentNavigation.projectId === projectId
      ? documentNavigation.folderId
      : urlFolderParam || undefined;
  const setCurrentFolderId = (folderId?: FolderId) => {
    if (projectId) documentNavigation.setCurrentFolder(projectId, folderId);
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
  const dragDepthRef = useRef(0);
  const sidebarActionTriggerRef = useRef<HTMLButtonElement | null>(null);

  const [searchTerm, setSearchTerm] = useState(() => searchParams.get("search") || "");
  const [viewMode, setViewMode] = useState<"list" | "grid">(() =>
    searchParams.get("view") === "grid" ? "grid" : "list",
  );
  const [folderDialogOpen, setFolderDialogOpen] = useState(false);
  const [renameDialogOpen, setRenameDialogOpen] = useState(false);
  const [moveDialogOpen, setMoveDialogOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<MenuTarget | null>(null);
  const [selectedTarget, setSelectedTarget] = useState<MenuTarget | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState>(null);
  const [draftName, setDraftName] = useState("");
  const [folderDialogParentId, setFolderDialogParentId] = useState<FolderId | undefined>();
  const [targetFolderId, setTargetFolderId] = useState<string>(ROOT_VALUE);
  const [page, setPage] = useState(1);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [previewState, setPreviewState] = useState<{ open: boolean; index: number }>({
    open: false,
    index: 0,
  });
  const [historyDocument, setHistoryDocument] = useState<DocumentItem | null>(null);
  const invalidFolderToastRef = useRef<string | null>(null);
  const prevUrlFolderRef = useRef<FolderId | null>(urlFolderParam);
  const hasSyncedInitialUrlFolderRef = useRef(false);

  useEffect(() => {
    const urlSearch = searchParams.get("search") || "";
    const urlView: "list" | "grid" = searchParams.get("view") === "grid" ? "grid" : "list";
    setSearchTerm((current) => (current === urlSearch ? current : urlSearch));
    setViewMode((current) => (current === urlView ? current : urlView));
  }, [searchParams]);

  useEffect(() => {
    if (!projectId) return;
    const prevUrlFolder = prevUrlFolderRef.current;
    prevUrlFolderRef.current = urlFolderParam;

    if (!hasSyncedInitialUrlFolderRef.current) {
      hasSyncedInitialUrlFolderRef.current = true;
      if (urlFolderParam && (documentNavigation.projectId !== projectId || documentNavigation.folderId !== urlFolderParam)) {
        documentNavigation.setCurrentFolder(projectId, urlFolderParam);
        return;
      }
    }

    if (urlFolderParam !== prevUrlFolder) {
      if (urlFolderParam) {
        if (documentNavigation.projectId !== projectId || documentNavigation.folderId !== urlFolderParam) {
          documentNavigation.setCurrentFolder(projectId, urlFolderParam);
        }
      } else if (documentNavigation.projectId === projectId && documentNavigation.folderId) {
        documentNavigation.setCurrentFolder(projectId, undefined);
      }
      return;
    }

    if (urlFolderParam && documentNavigation.projectId !== projectId) {
      documentNavigation.setCurrentFolder(projectId, urlFolderParam);
    } else if (documentNavigation.projectId === projectId) {
      const navFolder = documentNavigation.folderId;
      if ((navFolder || null) !== urlFolderParam) {
        setSearchParams(
          (prev) => {
            const next = new URLSearchParams(prev);
            if (navFolder) next.set("folder", navFolder);
            else next.delete("folder");
            return next;
          },
          { replace: true },
        );
      }
    }
  }, [documentNavigation, projectId, setSearchParams, urlFolderParam]);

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

  const handleViewModeChange = (mode: "list" | "grid") => {
    setViewMode(mode);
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

  const proyecto = useQuery(api.desarrollos.getById, projectId ? { id: projectId } : "skip");
  const currentUser = useQuery(api.users.getCurrentUser);
  const metadata = useQuery(
    api.documentos.getProjectFileManagerMetadata,
    isAuthenticated && projectId ? { proyecto: projectId } : "skip"
  );
  const documentosPage = useQuery(
    api.documentos.listFileManagerDocuments,
    isAuthenticated && projectId
      ? {
          folder_id: currentFolderId,
          proyecto: projectId,
          search: searchTerm,
          page,
          pageSize: PAGE_SIZE,
        }
      : "skip"
  );

  useEffect(() => {
    if (!currentFolderId) {
      invalidFolderToastRef.current = null;
      return;
    }
    if (projectId && metadata &&
        (currentFolderId === metadata.projectRootFolderId || !metadata.folders.some(folder => folder?._id === currentFolderId))) {
      if (invalidFolderToastRef.current !== currentFolderId) {
        invalidFolderToastRef.current = currentFolderId;
        toast.error("No se encontró la carpeta solicitada.");
      }
      documentNavigation.setCurrentFolder(projectId, undefined);
      setSearchParams(
        (prev) => {
          if (!prev.has("folder")) return prev;
          const next = new URLSearchParams(prev);
          next.delete("folder");
          return next;
        },
        { replace: true },
      );
    } else if (metadata) {
      invalidFolderToastRef.current = null;
    }
  }, [currentFolderId, documentNavigation, metadata, projectId, setSearchParams]);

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
  }, [currentFolderId, searchTerm, proyectoId]);

  useEffect(() => {
    if (documentosPage && page !== documentosPage.page) {
      setPage(documentosPage.page);
    }
  }, [documentosPage, page]);

  const folders = useMemo(
    () => projectDocumentFolders((metadata?.folders || []) as FolderItem[], metadata?.projectRootFolderId),
    [metadata?.folders, metadata?.projectRootFolderId],
  );
  const documentos = (documentosPage?.documents || []) as DocumentItem[];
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

  const folderById = useMemo(() => new Map(folders.map((folder) => [folder._id, folder])), [folders]);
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

  const folderItemCount = useMemo(() => {
    const counts = new Map<string, number>();
    folders.forEach((folder) => {
      const key = folder.parent_folder_id || ROOT_VALUE;
      counts.set(key, (counts.get(key) || 0) + 1);
    });

    Object.entries(projectDocumentCounts(metadata?.documentCountsByFolder || {}, metadata?.projectRootFolderId)).forEach(([folderId, count]) => {
      counts.set(folderId, (counts.get(folderId) || 0) + count);
    });

    return counts;
  }, [folders, metadata?.documentCountsByFolder, metadata?.projectRootFolderId]);

  const folderOptions = useMemo(() => flattenFolders(folders), [folders]);
  const visibleFolders = useMemo(() => {
    return folders
      .filter((folder) => (folder.parent_folder_id || undefined) === currentFolderId)
      .filter((folder) => normalize(folder.nombre).includes(normalize(searchTerm)))
      .sort((a, b) => a.nombre.localeCompare(b.nombre));
  }, [currentFolderId, folders, searchTerm]);

  const transaccionesById = useMemo(() => {
    const transacciones = ((documentosPage?.transacciones || []) as TransaccionItem[]).filter(Boolean);
    return new Map(transacciones.map((tx) => [tx._id, tx]));
  }, [documentosPage?.transacciones]);

  const availableMoveFolders = useMemo(() => {
    if (selectedTarget?.kind !== "folder") return folderOptions;

    const blocked = new Set<string>([selectedTarget.item._id]);
    collectDescendants(folders, selectedTarget.item._id, blocked);
    return folderOptions.filter((option) => !blocked.has(option.id));
  }, [folderOptions, folders, selectedTarget]);

  const isLoading = !proyecto || !metadata || !documentosPage;
  const selectedTargetLabel = selectedTarget?.item.nombre || "";
  const deleteDialogTarget = deleteTarget ?? selectedTarget;

  // Sidebar actions use the same dialogs and mutation handlers as the page.
  useEffect(() => {
    const request = documentNavigation.folderActionRequest;
    if (!request || !currentUser || !metadata) return;
    documentNavigation.clearFolderActionRequest(request);
    if (request.projectId !== projectId || currentUser.role === "viewer" || currentUser.role === "almacenista") return;
    const folder = folderById.get(request.folderId);
    if (!folder || folder._id === metadata.projectRootFolderId) return;

    sidebarActionTriggerRef.current = request.trigger;
    setSelectedTarget({ kind: "folder", item: folder });
    setContextMenu(null);
    if (request.action === "rename") {
      setDraftName(folder.nombre);
      setRenameDialogOpen(true);
    } else if (request.action === "move") {
      setTargetFolderId(folder.parent_folder_id || ROOT_VALUE);
      setMoveDialogOpen(true);
    } else {
      setDeleteTarget({ kind: "folder", item: folder });
    }
  }, [currentUser, documentNavigation, folderById, metadata, projectId]);

  const restoreSidebarActionFocus = (event: Event) => {
    const trigger = sidebarActionTriggerRef.current;
    sidebarActionTriggerRef.current = null;
    if (trigger?.isConnected) {
      event.preventDefault();
      trigger.focus();
    }
  };

  const handleUploadClick = () => {
    if (projectId) {
      uploadModal.onOpen(projectId, { folderId: currentFolderId });
    }
  };

  const handleDragEnter = (event: React.DragEvent<HTMLDivElement>) => {
    if (!Array.from(event.dataTransfer.types).includes("Files")) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setIsDraggingFiles(true);
  };

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    if (!Array.from(event.dataTransfer.types).includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  };

  const handleDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    if (!isDraggingFiles) return;
    event.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDraggingFiles(false);
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragDepthRef.current = 0;
    setIsDraggingFiles(false);

    const droppedFiles = Array.from(event.dataTransfer.files).filter((file) => file.size > 0);
    if (!projectId || droppedFiles.length === 0) return;

    uploadModal.onOpen(projectId, {
      files: droppedFiles,
      folderId: currentFolderId,
    });
  };

  const openContextMenu = (event: React.MouseEvent, target: MenuTarget) => {
    event.preventDefault();
    setSelectedTarget(target);
    setContextMenu({ x: event.clientX, y: event.clientY, target });
  };

  const handleCreateFolder = async () => {
    try {
      await createFolder({
        nombre: draftName,
        parent_folder_id: folderDialogParentId ?? currentFolderId,
        proyecto: projectId,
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
        proyecto: projectId,
      });
      toast.success("Carpeta creada");
      return folderId;
    } catch (error) {
      toast.error("No se pudo crear la carpeta", {
        description: getErrorMessage(error),
      });
    }
  };

  const startRename = (target: MenuTarget) => {
    setSelectedTarget(target);
    setDraftName(target.item.nombre);
    setRenameDialogOpen(true);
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

  const startMove = (target: MenuTarget) => {
    setSelectedTarget(target);
    const folderId = target.kind === "document" ? target.item.folder_id : target.item.parent_folder_id;
    setTargetFolderId(folderId === metadata?.projectRootFolderId ? ROOT_VALUE : folderId || ROOT_VALUE);
    setMoveDialogOpen(true);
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
      toast.success("Ubicación actualizada");
    } catch (error) {
      toast.error("No se pudo mover", {
        description: getErrorMessage(error),
      });
    }
  };

  const requestDelete = (target: MenuTarget) => {
    setSelectedTarget(target);
    setDeleteTarget(target);
    setContextMenu(null);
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
            ? "La carpeta debe estar vacía antes de eliminarse."
            : getErrorMessage(error),
      });
    }
  };

  const handleDownload = async (fileUrl: string, fileName: string) => {
    try {
      toast.loading("Descargando documento...", { id: "download" });

      const response = await fetch(fileUrl);
      if (!response.ok) throw new Error("Error al descargar");

      const blob = await response.blob();
      const blobUrl = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(blobUrl);

      toast.success("Documento descargado", { id: "download" });
    } catch (error) {
      console.error("Error downloading file:", error);
      toast.error("Error al descargar el documento", { id: "download" });
    }
  };

  if (!proyecto) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-card">
        <p className="text-muted-foreground">Cargando...</p>
      </div>
    );
  }

  return (
    <TooltipProvider>
    <div
      className={cn(styles.page, "relative bg-card text-left")}
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {isDraggingFiles && (
        <div className="pointer-events-none absolute inset-3 z-40 flex items-center justify-center border-2 border-dashed border-foreground bg-card/95">
          <div className="max-w-md px-6 text-center">
            <Upload className="mx-auto mb-4 h-12 w-12 text-foreground" />
            <p className="text-xl text-foreground">Suelta los documentos para agregarlos</p>
            <p className="mt-2 text-sm text-muted-foreground">
              {currentFolder ? `Se subirán a ${currentFolder.nombre}.` : "Se organizarán automáticamente por tipo de documento."}
            </p>
          </div>
        </div>
      )}
      {!currentFolderId && projectId && (
        <section className={cn(styles.section, "space-y-2 border-b border-border")}>
          <h2 className="text-base font-medium">Excel del presupuesto inicial</h2>
          <p className="text-sm text-muted-foreground">Original protegido de la creación del proyecto.</p>
          <BudgetCreationHistory key={projectId} projectId={projectId} />
        </section>
      )}
      <header className={cn(styles.section, styles.header, "border-b border-border")}>
        {currentFolder && (
          <nav
            aria-label="Ruta de carpetas"
            data-viewer-readonly-allow="true"
            className="col-span-full flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground"
          >
            <button
              type="button"
              className="shrink-0 hover:text-foreground"
              onClick={() => setCurrentFolderId(undefined)}
            >
              Documentos
            </button>
            {breadcrumbs.slice(0, -1).map((folder) => (
              <span key={folder._id} className="flex min-w-0 max-w-full items-start gap-2">
                <ChevronRight className="h-4 w-4 shrink-0 text-subtle-foreground" aria-hidden="true" />
                <button
                  type="button"
                  className="min-w-0 text-left [overflow-wrap:anywhere] hover:text-foreground"
                  onClick={() => setCurrentFolderId(folder._id)}
                >
                  {folder.nombre}
                </button>
              </span>
            ))}
          </nav>
        )}
        <h1 className="min-w-0 text-2xl font-normal text-foreground [overflow-wrap:anywhere] sm:text-3xl">
          {currentFolder?.nombre || "Documentos"}
        </h1>

        <div className={styles.addAction}>
          <DocumentAddMenu
            dialogOpen={folderDialogOpen || uploadModal.isOpen}
            disabled={!canEditDocuments}
            onNewFolder={() => {
              setDraftName("");
              setFolderDialogParentId(undefined);
              setFolderDialogOpen(true);
            }}
            onUpload={handleUploadClick}
          />
        </div>

        <div className={styles.filters}>
          <div className={cn(styles.search, "relative min-w-0")} data-viewer-readonly-allow="true">
            <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchTerm}
              onChange={(event) => handleSearchChange(event.target.value)}
              aria-label="Buscar por nombre, tipo o descripción"
              placeholder="Buscar documentos"
              className="h-12 rounded-none border-border-strong pl-10"
            />
          </div>

          <DocumentViewToggle viewMode={viewMode} onViewModeChange={handleViewModeChange} />
          <Badge variant="outline" className="ml-auto rounded-none bg-muted px-2 py-1 text-center">
            Total: {documentosPage?.total || 0}
          </Badge>
        </div>
      </header>

      <div className={cn(styles.section, "min-w-0")}>
          {isLoading ? (
            <div className="flex min-h-[360px] items-center justify-center text-muted-foreground">
              Cargando documentos...
            </div>
          ) : visibleFolders.length === 0 && documentos.length === 0 ? (
            <div className="flex min-h-[360px] flex-col items-center justify-center border border-dashed border-border-strong px-6 text-center">
              <FolderOpen className="mb-4 h-10 w-10 text-subtle-foreground" aria-hidden="true" />
              <h3 className="text-lg font-normal text-foreground">Esta ubicación está vacía</h3>
              <p className="mt-2 max-w-md text-sm text-muted-foreground">
                Crea carpetas o sube documentos para organizar los archivos de este proyecto.
              </p>
            </div>
          ) : (
            <>
              {viewMode === "list" ? (
                <DocumentListView
                  folders={visibleFolders}
                  documents={documentos}
                  transaccionesById={transaccionesById}
                  folderItemCount={folderItemCount}
                  onOpenFolder={setCurrentFolderId}
                  onPreviewDocument={openDocumentPreview}
                  onOpenHistory={(doc) => setHistoryDocument(doc)}
                  onContextMenu={openContextMenu}
                  onRename={startRename}
                  onMove={startMove}
                  onDelete={requestDelete}
                  onDownload={handleDownload}
                />
              ) : (
                <DocumentGridView
                  folders={visibleFolders}
                  documents={documentos}
                  transaccionesById={transaccionesById}
                  onOpenFolder={setCurrentFolderId}
                  onPreviewDocument={openDocumentPreview}
                  onOpenHistory={(doc) => setHistoryDocument(doc)}
                  onContextMenu={openContextMenu}
                  onRename={startRename}
                  onMove={startMove}
                  onDelete={requestDelete}
                  onDownload={handleDownload}
                />
              )}

              {documentosPage && (
                <PaginationControls
                  page={documentosPage.page}
                  pageSize={documentosPage.pageSize}
                  total={documentosPage.total}
                  totalPages={documentosPage.totalPages}
                  onPageChange={setPage}
                />
              )}
            </>
          )}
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
                "Documentos"}.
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
            <Button variant="outline" className="rounded-none" onClick={() => setFolderDialogOpen(false)}>
              Cancelar
            </Button>
            <Button className="rounded-none" onClick={handleCreateFolder} disabled={!draftName.trim()}>
              Crear
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={renameDialogOpen} onOpenChange={setRenameDialogOpen}>
        <DialogContent onCloseAutoFocus={restoreSidebarActionFocus}>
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
        rootLabel="Documentos"
        open={moveDialogOpen}
        onOpenChange={setMoveDialogOpen}
        onCloseAutoFocus={restoreSidebarActionFocus}
        footerClassName="flex-col items-stretch gap-3 px-4 sm:flex-row sm:items-center sm:gap-0 sm:px-9"
        itemName={selectedTargetLabel}
        currentLocationId={
          selectedTarget?.kind === "document"
            ? (selectedTarget.item.folder_id === metadata?.projectRootFolderId ? undefined : selectedTarget.item.folder_id)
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
        <AlertDialogContent onCloseAutoFocus={restoreSidebarActionFocus}>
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
            <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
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

function DocumentListView({
  folders,
  documents,
  transaccionesById,
  folderItemCount,
  onOpenFolder,
  onPreviewDocument,
  onOpenHistory,
  onContextMenu,
  onRename,
  onMove,
  onDelete,
  onDownload,
}: {
  folders: FolderItem[];
  documents: DocumentItem[];
  transaccionesById: Map<string, TransaccionItem>;
  folderItemCount: Map<string, number>;
  onOpenFolder: (id: FolderId) => void;
  onPreviewDocument: (id: DocumentId) => void;
  onOpenHistory: (doc: DocumentItem) => void;
  onContextMenu: (event: React.MouseEvent, target: MenuTarget) => void;
  onRename: (target: MenuTarget) => void;
  onMove: (target: MenuTarget) => void;
  onDelete: (target: MenuTarget) => void;
  onDownload: (url: string, name: string) => void;
}) {
  return (
    <div className={cn(styles.list, "border border-border")}>
      <table role="table" aria-label="Documentos del proyecto" className={styles.table}>
        <colgroup className={styles.columns}>
          <col />
          <col className="w-[13%]" />
          <col className="w-[14%]" />
          <col className="w-[13%]" />
          <col className="w-28" />
          <col className="w-[7.5rem]" />
        </colgroup>
        <thead className={cn(styles.tableHeader, "border-b border-border text-muted-foreground")}>
          <tr>
            <th scope="col">Nombre</th>
            <th scope="col">Proveedor</th>
            <th scope="col">Tipo</th>
            <th scope="col">Transacción</th>
            <th scope="col">Fecha</th>
            <th scope="col" className="text-right">Acciones</th>
          </tr>
        </thead>
        <tbody role="rowgroup" className={cn(styles.tableBody, "divide-y divide-border")}>
          {folders.map((folder) => (
            <tr
              key={folder._id}
              role="row"
              className={cn(styles.row, styles.folderRow, styles.inlineActions, "hover:bg-background")}
              onContextMenu={(event) => onContextMenu(event, { kind: "folder", item: folder })}
            >
              <td role="cell" className={styles.name}>
                <button
                  type="button"
                  data-viewer-readonly-allow="true"
                  className="flex min-w-0 items-center gap-3 text-left"
                  onClick={() => onOpenFolder(folder._id)}
                >
                  <Folder className="h-5 w-5 shrink-0 fill-muted-foreground text-foreground" aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block font-medium text-foreground [overflow-wrap:anywhere]">{folder.nombre}</span>
                    <span className="block text-xs text-muted-foreground">
                      {folderItemCount.get(folder._id) || 0} elementos
                    </span>
                  </span>
                </button>
              </td>
              <DocumentListField label="Proveedor" />
              <DocumentListField label="Tipo" className={styles.kind}>Carpeta</DocumentListField>
              <DocumentListField label="Transacción" />
              <DocumentListField label="Fecha" className={styles.date}>
                {formatDate(folder.updated_at || folder.created_at)}
              </DocumentListField>
              <td role="cell" className={styles.actions}>
                <div className="flex justify-end">
                  <RowActions
                    target={{ kind: "folder", item: folder }}
                    onRename={onRename}
                    onMove={onMove}
                    onDelete={onDelete}
                  />
                </div>
              </td>
            </tr>
          ))}

          {documents.map((doc) => {
            const transaction = doc.transaccion_id ? transaccionesById.get(doc.transaccion_id) : undefined;
            const reference = transaction?.factura || transaction?.codigo_referencia;

            return (
              <tr
                key={doc._id}
                role="row"
                className={cn(styles.row, !doc.url && styles.inlineActions, "hover:bg-background")}
                onContextMenu={(event) => onContextMenu(event, { kind: "document", item: doc })}
              >
                <td role="cell" className={styles.name}>
                  <div className="flex min-w-0 items-start gap-3">
                    {getFileIcon(doc)}
                    <div className="min-w-0">
                      <button
                        type="button"
                        data-viewer-readonly-allow="true"
                        className="text-left text-sm font-medium text-foreground [overflow-wrap:anywhere] hover:underline"
                        onClick={() => onPreviewDocument(doc._id)}
                      >
                        {doc.nombre}
                      </button>
                      {doc.descripcion && <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{doc.descripcion}</p>}
                    </div>
                  </div>
                </td>
                <DocumentListField label="Proveedor" className={styles.provider}>{transaction?.banco}</DocumentListField>
                <DocumentListField label="Tipo" className={styles.kind}>
                  <Badge
                    variant="outline"
                    className={`${getDocumentTypeBadgeClass(doc.type)} max-w-full whitespace-normal rounded-none px-2 py-0.5 text-xs font-normal capitalize`}
                  >
                    {doc.type}
                  </Badge>
                </DocumentListField>
                <DocumentListField label="Transacción" className={styles.transaction}>{reference}</DocumentListField>
                <DocumentListField label="Fecha" className={styles.date}>
                  {formatDate(doc.uploaded_at || doc._creationTime)}
                </DocumentListField>
                <td role="cell" className={styles.actions}>
                  <div className="flex flex-wrap items-center justify-end gap-1">
                    {doc.url && (
                      <>
                        <Button
                          type="button"
                          size="iconLg"
                          variant="ghost"
                          data-viewer-readonly-allow="true"
                          aria-label={`Ver ${doc.nombre}`}
                          className={styles.iconAction}
                          title={`Vista previa de ${doc.nombre}`}
                          onClick={() => onPreviewDocument(doc._id)}
                        >
                          <Eye className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          size="iconLg"
                          variant="ghost"
                          data-viewer-readonly-allow="true"
                          aria-label={`Descargar ${doc.nombre}`}
                          className={styles.iconAction}
                          title="Descargar documento"
                          onClick={() => onDownload(doc.url!, doc.nombre)}
                        >
                          <Download className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                        </Button>
                      </>
                    )}
                    <RowActions
                      target={{ kind: "document", item: doc }}
                      onHistory={() => onOpenHistory(doc)}
                      onRename={onRename}
                      onMove={onMove}
                      onDelete={onDelete}
                    />
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function DocumentListField({ label, className, children }: {
  label: string;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <td role="cell" className={cn(styles.field, className, !children && styles.emptyField, "text-sm text-muted-foreground")}>
      <span className={cn(styles.fieldLabel, "text-xs text-muted-foreground")}>{label}</span>
      {children || "–"}
    </td>
  );
}

function DocumentGridView({
  folders,
  documents,
  transaccionesById,
  onOpenFolder,
  onPreviewDocument,
  onOpenHistory,
  onContextMenu,
  onRename,
  onMove,
  onDelete,
  onDownload,
}: {
  folders: FolderItem[];
  documents: DocumentItem[];
  transaccionesById: Map<string, TransaccionItem>;
  onOpenFolder: (id: FolderId) => void;
  onPreviewDocument: (id: DocumentId) => void;
  onOpenHistory: (doc: DocumentItem) => void;
  onContextMenu: (event: React.MouseEvent, target: MenuTarget) => void;
  onRename: (target: MenuTarget) => void;
  onMove: (target: MenuTarget) => void;
  onDelete: (target: MenuTarget) => void;
  onDownload: (url: string, name: string) => void;
}) {
  return (
    <div className={styles.grid}>
      {folders.map((folder) => (
        <div
          key={folder._id}
          className="relative min-w-0 border border-border p-3 hover:bg-background"
          onContextMenu={(event) => onContextMenu(event, { kind: "folder", item: folder })}
        >
          <div className="mb-2 flex items-center justify-between">
            <Folder className="h-8 w-8 fill-muted-foreground text-foreground" />
            <div className="relative z-[1]">
              <RowActions
                target={{ kind: "folder", item: folder }}
                onRename={onRename}
                onMove={onMove}
                onDelete={onDelete}
              />
            </div>
          </div>
          <button
            type="button"
            data-viewer-readonly-allow="true"
            className="block text-left font-medium text-foreground after:absolute after:inset-0 [overflow-wrap:anywhere]"
            onClick={() => onOpenFolder(folder._id)}
          >
            {folder.nombre}
          </button>
          <p className="mt-1 text-xs text-muted-foreground">{formatDate(folder.updated_at || folder.created_at)}</p>
        </div>
      ))}

      {documents.map((doc) => {
        const transaction = doc.transaccion_id ? transaccionesById.get(doc.transaccion_id) : undefined;

        return (
          <div
            key={doc._id}
            className="min-w-0 border border-border p-3 hover:bg-background"
            onContextMenu={(event) => onContextMenu(event, { kind: "document", item: doc })}
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              {getFileIcon(doc, "h-8 w-8 shrink-0")}
              <div className="flex items-center gap-1">
                {doc.url && (
                  <>
                    <Button
                      type="button"
                      size="iconLg"
                      variant="ghost"
                      data-viewer-readonly-allow="true"
                      aria-label={`Ver ${doc.nombre}`}
                      title={`Vista previa de ${doc.nombre}`}
                      onClick={() => onPreviewDocument(doc._id)}
                    >
                      <Eye className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      size="iconLg"
                      variant="ghost"
                      data-viewer-readonly-allow="true"
                      aria-label={`Descargar ${doc.nombre}`}
                      title="Descargar documento"
                      onClick={() => onDownload(doc.url!, doc.nombre)}
                    >
                      <Download className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    </Button>
                  </>
                )}
                <RowActions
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
              className="text-left font-medium text-foreground [overflow-wrap:anywhere] hover:underline"
              onClick={() => onPreviewDocument(doc._id)}
            >
              {doc.nombre}
            </button>
            <div className="mt-2">
              <Badge
                variant="outline"
                className={`${getDocumentTypeBadgeClass(doc.type)} max-w-full whitespace-normal rounded-none px-2 py-0.5 text-xs font-normal capitalize [overflow-wrap:anywhere]`}
              >
                {doc.type}
              </Badge>
            </div>
            {(transaction?.banco || transaction?.factura || transaction?.codigo_referencia) && (
              <p className="mt-2 text-xs text-muted-foreground [overflow-wrap:anywhere]">
                {transaction.banco || transaction.factura || transaction.codigo_referencia}
              </p>
            )}
            <p className="mt-1 text-xs text-muted-foreground">
              {formatDate(doc.uploaded_at || doc._creationTime)}
            </p>
          </div>
        );
      })}
    </div>
  );
}

function RowActions({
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
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="iconLg"
          className={styles.iconAction}
          aria-label={`Acciones de ${target.item.nombre}`}
        >
          <MoreVertical className="h-4 w-4 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="rounded-none">
        {onHistory && target.kind === "document" && (
          <DropdownMenuItem onClick={onHistory}>
            <History className="h-4 w-4" />
            Historial y reemplazo
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={() => onRename(target)}>
          <Edit3 className="h-4 w-4" />
          Renombrar
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onMove(target)}>
          <FolderInput className="h-4 w-4" />
          Mover ubicación
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={() => onDelete(target)}>
          <Trash2 className="h-4 w-4" />
          Eliminar
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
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
            Cambiar nombre
            <CommandShortcut>Ctrl+E</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={onMove}>
            <FolderInput />
            Mover ubicacion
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
    <nav
      aria-label="Paginación de documentos"
      data-viewer-readonly-allow="true"
      className="mt-4 flex flex-wrap items-center justify-between gap-2 border border-border px-3 py-2 text-sm text-muted-foreground"
    >
      <span>
        Mostrando {firstItem}-{lastItem} de {total} documentos
      </span>
      <div className="flex flex-wrap items-center gap-0.5">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-9 w-7"
          aria-label="Página anterior"
          onClick={() => onPageChange(page - 1)}
          disabled={page <= 1}
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>
        {pages.map((item, index) =>
          item === "ellipsis" ? (
            <span key={`${item}-${index}`} className="px-1 text-subtle-foreground">
              ...
            </span>
          ) : (
            <Button
              key={item}
              type="button"
              variant={item === page ? "default" : "ghost"}
              className="h-9 min-w-7 px-1"
              aria-label={`Página ${item}`}
              aria-current={item === page ? "page" : undefined}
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
          className="h-9 w-7"
          aria-label="Página siguiente"
          onClick={() => onPageChange(page + 1)}
          disabled={page >= totalPages}
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
    </nav>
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

function formatDate(timestamp?: number) {
  return formatDisplayDate(timestamp, { fallback: "--" });
}

function normalize(value: string) {
  return value.toLowerCase().trim();
}

function getErrorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  return "Ocurrió un error inesperado";
}

function getFileIcon(doc: DocumentItem, className = "h-5 w-5 shrink-0") {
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
