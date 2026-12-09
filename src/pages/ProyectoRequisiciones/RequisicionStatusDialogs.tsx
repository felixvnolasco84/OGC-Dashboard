import { useQuery } from "convex/react";
import { FileUp, Loader2, MessageSquare, Paperclip, X } from "lucide-react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import MentionTextarea from "@/components/mentions/MentionTextarea";
import type {
  CommentMentionDraft,
  MentionableUser,
} from "@/components/mentions/mentionTypes";
import { cn } from "@/lib/utils";
import {
  RESPONSIVE_DIALOG_CLASS_NAME,
  type PendingStatusChange,
  type ProyectoRequisicion,
} from "./requisicionesTypes";

type StatusTransition = {
  changed: boolean;
  blockedReason?: string;
  before: string;
  rows: Array<{ label: string; before: string; after: string }>;
};

export interface RequisicionStatusDialogsProps {
  remissionReqId: Id<"requisiciones"> | null;
  remissionPhotos: File[];
  isUploadingRemission: boolean;
  onCloseRemission: () => void;
  onAddRemissionPhotos: (files: FileList | null) => void;
  onRemoveRemissionPhoto: (index: number) => void;
  onUploadRemissionPhotos: () => void;
  onsitePaymentReqId: Id<"requisiciones"> | null;
  onsitePaymentAmount: string;
  onsitePaymentReason: string;
  isRequestingOnsitePayment: boolean;
  onCloseOnsitePayment: () => void;
  onOnsiteAmountChange: (value: string) => void;
  onOnsiteReasonChange: (value: string) => void;
  onRequestOnsitePayment: () => void;
  statusHistoryDialogOpen: boolean;
  onStatusHistoryOpenChange: (open: boolean) => void;
  pendingStatusChange: PendingStatusChange | null;
  pendingRequisicion: ProyectoRequisicion | undefined;
  pendingTransition: StatusTransition | undefined;
  isReviewUser: boolean;
  isMarkingAsPaid: boolean;
  isReceivingMaterials: boolean;
  confirmedPaymentPayee: string;
  onConfirmedPaymentPayeeChange: (value: string) => void;
  confirmedPaymentAmount: string;
  onConfirmedPaymentAmountChange: (value: string) => void;
  materialsReceivedBy: string;
  onMaterialsReceivedByChange: (value: string) => void;
  statusHistoryComment: string;
  onStatusHistoryCommentChange: (value: string) => void;
  statusHistoryMentions: CommentMentionDraft[];
  onStatusHistoryMentionsChange: (mentions: CommentMentionDraft[]) => void;
  statusHistoryDocument: File | null;
  onStatusHistoryDocumentChange: (file: File | null) => void;
  isSubmittingStatusHistory: boolean;
  onResetStatusHistoryDialog: () => void;
  onConfirmStatusHistory: () => void;
  onReviewApproval: (req: ProyectoRequisicion) => void;
  deleteDialogOpen: boolean;
  onDeleteDialogOpenChange: (open: boolean) => void;
  onDelete: () => void;
}

