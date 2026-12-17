import type { FunctionReturnType } from "convex/server";
import { CheckCircle, CreditCard, PackageCheck, type LucideIcon } from "lucide-react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { isRequisicionApproved } from "../../../convex/requisicionStateRules";

export type ProyectoRequisicion = FunctionReturnType<
  typeof api.requisiciones.getByProyecto
>[number];

export type RequisicionTabKey =
  | "por_revisar"
  | "aprobadas"
  | "pagadas"
  | "recibidas";

export type RequisicionClaseKey = "todas" | "materiales" | "estimaciones";

export type PipelineStageKey = "aprobadas" | "pagadas" | "recibidas";

export type StatusHistoryDocument = {
  storage_id: Id<"_storage">;
  nombre: string;
  type: string;
  size: number;
};

export type PendingStatusChange = {
  requisicionId: Id<"requisiciones">;
  targetStage?: PipelineStageKey;
  paymentStatus?: string;
  deliveryStatus?: string;
  title: string;
  description: string;
};

export type PipelineStage = {
  key: PipelineStageKey;
  label: string;
  icon: LucideIcon;
  complete: boolean;
};

export const RESPONSIVE_DIALOG_CLASS_NAME =
  "grid-cols-[minmax(0,1fr)] max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-y-auto p-4 [overflow-wrap:anywhere] sm:p-6 [&>div]:min-w-0 [&>button]:flex [&>button]:h-11 [&>button]:w-11 [&>button]:items-center [&>button]:justify-center [&>button]:right-1 [&>button]:top-1 [&_button]:min-h-11";

export function parseDateForSort(dateStr: string): number {
  const parts = dateStr.split("/");
  if (parts.length !== 3) return 0;
  const day = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10) - 1;
  const year = parseInt(parts[2], 10);
  return new Date(year, month, day).getTime();
}

export function formatDate(dateStr: string): string {
  const parts = dateStr.split("/");
  if (parts.length !== 3) return dateStr;
  const months = [
    "enero",
    "febrero",
    "marzo",
    "abril",
    "mayo",
    "junio",
    "julio",
    "agosto",
    "septiembre",
    "octubre",
    "noviembre",
    "diciembre",
  ];
  const day = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10) - 1;
  const year = parseInt(parts[2], 10);
  return `${day} de ${months[month]} del ${year}`;
}

export function formatNotificationDate(timestamp?: number): string {
  if (!timestamp) return "Pendiente";
  return new Date(timestamp).toLocaleString("es-MX", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function getApprovedItemsCount(req: ProyectoRequisicion) {
  if (!req.items) return { approved: 0, total: 0 };
  const approved = req.items.filter((i) => i.status_revision === "aprobado").length;
  return { approved, total: req.items.length };
}

export function getRequisicionMontoTotal(req: ProyectoRequisicion): number {
  if (req.tipo === "estimacion") {
    return req.estimacion?.neto_a_pagar ?? 0;
  }
  return req.items?.reduce((sum, item) => sum + (item.monto || 0), 0) || 0;
}

export function getPipelineStages(req: ProyectoRequisicion): PipelineStage[] {
  if (req.tipo === "estimacion") {
    const isPartialPaid =
      req.status !== "Pagado" && (req.pagado_estimacion ?? 0) > 0;
    return [
      {
        key: "aprobadas",
        label: isRequisicionApproved(req)
          ? "Autorizada"
          : req.status_revision === "Rechazada"
            ? "Rechazada"
            : "Por revisar",
        icon: CheckCircle,
        complete: isRequisicionApproved(req),
      },
      {
        key: "pagadas",
        label:
          req.status === "Pagado"
            ? "Pagada"
            : req.status === "Cancelado"
              ? "Cancelada"
              : isPartialPaid
                ? "Pago parcial"
                : "Pago pendiente",
        icon: CreditCard,
        complete: req.status === "Pagado",
      },
      {
        key: "recibidas",
        label: req.tiene_factura ? "Factura ✓" : "Factura pendiente",
        icon: PackageCheck,
        complete: Boolean(req.tiene_factura),
      },
    ];
  }
  return [
    {
      key: "aprobadas",
      label:
        req.status_revision === "Parcialmente Aprobada"
          ? "Aprobación parcial"
          : isRequisicionApproved(req)
            ? "Aprobada"
            : req.status_revision === "Rechazada"
              ? "Rechazada"
              : "Por revisar",
      icon: CheckCircle,
      complete: isRequisicionApproved(req),
    },
    {
      key: "pagadas",
      label:
        req.status === "Pagado"
          ? "Pagada"
          : req.status === "Cancelado"
            ? "Pago cancelado"
            : "Pago pendiente",
      icon: CreditCard,
      complete: req.status === "Pagado",
    },
    {
      key: "recibidas",
      label:
        req.status_entrega === "Completo"
          ? "Recibida"
          : req.status_entrega === "Parcial"
            ? "Entrega parcial"
            : "Entrega pendiente",
      icon: PackageCheck,
      complete: req.status_entrega === "Completo",
    },
  ];
}

export function canUpdatePipelineStage(
  currentUser: { _id: Id<"users">; role?: string } | null | undefined,
  req: ProyectoRequisicion,
  stage: PipelineStageKey,
): boolean {
  if (!currentUser) return false;
  if (stage === "aprobadas" || stage === "pagadas") {
    return currentUser.role === "admin" || currentUser.role === "finance";
  }
  return (
    currentUser.role === "admin" ||
    currentUser.role === "user" ||
    (currentUser.role === "contratista" && req.solicitante_id === currentUser._id)
  );
}

export function getRequisicionCategoryLabel(req: ProyectoRequisicion): string {
  if (req.tipo === "estimacion" && req.estimacion) {
    const partidaName = req.partida?.nombre || req.contrato?.partida_nombre || "ESTIMACIÓN";
    const contractor = req.contrato?.nombre ? ` · ${req.contrato.nombre}` : "";
    return `${req.estimacion.codigo} — ${partidaName}${contractor}`.toUpperCase();
  }
  const familias = [...new Set(req.items?.map((i) => i.familia) || [])];
  const subPartidas = [
    ...new Set(req.items?.map((i) => i.sub_partida).filter(Boolean) || []),
  ];
  return familias.length > 0
    ? `${familias[0]?.toUpperCase()}${subPartidas.length > 0 ? ` — ${subPartidas.join(", ").toUpperCase()}` : ""}`
    : "SIN CATEGORÍA";
}
