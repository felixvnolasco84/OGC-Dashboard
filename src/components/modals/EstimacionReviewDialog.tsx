import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { AlertTriangle, CheckCircle2, FileText, Loader2, XCircle } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import MentionTextarea from "@/components/mentions/MentionTextarea";
import {
  trimMentionDraft,
  type CommentMentionDraft,
  type MentionableUser,
} from "@/components/mentions/mentionTypes";
import {
  calculateContractSummary,
  calculateEstimacionBreakdown,
} from "../../../convex/estimacionRules";
import { formatCurrency } from "@/lib/money";
import { cn } from "@/lib/utils";

interface EstimacionReviewDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  requisicionId: Id<"requisiciones"> | null;
  mode?: "review" | "adjust_amortizacion";
}

export default function EstimacionReviewDialog({
  open,
  onOpenChange,
  requisicionId,
  mode = "review",
}: EstimacionReviewDialogProps) {
  const requisicion = useQuery(
    api.requisiciones.getById,
    open && requisicionId ? { id: requisicionId } : "skip",
  );
  const contractDetail = useQuery(
    api.subcontratistas.getContractDetail,
    open && requisicion?.subcontratista_id
      ? { id: requisicion.subcontratista_id }
      : "skip",
  );
  const mentionableUsers = useQuery(
    api.mentions.getMentionableUsers,
    open && requisicion?.proyecto ? { proyecto: requisicion.proyecto } : "skip",
  ) as MentionableUser[] | undefined;

  const reviewEstimacion = useMutation(api.requisiciones.reviewEstimacion);
  const adjustAmortizacion = useMutation(api.requisiciones.adjustEstimacionAmortizacion);

  const [amortPctInput, setAmortPctInput] = useState("");
  const [hasEditedAmort, setHasEditedAmort] = useState(false);
  const [ajusteNota, setAjusteNota] = useState("");
  const [notaRevision, setNotaRevision] = useState("");
  const [notaMentions, setNotaMentions] = useState<CommentMentionDraft[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const hydratedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open) {
      hydratedKeyRef.current = null;
      return;
    }
    if (!requisicion?.estimacion) return;
    const key = `${requisicion._id}:${mode}`;
    if (hydratedKeyRef.current === key) return;
    hydratedKeyRef.current = key;
    setAmortPctInput(String(requisicion.estimacion.amortizacion_porcentaje ?? 0));
    setHasEditedAmort(false);
    setAjusteNota(requisicion.estimacion.amortizacion_ajuste_nota ?? "");
    setNotaRevision("");
    setNotaMentions([]);
  }, [open, requisicion, mode]);

  const est = requisicion?.estimacion;
  const canAdjustAmort = est?.tipo === "avance" || est?.tipo === "finiquito";

  const previewBreakdown = useMemo(() => {
    if (!est || !contractDetail) return null;
    const otherEsts = contractDetail.estimaciones.filter(
      (r) => r._id !== requisicion?._id,
    );
    const summary = calculateContractSummary(
      contractDetail.contract,
      contractDetail.ordenesCambio,
      otherEsts,
      contractDetail.transacciones,
    );
    const parsedPct = Number.parseFloat(amortPctInput);
    const shouldOverride =
      canAdjustAmort &&
      (hasEditedAmort || mode === "adjust_amortizacion") &&
      Number.isFinite(parsedPct);
    const overridePct = shouldOverride
      ? Math.min(100, Math.max(0, parsedPct))
      : undefined;
    return calculateEstimacionBreakdown(
      {
        tipo: est.tipo,
        importe_bruto_sin_iva: est.importe_bruto_sin_iva,
        deductivas_monto: est.deductivas_monto,
        amortizacion_porcentaje_override: overridePct,
        liberar_fondo_garantia: (est.devolucion_fg_monto ?? 0) > 0,
      },
      contractDetail.contract,
      summary,
      contractDetail.partida?.presupuesto_aprobado,
      contractDetail.totalContratadoEnPartida,
    );
  }, [est, contractDetail, requisicion?._id, amortPctInput, canAdjustAmort, hasEditedAmort, mode]);

  const handleReview = async (decision: "Aprobada" | "Rechazada") => {
    if (!requisicionId || !est) return;
    const trimmed = trimMentionDraft(notaRevision, notaMentions);
    if (decision === "Rechazada" && !trimmed.text) {
      toast.error("Indica el motivo del rechazo.");
      return;
    }
    const parsedPct = Number.parseFloat(amortPctInput);
    const hasOverride =
      decision === "Aprobada" &&
      canAdjustAmort &&
      hasEditedAmort &&
      Number.isFinite(parsedPct) &&
      Math.abs(parsedPct - est.amortizacion_porcentaje) > 0.001;

    setIsSubmitting(true);
    try {
      await reviewEstimacion({
        id: requisicionId,
        decision,
        amortizacion_porcentaje_override: hasOverride ? parsedPct : undefined,
        amortizacion_ajuste_nota: hasOverride ? ajusteNota.trim() || undefined : undefined,
        nota_revision: trimmed.text || undefined,
        mentions: trimmed.text && trimmed.mentions.length > 0 ? trimmed.mentions : undefined,
      });
      toast.success(
        decision === "Aprobada"
          ? `${est.codigo} autorizada`
          : `${est.codigo} rechazada`,
      );
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo guardar la revisión.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveAdjustment = async () => {
    if (!requisicionId || !est) return;
    const parsedPct = Number.parseFloat(amortPctInput);
    if (!Number.isFinite(parsedPct) || parsedPct < 0 || parsedPct > 100) {
      toast.error("Ingresa un porcentaje válido entre 0 y 100.");
      return;
    }
    setIsSubmitting(true);
    try {
      await adjustAmortizacion({
        id: requisicionId,
        amortizacion_porcentaje: parsedPct,
        nota: ajusteNota.trim() || undefined,
      });
      toast.success("Amortización actualizada");
      onOpenChange(false);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "No se pudo ajustar la amortización.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open && Boolean(requisicionId)} onOpenChange={(next) => !isSubmitting && onOpenChange(next)}>
      <DialogContent data-square-modal=""
        className="flex max-h-[90vh] w-[calc(100vw-2rem)] max-w-2xl flex-col gap-0 overflow-hidden bg-card p-0"
      >
        <DialogHeader className="border-b border-border px-6 py-4 pr-12 text-left">
          <DialogTitle className="text-lg font-medium text-foreground">
            {mode === "adjust_amortizacion"
              ? "Ajustar % de amortización"
              : "Revisar estimación"}
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            {est
              ? `${est.codigo} · ${requisicion?.contrato?.nombre || ""} (${requisicion?.partida?.nombre || ""})`
              : "Cargando estimación..."}
          </DialogDescription>
        </DialogHeader>

        {!requisicion || !est ? (
          <div className="flex h-48 items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5 text-left">
            <div className="flex flex-wrap items-center justify-between gap-2 border border-border bg-muted/30 p-3 text-xs">
              <div>
                <p className="font-medium text-foreground">
                  {requisicion.solicitante_nombre} · {requisicion.fecha_solicitud}
                </p>
                {est.periodo_inicio && est.periodo_fin && (
                  <p className="text-muted-foreground">
                    Período: {est.periodo_inicio} al {est.periodo_fin}
                  </p>
                )}
              </div>
              <Badge variant="outline" className="rounded-none capitalize">
                {est.tipo}
              </Badge>
            </div>

            {previewBreakdown?.exceedsContract && (
              <div className="flex items-start gap-2 border border-warning-border bg-warning-muted p-3 text-xs text-warning">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-medium">
                    Excede monto contratado vigente por{" "}
                    {formatCurrency(previewBreakdown.contractExcessAmount)}
                  </p>
                  {requisicion.descripcion && (
                    <p className="mt-1 text-foreground">
                      Justificación del residente: {requisicion.descripcion}
                    </p>
                  )}
                </div>
              </div>
            )}

            {previewBreakdown?.amortizationShortfall && (
              <div className="flex items-start gap-2 border border-warning-border bg-warning-muted p-3 text-xs text-warning">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <p>
                  Con {previewBreakdown.amortizationShortfall.currentPct}% quedarían{" "}
                  <strong>
                    {formatCurrency(previewBreakdown.amortizationShortfall.unamortizedEstimate)}
                  </strong>{" "}
                  sin amortizar al cierre del contrato. Puedes subir el % de amortización abajo.
                </p>
              </div>
            )}

            {canAdjustAmort && (
              <div className="grid gap-3 border border-border p-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">
                    % Amortización de anticipo
                  </Label>
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    step="0.01"
                    value={amortPctInput}
                    onChange={(e) => {
                      setAmortPctInput(e.target.value);
                      setHasEditedAmort(true);
                    }}
                    className="h-9 rounded-none tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">
                    Nota del ajuste (opcional)
                  </Label>
                  <Input
                    value={ajusteNota}
                    onChange={(e) => setAjusteNota(e.target.value)}
                    placeholder="Ej. Ajuste para amortizar saldo completo"
                    className="h-9 rounded-none"
                  />
                </div>
              </div>
            )}

            {/* Desglose */}
            <div className="border border-border">
              <div className="divide-y divide-border text-xs">
                <div className="flex justify-between px-3 py-2">
                  <span className="text-muted-foreground">Importe estimado sin IVA</span>
                  <span className="tabular-nums font-medium">
                    {formatCurrency(previewBreakdown?.importeBrutoSinIva ?? est.importe_bruto_sin_iva)}
                  </span>
                </div>
                <div className="flex justify-between px-3 py-2">
                  <span className="text-muted-foreground">
                    − Amortización ({previewBreakdown?.amortizacionPorcentaje ?? est.amortizacion_porcentaje}%)
                  </span>
                  <span className="tabular-nums">
                    −{formatCurrency(previewBreakdown?.amortizacionMonto ?? est.amortizacion_monto)}
                  </span>
                </div>
                <div className="flex justify-between px-3 py-2">
                  <span className="text-muted-foreground">
                    − Fondo de garantía ({previewBreakdown?.fondoGarantiaPorcentaje ?? est.fondo_garantia_porcentaje}%)
                  </span>
                  <span className="tabular-nums">
                    −{formatCurrency(previewBreakdown?.fondoGarantiaMonto ?? est.fondo_garantia_monto)}
                  </span>
                </div>
                {(previewBreakdown?.devolucionFgMonto ?? est.devolucion_fg_monto ?? 0) > 0 && (
                  <div className="flex justify-between px-3 py-2 text-success">
                    <span>+ Devolución fondo de garantía</span>
                    <span className="tabular-nums">
                      +{formatCurrency(previewBreakdown?.devolucionFgMonto ?? est.devolucion_fg_monto ?? 0)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between px-3 py-2">
                  <span className="text-muted-foreground">− Deductivas</span>
                  <span className="tabular-nums">
                    −{formatCurrency(previewBreakdown?.deductivasMonto ?? est.deductivas_monto)}
                  </span>
                </div>
                <div className="flex justify-between px-3 py-2 font-medium">
                  <span>Subtotal</span>
                  <span className="tabular-nums">
                    {formatCurrency(previewBreakdown?.subtotal ?? est.subtotal)}
                  </span>
                </div>
                <div className="flex justify-between px-3 py-2">
                  <span className="text-muted-foreground">
                    + IVA {previewBreakdown?.ivaPorcentaje ?? est.iva_porcentaje}%
                  </span>
                  <span className="tabular-nums">
                    {formatCurrency(previewBreakdown?.ivaMonto ?? est.iva_monto)}
                  </span>
                </div>
              </div>
              <div className="flex justify-between bg-inverse px-3 py-2.5 text-sm font-medium text-on-color">
                <span>Neto a pagar</span>
                <span className="tabular-nums">
                  {formatCurrency(previewBreakdown?.netoAPagar ?? est.neto_a_pagar)}
                </span>
              </div>
            </div>

            {requisicion.documentos.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted-foreground">Archivos de soporte</p>
                <div className="flex flex-wrap gap-2">
                  {requisicion.documentos.map((doc) => (
                    <a
                      key={doc._id}
                      href={doc.url || "#"}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={cn(
                        "inline-flex items-center gap-1.5 border border-border px-2.5 py-1.5 text-xs hover:bg-muted",
                        !doc.url && "pointer-events-none opacity-50",
                      )}
                    >
                      <FileText className="h-3.5 w-3.5" />
                      <span className="max-w-[200px] truncate">{doc.nombre}</span>
                    </a>
                  ))}
                </div>
              </div>
            )}

            {mode === "review" && (
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  Nota de revisión (obligatoria si rechazas · usa @ para mencionar)
                </Label>
                <MentionTextarea
                  value={notaRevision}
                  mentions={notaMentions}
                  mentionableUsers={mentionableUsers ?? []}
                  onChange={(value, mentions) => {
                    setNotaRevision(value);
                    setNotaMentions(mentions);
                  }}
                  placeholder="Comentarios de autorización o motivo de rechazo..."
                  className="min-h-20 rounded-none"
                />
              </div>
            )}
          </div>
        )}

        <DialogFooter className="border-t border-border px-6 py-4">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isSubmitting}
            className="rounded-none"
          >
            Cancelar
          </Button>
          {mode === "adjust_amortizacion" ? (
            <Button
              type="button"
              onClick={handleSaveAdjustment}
              disabled={isSubmitting || !est}
              className="rounded-none"
            >
              {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Guardar ajuste
            </Button>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleReview("Rechazada")}
                disabled={isSubmitting || !est}
                className="rounded-none border-danger-border text-danger hover:bg-danger-muted"
              >
                <XCircle className="mr-1.5 h-4 w-4" />
                Rechazar
              </Button>
              <Button
                type="button"
                onClick={() => handleReview("Aprobada")}
                disabled={isSubmitting || !est}
                className="rounded-none"
              >
                {isSubmitting ? (
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="mr-1.5 h-4 w-4" />
                )}
                Autorizar estimación
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
