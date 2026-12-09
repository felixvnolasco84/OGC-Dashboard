import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  File,
  FileArchive,
  FileImage,
  FileSpreadsheet,
  FileText,
  Loader2,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatFileSize, getFileExtension, getPreviewKind } from "@/lib/attachments";

const PdfAndImageViewer = lazy(() => import("./PdfAndImageViewer"));

export type PreviewDocumentItem = {
  id?: string;
  name: string;
  url?: string | null;
  mimeType?: string | null;
  type?: string | null;
  size?: number | null;
  subtitle?: string | null;
};

type DocumentPreviewDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: PreviewDocumentItem[];
  initialIndex?: number;
};

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 2.5;
const ZOOM_STEP = 0.25;

function renderFallbackIcon(name: string) {
  const ext = getFileExtension(name);
  if (["jpg", "jpeg", "png", "webp", "gif", "bmp", "svg", "heic", "heif"].includes(ext)) {
    return <FileImage className="h-12 w-12 text-info" aria-hidden="true" />;
  }
  if (["xls", "xlsx", "csv"].includes(ext)) {
    return <FileSpreadsheet className="h-12 w-12 text-success" aria-hidden="true" />;
  }
  if (["zip", "rar", "7z"].includes(ext)) {
    return <FileArchive className="h-12 w-12 text-warning" aria-hidden="true" />;
  }
  if (["pdf", "doc", "docx", "txt", "xml"].includes(ext)) {
    return <FileText className="h-12 w-12 text-muted-foreground" aria-hidden="true" />;
  }
  return <File className="h-12 w-12 text-muted-foreground" aria-hidden="true" />;
}

