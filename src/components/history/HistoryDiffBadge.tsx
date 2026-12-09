import { ArrowRight } from "lucide-react";
import type { TimelineDiffChange } from "./historyTypes";

function DiffValueText({ value }: { value: string }) {
  if (value.length <= 140) {
    return <span className="break-words text-foreground">{value}</span>;
  }
  return (
    <details>
      <summary className="cursor-pointer text-muted-foreground">Ver contenido</summary>
      <p className="mt-2 whitespace-pre-wrap break-words text-foreground">{value}</p>
    </details>
  );
}

export function HistoryDiffBadge({ change }: { change: TimelineDiffChange }) {
  const label = change.fieldLabel || change.field.replace(/_/g, " ");
  const hasOld = change.oldValue !== undefined && change.oldValue !== "";
  const hasNew = change.newValue !== undefined && change.newValue !== "";

  return (
    <div className="border border-border bg-card p-2.5 text-xs">
      <p className="mb-1.5 font-medium text-muted-foreground">{label}</p>
      {hasOld && hasNew ? (
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_16px_minmax(0,1fr)] sm:items-start">
          <div className="border border-border bg-background px-2.5 py-1.5">
            <span className="mb-0.5 block text-2xs uppercase tracking-wide text-subtle-foreground">
              Antes
            </span>
            <DiffValueText value={change.oldValue!} />
          </div>
          <ArrowRight
            className="hidden h-4 w-4 text-subtle-foreground sm:mt-4 sm:block"
            aria-hidden="true"
          />
          <div className="border border-border bg-background px-2.5 py-1.5">
            <span className="mb-0.5 block text-2xs uppercase tracking-wide text-subtle-foreground">
              Después
            </span>
            <DiffValueText value={change.newValue!} />
          </div>
        </div>
      ) : hasNew ? (
        <div className="border border-border bg-background px-2.5 py-1.5">
          <span className="mb-0.5 block text-2xs uppercase tracking-wide text-subtle-foreground">
            Valor registrado
          </span>
          <DiffValueText value={change.newValue!} />
        </div>
      ) : hasOld ? (
        <div className="border border-border bg-background px-2.5 py-1.5">
          <span className="mb-0.5 block text-2xs uppercase tracking-wide text-subtle-foreground">
            Valor anterior
          </span>
          <DiffValueText value={change.oldValue!} />
        </div>
      ) : null}
    </div>
  );
}
