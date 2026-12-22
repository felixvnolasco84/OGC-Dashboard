import { useEffect, useRef, useState, type ReactNode } from "react";
import { GlobalWorkerOptions, getDocument } from "pdfjs-dist";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import pdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { Loader2 } from "lucide-react";
import { isPdfFile } from "@/lib/attachments";
import { cn } from "@/lib/utils";

GlobalWorkerOptions.workerSrc = pdfWorker;

const MAX_CANVAS_DIM = 4096;

export type PdfRotation = 0 | 90 | 180 | 270;
export type CompareMode = "diff" | "overlay";

export type PdfAndImageViewerProps = {
  url: string;
  mimeType?: string | null;
  fileName?: string | null;
  page?: number;
  zoom?: number;
  renderScale?: number;
  rotation?: PdfRotation;
  compareUrl?: string | null;
  compareMimeType?: string | null;
  compareOpacity?: number;
  compareMode?: CompareMode;
  onPageCountChange?: (pageCount: number) => void;
  onViewportDimensions?: (dims: { width: number; height: number }) => void;
  overlay?: ReactNode;
  className?: string;
  ariaLabel?: string;
};

function computeEffectiveScale(baseScale: number, zoom: number, natWidth: number, natHeight: number) {
  const dpr = typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;
  const desired = Math.min(4, Math.max(baseScale, zoom * dpr * 1.25));
  const maxDim = Math.max(natWidth, natHeight, 1);
  const safeMax = MAX_CANVAS_DIM / maxDim;
  return Math.max(0.5, Math.min(desired, safeMax));
}

function loadImage(src: string, crossOrigin?: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (crossOrigin) img.crossOrigin = crossOrigin;
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image_load_error"));
    img.src = src;
  });
}

function drawRotatedImageToCanvas(
  canvas: HTMLCanvasElement,
  img: HTMLImageElement,
  rotation: PdfRotation,
  targetWidth?: number,
  targetHeight?: number,
) {
  const swapped = rotation === 90 || rotation === 270;
  const natW = swapped ? img.naturalHeight : img.naturalWidth;
  const natH = swapped ? img.naturalWidth : img.naturalHeight;
  const scaleFactor = Math.min(1, MAX_CANVAS_DIM / Math.max(natW, natH, 1));
  const outW = targetWidth ?? Math.max(1, Math.round(natW * scaleFactor));
  const outH = targetHeight ?? Math.max(1, Math.round(natH * scaleFactor));

  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.clearRect(0, 0, outW, outH);
  ctx.save();
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  if (swapped) {
    ctx.drawImage(img, -outH / 2, -outW / 2, outH, outW);
  } else {
    ctx.drawImage(img, -outW / 2, -outH / 2, outW, outH);
  }
  ctx.restore();
}

function compositeDiff(
  outputCanvas: HTMLCanvasElement,
  currentCanvas: HTMLCanvasElement,
  compareCanvas: HTMLCanvasElement,
  mode: CompareMode,
  opacity: number,
): boolean {
  const width = currentCanvas.width;
  const height = currentCanvas.height;
  outputCanvas.width = width;
  outputCanvas.height = height;
  const outCtx = outputCanvas.getContext("2d");
  if (!outCtx) return false;

  if (mode === "overlay") {
    outCtx.clearRect(0, 0, width, height);
    outCtx.drawImage(currentCanvas, 0, 0, width, height);
    outCtx.save();
    outCtx.globalAlpha = Math.max(0, Math.min(1, opacity));
    outCtx.drawImage(compareCanvas, 0, 0, width, height);
    outCtx.restore();
    return true;
  }

  try {
    const curCtx = currentCanvas.getContext("2d");
    const cmpCtx = compareCanvas.getContext("2d");
    if (!curCtx || !cmpCtx) return false;

    const scaledCmp = document.createElement("canvas");
    scaledCmp.width = width;
    scaledCmp.height = height;
    const scaledCmpCtx = scaledCmp.getContext("2d");
    if (!scaledCmpCtx) return false;
    scaledCmpCtx.fillStyle = "rgb(255,255,255)";
    scaledCmpCtx.fillRect(0, 0, width, height);
    scaledCmpCtx.drawImage(compareCanvas, 0, 0, width, height);

    const curData = curCtx.getImageData(0, 0, width, height);
    const cmpData = scaledCmpCtx.getImageData(0, 0, width, height);
    const outData = outCtx.createImageData(width, height);

    const curPx = curData.data;
    const cmpPx = cmpData.data;
    const outPx = outData.data;
    const weight = Math.max(0, Math.min(1, opacity));

    for (let i = 0; i < curPx.length; i += 4) {
      const ca = curPx[i + 3] / 255;
      const curL = (curPx[i] * 0.299 + curPx[i + 1] * 0.587 + curPx[i + 2] * 0.114) * ca + 255 * (1 - ca);

      const oa = cmpPx[i + 3] / 255;
      const cmpL = (cmpPx[i] * 0.299 + cmpPx[i + 1] * 0.587 + cmpPx[i + 2] * 0.114) * oa + 255 * (1 - oa);

      // Current (vigente) tinted blue; Archived (anterior) tinted red;
      // Multiply blend keeps identical ink dark/neutral and highlights changes clearly.
      const curR = curL;
      const curG = curL;
      const curB = 255;

      const cmpR = 255;
      const cmpG = cmpL;
      const cmpB = cmpL;

      const diffR = (curR * cmpR) / 255;
      const diffG = (curG * cmpG) / 255;
      const diffB = (curB * cmpB) / 255;

      // Blend from pure current image (weight=0) to full red/blue diff (weight=1)
      outPx[i] = Math.round(curL * (1 - weight) + diffR * weight);
      outPx[i + 1] = Math.round(curL * (1 - weight) + diffG * weight);
      outPx[i + 2] = Math.round(curL * (1 - weight) + diffB * weight);
      outPx[i + 3] = 255;
    }

    outCtx.putImageData(outData, 0, 0);
    return true;
  } catch {
    return false;
  }
}

