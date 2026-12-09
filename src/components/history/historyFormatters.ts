import { formatCurrency, formatDateTime, formatFileSize } from "@/lib/format";
import type { TimelineActionTone, TimelineDiffChange } from "./historyTypes";

export function formatHistoryTimestamp(timestamp: number): string {
  return formatDateTime(timestamp, { timeZone: "America/Mexico_City" });
}

export function formatHistoryDateInput(timestamp: number): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(timestamp));
  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

export const ENTITY_TYPE_LABELS: Record<string, string> = {
  partida: "Partida",
  transaccion: "Transacción",
  ingreso: "Ingreso",
  proveedor: "Proveedor",
  plano: "Plano",
  sales_partida: "Partida venta",
  sales_transaccion: "Transacción venta",
};

export const ENTITY_ACTION_LABELS: Record<string, { label: string; tone: TimelineActionTone }> = {
  created: { label: "Creación", tone: "success" },
  updated: { label: "Actualización", tone: "info" },
  deleted: { label: "Eliminación", tone: "danger" },
  status_changed: { label: "Cambio de estado", tone: "warning" },
  file_replaced: { label: "Reemplazo de archivo", tone: "info" },
  moved: { label: "Movimiento", tone: "info" },
  archived: { label: "Archivo", tone: "warning" },
  reactivated: { label: "Reactivación", tone: "success" },
  merged: { label: "Fusión", tone: "warning" },
  annotation_created: { label: "Anotación creada", tone: "info" },
  annotation_resolved: { label: "Anotación resuelta", tone: "success" },
  annotation_reopened: { label: "Anotación reabierta", tone: "warning" },
  annotation_deleted: { label: "Anotación eliminada", tone: "danger" },
};

const FIELD_LABELS_BY_ENTITY: Record<string, Record<string, string>> = {
  partida: {
    presupuesto_original: "Presupuesto original",
    presupuesto_aprobado: "Presupuesto aprobado",
    precio_unitario: "Precio unitario",
    cantidad: "Cantidad",
    unidad: "Unidad",
    sub_partida: "Subpartida",
    familia: "Familia",
    nombre: "Nombre",
    pagado: "Pagado",
  },
  transaccion: {
    monto_total: "Monto total",
    moneda: "Moneda",
    tipo_cambio: "Tipo de cambio",
    fecha: "Fecha",
    status: "Estado",
    tipo_pago: "Método de pago",
    categoria: "Categoría",
    proveedor_id: "Proveedor",
    payment_account_id: "Cuenta bancaria",
    banco: "Banco",
    tarjeta: "Tarjeta",
    numero_cuenta: "Número de cuenta",
    clabe: "CLABE",
    numero_transferencia: "No. transferencia",
    codigo_referencia: "Referencia",
    factura: "Factura",
    comprobante: "Comprobante",
    concepto_adicional: "Concepto",
  },
  ingreso: {
    monto: "Monto",
    moneda: "Moneda",
    fecha: "Fecha",
    descripcion: "Descripción",
    documento: "Documento",
    documento_nombre: "Nombre de documento",
  },
  proveedor: {
    razon_social: "Razón social",
    rfc: "RFC",
    direccion: "Dirección",
    nombre_contacto: "Contacto",
    telefono_contacto: "Teléfono",
    cuenta: "Cuenta",
    clabe: "CLABE",
    banco: "Banco",
    tipo: "Tipo",
    merged_into: "Fusionado con",
    merged_from: "Absorbió a",
  },
  plano: {
    titulo: "Título",
    numero: "Número de plano",
    disciplina: "Disciplina",
    revision: "Revisión",
    status: "Estado",
    nombre_archivo: "Archivo",
    anotacion: "Anotación",
    anotacion_status: "Estado de anotación",
  },
  sales_partida: {
    presupuesto_original: "Presupuesto original",
    presupuesto_aprobado: "Presupuesto aprobado",
    precio_unitario: "Precio unitario",
    cantidad: "Cantidad",
    unidad: "Unidad",
    sub_partida: "Subpartida",
    familia: "Familia",
    nombre: "Nombre",
    pagado: "Pagado",
  },
  sales_transaccion: {
    nombre_cliente: "Cliente",
    monto_total: "Monto total",
    moneda: "Moneda",
    fecha: "Fecha",
    status: "Estado",
    tipo_pago: "Método de pago",
    factura: "Factura",
  },
};

const MONEY_FIELDS = new Set([
  "presupuesto_original",
  "presupuesto_aprobado",
  "precio_unitario",
  "pagado",
  "monto_total",
  "monto",
]);

export function formatEntityFieldLabel(entityType: string, field: string): string {
  if (field.startsWith("concepto:")) {
    return `Concepto: ${field.slice("concepto:".length)}`;
  }
  const map = FIELD_LABELS_BY_ENTITY[entityType];
  if (map && map[field]) return map[field];
  return field.replace(/_/g, " ");
}

