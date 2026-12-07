import { forwardRef, memo, useImperativeHandle } from "react";
import { AlertTriangle, ArrowRight } from "lucide-react";
import { useDashboardVirtualizer } from "@/hooks/use-dashboard-virtualizer";
import { PROGRAM_STATUS_LABELS } from "@/lib/programa-obra-rules";
import type { Activity } from "./executionUtils";

export interface ExecutionScrollHandle {
  scrollToActivity: (id: string) => void;
}

const ExecutionActivityRow = memo(function ExecutionActivityRow({
  activity,
  frontName,
  userName,
  onSelect,
}: {
  activity: Activity;
  frontName: string;
  userName: string;
  onSelect: (id: string) => void;
}) {
  return (
    <button
      data-activity-id={activity._id}
      type="button"
      data-viewer-readonly-allow="true"
      className="flex w-full flex-wrap items-start gap-3 p-4 text-left hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      onClick={() => onSelect(activity._id)}
    >
      <div className="min-w-0 flex-1 basis-56">
        <p className="mb-1 text-xs text-muted-foreground">
          {activity.partida_name}
        </p>
        <p className="break-words text-sm font-medium">
          {activity.name} · {frontName}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {userName} · {activity.current_start ?? "Sin inicio"} →{" "}
          {activity.current_finish ?? "Sin fin"}
        </p>
        {activity.blockers[0] && (
          <p className="mt-2 flex items-start gap-1.5 text-xs text-warning">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {activity.blockers[0].message}
          </p>
        )}
        {activity.dates_need_review && (
          <p className="mt-1 text-xs text-warning">
            Revisar fechas históricas
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <strong>{activity.progress.toFixed(1)} %</strong>
        <span className="bg-muted px-2 py-1">
          {PROGRAM_STATUS_LABELS[activity.status]}
        </span>
        {activity.delayed && <span className="text-danger">Con retraso</span>}
        <ArrowRight className="h-4 w-4" />
      </div>
    </button>
  );
});

export const ExecutionActivityList = forwardRef<
  ExecutionScrollHandle,
  {
    rows: Activity[];
    frontNameById: Map<string, string>;
    userNameById: Map<string, string>;
    onSelect: (id: string) => void;
  }
>(function ExecutionActivityList(
  { rows, frontNameById, userNameById, onSelect },
  ref,
) {
  const {
    listRef,
    virtualizer,
    measureElement,
    renderedIndexes,
    paddingTop,
    paddingBottom,
  } = useDashboardVirtualizer({
    count: rows.length,
    estimateSize: () => 92,
    overscan: 8,
    getItemKey: (index) => rows[index]?._id ?? index,
  });

  useImperativeHandle(
    ref,
    () => ({
      scrollToActivity: (id: string) => {
        const index = rows.findIndex((a) => a._id === id);
        if (index >= 0) {
          virtualizer.scrollToIndex(index, { align: "center" });
        }
      },
    }),
    [rows, virtualizer],
  );

  return (
    <div
      ref={listRef}
      className="divide-y border border-border"
      style={{ paddingTop, paddingBottom }}
    >
      {renderedIndexes.map((index) => {
        const activity = rows[index];
        if (!activity) return null;
        return (
          <div key={activity._id} data-index={index} ref={measureElement}>
            <ExecutionActivityRow
              activity={activity}
              frontName={frontNameById.get(activity.front_id) ?? "General"}
              userName={
                (activity.responsible_id
                  ? userNameById.get(activity.responsible_id)
                  : undefined) ?? "Sin responsable"
              }
              onSelect={onSelect}
            />
          </div>
        );
      })}
    </div>
  );
});
