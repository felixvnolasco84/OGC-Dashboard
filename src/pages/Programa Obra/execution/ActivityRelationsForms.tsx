import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SelectItem } from "@/components/ui/select";
import ProgramaObraProgressForm from "../ProgramaObraProgressForm";
import { Check, Choice, Field, People } from "./ExecutionPrimitives";
import type { Activity, ExecutionProgram, Perform } from "./executionUtils";

const DEPENDENCY_RELATIONS = {
  FS: "Esperar a que termine",
  SS: "Empezar después de su inicio",
  FF: "Terminar después de su cierre",
} as const;

const REQUIREMENT_CATEGORIES = {
  materials: "Materiales",
  plans: "Planos",
  permits: "Permisos",
  equipment: "Equipo",
  crew: "Cuadrilla",
  technical: "Liberación técnica",
} as const;

export function ProgressForm({
  model,
  activity,
  perform,
  busy,
}: {
  model: ExecutionProgram;
  activity: Activity;
  perform: Perform;
  busy: boolean;
}) {
  const update = useMutation(api.programa_obra.updateExecutionProgress);
  const request = useMutation(api.programa_obra.requestExecutionException);

  return (
    <div className="border-t border-border pt-4">
      <ProgramaObraProgressForm
        key={activity._id}
        record={activity}
        today={model.today}
        model={model}
        activity={activity}
        busy={busy}
        onSave={(values, exception) =>
          perform(
            () =>
              exception
                ? request({
                    activity_id: activity._id,
                    ...values,
                    reason: values.reason!,
                  })
                : update({ activity_id: activity._id, ...values }),
            exception
              ? "Excepción solicitada; el avance espera autorización"
              : "Avance registrado",
          )
        }
      />
    </div>
  );
}

export function DependencyForm({
  model,
  activity,
  activityById,
  frontNameById,
  perform,
  busy,
  onRelated,
}: {
  model: ExecutionProgram;
  activity: Activity;
  activityById: Map<string, Activity>;
  frontNameById: Map<string, string>;
  perform: Perform;
  busy: boolean;
  onRelated: (id: string) => void;
}) {
  const save = useMutation(api.programa_obra.upsertExecutionDependency);
  const remove = useMutation(api.programa_obra.removeExecutionDependency);
  const [predecessor, setPredecessor] = useState("");
  const [kind, setKind] = useState<"FS" | "SS" | "FF">("FS");
  const [days, setDays] = useState("0");
  const [unit, setUnit] = useState<"working" | "natural">("working");
  const [reason, setReason] = useState("");

  const incoming = useMemo(
    () => model.dependencies.filter((d) => d.successor_id === activity._id),
    [activity._id, model.dependencies],
  );
  const outgoing = useMemo(
    () => model.dependencies.filter((d) => d.predecessor_id === activity._id),
    [activity._id, model.dependencies],
  );

  const labelForActivity = (id: string) => {
    const a = activityById.get(id);
    return a
      ? `${a.partida_name} / ${a.name} · ${frontNameById.get(a.front_id) ?? ""}`
      : "Actividad no disponible";
  };

  return (
    <section className="space-y-3 border-t border-border pt-4">
      <h3 className="text-sm font-medium">Dependencias</h3>
      {incoming.length === 0 && (
        <p className="text-xs text-muted-foreground">
          No depende de otras actividades.
        </p>
      )}
      {incoming.map((d) => (
        <div key={d._id} className="border border-border p-3 text-xs">
          <button
            type="button"
            data-viewer-readonly-allow="true"
            className="min-h-9 text-left underline"
            onClick={() => onRelated(d.predecessor_id)}
          >
            {labelForActivity(d.predecessor_id)}
          </button>
          <p>
            {DEPENDENCY_RELATIONS[d.kind]} · Espera {d.lag_days} días{" "}
            {d.lag_unit === "natural" ? "naturales" : "laborables"}
          </p>
          {model.capabilities.plan && (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy || !reason.trim()}
              onClick={() =>
                void perform(
                  () => remove({ dependency_id: d._id, reason }),
                  "Dependencia retirada",
                )
              }
            >
              Retirar con el motivo indicado
            </Button>
          )}
        </div>
      ))}
      {outgoing.length > 0 && (
        <div className="text-xs">
          <p className="font-medium">Libera o condiciona:</p>
          {outgoing.map((d) => (
            <button
              className="block min-h-9 text-left underline"
              key={d._id}
              type="button"
              data-viewer-readonly-allow="true"
              onClick={() => onRelated(d.successor_id)}
            >
              {labelForActivity(d.successor_id)}
            </button>
          ))}
        </div>
      )}
      {model.capabilities.plan && (
        <Field label="Motivo para agregar o retirar dependencia">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      )}
      {model.capabilities.plan && (
        <details>
          <summary className="cursor-pointer text-xs">
            Agregar dependencia
          </summary>
          <div className="mt-3 space-y-3">
            <Choice
              label="Actividad previa"
              value={predecessor}
              onChange={setPredecessor}
            >
              <SelectItem value="__empty__">Seleccionar actividad</SelectItem>
              {model.activities
                .filter((a) => a._id !== activity._id)
                .map((a) => (
                  <SelectItem key={a._id} value={a._id}>
                    {labelForActivity(a._id)}
                  </SelectItem>
                ))}
            </Choice>
            <p className="text-xs">{DEPENDENCY_RELATIONS[kind]}</p>
            <details>
              <summary className="cursor-pointer text-xs text-muted-foreground">
                Opciones avanzadas
              </summary>
              <div className="mt-2 space-y-2">
                <Choice
                  label="Relación"
                  value={kind}
                  onChange={(v) => setKind(v as typeof kind)}
                >
                  {Object.entries(DEPENDENCY_RELATIONS).map(([id, label]) => (
                    <SelectItem key={id} value={id}>
                      {label}
                    </SelectItem>
                  ))}
                </Choice>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Días de espera">
                    <Input
                      type="number"
                      min={0}
                      max={3660}
                      value={days}
                      onChange={(e) => setDays(e.target.value)}
                    />
                  </Field>
                  <Choice
                    label="Tipo de espera"
                    value={unit}
                    onChange={(v) => setUnit(v as typeof unit)}
                  >
                    <SelectItem value="working">Días laborables</SelectItem>
                    <SelectItem value="natural">Días naturales</SelectItem>
                  </Choice>
                </div>
              </div>
            </details>
            <Field label="Motivo del cambio">
              <Input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
            <Button
              variant="outline"
              disabled={busy || !predecessor || !reason.trim()}
              onClick={() =>
                void perform(
                  () =>
                    save({
                      predecessor_id:
                        predecessor as Id<"programa_obra_activities">,
                      successor_id: activity._id,
                      kind,
                      lag_days: Number(days),
                      lag_unit: unit,
                      reason,
                    }),
                  "Dependencia guardada",
                )
              }
            >
              Agregar dependencia
            </Button>
          </div>
        </details>
      )}
    </section>
  );
}

