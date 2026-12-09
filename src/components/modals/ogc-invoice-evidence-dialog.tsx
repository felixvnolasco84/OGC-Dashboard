import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Doc } from "../../../convex/_generated/dataModel";
import { hasIncomeManagementAccess } from "../../../convex/ingresoRules";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DocumentPreviewDialog, type PreviewDocumentItem } from "@/components/documents/DocumentPreviewDialog";
import { formatDateTime, formatFileSize } from "@/lib/format";
import {
  OGC_INVOICE_FILE_ACCEPT,
  uploadOgcInvoiceProof,
  validateOgcInvoiceFile,
} from "@/lib/ogcInvoiceEvidence";
import { Download, Eye, FileText, History, Loader2 } from "lucide-react";
import { toast } from "sonner";

export type InvoiceEvidenceMovement = Pick<
  Doc<"ogc_movimientos">,
  "_id" | "tipo" | "status" | "factura_referencia" | "factura_comprobante"
>;

export function OgcInvoiceEvidenceDialog({
  movement,
  compact = false,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  hideTrigger = false,
}: {
  movement: InvoiceEvidenceMovement;
  compact?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  hideTrigger?: boolean;
}) {
  const currentUser = useQuery(api.users.getCurrentUser);
  const canManageIngresos = hasIncomeManagementAccess(currentUser);
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const [reference, setReference] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [removeProof, setRemoveProof] = useState(false);
  const [saving, setSaving] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewIndex, setPreviewIndex] = useState(0);
  const generateUploadUrl = useMutation(api.ogc_movimientos.generateUploadUrl);
  const setInvoiceEvidence = useMutation(api.ogc_movimientos.setInvoiceEvidence);
  const proofUrl = useQuery(
    api.ogc_movimientos.getInvoiceProofUrl,
    open && movement.factura_comprobante ? { movimiento_id: movement._id } : "skip",
  );
  const proofHistory = useQuery(
    api.ogc_movimientos.getInvoiceProofHistory,
    open ? { movimiento_id: movement._id } : "skip",
  );
  const active = !movement.status || movement.status === "activo";
  const canEdit = active && canManageIngresos;

  const previewItems = useMemo<PreviewDocumentItem[]>(() => {
    const items: PreviewDocumentItem[] = [];
    if (movement.factura_comprobante) {
      items.push({
        id: movement._id,
        name: movement.factura_comprobante.nombre,
        url: proofUrl || null,
        mimeType: movement.factura_comprobante.type,
        size: movement.factura_comprobante.size,
        subtitle: reference ? `Folio ${reference} · Vigente` : "Versión vigente",
      });
    }
    for (const version of proofHistory ?? []) {
      items.push({
        id: version._id,
        name: version.nombre,
        url: version.url,
        mimeType: version.type,
        size: version.size,
        subtitle: `Reemplazado ${formatDateTime(version.replaced_at, {
          timeZone: "America/Mexico_City",
        })} por ${version.replaced_by_name}${
          version.referencia ? ` · Folio ${version.referencia}` : ""
        }`,
      });
    }
    return items;
  }, [movement._id, movement.factura_comprobante, proofHistory, proofUrl, reference]);

  useEffect(() => {
    if (isControlled && controlledOpen) {
      setReference(movement.factura_referencia || "");
      setFile(null);
      setRemoveProof(false);
      setPreviewIndex(0);
    }
  }, [controlledOpen, isControlled, movement._id, movement.factura_referencia]);

  const setOpen = (next: boolean) => {
    if (isControlled) {
      controlledOnOpenChange?.(next);
    } else {
      setInternalOpen(next);
    }
  };

  const changeOpen = (next: boolean) => {
    if (saving) return;
    if (next && !open) {
      setReference(movement.factura_referencia || "");
      setFile(null);
      setRemoveProof(false);
      setPreviewIndex(0);
    }
    setOpen(next);
  };

  const save = async () => {
    if (!canEdit) return;
    const trimmed = reference.trim();
    if ((file || (movement.factura_comprobante && !removeProof)) && !trimmed) {
      toast.error("El comprobante requiere folio o referencia.");
      return;
    }
    if (file) {
      const error = validateOgcInvoiceFile(file);
      if (error) {
        toast.error(error);
        return;
      }
    }
    setSaving(true);
    try {
      const comprobante = file
        ? await uploadOgcInvoiceProof(file, generateUploadUrl)
        : undefined;
      await setInvoiceEvidence({
        id: movement._id,
        referencia: trimmed,
        comprobante,
        remove_comprobante: removeProof || undefined,
      });
      toast.success("Factura del ingreso actualizada");
      setOpen(false);
    } catch (error) {
      toast.error("No se pudo actualizar la factura", {
        description:
          error instanceof Error ? error.message : "Ocurrió un error inesperado.",
      });
    } finally {
      setSaving(false);
    }
  };

  if (movement.tipo !== "ingreso") return null;

  return (
    <>
    <Dialog open={open} onOpenChange={changeOpen}>
      {!hideTrigger && (
        <DialogTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-viewer-readonly-allow="true"
            className={compact ? "h-7 max-w-[180px] rounded-none text-xs" : "max-w-full rounded-none"}
            title={
              movement.factura_referencia ||
              (canEdit ? "Agregar factura" : "Ver factura")
            }
          >
            <FileText className="h-3.5 w-3.5" />
            <span className="truncate">
              {movement.factura_referencia ||
                (canEdit ? "Agregar factura" : "Ver factura")}
            </span>
            {movement.factura_comprobante && (
              <span aria-label="Con comprobante">•</span>
            )}
          </Button>
        </DialogTrigger>
      )}
      <DialogContent data-square-modal="" className="max-h-[88vh] max-w-lg overflow-y-auto rounded-none">
        <DialogHeader>
          <DialogTitle>Factura del ingreso OGC</DialogTitle>
          <DialogDescription>
            El folio y el comprobante quedan vinculados a este movimiento.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor={`ogc-invoice-reference-${movement._id}`}>
              Folio o referencia
            </Label>
            <Input
              id={`ogc-invoice-reference-${movement._id}`}
              value={reference}
              onChange={(event) => setReference(event.target.value)}
              maxLength={120}
              className="rounded-none"
              disabled={!canEdit || saving}
            />
          </div>
          {movement.factura_comprobante && !removeProof && (
            <div className="flex flex-wrap items-center gap-2 border border-border p-3 text-sm">
              <span
                className="min-w-0 flex-1 truncate"
                title={movement.factura_comprobante.nombre}
              >
                {movement.factura_comprobante.nombre}
              </span>
              {proofUrl && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-viewer-readonly-allow="true"
                  className="rounded-none"
                  onClick={() => {
                    setPreviewIndex(0);
                    setPreviewOpen(true);
                  }}
                >
                  <Eye className="h-4 w-4" /> Vista previa
                </Button>
              )}
              {canEdit && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="rounded-none"
                  disabled={saving}
                  onClick={() => {
                    setRemoveProof(true);
                    setFile(null);
                  }}
                >
                  Quitar
                </Button>
              )}
            </div>
          )}
          {canEdit && removeProof && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="rounded-none"
              disabled={saving}
              onClick={() => setRemoveProof(false)}
            >
              Conservar archivo actual
            </Button>
          )}
          {canEdit && (
            <div className="space-y-1.5">
              <Label htmlFor={`ogc-invoice-file-${movement._id}`}>
                {movement.factura_comprobante
                  ? "Reemplazar comprobante"
                  : "Adjuntar comprobante (opcional)"}
              </Label>
              <Input
                id={`ogc-invoice-file-${movement._id}`}
                type="file"
                accept={OGC_INVOICE_FILE_ACCEPT}
                className="rounded-none"
                disabled={saving}
                onChange={(event) => {
                  const selected = event.target.files?.[0];
                  event.target.value = "";
                  if (!selected) return;
                  const error = validateOgcInvoiceFile(selected);
                  if (error) toast.error(error);
                  else {
                    setFile(selected);
                    setRemoveProof(false);
                  }
                }}
              />
              {file && (
                <p className="text-xs text-muted-foreground">
                  Archivo seleccionado: {file.name}
                </p>
              )}
            </div>
          )}

          {proofHistory && proofHistory.length > 0 && (
            <section className="space-y-2 border-t border-border pt-4">
              <h3 className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-subtle-foreground">
                <History className="h-3.5 w-3.5" aria-hidden="true" />
                Versiones anteriores del comprobante
              </h3>
              <div className="divide-y divide-border border border-border">
                {proofHistory.map((version, index) => {
                  const itemIndex = movement.factura_comprobante ? index + 1 : index;
                  return (
                    <div
                      key={version._id}
                      className="flex flex-wrap items-center justify-between gap-2 bg-card p-2.5 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-foreground">{version.nombre}</p>
                        <p className="text-muted-foreground">
                          {formatFileSize(version.size)} ·{" "}
                          {formatDateTime(version.replaced_at, {
                            timeZone: "America/Mexico_City",
                          })}{" "}
                          por {version.replaced_by_name}
                          {version.referencia ? ` · Folio ${version.referencia}` : ""}
                        </p>
                      </div>
                      {version.url && (
                        <div className="flex items-center gap-1" data-viewer-readonly-allow="true">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 rounded-none px-2 text-xs"
                            onClick={() => {
                              setPreviewIndex(itemIndex);
                              setPreviewOpen(true);
                            }}
                          >
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            Ver
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 rounded-none"
                            asChild
                          >
                            <a
                              href={version.url}
                              download={version.nombre}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`Descargar ${version.nombre}`}
                            >
                              <Download className="h-3.5 w-3.5" aria-hidden="true" />
                            </a>
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              className="rounded-none"
              onClick={() => setOpen(false)}
              disabled={saving}
            >
              Cerrar
            </Button>
            {canEdit && (
              <Button type="button" className="rounded-none" onClick={save} disabled={saving}>
                {saving ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Guardando...
                  </>
                ) : (
                  "Guardar factura"
                )}
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
      <DocumentPreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        items={previewItems}
        initialIndex={previewIndex}
      />
    </>
  );
}
