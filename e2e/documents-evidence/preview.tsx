import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router";
import { Toaster } from "sonner";
import { TooltipProvider } from "../../src/components/ui/tooltip";
import SalesProyectoDocumentosPage from "../../src/pages/SalesProyectoDocumentos/SalesProyectoDocumentosPage";
import UploadSalesProyectoDocumentsModal from "../../src/components/modals/upload-sales-proyecto-documents-modal";
import { DocumentHistoryDialog } from "../../src/components/documents/DocumentHistoryDialog";
import { useUploadSalesProyectoDocumentsModal } from "../../src/hooks/upload-sales-proyecto-documents-modal";
import { PLAN_UPLOAD_RULE } from "../../src/lib/attachments";
import type { Id } from "../../convex/_generated/dataModel";
import { getSamplePdfUrl } from "./convex-stub";
import { api } from "../../convex/_generated/api";
import { useQuery } from "convex/react";
import "../../src/index.css";
import "../../src/responsive.css";

function DocHistoryEvidenceView() {
  const historyRows = useQuery(api.documentos.getDocumentHistory, {
    documento_id: "doc-1" as Id<"documentos">,
  });

  return (
    <div className="min-h-screen bg-background">
      <DocumentHistoryDialog
        open
        onOpenChange={() => undefined}
        title="Contrato_Compraventa_Depto402.pdf"
        subtitle="Historial de versiones y reemplazo de archivo"
        currentFile={{
          name: "Contrato_Compraventa_Depto402.pdf",
          url: getSamplePdfUrl(),
          mimeType: "application/pdf",
          typeLabel: "Contrato",
          size: 1480200,
          updatedAt: Date.UTC(2026, 11, 7, 16, 30),
        }}
        versions={
          historyRows
            ? historyRows.map((entry: any) => ({
                id: entry._id,
                name: entry.nombre,
                url: entry.url,
                mimeType: entry.mime_type,
                typeLabel: entry.type,
                size: entry.size,
                replacedAt: entry.replaced_at,
                replacedByName: entry.replaced_by_name,
              }))
            : undefined
        }
        canReplace
        onReplaceFile={async () => undefined}
      />
    </div>
  );
}

function PlanRevisionsEvidenceView() {
  const revisions = useQuery(api.planos.getRevisions, {
    plano_id: "plano-1" as Id<"planos">,
  });

  return (
    <div className="min-h-screen bg-background">
      <DocumentHistoryDialog
        open
        onOpenChange={() => undefined}
        title="Revisiones · Planta Baja Arquitectónica"
        subtitle="Consulta versiones anteriores del plano o sube una nueva revisión."
        currentFile={{
          name: "A-101_Planta_Baja_RevC.pdf",
          url: getSamplePdfUrl(),
          mimeType: "application/pdf",
          revision: "Rev. C",
          size: 5120000,
          updatedAt: Date.UTC(2026, 11, 7, 15, 0),
        }}
        versions={
          revisions
            ? revisions.map((entry: any) => ({
                id: entry._id,
                name: entry.nombre_archivo,
                url: entry.url,
                mimeType: entry.type,
                size: entry.size,
                revision: entry.revision,
                note: entry.nota,
                replacedAt: entry.replaced_at,
                replacedByName: entry.replaced_by_name,
              }))
            : undefined
        }
        canReplace
        showRevisionFields
        defaultRevision="Rev. C"
        validationRule={PLAN_UPLOAD_RULE}
        onReplaceFile={async () => undefined}
      />
    </div>
  );
}

function UploadModalEvidenceView() {
  useEffect(() => {
    const samplePdf = new File(["%PDF-1.4\n"], "Escritura_Depto402.pdf", {
      type: "application/pdf",
    });
    const sampleXml = new File(["<cfdi/>"], "Factura_FAC2026_402.xml", {
      type: "application/xml",
    });
    useUploadSalesProyectoDocumentsModal
      .getState()
      .onOpen("sales-1" as Id<"sales_projects">, {
        transactionId: "stx-1" as Id<"sales_transacciones">,
        folderId: "folder-contratos" as Id<"document_folders">,
        files: [samplePdf, sampleXml],
      });
  }, []);

  return (
    <div className="min-h-screen bg-background">
      <UploadSalesProyectoDocumentsModal />
    </div>
  );
}

function EvidenceApp() {
  const params = new URLSearchParams(window.location.search);
  const view = params.get("view") || "sales-manager";

  return (
    <TooltipProvider>
      <MemoryRouter initialEntries={["/sales-proyecto/sales-1/documentos"]}>
        <Routes>
          <Route
            path="/sales-proyecto/:salesProyectoId/documentos"
            element={
              view === "doc-history" ? (
                <DocHistoryEvidenceView />
              ) : view === "plan-revisions" ? (
                <PlanRevisionsEvidenceView />
              ) : view === "upload-modal" ? (
                <UploadModalEvidenceView />
              ) : (
                <SalesProyectoDocumentosPage />
              )
            }
          />
        </Routes>
      </MemoryRouter>
      <Toaster />
    </TooltipProvider>
  );
}

createRoot(document.getElementById("root")!).render(<EvidenceApp />);
