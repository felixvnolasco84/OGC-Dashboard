import { isProgramaItemDelayed } from "./programa-obra-status";
import { programToday } from "@/lib/programa-obra-rules";
import { getProgramBarDates, getProgramDelay } from "@/lib/programa-obra-delay";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  type ProgramaItem,
  type ProgramaMilestoneKind,
  type ProgramaMilestoneSummary,
  parseDate,
} from "./programa-obra-types";
import { AlertTriangle, CheckCircle2, CircleDollarSign, Flag, MessageSquare, Package } from "lucide-react";
import { getMilestoneLabel, getMilestoneStatusLabel } from "./programa-obra-milestone-ui";

// ============================================================
// Helpers
// ============================================================

type TimelineMonth = { label: string; month: number; year: number; weeks: number };

/** Convert a Date to pixel position within a multi-year timeline */
function dateToPixel(date: Date, weekWidth: number, months: TimelineMonth[]): number {
  const mw = (m: TimelineMonth) => m.weeks * weekWidth;
  const dy = date.getFullYear();
  const dm = date.getMonth();
  let offset = 0;
  for (let i = 0; i < months.length; i++) {
    if (months[i].year === dy && months[i].month === dm) {
      const day = date.getDate();
      const daysInMonth = new Date(dy, dm + 1, 0).getDate();
      const fraction = (day - 1) / daysInMonth;
      return offset + fraction * mw(months[i]);
    }
    offset += mw(months[i]);
  }
  if (months.length > 0 && (dy < months[0].year || (dy === months[0].year && dm < months[0].month))) return 0;
  return offset;
}

function formatRecordedStart(timestamp: number): string {
  const date = new Date(timestamp);
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `${day}/${month}/${date.getFullYear()}`;
}

// ============================================================
// Component
// ============================================================

type Props = {
  item: ProgramaItem;
  columnWidth: number;
  timelineMonths: TimelineMonth[];
  currentTime: number;
  forceShowMilestones?: boolean;
  showMilestones?: boolean;
  showComments?: boolean;
  onMilestoneSelect?: (milestone: ProgramaMilestoneSummary) => void;
};

function markerClasses(status: ProgramaMilestoneSummary["status"]) {
  if (status === "completed") return "border-success bg-success text-on-color";
  if (status === "scheduled") return "border-info bg-card text-info";
  if (status === "upcoming") return "border-info-border bg-info-muted text-info";
  if (status === "review_required" || status === "partial") return "border-warning-border bg-warning-muted text-warning";
  return "border-danger-border bg-danger-muted text-danger";
}

function MilestoneMarker({
  milestone,
  left,
  forceLabel,
  onSelect,
}: {
  milestone: ProgramaMilestoneSummary;
  left: number;
  forceLabel?: boolean;
  onSelect?: (milestone: ProgramaMilestoneSummary) => void;
}) {
  const Icon = milestone.kind === "anticipo" ? CircleDollarSign : milestone.kind === "suministro" ? Package : Flag;
  const StateIcon = milestone.status === "completed" ? CheckCircle2 : AlertTriangle;
  const label = getMilestoneLabel(milestone.kind);
  const statusLabel = getMilestoneStatusLabel(milestone.status);
  return (
    <div className="absolute top-1 z-20" style={{ left }}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            data-viewer-readonly-allow="true"
            className={cn(
              "flex h-8 w-8 -translate-x-1/2 items-center justify-center rounded-full border shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
              markerClasses(milestone.status),
            )}
            onClick={(event) => {
              event.stopPropagation();
              onSelect?.(milestone);
            }}
            aria-label={`${label} de ${milestone.partidaName}: ${statusLabel}, ${milestone.plannedDate}`}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={6}>
          <div className="flex items-center gap-1.5">
            <StateIcon className="h-3.5 w-3.5" />
            <span>{label} · {statusLabel}</span>
          </div>
          <p className="mt-0.5 text-xs opacity-80">{milestone.plannedDate}</p>
        </TooltipContent>
      </Tooltip>
      {forceLabel && (
        <div className={cn("absolute left-3 top-0 flex h-6 items-center whitespace-nowrap border px-1.5 text-2xs", markerClasses(milestone.status))}>
          {label} · {statusLabel}
        </div>
      )}
    </div>
  );
}

