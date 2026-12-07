import { useCallback, useMemo, useRef, useState } from "react";
import { useMutation } from "convex/react";
import { Settings2 } from "lucide-react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SelectItem } from "@/components/ui/select";
import { PROGRAM_STATUS_LABELS } from "@/lib/programa-obra-rules";
import { ProgramaObraImportHistory } from "./ProgramaObraImportHistory";
import {
  ActionFeedback,
  Choice,
  Field,
  People,
} from "./execution/ExecutionPrimitives";
import {
  useAction,
  type Activity,
  type ExecutionProgram,
} from "./execution/executionUtils";
import {
  ExecutionActivityList,
  type ExecutionScrollHandle,
} from "./execution/ExecutionActivityList";
import { ExecutionGantt } from "./execution/ExecutionGantt";
import { ExecutionApprovals } from "./execution/ExecutionApprovals";
import { ExecutionSettingsSheet } from "./execution/ExecutionSettingsSheet";
import { ExecutionActivitySheet } from "./execution/ExecutionActivitySheet";

export type { ExecutionProgram };

const EVENT_DATE_TIME_FORMATTER = new Intl.DateTimeFormat("es-MX", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Mexico_City",
});

export default function ProgramaObraExecution({
  model,
  proyecto,
  selectedId,
  onSelect,
  onClose,
}: {
  model: ExecutionProgram;
  proyecto: Id<"desarrollos">;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onClose: () => void;
}) {
  const [front, setFront] = useState("all");
  const [person, setPerson] = useState("all");
  const [state, setState] = useState("all");
  const [search, setSearch] = useState("");
  const [settings, setSettings] = useState(false);
  const [gantt, setGantt] = useState(false);
  const [ganttSelectedId, setGanttSelectedId] = useState<string | null>(null);
  const [importHistoryOpen, setImportHistoryOpen] = useState(false);
  const [programHistoryOpen, setProgramHistoryOpen] = useState(false);

  const listHandleRef = useRef<ExecutionScrollHandle>(null);
  const initialize = useMutation(api.programa_obra.initializeExecutionProgram);
  const { perform, busy, error } = useAction();

  const frontNameById = useMemo(
    () => new Map(model.fronts.map((f) => [String(f._id), f.name])),
    [model.fronts],
  );
  const activeFronts = useMemo(
    () => model.fronts.filter((f) => !f.archived),
    [model.fronts],
  );
  const userNameById = useMemo(
    () => new Map(model.users.map((u) => [String(u._id), u.name])),
    [model.users],
  );
  const activityById = useMemo(
    () => new Map<string, Activity>(model.activities.map((a) => [a._id, a])),
    [model.activities],
  );
  const activityNameById = useMemo(
    () => new Map(model.activities.map((a) => [a._id, a.name])),
    [model.activities],
  );

  const selected = selectedId ? activityById.get(selectedId) : undefined;

  const { readyCount, blockedCount } = useMemo(() => {
    let ready = 0;
    let blocked = 0;
    for (const a of model.activities) {
      if (a.status === "ready") ready += 1;
      if (a.blockers.length > 0) blocked += 1;
    }
    return { readyCount: ready, blockedCount: blocked };
  }, [model.activities]);

  const rows = useMemo(() => {
    const query = search.toLocaleLowerCase("es");
    return model.activities.filter((a) => {
      if (front !== "all" && a.front_id !== front) return false;
      if (person !== "all" && a.responsible_id !== person) return false;
      if (state !== "all") {
        if (state === "blocked") {
          if (a.blockers.length === 0) return false;
        } else if (state === "delayed") {
          if (!a.delayed) return false;
        } else if (a.status !== state) {
          return false;
        }
      }
      if (!query) return true;
      const frontName = frontNameById.get(a.front_id) ?? "General";
      return `${a.name} ${a.partida_name} ${frontName}`
        .toLocaleLowerCase("es")
        .includes(query);
    });
  }, [front, frontNameById, model.activities, person, search, state]);

  const closeActivity = useCallback(() => {
    const id = selectedId;
    onSelect(null);
    if (!id) return;
    listHandleRef.current?.scrollToActivity(id);
    requestAnimationFrame(() => {
      const btn = document.querySelector<HTMLButtonElement>(
        `[data-activity-id="${id}"]`,
      );
      if (btn) {
        btn.focus();
      } else {
        requestAnimationFrame(() =>
          document
            .querySelector<HTMLButtonElement>(`[data-activity-id="${id}"]`)
            ?.focus(),
        );
      }
    });
  }, [onSelect, selectedId]);

  const showRelated = useCallback(
    (id: string) => {
      setFront("all");
      setPerson("all");
      setState("all");
      setSearch("");
      onSelect(id);
    },
    [onSelect],
  );

  const clearFilters = useCallback(() => {
    setFront("all");
    setPerson("all");
    setState("all");
    setSearch("");
  }, []);

  const hasActiveFilters = Boolean(
    search || front !== "all" || person !== "all" || state !== "all",
  );

  return (
    <section
      className="space-y-4 px-4 py-4 sm:px-6 lg:px-8"
      aria-label="Actividades por frente"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-base font-medium">
          Actividades por frente
        </h2>
        <Button
          size="sm"
          variant="outline"
          data-viewer-readonly-allow="true"
          onClick={() => setImportHistoryOpen(true)}
        >
          Historial de cargas
        </Button>
        {gantt && ganttSelectedId && (
          <Button
            size="sm"
            variant="outline"
            data-viewer-readonly-allow="true"
            onClick={() => onSelect(ganttSelectedId)}
          >
            Abrir detalle seleccionado
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          data-viewer-readonly-allow="true"
          onClick={() => setGantt(!gantt)}
        >
          {gantt ? "Ver lista" : "Ver Gantt"}
        </Button>
        {model.capabilities.plan && (
          <Button size="sm" variant="outline" onClick={() => setSettings(true)}>
            <Settings2 className="h-4 w-4" />
            Configurar
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          data-viewer-readonly-allow="true"
          onClick={onClose}
        >
          Volver al programa
        </Button>
      </div>
      <ActionFeedback busy={busy} error={error} />
      {!model.config ? (
        <div className="max-w-xl space-y-3 border border-border p-4">
          <p className="text-sm">
            Prepara actividades a partir de tus familias. El avance y su
            historial se conservan; podrás asignar responsables, frentes y
            requisitos antes de activar las reglas.
          </p>
          {model.capabilities.plan && (
            <Button
              disabled={busy}
              onClick={() =>
                void perform(
                  () => initialize({ proyecto }),
                  "Actividades preparadas",
                )
              }
            >
              Preparar actividades
            </Button>
          )}
        </div>
      ) : (
        <>
          {!model.config.enabled && (
            <p className="border border-warning-border bg-warning-muted p-3 text-sm text-warning">
              En preparación. Revisa responsables y relaciones; activa las
              reglas en Configurar cuando el programa esté listo.
            </p>
          )}
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
            <span>
              Avance{" "}
              <strong>{model.summaries.overall.progress.toFixed(1)} %</strong>
              {model.summaries.overall.provisional && " · Provisional"}
            </span>
            <button
              type="button"
              data-viewer-readonly-allow="true"
              className="underline underline-offset-4"
              onClick={() => setState("ready")}
            >
              {readyCount} listas para iniciar
            </button>
            <button
              type="button"
              data-viewer-readonly-allow="true"
              className="underline underline-offset-4"
              onClick={() => setState("blocked")}
            >
              {blockedCount} con pendientes
            </button>
            <span>
              Previsto estimado {model.summaries.overall.planned.toFixed(1)} %
            </span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Buscar actividad">
              <Input
                data-viewer-readonly-allow="true"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Partida, actividad o frente"
              />
            </Field>
            <Choice label="Frente" value={front} onChange={setFront}>
              <SelectItem value="all">Todos los frentes</SelectItem>
              {activeFronts.map((f) => (
                <SelectItem value={f._id} key={f._id}>
                  {f.name}
                </SelectItem>
              ))}
            </Choice>
            <People
              model={model}
              value={person === "all" ? "" : person}
              onChange={(v) => setPerson(v || "all")}
              label="Filtrar por responsable"
            />
            <Choice label="Estado" value={state} onChange={setState}>
              <SelectItem value="all">Todos los estados</SelectItem>
              <SelectItem value="blocked">Con pendientes</SelectItem>
              <SelectItem value="delayed">Con retraso</SelectItem>
              {Object.entries(PROGRAM_STATUS_LABELS).map(([id, label]) => (
                <SelectItem value={id} key={id}>
                  {label}
                </SelectItem>
              ))}
            </Choice>
          </div>
          {hasActiveFilters && (
            <Button
              size="sm"
              variant="ghost"
              data-viewer-readonly-allow="true"
              onClick={clearFilters}
            >
              Limpiar filtros
            </Button>
          )}
          {!rows.length && (
            <p className="py-8 text-sm text-muted-foreground">
              No hay actividades con estos filtros.
            </p>
          )}
          {gantt ? (
            <ExecutionGantt
              ref={listHandleRef}
              rows={rows}
              model={model}
              frontNameById={frontNameById}
              selectedId={ganttSelectedId}
              onSelect={setGanttSelectedId}
            />
          ) : (
            <ExecutionActivityList
              ref={listHandleRef}
              rows={rows}
              frontNameById={frontNameById}
              userNameById={userNameById}
              onSelect={onSelect}
            />
          )}
          <ExecutionApprovals
            model={model}
            activityNameById={activityNameById}
            perform={perform}
            busy={busy}
            onSelect={showRelated}
          />
          <details
            onToggle={(e) => setProgramHistoryOpen(e.currentTarget.open)}
            className="border-t border-border pt-3"
          >
            <summary className="cursor-pointer text-sm">
              Historial del programa
            </summary>
            {programHistoryOpen && (
              <div className="mt-3 space-y-2">
                {model.events.map((e) => (
                  <div
                    key={e._id}
                    className="border-b border-border py-2 text-xs"
                  >
                    <p>{e.reason}</p>
                    <p className="text-muted-foreground">
                      {e.actor_name} ·{" "}
                      {EVENT_DATE_TIME_FORMATTER.format(e.created_at)}
                      {e.execution_date && ` · Ejecución ${e.execution_date}`}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </details>
        </>
      )}
      {importHistoryOpen && (
        <ProgramaObraImportHistory
          proyecto={proyecto}
          onClose={() => setImportHistoryOpen(false)}
        />
      )}
      {settings && (
        <ExecutionSettingsSheet
          model={model}
          proyecto={proyecto}
          onClose={() => setSettings(false)}
        />
      )}
      {selected && (
        <ExecutionActivitySheet
          key={selected._id}
          model={model}
          activity={selected}
          activityById={activityById}
          frontNameById={frontNameById}
          userNameById={userNameById}
          onClose={closeActivity}
          onRelated={showRelated}
        />
      )}
    </section>
  );
}
