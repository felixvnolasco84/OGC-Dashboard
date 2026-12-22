import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import PdfAndImageViewer, {
  type CompareMode,
  type PdfRotation,
} from "@/components/documents/PdfAndImageViewer";
import { cn } from "@/lib/utils";
import {
  DEFAULT_ANNOTATION_COLOR,
  type AnnotationDraft,
  type AnnotationTool,
  type PlanoAnnotation,
} from "./planosTypes";
import {
  computePolygonArea,
  computePolylineDistance,
  formatMeasurement,
  type CalibrationSpec,
  type NormalizedPoint,
} from "./planMeasurements";

const ANNOTATION_STROKE_WIDTH = 3;
const LEGACY_CLOUD_COLOR = "#EFA3E7";
const MEASURE_COLOR = "#0891B2";

type PlanCanvasProps = {
  url: string;
  mimeType: string;
  page: number;
  zoom: number;
  rotation?: PdfRotation;
  tool: AnnotationTool;
  activeColor?: string;
  showAnnotations?: boolean;
  compareUrl?: string | null;
  compareMimeType?: string | null;
  compareOpacity?: number;
  compareMode?: CompareMode;
  annotations: PlanoAnnotation[];
  linkCountsByAnnotation?: Record<string, number>;
  selectedAnnotationId?: string;
  readOnly?: boolean;
  calibration?: CalibrationSpec | null;
  measurementPoints?: NormalizedPoint[];
  onMeasurementPointsChange?: (points: NormalizedPoint[]) => void;
  onCalibrationDraft?: (draft: {
    point_a: NormalizedPoint;
    point_b: NormalizedPoint;
    aspect_ratio: number;
  }) => void;
  onAspectRatioChange?: (aspectRatio: number) => void;
  onPageCountChange: (pageCount: number) => void;
  onZoomChange?: (zoom: number) => void;
  onDraft: (draft: AnnotationDraft) => void;
  onSelectAnnotation: (annotationId: string) => void;
};

type Point = NormalizedPoint;

type PointerDraft = {
  kind: "rectangle" | "cloud" | "arrow" | "freehand" | "calibrate";
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  points: Point[];
};

type PanState = {
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startScrollLeft: number;
  startScrollTop: number;
  scrollContainer: HTMLElement;
};

function clamp(value: number) {
  return Math.min(1, Math.max(0, value));
}

function svgNumber(value: number) {
  return Number(value.toFixed(2));
}

function toViewPoint(p: Point, rotation: PdfRotation): Point {
  if (rotation === 90) return { x: 1 - p.y, y: p.x };
  if (rotation === 180) return { x: 1 - p.x, y: 1 - p.y };
  if (rotation === 270) return { x: p.y, y: 1 - p.x };
  return p;
}

function toSheetPoint(p: Point, rotation: PdfRotation): Point {
  if (rotation === 90) return { x: p.y, y: 1 - p.x };
  if (rotation === 180) return { x: 1 - p.x, y: 1 - p.y };
  if (rotation === 270) return { x: 1 - p.y, y: p.x };
  return p;
}

function viewRectFromSheetRect(
  x: number,
  y: number,
  width: number,
  height: number,
  rotation: PdfRotation,
) {
  const a = toViewPoint({ x, y }, rotation);
  const b = toViewPoint({ x: x + width, y: y + height }, rotation);
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y),
  };
}

function sheetRectFromViewPoints(p1: Point, p2: Point, rotation: PdfRotation) {
  const s1 = toSheetPoint(p1, rotation);
  const s2 = toSheetPoint(p2, rotation);
  return {
    x: Math.min(s1.x, s2.x),
    y: Math.min(s1.y, s2.y),
    width: Math.abs(s2.x - s1.x),
    height: Math.abs(s2.y - s1.y),
  };
}

function findScrollContainer(element: Element | null): HTMLElement | null {
  let node = element?.parentElement ?? null;
  while (node) {
    const style = window.getComputedStyle(node);
    const canScroll =
      style.overflowX === "auto" ||
      style.overflowX === "scroll" ||
      style.overflowY === "auto" ||
      style.overflowY === "scroll";
    if (canScroll) return node;
    node = node.parentElement;
  }
  return null;
}

