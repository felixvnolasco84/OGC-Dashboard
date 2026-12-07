import { useEffect, useMemo, useState, type RefObject } from "react";
import { useAction, useQuery } from "convex/react";
import { ChevronDown, ExternalLink, Loader2, Mail, Send } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import WhatsappNotificationHistory from "@/components/Whatsapp/WhatsappNotificationHistory";
import WhatsappProjectSettings from "@/components/Whatsapp/WhatsappProjectSettings";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  getRequisicionNotificationConfig,
  REQUISICION_NOTIFICATION_MATRIX,
  type RequisicionNotificationType,
} from "@/lib/requisicionNotificationMatrix";
import { cn } from "@/lib/utils";
import {
  RESPONSIVE_DIALOG_CLASS_NAME,
  formatNotificationDate,
  type ProyectoRequisicion,
} from "./requisicionesTypes";

function RequisicionNotificationsDialogContent({
  proyectoId,
  projectName,
  requisiciones,
  currentUser,
  onClose,
}: {
  proyectoId: Id<"desarrollos">;
  projectName: string;
  requisiciones: ProyectoRequisicion[] | undefined;
  currentUser: { name?: string; role?: string } | null | undefined;
  onClose: () => void;
}) {
  const sendEmailNotification = useAction(
    api.requisiciones.sendEmailNotification,
  );
  const [notificationType, setNotificationType] =
    useState<RequisicionNotificationType>("created");
  const [selectedNotificationReqId, setSelectedNotificationReqId] =
    useState<string>("latest");
  const [notificationMessage, setNotificationMessage] = useState("");
  const [isSendingNotification, setIsSendingNotification] = useState(false);

  const selectedNotificationReq = useMemo(() => {
    if (!requisiciones || requisiciones.length === 0) return null;
    if (selectedNotificationReqId !== "latest") {
      return (
        requisiciones.find((req) => req._id === selectedNotificationReqId) ??
        requisiciones[0]
      );
    }
    return [...requisiciones].sort(
      (a, b) => (b.created_at || 0) - (a.created_at || 0),
    )[0];
  }, [requisiciones, selectedNotificationReqId]);

  useEffect(() => {
    if (!requisiciones || selectedNotificationReqId === "latest") return;
    const stillExists = requisiciones.some(
      (req) => req._id === selectedNotificationReqId,
    );
    if (!stillExists) {
      setSelectedNotificationReqId("latest");
    }
  }, [requisiciones, selectedNotificationReqId]);

  const selectedNotificationConfig =
    getRequisicionNotificationConfig(notificationType);
  const canQueryNotifications =
    currentUser?.role === "admin" || currentUser?.role === "finance";

  const emailRecipients = useQuery(
    api.requisiciones.getEmailRecipients,
    canQueryNotifications
      ? {
          proyecto: proyectoId,
          notification_type: notificationType,
          exclude_current_user: true,
          ...(selectedNotificationReq?._id
            ? { requisicion_id: selectedNotificationReq._id }
            : {}),
        }
      : "skip",
  );
  const notificationEvents = useQuery(
    api.requisiciones.getNotificationEventsByProyecto,
    canQueryNotifications
      ? {
          proyecto: proyectoId,
          limit: 5,
        }
      : "skip",
  );

  const recipientsToNotifyCount = emailRecipients?.length ?? 0;
  const notificationRequiresMissingReq =
    selectedNotificationConfig.requiresRequisition && !selectedNotificationReq;

  const notificationCopy = useMemo(() => {
    const requisicionTitle = selectedNotificationReq
      ? `${selectedNotificationReq.tipo === "equipo" ? "Equipo" : "Material"} solicitado`
      : "Requisiciones";
    const statusLabel =
      selectedNotificationReq?.status_revision ||
      selectedNotificationReq?.status ||
      "On Going";
    const message =
      notificationMessage.trim() ||
      selectedNotificationReq?.descripcion ||
      selectedNotificationConfig.defaultMessage;

    return {
      action: selectedNotificationConfig.actionLabel,
      title: selectedNotificationConfig.subject,
      requisicionTitle,
      statusLabel,
      message,
    };
  }, [
    notificationMessage,
    selectedNotificationConfig,
    selectedNotificationReq,
  ]);

  const handleSendEmailNotification = async () => {
    if (notificationRequiresMissingReq) {
      toast.error("Selecciona una requisicion para este tipo de notificacion");
      return;
    }
    if (recipientsToNotifyCount === 0) {
      toast.warning("No hay destinatarios para esta notificacion", {
        description: "Revisa la audiencia definida en la matriz BA.",
      });
      return;
    }
    setIsSendingNotification(true);
    try {
      const result = await sendEmailNotification({
        proyecto: proyectoId,
        requisicion_id: selectedNotificationReq?._id,
        notification_type: notificationType,
        message: notificationMessage.trim() || undefined,
      });
      if (result.failed > 0) {
        toast.warning("Notificacion enviada parcialmente", {
          description: `Se envio a ${result.sent} destinatario${result.sent === 1 ? "" : "s"} y fallo ${result.failed}.`,
        });
      } else {
        toast.success("Notificacion enviada", {
          description: `Se envio a ${result.sent} destinatario${result.sent === 1 ? "" : "s"}.`,
        });
      }
      onClose();
      setNotificationMessage("");
    } catch (error) {
      console.error("Error sending requisicion email notification:", error);
      toast.error("No se pudo enviar el correo", {
        description:
          error instanceof Error
            ? error.message
            : "Revisa la configuracion de correo.",
      });
    } finally {
      setIsSendingNotification(false);
    }
  };

  return (
    <div className="grid max-h-[calc(100dvh-2rem)] grid-cols-1 overflow-y-auto lg:grid-cols-[360px_minmax(0,1fr)] lg:overflow-hidden">
      <div className="space-y-5 border-b border-border p-4 sm:space-y-6 sm:p-6 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto lg:border-b-0 lg:border-r">
        <DialogHeader className="min-w-0 pr-10 text-left">
          <DialogTitle className="flex items-center gap-2 text-xl font-normal text-foreground">
            <Mail className="h-5 w-5 text-muted-foreground" />
            Notificaciones de requisiciones
          </DialogTitle>
          <DialogDescription>
            Envía una actualización con plantilla OGC a los usuarios con acceso a
            este proyecto.
          </DialogDescription>
        </DialogHeader>

        {canQueryNotifications && (
          <WhatsappProjectSettings proyecto={proyectoId} />
        )}

        <div className="space-y-2">
          <Label htmlFor="notif-type-select">Tipo de notificación</Label>
          <Select
            value={notificationType}
            onValueChange={(value) =>
              setNotificationType(value as RequisicionNotificationType)
            }
          >
            <SelectTrigger id="notif-type-select" className="min-w-0 rounded-none h-11 [&>span]:truncate">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {REQUISICION_NOTIFICATION_MATRIX.filter(
                (item) => item.type !== "onsite_payment_requested",
              ).map((item) => (
                <SelectItem key={item.type} value={item.type}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="border border-border bg-card p-4 text-sm">
          <div className="grid min-w-0 grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
            <div>
              <p className="text-xs text-muted-foreground">Audiencia</p>
              <p className="mt-1 text-foreground">
                {selectedNotificationConfig.audienceLabel}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Canal</p>
              <p className="mt-1 text-foreground">
                {selectedNotificationConfig.channelsLabel}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Prioridad</p>
              <p className="mt-1 text-foreground">
                {selectedNotificationConfig.priorityLabel}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">SLA</p>
              <p className="mt-1 text-foreground">
                {selectedNotificationConfig.slaLabel}
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="notif-requisicion-select">Requisición</Label>
          <Select
            value={selectedNotificationReqId}
            onValueChange={setSelectedNotificationReqId}
          >
            <SelectTrigger id="notif-requisicion-select" className="min-w-0 rounded-none h-11 [&>span]:truncate">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="latest">Última requisición</SelectItem>
              {requisiciones?.map((req) => (
                <SelectItem key={req._id} value={req._id}>
                  {req.tipo === "equipo" ? "Equipo" : "Material"} ·{" "}
                  {req.solicitante_nombre}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label htmlFor="notif-message-textarea">Mensaje</Label>
          <textarea
            id="notif-message-textarea"
            value={notificationMessage}
            onChange={(e) => setNotificationMessage(e.target.value)}
            placeholder="Ej. Se requiere revisar esta requisición antes de autorizar la compra."
            className="min-h-28 w-full resize-none rounded-none border border-border-strong bg-card px-3 py-2 text-sm text-foreground outline-none focus:border-border-strong"
          />
        </div>

        <div className="border border-border bg-card p-4">
          <p className="text-sm text-muted-foreground">Destinatarios</p>
          <p className="mt-1 text-2xl text-foreground">
            {recipientsToNotifyCount}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Usuarios activos que coinciden con la audiencia definida.
          </p>
          {notificationRequiresMissingReq && (
            <p className="mt-2 text-xs text-destructive">
              Este tipo requiere seleccionar una requisición.
            </p>
          )}
        </div>

        <div className="border border-border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-medium text-foreground">
              Eventos recientes
            </p>
            <Badge variant="outline" className="text-2xs">
              notification_events
            </Badge>
          </div>
          <div className="mt-3 space-y-3">
            {!notificationEvents ? (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Cargando eventos...
              </div>
            ) : notificationEvents.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Aun no hay envios registrados para este proyecto.
              </p>
            ) : (
              notificationEvents.map((event) => {
                if (event.channel === "whatsapp") {
                  return (
                    <WhatsappNotificationHistory key={event._id} event={event} />
                  );
                }
                const readCount = event.deliveries.filter(
                  (delivery) =>
                    delivery.channel === "in_app" && Boolean(delivery.read_at),
                ).length;
                return (
                  <div
                    key={event._id}
                    className="border border-border bg-card p-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">
                          {event.subject}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {event.actor_name} ·{" "}
                          {formatNotificationDate(
                            event.sent_at || event.created_at,
                          )}
                        </p>
                      </div>
                      <Badge
                        variant="secondary"
                        className="shrink-0 rounded-none text-2xs uppercase"
                      >
                        {(
                          {
                            pending: "En proceso",
                            sent: "Enviado",
                            partial: "Parcial",
                            failed: "Fallido",
                            no_recipients: "Sin destinatarios",
                          } as Record<string, string>
                        )[event.status] || event.status}
                      </Badge>
                    </div>
                    <div className="mt-3 grid min-w-0 grid-cols-1 gap-2 text-xs text-muted-foreground sm:grid-cols-3">
                      <span>Correos enviados: {event.sent_count}</span>
                      <span>Correos fallidos: {event.failed_count}</span>
                      <span>Leídos en app: {readCount}</span>
                    </div>
                    {event.deliveries
                      .filter(
                        (delivery) =>
                          delivery.channel === "email" &&
                          delivery.status === "failed",
                      )
                      .map((delivery) => (
                        <p
                          key={delivery._id}
                          className="mt-2 text-xs text-danger"
                        >
                          {delivery.recipient_email}:{" "}
                          {delivery.error || "No se pudo enviar el correo"}
                        </p>
                      ))}
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
          <Button
            variant="outline"
            className="w-full rounded-none sm:w-auto"
            onClick={onClose}
          >
            Cancelar
          </Button>
          <Button
            className="w-full rounded-none sm:w-auto"
            onClick={handleSendEmailNotification}
            disabled={
              isSendingNotification ||
              !emailRecipients ||
              recipientsToNotifyCount === 0 ||
              notificationRequiresMissingReq
            }
          >
            {isSendingNotification ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Send className="mr-2 h-4 w-4" />
            )}
            Enviar correo
          </Button>
        </div>
      </div>

      <div className="bg-muted p-4 sm:p-8 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto">
        <div className="mx-auto max-w-[680px] overflow-hidden rounded-xl border border-border bg-card">
          <div className="flex justify-center px-5 py-6 sm:px-8 sm:py-8">
            <img
              src="https://www.ogc.mx/_next/static/media/Logo.a1dfe6e3.svg"
              alt="OGC"
              className="h-14 w-auto"
            />
          </div>
          <div className="h-1 bg-primary" />
          <div className="px-5 py-8 sm:px-8 sm:py-14 xl:px-14">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:gap-5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-muted text-sm font-medium text-foreground">
                {(currentUser?.name || "OGC")
                  .split(" ")
                  .filter(Boolean)
                  .slice(0, 2)
                  .map((part) => part[0])
                  .join("")
                  .toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xl leading-relaxed text-foreground sm:text-2xl">
                  <span>{currentUser?.name || "Usuario OGC"} </span>
                  <span className="text-info">
                    {notificationCopy.action}
                  </span>
                  <span> en </span>
                  <span className="font-semibold">
                    {notificationCopy.requisicionTitle}
                  </span>
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2 text-base text-muted-foreground">
                  <span className="h-2 w-2 rounded-full bg-success" />
                  <span>{projectName}</span>
                  <ChevronDown className="h-4 w-4 -rotate-90 text-muted-foreground" />
                  <span>{notificationCopy.statusLabel}</span>
                </div>
                <p className="mt-8 text-sm text-muted-foreground">
                  {new Date().toLocaleDateString("es-MX", {
                    day: "2-digit",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </p>
                <p className="mt-6 text-lg leading-relaxed text-foreground">
                  {notificationCopy.message}
                </p>
                <div className="mt-8 flex justify-center sm:mt-12">
                  <Button className="w-full rounded bg-info text-on-color px-6 py-6 text-base hover:bg-info/90 sm:w-auto sm:px-8">
                    <ExternalLink className="mr-2 h-4 w-4" />
                    Ver requisiciones
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function RequisicionNotificationsDialog({
  open,
  onOpenChange,
  returnFocusRef,
  proyectoId,
  projectName,
  requisiciones,
  currentUser,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocusRef: RefObject<HTMLButtonElement>;
  proyectoId: Id<"desarrollos">;
  projectName: string;
  requisiciones: ProyectoRequisicion[] | undefined;
  currentUser: { name?: string; role?: string } | null | undefined;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          RESPONSIVE_DIALOG_CLASS_NAME,
          "max-w-5xl rounded-none p-0 sm:p-0 overflow-hidden",
        )}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocusRef.current?.focus({ preventScroll: true });
        }}
      >
        {open && (
          <RequisicionNotificationsDialogContent
            proyectoId={proyectoId}
            projectName={projectName}
            requisiciones={requisiciones}
            currentUser={currentUser}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
