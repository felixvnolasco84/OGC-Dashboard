import { useMemo, useSyncExternalStore } from "react";
import { getFunctionName } from "convex/server";
import { jsPDF } from "jspdf";

type Row = Record<string, any>;

let tick = 0;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const publish = () => {
  tick += 1;
  listeners.forEach((listener) => listener());
};

let cachedPdfUrl: string | null = null;
export function getSamplePdfUrl(): string {
  if (cachedPdfUrl) return cachedPdfUrl;
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  doc.setFillColor(245, 245, 243);
  doc.rect(36, 36, 540, 720, "F");
  doc.setDrawColor(40, 40, 34);
  doc.rect(36, 36, 540, 720);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text("COMPROBANTE FISCAL DIGITAL · HON-2026-089", 64, 88);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.text("Proyecto: Torre Larena · Honorarios de Gerencia de Obra", 64, 118);
  doc.text("Monto conciliado: $185,000.00 MXN", 64, 142);
  cachedPdfUrl = doc.output("datauristring");
  return cachedPdfUrl;
}

const currentUser = {
  _id: "user-ana",
  clerkId: "clerk-ana",
  name: "Ana López",
  email: "ana.lopez@ogc.mx",
  role: "admin",
  identity_incomplete: false,
};

const now = Date.UTC(2026, 11, 7, 19, 15);

const projectAuditRows = [
  {
    _id: "hist-proj-1",
    entity_type: "partida",
    entity_id: "partida-varilla",
    entity_label: "Estructura › Acero › Varilla 3/8",
    proyecto: "proy-larena",
    action: "updated",
    changes: [
      { field: "presupuesto_aprobado", old_value: "480000", new_value: "545000" },
      { field: "precio_unitario", old_value: "24000", new_value: "27250" },
    ],
    actor_id: "user-ana",
    actor_name: "Ana López",
    created_at: now - 35 * 60000,
  },
  {
    _id: "hist-proj-2",
    entity_type: "transaccion",
    entity_id: "tx-102",
    entity_label: "FAC-2026-418",
    proyecto: "proy-larena",
    action: "status_changed",
    changes: [
      { field: "status", old_value: "Por pagar", new_value: "Pagado" },
      { field: "concepto:Estructura › Acero › Varilla 3/8", old_value: "118000", new_value: "125400" },
    ],
    actor_id: "user-roberto",
    actor_name: "Roberto Díaz",
    created_at: now - 3 * 3600000,
  },
  {
    _id: "hist-proj-3",
    entity_type: "plano",
    entity_id: "plano-a101",
    entity_label: "Planta Baja Arquitectónica",
    proyecto: "proy-larena",
    action: "file_replaced",
    reason: "Actualización de ejes estructurales tras RFI-014",
    changes: [
      { field: "nombre_archivo", old_value: "A-101_Planta_Baja_RevB.pdf", new_value: "A-101_Planta_Baja_RevC.pdf" },
      { field: "revision", old_value: "Rev. B", new_value: "Rev. C" },
    ],
    actor_id: "user-luis",
    actor_name: "Luis Pérez",
    created_at: now - 8 * 3600000,
  },
  {
    _id: "hist-proj-4",
    entity_type: "ingreso",
    entity_id: "ing-22",
    entity_label: "Ministración de obra #06",
    proyecto: "proy-larena",
    action: "file_replaced",
    changes: [
      { field: "documento", old_value: "Ficha_Deposito_Borrador.pdf", new_value: "Comprobante_SPEI_882410.pdf" },
    ],
    actor_id: "user-roberto",
    actor_name: "Roberto Díaz",
    created_at: now - 26 * 3600000,
  },
];

