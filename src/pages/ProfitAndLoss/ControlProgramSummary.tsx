import { useCallback, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { ChevronDown, ChevronRight, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { formatCurrency } from "@/lib/money";
import { programToday } from "@/lib/programa-obra-rules";
import { cn } from "@/lib/utils";
import type {
  ControlProgramPartida,
  ControlProgramProject,
  ControlProgramStatus,
  ControlProgramSummary as ControlProgramSummaryData,
} from "./pnlTypes";

type ProgramFilter = "all" | "delayed" | "in_progress" | "completed";

type TimelineMonth = {
  label: string;
  month: number;
  year: number;
};

const MONTH_WIDTH = 72;
const MONTH_LABELS = [
  "ENE",
  "FEB",
  "MAR",
  "ABR",
  "MAY",
  "JUN",
  "JUL",
  "AGO",
  "SEP",
  "OCT",
  "NOV",
  "DIC",
];

function parseIsoParts(iso: string | null | undefined) {
  if (!iso) return null;
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) {
    return null;
  }
  return { year, month: month - 1, day };
}

function formatDisplayDate(iso: string | null | undefined) {
  const parts = parseIsoParts(iso);
  if (!parts) return "Sin fecha";
  const dd = String(parts.day).padStart(2, "0");
  const mm = String(parts.month + 1).padStart(2, "0");
  return `${dd}/${mm}/${parts.year}`;
}

function formatCompactMoney(amount: number, currency: string) {
  const safe = Number.isFinite(amount) ? amount : 0;
  return formatCurrency(safe, currency, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
    includeCurrency: false,
  });
}

function buildTimelineMonths(
  projects: ControlProgramProject[],
  todayIso: string,
): TimelineMonth[] {
  const allDates: string[] = [];
  for (const project of projects) {
    if (project.fechaInicio) allDates.push(project.fechaInicio);
    if (project.fechaFin) allDates.push(project.fechaFin);
    if (project.extensionFin) allDates.push(project.extensionFin);
    for (const partida of project.partidas) {
      if (partida.fechaInicio) allDates.push(partida.fechaInicio);
      if (partida.fechaFin) allDates.push(partida.fechaFin);
      if (partida.extensionFin) allDates.push(partida.extensionFin);
    }
  }

  const todayParts = parseIsoParts(todayIso) ?? {
    year: new Date().getFullYear(),
    month: new Date().getMonth(),
    day: new Date().getDate(),
  };

  if (allDates.length === 0) {
    return MONTH_LABELS.map((label, month) => ({
      label,
      month,
      year: todayParts.year,
    }));
  }

  allDates.push(todayIso);
  allDates.sort();
  const minParts = parseIsoParts(allDates[0]) ?? todayParts;
  const maxParts = parseIsoParts(allDates[allDates.length - 1]) ?? todayParts;

  // Pad 1 month on both edges so labels and bars never clip against the border.
  let startYear = minParts.year;
  let startMonth = minParts.month - 1;
  if (startMonth < 0) {
    startYear -= 1;
    startMonth = 11;
  }

  let endYear = maxParts.year;
  let endMonth = maxParts.month + 1;
  if (endMonth > 11) {
    endYear += 1;
    endMonth = 0;
  }

  const months: TimelineMonth[] = [];
  let y = startYear;
  let m = startMonth;
  while (y < endYear || (y === endYear && m <= endMonth)) {
    months.push({ label: MONTH_LABELS[m], month: m, year: y });
    m += 1;
    if (m > 11) {
      m = 0;
      y += 1;
    }
    if (months.length > 180) break;
  }
  return months;
}

function isoToPixel(
  iso: string | null | undefined,
  months: TimelineMonth[],
  monthWidth = MONTH_WIDTH,
): number | null {
  const parts = parseIsoParts(iso);
  if (!parts || months.length === 0) return null;

  let offset = 0;
  for (const item of months) {
    if (item.year === parts.year && item.month === parts.month) {
      const daysInMonth = new Date(parts.year, parts.month + 1, 0).getDate();
      const fraction = (parts.day - 1) / Math.max(daysInMonth, 1);
      return offset + fraction * monthWidth;
    }
    offset += monthWidth;
  }

  const first = months[0];
  if (parts.year < first.year || (parts.year === first.year && parts.month < first.month)) {
    return 0;
  }
  return offset;
}

