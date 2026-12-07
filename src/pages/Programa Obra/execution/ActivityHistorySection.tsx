import { useState } from "react";
import { useQuery } from "convex/react";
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

const DATE_TIME_FORMATTER = new Intl.DateTimeFormat("es-MX", {
  timeZone: "America/Mexico_City",
  dateStyle: "medium",
  timeStyle: "short",
});

const DATE_FORMATTER = new Intl.DateTimeFormat("es-MX", {
  timeZone: "America/Mexico_City",
});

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

  return (
    <>
      {events.map((e) => {
        const payload =
          e.type === "progress"
            ? safeJsonParse<ProgressPayload>(e.payload_json, {})
            : null;
        return (
          <div
            key={e._id}
            className="mt-2 border-b border-border pb-2 text-xs"
          >
            <p>{e.reason}</p>
            <p className="text-muted-foreground">
              Capturado por {e.actor_name} ·{" "}
              {DATE_TIME_FORMATTER.format(e.created_at)}
            </p>
            {e.execution_date && <p>Avance al día: {e.execution_date}</p>}
            {payload && (
              <>
                <p>
                  {payload.old_progress} % → {payload.progress} %
                </p>
                <p>
                  Inicio real: {payload.old_actual_start ?? "Sin fecha"} →{" "}
                  {payload.actual_start ?? "Sin fecha registrada"}
                </p>
                {(payload.actual_finish || payload.old_actual_finish) && (
                  <p>
                    Terminación real:{" "}
                    {payload.old_actual_finish ?? "Sin fecha"} →{" "}
                    {payload.actual_finish ?? "Sin fecha"}
                  </p>
                )}
              </>
            )}
          </div>
        );
      })}
      {!!history?.legacy.length && (
        <>
          <p className="mt-3 text-xs font-medium">
            Historial agregado de la familia
          </p>
          {history.legacy.map((e) => (
            <p className="mt-2 text-xs" key={e._id}>
              {e.old_value ?? 0} % → {e.new_value} % · Ejecución{" "}
              {e.execution_date ?? "desconocida"} · Capturado por{" "}
              {e.changed_by_name} el {DATE_FORMATTER.format(e.created_at)}
            </p>
          ))}
        </>
      )}
    </>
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
