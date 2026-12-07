import { forwardRef, memo, useImperativeHandle, useMemo } from "react";
import { useDashboardVirtualizer } from "@/hooks/use-dashboard-virtualizer";
import {
  PROGRAM_STATUS_LABELS,
  dateDay,
  programDate,
} from "@/lib/programa-obra-rules";
import type { Activity, ExecutionProgram } from "./executionUtils";
import type { ExecutionScrollHandle } from "./ExecutionActivityList";

const GANTT_WIDTH = 800;
const GANTT_ROW_HEIGHT = 56;

const GanttLabelRow = memo(function GanttLabelRow({
  activity,
  frontName,
  top,
  onSelect,
}: {
  activity: Activity;
  frontName?: string;
  top: number;
  onSelect: (id: string) => void;
}) {
  return (
    <button
      type="button"
      data-viewer-readonly-allow="true"
      className="absolute inset-x-0 block h-14 w-full truncate border-b border-border px-3 text-left text-xs hover:bg-muted"
      style={{ top }}
      onClick={() => onSelect(activity._id)}
    >
      {activity.name} · {frontName}
    </button>
  );
});

const GanttBarRow = memo(function GanttBarRow({
  activity,
  top,
  left,
  barWidth,
  selected,
  onSelect,
}: {
  activity: Activity;
  top: number;
  left: number;
  barWidth: number;
  selected: boolean;
  onSelect: (id: string) => void;
}) {
  return (
    <div
      className="absolute inset-x-0 h-14 border-b border-border bg-muted/10"
      style={{ top }}
    >
      {activity.current_start && activity.current_finish && (
        <button
          type="button"
          data-viewer-readonly-allow="true"
          data-activity-id={activity._id}
          aria-label={`${activity.name}: ${activity.current_start} a ${activity.current_finish}. ${PROGRAM_STATUS_LABELS[activity.status]}`}
          onClick={() => onSelect(activity._id)}
          className={`absolute top-3 h-8 overflow-hidden border px-2 text-left text-2xs ${selected ? "border-foreground bg-muted ring-1 ring-foreground" : "border-border bg-muted"}`}
          style={{ left, width: barWidth }}
        >
          <span
            className="absolute bottom-0 left-0 h-1 bg-success"
            style={{ width: `${activity.progress}%` }}
          />
          {activity.progress.toFixed(0)} %
        </button>
      )}
    </div>
  );
});

export const ExecutionGantt = forwardRef<
  ExecutionScrollHandle,
  {
    rows: Activity[];
    model: ExecutionProgram;
    frontNameById: Map<string, string>;
    selectedId: string | null;
    onSelect: (id: string) => void;
  }
>(function ExecutionGantt(
  { rows, model, frontNameById, selectedId, onSelect },
  ref,
) {
  const dates = useMemo(
    () =>
      rows
        .flatMap((a) => [a.current_start, a.current_finish])
        .filter((d): d is string => !!programDate(d))
        .sort(),
    [rows],
  );

  const rowIndexById = useMemo(
    () => new Map<string, number>(rows.map((a, index) => [a._id, index])),
    [rows],
  );

  const lines = useMemo(
    () =>
      selectedId
        ? model.dependencies.filter(
            (d) =>
              d.predecessor_id === selectedId || d.successor_id === selectedId,
          )
        : [],
    [model.dependencies, selectedId],
  );

  const hasDates = dates.length > 0;
  const { listRef, virtualizer, renderedIndexes } = useDashboardVirtualizer({
    count: hasDates ? rows.length : 0,
    estimateSize: () => GANTT_ROW_HEIGHT,
    overscan: 8,
    getItemKey: (index) => rows[index]?._id ?? index,
  });

  useImperativeHandle(
    ref,
    () => ({
      scrollToActivity: (id: string) => {
        const index = rowIndexById.get(id);
        if (index !== undefined) {
          virtualizer.scrollToIndex(index, { align: "center" });
        }
      },
    }),
    [rowIndexById, virtualizer],
  );

  if (!hasDates) {
    return (
      <p className="text-sm text-muted-foreground">
        Define fechas vigentes para ver el calendario.
      </p>
    );
  }

  const first = dateDay(dates[0]);
  const range = Math.max(1, dateDay(dates[dates.length - 1]) - first + 1);
  const x = (d?: string) => (d ? ((dateDay(d) - first) / range) * GANTT_WIDTH : 0);
  const totalHeight = rows.length * GANTT_ROW_HEIGHT;

  return (
    <div className="overflow-x-auto border border-border">
      <div ref={listRef} className="flex min-w-[1080px]">
        <div
          className="relative w-[280px] shrink-0"
          style={{ height: totalHeight }}
        >
          {renderedIndexes.map((index) => {
            const a = rows[index];
            if (!a) return null;
            return (
              <GanttLabelRow
                key={a._id}
                activity={a}
                frontName={frontNameById.get(a.front_id)}
                top={index * GANTT_ROW_HEIGHT}
                onSelect={onSelect}
              />
            );
          })}
        </div>
        <div
          className="relative"
          style={{ width: GANTT_WIDTH, height: totalHeight }}
        >
          <svg
            className="pointer-events-none absolute inset-0 z-10"
            width={GANTT_WIDTH}
            height={totalHeight}
            aria-hidden="true"
          >
            <defs>
              <marker
                id="execution-arrow"
                markerWidth="8"
                markerHeight="8"
                refX="7"
                refY="4"
                orient="auto"
              >
                <path d="M0,0 L8,4 L0,8" fill="currentColor" />
              </marker>
            </defs>
            {lines.map((d) => {
              const ai = rowIndexById.get(d.predecessor_id);
              const bi = rowIndexById.get(d.successor_id);
              if (ai === undefined || bi === undefined) return null;
              const sx =
                x(
                  d.kind === "SS"
                    ? rows[ai].current_start
                    : rows[ai].current_finish,
                ) + (d.kind === "SS" ? 0 : GANTT_WIDTH / range);
              const ex = x(
                d.kind === "FF"
                  ? rows[bi].current_finish
                  : rows[bi].current_start,
              );
              const sy = ai * GANTT_ROW_HEIGHT + 28;
              const ey = bi * GANTT_ROW_HEIGHT + 28;
              return (
                <path
                  key={d._id}
                  d={`M${sx},${sy} H${sx + 12} V${ey} H${ex}`}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  markerEnd="url(#execution-arrow)"
                />
              );
            })}
          </svg>
          {renderedIndexes.map((index) => {
            const a = rows[index];
            if (!a) return null;
            const left = x(a.current_start);
            const barWidth =
              a.current_start && a.current_finish
                ? Math.max(
                    28,
                    x(a.current_finish) -
                      x(a.current_start) +
                      GANTT_WIDTH / range,
                  )
                : 28;
            return (
              <GanttBarRow
                key={a._id}
                activity={a}
                top={index * GANTT_ROW_HEIGHT}
                left={left}
                barWidth={barWidth}
                selected={a._id === selectedId}
                onSelect={onSelect}
              />
            );
          })}
        </div>
      </div>
      <p className="p-2 text-xs text-muted-foreground">
        {dates[0]} → {dates[dates.length - 1]} · Selecciona una actividad para
        ver sus relaciones. Sus motivos y pendientes están en el detalle.
      </p>
    </div>
  );
});