export default function ProgramaObraGanttItem({ item, columnWidth, timelineMonths, currentTime, forceShowMilestones, showMilestones = true, showComments = true, onMilestoneSelect }: Props) {
  const [isHovered, setIsHovered] = useState(false);
  const [expandedComentarios, setExpandedComentarios] = useState<Set<string>>(new Set());

  // Use detalle schedule if available (from Excel upload), then familia schedule, then parent
  const schedule = item.schedule;
  const effectiveSchedule =
    (item.level === 1 || item.level === 2) && item.detalleSchedule
      ? item.detalleSchedule
      : item.level === 1 && item.familiaSchedule
        ? item.familiaSchedule
        : schedule;

  const isDetail = item.level === 1 || item.level === 2;
  const barDates = getProgramBarDates({
    start: effectiveSchedule?.fecha_inicio, end: effectiveSchedule?.fecha_fin,
    parent_start: isDetail ? item.schedule?.fecha_inicio : undefined,
    parent_end: isDetail ? item.schedule?.fecha_fin : undefined,
    extra_amount: isDetail ? item.detalleSchedule?.tiempo_extra_cantidad : undefined,
    extra_unit: item.detalleSchedule?.tiempo_extra_unidad,
  });
  const startDate = parseDate(barDates.start);
  const endDate = parseDate(barDates.end);
  const extensionEndDate = parseDate(barDates.extension_end);

  // For level 0, check if any child extends beyond (maxChildEndDate)
  const maxChildEnd = item.level === 0 ? parseDate(item.maxChildEndDate) : null;
  const parentEndForExtension = item.level === 0 ? parseDate(item.schedule?.fecha_fin) : null;

  // If no schedule dates, don't render a bar
  if (!startDate || !endDate) return null;

  const startPx = dateToPixel(startDate, columnWidth, timelineMonths);
  const endPx = dateToPixel(endDate, columnWidth, timelineMonths);
  const isSameDay = startDate.getTime() === endDate.getTime();
  const barWidth = isSameDay ? 4 : Math.max(endPx - startPx, 8);

  // Avance real and financiero percentages
  const avanceReal = item.avanceReal ?? 0;
  const financiero = item.financiero ?? 0;
  const delay = getProgramDelay({
    start: barDates.start, end: barDates.end, cutoff: programToday(currentTime),
    overdue: isProgramaItemDelayed(item, currentTime),
    timing: {
      has_reported_progress: item.hasReportedProgress,
      actual_start: item.progressStartKnown && item.progressStartedAt != null ? formatRecordedStart(item.progressStartedAt) : null,
      actual_finish: item.completionKnown && item.completedAt != null ? formatRecordedStart(item.completedAt) : null,
    },
  });
  const hasFinishDelay = delay?.kind === "overdue" || delay?.kind === "late_finish";
  const lateStartEndDate = delay?.kind === "late_start" ? parseDate(delay.end) : null;
  const lateStartEndPx = lateStartEndDate ? dateToPixel(lateStartEndDate, columnWidth, timelineMonths) : null;
  // A complete delayed interval also covers a one-day bar's minimum pixel width.
  const lateStartWidth = delay?.kind === "late_start" && delay.end === barDates.end ? barWidth
    : lateStartEndPx != null ? Math.min(Math.max(lateStartEndPx - startPx, 0), barWidth) : 0;
  const delayWidth = hasFinishDelay ? barWidth : lateStartWidth;

  // Extensions come exclusively from saved manual dates and time allowances.
  const extensionEndPx = extensionEndDate ? dateToPixel(extensionEndDate, columnWidth, timelineMonths) : null;
  const extensionWidth = extensionEndPx != null ? Math.max(extensionEndPx - endPx, 0) : 0;
  const parentEndPx0 = parentEndForExtension ? dateToPixel(parentEndForExtension, columnWidth, timelineMonths) : null;
  const level0ExtensionEndPx = maxChildEnd
    ? dateToPixel(maxChildEnd, columnWidth, timelineMonths)
    : null;
  const level0ExtensionWidth = parentEndPx0 != null && level0ExtensionEndPx != null
    ? Math.max(level0ExtensionEndPx - parentEndPx0, 0)
    : 0;

  const hasDelay = item.level === 0
    ? delayWidth > 0 || level0ExtensionWidth > 0
    : item.level === 1 && (delayWidth > 0 || extensionWidth > 0);
  const recordedStartOffset = item.hasReportedProgress === true &&
    item.progressStartKnown &&
    item.progressStartedAt != null
    ? dateToPixel(new Date(item.progressStartedAt), columnWidth, timelineMonths) - startPx
    : null;
  const showRecordedStartMarker = hasDelay &&
    recordedStartOffset != null &&
    recordedStartOffset >= 0 &&
    recordedStartOffset <= barWidth + (item.level === 0 ? level0ExtensionWidth : extensionWidth);
  const recordedStartLabel = item.progressStartedAt != null
    ? formatRecordedStart(item.progressStartedAt)
    : null;

  // Milestone positions (relative to bar start)
  const anticipoDate = parseDate(schedule?.anticipo_fecha);
  const suministroDate = parseDate(schedule?.suministro_fecha);
  const finiquitoDate = parseDate(schedule?.finiquito_fecha);
  const anticipoPx = anticipoDate ? dateToPixel(anticipoDate, columnWidth, timelineMonths) : null;
  const suministroPx = suministroDate ? dateToPixel(suministroDate, columnWidth, timelineMonths) : null;
  const finiquitoPx = finiquitoDate ? dateToPixel(finiquitoDate, columnWidth, timelineMonths) : null;
  const getMilestone = (kind: ProgramaMilestoneKind): ProgramaMilestoneSummary | null => {
    const existing = item.milestones?.find((milestone) => milestone.kind === kind);
    if (existing) return existing;
    if (!schedule || !item.partidaDbId) return null;
    const plannedDate = kind === "anticipo"
      ? schedule.anticipo_fecha
      : kind === "suministro"
        ? schedule.suministro_fecha
        : schedule.finiquito_fecha;
    if (!plannedDate) return null;
    return {
      scheduleId: schedule._id,
      partidaId: item.partidaDbId,
      partidaName: item.partida,
      kind,
      plannedDate,
      reminderDays: kind === "suministro" ? 14 : 7,
      status: "scheduled",
      actionable: false,
      daysUntil: null,
      sourceCount: 0,
      candidateCount: 0,
      evidenceCount: 0,
      canViewFinancial: false,
    };
  };

  // For nivel 1 (familia) and nivel 2 (sub-partida), inherit parent schedule
  // They render under the parent's bar range. For now, they span the same range
  // but could be offset in the future.

  return (
    <div
      data-programa-item={item.id}
      title={`Inicio real: ${item.progressStartedAt != null ? formatRecordedStart(item.progressStartedAt) : "Sin fecha"} · Terminación real: ${item.completedAt != null ? formatRecordedStart(item.completedAt) : "Sin fecha"} · Avance al día: ${item.detalleSchedule?.progress_as_of ?? "Sin fecha"}`}
      className={cn(
        "absolute top-0 bottom-0 flex items-start",
        isHovered ? "z-40" : "z-10"
      )}
      style={{
        left: `${startPx}px`,
        width: `${barWidth}px`,
      }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <div className="w-full relative h-full">
        {/* Neutral label background for the planned nivel 0 range. */}
        {item.level === 0 && (
          <div className="absolute inset-x-0 top-[11.5px] bottom-0 bg-muted z-0" />
        )}

        {/* === Dual bar for nivel 0 (partida) === */}
        {item.level === 0 && (
          <div className="relative z-[2] flex flex-col gap-0 h-full">
            {/* Dark green - Avance Real */}
            <div className="h-[6.5px] shrink-0 w-full bg-success-border rounded-t-none overflow-hidden relative">
              <div
                className="h-full rounded-t-none transition-all bg-success"
                style={{ width: `${Math.min(avanceReal, 100)}%` }}
              />
            </div>
            {/* Light green - Financiero */}
            <div className="h-[5px] shrink-0 w-full bg-success-muted rounded-b-none overflow-hidden relative">
              <div
                className="h-full bg-success/60 rounded-b-none transition-all"
                style={{ width: `${Math.min(financiero, 100)}%` }}
              />
            </div>
            {/* Label */}
            <span className="text-xs text-foreground px-2.5 py-1.5 block mt-0 text-left flex-1 whitespace-nowrap">
              {item.partida}
            </span>
          </div>
        )}

        {/* === Red extension bar for nivel 0 (partida) === */}
        {item.level === 0 && level0ExtensionWidth > 0 && (
          <>
            <div
              data-delay-kind="extension" className="absolute top-0 bottom-0 bg-danger-muted z-[1]"
              style={{ left: `${barWidth}px`, width: `${level0ExtensionWidth}px` }}
            />
            <div
              data-delay-bar="true"
              className={cn(
                "absolute top-0 h-[6.5px] bg-danger z-[5]",
                item.hasReportedProgress === true && "opacity-60"
              )}
              style={{ left: `${barWidth}px`, width: `${level0ExtensionWidth}px` }}
            />
            <div
              className={cn(
                "absolute top-[6.5px] h-[5px] bg-danger-border z-[5]",
                item.hasReportedProgress === true && "opacity-60"
              )}
              style={{ left: `${barWidth}px`, width: `${level0ExtensionWidth}px` }}
            />
          </>
        )}

        {/* === Delay within the planned nivel 0 range === */}
        {item.level === 0 && delayWidth > 0 && (
          <>
            <div
              data-delay-kind={hasFinishDelay ? "finish" : "start"} className="absolute top-0 bottom-0 bg-danger-muted z-[1]"
              style={{ left: 0, width: `${delayWidth}px` }}
            />
            <div
              data-delay-bar="true"
              className="absolute top-0 h-[6.5px] bg-danger z-[6]"
              style={{ left: 0, width: `${delayWidth}px` }}
            />
            <div
              className="absolute top-[6.5px] h-[5px] bg-danger-border z-[6]"
              style={{ left: 0, width: `${delayWidth}px` }}
            />
          </>
        )}

        {/* === Single bar for nivel 1 (familia) === */}
        {item.level === 1 && (
          <div className="relative z-[2] flex flex-col gap-2">
            <div className="h-[3px] w-full bg-success-border rounded-none overflow-hidden relative">
              <div
                className="h-full bg-success rounded-none transition-all"
                style={{ width: `${Math.min(avanceReal, 100)}%` }}
              />
            </div>


            <span className="text-xs text-muted-foreground px-1 block text-left font-light whitespace-nowrap">
              {item.partida}
            </span>


          </div>
        )}

        {/* === Red extension bar for nivel 1 (familia) === */}
        {item.level === 1 && extensionWidth > 0 && (
          <>
            <div
              data-delay-kind="extension" className="absolute top-0 bottom-0 bg-danger-muted z-[1]"
              style={{ left: `${barWidth}px`, width: `${extensionWidth}px` }}
            />
            <div
              data-delay-bar="true"
              className={cn(
                "absolute top-0 h-[3px] bg-danger z-[5]",
                item.hasReportedProgress === true && "opacity-60"
              )}
              style={{ left: `${barWidth}px`, width: `${extensionWidth}px` }}
            />
          </>
        )}

        {/* === Delay within the planned nivel 1 range === */}
        {item.level === 1 && delayWidth > 0 && (
          <>
            <div
              data-delay-kind={hasFinishDelay ? "finish" : "start"} className="absolute top-0 bottom-0 bg-danger-muted z-[1]"
              style={{ left: 0, width: `${delayWidth}px` }}
            />
            <div
              data-delay-bar="true"
              className="absolute top-0 h-[3px] bg-danger z-[6]"
              style={{ left: 0, width: `${delayWidth}px` }}
            />
          </>
        )}

        {/* Keep percentages above the red overlays and outside clipped tracks. */}
        {(item.level === 0 || item.level === 1) && avanceReal > 0 && (
          <span className={cn(
            "absolute z-10",
            item.level === 0 ? "-right-10 top-0 text-2xs text-muted-foreground" : "-right-8 top-[-3px] text-2xs text-success",
            "leading-[10px]",
          )}>
            {Math.round(avanceReal)}%
          </span>
        )}
        {item.level === 0 && financiero > 0 && (
          <span className="absolute -right-10 top-[12px] z-10 text-2xs text-subtle-foreground leading-[10px]">
            {financiero}%
          </span>
        )}

        {/* Exact first positive progress, shown only when the history proves it. */}
        {showRecordedStartMarker && recordedStartOffset != null && recordedStartLabel && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className="absolute inset-y-0 z-[15] w-8 -translate-x-1/2 cursor-help focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring border-0 bg-transparent p-0"
                style={{ left: `${recordedStartOffset}px` }}
                aria-label={`Inicio real: ${recordedStartLabel}`}
                onClick={(event) => event.stopPropagation()}
              >
                <span
                  className="absolute inset-y-0 left-1/2 w-[2px] -translate-x-1/2 bg-danger"
                  style={{ boxShadow: "0 0 0 1px hsl(var(--on-color))" }}
                />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={4}>
              Inicio real: {recordedStartLabel}
            </TooltipContent>
          </Tooltip>
        )}

        {/* === Single bar for nivel 2 (sub-partida) — lighter === */}
        {item.level === 2 && (
          <div className="flex flex-col gap-0">
            <div className="h-[3px] w-full bg-muted rounded-none overflow-hidden">
              <div
                className="h-full bg-disabled rounded-none transition-all"
                style={{ width: `${Math.min(avanceReal, 100)}%` }}
              />
            </div>

            <span className="text-2xs text-muted-foreground px-1 block whitespace-nowrap">
              {item.partida}
            </span>


          </div>
        )}

        {/* === Operational milestone markers (only for nivel 0) === */}
        {showMilestones && item.level === 0 && anticipoPx != null && getMilestone("anticipo") && (
          <MilestoneMarker milestone={getMilestone("anticipo")!} left={anticipoPx - startPx} forceLabel={forceShowMilestones} onSelect={onMilestoneSelect} />
        )}
        {showMilestones && item.level === 0 && suministroPx != null && getMilestone("suministro") && (
          <MilestoneMarker milestone={getMilestone("suministro")!} left={suministroPx - startPx} forceLabel={forceShowMilestones} onSelect={onMilestoneSelect} />
        )}
        {showMilestones && item.level === 0 && finiquitoPx != null && getMilestone("finiquito") && (
          <MilestoneMarker milestone={getMilestone("finiquito")!} left={finiquitoPx - startPx} forceLabel={forceShowMilestones} onSelect={onMilestoneSelect} />
        )}

        {/* === Comentario bars (blue) for nivel 0 and nivel 1 === */}
        {showComments && (item.level === 0 || item.level === 1) && item.comentarios && item.comentarios.length > 0 && (
          <>
            {item.comentarios.map((c) => {
              const cStart = parseDate(c.fecha_inicio);
              const cEnd = parseDate(c.fecha_fin);
              if (!cStart || !cEnd) return null;
              const cStartPx = dateToPixel(cStart, columnWidth, timelineMonths) - startPx;
              const cEndPx = dateToPixel(cEnd, columnWidth, timelineMonths) - startPx;
              const cWidth = Math.max(cEndPx - cStartPx, 6);
              return (
                <button
                  key={c._id}
                  type="button"
                  data-viewer-readonly-allow="true"
                  aria-label={`Comentario de ${item.partida}: ${c.comentario}, ${c.fecha_inicio} a ${c.fecha_fin}`}
                  aria-expanded={expandedComentarios.has(c._id)}
                  className="absolute z-20 min-w-11 h-full top-0 bottom-0 cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  style={{
                    left: `${cStartPx}px`,
                    top: item.level === 0 ? '0px' : '0px',
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    setExpandedComentarios((prev) => {
                      const next = new Set(prev);
                      if (next.has(c._id)) next.delete(c._id);
                      else next.add(c._id);
                      return next;
                    });
                  }}
                >
                  {/* BAR */}
                  <div className="flex space-x-0.5 h-full">
                    {/* BAR COLOR */}
                    <div data-comment-bar="true" className="px-0.5 py-0.5 bg-info h-full" />
                    {/* BAR TEXT (SHOW ONLY ON CLICK) */}
                    {expandedComentarios.has(c._id) && (
                      <div className="flex flex-col">
                        <div
                          className="bg-info px-1.5 py-0.5 text-2xs cursor-default whitespace-nowrap text-on-color flex items-center gap-0.5"
                          style={{ minWidth: `${cWidth}px` }}
                        >
                          <MessageSquare className="inline" size={10} />
                          <span className="truncate max-w-[120px]">{c.comentario}</span>
                        </div>
                        <div className="text-2xs bg-info-muted px-1 py-0.5 text-info whitespace-nowrap h-full flex items-center">
                          {c.fecha_inicio} → {c.fecha_fin}
                        </div>
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </>
        )}

        {/* Hover tooltip */}
        {isHovered && item.level === 0 && (
          <div className="absolute -bottom-8 left-0 flex gap-1.5 text-2xs z-30 pointer-events-none">
            <div className="bg-success text-on-color px-1.5 py-0.5 rounded shadow whitespace-nowrap">
              Avance: {Math.round(avanceReal)}%
            </div>
            <div className="bg-success text-on-color px-1.5 py-0.5 rounded shadow whitespace-nowrap">
              Financiero: {financiero}%
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