export function RequirementForm({
  model,
  activity,
  userNameById,
  perform,
  busy,
}: {
  model: ExecutionProgram;
  activity: Activity;
  userNameById: Map<string, string>;
  perform: Perform;
  busy: boolean;
}) {
  const save = useMutation(api.programa_obra.upsertExecutionRequirement);
  const resolve = useMutation(api.programa_obra.resolveExecutionRequirement);
  const remove = useMutation(api.programa_obra.removeExecutionRequirement);
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<
    "materials" | "plans" | "permits" | "equipment" | "crew" | "technical"
  >("materials");
  const [stage, setStage] = useState<"start" | "finish">("start");
  const [blocking, setBlocking] = useState(true);
  const [responsible, setResponsible] = useState(activity.responsible_id ?? "");
  const [due, setDue] = useState(model.today);
  const [reason, setReason] = useState("");
  const [evidence, setEvidence] = useState("");
  const [source, setSource] = useState<
    "" | "requisicion" | "rfi" | "plano" | "documento"
  >("");
  const [sourceId, setSourceId] = useState("");
  const [sourcesOpen, setSourcesOpen] = useState(false);

  const requirements = useMemo(
    () => model.requirements.filter((r) => r.activity_id === activity._id),
    [activity._id, model.requirements],
  );

  const sources = useQuery(
    api.programa_obra.getExecutionSources,
    sourcesOpen ? { proyecto: activity.proyecto } : "skip",
  );
  const needCurrentUser =
    requirements.length > 0 &&
    model.capabilities.write &&
    !model.capabilities.accept;
  const currentUser = useQuery(
    api.users.getCurrentUser,
    needCurrentUser ? {} : "skip",
  );

  return (
    <section className="space-y-3 border-t border-border pt-4">
      <h3 className="text-sm font-medium">Requisitos</h3>
      {!requirements.length && (
        <p className="text-xs text-muted-foreground">
          No tiene requisitos adicionales.
        </p>
      )}
      {requirements.map((r) => (
        <div key={r._id} className="space-y-1 border border-border p-3 text-xs">
          <p className="font-medium">
            {r.resolved ? "Resuelto · " : "Pendiente · "}
            {r.description}
          </p>
          <p>
            {(r.responsible_id ? userNameById.get(r.responsible_id) : undefined)} ·{" "}
            {r.due_date} ·{" "}
            {r.blocking
              ? `Bloquea ${r.stage === "start" ? "inicio" : "cierre"}`
              : "Informativo"}
          </p>
          {r.evidence && <p className="break-words">Evidencia: {r.evidence}</p>}
          {r.source_id && (
            <p className="break-all text-muted-foreground">
              {r.source_type}: {r.source_id}
            </p>
          )}
          {model.capabilities.write &&
            (model.capabilities.accept ||
              r.responsible_id === currentUser?._id) && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy || !reason.trim()}
                onClick={() =>
                  void perform(
                    () =>
                      resolve({
                        requirement_id: r._id,
                        resolved: !r.resolved,
                        reason,
                        evidence,
                      }),
                    r.resolved ? "Requisito reabierto" : "Requisito resuelto",
                  )
                }
              >
                {r.resolved ? "Reabrir requisito" : "Confirmar resolución"}
              </Button>
            )}
          {model.capabilities.plan && (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy || !reason.trim()}
              onClick={() =>
                void perform(
                  () => remove({ requirement_id: r._id, reason }),
                  "Requisito retirado con historial",
                )
              }
            >
              Retirar requisito
            </Button>
          )}
        </div>
      ))}
      {model.capabilities.write && (
        <>
          <Field label="Comentario para resolver o reabrir">
            <Input value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <Field label="Evidencia o referencia (opcional)">
            <Input
              value={evidence}
              onChange={(e) => setEvidence(e.target.value)}
            />
          </Field>
        </>
      )}
      {model.capabilities.plan && (
        <details>
          <summary className="cursor-pointer text-xs">
            Agregar requisito
          </summary>
          <div className="mt-3 space-y-3">
            <Field label="Qué falta">
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </Field>
            <Choice
              label="Tipo de requisito"
              value={category}
              onChange={(v) => setCategory(v as typeof category)}
            >
              {Object.entries(REQUIREMENT_CATEGORIES).map(([id, label]) => (
                <SelectItem value={id} key={id}>
                  {label}
                </SelectItem>
              ))}
            </Choice>
            <People
              model={model}
              value={responsible}
              onChange={setResponsible}
            />
            <Field label="Fecha compromiso">
              <Input
                type="date"
                value={due}
                onChange={(e) => setDue(e.target.value)}
              />
            </Field>
            <Choice
              label="Etapa"
              value={stage}
              onChange={(v) => setStage(v as typeof stage)}
            >
              <SelectItem value="start">Antes de iniciar o avanzar</SelectItem>
              <SelectItem value="finish">Antes de terminar</SelectItem>
            </Choice>
            <Check
              label="Bloquea esta etapa"
              checked={blocking}
              onChange={setBlocking}
            />
            <details onToggle={(e) => setSourcesOpen(e.currentTarget.open)}>
              <summary className="cursor-pointer text-xs">
                Vincular un registro existente
              </summary>
              <div className="mt-2 space-y-2">
                <Choice
                  label="Tipo de registro"
                  value={source}
                  onChange={(v) => {
                    setSource(v as typeof source);
                    setSourceId("");
                  }}
                >
                  <SelectItem value="__empty__">Sin vínculo</SelectItem>
                  <SelectItem value="requisicion">Requisición</SelectItem>
                  <SelectItem value="rfi">RFI</SelectItem>
                  <SelectItem value="plano">Plano</SelectItem>
                  <SelectItem value="documento">Documento</SelectItem>
                </Choice>
                <Choice
                  label="Registro existente"
                  value={sourceId}
                  onChange={setSourceId}
                >
                  <SelectItem value="__empty__">
                    Seleccionar registro
                  </SelectItem>
                  {sources
                    ?.filter((r) => r.type === source)
                    .map((r) => (
                      <SelectItem key={r.id} value={r.id}>
                        {r.name}
                      </SelectItem>
                    ))}
                </Choice>
                <p className="text-xs text-muted-foreground">
                  El registro debe pertenecer a este proyecto. Su estado no
                  resuelve el requisito automáticamente.
                </p>
              </div>
            </details>
            <Button
              variant="outline"
              disabled={
                busy ||
                !description.trim() ||
                !responsible ||
                !due ||
                !reason.trim()
              }
              onClick={() =>
                void perform(
                  () =>
                    save({
                      activity_id: activity._id,
                      description,
                      category,
                      stage,
                      blocking,
                      responsible_id: responsible as Id<"users">,
                      due_date: due,
                      source_type: source || undefined,
                      source_id: source ? sourceId : undefined,
                      reason,
                    }),
                  "Requisito agregado",
                ).then((ok) => {
                  if (ok) setDescription("");
                })
              }
            >
              Agregar requisito
            </Button>
          </div>
        </details>
      )}
    </section>
  );
}