export default function PdfAndImageViewer({
  url,
  mimeType,
  fileName,
  page = 1,
  zoom = 1,
  renderScale = 1.75,
  rotation = 0,
  compareUrl,
  compareMimeType,
  compareOpacity = 0.75,
  compareMode = "diff",
  onPageCountChange,
  onViewportDimensions,
  overlay,
  className,
  ariaLabel,
}: PdfAndImageViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const isPdf = isPdfFile({ mimeType, name: fileName, url });
  const isCompareActive = Boolean(compareUrl);
  const isComparePdf = compareUrl ? isPdfFile({ mimeType: compareMimeType, url: compareUrl }) : false;

  const [pdfDocument, setPdfDocument] = useState<PDFDocumentProxy>();
  const [comparePdfDocument, setComparePdfDocument] = useState<PDFDocumentProxy>();
  const [debouncedZoom, setDebouncedZoom] = useState(zoom);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [corsFallbackCompare, setCorsFallbackCompare] = useState(false);

  // Debounce zoom changes before triggering higher-res PDF re-renders
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedZoom(zoom), 120);
    return () => window.clearTimeout(timer);
  }, [zoom]);

  // Load primary PDF document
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

  // Load comparison PDF document when needed
  useEffect(() => {
    setCorsFallbackCompare(false);
    if (!compareUrl || !isComparePdf) {
      setComparePdfDocument(undefined);
      return;
    }

    let active = true;
    const loadingTask = getDocument({ url: compareUrl });
    void loadingTask.promise
      .then((document) => {
        if (!active) {
          void loadingTask.destroy();
          return;
        }
        setComparePdfDocument(document);
      })
      .catch(() => {
        if (active) {
          setComparePdfDocument(undefined);
          setCorsFallbackCompare(true);
        }
      });

    return () => {
      active = false;
      setComparePdfDocument(undefined);
      void loadingTask.destroy();
    };
  }, [compareUrl, isComparePdf]);

  const useCanvasMode = isPdf || rotation !== 0 || isCompareActive;

  // Render PDF or rotated/compared image onto canvas
  useEffect(() => {
    if (!useCanvasMode) return;
    if (!canvasRef.current) return;
    if (isPdf && (!pdfDocument || page < 1 || page > pdfDocument.numPages)) return;
    if (isCompareActive && isComparePdf && !comparePdfDocument && !corsFallbackCompare) return;

    let active = true;
    const renderTasks: RenderTask[] = [];
    setLoading(true);
    setError(undefined);
    setCorsFallbackCompare(false);

    const run = async () => {
      const targetCanvas = canvasRef.current;
      if (!targetCanvas) return;

      // 1. Render primary layer to offscreen canvas (or directly if no compare)
      const primaryCanvas = isCompareActive ? document.createElement("canvas") : targetCanvas;
      let dims = { width: 1, height: 1 };

      if (isPdf && pdfDocument) {
        const pdfPage = await pdfDocument.getPage(page);
        if (!active) return;
        const unitViewport = pdfPage.getViewport({ scale: 1, rotation });
        const effectiveScale = computeEffectiveScale(
          renderScale,
          debouncedZoom,
          unitViewport.width,
          unitViewport.height,
        );
        const viewport = pdfPage.getViewport({ scale: effectiveScale, rotation });
        primaryCanvas.width = Math.ceil(viewport.width);
        primaryCanvas.height = Math.ceil(viewport.height);
        dims = { width: primaryCanvas.width, height: primaryCanvas.height };
        const task = pdfPage.render({ canvas: primaryCanvas, viewport });
        renderTasks.push(task);
        await task.promise;
        if (!active) return;
      } else {
        let img: HTMLImageElement;
        try {
          img = await loadImage(url, isCompareActive ? "anonymous" : undefined);
        } catch {
          if (!active) return;
          if (isCompareActive) {
            img = await loadImage(url);
          } else {
            throw new Error("No fue posible abrir esta imagen.");
          }
        }
        if (!active) return;
        drawRotatedImageToCanvas(primaryCanvas, img, rotation);
        dims = { width: primaryCanvas.width, height: primaryCanvas.height };
      }

      onViewportDimensions?.(dims);

      // 2. Composite comparison layer if active
      if (isCompareActive && compareUrl) {
        const compareCanvas = document.createElement("canvas");
        let compareLoaded = false;

        if (isComparePdf && comparePdfDocument) {
          const cmpPageIndex = Math.min(page, comparePdfDocument.numPages);
          const cmpPage = await comparePdfDocument.getPage(cmpPageIndex);
          if (!active) return;
          const cmpUnit = cmpPage.getViewport({ scale: 1, rotation });
          const cmpScale = dims.width / Math.max(cmpUnit.width, 1);
          const cmpViewport = cmpPage.getViewport({ scale: cmpScale, rotation });
          compareCanvas.width = Math.ceil(cmpViewport.width);
          compareCanvas.height = Math.ceil(cmpViewport.height);
          const cmpTask = cmpPage.render({ canvas: compareCanvas, viewport: cmpViewport });
          renderTasks.push(cmpTask);
          await cmpTask.promise;
          compareLoaded = true;
        } else if (!isComparePdf) {
          try {
            const cmpImg = await loadImage(compareUrl, "anonymous");
            if (!active) return;
            drawRotatedImageToCanvas(compareCanvas, cmpImg, rotation, dims.width, dims.height);
            compareLoaded = true;
          } catch {
            compareLoaded = false;
          }
        }

        if (!active) return;
        const composited =
          compareLoaded &&
          compositeDiff(targetCanvas, primaryCanvas, compareCanvas, compareMode, compareOpacity);

        if (!composited) {
          // Graceful fallback: draw primary canvas and overlay comparison via CSS multiply
          targetCanvas.width = primaryCanvas.width;
          targetCanvas.height = primaryCanvas.height;
          const ctx = targetCanvas.getContext("2d");
          ctx?.drawImage(primaryCanvas, 0, 0);
          setCorsFallbackCompare(true);
        }
      }

      if (active) setLoading(false);
    };

    void run().catch((renderError: unknown) => {
      if (!active) return;
      if (renderError instanceof Error && renderError.name === "RenderingCancelledException") return;
      setError(
        renderError instanceof Error && renderError.message.includes("imagen")
          ? renderError.message
          : "No fue posible renderizar esta página.",
      );
      setLoading(false);
    });

    return () => {
      active = false;
      for (const task of renderTasks) task.cancel();
    };
  }, [
    compareMode,
    compareOpacity,
    comparePdfDocument,
    compareUrl,
    corsFallbackCompare,
    debouncedZoom,
    isCompareActive,
    isComparePdf,
    isPdf,
    onViewportDimensions,
    page,
    pdfDocument,
    renderScale,
    rotation,
    url,
    useCanvasMode,
  ]);

  return (
    <div
      className={cn("relative mx-auto", className)}
      style={{ width: `${zoom * 100}%`, minWidth: zoom > 1 ? "48rem" : undefined }}
    >
      <div className="relative overflow-hidden border border-border bg-card">
        {useCanvasMode ? (
          <canvas
            ref={canvasRef}
            className={cn("block h-auto w-full bg-card", loading && "min-h-64")}
            aria-label={ariaLabel || (isPdf ? `Página ${page} del documento` : fileName || "Vista previa del plano")}
          />
        ) : (
          <img
            src={url}
            alt={ariaLabel || fileName || "Vista previa de imagen"}
            className="block h-auto w-full select-none bg-card"
            draggable={false}
            onLoad={(event) => {
              const target = event.currentTarget;
              onViewportDimensions?.({ width: target.naturalWidth, height: target.naturalHeight });
              setLoading(false);
            }}
            onError={() => {
              setError("No fue posible abrir esta imagen.");
              setLoading(false);
            }}
          />
        )}

        {corsFallbackCompare && compareUrl && !isComparePdf && (
          <img
            src={compareUrl}
            alt="Versión de comparación superpuesta"
            className="pointer-events-none absolute inset-0 h-full w-full select-none object-contain mix-blend-multiply"
            style={{
              opacity: compareOpacity,
              transform: rotation ? `rotate(${rotation}deg)` : undefined,
              filter: compareMode === "diff" ? "sepia(1) hue-rotate(-50deg) saturate(4)" : undefined,
            }}
            draggable={false}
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
