import { memo, useMemo, useState } from "react";
import { useMutation } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { ProgramaObraImportHistory } from "../ProgramaObraImportHistory";
import { ActionFeedback, Check, Field } from "./ExecutionPrimitives";
import {
  safeJsonParse,
  selectClass,
  useAction,
  type ExecutionProgram,
} from "./executionUtils";

const WEEKDAY_LABELS = [
  "Domingo",
  "Lunes",
  "Martes",
  "Miércoles",
  "Jueves",
  "Viernes",
  "Sábado",
];

type RevisionSnapshot = {
  activities?: {
    name: string;
    current_start?: string;
    current_finish?: string;
    progress: number;
    share: number;
  }[];
  rows?: {
    partida: string;
    familia?: string;
    fecha_inicio?: string;
    fecha_fin?: string;
    peso?: number;
  }[];
  changes?: {
    name: string;
    old_start?: string;
    old_finish?: string;
    start: string;
    finish: string;
  }[];
  proposal?: { changes: { name: string; start: string; finish: string }[] };
};

const RevisionDetails = memo(function RevisionDetails({
  snapshot,
}: {
  snapshot: string;
}) {
  const data = useMemo(
    () => safeJsonParse<RevisionSnapshot>(snapshot, {}),
    [snapshot],
  );
  return (
    <div className="mt-2 space-y-2">
      {data.activities?.map((a, i) => (
        <p key={i}>
          {a.name}: {a.current_start ?? "Sin inicio"} →{" "}
          {a.current_finish ?? "Sin fin"} · {a.progress} % · Participación{" "}
          {a.share} %
        </p>
      ))}
      {data.rows?.map((r, i) => (
        <p key={i}>
          {r.partida}
          {r.familia && ` / ${r.familia}`}: {r.fecha_inicio ?? "Sin inicio"} →{" "}
          {r.fecha_fin ?? "Sin fin"} · Peso {r.peso ?? "Sin definir"}
        </p>
      ))}
      {data.changes?.map((c, i) => (
        <p key={i}>
          {c.name}: {c.old_start ?? "Sin inicio"} / {c.old_finish ?? "Sin fin"}{" "}
          → {c.start} / {c.finish}
        </p>
      ))}
      {data.proposal?.changes.map((c, i) => (
        <p key={i}>
          {c.name}: {c.start} → {c.finish}
        </p>
      ))}
    </div>
  );
});

function PermissionRow({
  permission,
  proyecto,
  user,
}: {
  permission?: ExecutionProgram["permissions"][number];
  proyecto: Id<"desarrollos">;
  user: ExecutionProgram["users"][number];
}) {
  const [plan, setPlan] = useState(permission?.plan ?? false);
  const [accept, setAccept] = useState(permission?.accept ?? false);
  const [exceptions, setExceptions] = useState(permission?.exceptions ?? false);
  const save = useMutation(api.programa_obra.setExecutionPermission);
  const { perform, busy, error } = useAction();

  return (
    <div className="border border-border p-3">
      <p className="text-sm font-medium">{user.name}</p>
      <div className="flex flex-wrap gap-3">
        <Check label="Planificar" checked={plan} onChange={setPlan} />
        <Check label="Aceptar cierres" checked={accept} onChange={setAccept} />
        <Check
          label="Autorizar excepciones"
          checked={exceptions}
          onChange={setExceptions}
        />
      </div>
      <Button
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={() =>
          void perform(
            () =>
              save({ proyecto, user_id: user._id, plan, accept, exceptions }),
            "Autorizaciones guardadas",
          )
        }
      >
        Guardar autorizaciones
      </Button>
      <ActionFeedback busy={busy} error={error} />
    </div>
  );
}

