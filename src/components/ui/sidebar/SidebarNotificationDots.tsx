import { useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { cn } from "@/lib/utils";

export function RequisicionNotificationDot({
  proyectoId,
  userId,
  userRole,
}: {
  proyectoId: Id<"desarrollos">;
  userId?: Id<"users">;
  userRole?: string;
}) {
  const unreadSummary = useQuery(
    api.requisicion_history.getUnreadSummary,
    userId ? { user_id: userId, proyecto: proyectoId, user_role: userRole } : "skip",
  );

  if (!unreadSummary || unreadSummary.total === 0) {
    return null;
  }

  // Green for new requisiciones (priority), blue for updates only
  const dotColor = unreadSummary.hasNew
    ? "bg-success"
    : unreadSummary.hasUpdated
      ? "bg-info"
      : "bg-subtle-foreground";

  return (
    <span
      className={cn("w-2 h-2 rounded-full", dotColor)}
      title={`${unreadSummary.total} cambio${unreadSummary.total > 1 ? "s" : ""} sin leer`}
    />
  );
}

export function RfiNotificationDot({
  proyectoId,
}: {
  proyectoId: Id<"desarrollos">;
}) {
  const unreadSummary = useQuery(api.rfis.getUnreadSummary, {
    proyecto: proyectoId,
  });

  if (!unreadSummary || unreadSummary.total === 0) {
    return null;
  }

  const dotColor = unreadSummary.hasOverdue
    ? "bg-danger"
    : unreadSummary.hasActionRequired
      ? "bg-info"
      : "bg-warning";

  return (
    <span
      className={cn("w-2 h-2 rounded-full", dotColor)}
      title={`${unreadSummary.total} RFI${unreadSummary.total > 1 ? "s" : ""} sin leer`}
    />
  );
}

export function GlobalTareaNotificationDot() {
  const unreadSummary = useQuery(api.tareas.getAllUnreadSummary, {});

  if (!unreadSummary || unreadSummary.total === 0) {
    return null;
  }

  const dotColor = unreadSummary.hasAssignments
    ? "bg-info"
    : unreadSummary.hasMentions
      ? "bg-foreground"
      : unreadSummary.hasUpdates
        ? "bg-warning"
        : "bg-subtle-foreground";

  return (
    <span
      className={cn("w-2 h-2 rounded-full", dotColor)}
      title={`${unreadSummary.total} notificaci${unreadSummary.total > 1 ? "ones" : "on"} sin leer`}
    />
  );
}
