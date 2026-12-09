/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  assistantAnswerSchema,
  combineOverallStatuses,
  type AssistantAnswer,
  type AssistantAnswerStatus,
  type AssistantEvidence,
  type AssistantOverallStatus,
} from "../../assistantTypes";

export const MODEL = () => process.env.OPENAI_CHAT_MODEL || "gpt-5.6-terra";

export const REASONING_EFFORT = () => process.env.OPENAI_CHAT_REASONING_EFFORT === "medium" ? "medium" : "low";

export function contextRequiredAnswer(): AssistantAnswer {
  return {
    schema_version: 2,
    answer_status: "insufficient_data",
    overall_status: "insufficient_data",
    summary: "Selecciona un proyecto con @Proyecto o abre el asistente desde la ruta de un proyecto antes de hacer una consulta factual.",
    metrics: [],
    risks: [],
    recommendations: [],
    evidence: [],
    follow_up_prompts: [
      "Dame el estado ejecutivo de @Proyecto",
      "¿Qué tareas, requisiciones o RFIs requieren atención esta semana?",
    ],
    limitations: ["No se estableció un proyecto autorizado para consultar."],
  };
}

export function metricLabel(key: string) {
  const labels: Record<string, string> = {
    "financial.approved_budget": "Presupuesto aprobado",
    "financial.accumulated_cost": "Gasto acumulado",
    "financial.balance": "Saldo presupuestal",
    "financial.exercised_percent": "Presupuesto ejercido",
    "financial.period_net_cashflow": "Flujo neto del periodo",
    "financial.pending_payments": "Pagos pendientes",
    "earned_value.cpi": "CPI",
    "earned_value.spi": "SPI",
    "earned_value.eac": "Estimación al término",
    "projection.actual_vs_projection_percent": "Desviación contra proyección",
    "requisitions.pending_review": "Requisiciones pendientes de revisión",
    "requisitions.overdue_deliveries": "Entregas vencidas",
    "program.delayed_activities": "Actividades atrasadas",
    "program.physical_progress_percent": "Avance físico",
    "program.planned_progress_percent": "Avance planeado",
    "logbook.incidents_in_period": "Incidencias de bitácora",
    "data_quality.score": "Calidad de datos",
  };
  return labels[key] || key;
}

export function formatMetric(key: string, value: number | string, currency: string) {
  if (value === "N/D") return value;
  if (typeof value !== "number") return String(value);
  if (key.endsWith("_percent") || key === "data_quality.score") {
    return `${value.toLocaleString("es-MX", { maximumFractionDigits: 1 })}%`;
  }
  if (key.startsWith("financial.") || key === "earned_value.eac" || key.startsWith("projection.actual_vs_projection")) {
    return new Intl.NumberFormat("es-MX", {
      style: "currency",
      currency: currency || "MXN",
      maximumFractionDigits: 0,
    }).format(value);
  }
  return value.toLocaleString("es-MX", { maximumFractionDigits: 2 });
}

export function assistantInstructions(asOf: string) {
  return `Eres el asistente de control de proyectos de OGC. Responde en español y sólo con datos de las herramientas y del contexto verificado. Fecha de corte: ${asOf}. Conserva el periodo predeterminado salvo que el usuario haya escrito fechas inequívocas; no elijas otro periodo por tu cuenta. La consulta es estrictamente de lectura. Para gasto realizado usa query_project_costs con payment_scope=paid; para preguntas sobre el contenido de facturas, herramienta menor o categorías extraídas usa query_invoice_breakdown, que contiene sólo datos aprobados por una persona. En query_invoice_breakdown usa date_basis=invoice cuando el usuario pregunte por facturas emitidas o facturadas en un periodo; usa date_basis=payment para preguntas sobre pagos o gasto realizado. Los complementos de pago confirman pagos previos y nunca representan gasto adicional. Las requisiciones representan solicitudes o compromisos y nunca prueban un gasto. No mezcles totales presupuestales con desgloses de facturas ni extrapoles facturas pendientes de revisión. No sumes monedas distintas ni apliques tipo de cambio por tu cuenta. No evalúes el desempeño de personas; sólo enumera pendientes asociados. No inventes cifras, riesgos ni hechos. Cada indicador, riesgo y recomendación debe citar uno o más evidence_ids exactos disponibles. Si una cifra no existe, declárala como limitación. answer_status describe si la pregunta fue respondida; overall_status describe únicamente la salud determinista del proyecto cuando exista ese contexto. Prioriza una conclusión breve, indicadores, riesgos y próximos pasos. Genera como máximo tres preguntas de seguimiento editables. No uses conocimiento externo ni sugieras haber modificado registros.`;
}

