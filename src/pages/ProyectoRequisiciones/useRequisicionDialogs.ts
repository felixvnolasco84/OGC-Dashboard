import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { getRequisicionStateChange } from "../../../convex/requisicionStateRules";
import { isValidRemissionPhoto } from "@/lib/requisicionNotificationMatrix";
import {
  trimMentionDraft,
  type CommentMentionDraft,
} from "@/components/mentions/mentionTypes";
import {
  canUpdatePipelineStage,
  getPipelineStages,
  type PendingStatusChange,
  type PipelineStageKey,
  type ProyectoRequisicion,
  type StatusHistoryDocument,
} from "./requisicionesTypes";

export function useRequisicionDialogs({
  requisiciones,
  currentUser,
  isReviewUser,
  onReviewApproval,
}: {
  requisiciones: ProyectoRequisicion[] | undefined;
  currentUser: { _id: Id<"users">; name: string; role?: string } | null | undefined;
  isReviewUser: boolean;
  onReviewApproval: (req: ProyectoRequisicion) => void;
}) {
  const deleteRequisicion = useMutation(api.requisiciones.deleteRequisicion);
  const updateStatus = useMutation(api.requisiciones.updateStatus);
  const updateStatusEntrega = useMutation(api.requisiciones.updateStatusEntrega);
  const generateRequisicionUploadUrl = useMutation(
    api.requisiciones.generateUploadUrl,
  );
  const generateRemissionUploadUrl = useMutation(
    api.requisiciones.generateRemissionUploadUrl,
  );
  const addRemissionPhotos = useMutation(api.requisiciones.addRemissionPhotos);
  const requestOnsitePayment = useMutation(
    api.requisiciones.requestOnsitePayment,
  );

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [requisicionToDelete, setRequisicionToDelete] =
    useState<Id<"requisiciones"> | null>(null);

  const [onsitePaymentReqId, setOnsitePaymentReqId] =
    useState<Id<"requisiciones"> | null>(null);
  const [onsitePaymentAmount, setOnsitePaymentAmount] = useState("");
  const [onsitePaymentReason, setOnsitePaymentReason] = useState("");
  const [isRequestingOnsitePayment, setIsRequestingOnsitePayment] =
    useState(false);

  const [statusHistoryDialogOpen, setStatusHistoryDialogOpen] = useState(false);
  const [pendingStatusChange, setPendingStatusChange] =
    useState<PendingStatusChange | null>(null);
  const [statusHistoryComment, setStatusHistoryComment] = useState("");
  const [statusHistoryMentions, setStatusHistoryMentions] = useState<CommentMentionDraft[]>([]);
  const [confirmedPaymentPayee, setConfirmedPaymentPayee] = useState("");
  const [confirmedPaymentAmount, setConfirmedPaymentAmount] = useState("");
  const [materialsReceivedBy, setMaterialsReceivedBy] = useState("");
  const [statusHistoryDocument, setStatusHistoryDocument] =
    useState<File | null>(null);
  const [isSubmittingStatusHistory, setIsSubmittingStatusHistory] =
    useState(false);
  const submittingStatusHistoryRef = useRef(false);

  const [remissionReqId, setRemissionReqId] =
    useState<Id<"requisiciones"> | null>(null);
  const [remissionPhotos, setRemissionPhotos] = useState<File[]>([]);
  const [isUploadingRemission, setIsUploadingRemission] = useState(false);

  useEffect(() => {
    setConfirmedPaymentPayee("");
    setConfirmedPaymentAmount("");
    setMaterialsReceivedBy("");
  }, [statusHistoryDialogOpen]);

  const isMarkingAsPaid =
    pendingStatusChange?.targetStage === "pagadas" ||
    pendingStatusChange?.paymentStatus === "Pagado";
  const isReceivingMaterials =
    pendingStatusChange?.targetStage === "recibidas" ||
    pendingStatusChange?.deliveryStatus === "Parcial" ||
    pendingStatusChange?.deliveryStatus === "Completo";

  const resetStatusHistoryDialog = useCallback(() => {
    setStatusHistoryDialogOpen(false);
    setPendingStatusChange(null);
    setStatusHistoryComment("");
    setStatusHistoryMentions([]);
    setStatusHistoryDocument(null);
  }, []);

  const openDeleteDialog = useCallback((requisicionId: Id<"requisiciones">) => {
    setRequisicionToDelete(requisicionId);
    setDeleteDialogOpen(true);
  }, []);

  const openRemissionDialog = useCallback((requisicionId: Id<"requisiciones">) => {
    setRemissionReqId(requisicionId);
    setRemissionPhotos([]);
  }, []);

  const openOnsitePaymentDialog = useCallback(
    (requisicionId: Id<"requisiciones">) => {
      setOnsitePaymentReqId(requisicionId);
      setOnsitePaymentAmount("");
      setOnsitePaymentReason("");
    },
    [],
  );

  const openPipelineStatusDialog = useCallback(
    (req: ProyectoRequisicion, targetStage: PipelineStageKey) => {
      if (
        submittingStatusHistoryRef.current ||
        !canUpdatePipelineStage(currentUser, req, targetStage)
      ) {
        return;
      }
      if (
        getPipelineStages(req).find((stage) => stage.key === targetStage)
          ?.complete
      ) {
        toast.info(
          "Esta condición ya está cumplida. No se realizaron cambios.",
        );
        return;
      }
      if (targetStage === "aprobadas") {
        resetStatusHistoryDialog();
        onReviewApproval(req);
        return;
      }
      const stageLabel = targetStage === "pagadas" ? "Pagada" : "Recibida";
      setPendingStatusChange({
        requisicionId: req._id,
        targetStage,
        title: `Cambiar a ${stageLabel}`,
        description:
          targetStage === "recibidas"
            ? "Registra la recepción de materiales. Puedes tomar o elegir una foto de la nota de remisión."
            : "Registra el motivo del cambio. Puedes adjuntar un comprobante, factura u otro soporte.",
      });
      setStatusHistoryComment("");
      setStatusHistoryMentions([]);
      setStatusHistoryDocument(null);
      setStatusHistoryDialogOpen(true);
    },
    [currentUser, onReviewApproval, resetStatusHistoryDialog],
  );

  const openPaymentStatusDialog = useCallback(
    (req: ProyectoRequisicion, paymentStatus: string) => {
      if (
        submittingStatusHistoryRef.current ||
        !canUpdatePipelineStage(currentUser, req, "pagadas") ||
        req.status === paymentStatus
      ) {
        return;
      }
      setPendingStatusChange({
        requisicionId: req._id,
        paymentStatus,
        title: `Cambiar pago a ${paymentStatus}`,
        description:
          "Agrega un comentario para el historial. El documento es opcional y puede ser factura, comprobante o soporte de pago.",
      });
      setStatusHistoryComment("");
      setStatusHistoryMentions([]);
      setStatusHistoryDocument(null);
      setStatusHistoryDialogOpen(true);
    },
    [currentUser],
  );

  const openDeliveryStatusDialog = useCallback(
    (req: ProyectoRequisicion, deliveryStatus: string) => {
      if (
        submittingStatusHistoryRef.current ||
        !canUpdatePipelineStage(currentUser, req, "recibidas") ||
        (req.status_entrega || "Pendiente") === deliveryStatus
      ) {
        return;
      }
      setPendingStatusChange({
        requisicionId: req._id,
        deliveryStatus,
        title: `Cambiar entrega a ${deliveryStatus}`,
        description:
          deliveryStatus === "Parcial" || deliveryStatus === "Completo"
            ? "Agrega un comentario para el historial. Puedes tomar o elegir una foto de la nota de remisión."
            : "Agrega un comentario para el historial del cambio.",
      });
      setStatusHistoryComment("");
      setStatusHistoryMentions([]);
      setStatusHistoryDocument(null);
      setStatusHistoryDialogOpen(true);
    },
    [currentUser],
  );

  const closeRemissionDialog = useCallback(() => {
    setRemissionReqId(null);
    setRemissionPhotos([]);
  }, []);

  const addSelectedRemissionPhotos = useCallback((files: FileList | null) => {
    if (!files) return;
    setRemissionPhotos((current) => [...current, ...Array.from(files)]);
  }, []);

  const handleUploadRemissionPhotos = async () => {
    if (!remissionReqId || remissionPhotos.length === 0) return;
    if (remissionPhotos.some((file) => !isValidRemissionPhoto(file))) {
      toast.error("Cada nota de remisión debe ser una imagen menor a 10 MB.");
      return;
    }
    setIsUploadingRemission(true);
    try {
      const documentos: StatusHistoryDocument[] = [];
      for (const file of remissionPhotos) {
        const uploadUrl = await generateRemissionUploadUrl({
          id: remissionReqId,
        });
        const response = await fetch(uploadUrl, {
          method: "POST",
          headers: { "Content-Type": file.type },
          body: file,
        });
        if (!response.ok) throw new Error("No se pudo subir una de las fotos.");
        const { storageId } = await response.json();
        documentos.push({
          storage_id: storageId as Id<"_storage">,
          nombre: file.name,
          type: file.type,
          size: file.size,
        });
      }
      await addRemissionPhotos({ id: remissionReqId, documentos });
      toast.success("Notas de remisión agregadas");
      closeRemissionDialog();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "No se pudieron agregar las notas de remisión.",
      );
    } finally {
      setIsUploadingRemission(false);
    }
  };

  const handleRequestOnsitePayment = async () => {
    if (!onsitePaymentReqId || isRequestingOnsitePayment) return;
    const importe = Number(onsitePaymentAmount);
    if (
      !Number.isFinite(importe) ||
      importe <= 0 ||
      !onsitePaymentReason.trim()
    ) {
      toast.error("Ingresa un importe y motivo válidos");
      return;
    }
    setIsRequestingOnsitePayment(true);
    try {
      await requestOnsitePayment({
        id: onsitePaymentReqId,
        importe,
        motivo: onsitePaymentReason.trim(),
      });
      toast.success("Solicitud de pago en obra enviada");
      setOnsitePaymentReqId(null);
      setOnsitePaymentAmount("");
      setOnsitePaymentReason("");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "No se pudo solicitar el pago",
      );
    } finally {
      setIsRequestingOnsitePayment(false);
    }
  };

  const handleDelete = async () => {
    if (!requisicionToDelete || !currentUser) return;
    try {
      await deleteRequisicion({
        id: requisicionToDelete,
        changed_by_id: currentUser._id,
        changed_by_name: currentUser.name,
      });
      toast.success("Requisición eliminada", {
        description: "La requisición ha sido eliminada exitosamente.",
      });
      setDeleteDialogOpen(false);
      setRequisicionToDelete(null);
    } catch (error) {
      console.error("Error deleting requisicion:", error);
      toast.error("Error al eliminar", {
        description:
          error instanceof Error
            ? error.message
            : "No se pudo eliminar la requisición.",
      });
    }
  };

  const handleConfirmStatusHistory = async () => {
    if (
      !pendingStatusChange ||
      !currentUser ||
      submittingStatusHistoryRef.current
    ) {
      return;
    }
    const req = requisiciones?.find(
      (item) => item._id === pendingStatusChange.requisicionId,
    );
    if (!req) {
      toast.error("No se encontró la requisición.");
      return;
    }
    const change = {
      paymentStatus:
        pendingStatusChange.paymentStatus ??
        (pendingStatusChange.targetStage === "pagadas" ? "Pagado" : undefined),
      deliveryStatus:
        pendingStatusChange.deliveryStatus ??
        (pendingStatusChange.targetStage === "recibidas"
          ? "Completo"
          : undefined),
    };
    const transition = getRequisicionStateChange(req, change);
    if (!transition.changed) {
      toast.info("El estado ya está registrado. No se realizaron cambios.");
      resetStatusHistoryDialog();
      return;
    }
    if (
      !canUpdatePipelineStage(
        currentUser,
        req,
        change.paymentStatus ? "pagadas" : "recibidas",
      ) ||
      transition.blockedReason
    ) {
      toast.error(
        transition.blockedReason || "Sin permisos para actualizar este estado",
      );
      return;
    }
    const trimmed = trimMentionDraft(statusHistoryComment, statusHistoryMentions);
    const comment = trimmed.text || undefined;
    const mentions = comment && trimmed.mentions.length > 0 ? trimmed.mentions : undefined;
    if (
      isMarkingAsPaid &&
      (confirmedPaymentPayee.trim() || confirmedPaymentAmount.trim()) &&
      (!confirmedPaymentPayee.trim() ||
        !confirmedPaymentAmount.trim() ||
        !Number.isFinite(Number(confirmedPaymentAmount)) ||
        Number(confirmedPaymentAmount) < 0 ||
        Math.abs(
          Number(confirmedPaymentAmount) * 100 -
            Math.round(Number(confirmedPaymentAmount) * 100),
        ) > 0.000001)
    ) {
      toast.error(
        "Completa el beneficiario y el importe efectivamente pagado con hasta dos decimales.",
      );
      return;
    }
    if (
      !comment &&
      !isMarkingAsPaid &&
      !(isReceivingMaterials && statusHistoryDocument)
    ) {
      toast.error(
        isReceivingMaterials
          ? "Agrega un comentario o una foto de la remisión."
          : "Agrega un comentario para registrar el cambio.",
      );
      return;
    }

    submittingStatusHistoryRef.current = true;
    setIsSubmittingStatusHistory(true);
    try {
      let documentos: StatusHistoryDocument[] | undefined;
      if (statusHistoryDocument) {
        if (isReceivingMaterials && !isValidRemissionPhoto(statusHistoryDocument)) {
          throw new Error("Selecciona una foto de la remisión menor a 10 MB.");
        }
        const uploadUrl = await generateRequisicionUploadUrl();
        const uploadResult = await fetch(uploadUrl, {
          method: "POST",
          headers: {
            "Content-Type":
              statusHistoryDocument.type || "application/octet-stream",
          },
          body: statusHistoryDocument,
        });
        if (!uploadResult.ok) {
          throw new Error("No se pudo subir el documento.");
        }
        const { storageId } = await uploadResult.json();
        documentos = [
          {
            storage_id: storageId as Id<"_storage">,
            nombre: statusHistoryDocument.name,
            type: statusHistoryDocument.type || "application/octet-stream",
            size: statusHistoryDocument.size,
          },
        ];
      }

      if (change.paymentStatus) {
        const result = await updateStatus({
          id: req._id,
          status: change.paymentStatus,
          expected_status: transition.before,
          pago_confirmado:
            change.paymentStatus === "Pagado" &&
            confirmedPaymentPayee.trim() &&
            confirmedPaymentAmount.trim()
              ? {
                  beneficiario: confirmedPaymentPayee.trim(),
                  importe: Number(confirmedPaymentAmount),
                }
              : undefined,
          comentario: comment,
          mentions,
          documentos,
          changed_by_id: currentUser._id,
          changed_by_name: currentUser.name,
        });
        if (result.changed) {
          toast.success(`Pago: ${transition.before} → ${change.paymentStatus}`);
        } else {
          toast.info("El pago ya tenía ese estado. No se realizaron cambios.");
        }
      } else if (change.deliveryStatus) {
        const result = await updateStatusEntrega({
          id: req._id,
          status_entrega: change.deliveryStatus,
          expected_status_entrega: transition.before,
          recibido_por_nombre:
            change.deliveryStatus !== "Pendiente"
              ? materialsReceivedBy.trim() || undefined
              : undefined,
          comentario: comment,
          mentions,
          documentos,
          changed_by_id: currentUser._id,
          changed_by_name: currentUser.name,
        });
        if (result.changed) {
          toast.success(
            `Entrega: ${transition.before} → ${change.deliveryStatus}`,
          );
        } else {
          toast.info(
            "La entrega ya tenía ese estado. No se realizaron cambios.",
          );
        }
      }

      resetStatusHistoryDialog();
    } catch (error) {
      console.error("Error saving status history:", error);
      toast.error("No se pudo actualizar el estado", {
        description:
          error instanceof Error
            ? error.message
            : "No se pudo registrar el cambio.",
      });
    } finally {
      submittingStatusHistoryRef.current = false;
      setIsSubmittingStatusHistory(false);
    }
  };

  const pendingRequisicion = useMemo(
    () =>
      requisiciones?.find(
        (req) => req._id === pendingStatusChange?.requisicionId,
      ),
    [pendingStatusChange?.requisicionId, requisiciones],
  );
  const pendingTransition = useMemo(
    () =>
      pendingRequisicion && pendingStatusChange
        ? getRequisicionStateChange(pendingRequisicion, {
            paymentStatus:
              pendingStatusChange.paymentStatus ??
              (pendingStatusChange.targetStage === "pagadas"
                ? "Pagado"
                : undefined),
            deliveryStatus:
              pendingStatusChange.deliveryStatus ??
              (pendingStatusChange.targetStage === "recibidas"
                ? "Completo"
                : undefined),
          })
        : undefined,
    [pendingRequisicion, pendingStatusChange],
  );

  return {
    isSubmittingStatusHistory,
    pendingStatusChange,
    openDeleteDialog,
    openRemissionDialog,
    openOnsitePaymentDialog,
    openPipelineStatusDialog,
    openPaymentStatusDialog,
    openDeliveryStatusDialog,
    resetStatusHistoryDialog,
    dialogsProps: {
      remissionReqId,
      remissionPhotos,
      isUploadingRemission,
      onCloseRemission: closeRemissionDialog,
      onAddRemissionPhotos: addSelectedRemissionPhotos,
      onRemoveRemissionPhoto: (index: number) =>
        setRemissionPhotos((current) =>
          current.filter((_, itemIndex) => itemIndex !== index),
        ),
      onUploadRemissionPhotos: handleUploadRemissionPhotos,
      onsitePaymentReqId,
      onsitePaymentAmount,
      onsitePaymentReason,
      isRequestingOnsitePayment,
      onCloseOnsitePayment: () => setOnsitePaymentReqId(null),
      onOnsiteAmountChange: setOnsitePaymentAmount,
      onOnsiteReasonChange: setOnsitePaymentReason,
      onRequestOnsitePayment: handleRequestOnsitePayment,
      statusHistoryDialogOpen,
      onStatusHistoryOpenChange: (open: boolean) => {
        if (submittingStatusHistoryRef.current) return;
        if (!open) resetStatusHistoryDialog();
        else setStatusHistoryDialogOpen(true);
      },
      pendingStatusChange,
      pendingRequisicion,
      pendingTransition,
      isReviewUser,
      isMarkingAsPaid,
      isReceivingMaterials,
      confirmedPaymentPayee,
      onConfirmedPaymentPayeeChange: setConfirmedPaymentPayee,
      confirmedPaymentAmount,
      onConfirmedPaymentAmountChange: setConfirmedPaymentAmount,
      materialsReceivedBy,
      onMaterialsReceivedByChange: setMaterialsReceivedBy,
      statusHistoryComment,
      onStatusHistoryCommentChange: setStatusHistoryComment,
      statusHistoryMentions,
      onStatusHistoryMentionsChange: setStatusHistoryMentions,
      statusHistoryDocument,
      onStatusHistoryDocumentChange: setStatusHistoryDocument,
      isSubmittingStatusHistory,
      onResetStatusHistoryDialog: resetStatusHistoryDialog,
      onConfirmStatusHistory: handleConfirmStatusHistory,
      onReviewApproval: (req: ProyectoRequisicion) => {
        resetStatusHistoryDialog();
        onReviewApproval(req);
      },
      deleteDialogOpen,
      onDeleteDialogOpenChange: setDeleteDialogOpen,
      onDelete: handleDelete,
    },
  };
}
