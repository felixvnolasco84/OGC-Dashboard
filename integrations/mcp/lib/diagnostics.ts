export const diagnosticHeader = "X-OGC-Diagnostic-Id";

const messages = {
  configuracion_incompleta: "La configuración del conector está incompleta. Comparte el identificador con soporte de OGC.",
  servicio_pausado: "El conector está pausado en OGC.",
  tiempo_agotado: "Se agotó el tiempo de espera de OGC. Vuelve a intentarlo.",
  servicio_indisponible: "OGC no pudo completar la consulta. Intenta de nuevo en unos momentos.",
  autenticacion_indisponible: "El servicio de inicio de sesión de OGC no está disponible en este momento. Vuelve a intentarlo.",
} as const;

export type ServiceCode = keyof typeof messages;

export function isServiceCode(value: unknown): value is ServiceCode {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(messages, value);
}

export function serviceFailure(codigo: ServiceCode, diagnostico?: string) {
  return { estado: "no_disponible", codigo, mensaje: messages[codigo], ...(diagnostico ? { diagnostico } : {}) } as const;
}

export function readDiagnosticId(headers: Headers) {
  const value = headers.get(diagnosticHeader);
  return value && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value) ? value : undefined;
}
