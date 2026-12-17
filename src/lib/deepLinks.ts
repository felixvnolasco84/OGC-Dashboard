export type QueryParamValue = string | number | boolean | null | undefined;

export function isLikelyConvexId(value: string | null | undefined): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  return /^[a-z0-9]{16,40}$/i.test(trimmed);
}

export function isTransactionDocumentsFilterValue(
  value: string | null | undefined,
): value is "sin" | "con" {
  return value === "sin" || value === "con";
}

export function mergeSearchParams(
  current: URLSearchParams | string,
  updates: Record<string, string | null | undefined>,
): URLSearchParams {
  const next = new URLSearchParams(current);
  for (const [key, rawValue] of Object.entries(updates)) {
    if (rawValue === null || rawValue === undefined || rawValue.trim() === "") {
      next.delete(key);
    } else {
      next.set(key, rawValue);
    }
  }
  return next;
}

export function areSearchParamsEqual(a: URLSearchParams, b: URLSearchParams): boolean {
  if (a.toString() === b.toString()) return true;
  const entriesA = Array.from(a.entries()).sort(([ka, va], [kb, vb]) =>
    ka === kb ? va.localeCompare(vb) : ka.localeCompare(kb),
  );
  const entriesB = Array.from(b.entries()).sort(([ka, va], [kb, vb]) =>
    ka === kb ? va.localeCompare(vb) : ka.localeCompare(kb),
  );
  if (entriesA.length !== entriesB.length) return false;
  return entriesA.every(
    ([ka, va], index) => ka === entriesB[index][0] && va === entriesB[index][1],
  );
}

export function buildUrlWithParams(
  pathname: string,
  params?: Record<string, QueryParamValue>,
): string {
  if (!params) return pathname;
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === false) continue;
    const serialized = value === true ? "1" : String(value);
    if (serialized.trim() === "") continue;
    search.set(key, serialized);
  }
  const query = search.toString();
  return query ? `${pathname}?${query}` : pathname;
}

export function toAbsoluteAppUrl(pathOrUrl: string, origin?: string): string {
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const resolvedOrigin =
    origin ?? (typeof window !== "undefined" ? window.location.origin : "");
  if (!resolvedOrigin) return pathOrUrl;
  const normalizedBase = resolvedOrigin.replace(/\/$/, "");
  const normalizedPath = pathOrUrl.startsWith("/") ? pathOrUrl : `/${pathOrUrl}`;
  return `${normalizedBase}${normalizedPath}`;
}

export function parseEnumParam<T extends string>(
  value: string | null | undefined,
  allowed: readonly T[],
  fallback: T,
): T {
  if (!value) return fallback;
  return (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

export function parseBooleanParam(value: string | null | undefined): boolean {
  return value === "1" || value === "true";
}

export function parseIntParam(
  value: string | null | undefined,
  min: number,
  max: number,
  fallback: number,
): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || String(parsed) !== value.trim()) return fallback;
  if (parsed < min || parsed > max) return fallback;
  return parsed;
}

