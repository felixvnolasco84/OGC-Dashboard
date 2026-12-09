import { useEffect, useMemo, useRef, useState } from "react";
import PdfAndImageViewer from "@/components/documents/PdfAndImageViewer";
import { cn } from "@/lib/utils";
import type { AnnotationDraft, AnnotationTool, PlanoAnnotation } from "./planosTypes";

const COLORS = {
  annotation: "#EFA3E7",
};
const ANNOTATION_STROKE_WIDTH = 3;

type PlanCanvasProps = {
  url: string;
  mimeType: string;
  page: number;
  zoom: number;
  tool: AnnotationTool;
  annotations: PlanoAnnotation[];
  selectedAnnotationId?: string;
  readOnly?: boolean;
  onPageCountChange: (pageCount: number) => void;
  onDraft: (draft: AnnotationDraft) => void;
  onSelectAnnotation: (annotationId: string) => void;
};

type PointerDraft = {
  kind: "cloud" | "freehand";
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  points: Array<{ x: number; y: number }>;
};

function clamp(value: number) {
  return Math.min(1, Math.max(0, value));
}

function svgNumber(value: number) {
  return Number(value.toFixed(2));
}

function appendCloudLobes(
  commands: string[],
  start: { x: number; y: number },
  end: { x: number; y: number },
  normal: { x: number; y: number },
  depth: number,
  targetSpan: number,
) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  const count = Math.max(1, Math.round(length / targetSpan));
  for (let index = 1; index <= count; index += 1) {
    const startRatio = (index - 1) / count;
    const endRatio = index / count;
    const middleRatio = (startRatio + endRatio) / 2;
    commands.push(
      `Q ${svgNumber(start.x + dx * middleRatio + normal.x * depth)} ${svgNumber(
        start.y + dy * middleRatio + normal.y * depth,
      )} ${svgNumber(start.x + dx * endRatio)} ${svgNumber(start.y + dy * endRatio)}`,
    );
  }
}

function cloudPath(x: number, y: number, width: number, height: number) {
  const minSide = Math.min(width, height);
  const targetSpan = Math.max(30, Math.min(52, minSide * 0.45));
  const depth = Math.max(5, Math.min(16, targetSpan * 0.3, minSide * 0.18));
  const corner = Math.min(targetSpan * 0.48, width * 0.18, height * 0.18);
  const right = x + width;
  const bottom = y + height;
  const commands = [`M ${svgNumber(x + corner)} ${svgNumber(y)}`];

  appendCloudLobes(commands, { x: x + corner, y }, { x: right - corner, y }, { x: 0, y: -1 }, depth, targetSpan);
  commands.push(`Q ${svgNumber(right + depth)} ${svgNumber(y - depth)} ${svgNumber(right)} ${svgNumber(y + corner)}`);
  appendCloudLobes(commands, { x: right, y: y + corner }, { x: right, y: bottom - corner }, { x: 1, y: 0 }, depth, targetSpan);
  commands.push(`Q ${svgNumber(right + depth)} ${svgNumber(bottom + depth)} ${svgNumber(right - corner)} ${svgNumber(bottom)}`);
  appendCloudLobes(commands, { x: right - corner, y: bottom }, { x: x + corner, y: bottom }, { x: 0, y: 1 }, depth, targetSpan);
  commands.push(`Q ${svgNumber(x - depth)} ${svgNumber(bottom + depth)} ${svgNumber(x)} ${svgNumber(bottom - corner)}`);
  appendCloudLobes(commands, { x, y: bottom - corner }, { x, y: y + corner }, { x: -1, y: 0 }, depth, targetSpan);
  commands.push(`Q ${svgNumber(x - depth)} ${svgNumber(y - depth)} ${svgNumber(x + corner)} ${svgNumber(y)} Z`);
  return commands.join(" ");
}

function annotationStrokeOpacity(annotation: PlanoAnnotation, selected: boolean) {
  if (selected || annotation.status !== "Resuelta") return 1;
  return 0.55;
}

