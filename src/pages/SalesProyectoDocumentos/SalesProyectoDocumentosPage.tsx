import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { formatDate as formatDisplayDate } from "@/lib/format";
import { getDocumentTypeBadgeClass } from "@/lib/document-badges";
import {
  DOCUMENT_UPLOAD_RULE,
  formatFileSize,
  uploadFileToConvexStorage,
} from "@/lib/attachments";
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
  Plus,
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
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { TooltipProvider } from "@/components/ui/tooltip";
import { DocumentAddMenu, DocumentViewToggle } from "@/components/documents/DocumentHeaderControls";
import {
  DocumentFolderSidebar,
  MoveLocationDialog,
} from "@/components/documents/DocumentFolderNavigation";
import {
  DocumentPreviewDialog,
  type PreviewDocumentItem,
} from "@/components/documents/DocumentPreviewDialog";
import {
  DocumentHistoryDialog,
  type DocumentVersionEntry,
} from "@/components/documents/DocumentHistoryDialog";
import { useIsMobile } from "@/hooks/use-mobile";
import { useUploadSalesProyectoDocumentsModal } from "@/hooks/upload-sales-proyecto-documents-modal";
import {
  projectDocumentCounts,
  projectDocumentFolders,
} from "@/lib/project-document-folders";
import { cn } from "@/lib/utils";

type FolderId = Id<"document_folders">;
type DocumentId = Id<"documentos">;

type FolderItem = {
  _id: FolderId;
  nombre: string;
  parent_folder_id?: FolderId;
  sales_proyecto?: Id<"sales_projects">;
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
  sales_proyecto?: Id<"sales_projects">;
  sales_transaccion_id?: Id<"sales_transacciones">;
};

type SalesTransaccionItem = {
  _id: Id<"sales_transacciones">;
  nombre_cliente?: string;
  factura?: string;
  codigo_referencia?: string;
};

type MenuTarget =
  | { kind: "document"; item: DocumentItem }
  | { kind: "folder"; item: FolderItem };

const ROOT_VALUE = "root";
const PAGE_SIZE = 25;