function appendCloudLobes(
  commands: string[],
  start: Point,
  end: Point,
  normal: Point,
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

function annotationColor(annotation: PlanoAnnotation) {
  if (annotation.color) return annotation.color;
  if (annotation.tipo === "measurement_line" || annotation.tipo === "measurement_area") {
    return MEASURE_COLOR;
  }
  return annotation.tipo === "cloud" || annotation.tipo === "freehand"
    ? LEGACY_CLOUD_COLOR
    : DEFAULT_ANNOTATION_COLOR;
}

function annotationStrokeOpacity(annotation: PlanoAnnotation, selected: boolean) {
  if (selected || annotation.status !== "Resuelta") return 1;
  return 0.55;
}

function sanitizeMarkerId(id: string) {
  return `arrow-${id.replace(/[^a-zA-Z0-9_-]/g, "")}`;
}

function centroid(points: Point[]): Point {
  if (points.length === 0) return { x: 0, y: 0 };
  const sum = points.reduce((acc, p) => ({ x: acc.x + p.x, y: acc.y + p.y }), { x: 0, y: 0 });
  return { x: sum.x / points.length, y: sum.y / points.length };
}

function renderLinkBadge(cx: number, cy: number, count: number) {
  if (count <= 0) return null;
  const label = count > 9 ? "9+" : String(count);
  return (
    <g pointerEvents="none">
      <circle cx={cx} cy={cy} r="9" fill="hsl(var(--foreground))" stroke="hsl(var(--card))" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
      <text x={cx} y={cy + 3.5} textAnchor="middle" fill="hsl(var(--card))" fontSize="9.5" fontWeight="700">
        {label}
      </text>
    </g>
  );
}

export default function PlanCanvas({
  url,
  mimeType,
  page,
  zoom,
  rotation = 0,
  tool,
  activeColor = DEFAULT_ANNOTATION_COLOR,
  showAnnotations = true,
  compareUrl,
  compareMimeType,
  compareOpacity = 0.75,
  compareMode = "diff",
  annotations,
  linkCountsByAnnotation,
  selectedAnnotationId,
  readOnly,
  calibration,
  measurementPoints = [],
  onMeasurementPointsChange,
  onCalibrationDraft,
  onAspectRatioChange,
  onPageCountChange,
  onZoomChange,
  onDraft,
  onSelectAnnotation,
}: PlanCanvasProps) {
  const overlayRef = useRef<SVGSVGElement>(null);
  const sheetAspectRatioRef = useRef(1.414); // A-series default until loaded
  const [pointerDraft, setPointerDraft] = useState<PointerDraft>();
  const [panState, setPanState] = useState<PanState>();
  const [spacePressed, setSpacePressed] = useState(false);

  const handleViewportDimensions = useCallback(
    (dims: { width: number; height: number }) => {
      if (dims.width <= 0 || dims.height <= 0) return;
      const swapped = rotation === 90 || rotation === 270;
      const naturalW = swapped ? dims.height : dims.width;
      const naturalH = swapped ? dims.width : dims.height;
      const ratio = naturalW / Math.max(naturalH, 1);
      sheetAspectRatioRef.current = ratio;
      onAspectRatioChange?.(ratio);
    },
    [onAspectRatioChange, rotation],
  );

  useEffect(() => {
    setPointerDraft(undefined);
  }, [url, mimeType, rotation]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== "Space") return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      setSpacePressed(true);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === "Space") setSpacePressed(false);
    };
    const onBlur = () => setSpacePressed(false);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  const visibleAnnotations = useMemo(
    () => (showAnnotations ? annotations.filter((annotation) => annotation.pagina === page) : []),
    [annotations, page, showAnnotations],
  );

  const pointerViewPosition = (event: React.PointerEvent<SVGSVGElement>): Point => {
    const bounds = overlayRef.current?.getBoundingClientRect();
    if (!bounds) return { x: 0, y: 0 };
    return {
      x: clamp((event.clientX - bounds.left) / bounds.width),
      y: clamp((event.clientY - bounds.top) / bounds.height),
    };
  };

  const handleWheel = (event: React.WheelEvent<SVGSVGElement>) => {
    if (!onZoomChange || (!event.ctrlKey && !event.metaKey)) return;
    event.preventDefault();
    const delta = event.deltaY < 0 ? 0.25 : -0.25;
    onZoomChange(Math.min(4, Math.max(0.5, Number((zoom + delta).toFixed(2)))));
  };

  const shouldPan = (event: React.PointerEvent<SVGSVGElement>) =>
    event.button === 1 || spacePressed || (tool === "select" && event.button === 0);

  const handlePointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    if (shouldPan(event)) {
      const container = findScrollContainer(overlayRef.current);
      if (container) {
        if (event.button === 1) event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        setPanState({
          pointerId: event.pointerId,
          startClientX: event.clientX,
          startClientY: event.clientY,
          startScrollLeft: container.scrollLeft,
          startScrollTop: container.scrollTop,
          scrollContainer: container,
        });
      }
      return;
    }

    if (tool === "measure_line" || tool === "measure_area") {
      if (event.button !== 0) return;
      const viewPoint = pointerViewPosition(event);
      const sheetPoint = toSheetPoint(viewPoint, rotation);
      onMeasurementPointsChange?.([...measurementPoints, sheetPoint]);
      return;
    }

    if (readOnly || tool === "select") return;
    const viewPoint = pointerViewPosition(event);

    if (tool === "pin" || tool === "text") {
      const sheetPoint = toSheetPoint(viewPoint, rotation);
      onDraft({
        pagina: page,
        tipo: tool,
        x: sheetPoint.x,
        y: sheetPoint.y,
        color: activeColor,
      });
      return;
    }

    event.currentTarget.setPointerCapture(event.pointerId);
    setPointerDraft({
      kind: tool,
      startX: viewPoint.x,
      startY: viewPoint.y,
      currentX: viewPoint.x,
      currentY: viewPoint.y,
      points: tool === "freehand" ? [viewPoint] : [],
    });
  };

  const handlePointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    if (panState && panState.pointerId === event.pointerId) {
      const dx = event.clientX - panState.startClientX;
      const dy = event.clientY - panState.startClientY;
      panState.scrollContainer.scrollLeft = panState.startScrollLeft - dx;
      panState.scrollContainer.scrollTop = panState.startScrollTop - dy;
      return;
    }

    if (!pointerDraft) return;
    const point = pointerViewPosition(event);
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
    if (panState && panState.pointerId === event.pointerId) {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      setPanState(undefined);
      return;
    }

    if (!pointerDraft) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    if (pointerDraft.kind === "calibrate") {
      const a = toSheetPoint({ x: pointerDraft.startX, y: pointerDraft.startY }, rotation);
      const b = toSheetPoint({ x: pointerDraft.currentX, y: pointerDraft.currentY }, rotation);
      const ratio = sheetAspectRatioRef.current;
      if (Math.hypot((b.x - a.x) * ratio, b.y - a.y) >= 0.005) {
        onCalibrationDraft?.({ point_a: a, point_b: b, aspect_ratio: ratio });
      }
    } else if (pointerDraft.kind === "cloud" || pointerDraft.kind === "rectangle") {
      const rect = sheetRectFromViewPoints(
        { x: pointerDraft.startX, y: pointerDraft.startY },
        { x: pointerDraft.currentX, y: pointerDraft.currentY },
        rotation,
      );
      if (rect.width >= 0.01 && rect.height >= 0.01) {
        onDraft({
          pagina: page,
          tipo: pointerDraft.kind,
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
          color: activeColor,
        });
      }
    } else if (pointerDraft.kind === "arrow") {
      const start = toSheetPoint({ x: pointerDraft.startX, y: pointerDraft.startY }, rotation);
      const end = toSheetPoint({ x: pointerDraft.currentX, y: pointerDraft.currentY }, rotation);
      if (Math.hypot(end.x - start.x, end.y - start.y) >= 0.01) {
        onDraft({
          pagina: page,
          tipo: "arrow",
          x: start.x,
          y: start.y,
          end_x: end.x,
          end_y: end.y,
          color: activeColor,
        });
      }
    } else if (pointerDraft.points.length >= 2) {
      onDraft({
        pagina: page,
        tipo: "freehand",
        puntos: pointerDraft.points.map((pt) => toSheetPoint(pt, rotation)),
        color: activeColor,
      });
    }
    setPointerDraft(undefined);
  };

  const previewBox =
    pointerDraft && (pointerDraft.kind === "cloud" || pointerDraft.kind === "rectangle")
      ? {
          x: Math.min(pointerDraft.startX, pointerDraft.currentX) * 1000,
          y: Math.min(pointerDraft.startY, pointerDraft.currentY) * 1000,
          width: Math.abs(pointerDraft.currentX - pointerDraft.startX) * 1000,
          height: Math.abs(pointerDraft.currentY - pointerDraft.startY) * 1000,
        }
      : undefined;

  const isPanningCursor = Boolean(panState) || spacePressed || tool === "select";

  const activeMeasureValue = useMemo(() => {
    if (!calibration || measurementPoints.length < 2) return null;
    if (tool === "measure_area" && measurementPoints.length >= 3) {
      return formatMeasurement(
        computePolygonArea(measurementPoints, calibration, sheetAspectRatioRef.current),
        calibration.unit,
        true,
      );
    }
    return formatMeasurement(
      computePolylineDistance(measurementPoints, calibration, sheetAspectRatioRef.current),
      calibration.unit,
      false,
    );
  }, [calibration, measurementPoints, tool]);

  return (
    <PdfAndImageViewer
      url={url}
      mimeType={mimeType}
      page={page}
      zoom={zoom}
      rotation={rotation}
      compareUrl={compareUrl}
      compareMimeType={compareMimeType}
      compareOpacity={compareOpacity}
      compareMode={compareMode}
      onPageCountChange={onPageCountChange}
      onViewportDimensions={handleViewportDimensions}
      ariaLabel={mimeType === "application/pdf" ? `Página ${page} del plano` : "Plano arquitectónico"}
      overlay={(
        <svg
          ref={overlayRef}
          viewBox="0 0 1000 1000"
          preserveAspectRatio="none"
          className={cn(
            "absolute inset-0 h-full w-full",
            panState
              ? "cursor-grabbing touch-none"
              : isPanningCursor
                ? "cursor-grab touch-pan-x touch-pan-y"
                : "cursor-crosshair touch-none",
          )}
          onWheel={handleWheel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={() => {
            setPointerDraft(undefined);
            setPanState(undefined);
          }}
          aria-label="Capa de anotaciones"
        >
          <defs>
            <marker
              id="preview-arrowhead"
              markerWidth="10"
              markerHeight="7"
              refX="8"
              refY="3.5"
              orient="auto"
              markerUnits="strokeWidth"
            >
              <polygon points="0 0, 10 3.5, 0 7" fill={activeColor} />
            </marker>
            {visibleAnnotations
              .filter((a) => a.tipo === "arrow")
              .map((annotation) => (
                <marker
                  key={`marker-${annotation._id}`}
                  id={sanitizeMarkerId(annotation._id)}
                  markerWidth="10"
                  markerHeight="7"
                  refX="8"
                  refY="3.5"
                  orient="auto"
                  markerUnits="strokeWidth"
                >
                  <polygon points="0 0, 10 3.5, 0 7" fill={annotationColor(annotation)} />
                </marker>
              ))}
          </defs>

          {visibleAnnotations.map((annotation, index) => {
            const selected = annotation._id === selectedAnnotationId;
            const color = annotationColor(annotation);
            const linkCount = linkCountsByAnnotation?.[annotation._id] ?? annotation.link_count ?? 0;
            const strokeOpacity = annotationStrokeOpacity(annotation, selected);
            const strokeWidth = selected ? ANNOTATION_STROKE_WIDTH + 1.5 : ANNOTATION_STROKE_WIDTH;
            const commonProps = {
              role: "button",
              tabIndex: 0,
              "aria-label": `Anotación ${index + 1}: ${annotation.comentario}`,
              onPointerDown: (event: React.PointerEvent<SVGElement>) => {
                if (!spacePressed && event.button !== 1) event.stopPropagation();
              },
              onClick: () => onSelectAnnotation(annotation._id),
              onKeyDown: (event: React.KeyboardEvent<SVGElement>) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onSelectAnnotation(annotation._id);
                }
              },
            };

            if (annotation.tipo === "pin" && annotation.x !== undefined && annotation.y !== undefined) {
              const pt = toViewPoint({ x: annotation.x, y: annotation.y }, rotation);
              const cx = pt.x * 1000;
              const cy = pt.y * 1000;
              return (
                <g key={annotation._id} className="cursor-pointer" opacity={strokeOpacity} {...commonProps}>
                  {selected && (
                    <circle cx={cx} cy={cy} r="20" fill={color} fillOpacity="0.22" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" />
                  )}
                  <circle cx={cx} cy={cy} r="13" fill={color} stroke="hsl(var(--card))" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
                  <text x={cx} y={cy + 4} textAnchor="middle" fill="hsl(var(--primary-foreground))" fontSize="12" fontWeight="700" pointerEvents="none">
                    {index + 1}
                  </text>
                  {renderLinkBadge(cx + 12, cy - 11, linkCount)}
                </g>
              );
            }

            if (annotation.tipo === "text" && annotation.x !== undefined && annotation.y !== undefined) {
              const pt = toViewPoint({ x: annotation.x, y: annotation.y }, rotation);
              const rawText = (annotation.label || annotation.comentario).trim();
              const text = rawText.length > 36 ? `${rawText.slice(0, 35)}…` : rawText;
              const boxWidth = Math.max(92, Math.min(280, text.length * 7.4 + 22));
              const boxHeight = 28;
              const x = Math.max(6, Math.min(1000 - boxWidth - 6, pt.x * 1000));
              const y = Math.max(6, Math.min(1000 - boxHeight - 6, pt.y * 1000 - boxHeight / 2));
              return (
                <g key={annotation._id} className="cursor-pointer" opacity={strokeOpacity} {...commonProps}>
                  <rect x={x} y={y} width={boxWidth} height={boxHeight} rx="3" fill="hsl(var(--card))" fillOpacity="0.94" stroke={color} strokeWidth={selected ? 3 : 2} vectorEffect="non-scaling-stroke" />
                  <rect x={x} y={y} width="5" height={boxHeight} rx="1" fill={color} pointerEvents="none" />
                  <text x={x + 12} y={y + 18} fill="hsl(var(--foreground))" fontSize="12" fontWeight={selected ? "600" : "500"} pointerEvents="none">
                    {text}
                  </text>
                  {renderLinkBadge(x + boxWidth - 2, y + 2, linkCount)}
                </g>
              );
            }

            if (
              annotation.tipo === "arrow" &&
              annotation.x !== undefined &&
              annotation.y !== undefined &&
              annotation.end_x !== undefined &&
              annotation.end_y !== undefined
            ) {
              const start = toViewPoint({ x: annotation.x, y: annotation.y }, rotation);
              const end = toViewPoint({ x: annotation.end_x, y: annotation.end_y }, rotation);
              return (
                <g key={annotation._id} className="cursor-pointer" opacity={strokeOpacity} {...commonProps}>
                  <line x1={start.x * 1000} y1={start.y * 1000} x2={end.x * 1000} y2={end.y * 1000} stroke="transparent" strokeWidth="18" vectorEffect="non-scaling-stroke" pointerEvents="stroke" />
                  <line x1={start.x * 1000} y1={start.y * 1000} x2={end.x * 1000} y2={end.y * 1000} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" markerEnd={`url(#${sanitizeMarkerId(annotation._id)})`} vectorEffect="non-scaling-stroke" pointerEvents="none" />
                  {renderLinkBadge(start.x * 1000, start.y * 1000, linkCount)}
                </g>
              );
            }

            if (
              annotation.tipo === "rectangle" &&
              annotation.x !== undefined &&
              annotation.y !== undefined &&
              annotation.width !== undefined &&
              annotation.height !== undefined
            ) {
              const rect = viewRectFromSheetRect(annotation.x, annotation.y, annotation.width, annotation.height, rotation);
              return (
                <g key={annotation._id} className="cursor-pointer" opacity={strokeOpacity} {...commonProps}>
                  <rect x={rect.x * 1000} y={rect.y * 1000} width={rect.width * 1000} height={rect.height * 1000} fill={color} fillOpacity={selected ? 0.14 : 0.06} stroke={color} strokeWidth={strokeWidth} vectorEffect="non-scaling-stroke" />
                  {renderLinkBadge((rect.x + rect.width) * 1000, rect.y * 1000, linkCount)}
                </g>
              );
            }

            if (
              annotation.tipo === "cloud" &&
              annotation.x !== undefined &&
              annotation.y !== undefined &&
              annotation.width !== undefined &&
              annotation.height !== undefined
            ) {
              const rect = viewRectFromSheetRect(annotation.x, annotation.y, annotation.width, annotation.height, rotation);
              const path = cloudPath(rect.x * 1000, rect.y * 1000, rect.width * 1000, rect.height * 1000);
              return (
                <g key={annotation._id} className="cursor-pointer" opacity={strokeOpacity} {...commonProps}>
                  <path d={path} fill="none" stroke="transparent" strokeWidth="18" vectorEffect="non-scaling-stroke" pointerEvents="stroke" />
                  <path d={path} fill={selected ? color : "none"} fillOpacity={selected ? 0.08 : 0} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" pointerEvents="none" />
                  {renderLinkBadge((rect.x + rect.width) * 1000, rect.y * 1000, linkCount)}
                </g>
              );
            }

            if (annotation.tipo === "freehand" && annotation.puntos?.length) {
              const points = annotation.puntos
                .map((point) => {
                  const pt = toViewPoint(point, rotation);
                  return `${pt.x * 1000},${pt.y * 1000}`;
                })
                .join(" ");
              const first = toViewPoint(annotation.puntos[0], rotation);
              return (
                <g key={annotation._id} className="cursor-pointer" opacity={strokeOpacity} {...commonProps}>
                  <polyline points={points} fill="none" stroke="transparent" strokeWidth="18" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" pointerEvents="stroke" />
                  <polyline points={points} fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" pointerEvents="none" />
                  {renderLinkBadge(first.x * 1000, first.y * 1000, linkCount)}
                </g>
              );
            }

            if (
              (annotation.tipo === "measurement_line" || annotation.tipo === "measurement_area") &&
              annotation.puntos?.length
            ) {
              const vpts = annotation.puntos.map((p) => toViewPoint(p, rotation));
              const ptStr = vpts.map((p) => `${p.x * 1000},${p.y * 1000}`).join(" ");
              const center = centroid(vpts);
              const badgeText =
                annotation.label ||
                (annotation.measure_value !== undefined && annotation.measure_unit
                  ? formatMeasurement(
                      annotation.measure_value,
                      annotation.measure_unit,
                      annotation.tipo === "measurement_area",
                    )
                  : annotation.comentario.slice(0, 20));
              const pillW = Math.max(66, badgeText.length * 7.2 + 16);
              return (
                <g key={annotation._id} className="cursor-pointer" opacity={strokeOpacity} {...commonProps}>
                  {annotation.tipo === "measurement_area" ? (
                    <polygon points={ptStr} fill={color} fillOpacity={selected ? 0.2 : 0.12} stroke={color} strokeWidth={strokeWidth} strokeDasharray="6 3" vectorEffect="non-scaling-stroke" />
                  ) : (
                    <>
                      <polyline points={ptStr} fill="none" stroke="transparent" strokeWidth="18" vectorEffect="non-scaling-stroke" pointerEvents="stroke" />
                      <polyline points={ptStr} fill="none" stroke={color} strokeWidth={strokeWidth} strokeDasharray="6 3" vectorEffect="non-scaling-stroke" pointerEvents="none" />
                    </>
                  )}
                  {vpts.map((pt, i) => (
                    <circle key={i} cx={pt.x * 1000} cy={pt.y * 1000} r="4.5" fill={color} stroke="hsl(var(--card))" strokeWidth="1.5" vectorEffect="non-scaling-stroke" pointerEvents="none" />
                  ))}
                  <rect x={center.x * 1000 - pillW / 2} y={center.y * 1000 - 11} width={pillW} height="22" rx="3" fill={color} />
                  <text x={center.x * 1000} y={center.y * 1000 + 4} textAnchor="middle" fill="hsl(var(--primary-foreground))" fontSize="11" fontWeight="600" pointerEvents="none">
                    {badgeText}
                  </text>
                </g>
              );
            }

            return null;
          })}

          {/* Live active measurement preview */}
          {(tool === "measure_line" || tool === "measure_area") && measurementPoints.length > 0 && (() => {
            const vpts = measurementPoints.map((p) => toViewPoint(p, rotation));
            const ptStr = vpts.map((p) => `${p.x * 1000},${p.y * 1000}`).join(" ");
            const center = centroid(vpts);
            const pillW = activeMeasureValue ? Math.max(70, activeMeasureValue.length * 7.5 + 18) : 0;
            return (
              <g pointerEvents="none">
                {tool === "measure_area" && vpts.length >= 3 ? (
                  <polygon points={ptStr} fill={MEASURE_COLOR} fillOpacity="0.16" stroke={MEASURE_COLOR} strokeWidth="2.5" strokeDasharray="6 3" vectorEffect="non-scaling-stroke" />
                ) : (
                  <polyline points={ptStr} fill="none" stroke={MEASURE_COLOR} strokeWidth="2.5" strokeDasharray="6 3" vectorEffect="non-scaling-stroke" />
                )}
                {vpts.map((pt, i) => (
                  <circle key={i} cx={pt.x * 1000} cy={pt.y * 1000} r="5" fill={MEASURE_COLOR} stroke="hsl(var(--card))" strokeWidth="2" vectorEffect="non-scaling-stroke" />
                ))}
                {activeMeasureValue && (
                  <>
                    <rect x={center.x * 1000 - pillW / 2} y={center.y * 1000 - 12} width={pillW} height="24" rx="3" fill={MEASURE_COLOR} />
                    <text x={center.x * 1000} y={center.y * 1000 + 4} textAnchor="middle" fill="hsl(var(--primary-foreground))" fontSize="11.5" fontWeight="700">
                      {activeMeasureValue}
                    </text>
                  </>
                )}
              </g>
            );
          })()}

          {/* Live drawing previews */}
          {pointerDraft?.kind === "calibrate" && (
            <g pointerEvents="none">
              <line x1={pointerDraft.startX * 1000} y1={pointerDraft.startY * 1000} x2={pointerDraft.currentX * 1000} y2={pointerDraft.currentY * 1000} stroke="#D97706" strokeWidth="3" strokeDasharray="8 4" vectorEffect="non-scaling-stroke" />
              <circle cx={pointerDraft.startX * 1000} cy={pointerDraft.startY * 1000} r="5.5" fill="#D97706" stroke="hsl(var(--card))" strokeWidth="2" vectorEffect="non-scaling-stroke" />
              <circle cx={pointerDraft.currentX * 1000} cy={pointerDraft.currentY * 1000} r="5.5" fill="#D97706" stroke="hsl(var(--card))" strokeWidth="2" vectorEffect="non-scaling-stroke" />
            </g>
          )}
          {previewBox && pointerDraft?.kind === "cloud" && (
            <path d={cloudPath(previewBox.x, previewBox.y, previewBox.width, previewBox.height)} fill="none" stroke={activeColor} strokeWidth={ANNOTATION_STROKE_WIDTH} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" pointerEvents="none" />
          )}
          {previewBox && pointerDraft?.kind === "rectangle" && (
            <rect x={previewBox.x} y={previewBox.y} width={previewBox.width} height={previewBox.height} fill={activeColor} fillOpacity={0.08} stroke={activeColor} strokeWidth={ANNOTATION_STROKE_WIDTH} vectorEffect="non-scaling-stroke" pointerEvents="none" />
          )}
          {pointerDraft?.kind === "arrow" && (
            <line x1={pointerDraft.startX * 1000} y1={pointerDraft.startY * 1000} x2={pointerDraft.currentX * 1000} y2={pointerDraft.currentY * 1000} stroke={activeColor} strokeWidth={ANNOTATION_STROKE_WIDTH} strokeLinecap="round" markerEnd="url(#preview-arrowhead)" vectorEffect="non-scaling-stroke" pointerEvents="none" />
          )}
          {pointerDraft?.kind === "freehand" && pointerDraft.points.length > 1 && (
            <polyline points={pointerDraft.points.map((point) => `${point.x * 1000},${point.y * 1000}`).join(" ")} fill="none" stroke={activeColor} strokeWidth={ANNOTATION_STROKE_WIDTH} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" pointerEvents="none" />
          )}
        </svg>
      )}
    />
  );
}
