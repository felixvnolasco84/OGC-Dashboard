import { useEffect, useRef, useState, type ReactNode } from "react";
import { GlobalWorkerOptions, getDocument } from "pdfjs-dist";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import pdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { Loader2 } from "lucide-react";
import { isPdfFile } from "@/lib/attachments";
import { cn } from "@/lib/utils";

GlobalWorkerOptions.workerSrc = pdfWorker;

export type PdfAndImageViewerProps = {
  url: string;
  mimeType?: string | null;
  fileName?: string | null;
  page?: number;
  zoom?: number;
  renderScale?: number;
  onPageCountChange?: (pageCount: number) => void;
  overlay?: ReactNode;
  className?: string;
  ariaLabel?: string;
};

export default function PdfAndImageViewer({
  url,
  mimeType,
  fileName,
  page = 1,
  zoom = 1,
  renderScale = 1.75,
  onPageCountChange,
  overlay,
  className,
  ariaLabel,
}: PdfAndImageViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const isPdf = isPdfFile({ mimeType, name: fileName, url });
  const [pdfDocument, setPdfDocument] = useState<PDFDocumentProxy>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();

  useEffect(() => {
    setError(undefined);
    if (!isPdf) {
      setPdfDocument(undefined);
      setLoading(true);
      onPageCountChange?.(1);
      return;
    }

    let active = true;
    const loadingTask = getDocument({ url });
    setLoading(true);
    void loadingTask.promise
      .then((document) => {
        if (!active) {
          void loadingTask.destroy();
          return;
        }
        setPdfDocument(document);
        onPageCountChange?.(document.numPages);
      })
      .catch(() => {
        if (active) {
          setError("No fue posible abrir este PDF.");
          setLoading(false);
        }
      });

    return () => {
      active = false;
      setPdfDocument(undefined);
      void loadingTask.destroy();
    };
  }, [isPdf, onPageCountChange, url]);

  useEffect(() => {
    if (!isPdf || !pdfDocument || !canvasRef.current || page < 1 || page > pdfDocument.numPages) return;
    let active = true;
    let renderTask: RenderTask | undefined;
    setLoading(true);
    setError(undefined);

    void pdfDocument
      .getPage(page)
      .then((pdfPage) => {
        if (!active || !canvasRef.current) return;
        const viewport = pdfPage.getViewport({ scale: renderScale });
        const canvas = canvasRef.current;
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        renderTask = pdfPage.render({ canvas, viewport });
        return renderTask.promise;
      })
      .then(() => {
        if (active) setLoading(false);
      })
      .catch((renderError: unknown) => {
        if (!active) return;
        if (renderError instanceof Error && renderError.name === "RenderingCancelledException") return;
        setError("No fue posible renderizar esta página.");
        setLoading(false);
      });

    return () => {
      active = false;
      renderTask?.cancel();
    };
  }, [isPdf, page, pdfDocument, renderScale]);

  return (
    <div
      className={cn("relative mx-auto", className)}
      style={{ width: `${zoom * 100}%`, minWidth: zoom > 1 ? "48rem" : undefined }}
    >
      <div className="relative overflow-hidden border border-border bg-card">
        {isPdf ? (
          <canvas
            ref={canvasRef}
            className={cn("block h-auto w-full bg-card", loading && "min-h-64")}
            aria-label={ariaLabel || `Página ${page} del documento`}
          />
        ) : (
          <img
            src={url}
            alt={ariaLabel || fileName || "Vista previa de imagen"}
            className="block h-auto w-full select-none bg-card"
            draggable={false}
            onLoad={() => setLoading(false)}
            onError={() => {
              setError("No fue posible abrir esta imagen.");
              setLoading(false);
            }}
          />
        )}

        {overlay}

        {loading && (
          <div className="absolute inset-0 flex items-center justify-center bg-card/80">
            <Loader2 className="h-8 w-8 animate-spin text-subtle-foreground" />
          </div>
        )}
        {error && (
          <div className="absolute inset-0 flex items-center justify-center bg-card p-8 text-center text-sm text-subtle-foreground">
            {error}
          </div>
        )}
      </div>
    </div>
  );
}