function getStatusBadge(status: ControlProgramStatus) {
  switch (status) {
    case "completed":
      return {
        label: "Terminada",
        className: "bg-success-muted text-success",
      };
    case "delayed":
      return {
        label: "Con retraso",
        className: "bg-danger-muted text-danger",
      };
    case "in_progress":
      return {
        label: "En ejecución",
        className: "bg-info-muted text-info",
      };
    case "pending":
      return {
        label: "Pendiente",
        className: "bg-muted text-muted-foreground",
      };
    case "no_schedule":
    default:
      return {
        label: "Sin programa cargado",
        className: "bg-muted text-muted-foreground",
      };
  }
}

function ProgramGanttBar({
  label,
  fechaInicio,
  fechaFin,
  extensionFin,
  avanceReal,
  financiero,
  isDelayed,
  delayedPartidasCount,
  isProjectRow,
  timelineMonths,
}: {
  label: string;
  fechaInicio: string | null;
  fechaFin: string | null;
  extensionFin: string | null;
  avanceReal: number;
  financiero: number;
  isDelayed: boolean;
  delayedPartidasCount?: number;
  isProjectRow: boolean;
  timelineMonths: TimelineMonth[];
}) {
  const startPx = isoToPixel(fechaInicio, timelineMonths);
  const endPx = isoToPixel(fechaFin, timelineMonths);
  if (startPx === null || endPx === null) return null;

  const isSameDay = fechaInicio === fechaFin;
  const barWidth = isSameDay ? 6 : Math.max(endPx - startPx, 10);
  const extensionPx = extensionFin ? isoToPixel(extensionFin, timelineMonths) : null;
  const extensionWidth =
    extensionPx !== null && extensionPx > startPx + barWidth
      ? extensionPx - (startPx + barWidth)
      : 0;

  const safePhysical = Math.min(Math.max(avanceReal, 0), 100);
  const safeFinancial = Math.min(Math.max(financiero, 0), 100);

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div
          className="absolute top-0 bottom-0 z-10 flex items-center"
          style={{ left: `${startPx}px`, width: `${barWidth}px` }}
        >
          <div className="relative h-full w-full">
            {isProjectRow && (
              <div className="absolute inset-x-0 top-[12px] bottom-0 z-0 bg-muted" />
            )}

            {/* Track bars */}
            <div className="relative z-[2] flex h-full flex-col">
              {/* Physical progress */}
              <div
                className={cn(
                  "relative w-full shrink-0 overflow-hidden bg-success-border",
                  isProjectRow ? "h-[6.5px]" : "h-[4px]",
                )}
              >
                <div
                  className="h-full bg-success transition-all"
                  style={{ width: `${safePhysical}%` }}
                />
              </div>
              {/* Financial progress */}
              <div
                className={cn(
                  "relative w-full shrink-0 overflow-hidden bg-success-muted",
                  isProjectRow ? "h-[5px]" : "h-[3px]",
                )}
              >
                <div
                  className="h-full bg-success/60 transition-all"
                  style={{ width: `${safeFinancial}%` }}
                />
              </div>
              <span
                className={cn(
                  "block truncate px-2 text-left whitespace-nowrap",
                  isProjectRow
                    ? "py-1.5 text-xs text-foreground"
                    : "py-1 text-xs font-light text-muted-foreground",
                )}
              >
                {label}
              </span>
            </div>

            {/* Delay overlay */}
            {isDelayed && (
              <>
                <div
                  className="absolute inset-y-0 left-0 z-[1] bg-danger-muted"
                  style={{ width: `${barWidth}px` }}
                />
                <div
                  className={cn(
                    "absolute top-0 left-0 z-[4] bg-danger",
                    isProjectRow ? "h-[6.5px]" : "h-[4px]",
                  )}
                  style={{ width: `${barWidth}px` }}
                />
                <div
                  className={cn(
                    "absolute left-0 z-[4] bg-danger-border",
                    isProjectRow ? "top-[6.5px] h-[5px]" : "top-[4px] h-[3px]",
                  )}
                  style={{ width: `${barWidth}px` }}
                />
              </>
            )}

            {/* Extension bar */}
            {extensionWidth > 0 && (
              <>
                <div
                  className="absolute inset-y-0 z-[1] bg-danger-muted"
                  style={{ left: `${barWidth}px`, width: `${extensionWidth}px` }}
                />
                <div
                  className={cn(
                    "absolute top-0 z-[4] bg-danger opacity-70",
                    isProjectRow ? "h-[6.5px]" : "h-[4px]",
                  )}
                  style={{ left: `${barWidth}px`, width: `${extensionWidth}px` }}
                />
              </>
            )}

            {/* Right-aligned progress label */}
            <span
              className={cn(
                "absolute z-10 whitespace-nowrap text-2xs tabular-nums",
                isProjectRow ? "-right-10 top-0 text-muted-foreground" : "-right-9 top-[-2px] text-success",
                isDelayed && "text-danger",
              )}
            >
              {Math.round(safePhysical)}%
            </span>
          </div>
        </div>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={6}>
        <p className="font-medium">{label}</p>
        <p className="mt-1 text-xs opacity-90">
          {formatDisplayDate(fechaInicio)} → {formatDisplayDate(fechaFin)}
          {extensionFin ? ` (Ext. ${formatDisplayDate(extensionFin)})` : ""}
        </p>
        <p className="mt-0.5 text-xs opacity-90">
          Avance físico: {avanceReal.toFixed(1)}% · Financiero: {financiero.toFixed(1)}%
        </p>
        {isProjectRow && (delayedPartidasCount ?? 0) > 0 && (
          <p className="mt-0.5 text-xs text-danger">
            {delayedPartidasCount} partida{delayedPartidasCount === 1 ? "" : "s"} con retraso
          </p>
        )}
      </TooltipContent>
    </Tooltip>
  );
}

