import { useState, useEffect } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { useReviewRequisicionModal } from "../../hooks/review-requisicion-modal";
import { X, Check, XCircle, Loader2, CheckCircle, AlertTriangle, MessageSquare } from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { Id } from "../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import MentionTextarea from "@/components/mentions/MentionTextarea";
import {
  trimMentionDraft,
  type CommentMentionDraft,
  type MentionableUser,
} from "@/components/mentions/mentionTypes";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface ItemDecision {
  item_id: Id<"requisicion_items">;
  status_revision: "aprobado" | "rechazado";
  cantidad_aprobada: number;
  nota_item: string;
  // Display info
  familia: string;
  sub_partida?: string;
  cantidad_original: number;
  unidad: string;
  monto?: number;
}

export default function ReviewRequisicionModal() {
  const { isOpen, requisicionId, close } = useReviewRequisicionModal();
  const currentUser = useQuery(api.users.getCurrentUser);
  const requisicion = useQuery(
    api.requisiciones.getById,
    isOpen && requisicionId ? { id: requisicionId } : "skip"
  );
  const mentionableUsers = useQuery(
    api.mentions.getMentionableUsers,
    isOpen && requisicion?.proyecto ? { proyecto: requisicion.proyecto } : "skip"
  ) as MentionableUser[] | undefined;

  const reviewMutation = useMutation(api.requisiciones.reviewRequisicion);

  const [itemDecisions, setItemDecisions] = useState<ItemDecision[]>([]);
  const [notaRevision, setNotaRevision] = useState("");
  const [notaRevisionMentions, setNotaRevisionMentions] = useState<CommentMentionDraft[]>([]);
  const [expandedNotes, setExpandedNotes] = useState<Record<number, boolean>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Initialize item decisions when requisicion loads
  useEffect(() => {
    if (requisicion?.items) {
      setItemDecisions(
        requisicion.items.map((item) => ({
          item_id: item._id,
          status_revision: "aprobado",
          cantidad_aprobada: item.cantidad,
          nota_item: "",
          familia: item.familia,
          sub_partida: item.sub_partida,
          cantidad_original: item.cantidad,
          unidad: item.unidad,
          monto: item.monto,
        }))
      );
      setNotaRevision("");
      setNotaRevisionMentions([]);
      setExpandedNotes({});
    }
  }, [requisicion?.items]);

  const approvedCount = itemDecisions.filter((d) => d.status_revision === "aprobado").length;
  const rejectedCount = itemDecisions.filter((d) => d.status_revision === "rechazado").length;
  const totalCount = itemDecisions.length;
  const hasModifiedQty = itemDecisions.some(
    (d) => d.status_revision === "aprobado" && d.cantidad_aprobada !== d.cantidad_original
  );
  const isPartial = rejectedCount > 0 || hasModifiedQty;
  const isAllRejected = totalCount > 0 && rejectedCount === totalCount;
  const noteRequired = isPartial || isAllRejected;

  const toggleItem = (index: number) => {
    setItemDecisions((prev) =>
      prev.map((d, i) =>
        i === index
          ? {
              ...d,
              status_revision: d.status_revision === "aprobado" ? "rechazado" : "aprobado",
              cantidad_aprobada: d.cantidad_original,
            }
          : d
      )
    );
  };

  const updateQty = (index: number, qty: number) => {
    setItemDecisions((prev) =>
      prev.map((d, i) => (i === index ? { ...d, cantidad_aprobada: qty } : d))
    );
  };

  const updateItemNote = (index: number, note: string) => {
    setItemDecisions((prev) =>
      prev.map((d, i) => (i === index ? { ...d, nota_item: note } : d))
    );
  };

  const approveAll = () => {
    setItemDecisions((prev) =>
      prev.map((d) => ({
        ...d,
        status_revision: "aprobado" as const,
        cantidad_aprobada: d.cantidad_original,
      }))
    );
  };

  const rejectAll = () => {
    setItemDecisions((prev) =>
      prev.map((d) => ({
        ...d,
        status_revision: "rechazado" as const,
      }))
    );
  };

  const canSubmit =
    totalCount > 0 &&
    (!noteRequired || notaRevision.trim().length > 0) &&
    itemDecisions.every(
      (d) => d.status_revision === "rechazado" || d.cantidad_aprobada > 0
    );

  const handleSubmit = async () => {
    if (!currentUser || !canSubmit || !requisicionId) return;

    setIsSubmitting(true);
    try {
      const trimmed = trimMentionDraft(notaRevision, notaRevisionMentions);
      const result = await reviewMutation({
        id: requisicionId,
        reviewer_id: currentUser._id,
        reviewer_name: currentUser.name,
        nota_revision: trimmed.text || undefined,
        mentions: trimmed.text && trimmed.mentions.length > 0 ? trimmed.mentions : undefined,
        items: itemDecisions.map((d) => ({
          item_id: d.item_id,
          status_revision: d.status_revision,
          cantidad_aprobada: d.status_revision === "aprobado" ? d.cantidad_aprobada : undefined,
          nota_item: d.nota_item.trim() || undefined,
        })),
      });

      const statusMsg =
        result.status_revision === "Aprobada"
          ? "Requisición aprobada"
          : result.status_revision === "Rechazada"
            ? "Requisición rechazada"
            : "Requisición parcialmente aprobada";

      toast.success(statusMsg, {
        description: `${approvedCount} de ${totalCount} items aprobados.`,
      });
      close();
    } catch (error) {
      console.error("Error reviewing requisicion:", error);
      toast.error("Error al revisar", {
        description: error instanceof Error ? error.message : "No se pudo enviar la revisión.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen && Boolean(requisicionId)} onOpenChange={(open) => { if (!open && !isSubmitting) close(); }}>
      <DialogContent data-square-modal="" className="flex max-h-[90vh] w-full max-w-3xl flex-col gap-0 overflow-hidden bg-card p-0 shadow-xl">
        <DialogHeader className="border-b border-border p-6 pr-14">
          <DialogTitle className="text-lg font-semibold text-foreground">Revisar Requisición</DialogTitle>
          <DialogDescription asChild>
            {requisicion ? (
              <div className="flex flex-wrap items-center gap-3 mt-1 text-sm text-muted-foreground">
                <span
                  className={cn(
                    "px-2 py-0.5 text-xs font-medium capitalize",
                    requisicion.tipo === "material"
                      ? "bg-info-muted text-info"
                      : "bg-secondary text-foreground"
                  )}
                >
                  {requisicion.tipo}
                </span>
                <span>
                  Solicitado por <span className="font-medium text-foreground">{requisicion.solicitante_nombre}</span>
                </span>
                <span className="text-subtle-foreground">{requisicion.fecha_solicitud}</span>
              </div>
            ) : (
              <span className="text-sm text-muted-foreground">Cargando detalles de la requisición...</span>
            )}
          </DialogDescription>
        </DialogHeader>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6">
          {!requisicion ? (
            <div className="flex items-center justify-center py-12" role="status" aria-label="Cargando requisición">
              <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" aria-hidden="true" />
            </div>
          ) : (
            <div className="space-y-6">
              {/* Summary bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-background border border-border">
                <div className="flex items-center gap-4 text-sm">
                  <span className="text-muted-foreground">
                    {totalCount} item{totalCount !== 1 ? "s" : ""}
                  </span>
                  <span className="text-success font-medium">
                    <CheckCircle className="w-3.5 h-3.5 inline mr-1" aria-hidden="true" />
                    {approvedCount} aprobado{approvedCount !== 1 ? "s" : ""}
                  </span>
                  {rejectedCount > 0 && (
                    <span className="text-danger font-medium">
                      <XCircle className="w-3.5 h-3.5 inline mr-1" aria-hidden="true" />
                      {rejectedCount} rechazado{rejectedCount !== 1 ? "s" : ""}
                    </span>
                  )}
                </div>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={approveAll}
                    className="border-success-border bg-success-muted text-success hover:bg-success-muted/80"
                  >
                    Aprobar todos
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={rejectAll}
                    className="border-danger-border bg-danger-muted text-danger hover:bg-danger-muted/80"
                  >
                    Rechazar todos
                  </Button>
                </div>
              </div>

              {/* Description if present */}
              {requisicion.descripcion && (
                <div className="p-3 bg-background border border-border text-sm text-left">
                  <span className="text-subtle-foreground text-xs uppercase tracking-wide">Descripción</span>
                  <p className="text-foreground mt-1">{requisicion.descripcion}</p>
                </div>
              )}

              {/* Items list */}
              <div className="space-y-3">
                <h3 className="text-sm font-medium text-foreground">Items de la requisición</h3>
                {itemDecisions.map((decision, index) => {
                  const qtyId = `review-item-qty-${index}`;
                  const noteId = `review-item-note-${index}`;
                  const showNote = Boolean(decision.nota_item || expandedNotes[index]);
                  return (
                    <div
                      key={decision.item_id}
                      className={cn(
                        "border p-4 transition-colors",
                        decision.status_revision === "aprobado"
                          ? "border-success-border bg-success-muted/40"
                          : "border-danger-border bg-danger-muted/40"
                      )}
                    >
                      <div className="flex items-start gap-4">
                        <Button
                          type="button"
                          size="iconSm"
                          variant="ghost"
                          onClick={() => toggleItem(index)}
                          aria-pressed={decision.status_revision === "aprobado"}
                          aria-label={`${decision.status_revision === "aprobado" ? "Rechazar" : "Aprobar"} ${decision.familia}`}
                          className={cn(
                            "mt-0.5 flex-shrink-0 text-on-color",
                            decision.status_revision === "aprobado"
                              ? "bg-success hover:bg-success/90 hover:text-on-color"
                              : "bg-danger hover:bg-danger/90 hover:text-on-color"
                          )}
                        >
                          {decision.status_revision === "aprobado" ? (
                            <Check className="w-4 h-4" aria-hidden="true" />
                          ) : (
                            <X className="w-4 h-4" aria-hidden="true" />
                          )}
                        </Button>

                        {/* Item info */}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between">
                            <div className="text-left">
                              <p className="text-sm font-medium text-foreground">{decision.familia}</p>
                              {decision.sub_partida && (
                                <p className="text-xs text-muted-foreground">{decision.sub_partida}</p>
                              )}
                            </div>
                            <span
                              className={cn(
                                "px-2 py-0.5 text-xs font-medium",
                                decision.status_revision === "aprobado"
                                  ? "bg-success-muted text-success"
                                  : "bg-danger-muted text-danger"
                              )}
                            >
                              {decision.status_revision === "aprobado" ? "Aprobado" : "Rechazado"}
                            </span>
                          </div>

                          {/* Quantities */}
                          <div className="mt-2 flex flex-wrap items-center gap-4 text-sm">
                            <div className="text-muted-foreground">
                              Solicitado:{" "}
                              <span className="font-medium text-foreground">
                                {decision.cantidad_original} {decision.unidad}
                              </span>
                            </div>
                            {decision.status_revision === "aprobado" && (
                              <div className="flex items-center gap-2">
                                <Label htmlFor={qtyId} className="text-sm font-normal text-muted-foreground">
                                  Aprobado:
                                </Label>
                                <input
                                  id={qtyId}
                                  type="number"
                                  min={1}
                                  value={decision.cantidad_aprobada}
                                  onChange={(e) => updateQty(index, Number(e.target.value))}
                                  className={cn(
                                    "w-20 px-2 py-1.5 text-sm border text-center bg-card",
                                    decision.cantidad_aprobada !== decision.cantidad_original
                                      ? "border-warning-border bg-warning-muted text-warning font-medium"
                                      : "border-border-strong text-foreground"
                                  )}
                                />
                                <span className="text-muted-foreground text-xs">{decision.unidad}</span>
                                {decision.cantidad_aprobada !== decision.cantidad_original && (
                                  <span className="text-warning text-xs font-medium">
                                    (modificado)
                                  </span>
                                )}
                              </div>
                            )}
                            {decision.monto !== undefined && decision.monto > 0 && (
                              <div className="text-subtle-foreground text-xs ml-auto tabular-nums">
                                ${decision.monto.toLocaleString("es-MX")}
                              </div>
                            )}
                          </div>

                          {/* Per-item note */}
                          <div className="mt-2">
                            <Button
                              type="button"
                              variant="quiet"
                              size="compact"
                              aria-expanded={showNote}
                              onClick={() => setExpandedNotes((prev) => ({ ...prev, [index]: !prev[index] }))}
                            >
                              <MessageSquare className="w-3 h-3" aria-hidden="true" />
                              {decision.nota_item ? "Editar nota" : "Agregar nota"}
                            </Button>
                            {showNote && (
                              <div className="mt-1.5 space-y-1">
                                <Label htmlFor={noteId} className="sr-only">
                                  Nota para {decision.familia}
                                </Label>
                                <input
                                  id={noteId}
                                  type="text"
                                  placeholder="Nota para este item..."
                                  value={decision.nota_item}
                                  onChange={(e) => updateItemNote(index, e.target.value)}
                                  className="w-full px-2 py-1.5 text-xs border border-border text-foreground placeholder:text-subtle-foreground bg-card"
                                />
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Revision note */}
              <div className="space-y-2">
                <Label htmlFor="review-requisicion-nota" className="text-sm font-medium text-foreground flex items-center gap-2">
                  Nota de revisión
                  {noteRequired && (
                    <span className="text-xs text-danger flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                      Requerida
                    </span>
                  )}
                </Label>
                <MentionTextarea
                  id="review-requisicion-nota"
                  placeholder={
                    noteRequired
                      ? "Explica las razones de los cambios realizados..."
                      : "Nota opcional..."
                  }
                  value={notaRevision}
                  mentions={notaRevisionMentions}
                  mentionableUsers={mentionableUsers ?? []}
                  disabled={isSubmitting}
                  onChange={(nextText, nextMentions) => {
                    setNotaRevision(nextText);
                    setNotaRevisionMentions(nextMentions);
                  }}
                  rows={3}
                  square
                  dropdownPlacement="top"
                  showHint
                  className={cn(
                    "resize-none bg-card placeholder:text-subtle-foreground",
                    noteRequired && !notaRevision.trim()
                      ? "border-danger-border bg-danger-muted/50"
                      : "border-border"
                  )}
                />
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="border-t border-border p-4 sm:justify-between">
          <Button type="button" variant="secondary" onClick={close} disabled={isSubmitting}>
            Cancelar
          </Button>
          <Button
            type="button"
            onClick={handleSubmit}
            disabled={!canSubmit || isSubmitting}
            className={cn(
              "text-on-color",
              isAllRejected
                ? "bg-danger hover:bg-danger/90"
                : isPartial
                  ? "bg-warning hover:bg-warning/90"
                  : "bg-success hover:bg-success/90"
            )}
          >
            {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
            {isAllRejected
              ? "Rechazar Requisición"
              : isPartial
                ? "Aprobar Parcialmente"
                : "Aprobar Requisición"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
