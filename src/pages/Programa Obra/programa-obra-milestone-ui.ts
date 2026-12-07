import type { ProgramaMilestoneKind, ProgramaMilestoneStatus } from "./programa-obra-types";

const KIND_LABELS: Record<ProgramaMilestoneKind, string> = {
  anticipo: "Anticipo",
  suministro: "Suministro",
  finiquito: "Finiquito",
};

const STATUS_LABELS: Record<ProgramaMilestoneStatus, string> = {
  scheduled: "Programado",
  upcoming: "Próximo",
  due_today: "Vence hoy",
  overdue: "Vencido",
  review_required: "Requiere revisión",
  partial: "Parcial",
  completed: "Completado",
  missing_evidence: "Evidencia faltante",
};

export function getMilestoneLabel(kind: ProgramaMilestoneKind) {
  return KIND_LABELS[kind];
}

export function getMilestoneStatusLabel(status: ProgramaMilestoneStatus) {
  return STATUS_LABELS[status];
}

export function getMilestoneStatusClasses(status: ProgramaMilestoneStatus) {
  if (status === "completed") return "border-success-border bg-success-muted text-success";
  if (status === "upcoming" || status === "scheduled") return "border-info-border bg-info-muted text-info";
  if (status === "review_required") return "border-warning-border bg-warning-muted text-warning";
  if (status === "partial") return "border-warning-border bg-warning-muted text-warning";
  return "border-danger-border bg-danger-muted text-danger";
}