export default function SalesProyectoDocumentosPage() {
  const { isAuthenticated } = useConvexAuth();
  const { salesProyectoId } = useParams<{ salesProyectoId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const projectId = salesProyectoId as Id<"sales_projects"> | undefined;
  const uploadModal = useUploadSalesProyectoDocumentsModal();
  const isCompact = useIsMobile();
  const dragDepthRef = useRef(0);

  const [currentFolderId, setCurrentFolderIdState] = useState<FolderId | undefined>(
    () => (searchParams.get("folder") as FolderId | null) || undefined,
  );
  const [searchTerm, setSearchTerm] = useState(() => searchParams.get("search") || "");
  const [viewMode, setViewModeState] = useState<"list" | "grid">(() =>
    searchParams.get("view") === "grid" ? "grid" : "list",
  );
  const [foldersOpen, setFoldersOpen] = useState(false);
  const [folderDialogOpen, setFolderDialogOpen] = useState(false);
  const [renameDialogOpen, setRenameDialogOpen] = useState(false);
  const [moveDialogOpen, setMoveDialogOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<MenuTarget | null>(null);
  const [selectedTarget, setSelectedTarget] = useState<MenuTarget | null>(null);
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

  const salesProyecto = useQuery(
    api.sales_projects.getById,
    isAuthenticated && projectId ? { id: projectId } : "skip",
  );
  const currentUser = useQuery(api.users.getCurrentUser);
  const metadata = useQuery(
    api.documentos.getSalesProjectFileManagerMetadata,
    isAuthenticated && projectId ? { sales_proyecto: projectId } : "skip",
  );
  const documentosPage = useQuery(
    api.documentos.listFileManagerDocuments,
    isAuthenticated && projectId
      ? {
          folder_id: currentFolderId,
          sales_proyecto: projectId,
          search: searchTerm,
          page,
          pageSize: PAGE_SIZE,
        }
      : "skip",
  );
  const historyRows = useQuery(
    api.documentos.getDocumentHistory,
    historyDocument ? { documento_id: historyDocument._id } : "skip",
  );

  const createFolder = useMutation(api.documentos.createFolder);
  const renameFolder = useMutation(api.documentos.renameFolder);
  const renameDocument = useMutation(api.documentos.renameDocument);
  const moveFolder = useMutation(api.documentos.moveFolder);
  const moveDocument = useMutation(api.documentos.moveDocument);
  const deleteFolder = useMutation(api.documentos.deleteFolder);
  const deleteDocument = useMutation(api.documentos.deleteDocument);
  const generateUploadUrl = useMutation(api.documentos.generateUploadUrl);
  const replaceDocumentFile = useMutation(api.documentos.replaceDocumentFile);

  useEffect(() => {
    if (!currentFolderId) {
      invalidFolderToastRef.current = null;
      return;
    }
    if (
      projectId &&
      metadata &&
      (currentFolderId === metadata.projectRootFolderId ||
        !metadata.folders.some((folder) => folder?._id === currentFolderId))
    ) {
      if (invalidFolderToastRef.current !== currentFolderId) {
        invalidFolderToastRef.current = currentFolderId;
        toast.error("No se encontró la carpeta solicitada.");
      }
      setCurrentFolderId(undefined);
    } else if (metadata) {
      invalidFolderToastRef.current = null;
    }
  }, [currentFolderId, metadata, projectId]);

  useEffect(() => {
    setPage(1);
  }, [currentFolderId, searchTerm, salesProyectoId]);

  useEffect(() => {
    if (documentosPage && page !== documentosPage.page) {
      setPage(documentosPage.page);
    }
  }, [documentosPage, page]);

  const folders = useMemo(
    () =>
      projectDocumentFolders(
        (metadata?.folders || []) as FolderItem[],
        metadata?.projectRootFolderId,
      ),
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

  const folderById = useMemo(
    () => new Map(folders.map((folder) => [folder._id, folder])),
    [folders],
  );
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

    Object.entries(
      projectDocumentCounts(
        metadata?.documentCountsByFolder || {},
        metadata?.projectRootFolderId,
      ),
    ).forEach(([folderId, count]) => {
      counts.set(folderId, (counts.get(folderId) || 0) + count);
    });

    return counts;
  }, [folders, metadata?.documentCountsByFolder, metadata?.projectRootFolderId]);

  const folderOptions = useMemo(() => flattenFolders(folders), [folders]);
  const visibleFolders = useMemo(() => {
    return folders
      .filter((folder) => (folder.parent_folder_id || undefined) === currentFolderId)
      .filter((folder) => normalize(folder.nombre).includes(normalize(searchTerm)))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  }, [currentFolderId, folders, searchTerm]);

  const salesTransaccionesById = useMemo(() => {
    const items = ((documentosPage?.salesTransacciones || []) as SalesTransaccionItem[]).filter(Boolean);
    return new Map(items.map((tx) => [tx._id, tx]));
  }, [documentosPage?.salesTransacciones]);

  const availableMoveFolders = useMemo(() => {
    if (selectedTarget?.kind !== "folder") return folderOptions;
    const blocked = new Set<string>([selectedTarget.item._id]);
    collectDescendants(folders, selectedTarget.item._id, blocked);
    return folderOptions.filter((option) => !blocked.has(option.id));
  }, [folderOptions, folders, selectedTarget]);

  const canEditDocuments =
    Boolean(currentUser?.role) &&
    currentUser?.role !== "viewer" &&
    currentUser?.role !== "almacenista";
  const isLoading = !salesProyecto || !metadata || !documentosPage;
  const selectedTargetLabel = selectedTarget?.item.nombre || "";
  const deleteDialogTarget = deleteTarget ?? selectedTarget;

  const openDocumentPreview = (docId: DocumentId) => {
    const index = documentos.findIndex((item) => item._id === docId);
    setPreviewState({ open: true, index: Math.max(0, index) });
  };

  const handleUploadClick = () => {
    if (projectId && canEditDocuments) {
      uploadModal.onOpen(projectId, { folderId: currentFolderId });
    }
  };

  const handleDragEnter = (event: React.DragEvent<HTMLDivElement>) => {
    if (!canEditDocuments || !Array.from(event.dataTransfer.types).includes("Files")) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setIsDraggingFiles(true);
  };

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    if (!canEditDocuments || !Array.from(event.dataTransfer.types).includes("Files")) return;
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
    if (!canEditDocuments || !projectId) return;

    const droppedFiles = Array.from(event.dataTransfer.files).filter((file) => file.size > 0);
    if (droppedFiles.length === 0) return;

    uploadModal.onOpen(projectId, {
      files: droppedFiles,
      folderId: currentFolderId,
    });
  };

  const handleCreateFolder = async () => {
    if (!projectId) return;
    try {
      await createFolder({
        nombre: draftName,
        parent_folder_id: folderDialogParentId ?? currentFolderId,
        sales_proyecto: projectId,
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
    if (!projectId) return;
    try {
      const folderId = await createFolder({
        nombre: name,
        parent_folder_id: parentFolderId,
        sales_proyecto: projectId,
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
    const folderId =
      target.kind === "document" ? target.item.folder_id : target.item.parent_folder_id;
    setTargetFolderId(
      folderId === metadata?.projectRootFolderId ? ROOT_VALUE : folderId || ROOT_VALUE,
    );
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
      toast.loading("Descargando documento...", { id: "sales-download" });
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
      toast.success("Documento descargado", { id: "sales-download" });
    } catch (error) {
      console.error("Error downloading file:", error);
      toast.error("Error al descargar el documento", { id: "sales-download" });
    }
  };

  if (salesProyecto === undefined) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-card">
        <p className="text-muted-foreground">Cargando...</p>
      </div>
    );
  }

  if (salesProyecto === null) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-card px-6 text-center">
        <p className="text-muted-foreground">Proyecto de ventas no encontrado o sin acceso.</p>
      </div>
    );
  }

  return (
    <TooltipProvider>
      <div
        className="relative min-h-screen bg-card text-left"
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
                {currentFolder
                  ? `Se subirán a ${currentFolder.nombre}.`
                  : "Se organizarán automáticamente por tipo de documento."}
              </p>
            </div>
          </div>
        )}

        <header className="border-b border-border px-4 py-6 sm:px-6 lg:px-12 lg:py-8">
          <div className="flex flex-col gap-6">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between lg:gap-6">
              <div className="min-w-0">
                <p className="mb-1 text-sm text-muted-foreground">Documentos de Ventas</p>
                <h1 className="text-2xl font-normal text-foreground [overflow-wrap:anywhere] sm:text-3xl">
                  {salesProyecto.nombre}
                </h1>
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
                  onUpload={handleUploadClick}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <div className="relative min-w-[240px] flex-1" data-viewer-readonly-allow="true">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  value={searchTerm}
                  onChange={(event) => handleSearchChange(event.target.value)}
                  aria-label="Buscar por nombre, tipo o descripción"
                  placeholder="Buscar documentos"
                  className="h-12 rounded-none border-border-strong pl-10"
                />
              </div>

              <DocumentViewToggle viewMode={viewMode} onViewModeChange={setViewMode} />
              <Badge variant="outline" className="rounded-none bg-muted px-3 py-2 text-sm font-normal">
                Total: {documentosPage?.total || 0}
              </Badge>
            </div>
          </div>
        </header>

        <div className="flex min-h-[calc(100vh-225px)]">
          {!isCompact && (
            <DocumentFolderSidebar
              rootLabel="Documentos"
              activeFolderId={currentFolderId}
              folderOptions={folderOptions}
              folderItemCount={folderItemCount}
              foldersCount={folders.length}
              metrics={[
                { label: "Archivos", value: (documentosPage?.total || 0).toString() },
                { label: "Carpetas", value: folders.length.toString() },
                { label: "Almacenamiento", value: formatFileSize(documentosPage?.totalSize || 0) },
              ]}
              onFolderSelect={setCurrentFolderId}
              visibleLimit={24}
            />
          )}

          <Sheet open={foldersOpen && isCompact} onOpenChange={setFoldersOpen}>
            <SheetContent side="left" className="flex w-full flex-col p-0 sm:max-w-sm">
              <SheetHeader className="px-4 py-5">
                <SheetTitle>Carpetas</SheetTitle>
              </SheetHeader>
              <DocumentFolderSidebar
                rootLabel="Documentos"
                activeFolderId={currentFolderId}
                folderOptions={folderOptions}
                folderItemCount={folderItemCount}
                foldersCount={folders.length}
                metrics={[]}
                onFolderSelect={(id) => {
                  setCurrentFolderId(id);
                  setFoldersOpen(false);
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
              <FolderOpen className="mr-2 h-4 w-4" />
              Carpetas
            </Button>

            <div className="mb-6">
              <nav
                aria-label="Ruta de carpetas"
                data-viewer-readonly-allow="true"
                className="mb-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground"
              >
                <button
                  type="button"
                  className="hover:text-foreground"
                  onClick={() => setCurrentFolderId(undefined)}
                >
                  Documentos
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
              </nav>
              <h2 className="text-2xl font-normal text-foreground">
                {currentFolder?.nombre || "Biblioteca del proyecto"}
              </h2>
            </div>

            {isLoading ? (
              <div className="flex min-h-[360px] items-center justify-center text-muted-foreground">
                Cargando documentos...
              </div>
            ) : visibleFolders.length === 0 && documentos.length === 0 ? (
              <div className="flex min-h-[360px] flex-col items-center justify-center border border-dashed border-border-strong px-6 text-center">
                <FolderOpen className="mb-4 h-10 w-10 text-subtle-foreground" aria-hidden="true" />
                <h3 className="text-lg font-normal text-foreground">Esta ubicación está vacía</h3>
                <p className="mt-2 max-w-md text-sm text-muted-foreground">
                  Crea carpetas o sube documentos para organizar los archivos de este proyecto de ventas.
                </p>
                {canEditDocuments && (
                  <Button
                    variant="outline"
                    className="mt-6 rounded-none"
                    onClick={() => {
                      setDraftName("");
                      setFolderDialogParentId(undefined);
                      setFolderDialogOpen(true);
                    }}
                  >
                    Crear carpeta
                    <Plus className="h-4 w-4" />
                  </Button>
                )}
              </div>
            ) : (
              <>
                {viewMode === "list" ? (
                  <div className="overflow-hidden border border-border">
                    <table className="block w-full table-fixed border-collapse text-sm lg:table">
                      <colgroup className="hidden lg:table-column-group">
                        <col className="w-[34%]" />
                        <col className="w-[18%]" />
                        <col className="w-[14%]" />
                        <col className="w-[14%]" />
                        <col className="w-[10%]" />
                        <col className="w-[10%]" />
                      </colgroup>
                      <thead className="hidden border-b border-border lg:table-header-group">
                        <tr>
                          <th className="h-12 px-4 text-left font-normal text-muted-foreground lg:px-6">Nombre</th>
                          <th className="h-12 px-3 text-left font-normal text-muted-foreground">Cliente</th>
                          <th className="h-12 px-3 text-left font-normal text-muted-foreground">Tipo</th>
                          <th className="h-12 px-3 text-left font-normal text-muted-foreground">Transacción</th>
                          <th className="h-12 px-3 text-left font-normal text-muted-foreground">Fecha</th>
                          <th className="h-12 px-2 text-right font-normal text-muted-foreground">Acciones</th>
                        </tr>
                      </thead>
                      <tbody className="block divide-y divide-border lg:table-row-group">
                        {visibleFolders.map((folder) => (
                          <tr key={folder._id} className="block p-4 hover:bg-background lg:table-row lg:p-0">
                            <td className="block pb-3 lg:table-cell lg:px-6 lg:py-4">
                              <button
                                type="button"
                                data-viewer-readonly-allow="true"
                                className="flex min-w-0 items-center gap-3 text-left"
                                onClick={() => setCurrentFolderId(folder._id)}
                              >
                                <Folder className="h-5 w-5 shrink-0 fill-muted-foreground text-foreground" aria-hidden="true" />
                                <span className="min-w-0">
                                  <span className="block break-words font-medium text-foreground">{folder.nombre}</span>
                                  <span className="block text-xs text-muted-foreground">
                                    {folderItemCount.get(folder._id) || 0} elementos
                                  </span>
                                </span>
                              </button>
                            </td>
                            <td className="hidden lg:table-cell lg:px-3 lg:py-4 text-muted-foreground">–</td>
                            <td className="hidden lg:table-cell lg:px-3 lg:py-4 text-muted-foreground">Carpeta</td>
                            <td className="hidden lg:table-cell lg:px-3 lg:py-4 text-muted-foreground">–</td>
                            <td className="hidden lg:table-cell lg:px-3 lg:py-4 text-muted-foreground">
                              {formatDate(folder.updated_at || folder.created_at)}
                            </td>
                            <td className="block pt-2 lg:table-cell lg:px-2 lg:py-4">
                              <div className="flex justify-end">
                                <SalesRowActions
                                  target={{ kind: "folder", item: folder }}
                                  canEdit={canEditDocuments}
                                  onRename={startRename}
                                  onMove={startMove}
                                  onDelete={(target) => {
                                    setSelectedTarget(target);
                                    setDeleteTarget(target);
                                  }}
                                />
                              </div>
                            </td>
                          </tr>
                        ))}

                        {documentos.map((doc) => {
                          const transaction = doc.sales_transaccion_id
                            ? salesTransaccionesById.get(doc.sales_transaccion_id)
                            : undefined;
                          const reference = transaction?.factura || transaction?.codigo_referencia;

                          return (
                            <tr key={doc._id} className="block p-4 hover:bg-background lg:table-row lg:p-0">
                              <td className="block pb-3 lg:table-cell lg:px-6 lg:py-4">
                                <div className="flex min-w-0 items-start gap-3">
                                  {getFileIcon(doc)}
                                  <div className="min-w-0">
                                    <button
                                      type="button"
                                      data-viewer-readonly-allow="true"
                                      className="text-left text-sm font-medium text-foreground [overflow-wrap:anywhere] hover:underline"
                                      onClick={() => openDocumentPreview(doc._id)}
                                    >
                                      {doc.nombre}
                                    </button>
                                    {doc.descripcion && (
                                      <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                                        {doc.descripcion}
                                      </p>
                                    )}
                                  </div>
                                </div>
                              </td>
                              <td className="py-1 text-muted-foreground lg:table-cell lg:px-3 lg:py-4">
                                {transaction?.nombre_cliente || "–"}
                              </td>
                              <td className="py-1 lg:table-cell lg:px-3 lg:py-4">
                                <Badge
                                  variant="outline"
                                  className={`${getDocumentTypeBadgeClass(doc.type)} max-w-full whitespace-normal rounded-none px-2 py-0.5 text-xs font-normal capitalize`}
                                >
                                  {doc.type}
                                </Badge>
                              </td>
                              <td className="py-1 text-muted-foreground lg:table-cell lg:px-3 lg:py-4">
                                {reference || "–"}
                              </td>
                              <td className="py-1 text-muted-foreground lg:table-cell lg:px-3 lg:py-4">
                                {formatDate(doc.uploaded_at || doc._creationTime)}
                              </td>
                              <td className="block pt-2 lg:table-cell lg:px-2 lg:py-4">
                                <div className="flex items-center justify-end gap-1">
                                  {doc.url && (
                                    <>
                                      <Button
                                        type="button"
                                        size="icon"
                                        variant="ghost"
                                        data-viewer-readonly-allow="true"
                                        className="h-9 w-9 rounded-none"
                                        aria-label={`Ver ${doc.nombre}`}
                                        onClick={() => openDocumentPreview(doc._id)}
                                      >
                                        <Eye className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                                      </Button>
                                      <Button
                                        type="button"
                                        size="icon"
                                        variant="ghost"
                                        data-viewer-readonly-allow="true"
                                        className="h-9 w-9 rounded-none"
                                        aria-label={`Descargar ${doc.nombre}`}
                                        onClick={() => handleDownload(doc.url!, doc.nombre)}
                                      >
                                        <Download className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                                      </Button>
                                    </>
                                  )}
                                  <SalesRowActions
                                    target={{ kind: "document", item: doc }}
                                    canEdit={canEditDocuments}
                                    onHistory={() => setHistoryDocument(doc)}
                                    onRename={startRename}
                                    onMove={startMove}
                                    onDelete={(target) => {
                                      setSelectedTarget(target);
                                      setDeleteTarget(target);
                                    }}
                                  />
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
                    {visibleFolders.map((folder) => (
                      <div key={folder._id} className="min-h-32 border border-border p-4 hover:bg-background">
                        <div className="mb-4 flex items-center justify-between">
                          <Folder className="h-8 w-8 fill-muted-foreground text-foreground" aria-hidden="true" />
                          <SalesRowActions
                            target={{ kind: "folder", item: folder }}
                            canEdit={canEditDocuments}
                            onRename={startRename}
                            onMove={startMove}
                            onDelete={(target) => {
                              setSelectedTarget(target);
                              setDeleteTarget(target);
                            }}
                          />
                        </div>
                        <button
                          type="button"
                          data-viewer-readonly-allow="true"
                          className="block text-left font-medium text-foreground [overflow-wrap:anywhere] hover:underline"
                          onClick={() => setCurrentFolderId(folder._id)}
                        >
                          {folder.nombre}
                        </button>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {folderItemCount.get(folder._id) || 0} elementos
                        </p>
                      </div>
                    ))}

                    {documentos.map((doc) => {
                      const transaction = doc.sales_transaccion_id
                        ? salesTransaccionesById.get(doc.sales_transaccion_id)
                        : undefined;
                      return (
                        <div key={doc._id} className="min-h-40 border border-border p-4 hover:bg-background">
                          <div className="mb-4 flex items-center justify-between gap-2">
                            {getFileIcon(doc, "h-8 w-8 shrink-0")}
                            <div className="flex items-center gap-1">
                              {doc.url && (
                                <>
                                  <Button
                                    type="button"
                                    size="icon"
                                    variant="ghost"
                                    data-viewer-readonly-allow="true"
                                    className="h-9 w-9 rounded-none"
                                    aria-label={`Ver ${doc.nombre}`}
                                    onClick={() => openDocumentPreview(doc._id)}
                                  >
                                    <Eye className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                                  </Button>
                                  <Button
                                    type="button"
                                    size="icon"
                                    variant="ghost"
                                    data-viewer-readonly-allow="true"
                                    className="h-9 w-9 rounded-none"
                                    aria-label={`Descargar ${doc.nombre}`}
                                    onClick={() => handleDownload(doc.url!, doc.nombre)}
                                  >
                                    <Download className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                                  </Button>
                                </>
                              )}
                              <SalesRowActions
                                target={{ kind: "document", item: doc }}
                                canEdit={canEditDocuments}
                                onHistory={() => setHistoryDocument(doc)}
                                onRename={startRename}
                                onMove={startMove}
                                onDelete={(target) => {
                                  setSelectedTarget(target);
                                  setDeleteTarget(target);
                                }}
                              />
                            </div>
                          </div>
                          <button
                            type="button"
                            data-viewer-readonly-allow="true"
                            className="text-left font-medium text-foreground [overflow-wrap:anywhere] hover:underline"
                            onClick={() => openDocumentPreview(doc._id)}
                          >
                            {doc.nombre}
                          </button>
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <Badge
                              variant="outline"
                              className={`${getDocumentTypeBadgeClass(doc.type)} rounded-none px-2 py-0.5 text-xs font-normal capitalize`}
                            >
                              {doc.type}
                            </Badge>
                            {doc.size ? (
                              <span className="text-xs text-muted-foreground">{formatFileSize(doc.size)}</span>
                            ) : null}
                          </div>
                          {(transaction?.nombre_cliente || transaction?.factura || transaction?.codigo_referencia) && (
                            <p className="mt-2 text-xs text-muted-foreground [overflow-wrap:anywhere]">
                              {transaction.nombre_cliente || transaction.factura || transaction.codigo_referencia}
                            </p>
                          )}
                          <p className="mt-1 text-xs text-muted-foreground">
                            {formatDate(doc.uploaded_at || doc._creationTime)}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}

                {documentosPage && (
                  <SalesPaginationControls
                    page={documentosPage.page}
                    pageSize={documentosPage.pageSize}
                    total={documentosPage.total}
                    totalPages={documentosPage.totalPages}
                    onPageChange={setPage}
                  />
                )}
              </>
            )}
          </main>
        </div>

        <Dialog open={folderDialogOpen} onOpenChange={setFolderDialogOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle className="font-normal">Nueva carpeta</DialogTitle>
              <DialogDescription>
                Crea una carpeta dentro de{" "}
                {(folderDialogParentId ? folderById.get(folderDialogParentId)?.nombre : currentFolder?.nombre) ||
                  "Documentos"}
                .
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="sales-folder-name">Nombre</Label>
              <Input
                id="sales-folder-name"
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
          <DialogContent>
            <DialogHeader>
              <DialogTitle className="font-normal">Renombrar</DialogTitle>
              <DialogDescription>{selectedTargetLabel}</DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="sales-rename-name">Nombre</Label>
              <Input
                id="sales-rename-name"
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
          footerClassName="flex-col items-stretch gap-3 px-4 sm:flex-row sm:items-center sm:gap-0 sm:px-9"
          itemName={selectedTargetLabel}
          currentLocationId={
            selectedTarget?.kind === "document"
              ? selectedTarget.item.folder_id === metadata?.projectRootFolderId
                ? undefined
                : selectedTarget.item.folder_id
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
          <AlertDialogContent>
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

function SalesRowActions({
  target,
  canEdit,
  onHistory,
  onRename,
  onMove,
  onDelete,
}: {
  target: MenuTarget;
  canEdit: boolean;
  onHistory?: () => void;
  onRename: (target: MenuTarget) => void;
  onMove: (target: MenuTarget) => void;
  onDelete: (target: MenuTarget) => void;
}) {
  if (!canEdit && !(target.kind === "document" && onHistory)) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          data-viewer-readonly-allow={target.kind === "document" && onHistory ? "true" : undefined}
          className="h-9 w-9 rounded-none"
          aria-label={`Acciones de ${target.item.nombre}`}
        >
          <MoreVertical className="h-4 w-4 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="rounded-none">
        {onHistory && target.kind === "document" && (
          <DropdownMenuItem data-viewer-readonly-allow="true" onClick={onHistory}>
            <History className="h-4 w-4" />
            {canEdit ? "Historial y reemplazo" : "Ver historial"}
          </DropdownMenuItem>
        )}
        {canEdit && (
          <>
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
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SalesPaginationControls({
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
          className="h-9 w-7 rounded-none"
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
              className="h-9 min-w-7 rounded-none px-1"
              aria-label={`Página ${item}`}
              aria-current={item === page ? "page" : undefined}
              onClick={() => onPageChange(item)}
            >
              {item}
            </Button>
          ),
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-9 w-7 rounded-none"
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

  byParent.forEach((siblings) => siblings.sort((a, b) => a.nombre.localeCompare(b.nombre, "es")));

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
