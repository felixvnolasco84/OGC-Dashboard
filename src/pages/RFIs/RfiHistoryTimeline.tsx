import type { Id } from "../../../convex/_generated/dataModel";
import {
  Clock3,
  FilePlus2,
  MessageSquareText,
  Paperclip,
  RefreshCw,
} from "lucide-react";
import { EntityHistoryTimeline } from "@/components/history/EntityHistoryTimeline";
import type { TimelineActionTone, TimelineHistoryItem } from "@/components/history/historyTypes";
import {
  formatRfiDate,
  IMPACT_OPTIONS,
  RFI_STATUS,
  type RfiDisplayStatus,
} from "./rfiUi";

type HistoryAttachment = {
  _id: Id<"rfi_attachments">;
  nombre: string;
  size: number;
  url: string | null;
};

export type RfiHistoryEntry = {
  _id: Id<"rfi_history">;
  action: string;
  field_changed?: string;
  old_value?: string;
  new_value?: string;
  actor_id: Id<"users">;
  actor_name: string;
  created_at: number;
  attachments?: HistoryAttachment[];
};

const FIELD_LABELS: Record<string, string> = {
  subject: "el asunto",
  background: "los antecedentes",
  question: "la pregunta",
  received_from_id: "quién envió la solicitud",
  rfi_manager_id: "el responsable de la RFI",
  assignee_ids: "las personas asignadas",
  required_assignee_ids: "las respuestas obligatorias",
  distribution_user_ids: "la lista de distribución",
  due_date: "la fecha límite",
  location: "la ubicación",
  drawing_number: "el plano",
  spec_section: "la especificación",
  partida_id: "la partida",
  project_stage: "la etapa",
  cost_impact: "el impacto en costo",
  cost_impact_amount: "el monto estimado",
  schedule_impact: "el impacto en programa",
  schedule_impact_days: "los días estimados",
  is_private: "la privacidad",
  status: "el estado",
  responses: "las respuestas",
  official_response: "la respuesta oficial",
  attachments: "los adjuntos",
  response_attachment: "los adjuntos de respuesta",
};

const FIELD_DIFF_LABELS: Record<string, string> = {
  subject: "Asunto",
  background: "Antecedentes",
  question: "Pregunta",
  received_from_id: "Enviado por",
  rfi_manager_id: "Responsable",
  assignee_ids: "Asignados",
  required_assignee_ids: "Respuestas obligatorias",
  distribution_user_ids: "Lista de distribución",
  due_date: "Fecha límite",
  location: "Ubicación",
  drawing_number: "Plano",
  spec_section: "Especificación",
  partida_id: "Partida",
  project_stage: "Etapa",
  cost_impact: "Impacto en costo",
  cost_impact_amount: "Monto estimado",
  schedule_impact: "Impacto en programa",
  schedule_impact_days: "Días estimados",
  is_private: "Privacidad",
  status: "Estado",
};

const ACTION_LABELS: Record<string, { label: string; tone: TimelineActionTone }> = {
  created: { label: "Creación", tone: "success" },
  submitted_for_review: { label: "Enviada a revisión", tone: "info" },
  opened: { label: "Abierta", tone: "info" },
  closed: { label: "Cerrada", tone: "success" },
  reopened: { label: "Reabierta", tone: "warning" },
  response_added: { label: "Respuesta agregada", tone: "info" },
  official_response_selected: { label: "Respuesta oficial", tone: "success" },
  attachment_added: { label: "Adjunto agregado", tone: "info" },
  updated: { label: "Actualización", tone: "neutral" },
};

const USER_FIELDS = new Set(["received_from_id", "rfi_manager_id"]);
const USER_LIST_FIELDS = new Set([
  "assignee_ids",
  "required_assignee_ids",
  "distribution_user_ids",
]);