const partidaHistoryRows = [
  {
    _id: "hist-part-3",
    entity_type: "partida",
    entity_id: "partida-varilla",
    entity_label: "Estructura › Acero › Varilla 3/8",
    proyecto: "proy-larena",
    action: "updated",
    changes: [
      { field: "presupuesto_aprobado", old_value: "480000", new_value: "545000" },
      { field: "precio_unitario", old_value: "24000", new_value: "27250" },
    ],
    actor_id: "user-ana",
    actor_name: "Ana López",
    created_at: now - 35 * 60000,
  },
  {
    _id: "hist-part-2",
    entity_type: "partida",
    entity_id: "partida-varilla",
    entity_label: "Estructura › Acero › Varilla 3/8",
    proyecto: "proy-larena",
    action: "updated",
    changes: [
      { field: "cantidad", old_value: "18", new_value: "20" },
      { field: "presupuesto_aprobado", old_value: "432000", new_value: "480000" },
    ],
    actor_id: "user-luis",
    actor_name: "Luis Pérez",
    created_at: now - 3 * 86400000,
  },
  {
    _id: "hist-part-1",
    entity_type: "partida",
    entity_id: "partida-varilla",
    entity_label: "Estructura › Acero › Varilla 3/8",
    proyecto: "proy-larena",
    action: "created",
    changes: [
      { field: "presupuesto_original", new_value: "432000" },
      { field: "presupuesto_aprobado", new_value: "432000" },
      { field: "unidad", new_value: "ton" },
    ],
    actor_id: "user-ana",
    actor_name: "Ana López",
    created_at: now - 14 * 86400000,
  },
];

const planoHistoryRows = [
  {
    _id: "hist-plan-4",
    entity_type: "plano",
    entity_id: "plano-a101",
    entity_label: "Planta Baja Arquitectónica",
    proyecto: "proy-larena",
    action: "annotation_resolved",
    reason: "Verificar cota de eje C-4 en vestíbulo principal",
    changes: [
      { field: "anotacion_status", old_value: "Abierta", new_value: "Resuelta" },
    ],
    actor_id: "user-ana",
    actor_name: "Ana López",
    created_at: now - 45 * 60000,
  },
  {
    _id: "hist-plan-3",
    entity_type: "plano",
    entity_id: "plano-a101",
    entity_label: "Planta Baja Arquitectónica",
    proyecto: "proy-larena",
    action: "file_replaced",
    reason: "Actualización de ejes estructurales tras RFI-014",
    changes: [
      { field: "nombre_archivo", old_value: "A-101_Planta_Baja_RevB.pdf", new_value: "A-101_Planta_Baja_RevC.pdf" },
      { field: "revision", old_value: "Rev. B", new_value: "Rev. C" },
    ],
    actor_id: "user-luis",
    actor_name: "Luis Pérez",
    created_at: now - 8 * 3600000,
  },
  {
    _id: "hist-plan-2",
    entity_type: "plano",
    entity_id: "plano-a101",
    entity_label: "Planta Baja Arquitectónica",
    proyecto: "proy-larena",
    action: "status_changed",
    changes: [
      { field: "status", old_value: "Borrador", new_value: "Vigente" },
    ],
    actor_id: "user-ana",
    actor_name: "Ana López",
    created_at: now - 4 * 86400000,
  },
  {
    _id: "hist-plan-1",
    entity_type: "plano",
    entity_id: "plano-a101",
    entity_label: "Planta Baja Arquitectónica",
    proyecto: "proy-larena",
    action: "created",
    changes: [
      { field: "numero", new_value: "A-101" },
      { field: "disciplina", new_value: "Arquitectura" },
      { field: "revision", new_value: "Rev. A" },
    ],
    actor_id: "user-luis",
    actor_name: "Luis Pérez",
    created_at: now - 10 * 86400000,
  },
];