export const appRoutes = {
  planos(
    proyectoId: string,
    opts?: {
      planoId?: string;
      annotation?: string;
      tab?: "annotations" | "comments";
      carpeta?: string;
    },
  ): string {
    if (opts?.planoId) {
      return buildUrlWithParams(`/proyecto/${proyectoId}/planos/${opts.planoId}`, {
        annotation: opts.annotation || undefined,
        tab: !opts.annotation && opts.tab === "comments" ? "comments" : undefined,
      });
    }
    return buildUrlWithParams(`/proyecto/${proyectoId}/planos`, {
      carpeta: opts?.carpeta || undefined,
    });
  },

  tareas(opts?: {
    proyecto?: string;
    tarea?: string;
    tab?: "all" | "open" | "done";
    notifications?: boolean;
  }): string {
    return buildUrlWithParams("/tareas", {
      proyecto: opts?.proyecto && opts.proyecto !== "all" ? opts.proyecto : undefined,
      tarea: opts?.tarea || undefined,
      tab: opts?.tab && opts.tab !== "all" ? opts.tab : undefined,
      notifications: opts?.notifications ? "1" : undefined,
    });
  },

  proyectoTareas(proyectoId: string, opts?: { tarea?: string }): string {
    return buildUrlWithParams(`/proyecto/${proyectoId}/tareas`, {
      tarea: opts?.tarea || undefined,
    });
  },

  rfis(
    proyectoId: string,
    opts?: {
      rfi?: string;
      tab?: "all" | "open" | "mine" | "overdue" | "drafts" | "closed";
      q?: string;
    },
  ): string {
    return buildUrlWithParams(`/proyecto/${proyectoId}/rfis`, {
      rfi: opts?.rfi || undefined,
      tab: opts?.tab && opts.tab !== "all" ? opts.tab : undefined,
      q: opts?.q?.trim() ? opts.q : undefined,
    });
  },

  rfiDetail(
    proyectoId: string,
    rfiId: string,
    opts?: { tab?: "general" | "responses" | "history" },
  ): string {
    return buildUrlWithParams(`/proyecto/${proyectoId}/rfis/${rfiId}`, {
      tab: opts?.tab && opts.tab !== "general" ? opts.tab : undefined,
    });
  },

  bitacora(
    proyectoId: string,
    opts?: {
      photo?: string;
      view?: "grouped" | "calendar";
      entry?: string;
    },
  ): string {
    return buildUrlWithParams(`/proyecto/${proyectoId}/bitacora`, {
      photo: opts?.photo || undefined,
      view: opts?.view && opts.view !== "grouped" ? opts.view : undefined,
      entry: opts?.entry || undefined,
    });
  },

  programa(
    proyectoId: string,
    opts?: {
      commentType?: "partida" | "familia";
      commentParent?: string;
      view?: "gantt" | "execution";
      activity?: string;
      milestones?: boolean;
      avanceHistorial?: string;
    },
  ): string {
    return buildUrlWithParams(`/proyecto/${proyectoId}/programa`, {
      commentType: opts?.commentParent ? opts.commentType || "partida" : undefined,
      commentParent: opts?.commentParent || undefined,
      view: opts?.view && opts.view !== "gantt" ? opts.view : undefined,
      activity: opts?.activity || undefined,
      milestones: opts?.milestones ? "1" : undefined,
      avanceHistorial: opts?.avanceHistorial || undefined,
    });
  },

  requisiciones(
    proyectoId: string,
    opts?: {
      requisicion?: string;
      nueva?: boolean;
      tab?: "por_revisar" | "aprobadas" | "pagadas" | "recibidas";
      clase?: "todas" | "materiales" | "estimaciones";
      history?: boolean | string;
      notifications?: boolean;
    },
  ): string {
    return buildUrlWithParams(`/proyecto/${proyectoId}/requisiciones`, {
      requisicion: opts?.requisicion || undefined,
      nueva: opts?.nueva ? "1" : undefined,
      tab: opts?.tab || undefined,
      clase: opts?.clase && opts.clase !== "todas" ? opts.clase : undefined,
      history:
        typeof opts?.history === "string"
          ? opts.history
          : opts?.history
            ? "1"
            : undefined,
      notifications: opts?.notifications ? "1" : undefined,
    });
  },

  contrato(
    proyectoId: string,
    contratoId: string,
    opts?: { tab?: "estimaciones" | "pagos" | "ordenes" | "documentos" },
  ): string {
    return buildUrlWithParams(`/proyecto/${proyectoId}/contratos/${contratoId}`, {
      tab: opts?.tab && opts.tab !== "estimaciones" ? opts.tab : undefined,
    });
  },

  autorizaciones(
    proyectoId: string,
    opts?: { tab?: "permisos" | "presupuestos" | "imss" },
  ): string {
    return buildUrlWithParams(`/proyecto/${proyectoId}/autorizaciones`, {
      tab: opts?.tab && opts.tab !== "permisos" ? opts.tab : undefined,
    });
  },

  control(
    proyectoId: string,
    opts?: { autorizaciones?: "permisos" | "presupuestos" | "imss" },
  ): string {
    return buildUrlWithParams(`/proyecto/${proyectoId}/control`, {
      autorizaciones:
        opts?.autorizaciones && opts.autorizaciones !== "permisos"
          ? opts.autorizaciones
          : undefined,
    });
  },

  pnl(opts?: {
    tab?: string;
    year?: number;
    month?: number;
    location?: string;
    ledger?: boolean;
  }): string {
    return buildUrlWithParams("/pnl", {
      tab: opts?.tab && opts.tab !== "pnl" ? opts.tab : undefined,
      year: opts?.year,
      month: opts?.month,
      location: opts?.location,
      ledger: opts?.ledger ? "1" : undefined,
    });
  },

  reportes(
    proyectoId: string,
    opts?: { tab?: "generar" | "programaciones" | "historial"; sections?: string[] },
  ): string {
    return buildUrlWithParams(`/proyecto/${proyectoId}/reportes`, {
      tab: opts?.tab && opts.tab !== "generar" ? opts.tab : undefined,
      sections: opts?.sections?.length ? opts.sections.join(",") : undefined,
    });
  },

  proyectoTransacciones(
    proyectoId: string,
    opts?: {
      transaccion?: string;
      docTx?: string;
      documentos?: "sin" | "con" | string;
      concepto?: string;
      status?: string;
      moneda?: string;
      proveedor?: string;
      desde?: string;
      hasta?: string;
      fecha_factura_desde?: string;
      fecha_factura_hasta?: string;
    },
  ): string {
    return buildUrlWithParams(`/proyecto/${proyectoId}/transacciones`, {
      transaccion: opts?.transaccion || undefined,
      docTx: opts?.docTx || undefined,
      documentos: opts?.documentos || undefined,
      concepto: opts?.concepto || undefined,
      status: opts?.status && opts.status !== "all" ? opts.status : undefined,
      moneda: opts?.moneda && opts.moneda !== "all" ? opts.moneda : undefined,
      proveedor: opts?.proveedor && opts.proveedor !== "all" ? opts.proveedor : undefined,
      desde: opts?.desde || undefined,
      hasta: opts?.hasta || undefined,
      fecha_factura_desde: opts?.fecha_factura_desde || undefined,
      fecha_factura_hasta: opts?.fecha_factura_hasta || undefined,
    });
  },

  transacciones(opts?: {
    transaccion?: string;
    docTx?: string;
    documentos?: string;
    proyecto?: string;
    proveedor?: string;
    status?: string;
    moneda?: string;
    desde?: string;
    hasta?: string;
    q?: string;
  }): string {
    return buildUrlWithParams("/transacciones", {
      transaccion: opts?.transaccion || undefined,
      docTx: opts?.docTx || undefined,
      documentos: opts?.documentos || undefined,
      proyecto: opts?.proyecto || undefined,
      proveedor: opts?.proveedor && opts.proveedor !== "all" ? opts.proveedor : undefined,
      status: opts?.status && opts.status !== "all" ? opts.status : undefined,
      moneda: opts?.moneda && opts.moneda !== "all" ? opts.moneda : undefined,
      desde: opts?.desde || undefined,
      hasta: opts?.hasta || undefined,
      q: opts?.q?.trim() ? opts.q : undefined,
    });
  },

  salesProyectoTransacciones(
    salesProyectoId: string,
    opts?: { transaccion?: string; documentos?: string; q?: string },
  ): string {
    return buildUrlWithParams(`/sales-proyecto/${salesProyectoId}/transacciones`, {
      transaccion: opts?.transaccion || undefined,
      documentos: opts?.documentos || undefined,
      q: opts?.q?.trim() ? opts.q : undefined,
    });
  },

  salesTransacciones(opts?: {
    transaccion?: string;
    proyecto?: string;
    q?: string;
  }): string {
    return buildUrlWithParams("/sales/transacciones", {
      transaccion: opts?.transaccion || undefined,
      proyecto: opts?.proyecto || undefined,
      q: opts?.q?.trim() ? opts.q : undefined,
    });
  },

  presupuesto(
    proyectoId: string,
    opts?: { ingresos?: boolean; partida?: string | string[] },
  ): string {
    const partida = Array.isArray(opts?.partida)
      ? opts.partida.filter(Boolean).join(",")
      : opts?.partida;
    return buildUrlWithParams(`/proyecto/${proyectoId}/presupuesto`, {
      ingresos: opts?.ingresos ? "1" : undefined,
      partida: partida || undefined,
    });
  },

  proyectoFlujo(proyectoId: string, opts?: { partida?: string }): string {
    return buildUrlWithParams(`/proyecto/${proyectoId}/flujo`, {
      partida: opts?.partida && opts.partida !== "all" ? opts.partida : undefined,
    });
  },

  proveedores(opts?: { q?: string; status?: string; proyecto?: string }): string {
    return buildUrlWithParams("/proveedores", {
      q: opts?.q?.trim() ? opts.q : undefined,
      status: opts?.status && opts.status !== "active" ? opts.status : undefined,
      proyecto: opts?.proyecto || undefined,
    });
  },

  proyectoProveedores(proyectoId: string, opts?: { q?: string }): string {
    return buildUrlWithParams(`/proyecto/${proyectoId}/proveedores`, {
      q: opts?.q?.trim() ? opts.q : undefined,
    });
  },

  documentos(opts?: { folder?: string; search?: string; view?: "list" | "grid" }): string {
    return buildUrlWithParams("/documentos", {
      folder: opts?.folder || undefined,
      search: opts?.search?.trim() ? opts.search : undefined,
      view: opts?.view === "grid" ? "grid" : undefined,
    });
  },

  proyectoDocumentos(
    proyectoId: string,
    opts?: { folder?: string; search?: string; view?: "list" | "grid" },
  ): string {
    return buildUrlWithParams(`/proyecto/${proyectoId}/documentos`, {
      folder: opts?.folder || undefined,
      search: opts?.search?.trim() ? opts.search : undefined,
      view: opts?.view === "grid" ? "grid" : undefined,
    });
  },

  salesDocumentos(opts?: { folder?: string; search?: string; view?: "list" | "grid" }): string {
    return buildUrlWithParams("/sales/documentos", {
      folder: opts?.folder || undefined,
      search: opts?.search?.trim() ? opts.search : undefined,
      view: opts?.view === "grid" ? "grid" : undefined,
    });
  },

  salesProyectoDocumentos(
    salesProyectoId: string,
    opts?: { folder?: string; search?: string; view?: "list" | "grid" },
  ): string {
    return buildUrlWithParams(`/sales-proyecto/${salesProyectoId}/documentos`, {
      folder: opts?.folder || undefined,
      search: opts?.search?.trim() ? opts.search : undefined,
      view: opts?.view === "grid" ? "grid" : undefined,
    });
  },
};
