import { useMemo, useState } from "react";
import { useMutation } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "./ExecutionPrimitives";
import {
  safeJsonParse,
  type ExecutionProgram,
  type Perform,
} from "./executionUtils";

export function ExecutionApprovals({
  model,
  activityNameById,
  perform,
  busy,
  onSelect,
}: {
  model: ExecutionProgram;
  activityNameById: Map<string, string>;
  perform: Perform;
  busy: boolean;
  onSelect: (id: string) => void;
}) {
  const decide = useMutation(api.programa_obra.decideExecutionException);
  const [reason, setReason] = useState("");
  const pending = useMemo(
    () => model.exceptions.filter((e) => e.status === "pending"),
    [model.exceptions],
  );

  if (!pending.length) return null;

  return (
    <section className="space-y-3 border-t border-border pt-4">
      <h3 className="text-sm font-medium">
        Excepciones pendientes · {pending.length}
      </h3>
      {model.capabilities.exceptions && (
        <Field label="Justificación de la decisión">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      )}
      {pending.map((e) => {
        const blockers = safeJsonParse<{ key: string; message: string }[]>(
          e.blockers_json,
          [],
        );
        return (
          <div
            key={e._id}
            className="space-y-2 border border-border p-3 text-xs"
          >
            <button
              className="min-h-9 text-left font-medium underline"
              type="button"
              data-viewer-readonly-allow="true"
              onClick={() => onSelect(e.activity_id)}
            >
              {activityNameById.get(e.activity_id) ?? "Actividad archivada"}
            </button>
            <p>
              {e.old_progress} % → {e.progress} % · Ejecución{" "}
              {e.execution_date ?? "Sin fecha"}
            </p>
            <p>{e.reason}</p>
            <ul className="list-disc pl-4">
              {blockers.map((b) => (
                <li key={b.key}>{b.message}</li>
              ))}
            </ul>
            {e.version !== model.config?.version && (
              <p className="text-warning">
                El programa cambió; esta solicitud necesita renovarse.
              </p>
            )}
            {model.capabilities.exceptions && (
              <div className="flex gap-2">
                <Button
                  size="sm"
                  disabled={
                    busy || !reason.trim() || e.version !== model.config?.version
                  }
                  onClick={() =>
                    void perform(
                      () =>
                        decide({ exception_id: e._id, approve: true, reason }),
                      "Excepción aprobada y avance registrado",
                    )
                  }
                >
                  Autorizar este avance
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy || !reason.trim()}
                  onClick={() =>
                    void perform(
                      () =>
                        decide({ exception_id: e._id, approve: false, reason }),
                      "Solicitud rechazada",
                    )
                  }
                >
                  Rechazar
                </Button>
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}