export const toolDefinitions = [
  {
    type: "function",
    name: "get_project_overview",
    description: "Obtiene estado ejecutivo determinista, finanzas, avance, valor ganado, flujo, bitácora, calidad y pendientes agregados de hasta tres proyectos.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["project_ids"],
      properties: {
        project_ids: { type: "array", minItems: 1, maxItems: 3, items: { type: "string" } },
        person_ids: { type: "array", maxItems: 5, items: { type: "string" } },
        date_from: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
        date_to: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
        status: { type: "array", maxItems: 8, items: { type: "string" } },
        priorities: { type: "array", maxItems: 5, items: { type: "string" } },
        overdue_only: { type: "boolean" },
        blocked_only: { type: "boolean" },
        open_only: { type: "boolean" },
        impact_only: { type: "boolean" },
        due_within_range: { type: "boolean" },
        limit: { type: "integer", minimum: 1, maximum: 50 },
      },
    },
  },
  {
    type: "function",
    name: "query_project_costs",
    description: "Consulta gasto pagado, compromisos pendientes o ambos por concepto, familia, partida o proveedor. Devuelve agregados por moneda y nunca expone transacciones ni datos bancarios individuales.",
    strict: true,
    parameters: {
      type: "object",
      additionalProperties: false,
      required: [
        "project_ids",
        "search",
        "cost_item_ids",
        "provider_ids",
        "date_from",
        "date_to",
        "payment_scope",
        "group_by",
        "limit",
      ],
      properties: {
        project_ids: { type: "array", minItems: 1, maxItems: 3, items: { type: "string" } },
        search: { type: ["string", "null"], maxLength: 4000 },
        cost_item_ids: { type: "array", maxItems: 10, items: { type: "string" } },
        provider_ids: { type: "array", maxItems: 10, items: { type: "string" } },
        date_from: { type: ["string", "null"], pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
        date_to: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
        payment_scope: { type: "string", enum: ["paid", "pending", "all"] },
        group_by: { type: "string", enum: ["concept", "family", "partida", "provider", "none"] },
        limit: { type: "integer", minimum: 1, maximum: 20 },
      },
    },
  },
  {
    type: "function",
    name: "query_invoice_breakdown",
    description: "Consulta únicamente desgloses de facturas aprobados por revisión humana. Agrupa gasto pagado por categoría, concepto, proveedor, mes o proyecto; no expone documentos, RFC, cuentas ni transacciones individuales.",
    strict: true,
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["project_ids", "search", "category_ids", "invoice_ids", "provider_ids", "date_from", "date_to", "date_basis", "payment_scope", "asset_candidates_only", "group_by", "limit"],
      properties: {
        project_ids: { type: "array", minItems: 1, maxItems: 3, items: { type: "string" } },
        search: { type: ["string", "null"], maxLength: 4000 },
        category_ids: { type: "array", maxItems: 10, items: { type: "string" } },
        invoice_ids: { type: "array", maxItems: 10, items: { type: "string" } },
        provider_ids: { type: "array", maxItems: 10, items: { type: "string" } },
        date_from: { type: ["string", "null"], pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
        date_to: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
        date_basis: { type: "string", enum: ["payment", "invoice"] },
        payment_scope: { type: "string", enum: ["paid"] },
        asset_candidates_only: { type: "boolean" },
        group_by: { type: "string", enum: ["category", "item", "provider", "month", "project"] },
        limit: { type: "integer", minimum: 1, maximum: 20 },
      },
    },
  },
  ...(["list_tasks", "list_requisitions", "list_rfis"] as const).map((name) => ({
    type: "function",
    name,
    description: name === "list_tasks"
      ? "Lista tareas acotadas, incluidas activas, bloqueadas, urgentes, vencidas o asociadas a personas."
      : name === "list_requisitions"
        ? "Lista requisiciones acotadas, incluidas pendientes de revisión, pago, entrega o vencidas."
        : "Lista RFIs acotadas, incluidas abiertas, vencidas y con impactos registrados.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["project_ids"],
      properties: {
        project_ids: { type: "array", minItems: 1, maxItems: 3, items: { type: "string" } },
        person_ids: { type: "array", maxItems: 5, items: { type: "string" } },
        date_from: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
        date_to: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
        status: { type: "array", maxItems: 8, items: { type: "string" } },
        priorities: { type: "array", maxItems: 5, items: { type: "string" } },
        overdue_only: { type: "boolean" },
        blocked_only: { type: "boolean" },
        open_only: { type: "boolean" },
        impact_only: { type: "boolean" },
        due_within_range: { type: "boolean" },
        limit: { type: "integer", minimum: 1, maximum: 50 },
      },
    },
  })),
  {
    type: "function",
    name: "get_entity_detail",
    description: "Obtiene el detalle verificable y acotado de tareas, requisiciones o RFIs referenciadas.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["entity_type", "ids"],
      properties: {
        entity_type: { type: "string", enum: ["task", "requisition", "rfi"] },
        ids: { type: "array", minItems: 1, maxItems: 10, items: { type: "string" } },
      },
    },
  },
] as const;