function MobileProjectCard({
  project,
  currency,
  expanded,
  onToggle,
}: {
  project: ControlProgramProject;
  currency: string;
  expanded: boolean;
  onToggle: (projectId: string) => void;
}) {
  const badge = getStatusBadge(project.programStatus);

  return (
    <article className="space-y-3 bg-card p-4 text-left" aria-label={`Programa de ${project.nombre}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            {project.partidas.length > 0 && (
              <button
                type="button"
                data-viewer-readonly-allow="true"
                onClick={() => onToggle(project.id)}
                aria-expanded={expanded}
                aria-label={`${expanded ? "Contraer" : "Expandir"} partidas de ${project.nombre}`}
                className="flex h-8 w-8 shrink-0 items-center justify-center hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {expanded ? (
                  <ChevronDown className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                )}
              </button>
            )}
            <h3 className="min-w-0 truncate text-sm font-medium text-foreground">
              {project.nombre}
            </h3>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
            <span className={cn("px-2 py-0.5", badge.className)}>{badge.label}</span>
            <span className="text-muted-foreground tabular-nums">
              Presupuesto {formatCompactMoney(project.presupuesto, currency)}
            </span>
          </div>
        </div>

        <Link
          to={`/proyecto/${project.id}/programa`}
          data-viewer-readonly-allow="true"
          className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {project.hasSchedule ? "Ver programa" : "Cargar programa"}
          <ExternalLink className="h-3 w-3" aria-hidden="true" />
        </Link>
      </div>

      {project.hasSchedule ? (
        <>
          <dl className="grid grid-cols-2 gap-2 text-xs">
            <div>
              <dt className="text-muted-foreground">Inicio</dt>
              <dd className="mt-0.5 text-foreground">{formatDisplayDate(project.fechaInicio)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Fin programado</dt>
              <dd className="mt-0.5 text-foreground">
                {formatDisplayDate(project.fechaFin)}
                {project.extensionFin ? ` · Ext. ${formatDisplayDate(project.extensionFin)}` : ""}
              </dd>
            </div>
          </dl>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">Avance físico</span>
              <strong className="tabular-nums text-foreground">
                {project.avanceReal.toFixed(1)}%
              </strong>
            </div>
            <div className="h-1.5 bg-muted">
              <div
                className={cn(
                  "h-full transition-all",
                  project.isDelayed ? "bg-danger" : "bg-success",
                )}
                style={{ width: `${Math.min(Math.max(project.avanceReal, 0), 100)}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">Avance financiero</span>
              <span className="tabular-nums text-muted-foreground">
                {project.financiero.toFixed(1)}%
              </span>
            </div>
            <div className="h-1 bg-muted">
              <div
                className="h-full bg-success/60 transition-all"
                style={{ width: `${Math.min(Math.max(project.financiero, 0), 100)}%` }}
              />
            </div>
          </div>
        </>
      ) : (
        <p className="text-xs text-muted-foreground">
          Esta obra aún no tiene fechas cargadas en su Programa de Obra.
        </p>
      )}

      {expanded && project.partidas.length > 0 && (
        <div className="space-y-2 border-l border-border pl-3 pt-1">
          {project.partidas.map((partida) => {
            const pBadge = getStatusBadge(partida.programStatus);
            return (
              <div key={partida.id} className="space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate text-foreground">{partida.partida}</span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {Math.round(partida.avanceReal)}%
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-2xs text-muted-foreground">
                  <span>
                    {formatDisplayDate(partida.fechaInicio)} → {formatDisplayDate(partida.fechaFin)}
                  </span>
                  <span className={cn("px-1.5 py-0.5", pBadge.className)}>{pBadge.label}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </article>
  );
}

export function ControlProgramSummary({
  program,
  currency = "MXN",
}: {
  program: ControlProgramSummaryData;
  currency?: string;
}) {
  const [statusFilter, setStatusFilter] = useState<ProgramFilter>("all");
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const leftScrollRef = useRef<HTMLDivElement>(null);
  const rightScrollRef = useRef<HTMLDivElement>(null);
  const syncingRef = useRef<"left" | "right" | null>(null);

  const todayIso = useMemo(() => programToday(), []);

  const counts = useMemo(
    () => ({
      all: program.projects.length,
      delayed: program.projects.filter((project) => project.programStatus === "delayed").length,
      in_progress: program.projects.filter((project) => project.programStatus === "in_progress")
        .length,
      completed: program.projects.filter((project) => project.programStatus === "completed").length,
    }),
    [program.projects],
  );

  const filteredProjects = useMemo(() => {
    if (statusFilter === "all") return program.projects;
    return program.projects.filter((project) => project.programStatus === statusFilter);
  }, [program.projects, statusFilter]);

  const rows = useMemo(() => {
    const list: Array<
      | { kind: "project"; project: ControlProgramProject }
      | { kind: "partida"; project: ControlProgramProject; partida: ControlProgramPartida }
    > = [];
    for (const project of filteredProjects) {
      list.push({ kind: "project", project });
      if (expandedIds.has(project.id)) {
        for (const partida of project.partidas) {
          list.push({ kind: "partida", project, partida });
        }
      }
    }
    return list;
  }, [filteredProjects, expandedIds]);

  const timelineMonths = useMemo(
    () => buildTimelineMonths(program.projects, todayIso),
    [program.projects, todayIso],
  );
  const totalTimelineWidth = timelineMonths.length * MONTH_WIDTH;
  const todayPx = useMemo(
    () => isoToPixel(todayIso, timelineMonths),
    [todayIso, timelineMonths],
  );

  const yearGroups = useMemo(() => {
    const groups: Array<{ year: number; count: number }> = [];
    for (const month of timelineMonths) {
      const last = groups[groups.length - 1];
      if (last && last.year === month.year) {
        last.count += 1;
      } else {
        groups.push({ year: month.year, count: 1 });
      }
    }
    return groups;
  }, [timelineMonths]);

  const toggleExpanded = useCallback((projectId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(projectId)) next.delete(projectId);
      else next.add(projectId);
      return next;
    });
  }, []);

  const handleLeftScroll = useCallback(() => {
    if (syncingRef.current === "right") return;
    syncingRef.current = "left";
    if (leftScrollRef.current && rightScrollRef.current) {
      rightScrollRef.current.scrollTop = leftScrollRef.current.scrollTop;
    }
    requestAnimationFrame(() => {
      syncingRef.current = null;
    });
  }, []);

  const handleRightScroll = useCallback(() => {
    if (syncingRef.current === "left") return;
    syncingRef.current = "right";
    if (leftScrollRef.current && rightScrollRef.current) {
      leftScrollRef.current.scrollTop = rightScrollRef.current.scrollTop;
    }
    requestAnimationFrame(() => {
      syncingRef.current = null;
    });
  }, []);

  const filterButtons: Array<{ id: ProgramFilter; label: string; count: number }> = [
    { id: "all", label: "Todas", count: counts.all },
    { id: "delayed", label: "Con retraso", count: counts.delayed },
    { id: "in_progress", label: "En ejecución", count: counts.in_progress },
    { id: "completed", label: "Terminadas", count: counts.completed },
  ];

  return (
    <section aria-label="Programa general resumido" className="min-w-0 space-y-4">
      {/* Header + summary KPIs */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="text-lg font-normal tracking-normal text-foreground">
            PROGRAMA GENERAL RESUMIDO
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Cronograma consolidado de solo lectura por obra; expande cada obra para ver sus
            partidas programadas.
          </p>
        </div>

        <div
          aria-label="Resumen del programa general"
          className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs"
        >
          <div className="flex items-center gap-1.5 whitespace-nowrap">
            <span className="text-muted-foreground">Avance físico</span>
            <strong className="text-sm font-semibold tabular-nums text-foreground">
              {program.overallProgressPercent.toFixed(1)}%
            </strong>
          </div>
          <div className="flex items-center gap-1.5 whitespace-nowrap">
            <span className="text-muted-foreground">Obras con programa</span>
            <strong className="text-sm font-semibold tabular-nums text-foreground">
              {program.projectsWithSchedule}/{program.totalProjects}
            </strong>
          </div>
          <div className="flex items-center gap-1.5 whitespace-nowrap">
            <span className="text-muted-foreground">Con retraso</span>
            <strong
              className={cn(
                "text-sm font-semibold tabular-nums",
                program.delayedProjectsCount > 0 ? "text-danger" : "text-foreground",
              )}
            >
              {program.delayedProjectsCount} obra{program.delayedProjectsCount === 1 ? "" : "s"}
            </strong>
            {program.delayedPartidasCount > 0 && (
              <span className="text-muted-foreground">
                · {program.delayedPartidasCount} partida
                {program.delayedPartidasCount === 1 ? "" : "s"}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Filters + legend */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="group"
          aria-label="Filtrar programa por estatus"
          className="flex flex-wrap items-center gap-1.5"
        >
          {filterButtons.map((filter) => {
            const active = statusFilter === filter.id;
            return (
              <button
                key={filter.id}
                type="button"
                data-viewer-readonly-allow="true"
                aria-pressed={active}
                onClick={() => setStatusFilter(filter.id)}
                className={cn(
                  "min-h-8 border px-2.5 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "border-foreground bg-foreground text-on-color"
                    : "border-border bg-card text-muted-foreground hover:text-foreground",
                )}
              >
                {filter.label} ({filter.count})
              </button>
            );
          })}
        </div>

        <ul
          aria-label="Leyenda del programa general"
          className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground"
        >
          <li className="flex items-center gap-1.5">
            <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 bg-success" />
            Avance físico
          </li>
          <li className="flex items-center gap-1.5">
            <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 bg-success/60" />
            Avance financiero
          </li>
          <li className="flex items-center gap-1.5">
            <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 bg-danger" />
            Retraso / extensión
          </li>
          <li className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="h-3 w-0 shrink-0 border-l-2 border-dashed border-danger"
            />
            Hoy
          </li>
        </ul>
      </div>

      {/* Empty state */}
      {filteredProjects.length === 0 ? (
        <div className="border border-dashed border-border bg-card px-6 py-10 text-center">
          <p className="text-sm text-muted-foreground">
            {program.projects.length === 0
              ? "No hay obras para mostrar en el programa."
              : "No hay obras que coincidan con el filtro seleccionado."}
          </p>
          {statusFilter !== "all" && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-viewer-readonly-allow="true"
              onClick={() => setStatusFilter("all")}
              className="mt-3 rounded-none"
            >
              Restablecer filtro
            </Button>
          )}
        </div>
      ) : (
        <>
          {/* Mobile cards (< 850px) */}
          <div
            aria-label="Programa general resumido móvil"
            className="divide-y divide-border border border-border bg-card min-[850px]:hidden"
          >
            {filteredProjects.map((project) => (
              <MobileProjectCard
                key={project.id}
                project={project}
                currency={currency}
                expanded={expandedIds.has(project.id)}
                onToggle={toggleExpanded}
              />
            ))}
          </div>

          {/* Desktop Gantt (>= 850px) */}
          <div
            aria-label="Cronograma general de obras"
            className="hidden max-h-[560px] min-w-0 border border-border bg-card min-[850px]:flex"
          >
            {/* Left frozen columns */}
            <div
              ref={leftScrollRef}
              onScroll={handleLeftScroll}
              className="z-20 w-[340px] shrink-0 overflow-x-hidden overflow-y-auto border-r border-border bg-card [scrollbar-width:none] [&::-webkit-scrollbar]:hidden xl:w-[420px]"
            >
              {/* Sticky header */}
              <div className="sticky top-0 z-30 bg-card pt-[8px]">
                <div className="flex h-[40px] border-t border-b border-border bg-card">
                  <div className="flex w-[228px] shrink-0 items-center border-r border-border px-3 text-left xl:w-[300px]">
                    <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                      Obra · Partida
                    </span>
                  </div>
                  <div className="flex flex-1 items-center justify-end px-3 text-right">
                    <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                      Presupuesto
                    </span>
                  </div>
                </div>
              </div>

              {/* Left rows */}
              {rows.map((row) => {
                if (row.kind === "project") {
                  const { project } = row;
                  const expanded = expandedIds.has(project.id);
                  const canExpand = project.partidas.length > 0;

                  return (
                    <div
                      key={`left-project-${project.id}`}
                      className="flex h-[60px] border-b border-border bg-card last:border-b-0"
                    >
                      <div className="flex w-[228px] shrink-0 items-center gap-1 border-r border-border px-2 text-left xl:w-[300px]">
                        {canExpand ? (
                          <button
                            type="button"
                            data-viewer-readonly-allow="true"
                            onClick={() => toggleExpanded(project.id)}
                            aria-expanded={expanded}
                            aria-label={`${expanded ? "Contraer" : "Expandir"} ${project.nombre}`}
                            className="flex h-8 w-8 shrink-0 items-center justify-center hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {expanded ? (
                              <ChevronDown
                                className="h-3.5 w-3.5 text-subtle-foreground"
                                aria-hidden="true"
                              />
                            ) : (
                              <ChevronRight
                                className="h-3.5 w-3.5 text-subtle-foreground"
                                aria-hidden="true"
                              />
                            )}
                          </button>
                        ) : (
                          <div className="w-8 shrink-0" />
                        )}

                        <div className="min-w-0 flex-1">
                          <p
                            className="truncate text-sm font-medium text-foreground"
                            title={project.nombre}
                          >
                            {project.nombre}
                          </p>
                          <p className="truncate text-2xs text-muted-foreground">
                            {!project.hasSchedule
                              ? "Sin programa cargado"
                              : project.delayedPartidasCount > 0
                                ? `${project.delayedPartidasCount} partida${project.delayedPartidasCount === 1 ? "" : "s"} con retraso`
                                : `${project.totalPartidasCount} partida${project.totalPartidasCount === 1 ? "" : "s"}`}
                          </p>
                        </div>

                        <Link
                          to={`/proyecto/${project.id}/programa`}
                          data-viewer-readonly-allow="true"
                          aria-label={`Abrir programa de obra de ${project.nombre}`}
                          title="Abrir Programa de Obra"
                          className="flex h-8 w-8 shrink-0 items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        </Link>
                      </div>

                      <div className="flex flex-1 items-center justify-end px-3 text-right">
                        <span className="text-sm font-medium tabular-nums text-foreground whitespace-nowrap">
                          {formatCompactMoney(project.presupuesto, currency)}
                        </span>
                      </div>
                    </div>
                  );
                }

                const { project, partida } = row;
                return (
                  <div
                    key={`left-partida-${project.id}-${partida.id}`}
                    className="flex h-[48px] border-b border-border bg-muted/20 last:border-b-0"
                  >
                    <div className="flex w-[228px] shrink-0 items-center border-r border-border pl-10 pr-3 text-left xl:w-[300px]">
                      <span
                        className="truncate text-xs text-muted-foreground"
                        title={partida.partida}
                      >
                        {partida.partida}
                      </span>
                    </div>
                    <div className="flex flex-1 items-center justify-end px-3 text-right">
                      <span className="text-xs tabular-nums text-muted-foreground whitespace-nowrap">
                        Avance: {Math.round(partida.avanceReal)}%
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Right scrollable timeline */}
            <div
              ref={rightScrollRef}
              onScroll={handleRightScroll}
              className="flex-1 overflow-auto bg-card"
            >
              <div style={{ width: totalTimelineWidth, minWidth: "100%" }}>
                {/* Sticky Year + Month header */}
                <div className="sticky top-0 z-20 bg-card pt-[8px]">
                  <div className="relative">
                    <div className="pointer-events-none absolute top-0 right-0 left-0 z-20 flex -translate-y-1/2">
                      {yearGroups.map((group) => (
                        <div
                          key={group.year}
                          className="shrink-0 pl-2 text-left"
                          style={{ width: group.count * MONTH_WIDTH }}
                        >
                          <span className="bg-card px-1 text-xs font-medium leading-none text-muted-foreground">
                            {group.year}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="flex h-[40px] border-t border-b border-border bg-card">
                      {timelineMonths.map((month) => (
                        <div
                          key={`${month.year}-${month.month}`}
                          className="flex shrink-0 items-center justify-center border-r border-border text-xs font-medium tracking-wider text-muted-foreground"
                          style={{ width: MONTH_WIDTH }}
                        >
                          {month.label}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Timeline rows */}
                {rows.map((row) => {
                  const isProject = row.kind === "project";
                  const { project } = row;
                  const parentStartPx =
                    !isProject && project.hasSchedule
                      ? isoToPixel(project.fechaInicio, timelineMonths)
                      : null;
                  const parentEndPx =
                    !isProject && project.hasSchedule
                      ? isoToPixel(project.fechaFin, timelineMonths)
                      : null;

                  return (
                    <div
                      key={
                        isProject
                          ? `right-project-${project.id}`
                          : `right-partida-${project.id}-${row.partida.id}`
                      }
                      className={cn(
                        "relative border-b border-border last:border-b-0",
                        isProject ? "h-[60px] bg-card" : "h-[48px] bg-muted/20",
                      )}
                      style={{ width: totalTimelineWidth }}
                    >
                      {/* Parent-project span backdrop for expanded partidas */}
                      {!isProject && parentStartPx !== null && parentEndPx !== null && (
                        <div
                          className="pointer-events-none absolute top-0 bottom-0 z-[1] bg-muted/60"
                          style={{
                            left: parentStartPx,
                            width: Math.max(parentEndPx - parentStartPx, 0),
                          }}
                        />
                      )}

                      {/* Month grid lines */}
                      <div className="pointer-events-none absolute inset-0 z-[2] flex">
                        {timelineMonths.map((month) => (
                          <div
                            key={`${month.year}-${month.month}`}
                            className="shrink-0 border-r border-border"
                            style={{ width: MONTH_WIDTH }}
                          />
                        ))}
                      </div>

                      {/* Today line */}
                      {todayPx !== null && (
                        <div
                          className="pointer-events-none absolute top-0 bottom-0 z-10 w-px border-l-2 border-dashed border-danger"
                          style={{ left: todayPx }}
                        />
                      )}

                      {/* Bar or unscheduled message */}
                      {isProject ? (
                        project.hasSchedule ? (
                          <ProgramGanttBar
                            label={project.nombre}
                            fechaInicio={project.fechaInicio}
                            fechaFin={project.fechaFin}
                            extensionFin={project.extensionFin}
                            avanceReal={project.avanceReal}
                            financiero={project.financiero}
                            isDelayed={project.isDelayed}
                            delayedPartidasCount={project.delayedPartidasCount}
                            isProjectRow
                            timelineMonths={timelineMonths}
                          />
                        ) : (
                          <div className="relative z-10 flex h-full items-center gap-3 px-4 text-xs text-muted-foreground">
                            <span>Sin programa cargado</span>
                            <Link
                              to={`/proyecto/${project.id}/programa`}
                              data-viewer-readonly-allow="true"
                              className="text-foreground underline underline-offset-2 hover:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              Cargar programa
                            </Link>
                          </div>
                        )
                      ) : row.partida.fechaInicio && row.partida.fechaFin ? (
                        <ProgramGanttBar
                          label={row.partida.partida}
                          fechaInicio={row.partida.fechaInicio}
                          fechaFin={row.partida.fechaFin}
                          extensionFin={row.partida.extensionFin}
                          avanceReal={row.partida.avanceReal}
                          financiero={row.partida.financiero}
                          isDelayed={row.partida.isDelayed}
                          isProjectRow={false}
                          timelineMonths={timelineMonths}
                        />
                      ) : (
                        <div className="relative z-10 flex h-full items-center px-4 text-xs text-muted-foreground">
                          Sin fechas programadas
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