function parseHistoryValue(value?: string): unknown {
  if (value === undefined || value === "") return undefined;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

function listSummary(values: string[]) {
  if (values.length === 0) return "Sin asignar";
  if (values.length <= 3) return values.join(", ");
  return `${values.slice(0, 3).join(", ")} +${values.length - 3}`;
}

function formatHistoryValue(
  field: string | undefined,
  value: string | undefined,
  usersById: ReadonlyMap<string, { name: string; email: string }>,
  partidasById: ReadonlyMap<string, { nombre: string }>,
) {
  const parsed = parseHistoryValue(value);
  if (parsed === undefined || parsed === null || parsed === "") {
    return USER_LIST_FIELDS.has(field || "")
      ? "Sin asignar"
      : "Sin especificar";
  }

  if (USER_FIELDS.has(field || "") && typeof parsed === "string") {
    const user = usersById.get(parsed);
    return user?.name || user?.email || "Usuario no disponible";
  }

  if (USER_LIST_FIELDS.has(field || "") && Array.isArray(parsed)) {
    return listSummary(
      parsed.map((userId) => {
        const user = usersById.get(String(userId));
        return user?.name || user?.email || "Usuario no disponible";
      }),
    );
  }

  if (field === "partida_id" && typeof parsed === "string") {
    return (
      partidasById.get(parsed)?.nombre || "Partida no disponible"
    );
  }

  if (field === "status" && typeof parsed === "string") {
    return (
      RFI_STATUS[parsed as RfiDisplayStatus]?.label ||
      parsed.replace(/_/g, " ")
    );
  }

  if (
    (field === "cost_impact" || field === "schedule_impact") &&
    typeof parsed === "string"
  ) {
    return (
      IMPACT_OPTIONS.find((option) => option.value === parsed)?.label || parsed
    );
  }

  if (field === "due_date" && typeof parsed === "string") {
    return formatRfiDate(parsed);
  }

  if (field === "cost_impact_amount" && typeof parsed === "number") {
    return new Intl.NumberFormat("es-MX", {
      style: "currency",
      currency: "MXN",
    }).format(parsed);
  }

  if (field === "schedule_impact_days" && typeof parsed === "number") {
    return `${parsed} día${parsed === 1 ? "" : "s"}`;
  }

  if (field === "is_private" && typeof parsed === "boolean") {
    return parsed ? "Privada" : "Visible para el proyecto";
  }

  if (
    parsed &&
    typeof parsed === "object" &&
    "body" in parsed &&
    typeof parsed.body === "string"
  ) {
    return parsed.body;
  }

  if (
    parsed &&
    typeof parsed === "object" &&
    "name" in parsed &&
    typeof parsed.name === "string"
  ) {
    return parsed.name;
  }

  if (Array.isArray(parsed)) return listSummary(parsed.map(String));
  if (typeof parsed === "boolean") return parsed ? "Sí" : "No";
  if (typeof parsed === "object") return JSON.stringify(parsed);
  return String(parsed);
}

function responseBodyPreview(value?: string) {
  const parsed = parseHistoryValue(value);
  if (
    parsed &&
    typeof parsed === "object" &&
    "body" in parsed &&
    typeof parsed.body === "string"
  ) {
    return parsed.body;
  }
  return undefined;
}

function historyLabel(item: RfiHistoryEntry) {
  if (item.action === "created") return "Creó la RFI";
  if (item.action === "submitted_for_review") {
    return "Envió la RFI a revisión";
  }
  if (item.action === "opened") return "Abrió la RFI";
  if (item.action === "closed") return "Cerró la RFI";
  if (item.action === "reopened") return "Reabrió la RFI";
  if (item.action === "response_added") return "Agregó una respuesta";
  if (item.action === "official_response_selected") {
    return "Seleccionó una respuesta oficial";
  }
  if (item.action === "attachment_added") return "Adjuntó un archivo";
  if (item.field_changed) {
    return `Actualizó ${FIELD_LABELS[item.field_changed] || item.field_changed.replace(/_/g, " ")}`;
  }
  return "Actualizó la RFI";
}

function actionIcon(action: string) {
  if (action === "created") return FilePlus2;
  if (
    action === "response_added" ||
    action === "official_response_selected"
  ) {
    return MessageSquareText;
  }
  if (action === "attachment_added") return Paperclip;
  if (
    action === "submitted_for_review" ||
    action === "opened" ||
    action === "closed" ||
    action === "reopened"
  ) {
    return RefreshCw;
  }
  return Clock3;
}

export function RfiHistoryTimeline({
  history,
  usersById,
  partidasById,
}: {
  history: RfiHistoryEntry[];
  usersById: ReadonlyMap<string, { name: string; email: string }>;
  partidasById: ReadonlyMap<string, { nombre: string }>;
}) {
  const items: TimelineHistoryItem[] = history.map((item) => {
    const actor =
      usersById.get(String(item.actor_id))?.name ||
      item.actor_name ||
      "Usuario no disponible";
    const showValueChange =
      item.action !== "created" &&
      item.action !== "response_added" &&
      item.action !== "official_response_selected" &&
      item.action !== "attachment_added" &&
      (item.old_value !== undefined || item.new_value !== undefined);

    const oldValue = showValueChange
      ? formatHistoryValue(item.field_changed, item.old_value, usersById, partidasById)
      : undefined;
    const newValue = showValueChange
      ? formatHistoryValue(item.field_changed, item.new_value, usersById, partidasById)
      : undefined;

    const responsePreview =
      item.action === "response_added" ||
      item.action === "official_response_selected"
        ? responseBodyPreview(item.new_value)
        : undefined;

    const actionMeta = ACTION_LABELS[item.action] ?? {
      label: item.field_changed
        ? `Cambio en ${FIELD_DIFF_LABELS[item.field_changed] || item.field_changed.replace(/_/g, " ")}`
        : "Actualización",
      tone: "neutral" as const,
    };

    return {
      id: item._id,
      action: item.action,
      actionLabel: actionMeta.label,
      tone: actionMeta.tone,
      icon: actionIcon(item.action),
      title: historyLabel(item),
      actorName: actor,
      timestamp: item.created_at,
      changes: showValueChange
        ? [
            {
              field: item.field_changed || "valor",
              fieldLabel: item.field_changed
                ? FIELD_DIFF_LABELS[item.field_changed] || item.field_changed.replace(/_/g, " ")
                : "Valor",
              oldValue,
              newValue,
            },
          ]
        : undefined,
      reason: responsePreview,
      attachments: item.attachments?.map((attachment) => ({
        id: attachment._id,
        name: attachment.nombre,
        url: attachment.url,
        size: attachment.size,
      })),
    };
  });

  return <EntityHistoryTimeline items={items} />;
}