export function sanitizeAnswer(
  answer: AssistantAnswer,
  evidence: AssistantEvidence[],
  statuses: AssistantOverallStatus[],
  answerStatuses: AssistantAnswerStatus[],
) {
  const canonical = new Map(evidence.map((item) => [item.id, item]));
  const keepIds = (ids: string[]) => [...new Set(ids.filter((id) => canonical.has(id)))].slice(0, 5);
  const canonicalMetricValue = (ids: string[], fallback: string) => {
    const entries = ids
      .map((id) => canonical.get(id))
      .filter((item): item is AssistantEvidence & { observed_value: string } => Boolean(item?.observed_value));
    const values = entries.map((item) => `${item.label}: ${item.observed_value}`);
    if (entries.length === 1) return entries[0].observed_value.slice(0, 160);
    return values.length ? values.join(" · ").slice(0, 160) : fallback;
  };
  const metrics = answer.metrics
    .map((item) => ({ ...item, evidence_ids: keepIds(item.evidence_ids) }))
    .filter((item) => item.evidence_ids.length > 0)
    .map((item) => ({
      ...item,
      value: canonicalMetricValue(item.evidence_ids, item.value),
    }));
  const sanitized: AssistantAnswer = {
    ...answer,
    schema_version: 2,
    answer_status: answerStatuses.includes("insufficient_data")
      ? "insufficient_data"
      : answerStatuses.includes("ambiguous")
        ? "ambiguous"
        : answerStatuses.includes("partial")
          ? "partial"
          : answerStatuses.includes("answered")
            ? "answered"
            : canonical.size
              ? answer.answer_status
              : "insufficient_data",
    // Project health is deterministic and separate from answerability. Cost
    // tools intentionally return no project-health status.
    overall_status: statuses.length ? combineOverallStatuses(statuses) : "on_track",
    metrics,
    risks: answer.risks.map((item) => ({ ...item, evidence_ids: keepIds(item.evidence_ids) }))
      .filter((item) => item.evidence_ids.length > 0),
    recommendations: answer.recommendations.map((item) => ({ ...item, evidence_ids: keepIds(item.evidence_ids) }))
      .filter((item) => item.evidence_ids.length > 0),
    evidence: [...canonical.values()].slice(0, 30),
    follow_up_prompts: answer.follow_up_prompts.slice(0, 3),
    limitations: answer.limitations.slice(0, 5),
  };
  return assistantAnswerSchema.parse(sanitized);
}

export async function stableSafetyIdentifier(subject: string) {
  const bytes = new TextEncoder().encode(`ogc-project-assistant:${subject}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function callOpenAI(body: Record<string, unknown>) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw Object.assign(new Error("Falta configurar OPENAI_API_KEY"), { code: "missing_api_key" });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45_000);
  try {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const payload = await response.json();
    if (!response.ok) {
      const message = (payload as any)?.error?.message || `OpenAI respondió ${response.status}`;
      throw Object.assign(new Error(message), { code: `openai_${response.status}` });
    }
    return payload as any;
  } catch (error) {
    if ((error as Error).name === "AbortError") {
      throw Object.assign(new Error("La consulta a OpenAI excedió el tiempo límite"), { code: "timeout" });
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
