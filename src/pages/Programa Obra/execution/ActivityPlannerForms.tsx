import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SelectItem } from "@/components/ui/select";
import type { ProgramDateEdit } from "@/lib/programa-obra-rules";
import { Check, Choice, Field, People } from "./ExecutionPrimitives";
import type { Activity, ExecutionProgram, Perform } from "./executionUtils";

export function ActivityConfiguration({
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
  const [front, setFront] = useState(String(activity.front_id));
  const save = useMutation(api.programa_obra.configureExecutionActivity);
  const [name, setName] = useState(activity.name);
  const [responsible, setResponsible] = useState(activity.responsible_id ?? "");
  const [review, setReview] = useState(activity.requires_review);
  const [mandatory, setMandatory] = useState(activity.mandatory);
  const [reason, setReason] = useState("");
  const [actualStart, setActualStart] = useState(activity.actual_start ?? "");
  const [actualFinish, setActualFinish] = useState(
    activity.actual_finish ?? "",
  );
  const [start, setStart] = useState(activity.current_start ?? "");
  const [finish, setFinish] = useState(activity.current_finish ?? "");

  return (
    <div className="mt-3 space-y-3">
      <Field label="Nombre">
        <Input value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Choice label="Frente de ejecución" value={front} onChange={setFront}>
        {model.fronts
          .filter((f) => !f.archived)
          .map((f) => (
            <SelectItem key={f._id} value={f._id}>
              {f.name}
            </SelectItem>
          ))}
      </Choice>
      <People model={model} value={responsible} onChange={setResponsible} />
      <Check
        label="Requiere revisión técnica al terminar"
        checked={review}
        onChange={setReview}
      />
      <Check
        label="Obligatoria para terminar la familia"
        checked={mandatory}
        onChange={setMandatory}
      />
      <details>
        <summary className="cursor-pointer text-xs">
          Fechas reales e históricas
        </summary>
        <div className="mt-3 space-y-3">
          <p className="text-xs text-muted-foreground">
            Completa fechas desconocidas con información comprobada. No se
            deducen de cuándo capturaste el avance.
          </p>
          <Field label="Inicio real">
            <Input
              type="date"
              max={model.today}
              value={actualStart}
              onChange={(e) => setActualStart(e.target.value)}
            />
          </Field>
          <Field label="Terminación real · solo al 100 %">
            <Input
              type="date"
              max={model.today}
              value={actualFinish}
              onChange={(e) => setActualFinish(e.target.value)}
            />
          </Field>
          {(!model.config?.enabled || activity.dates_need_review) && (
            <>
              <p className="text-xs text-warning">
                Revisa el tiempo extra histórico e indica el rango vigente
                completo.
              </p>
              <Field label="Inicio vigente">
                <Input
                  type="date"
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                />
              </Field>
              <Field label="Fin vigente">
                <Input
                  type="date"
                  value={finish}
                  onChange={(e) => setFinish(e.target.value)}
                />
              </Field>
            </>
          )}
        </div>
      </details>
      <Field label="Motivo del cambio">
        <Input value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <Button
        variant="outline"
        disabled={busy || !name.trim() || !responsible || !reason.trim()}
        onClick={() =>
          void perform(
            () =>
              save({
                activity_id: activity._id,
                name,
                front_id: front as Id<"programa_obra_fronts">,
                responsible_id: responsible as Id<"users">,
                requires_review: review,
                mandatory,
                reason,
                actual_start: actualStart || undefined,
                actual_finish: actualFinish || undefined,
                ...(!model.config?.enabled || activity.dates_need_review
                  ? {
                      current_start: start || undefined,
                      current_finish: finish || undefined,
                    }
                  : {}),
              }),
            "Actividad configurada",
          )
        }
      >
        Guardar actividad
      </Button>
    </div>
  );
}

export function SplitForm({
  model,
  activity,
  perform,
  busy,
  onClose,
}: {
  model: ExecutionProgram;
  activity: Activity;
  perform: Perform;
  busy: boolean;
  onClose: () => void;
}) {
  const split = useMutation(api.programa_obra.splitExecutionActivity);
  const [rows, setRows] = useState([
    {
      front_id: "",
      share: "50",
      progress: String(activity.progress),
      responsible_id: activity.responsible_id ?? "",
    },
    {
      front_id: "",
      share: "50",
      progress: String(activity.progress),
      responsible_id: activity.responsible_id ?? "",
    },
  ]);
  const [reason, setReason] = useState("");

  const edit = (
    index: number,
    key: keyof (typeof rows)[number],
    value: string,
  ) => setRows(rows.map((r, i) => (i === index ? { ...r, [key]: value } : r)));

  return (
    <div className="mt-3 space-y-3">
      <p className="text-xs text-muted-foreground">
        La distribución debe sumar 100 % y conservar el avance total de{" "}
        {activity.progress.toFixed(1)} %. Cada frente tendrá su propio avance e
        historial.
      </p>
      {rows.map((r, index) => (
        <div key={index} className="space-y-2 border border-border p-3">
          <Choice
            label={`Frente ${index + 1}`}
            value={r.front_id}
            onChange={(v) => edit(index, "front_id", v)}
          >
            <SelectItem value="__empty__">Seleccionar frente</SelectItem>
            {model.fronts
              .filter((f) => !f.archived)
              .map((f) => (
                <SelectItem value={f._id} key={f._id}>
                  {f.name}
                </SelectItem>
              ))}
          </Choice>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Participación (%)">
              <Input
                type="number"
                min={0}
                max={100}
                step="any"
                value={r.share}
                onChange={(e) => edit(index, "share", e.target.value)}
              />
            </Field>
            <Field label="Avance de este frente (%)">
              <Input
                type="number"
                min={0}
                max={100}
                step="any"
                value={r.progress}
                onChange={(e) => edit(index, "progress", e.target.value)}
              />
            </Field>
          </div>
          <People
            model={model}
            value={r.responsible_id}
            onChange={(v) => edit(index, "responsible_id", v)}
          />
        </div>
      ))}
      <Button
        size="sm"
        variant="ghost"
        onClick={() =>
          setRows([
            ...rows,
            {
              front_id: "",
              share: "0",
              progress: String(activity.progress),
              responsible_id: activity.responsible_id ?? "",
            },
          ])
        }
      >
        Agregar otro frente
      </Button>
      <Field label="Motivo de la división">
        <Input value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <Button
        variant="outline"
        disabled={
          busy ||
          !reason.trim() ||
          rows.some((r) => !r.front_id || !r.responsible_id)
        }
        onClick={() =>
          void perform(
            () =>
              split({
                activity_id: activity._id,
                reason,
                fronts: rows.map((r) => ({
                  front_id: r.front_id as Id<"programa_obra_fronts">,
                  share: Number(r.share),
                  progress: Number(r.progress),
                  responsible_id: r.responsible_id as Id<"users">,
                })),
              }),
            "Actividad dividida por frentes",
          ).then((ok) => {
            if (ok) onClose();
          })
        }
      >
        Dividir actividad
      </Button>
    </div>
  );
}

export function RescheduleForm({
  activity,
  activityById,
  perform,
  busy,
}: {
  activity: Activity;
  activityById: Map<string, Activity>;
  perform: Perform;
  busy: boolean;
}) {
  const [start, setStart] = useState(activity.current_start ?? "");
  const [finish, setFinish] = useState(
    activity.forecast_finish ?? activity.current_finish ?? "",
  );
  const [forecasts, setForecasts] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [edits, setEdits] = useState<ProgramDateEdit[] | null>(null);

  const proposal = useQuery(
    api.programa_obra.previewExecutionReschedule,
    edits
      ? {
          proyecto: activity.proyecto,
          edits: edits.map((e) => ({
            ...e,
            activity_id: e.activity_id as Id<"programa_obra_activities">,
          })),
        }
      : "skip",
  );
  const apply = useMutation(api.programa_obra.applyExecutionReschedule);

  const calculate = () => {
    const root: ProgramDateEdit =
      activity.progress > 0 || activity.actual_start
        ? { activity_id: activity._id, forecast_finish: finish }
        : { activity_id: activity._id, start, finish };
    setEdits([
      root,
      ...Object.entries(forecasts)
        .filter(([id, date]) => id !== activity._id && date)
        .map(([id, date]) => ({ activity_id: id, forecast_finish: date })),
    ]);
  };

  return (
    <div className="mt-3 space-y-3">
      <p className="text-xs text-muted-foreground">
        Se conserva el programa aprobado. Las sucesoras se moverán únicamente
        tras revisar y aplicar esta propuesta.
      </p>
      {activity.progress === 0 && !activity.actual_start && (
        <Field label="Nuevo inicio">
          <Input
            type="date"
            value={start}
            onChange={(e) => {
              setStart(e.target.value);
              setEdits(null);
            }}
          />
        </Field>
      )}
      <Field
        label={
          activity.progress > 0 || activity.actual_start
            ? "Terminación prevista del trabajo en ejecución"
            : "Nueva terminación"
        }
      >
        <Input
          type="date"
          value={finish}
          onChange={(e) => {
            setFinish(e.target.value);
            setEdits(null);
          }}
        />
      </Field>
      <Button
        variant="outline"
        disabled={
          busy ||
          !finish ||
          (!activity.actual_start && activity.progress === 0 && !start)
        }
        onClick={calculate}
      >
        Calcular impacto
      </Button>
      {edits && !proposal && (
        <p role="status" className="text-xs">
          Calculando…
        </p>
      )}
      {proposal && (
        <>
          <p className="text-xs">
            Fin del proyecto: {proposal.oldFinish} → {proposal.newFinish}
          </p>
          {proposal.problems.map((p, index) => {
            const problemActivity = activityById.get(p.activity_id);
            return (
              <div
                key={`${p.activity_id}-${index}`}
                className="border border-warning-border bg-warning-muted p-3 text-xs"
              >
                <p>
                  {problemActivity?.name}: {p.message}
                </p>
                {problemActivity?.progress && p.activity_id !== activity._id ? (
                  <Field label="Indica su terminación prevista">
                    <Input
                      type="date"
                      value={forecasts[p.activity_id] ?? ""}
                      onChange={(e) =>
                        setForecasts({
                          ...forecasts,
                          [p.activity_id]: e.target.value,
                        })
                      }
                    />
                  </Field>
                ) : null}
              </div>
            );
          })}
          <div className="space-y-2">
            {proposal.changes.map((c) => (
              <div
                key={c.activity_id}
                className="border border-border p-3 text-xs"
              >
                <p className="font-medium">{c.name}</p>
                <p>
                  {c.old_start} → {c.start}
                </p>
                <p>
                  {c.old_finish} → {c.finish}
                </p>
              </div>
            ))}
          </div>
          <Field label="Motivo de la reprogramación">
            <Input value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <Button
            disabled={
              busy ||
              !!proposal.problems.length ||
              !proposal.changes.length ||
              !reason.trim()
            }
            onClick={() =>
              void perform(
                () =>
                  apply({
                    proyecto: activity.proyecto,
                    edits: edits!.map((e) => ({
                      ...e,
                      activity_id:
                        e.activity_id as Id<"programa_obra_activities">,
                    })),
                    version: proposal.version,
                    reason,
                  }),
                "Reprogramación aplicada",
              ).then((ok) => {
                if (ok) setEdits(null);
              })
            }
          >
            Aprobar y aplicar nuevas fechas
          </Button>
        </>
      )}
    </div>
  );
}