export default function PlanCanvas({
  url,
  mimeType,
  page,
  zoom,
  tool,
  annotations,
  selectedAnnotationId,
  readOnly,
  onPageCountChange,
  onDraft,
  onSelectAnnotation,
}: PlanCanvasProps) {
  const overlayRef = useRef<SVGSVGElement>(null);
  const [pointerDraft, setPointerDraft] = useState<PointerDraft>();

  useEffect(() => {
    setPointerDraft(undefined);
  }, [url, mimeType]);

  const visibleAnnotations = useMemo(
    () => annotations.filter((annotation) => annotation.pagina === page),
    [annotations, page],
  );

  const pointerPosition = (event: React.PointerEvent<SVGSVGElement>) => {
    const bounds = overlayRef.current?.getBoundingClientRect();
    if (!bounds) return { x: 0, y: 0 };
    return {
      x: clamp((event.clientX - bounds.left) / bounds.width),
      y: clamp((event.clientY - bounds.top) / bounds.height),
    };
  };

  const handlePointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    if (readOnly || tool === "select") return;
    const point = pointerPosition(event);
    event.currentTarget.setPointerCapture(event.pointerId);
    setPointerDraft({
      kind: tool,
      startX: point.x,
      startY: point.y,
      currentX: point.x,
      currentY: point.y,
      points: tool === "freehand" ? [point] : [],
    });
  };

  const handlePointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!pointerDraft) return;
    const point = pointerPosition(event);
    setPointerDraft((current) => {
      if (!current) return current;
      return {
        ...current,
        currentX: point.x,
        currentY: point.y,
        points:
          current.kind === "freehand" && current.points.length < 600
            ? [...current.points, point]
            : current.points,
      };
    });
  };

  const handlePointerUp = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!pointerDraft) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (pointerDraft.kind === "cloud") {
      const x = Math.min(pointerDraft.startX, pointerDraft.currentX);
      const y = Math.min(pointerDraft.startY, pointerDraft.currentY);
      const width = Math.abs(pointerDraft.currentX - pointerDraft.startX);
      const height = Math.abs(pointerDraft.currentY - pointerDraft.startY);
      if (width >= 0.002 && height >= 0.002) {
        onDraft({ pagina: page, tipo: "cloud", x, y, width, height });
      }
    } else if (pointerDraft.points.length >= 2) {
      onDraft({ pagina: page, tipo: "freehand", puntos: pointerDraft.points });
    }
    setPointerDraft(undefined);
  };

  const previewCloudPath =
    pointerDraft?.kind === "cloud"
      ? {
          x: Math.min(pointerDraft.startX, pointerDraft.currentX) * 1000,
          y: Math.min(pointerDraft.startY, pointerDraft.currentY) * 1000,
          width: Math.abs(pointerDraft.currentX - pointerDraft.startX) * 1000,
          height: Math.abs(pointerDraft.currentY - pointerDraft.startY) * 1000,
        }
      : undefined;

  return (
    <PdfAndImageViewer
      url={url}
      mimeType={mimeType}
      page={page}
      zoom={zoom}
      onPageCountChange={onPageCountChange}
      ariaLabel={mimeType === "application/pdf" ? `Página ${page} del plano` : "Plano arquitectónico"}
      overlay={(
        <svg
          ref={overlayRef}
          viewBox="0 0 1000 1000"
          preserveAspectRatio="none"
          className={cn(
            "absolute inset-0 h-full w-full",
            tool === "select" ? "cursor-default touch-pan-x touch-pan-y" : "cursor-crosshair touch-none",
          )}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={() => setPointerDraft(undefined)}
          aria-label="Capa de anotaciones"
        >
          {visibleAnnotations.map((annotation, index) => {
            const selected = annotation._id === selectedAnnotationId;
            const strokeOpacity = annotationStrokeOpacity(annotation, selected);
            const commonProps = {
              role: "button",
              tabIndex: 0,
              "aria-label": `Anotación ${index + 1}: ${annotation.comentario}`,
              onPointerDown: (event: React.PointerEvent<SVGElement>) => event.stopPropagation(),
              onClick: () => onSelectAnnotation(annotation._id),
              onKeyDown: (event: React.KeyboardEvent<SVGElement>) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onSelectAnnotation(annotation._id);
                }
              },
            };

            if (annotation.tipo === "pin" && annotation.x !== undefined && annotation.y !== undefined) {
              const width = 64;
              const height = 48;
              const x = Math.max(12, Math.min(1000 - width - 12, annotation.x * 1000 - width / 2));
              const y = Math.max(12, Math.min(1000 - height - 12, annotation.y * 1000 - height / 2));
              const path = cloudPath(x, y, width, height);
              return (
                <g key={annotation._id} className="cursor-pointer" {...commonProps}>
                  <path d={path} fill="none" stroke="transparent" strokeWidth="18" vectorEffect="non-scaling-stroke" pointerEvents="stroke" />
                  <path d={path} fill="none" stroke={COLORS.annotation} strokeWidth={selected ? 4 : ANNOTATION_STROKE_WIDTH} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" opacity={strokeOpacity} pointerEvents="none" />
                </g>
              );
            }

            if (
              (annotation.tipo === "rectangle" || annotation.tipo === "cloud") &&
              annotation.x !== undefined &&
              annotation.y !== undefined &&
              annotation.width !== undefined &&
              annotation.height !== undefined
            ) {
              const path = cloudPath(annotation.x * 1000, annotation.y * 1000, annotation.width * 1000, annotation.height * 1000);
              return (
                <g key={annotation._id} className="cursor-pointer" {...commonProps}>
                  <path d={path} fill="none" stroke="transparent" strokeWidth="18" vectorEffect="non-scaling-stroke" pointerEvents="stroke" />
                  <path d={path} fill="none" stroke={COLORS.annotation} strokeWidth={selected ? 4 : ANNOTATION_STROKE_WIDTH} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" opacity={strokeOpacity} pointerEvents="none" />
                </g>
              );
            }

            if (annotation.tipo === "freehand" && annotation.puntos?.length) {
              const points = annotation.puntos.map((point) => `${point.x * 1000},${point.y * 1000}`).join(" ");
              return (
                <g key={annotation._id} className="cursor-pointer" {...commonProps}>
                  <polyline points={points} fill="none" stroke="transparent" strokeWidth="18" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" pointerEvents="stroke" />
                  <polyline points={points} fill="none" stroke={COLORS.annotation} strokeWidth={selected ? 4 : ANNOTATION_STROKE_WIDTH} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" opacity={strokeOpacity} pointerEvents="none" />
                </g>
              );
            }
            return null;
          })}

          {previewCloudPath && (
            <path
              d={cloudPath(previewCloudPath.x, previewCloudPath.y, previewCloudPath.width, previewCloudPath.height)}
              fill="none"
              stroke={COLORS.annotation}
              strokeWidth={ANNOTATION_STROKE_WIDTH}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
              pointerEvents="none"
            />
          )}
          {pointerDraft?.kind === "freehand" && pointerDraft.points.length > 1 && (
            <polyline
              points={pointerDraft.points.map((point) => `${point.x * 1000},${point.y * 1000}`).join(" ")}
              fill="none"
              stroke={COLORS.annotation}
              strokeWidth={ANNOTATION_STROKE_WIDTH}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
              pointerEvents="none"
            />
          )}
        </svg>
      )}
    />
  );
}