export function RequisicionStatusDialogs(props: RequisicionStatusDialogsProps) {
  const mentionableUsers = useQuery(
    api.mentions.getMentionableUsers,
    props.statusHistoryDialogOpen && props.pendingRequisicion?.proyecto
      ? { proyecto: props.pendingRequisicion.proyecto }
      : "skip",
  ) as MentionableUser[] | undefined;

  return (
    <>
      <Dialog
        open={props.remissionReqId !== null}
        onOpenChange={(open) => {
          if (!open && !props.isUploadingRemission) props.onCloseRemission();
        }}
      >
        <DialogContent
          className={cn(RESPONSIVE_DIALOG_CLASS_NAME, "max-w-lg rounded-none")}
        >
          <DialogHeader className="min-w-0 pr-10 text-left">
            <DialogTitle>Agregar nota de remisión</DialogTitle>
            <DialogDescription>
              Agrega fotos a esta requisición pagada. El estado de entrega no
              cambiará.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <label className="cursor-pointer border border-dashed border-border-strong px-4 py-3 text-sm text-muted-foreground hover:border-success-border focus-within:ring-2 focus-within:ring-ring">
                Tomar foto
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="sr-only"
                  disabled={props.isUploadingRemission}
                  onChange={(event) => {
                    props.onAddRemissionPhotos(event.target.files);
                    event.target.value = "";
                  }}
                />
              </label>
              <label className="cursor-pointer border border-dashed border-border-strong px-4 py-3 text-sm text-muted-foreground hover:border-success-border focus-within:ring-2 focus-within:ring-ring">
                Elegir fotos
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="sr-only"
                  disabled={props.isUploadingRemission}
                  onChange={(event) => {
                    props.onAddRemissionPhotos(event.target.files);
                    event.target.value = "";
                  }}
                />
              </label>
            </div>
            <p className="text-xs text-muted-foreground">
              Solo imágenes de hasta 10 MB por foto.
            </p>
            {props.remissionPhotos.length > 0 && (
              <ul className="max-h-44 space-y-2 overflow-y-auto text-sm">
                {props.remissionPhotos.map((file, index) => (
                  <li
                    key={`${file.name}-${index}`}
                    className="flex items-center justify-between gap-3 border border-border px-3 py-2"
                  >
                    <span className="min-w-0 truncate">{file.name}</span>
                    <button
                      type="button"
                      className="text-destructive hover:text-destructive/80"
                      disabled={props.isUploadingRemission}
                      onClick={() => props.onRemoveRemissionPhoto(index)}
                      aria-label={`Quitar ${file.name}`}
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                onClick={props.onCloseRemission}
                disabled={props.isUploadingRemission}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                onClick={props.onUploadRemissionPhotos}
                disabled={
                  props.isUploadingRemission ||
                  props.remissionPhotos.length === 0
                }
              >
                {props.isUploadingRemission && (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                )}
                Guardar fotos
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!props.onsitePaymentReqId}
        onOpenChange={(open) => {
          if (!open && !props.isRequestingOnsitePayment) {
            props.onCloseOnsitePayment();
          }
        }}
      >
        <DialogContent
          className={cn(RESPONSIVE_DIALOG_CLASS_NAME, "max-w-lg rounded-none")}
        >
          <DialogHeader className="min-w-0 pr-10 text-left">
            <DialogTitle>Solicitar pago en obra</DialogTitle>
            <DialogDescription>
              Finanzas y Administración recibirán un aviso vinculado a esta
              requisición.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="onsite-payment-amount">
                Importe solicitado (MXN)
              </Label>
              <Input
                id="onsite-payment-amount"
                type="number"
                min="0.01"
                step="0.01"
                value={props.onsitePaymentAmount}
                onChange={(e) => props.onOnsiteAmountChange(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="onsite-payment-reason">Motivo</Label>
              <Textarea
                id="onsite-payment-reason"
                maxLength={500}
                value={props.onsitePaymentReason}
                onChange={(e) => props.onOnsiteReasonChange(e.target.value)}
                placeholder="Describe el pago que debe hacerse en obra"
              />
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                variant="outline"
                onClick={props.onCloseOnsitePayment}
                disabled={props.isRequestingOnsitePayment}
              >
                Cancelar
              </Button>
              <Button
                onClick={props.onRequestOnsitePayment}
                disabled={
                  props.isRequestingOnsitePayment ||
                  !props.onsitePaymentReason.trim() ||
                  !(Number(props.onsitePaymentAmount) > 0)
                }
              >
                {props.isRequestingOnsitePayment && (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                )}
                Enviar solicitud
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={props.statusHistoryDialogOpen}
        onOpenChange={props.onStatusHistoryOpenChange}
      >
        <DialogContent
          className={cn(RESPONSIVE_DIALOG_CLASS_NAME, "max-w-lg rounded-none")}
        >
          <DialogHeader className="min-w-0 pr-10 text-left">
            <DialogTitle className="text-xl font-normal text-foreground">
              {props.pendingStatusChange?.title || "Actualizar estado"}
            </DialogTitle>
            <DialogDescription>
              {props.pendingTransition?.blockedReason
                ? "Revisa el requisito pendiente antes de cambiar este estado."
                : props.isMarkingAsPaid
                  ? "El comentario y el comprobante de pago son opcionales. El cambio quedará en el historial."
                  : props.pendingStatusChange?.description ||
                    "Registra el motivo del cambio para el historial de la requisición."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5">
            <div
              className="border border-border px-4 py-3 text-sm"
              data-status-consequences
            >
              <p className="mb-3 font-medium">
                {props.pendingTransition?.blockedReason
                  ? "Cambio pendiente"
                  : "Cambios al guardar"}
              </p>
              <dl className="space-y-3">
                {props.pendingTransition?.rows.map((row) => (
                  <div
                    key={row.label}
                    className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1"
                  >
                    <dt className="text-muted-foreground">{row.label}</dt>
                    <dd className="text-right">
                      {row.before === row.after ? (
                        <>
                          {row.after}{" "}
                          <span className="text-xs text-muted-foreground">
                            · Se conserva
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="text-muted-foreground">
                            {row.before}
                          </span>{" "}
                          → <strong className="font-medium">{row.after}</strong>
                        </>
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
            {props.pendingTransition?.blockedReason ? (
              <div className="space-y-3" role="status">
                <p className="text-sm text-muted-foreground">
                  {props.pendingTransition.blockedReason}
                </p>
                {props.isReviewUser && props.pendingRequisicion ? (
                  <Button
                    type="button"
                    onClick={() =>
                      props.onReviewApproval(props.pendingRequisicion!)
                    }
                  >
                    Revisar materiales
                  </Button>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Solicita la revisión a administración o finanzas.
                  </p>
                )}
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  onClick={props.onResetStatusHistoryDialog}
                >
                  Cerrar
                </Button>
              </div>
            ) : (
              <fieldset
                disabled={props.isSubmittingStatusHistory}
                className="min-w-0 space-y-5"
              >
                {props.isMarkingAsPaid && (
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="confirmed-payment-payee">
                        Pagado a (opcional)
                      </Label>
                      <Input
                        id="confirmed-payment-payee"
                        maxLength={150}
                        value={props.confirmedPaymentPayee}
                        onChange={(e) =>
                          props.onConfirmedPaymentPayeeChange(e.target.value)
                        }
                        placeholder="Beneficiario del pago confirmado"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="confirmed-payment-amount">
                        Importe pagado en MXN (opcional)
                      </Label>
                      <Input
                        id="confirmed-payment-amount"
                        type="number"
                        min="0"
                        step="0.01"
                        value={props.confirmedPaymentAmount}
                        onChange={(e) =>
                          props.onConfirmedPaymentAmountChange(e.target.value)
                        }
                        placeholder="Importe efectivamente pagado"
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Completa ambos datos para incluirlos en el aviso de pago.
                    </p>
                  </div>
                )}
                {props.isReceivingMaterials && (
                  <div className="space-y-2">
                    <Label htmlFor="materials-received-by">
                      Recibido por (opcional)
                    </Label>
                    <Input
                      id="materials-received-by"
                      maxLength={150}
                      value={props.materialsReceivedBy}
                      onChange={(e) =>
                        props.onMaterialsReceivedByChange(e.target.value)
                      }
                      placeholder="Nombre de quien recibió los materiales"
                    />
                  </div>
                )}
                <div className="space-y-2">
                  <Label
                    htmlFor="status-history-comment"
                    className="flex items-center gap-2 text-foreground"
                  >
                    <MessageSquare className="h-4 w-4 text-muted-foreground" />
                    {props.isMarkingAsPaid
                      ? "Comentario opcional"
                      : props.isReceivingMaterials
                        ? "Comentario (opcional con foto)"
                        : "Comentario *"}
                  </Label>
                  <MentionTextarea
                    id="status-history-comment"
                    value={props.statusHistoryComment}
                    mentions={props.statusHistoryMentions}
                    mentionableUsers={mentionableUsers ?? []}
                    disabled={props.isSubmittingStatusHistory}
                    onChange={(nextComment, nextMentions) => {
                      props.onStatusHistoryCommentChange(nextComment);
                      props.onStatusHistoryMentionsChange(nextMentions);
                    }}
                    placeholder="Ej. Pago confirmado con transferencia, entrega validada en obra, aprobación autorizada por dirección..."
                    className="min-h-[110px] border-border-strong resize-none"
                    square
                    showHint
                  />
                </div>

                <div className="space-y-2">
                  <p className="flex items-center gap-2 text-sm font-medium leading-none text-foreground">
                    <FileUp className="h-4 w-4 text-muted-foreground" />
                    {props.isReceivingMaterials
                      ? "Foto de nota de remisión (opcional)"
                      : "Documento opcional"}
                  </p>
                  {props.isReceivingMaterials ? (
                    <div className="flex flex-wrap gap-2">
                      <label className="cursor-pointer border border-dashed border-border-strong px-4 py-3 text-sm text-muted-foreground hover:border-success-border focus-within:ring-2 focus-within:ring-ring">
                        Tomar foto
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          className="sr-only"
                          onChange={(e) => {
                            props.onStatusHistoryDocumentChange(
                              e.target.files?.[0] ?? null,
                            );
                            e.target.value = "";
                          }}
                        />
                      </label>
                      <label className="cursor-pointer border border-dashed border-border-strong px-4 py-3 text-sm text-muted-foreground hover:border-success-border focus-within:ring-2 focus-within:ring-ring">
                        Elegir foto
                        <input
                          type="file"
                          accept="image/*"
                          className="sr-only"
                          onChange={(e) => {
                            props.onStatusHistoryDocumentChange(
                              e.target.files?.[0] ?? null,
                            );
                            e.target.value = "";
                          }}
                        />
                      </label>
                    </div>
                  ) : (
                    <label className="flex cursor-pointer items-center justify-between gap-3 border border-dashed border-border-strong px-4 py-3 text-sm text-muted-foreground hover:border-success-border focus-within:ring-2 focus-within:ring-ring">
                      <span className="flex min-w-0 flex-1 items-center gap-2">
                        <Paperclip className="h-4 w-4 flex-shrink-0 text-muted-foreground" />
                        <span className="truncate">
                          {props.statusHistoryDocument
                            ? props.statusHistoryDocument.name
                            : "Adjuntar comprobante, factura o evidencia"}
                        </span>
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        Seleccionar
                      </span>
                      <input
                        type="file"
                        className="sr-only"
                        onChange={(e) =>
                          props.onStatusHistoryDocumentChange(
                            e.target.files?.[0] ?? null,
                          )
                        }
                      />
                    </label>
                  )}
                  {props.statusHistoryDocument && (
                    <p className="text-xs text-muted-foreground">
                      Archivo seleccionado: {props.statusHistoryDocument.name}
                    </p>
                  )}
                  {props.statusHistoryDocument && (
                    <button
                      type="button"
                      onClick={() => props.onStatusHistoryDocumentChange(null)}
                      className="min-h-11 text-xs text-destructive hover:text-destructive/80"
                    >
                      Quitar documento
                    </button>
                  )}
                </div>

                <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    className="rounded-none"
                    onClick={props.onResetStatusHistoryDialog}
                    disabled={props.isSubmittingStatusHistory}
                  >
                    Cancelar
                  </Button>
                  <Button
                    type="button"
                    className="rounded-none bg-success text-on-color hover:bg-success/90"
                    onClick={props.onConfirmStatusHistory}
                    disabled={
                      props.isSubmittingStatusHistory ||
                      (!props.isMarkingAsPaid &&
                        !props.statusHistoryComment.trim() &&
                        !(
                          props.isReceivingMaterials &&
                          props.statusHistoryDocument
                        ))
                    }
                  >
                    {props.isSubmittingStatusHistory && (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    )}
                    Guardar cambio
                  </Button>
                </div>
              </fieldset>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={props.deleteDialogOpen}
        onOpenChange={props.onDeleteDialogOpenChange}
      >
        <AlertDialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-y-auto p-4 [overflow-wrap:anywhere] sm:p-6 [&_button]:min-h-11">
          <AlertDialogHeader className="text-left">
            <AlertDialogTitle>¿Eliminar requisición?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta acción no se puede deshacer. Se eliminará la requisición y
              sus items operativos, pero se conservará el historial y los
              documentos asociados como respaldo de auditoría.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={props.onDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Eliminar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
