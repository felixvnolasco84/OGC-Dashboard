import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { Ban, CheckCircle2, Copy, FileText, History, Pencil, Plus, RotateCcw } from "lucide-react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { DocumentPreviewDialog, type PreviewDocumentItem } from "@/components/documents/DocumentPreviewDialog";
import { EntityHistoryTimeline } from "@/components/history/EntityHistoryTimeline";
import { parseOgcAuditDiff } from "@/components/history/historyFormatters";
import type { TimelineActionTone, TimelineHistoryItem } from "@/components/history/historyTypes";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { formatCurrency } from "@/lib/format";

export type OgcAuditMovementSummary = {
  _id: Id<"ogc_movimientos">;
  tipo: string;
  categoria: string;
  monto: number;
  moneda: string;
  fecha: string;
  descripcion?: string;
};

const OGC_ACTION_META: Record<string, { label: string; tone: TimelineActionTone; icon: typeof History }> = {
  created: { label: "Creación", tone: "success", icon: Plus },
  updated: { label: "Edición", tone: "info", icon: Pencil },
  recategorized: { label: "Recategorización", tone: "warning", icon: Pencil },
  invoice_evidence_updated: { label: "Factura / Comprobante", tone: "info", icon: FileText },
  voided: { label: "Anulación", tone: "danger", icon: Ban },
  reconciled: { label: "Conciliación", tone: "success", icon: CheckCircle2 },
  unreconciled: { label: "Desconciliación", tone: "warning", icon: RotateCcw },
  marked_duplicate: { label: "Marcado como duplicado", tone: "warning", icon: Copy },
};

export function OgcMovementAuditSheet({
  movement,
  projectNameById,
  onClose,
}: {
  movement: OgcAuditMovementSummary | null;
  projectNameById?: ReadonlyMap<string, string>;
  onClose: () => void;
}) {
  const [previewIndex, setPreviewIndex] = useState(0);
  const [previewOpen, setPreviewOpen] = useState(false);

  const auditRows = useQuery(
    api.ogc_movimientos.getAudit,
    movement ? { movimiento_id: movement._id } : "skip",
  );
  const proofHistory = useQuery(
    api.ogc_movimientos.getInvoiceProofHistory,
    movement && movement.tipo === "ingreso" ? { movimiento_id: movement._id } : "skip",
  );

  const previewItems = useMemo<PreviewDocumentItem[]>(
    () =>
      (proofHistory ?? []).map((entry) => ({
        id: entry._id,
        name: entry.nombre,
        url: entry.url,
        mimeType: entry.type,
        size: entry.size,
        subtitle: entry.referencia ? `Folio ${entry.referencia}` : undefined,
      })),
    [proofHistory],
  );

  const timelineItems = useMemo<TimelineHistoryItem[] | undefined>(() => {
    if (!auditRows) return undefined;

    const auditItems: TimelineHistoryItem[] = auditRows.map((row) => {
      const meta = OGC_ACTION_META[row.action] ?? {
        label: row.action,
        tone: "neutral" as const,
        icon: History,
      };
      return {
        id: row._id,
        action: row.action,
        actionLabel: meta.label,
        tone: meta.tone,
        icon: meta.icon,
        title: meta.label,
        actorName: row.actor_name,
        timestamp: row.created_at,
        reason: row.reason,
        changes: parseOgcAuditDiff(row.before_json, row.after_json, projectNameById),
      };
    });

    const proofItems: TimelineHistoryItem[] = (proofHistory ?? []).map((proof, index) => ({
      id: `proof-${proof._id}`,
      action: "proof_version",
      actionLabel: "Versión de comprobante",
      tone: "info",
      icon: FileText,
      title: `Comprobante reemplazado: ${proof.nombre}`,
      subtitle: proof.referencia ? `Folio ${proof.referencia}` : undefined,
      actorName: proof.replaced_by_name,
      timestamp: proof.replaced_at,
      attachments: [
        {
          id: proof._id,
          name: proof.nombre,
          url: proof.url,
          size: proof.size,
          onPreview: proof.url
            ? () => {
                setPreviewIndex(index);
                setPreviewOpen(true);
              }
            : undefined,
        },
      ],
    }));

    return [...auditItems, ...proofItems].sort((a, b) => b.timestamp - a.timestamp);
  }, [auditRows, projectNameById, proofHistory]);

  return (
    <>
      <Sheet open={Boolean(movement)} onOpenChange={(open) => !open && onClose()}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
          <SheetHeader>
            <SheetTitle className="flex items-center gap-2 text-left">
              <History className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              Auditoría del movimiento OGC
            </SheetTitle>
            {movement && (
              <SheetDescription className="text-left">
                {movement.categoria} · {formatCurrency(movement.monto, movement.moneda)} · {movement.fecha}
                {movement.descripcion ? ` — ${movement.descripcion}` : ""}
              </SheetDescription>
            )}
          </SheetHeader>

          <div className="mt-6">
            <EntityHistoryTimeline
              items={timelineItems}
              loading={auditRows === undefined}
              emptyMessage="No hay registros de auditoría para este movimiento."
            />
          </div>
        </SheetContent>
      </Sheet>

      <DocumentPreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        items={previewItems}
        initialIndex={previewIndex}
      />
    </>
  );
}
