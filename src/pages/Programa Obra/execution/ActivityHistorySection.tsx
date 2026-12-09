import { useState } from "react";
import { useQuery } from "convex/react";
import { History } from "lucide-react";
import { EntityHistoryTimeline } from "@/components/history/EntityHistoryTimeline";
import type { TimelineHistoryItem } from "@/components/history/historyTypes";
import { api } from "../../../../convex/_generated/api";
import {
  safeJsonParse,
  type Activity,
  type ExecutionProgram,
} from "./executionUtils";

type ProgressPayload = {
  old_progress?: number;
  progress?: number;
  old_actual_start?: string;
  actual_start?: string;
  old_actual_finish?: string;
  actual_finish?: string;
};

function ActivityHistoryContent({
  model,
  activity,
}: {
  model: ExecutionProgram;
  activity: Activity;
}) {
  const history = useQuery(api.programa_obra.getExecutionHistory, {
    activity_id: activity._id,
  });

  const events =
    history?.events ?? model.events.filter((e) => e.activity_id === activity._id);

  const items: TimelineHistoryItem[] = [
    ...events.map((e) => {
      const payload =
        e.type === "progress"
          ? safeJsonParse<ProgressPayload>(e.payload_json, {})
          : null;

      const changes = payload
        ? [
            {
              field: "progress",
              fieldLabel: "Avance",
              oldValue: `${payload.old_progress ?? 0}%`,
              newValue: `${payload.progress ?? 0}%`,
            },
            {
              field: "actual_start",
              fieldLabel: "Inicio real",
              oldValue: payload.old_actual_start ?? "Sin fecha",
              newValue: payload.actual_start ?? "Sin fecha registrada",
            },
            ...(payload.actual_finish || payload.old_actual_finish
              ? [
                  {
                    field: "actual_finish",
                    fieldLabel: "Terminación real",
                    oldValue: payload.old_actual_finish ?? "Sin fecha",
                    newValue: payload.actual_finish ?? "Sin fecha",
                  },
                ]
              : []),
          ]
        : undefined;

      return {
        id: e._id,
        action: e.type,
        actionLabel: e.type === "progress" ? "Avance" : "Evento de ejecución",
        tone: "info" as const,
        icon: History,
        title: e.reason || "Actualización de actividad",
        subtitle: e.execution_date ? `Avance al día: ${e.execution_date}` : undefined,
        actorName: e.actor_name,
        timestamp: e.created_at,
        changes,
      };
    }),
    ...(history?.legacy ?? []).map((e) => ({
      id: `legacy-${e._id}`,
      action: "legacy_progress",
      actionLabel: "Historial agregado (familia)",
      tone: "neutral" as const,
      icon: History,
      title: `Avance agregado ${e.old_value ?? 0}% → ${e.new_value}%`,
      subtitle: e.execution_date ? `Ejecución ${e.execution_date}` : undefined,
      entityBadge: "Familia",
      actorName: e.changed_by_name ?? "Usuario",
      timestamp: e.created_at,
    })),
  ].sort((a, b) => b.timestamp - a.timestamp);

  return (
    <div className="mt-3">
      <EntityHistoryTimeline
        items={items}
        compact
        loading={history === undefined && events.length === 0}
        emptyMessage="Sin historial registrado para esta actividad."
      />
    </div>
  );
}

export function ActivityHistorySection({
  model,
  activity,
}: {
  model: ExecutionProgram;
  activity: Activity;
}) {
  const [open, setOpen] = useState(false);

  return (
    <details
      onToggle={(e) => setOpen(e.currentTarget.open)}
      className="border-t border-border pt-4"
    >
      <summary className="cursor-pointer text-sm">
        Historial de esta actividad
      </summary>
      {open && <ActivityHistoryContent model={model} activity={activity} />}
    </details>
  );
}
