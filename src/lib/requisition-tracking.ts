export const trackingPath = "/requisiciones/seguimiento";
export const trackingStatuses = {
  revision: ["Pendiente de revisión", "Aprobada", "Parcialmente Aprobada", "Rechazada"],
  pago: ["En proceso", "Pagado", "Cancelado"],
  entrega: ["Pendiente", "Parcial", "Completo"],
} as const;

export const operationalPendingLabels = { revision: "Por revisar", pago: "Por pagar", entrega: "Por entregar" } as const;
export const trackingFilterKeys = ["desde", "hasta", "folio", "revision", "pago", "entrega", "pendiente_operativo"] as const;
export type TrackingFilters = Partial<Record<typeof trackingFilterKeys[number], string>> & { obras?: string[] };

export function trackingParams(filters: TrackingFilters) {
  const params = new URLSearchParams();
  for (const project of filters.obras ?? []) params.append("obra", project);
  for (const key of trackingFilterKeys) {
    const value = filters[key];
    if (value) params.set(key, value);
  }
  return params;
}

export function parseTrackingParams(params: URLSearchParams): TrackingFilters {
  const filters: TrackingFilters = {};
  const projects = params.getAll("obra");
  if (projects.length) filters.obras = projects;
  for (const key of trackingFilterKeys) {
    const value = params.get(key);
    if (value) filters[key] = value;
  }
  return filters;
}
