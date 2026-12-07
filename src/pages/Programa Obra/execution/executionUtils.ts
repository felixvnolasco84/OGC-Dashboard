import { useCallback, useState } from "react";
import type { FunctionReturnType } from "convex/server";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";

export type ExecutionProgram = FunctionReturnType<
  typeof api.programa_obra.getExecutionProgram
>;
export type Activity = ExecutionProgram["activities"][number];
export type Perform = (
  action: () => Promise<unknown>,
  message?: string,
) => Promise<boolean>;

export const selectClass =
  "flex min-h-11 min-w-0 w-full border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const perform: Perform = useCallback(async (action, message) => {
    setBusy(true);
    setError("");
    try {
      await action();
      if (message) toast.success(message);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar.");
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  return { busy, error, perform };
}