export function ExecutionSettingsSheet({
  model,
  proyecto,
  onClose,
}: {
  model: ExecutionProgram;
  proyecto: Id<"desarrollos">;
  onClose: () => void;
}) {
  const configure = useMutation(api.programa_obra.configureExecutionProgram);
  const createFront = useMutation(api.programa_obra.createExecutionFront);
  const initialize = useMutation(api.programa_obra.initializeExecutionProgram);
  const [importAttempt, setImportAttempt] = useState<
    Id<"programa_obra_import_attempts"> | null
  >(null);
  const [weekdays, setWeekdays] = useState(model.calendar.weekdays);
  const [holidays, setHolidays] = useState(model.calendar.holidays.join("\n"));
  const [enabled, setEnabled] = useState(model.config?.enabled ?? false);
  const [reason, setReason] = useState("");
  const [frontName, setFrontName] = useState("");
  const [revisionsOpen, setRevisionsOpen] = useState(false);
  const { perform, busy, error } = useAction();

  const permissionByUserId = useMemo(
    () => new Map(model.permissions.map((p) => [p.user_id, p])),
    [model.permissions],
  );

  const activeFrontNames = useMemo(
    () =>
      model.fronts
        .filter((f) => !f.archived)
        .map((f) => f.name)
        .join(" · "),
    [model.fronts],
  );

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>Configurar el programa</SheetTitle>
          <SheetDescription>
            Prepara responsables y relaciones antes de activar los bloqueos.
          </SheetDescription>
        </SheetHeader>
        <div className="mt-5 space-y-5">
          <ActionFeedback busy={busy} error={error} />
          {!model.config ? (
            <Button
              disabled={busy}
              onClick={() => void perform(() => initialize({ proyecto }))}
            >
              Preparar actividades
            </Button>
          ) : (
            <>
              <section className="space-y-3">
                <h3 className="text-sm font-medium">Calendario laboral</h3>
                <div className="grid grid-cols-2">
                  {WEEKDAY_LABELS.map((label, index) => (
                    <Check
                      key={label}
                      label={label}
                      checked={weekdays.includes(index)}
                      onChange={(v) =>
                        setWeekdays(
                          v
                            ? [...weekdays, index]
                            : weekdays.filter((d) => d !== index),
                        )
                      }
                    />
                  ))}
                </div>
                <Field label="Días inhábiles · una fecha YYYY-MM-DD por línea">
                  <textarea
                    className={selectClass}
                    value={holidays}
                    onChange={(e) => setHolidays(e.target.value)}
                    rows={3}
                  />
                </Field>
                <Check
                  label="Activar dependencias y requisitos"
                  checked={enabled}
                  onChange={setEnabled}
                  disabled={model.config.enabled && !model.capabilities.admin}
                />
                <Field label="Motivo del cambio">
                  <Input
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </Field>
                <Button
                  disabled={busy || !reason.trim()}
                  onClick={() =>
                    void perform(
                      () =>
                        configure({
                          proyecto,
                          weekdays: [...weekdays].sort(),
                          holidays: holidays.split(/\s+/).filter(Boolean),
                          enabled,
                          reason,
                          version: model.config!.version,
                        }),
                      "Configuración guardada",
                    )
                  }
                >
                  Guardar configuración
                </Button>
              </section>
              <section className="space-y-3 border-t border-border pt-4">
                <h3 className="text-sm font-medium">Frentes</h3>
                <p className="text-xs text-muted-foreground">
                  {activeFrontNames}
                </p>
                <Field label="Nuevo frente">
                  <Input
                    placeholder="Piso 2, Zona norte…"
                    value={frontName}
                    onChange={(e) => setFrontName(e.target.value)}
                  />
                </Field>
                <Button
                  variant="outline"
                  disabled={busy || !frontName.trim()}
                  onClick={() =>
                    void perform(
                      () => createFront({ proyecto, name: frontName }),
                      "Frente creado",
                    ).then((ok) => {
                      if (ok) setFrontName("");
                    })
                  }
                >
                  Agregar frente
                </Button>
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() =>
                    void perform(
                      () => initialize({ proyecto }),
                      "Familias nuevas incorporadas",
                    )
                  }
                >
                  Incorporar familias pendientes
                </Button>
              </section>
              {model.capabilities.admin && (
                <section className="space-y-3 border-t border-border pt-4">
                  <h3 className="text-sm font-medium">
                    Autorizaciones por proyecto
                  </h3>
                  {model.users.map((u) => (
                    <PermissionRow
                      key={`${u._id}-${model.config?.version}`}
                      permission={permissionByUserId.get(u._id)}
                      proyecto={proyecto}
                      user={u}
                    />
                  ))}
                </section>
              )}
            </>
          )}
          <details
            onToggle={(e) => setRevisionsOpen(e.currentTarget.open)}
            className="border-t border-border pt-4"
          >
            <summary className="cursor-pointer text-sm">
              Programa aprobado y revisiones
            </summary>
            {revisionsOpen &&
              model.revisions.map((r) => (
                <div
                  className="mt-3 border-b border-border pb-3 text-xs"
                  key={r._id}
                >
                  <p>
                    {r.kind === "baseline"
                      ? "Programa aprobado"
                      : r.kind === "import"
                        ? "Importación"
                        : "Reprogramación"}{" "}
                    · {r.reason}
                  </p>
                  {r.kind === "import" &&
                    (r.import_attempt_id ? (
                      <Button
                        size="sm"
                        variant="link"
                        data-viewer-readonly-allow="true"
                        onClick={() => setImportAttempt(r.import_attempt_id!)}
                      >
                        Ver carga y original
                      </Button>
                    ) : (
                      <p className="mt-2 text-muted-foreground">
                        Archivo original no disponible · Revisión anterior al
                        respaldo
                      </p>
                    ))}
                  {!(r.kind === "import" && r.import_attempt_id) && (
                    <details>
                      <summary className="mt-1 cursor-pointer text-muted-foreground">
                        Ver datos de la revisión
                      </summary>
                      <RevisionDetails snapshot={r.snapshot_json} />
                    </details>
                  )}
                </div>
              ))}
          </details>
          {importAttempt && (
            <ProgramaObraImportHistory
              proyecto={proyecto}
              initialAttemptId={importAttempt}
              onClose={() => setImportAttempt(null)}
            />
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
