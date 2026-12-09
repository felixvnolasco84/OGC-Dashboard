import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { useQuery } from "convex/react";
import { Toaster } from "sonner";
import { TooltipProvider } from "../../src/components/ui/tooltip";
import { ProjectAuditSheet } from "../../src/components/history/ProjectAuditSheet";
import { EntityChangeHistoryDialog } from "../../src/components/history/EntityChangeHistoryDialog";
import { EntityChangeHistoryPanel } from "../../src/components/history/EntityChangeHistoryPanel";
import { DocumentHistoryDialog } from "../../src/components/documents/DocumentHistoryDialog";
import { OgcMovementAuditSheet } from "../../src/pages/ProfitAndLoss/OgcMovementAuditSheet";
import { OgcInvoiceEvidenceDialog } from "../../src/components/modals/ogc-invoice-evidence-dialog";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { getSamplePdfUrl } from "./convex-stub";
import "../../src/index.css";
import "../../src/responsive.css";

function ProjectAuditEvidenceView() {
  return (
    <div className="min-h-screen bg-background">
      <ProjectAuditSheet
        open
        onOpenChange={() => undefined}
        proyectoId={"proy-larena" as Id<"desarrollos">}
        projectName="Torre Larena · Obra"
      />
    </div>
  );
}

function OgcAuditEvidenceView() {
  const projectNames = new Map<string, string>([["proy-larena", "Torre Larena"]]);
  return (
    <div className="min-h-screen bg-background">
      <OgcMovementAuditSheet
        movement={{
          _id: "ogc-mov-1" as Id<"ogc_movimientos">,
          tipo: "ingreso",
          categoria: "HONORARIOS",
          monto: 185000,
          moneda: "MXN",
          fecha: "05/12/2026",
          descripcion: "Honorarios gerencia mensualidad 08 (ajuste)",
        }}
        projectNameById={projectNames}
        onClose={() => undefined}
      />
    </div>
  );
}

function PartidaHistoryEvidenceView() {
  return (
    <div className="min-h-screen bg-background">
      <EntityChangeHistoryDialog
        open
        onOpenChange={() => undefined}
        title="Historial · Varilla 3/8"
        subtitle="Estructura › Acero › Varilla 3/8"
        entityType="partida"
        entityId="partida-varilla"
        currency="MXN"
      />
    </div>
  );
}

function PlanTabsEvidenceView() {
  const revisions = useQuery(api.planos.getRevisions, {
    plano_id: "plano-a101" as Id<"planos">,
  });

  return (
    <div className="min-h-screen bg-background">
      <DocumentHistoryDialog
        open
        onOpenChange={() => undefined}
        title="Revisiones · Planta Baja Arquitectónica"
        subtitle="Consulta versiones anteriores del plano, cambios de metadatos y anotaciones."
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
        onReplaceFile={async () => undefined}
        changeHistoryTabLabel="Cambios y anotaciones"
        changeHistoryContent={
          <EntityChangeHistoryPanel
            entityType="plano"
            entityId="plano-a101"
            compact
            squareModal
          />
        }
      />
    </div>
  );
}

function OgcInvoiceVersionsEvidenceView() {
  return (
    <div className="min-h-screen bg-background">
      <OgcInvoiceEvidenceDialog
        open
        hideTrigger
        onOpenChange={() => undefined}
        movement={{
          _id: "ogc-mov-1" as Id<"ogc_movimientos">,
          tipo: "ingreso",
          status: "activo",
          factura_referencia: "HON-2026-089",
          factura_comprobante: {
            storage_id: "st-proof-2" as Id<"_storage">,
            nombre: "Factura_Honorarios_Timbrada_v2.pdf",
            type: "application/pdf",
            size: 512400,
            uploaded_at: Date.UTC(2026, 11, 7, 17, 15),
          },
        }}
      />
    </div>
  );
}

function EvidenceApp() {
  const view = new URLSearchParams(window.location.search).get("view") || "project-audit";

  return (
    <MemoryRouter>
      <TooltipProvider>
        {view === "project-audit" && <ProjectAuditEvidenceView />}
        {view === "ogc-audit" && <OgcAuditEvidenceView />}
        {view === "partida-history" && <PartidaHistoryEvidenceView />}
        {view === "plan-tabs" && <PlanTabsEvidenceView />}
        {view === "ogc-invoice-versions" && <OgcInvoiceVersionsEvidenceView />}
        <Toaster />
      </TooltipProvider>
    </MemoryRouter>
  );
}

createRoot(document.getElementById("root")!).render(<EvidenceApp />);
