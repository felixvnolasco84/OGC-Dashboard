import {
  Clock,
  CreditCard,
  Edit2,
  Eye,
  FileUp,
  PackageCheck,
  Receipt,
  Trash2,
  Truck,
  UserPlus,
} from "lucide-react";
import type { Id } from "../../../convex/_generated/dataModel";
import { isRequisicionApproved } from "../../../convex/requisicionStateRules";
import { canAddRemissionPhotos } from "@/lib/requisicionNotificationMatrix";
import type { RequisicionActionGroup } from "./RequisicionContextMenu";
import {
  canUpdatePipelineStage,
  getPipelineStages,
  type PendingStatusChange,
  type PipelineStageKey,
  type ProyectoRequisicion,
} from "./requisicionesTypes";

export interface RequisicionActionHandlers {
  proyectoId: Id<"desarrollos">;
  currentUser: { _id: Id<"users">; role?: string } | null | undefined;
  isSubmittingStatusHistory: boolean;
  pendingStatusChange: PendingStatusChange | null;
  onOpenDetails: (id: Id<"requisiciones">) => void;
  onOpenHistory: (proyectoId: Id<"desarrollos">, id: Id<"requisiciones">) => void;
  onOpenRemission: (id: Id<"requisiciones">) => void;
  onOpenOnsitePayment: (id: Id<"requisiciones">) => void;
  onOpenEdit: (id: Id<"requisiciones">) => void;
  onOpenProvider: (id: Id<"requisiciones">) => void;
  onOpenPipelineStage: (req: ProyectoRequisicion, stage: PipelineStageKey) => void;
  onOpenPaymentStatus: (req: ProyectoRequisicion, status: string) => void;
  onOpenDeliveryStatus: (req: ProyectoRequisicion, status: string) => void;
  onOpenDelete: (id: Id<"requisiciones">) => void;
}

export function buildRequisicionActionGroups(
  req: ProyectoRequisicion,
  handlers: RequisicionActionHandlers,
): RequisicionActionGroup[] {
  const { currentUser, proyectoId, isSubmittingStatusHistory, pendingStatusChange } =
    handlers;
  const canManage =
    currentUser?.role === "admin" ||
    currentUser?.role === "user" ||
    (currentUser?.role === "contratista" && req.solicitante_id === currentUser._id);

  const groups: RequisicionActionGroup[] = [
    {
      label: "Acciones",
      actions: [
        {
          label: "Ver detalles",
          icon: Eye,
          onSelect: () => handlers.onOpenDetails(req._id),
        },
        {
          label: "Historial",
          icon: Clock,
          onSelect: () => handlers.onOpenHistory(proyectoId, req._id),
        },
      ],
    },
  ];

  const mainActions = groups[0].actions;
  if (
    currentUser?.role &&
    canAddRemissionPhotos({
      role: currentUser.role,
      status: req.status,
      hasProjectAccess: true,
    })
  ) {
    mainActions.push({
      label: "Agregar nota de remisión",
      icon: FileUp,
      onSelect: () => handlers.onOpenRemission(req._id),
    });
  }

  if (
    canManage &&
    isRequisicionApproved(req) &&
    req.status !== "Pagado" &&
    req.status !== "Cancelado" &&
    req.pago_obra?.estado !== "pendiente"
  ) {
    mainActions.push({
      label: "Solicitar pago en obra",
      icon: CreditCard,
      onSelect: () => handlers.onOpenOnsitePayment(req._id),
    });
  }

  if (canManage) {
    mainActions.push(
      {
        label: "Editar",
        icon: Edit2,
        onSelect: () => handlers.onOpenEdit(req._id),
      },
      {
        label: "Agregar proveedor",
        icon: UserPlus,
        onSelect: () => handlers.onOpenProvider(req._id),
      },
    );
  }

  const stageActions = getPipelineStages(req)
    .filter((stage) => !stage.complete && canUpdatePipelineStage(currentUser, req, stage.key))
    .map((stage) => ({
      label:
        stage.key === "aprobadas"
          ? "Revisar aprobación"
          : stage.key === "pagadas"
            ? "Registrar pago"
            : "Registrar entrega",
      icon: stage.icon,
      busy:
        isSubmittingStatusHistory &&
        pendingStatusChange?.requisicionId === req._id,
      disabled: isSubmittingStatusHistory,
      onSelect: () => handlers.onOpenPipelineStage(req, stage.key),
    }));

  if (stageActions.length > 0) {
    groups.push({ label: "Aprobación, pago y entrega", actions: stageActions });
  }

  if (currentUser?.role === "admin" || currentUser?.role === "finance") {
    const paymentStatuses =
      currentUser.role === "finance"
        ? ["Pagado", "Cancelado"]
        : ["En proceso", "Pagado", "Cancelado"];
    groups.push({
      label: "Estado de pago",
      icon: Receipt,
      actions: paymentStatuses.map((status) => ({
        label: status,
        icon: CreditCard,
        disabled: isSubmittingStatusHistory || status === req.status,
        complete: status === req.status,
        onSelect: () => handlers.onOpenPaymentStatus(req, status),
      })),
    });
  }

  if (canManage) {
    groups.push({
      label: "Estado de entrega",
      icon: Truck,
      actions: ["Pendiente", "Parcial", "Completo"].map((status) => ({
        label: status,
        icon: PackageCheck,
        disabled:
          isSubmittingStatusHistory ||
          status === (req.status_entrega || "Pendiente"),
        complete: status === (req.status_entrega || "Pendiente"),
        onSelect: () => handlers.onOpenDeliveryStatus(req, status),
      })),
    });
  }

  if (
    currentUser?.role === "admin" ||
    (currentUser?.role === "contratista" && req.solicitante_id === currentUser._id)
  ) {
    groups.push({
      label: "Eliminar",
      actions: [
        {
          label: "Eliminar",
          icon: Trash2,
          destructive: true,
          onSelect: () => handlers.onOpenDelete(req._id),
        },
      ],
    });
  }

  return groups;
}