export function formatEntityFieldValue(
  entityType: string,
  field: string,
  rawValue?: string,
  currency = "MXN",
): string {
  if (rawValue === undefined || rawValue === "") {
    return "Sin especificar";
  }
  if (field.startsWith("concepto:") || MONEY_FIELDS.has(field)) {
    const num = Number(rawValue);
    if (Number.isFinite(num)) {
      return formatCurrency(num, currency);
    }
  }
  if (field === "cantidad") {
    const num = Number(rawValue);
    if (Number.isFinite(num)) {
      return num.toLocaleString("es-MX");
    }
  }
  if (field === "tipo" && entityType === "proveedor") {
    return rawValue === "generico" ? "Genérico" : "Regular";
  }
  if (rawValue === "true") return "Sí";
  if (rawValue === "false") return "No";
  return rawValue;
}

const OGC_FIELDS: Array<{
  key: string;
  label: string;
  get: (obj: Record<string, unknown>) => unknown;
}> = [
  { key: "tipo", label: "Tipo", get: (o) => o.tipo },
  { key: "categoria", label: "Categoría", get: (o) => o.categoria },
  { key: "monto", label: "Monto", get: (o) => o.monto },
  { key: "moneda", label: "Moneda", get: (o) => o.moneda },
  { key: "tipo_cambio", label: "Tipo de cambio", get: (o) => o.tipo_cambio },
  { key: "fecha", label: "Fecha", get: (o) => o.fecha },
  { key: "proyecto", label: "Obra / Destino", get: (o) => o.proyecto },
  { key: "descripcion", label: "Descripción", get: (o) => o.descripcion },
  { key: "status", label: "Estado", get: (o) => o.status },
  { key: "reconciled", label: "Conciliado", get: (o) => o.reconciled },
  { key: "reconciliation_reference", label: "Ref. conciliación", get: (o) => o.reconciliation_reference },
  { key: "reconciliation_note", label: "Nota conciliación", get: (o) => o.reconciliation_note },
  { key: "void_reason", label: "Motivo anulación", get: (o) => o.void_reason },
  { key: "factura_referencia", label: "Folio factura", get: (o) => o.factura_referencia },
  {
    key: "factura_comprobante",
    label: "Comprobante factura",
    get: (o) => {
      const comp = o.factura_comprobante as { nombre?: string; size?: number } | undefined;
      if (!comp?.nombre) return undefined;
      return comp.size ? `${comp.nombre} (${formatFileSize(comp.size)})` : comp.nombre;
    },
  },
];

function safeParseJsonObject(raw?: string): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function formatOgcFieldValue(
  key: string,
  value: unknown,
  currency: string,
  projectNameById?: ReadonlyMap<string, string>,
): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (key === "proyecto") {
    return projectNameById?.get(String(value)) || String(value);
  }
  if (key === "monto" && typeof value === "number") {
    return formatCurrency(value, currency);
  }
  if (key === "reconciled" && typeof value === "boolean") {
    return value ? "Conciliado" : "Pendiente";
  }
  if (key === "tipo" && typeof value === "string") {
    if (value === "ingreso") return "Ingreso";
    if (value === "costo_estructura") return "Costo de estructura";
    if (value === "informativo") return "Informativo";
  }
  return String(value);
}

export function parseOgcAuditDiff(
  beforeJson?: string,
  afterJson?: string,
  projectNameById?: ReadonlyMap<string, string>,
): TimelineDiffChange[] {
  const before = safeParseJsonObject(beforeJson);
  const after = safeParseJsonObject(afterJson);
  if (!before && !after) return [];

  const beforeCurrency = String(before?.moneda || after?.moneda || "MXN");
  const afterCurrency = String(after?.moneda || before?.moneda || "MXN");

  if (!before && after) {
    const initial: TimelineDiffChange[] = [];
    for (const field of ["tipo", "categoria", "monto", "fecha", "proyecto", "descripcion"] as const) {
      const def = OGC_FIELDS.find((item) => item.key === field);
      if (!def) continue;
      const formatted = formatOgcFieldValue(field, def.get(after), afterCurrency, projectNameById);
      if (formatted !== undefined) {
        initial.push({
          field: def.key,
          fieldLabel: def.label,
          newValue: formatted,
        });
      }
    }
    return initial;
  }

  const changes: TimelineDiffChange[] = [];
  for (const def of OGC_FIELDS) {
    const rawOld = before ? def.get(before) : undefined;
    const rawNew = after ? def.get(after) : undefined;
    const oldVal = formatOgcFieldValue(def.key, rawOld, beforeCurrency, projectNameById);
    const newVal = formatOgcFieldValue(def.key, rawNew, afterCurrency, projectNameById);
    if (oldVal !== newVal) {
      changes.push({
        field: def.key,
        fieldLabel: def.label,
        ...(oldVal !== undefined ? { oldValue: oldVal } : {}),
        ...(newVal !== undefined ? { newValue: newVal } : {}),
      });
    }
  }
  return changes;
}