export function DocumentPreviewDialog({
  open,
  onOpenChange,
  items,
  initialIndex = 0,
}: DocumentPreviewDialogProps) {
  const [currentIndex, setCurrentIndex] = useState(initialIndex);
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    if (!open) return;
    const boundedIndex = Math.max(0, Math.min(initialIndex, Math.max(0, items.length - 1)));
    setCurrentIndex(boundedIndex);
    setPage(1);
    setPageCount(1);
    setZoom(1);
  }, [initialIndex, items.length, open]);

  const currentItem = items[currentIndex] || items[0];

  useEffect(() => {
    setPage(1);
    setPageCount(1);
    setZoom(1);
  }, [currentIndex, currentItem?.url]);

  const showPrevious = useCallback(() => {
    if (items.length <= 1) return;
    setCurrentIndex((index) => (index === 0 ? items.length - 1 : index - 1));
  }, [items.length]);

  const showNext = useCallback(() => {
    if (items.length <= 1) return;
    setCurrentIndex((index) => (index === items.length - 1 ? 0 : index + 1));
  }, [items.length]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if (event.key === "ArrowLeft" && items.length > 1) {
        event.preventDefault();
        showPrevious();
      } else if (event.key === "ArrowRight" && items.length > 1) {
        event.preventDefault();
        showNext();
      } else if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        setZoom((z) => Math.min(MAX_ZOOM, Number((z + ZOOM_STEP).toFixed(2))));
      } else if (event.key === "-") {
        event.preventDefault();
        setZoom((z) => Math.max(MIN_ZOOM, Number((z - ZOOM_STEP).toFixed(2))));
      } else if (event.key === "0") {
        event.preventDefault();
        setZoom(1);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [items.length, open, showNext, showPrevious]);

  if (!currentItem) return null;

  const previewKind = currentItem.url
    ? getPreviewKind({
        mimeType: currentItem.mimeType,
        name: currentItem.name,
        url: currentItem.url,
      })
    : "unsupported";
  const canPreviewMedia = Boolean(currentItem.url) && previewKind !== "unsupported";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-viewer-readonly-allow="true"
        className="flex h-[90vh] max-h-[90vh] w-[95vw] !max-w-[min(95vw,1200px)] flex-col gap-0 overflow-hidden rounded-none border-border bg-card p-0 text-foreground"
      >
        <DialogHeader className="shrink-0 border-b border-border bg-card py-3 pl-4 pr-14 sm:pl-6 sm:pr-14">
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle className="min-w-0 truncate text-base font-medium text-foreground">
              {currentItem.name}
            </DialogTitle>
            {currentItem.type && (
              <Badge variant="outline" className="rounded-none border-border bg-muted px-2 py-0.5 text-xs font-normal capitalize">
                {currentItem.type}
              </Badge>
            )}
            {currentItem.size ? (
              <span className="text-xs text-subtle-foreground tabular-nums">
                {formatFileSize(currentItem.size)}
              </span>
            ) : null}
            {items.length > 1 && (
              <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                {currentIndex + 1} / {items.length}
              </span>
            )}
          </div>
          <DialogDescription className="sr-only">
            Vista previa integrada de documentos con controles de zoom, paginación y descarga.
          </DialogDescription>
          {currentItem.subtitle && (
            <p className="truncate text-xs text-muted-foreground">{currentItem.subtitle}</p>
          )}
        </DialogHeader>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-background px-4 py-2 sm:px-6">
          <div className="flex flex-wrap items-center gap-1">
            {items.length > 1 && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 rounded-none px-2"
                  onClick={showPrevious}
                  aria-label="Documento anterior"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  Anterior
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 rounded-none px-2"
                  onClick={showNext}
                  aria-label="Documento siguiente"
                >
                  Siguiente
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </>
            )}

            {canPreviewMedia && previewKind === "pdf" && pageCount > 1 && (
              <div className="ml-1 flex items-center gap-1 border-l border-border pl-2">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-8 w-8 rounded-none"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  aria-label="Página anterior"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </Button>
                <span className="px-2 text-xs text-muted-foreground tabular-nums">
                  Pág. {page} / {pageCount}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-8 w-8 rounded-none"
                  disabled={page >= pageCount}
                  onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
                  aria-label="Página siguiente"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {canPreviewMedia && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-8 w-8 rounded-none"
                  disabled={zoom <= MIN_ZOOM}
                  onClick={() => setZoom((z) => Math.max(MIN_ZOOM, Number((z - ZOOM_STEP).toFixed(2))))}
                  aria-label="Alejar"
                  title="Alejar"
                >
                  <ZoomOut className="h-4 w-4" aria-hidden="true" />
                </Button>
                <span className="min-w-12 text-center text-xs text-muted-foreground tabular-nums">
                  {Math.round(zoom * 100)}%
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-8 w-8 rounded-none"
                  disabled={zoom >= MAX_ZOOM}
                  onClick={() => setZoom((z) => Math.min(MAX_ZOOM, Number((z + ZOOM_STEP).toFixed(2))))}
                  aria-label="Acercar"
                  title="Acercar"
                >
                  <ZoomIn className="h-4 w-4" aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 rounded-none"
                  disabled={zoom === 1}
                  onClick={() => setZoom(1)}
                  aria-label="Restablecer zoom"
                  title="Restablecer zoom"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </>
            )}

            {currentItem.url && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 rounded-none"
                  asChild
                >
                  <a href={currentItem.url} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                    Abrir en pestaña
                  </a>
                </Button>
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  className="h-8 rounded-none"
                  asChild
                >
                  <a
                    href={currentItem.url}
                    download={currentItem.name}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                    Descargar
                  </a>
                </Button>
              </>
            )}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-auto bg-muted/40 p-4 sm:p-6">
          {canPreviewMedia && currentItem.url ? (
            <Suspense
              fallback={
                <div className="flex h-full min-h-64 items-center justify-center">
                  <Loader2 className="h-7 w-7 animate-spin text-muted-foreground" />
                </div>
              }
            >
              <PdfAndImageViewer
                url={currentItem.url}
                mimeType={currentItem.mimeType || (previewKind === "pdf" ? "application/pdf" : undefined)}
                fileName={currentItem.name}
                page={page}
                zoom={zoom}
                onPageCountChange={setPageCount}
                ariaLabel={currentItem.name}
              />
            </Suspense>
          ) : (
            <div className="flex h-full min-h-64 flex-col items-center justify-center border border-dashed border-border bg-card p-8 text-center">
              {renderFallbackIcon(currentItem.name)}
              <h3 className="mt-4 text-base font-medium text-foreground">
                {currentItem.url
                  ? "Vista previa no disponible para este formato"
                  : "Archivo no disponible"}
              </h3>
              <p className="mt-1 max-w-md text-sm text-muted-foreground">
                {currentItem.url
                  ? "Puedes abrir este archivo en una nueva pestaña o descargarlo directamente a tu equipo."
                  : "Este registro no tiene una URL de archivo disponible."}
              </p>
              {currentItem.url && (
                <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                  <Button type="button" variant="outline" className="rounded-none" asChild>
                    <a href={currentItem.url} target="_blank" rel="noopener noreferrer">
                      <ExternalLink className="h-4 w-4" aria-hidden="true" />
                      Abrir en pestaña
                    </a>
                  </Button>
                  <Button type="button" className="rounded-none" asChild>
                    <a
                      href={currentItem.url}
                      download={currentItem.name}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Download className="h-4 w-4" aria-hidden="true" />
                      Descargar archivo
                    </a>
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