const ogcAuditRows = [
  {
    _id: "ogc-audit-3",
    movimiento_id: "ogc-mov-1",
    action: "reconciled",
    reason: "Conciliado contra estado de cuenta BBVA noviembre",
    before_json: JSON.stringify({
      tipo: "ingreso",
      categoria: "HONORARIOS",
      monto: 185000,
      moneda: "MXN",
      fecha: "05/12/2026",
      proyecto: "proy-larena",
      reconciled: false,
      reconciliation_reference: "",
    }),
    after_json: JSON.stringify({
      tipo: "ingreso",
      categoria: "HONORARIOS",
      monto: 185000,
      moneda: "MXN",
      fecha: "05/12/2026",
      proyecto: "proy-larena",
      reconciled: true,
      reconciliation_reference: "BBVA-NOV-8812",
    }),
    actor_id: "user-roberto",
    actor_name: "Roberto Díaz",
    created_at: now - 25 * 60000,
  },
  {
    _id: "ogc-audit-2",
    movimiento_id: "ogc-mov-1",
    action: "invoice_evidence_updated",
    before_json: JSON.stringify({
      tipo: "ingreso",
      categoria: "HONORARIOS",
      monto: 185000,
      moneda: "MXN",
      factura_referencia: "HON-2026-088",
      factura_comprobante: { nombre: "Factura_Honorarios_v1.pdf", size: 418200 },
    }),
    after_json: JSON.stringify({
      tipo: "ingreso",
      categoria: "HONORARIOS",
      monto: 185000,
      moneda: "MXN",
      factura_referencia: "HON-2026-089",
      factura_comprobante: { nombre: "Factura_Honorarios_Timbrada_v2.pdf", size: 512400 },
    }),
    actor_id: "user-ana",
    actor_name: "Ana López",
    created_at: now - 2 * 3600000,
  },
  {
    _id: "ogc-audit-1",
    movimiento_id: "ogc-mov-1",
    action: "updated",
    reason: "Ajuste de monto conforme a estimación aprobada",
    before_json: JSON.stringify({
      tipo: "ingreso",
      categoria: "HONORARIOS",
      monto: 170000,
      moneda: "MXN",
      fecha: "05/12/2026",
      proyecto: "proy-larena",
      descripcion: "Honorarios gerencia mensualidad 08",
    }),
    after_json: JSON.stringify({
      tipo: "ingreso",
      categoria: "HONORARIOS",
      monto: 185000,
      moneda: "MXN",
      fecha: "05/12/2026",
      proyecto: "proy-larena",
      descripcion: "Honorarios gerencia mensualidad 08 (ajuste)",
    }),
    actor_id: "user-ana",
    actor_name: "Ana López",
    created_at: now - 1 * 86400000,
  },
];

export function useConvexAuth() {
  return { isAuthenticated: true, isLoading: false };
}

export function useQuery(
  reference: Parameters<typeof getFunctionName>[0],
  args?: unknown,
) {
  useSyncExternalStore(subscribe, () => tick);
  const name = getFunctionName(reference);
  return useMemo(() => {
    if (args === "skip") return undefined;
    switch (name) {
      case "users:getCurrentUser":
        return currentUser;
      case "changeHistory:getProjectAuditHistory":
        return projectAuditRows;
      case "changeHistory:getEntityHistory": {
        const typedArgs = args as { entity_type?: string } | undefined;
        if (typedArgs?.entity_type === "plano") return planoHistoryRows;
        return partidaHistoryRows;
      }
      case "ogc_movimientos:getAudit":
        return ogcAuditRows;
      case "ogc_movimientos:getInvoiceProofUrl":
        return getSamplePdfUrl();
      case "ogc_movimientos:getInvoiceProofHistory":
        return [
          {
            _id: "proof-v1",
            nombre: "Factura_Honorarios_v1.pdf",
            type: "application/pdf",
            size: 418200,
            referencia: "HON-2026-088",
            replaced_at: now - 2 * 3600000,
            replaced_by_name: "Ana López",
            url: getSamplePdfUrl(),
          },
          {
            _id: "proof-v0",
            nombre: "Prefactura_Borrador_088.pdf",
            type: "application/pdf",
            size: 312900,
            referencia: "PRE-088",
            replaced_at: now - 30 * 3600000,
            replaced_by_name: "Roberto Díaz",
            url: getSamplePdfUrl(),
          },
        ];
      case "planos:getRevisions":
        return [
          {
            _id: "rev-2",
            nombre_archivo: "A-101_Planta_Baja_RevB.pdf",
            revision: "Rev. B",
            type: "application/pdf",
            size: 4820000,
            nota: "Ajuste de ejes estructurales en módulo B",
            url: getSamplePdfUrl(),
            replaced_at: now - 48 * 3600000,
            replaced_by_name: "Luis Pérez",
          },
          {
            _id: "rev-1",
            nombre_archivo: "A-101_Planta_Baja_RevA.pdf",
            revision: "Rev. A",
            type: "application/pdf",
            size: 4610000,
            nota: "Emisión inicial para licitación",
            url: getSamplePdfUrl(),
            replaced_at: now - 168 * 3600000,
            replaced_by_name: "Ana López",
          },
        ];
      default:
        return [];
    }
  }, [name, args === "skip", JSON.stringify(args)]);
}

export function useMutation(reference: Parameters<typeof getFunctionName>[0]) {
  const name = getFunctionName(reference);
  return useMemo(
    () => async (_args: Row) => {
      publish();
      if (name === "ogc_movimientos:generateUploadUrl") {
        return "https://example.test/upload";
      }
      return { ok: true };
    },
    [name],
  );
}
