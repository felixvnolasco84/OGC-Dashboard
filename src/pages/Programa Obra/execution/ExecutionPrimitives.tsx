import type { ReactNode } from "react";
import { Loader2 } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ExecutionProgram } from "./executionUtils";

export function ActionFeedback({
  busy,
  error,
}: {
  busy: boolean;
  error: string;
}) {
  return (
    <>
      {busy && (
        <p className="flex items-center gap-2 text-xs" role="status">
          <Loader2 className="h-4 w-4 animate-spin" />
          Guardando…
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="border border-danger-border bg-danger-muted p-3 text-sm text-danger"
        >
          {error}
        </p>
      )}
    </>
  );
}

export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="block min-w-0 space-y-1.5 text-xs text-muted-foreground">
      <span>{label}</span>
      {children}
    </label>
  );
}

export function Choice({
  label,
  value,
  onChange,
  children,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <Field label={label}>
      <Select
        value={value || "__empty__"}
        onValueChange={(selected) =>
          onChange(selected === "__empty__" ? "" : selected)
        }
        disabled={disabled}
      >
        <SelectTrigger
          aria-label={label}
          data-viewer-readonly-allow="true"
          className="min-h-11 min-w-0 bg-background"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent
          data-viewer-readonly-allow="true"
          className="max-w-[calc(100vw-2rem)]"
        >
          {children}
        </SelectContent>
      </Select>
    </Field>
  );
}

export function Check({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="flex min-h-11 items-center gap-2 text-sm">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4"
      />
      {label}
    </label>
  );
}

export function People({
  model,
  value,
  onChange,
  label = "Responsable",
  disabled,
}: {
  model: ExecutionProgram;
  value: string;
  onChange: (v: string) => void;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <Choice label={label} value={value} onChange={onChange} disabled={disabled}>
      <SelectItem value="__empty__">Seleccionar responsable</SelectItem>
      {model.users.map((u) => (
        <SelectItem key={u._id} value={u._id}>
          {u.name}
        </SelectItem>
      ))}
    </Choice>
  );
}
