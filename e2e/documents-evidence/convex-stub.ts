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
  doc.setFontSize(18);
  doc.text("CONTRATO DE COMPRAVENTA · DEPTO 402", 64, 88);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.text("Proyecto: Torre Larena · Ventas   |   Cliente: Grupo Inmobiliario Del Valle", 64, 114);
  doc.line(64, 132, 548, 132);
  doc.text("CLÁUSULA PRIMERA. Objeto de la operación", 64, 166);
  doc.text("El presente documento formaliza la adquisición de la unidad privativa 402 en Torre Larena,", 64, 188);
  doc.text("incluyendo dos cajones de estacionamiento y bodega asignada conforme al plano anexo.", 64, 206);
  doc.text("CLÁUSULA SEGUNDA. Monto y calendario de pagos", 64, 248);
  doc.text("Enganche 30%: $1,350,000.00 MXN (Comprobante SPEI #984122)", 64, 270);
  doc.text("Mensualidades obra (18): $2,250,000.00 MXN", 64, 288);
  doc.text("Liquidación a escrituración: $900,000.00 MXN", 64, 306);
  doc.setDrawColor(140, 140, 130);
  doc.rect(64, 344, 484, 140);
  doc.text("Resumen de validación documental", 80, 372);
  doc.text("• Identificación oficial y constancia fiscal verificadas", 80, 398);
  doc.text("• Comprobante de enganche conciliado en Tesorería", 80, 420);
  doc.text("• Revisión legal aprobada — Versión vigente v3", 80, 442);
  doc.text("Página 1 de 2", 480, 726);

  doc.addPage();
  doc.setDrawColor(40, 40, 34);
  doc.rect(36, 36, 540, 720);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.text("ANEXO DE FIRMAS Y AUTORIZACIONES", 64, 88);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.text("Representante Legal OGC · Ana López", 64, 140);
  doc.text("Comprador · Grupo Inmobiliario Del Valle S.A. de C.V.", 64, 180);
  doc.text("Página 2 de 2", 480, 726);

  cachedPdfUrl = doc.output("datauristring");
  return cachedPdfUrl;
}

