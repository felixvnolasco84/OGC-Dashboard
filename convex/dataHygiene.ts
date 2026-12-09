import { v } from "convex/values";
import { parseProjectDate } from "./reportingUtils";

export const taskEmailDeliveryStatusValidator = v.union(
  v.literal("sending"),
  v.literal("sent"),
  v.literal("failed"),
);

export const planoStatusValidator = v.union(
  v.literal("Vigente"),
  v.literal("Borrador"),
  v.literal("Archivado"),
);

export const planoAnotacionStatusValidator = v.union(
  v.literal("Abierta"),
  v.literal("Resuelta"),
);

export const reportRunStatusValidator = v.union(
  v.literal("queued"),
  v.literal("generating"),
  v.literal("completed"),
  v.literal("partial"),
  v.literal("warning"),
  v.literal("failed"),
);

export const reportArtifactStatusValidator = v.union(
  v.literal("ready"),
  v.literal("warning"),
);

export const reportDeliveryStatusValidator = v.union(
  v.literal("pending"),
  v.literal("sent"),
  v.literal("failed"),
  v.literal("revoked"),
);

export const TASK_STATUSES = [
  "Pendiente",
  "En progreso",
  "Bloqueada",
  "Completada",
  "Cancelada",
] as const;

export const TRANSACTION_STATUSES = ["Pagado", "Por pagar"] as const;

export const REQUISICION_STATUSES = [
  "En proceso",
  "Pagado",
  "Cancelado",
] as const;

export const OGC_MOVEMENT_STATUSES = [
  "activo",
  "anulado",
  "duplicado",
] as const;

const TASK_STATUS_MAP = new Map<string, (typeof TASK_STATUSES)[number]>([
  ["pendiente", "Pendiente"],
  ["en progreso", "En progreso"],
  ["bloqueada", "Bloqueada"],
  ["completada", "Completada"],
  ["cancelada", "Cancelada"],
]);

const TRANSACTION_STATUS_MAP = new Map<string, (typeof TRANSACTION_STATUSES)[number]>([
  ["pagado", "Pagado"],
  ["paid", "Pagado"],
  ["por pagar", "Por pagar"],
  ["pending", "Por pagar"],
]);

const REQUISICION_STATUS_MAP = new Map<string, (typeof REQUISICION_STATUSES)[number]>([
  ["en proceso", "En proceso"],
  ["pagado", "Pagado"],
  ["cancelado", "Cancelado"],
]);

const OGC_MOVEMENT_STATUS_MAP = new Map<string, (typeof OGC_MOVEMENT_STATUSES)[number]>([
  ["activo", "activo"],
  ["anulado", "anulado"],
  ["duplicado", "duplicado"],
]);

function normalizedToken(value: unknown): string {
  return typeof value === "string"
    ? value.trim().replace(/\s+/g, " ").toLocaleLowerCase("es-MX")
    : "";
}

/**
 * Normalize mixed date formats (`DD/MM/YYYY`, `YYYY-MM-DD`, `"DD Mes, YYYY"`)
 * into canonical `YYYY-MM-DD` for lexical `by_fecha` / `by_status_fecha_limite` ordering.
 */
export function normalizeCanonicalIsoDate(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return parseProjectDate(trimmed) ?? undefined;
}

export function normalizeDatePreservingUnknown(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return parseProjectDate(trimmed) ?? trimmed;
}

export function normalizeTaskStatus(value: unknown): (typeof TASK_STATUSES)[number] {
  const mapped = TASK_STATUS_MAP.get(normalizedToken(value));
  if (!mapped) {
    throw new Error(`Estado de tarea inválido: "${String(value ?? "")}"`);
  }
  return mapped;
}

export function normalizeTransactionStatusValue(value: unknown): (typeof TRANSACTION_STATUSES)[number] | null {
  return TRANSACTION_STATUS_MAP.get(normalizedToken(value)) ?? null;
}

export function normalizeRequisicionStatusValue(value: unknown): (typeof REQUISICION_STATUSES)[number] | null {
  return REQUISICION_STATUS_MAP.get(normalizedToken(value)) ?? null;
}

export function normalizeOgcMovementStatusValue(value: unknown): (typeof OGC_MOVEMENT_STATUSES)[number] | null {
  return OGC_MOVEMENT_STATUS_MAP.get(normalizedToken(value)) ?? null;
}
