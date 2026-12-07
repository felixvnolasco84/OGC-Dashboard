import { useState } from "react";
import { useMutation } from "convex/react";
import { CheckCircle2, ChevronDown } from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { PROGRAM_STATUS_LABELS } from "@/lib/programa-obra-rules";
import { ProgramaObraImportSources } from "../ProgramaObraImportHistory";
import { ActionFeedback, Field } from "./ExecutionPrimitives";
import {
  useAction,
  type Activity,
  type ExecutionProgram,
} from "./executionUtils";
import {
  DependencyForm,
  ProgressForm,
  RequirementForm,
} from "./ActivityRelationsForms";
import {
  ActivityConfiguration,
  RescheduleForm,
  SplitForm,
} from "./ActivityPlannerForms";
import { ActivityHistorySection } from "./ActivityHistorySection";

export function ExecutionActivitySheet({
  model,
  activity,
  activityById,
  frontNameById,
  userNameById,
  onClose,
  onRelated,
}: {
  model: ExecutionProgram;
  activity: Activity;
  activityById: Map<string, Activity>;
  frontNameById: Map<string, string>;
  userNameById: Map<string, string>;
  onClose: () => void;
  onRelated: (id: string) => void;
}) {
  const { perform, busy, error } = useAction();
  const review = useMutation(api.programa_obra.acceptExecutionActivity);
  const archive = useMutation(api.programa_obra.archiveExecutionActivity);
  const [reviewReason, setReviewReason] = useState("");
  const [reviewEvidence, setReviewEvidence] = useState("");
  const [archiveReason, setArchiveReason] = useState("");
  const [showImportSources, setShowImportSources] = useState(false);

  const frontName = frontNameById.get(activity.front_id);

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle>
            {activity.name} · {frontName}
          </SheetTitle>
          <SheetDescription>
            {activity.progress.toFixed(1)} % ·{" "}
            {PROGRAM_STATUS_LABELS[activity.status]}
            {activity.delayed && " · Con retraso"}
          </SheetDescription>
        </SheetHeader>
        <div className="mt-5 space-y-5">
          <ActionFeedback busy={busy} error={error} />
          <details
            onToggle={(event) => setShowImportSources(event.currentTarget.open)}
            className="border-b border-border pb-4"
          >
            <summary className="cursor-pointer text-sm">
              Archivos y efectos de Excel
            </summary>
            {showImportSources && (
              <div className="mt-3 space-y-5">
                <ProgramaObraImportSources
                  proyecto={activity.proyecto}
                  target={{ kind: "detail", id: activity.detalle_id }}
                  title="Excel vinculados a la familia"
                />
                <ProgramaObraImportSources
                  proyecto={activity.proyecto}
                  target={{ kind: "activity", id: activity._id }}
                  title="Efectos registrados en este frente"
                />
              </div>
            )}
          </details>
          {activity.blockers.length > 0 && (
            <section
              aria-label="Motivos de bloqueo"
              className="space-y-3 border border-warning-border bg-warning-muted p-3"
            >
              {activity.blockers.map((b) => (
                <div className="text-sm text-warning" key={b.key}>
                  <p>
                    {b.stage === "start"
                      ? "Para iniciar o avanzar: "
                      : "Para cerrar: "}
                    {b.message}
                  </p>
                  <p className="text-xs">
                    Responsable:{" "}
                    {(b.responsible_id
                      ? userNameById.get(b.responsible_id)
                      : undefined) ?? "Pendiente de asignar"}
                  </p>
                  {b.activity_id && (
                    <button
                      className="mt-1 min-h-9 text-xs underline"
                      type="button"
                      data-viewer-readonly-allow="true"
                      onClick={() => onRelated(b.activity_id!)}
                    >
                      Ver pendiente
                    </button>
                  )}
                </div>
              ))}
            </section>
          )}
          <div className="grid grid-cols-2 gap-3 text-xs">
            <p>
              Inicio vigente
              <br />
              <strong>{activity.current_start ?? "Sin fecha"}</strong>
            </p>
            <p>
              Fin vigente
              <br />
              <strong>{activity.current_finish ?? "Sin fecha"}</strong>
            </p>
            <p>
              Inicio real
              <br />
              <strong>{activity.actual_start ?? "Sin fecha"}</strong>
            </p>
            <p>
              Terminación real
              <br />
              <strong>{activity.actual_finish ?? "Sin fecha"}</strong>
            </p>
          </div>
          {model.capabilities.write && (
            <ProgressForm
              model={model}
              activity={activity}
              perform={perform}
              busy={busy}
            />
          )}
          {model.capabilities.accept &&
            activity.progress === 100 &&
            (!activity.released || activity.requires_review) && (
              <section className="space-y-3 border-t border-border pt-4">
                <h3 className="text-sm font-medium">Revisión técnica</h3>
                <Field label="Comentario de revisión">
                  <Input
                    value={reviewReason}
                    onChange={(e) => setReviewReason(e.target.value)}
                  />
                </Field>
                <Field label="Evidencia o referencia (opcional)">
                  <Input
                    value={reviewEvidence}
                    onChange={(e) => setReviewEvidence(e.target.value)}
                  />
                </Field>
                <div className="flex gap-2">
                  <Button
                    disabled={busy || !reviewReason.trim()}
                    onClick={() =>
                      void perform(
                        () =>
                          review({
                            activity_id: activity._id,
                            accept: true,
                            reason: reviewReason,
                            evidence: reviewEvidence,
                          }),
                        "Actividad liberada",
                      )
                    }
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Aceptar y liberar
                  </Button>
                  <Button
                    variant="outline"
                    disabled={busy || !reviewReason.trim()}
                    onClick={() =>
                      void perform(
                        () =>
                          review({
                            activity_id: activity._id,
                            accept: false,
                            reason: reviewReason,
                            evidence: reviewEvidence,
                          }),
                        "Revisión registrada",
                      )
                    }
                  >
                    Rechazar
                  </Button>
                </div>
              </section>
            )}
          <DependencyForm
            model={model}
            activity={activity}
            activityById={activityById}
            frontNameById={frontNameById}
            perform={perform}
            busy={busy}
            onRelated={onRelated}
          />
          <RequirementForm
            model={model}
            activity={activity}
            userNameById={userNameById}
            perform={perform}
            busy={busy}
          />
          {model.capabilities.plan && (
            <>
              <details className="border-t border-border pt-4">
                <summary className="flex cursor-pointer items-center gap-2 text-sm">
                  Configurar actividad
                  <ChevronDown className="h-4 w-4" />
                </summary>
                <ActivityConfiguration
                  model={model}
                  activity={activity}
                  perform={perform}
                  busy={busy}
                />
              </details>
              <details className="border-t border-border pt-4">
                <summary className="cursor-pointer text-sm">
                  Dividir por frentes
                </summary>
                <SplitForm
                  model={model}
                  activity={activity}
                  perform={perform}
                  busy={busy}
                  onClose={onClose}
                />
              </details>
              {activity.progress < 100 && (
                <details className="border-t border-border pt-4">
                  <summary className="cursor-pointer text-sm">
                    Proponer nuevas fechas
                  </summary>
                  <RescheduleForm
                    activity={activity}
                    activityById={activityById}
                    perform={perform}
                    busy={busy}
                  />
                </details>
              )}
              <details className="border-t border-border pt-4">
                <summary className="cursor-pointer text-sm">
                  Archivar actividad
                </summary>
                <p className="my-3 text-xs text-muted-foreground">
                  Se conserva el historial. Primero resuelve las relaciones y
                  requisitos pendientes.
                </p>
                <Field label="Motivo del archivo">
                  <Input
                    value={archiveReason}
                    onChange={(e) => setArchiveReason(e.target.value)}
                  />
                </Field>
                <Button
                  variant="outline"
                  className="mt-3"
                  disabled={busy || !archiveReason.trim()}
                  onClick={() =>
                    void perform(
                      () =>
                        archive({
                          activity_id: activity._id,
                          reason: archiveReason,
                        }),
                      "Actividad archivada",
                    ).then((ok) => {
                      if (ok) onClose();
                    })
                  }
                >
                  Archivar
                </Button>
              </details>
            </>
          )}
          <ActivityHistorySection model={model} activity={activity} />
        </div>
      </SheetContent>
    </Sheet>
  );
}