const sampleImageSvg =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="620" viewBox="0 0 960 620"><rect width="960" height="620" fill="#f5f5f3"/><rect x="80" y="70" width="800" height="480" fill="#ffffff" stroke="#3d3d3a" stroke-width="3"/><path d="M160 440V160H520V440M520 260H780V440" fill="none" stroke="#181816" stroke-width="4"/><text x="160" y="130" font-family="sans-serif" font-size="22" fill="#181816">PLANTA ARQUITECTÓNICA · NIVEL 4</text></svg>`,
  );

const currentUser = {
  _id: "user-ana",
  clerkId: "clerk-ana",
  name: "Ana López",
  email: "ana.lopez@ogc.mx",
  role: "admin",
  identity_incomplete: false,
};

const salesProjects = [
  { _id: "sales-1", nombre: "Torre Larena · Ventas" },
  { _id: "sales-2", nombre: "Residencial Norte · Ventas" },
];

const now = Date.UTC(2026, 11, 7, 18, 30);

const folders = [
  {
    _id: "folder-root",
    nombre: "Torre Larena · Ventas",
    system_kind: "project_root",
    sales_proyecto: "sales-1",
    created_at: now - 30 * 86400000,
  },
  {
    _id: "folder-contratos",
    nombre: "Contratos",
    system_kind: "document_type",
    type_key: "contrato",
    parent_folder_id: "folder-root",
    sales_proyecto: "sales-1",
    created_at: now - 25 * 86400000,
    updated_at: now - 2 * 86400000,
  },
  {
    _id: "folder-facturas",
    nombre: "Facturas",
    system_kind: "document_type",
    type_key: "factura",
    parent_folder_id: "folder-root",
    sales_proyecto: "sales-1",
    created_at: now - 24 * 86400000,
    updated_at: now - 4 * 86400000,
  },
  {
    _id: "folder-comprobantes",
    nombre: "Comprobantes",
    system_kind: "document_type",
    type_key: "comprobante",
    parent_folder_id: "folder-root",
    sales_proyecto: "sales-1",
    created_at: now - 20 * 86400000,
    updated_at: now - 1 * 86400000,
  },
  {
    _id: "folder-escrituras",
    nombre: "Escrituras y Notaría",
    parent_folder_id: "folder-contratos",
    sales_proyecto: "sales-1",
    created_at: now - 12 * 86400000,
    updated_at: now - 3 * 86400000,
  },
];

const salesTransactions = [
  {
    _id: "stx-1",
    sales_proyecto: "sales-1",
    fecha: "04/12/2026",
    tipo_pago: "Transferencia",
    monto_total: 1350000,
    nombre_cliente: "Grupo Inmobiliario Del Valle",
    factura: "FAC-2026-402",
    codigo_referencia: "SPEI-984122",
  },
  {
    _id: "stx-2",
    sales_proyecto: "sales-1",
    fecha: "01/12/2026",
    tipo_pago: "Transferencia",
    monto_total: 420000,
    nombre_cliente: "Arq. Mariana Solís",
    factura: "FAC-2026-398",
    codigo_referencia: "SPEI-983410",
  },
];

function buildDocuments() {
  const pdfUrl = getSamplePdfUrl();
  return [
    {
      _id: "doc-1",
      nombre: "Contrato_Compraventa_Depto402.pdf",
      descripcion: "Contrato firmado y validado por jurídico",
      type: "Contrato",
      size: 1480200,
      mime_type: "application/pdf",
      url: pdfUrl,
      folder_id: "folder-contratos",
      sales_proyecto: "sales-1",
      sales_transaccion_id: "stx-1",
      uploaded_at: now - 2 * 3600000,
      _creationTime: now - 2 * 3600000,
    },
    {
      _id: "doc-2",
      nombre: "Planta_Unidad_402.svg",
      descripcion: "Plano anexo de unidad privativa",
      type: "Otro",
      size: 428000,
      mime_type: "image/svg+xml",
      url: sampleImageSvg,
      folder_id: "folder-contratos",
      sales_proyecto: "sales-1",
      sales_transaccion_id: "stx-1",
      uploaded_at: now - 18 * 3600000,
      _creationTime: now - 18 * 3600000,
    },
    {
      _id: "doc-3",
      nombre: "Comprobante_Enganche_SPEI_984122.pdf",
      descripcion: "Pago inicial 30% Depto 402",
      type: "Comprobante",
      size: 612400,
      mime_type: "application/pdf",
      url: pdfUrl,
      folder_id: "folder-comprobantes",
      sales_proyecto: "sales-1",
      sales_transaccion_id: "stx-1",
      uploaded_at: now - 36 * 3600000,
      _creationTime: now - 36 * 3600000,
    },
    {
      _id: "doc-4",
      nombre: "CFDI_FAC_2026_402.xml",
      descripcion: "XML timbrado de factura de enganche",
      type: "Factura",
      size: 24500,
      mime_type: "application/xml",
      url: "data:application/xml;charset=utf-8,%3Ccfdi%3AComprobante%20Folio%3D%22402%22/%3E",
      folder_id: "folder-facturas",
      sales_proyecto: "sales-1",
      sales_transaccion_id: "stx-1",
      uploaded_at: now - 48 * 3600000,
      _creationTime: now - 48 * 3600000,
    },
  ];
}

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
    const docs = buildDocuments();
    switch (name) {
      case "users:getCurrentUser":
        return currentUser;
      case "sales_projects:getById":
        return salesProjects[0];
      case "sales_projects:getAll":
        return salesProjects;
      case "sales_transacciones_queries:getBySalesProyecto":
        return salesTransactions;
      case "documentos:getSalesProjectFileManagerMetadata":
        return {
          projectRootFolderId: "folder-root",
          folders,
          documentCountsByFolder: {
            "folder-root": 0,
            "folder-contratos": 2,
            "folder-comprobantes": 1,
            "folder-facturas": 1,
            "folder-escrituras": 0,
          },
          proyectos: [],
          salesProjects,
        };
      case "documentos:listFileManagerDocuments": {
        const folderId = (args as { folder_id?: string } | undefined)?.folder_id;
        const filtered = folderId
          ? docs.filter((item) => item.folder_id === folderId)
          : docs;
        return {
          documents: filtered,
          transacciones: [],
          salesTransacciones: salesTransactions,
          total: filtered.length,
          totalSize: filtered.reduce((sum, item) => sum + (item.size || 0), 0),
          documentTypes: ["Comprobante", "Contrato", "Factura", "Otro"],
          page: 1,
          pageSize: 25,
          totalPages: 1,
        };
      }
      case "documentos:getDocumentHistory":
        return [
          {
            _id: "hist-2",
            nombre: "Contrato_Compraventa_Depto402_v2.pdf",
            type: "Contrato",
            size: 1412000,
            mime_type: "application/pdf",
            url: getSamplePdfUrl(),
            replaced_at: now - 26 * 3600000,
            replaced_by_name: "Ana López",
          },
          {
            _id: "hist-1",
            nombre: "Contrato_Compraventa_Depto402_Borrador.pdf",
            type: "Contrato",
            size: 1185000,
            mime_type: "application/pdf",
            url: getSamplePdfUrl(),
            replaced_at: now - 96 * 3600000,
            replaced_by_name: "Roberto Díaz",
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
            nota: "Ajuste de ejes estructurales en módulo B tras RFI-014",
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
            nota: "Emisión inicial para licitación de obra",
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
      if (name === "documentos:generateUploadUrl") {
        return "https://example.test/upload";
      }
      return { success: true };
    },
    [name],
  );
}
