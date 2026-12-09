import { v } from "convex/values";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import {
  canUserAccessDesarrollo,
  getCurrentUserOrThrow,
  hasGlobalAdminAccess,
} from "./permissions";
import { canViewRfi } from "./rfiRules";
import {
  buildMentionExcerpt,
  buildTargetUrl,
  canSeeProjectCached,
  canSeeUnifiedNotification,
  createVisibilityCache,
  getCachedProject,
  markEntityMentionNotificationsRead,
  type MentionModule,
  type VisibilityCache,
} from "./mentions";
import {
  markEntityInAppNotificationsRead,
  type InAppModule,
} from "./inAppNotifications";
import {
  canSeeTaskHistory,
  collectAccessibleTasks,
  getTaskNotificationItems,
  isTaskHistoryCoveredByMention,
  loadUserTaskMentionDedupeSet,
} from "./tareas";
import { mapReadBatches } from "./queryReads";

type AppCtx = QueryCtx | MutationCtx;

export type NotificationCenterFilter =
  | "all"
  | "unread"
  | "mentions"
  | "tareas"
  | "rfis"
  | "requisiciones"
  | "planos";

export type UnifiedNotificationSource =
  | "mention"
  | "legacy_mention"
  | "in_app"
  | "tarea"
  | "requisicion";

export type UnifiedNotificationItem = {
  id: string;
  source: UnifiedNotificationSource;
  source_id: string;
  kind: "mention" | "activity";
  module: MentionModule;
  module_label: string;
  event_type: string;
  proyecto?: Id<"desarrollos">;
  proyecto_nombre?: string;
  entity_id: string;
  target_title: string;
  action_text: string;
  excerpt?: string;
  context_label?: string;
  target_url: string;
  actor_name: string;
  created_at: number;
  read_at?: number;
  is_unread: boolean;
};

const MODULE_LABELS: Record<MentionModule, string> = {
  planos: "Planos",
  tareas: "Tareas",
  rfis: "RFIs",
  bitacora_foto: "Bitácora",
  programa_obra: "Programa de Obra",
  requisiciones: "Requisiciones",
};

const REQUISICION_ACTION_TEXT: Record<string, string> = {
  created: "creó la requisición",
  status_changed: "actualizó el estado de pago en",
  status_entrega_changed: "actualizó la entrega en",
  review_approved: "aprobó la requisición",
  review_partial: "aprobó parcialmente la requisición",
  review_rejected: "rechazó la requisición",
  document_added: "adjuntó un documento en",
  pago_obra_requested: "solicitó pago de obra en",
  pago_obra_paid: "registró pago de obra en",
  updated: "actualizó la requisición",
};

function taskActionText(item: {
  action: string;
  field_changed?: string;
  new_value?: string;
  notification_type: string;
}) {
  if (item.action === "comment_added") return "comentó en la tarea";
  if (item.notification_type === "assignment") return "te asignó a la tarea";
  if (item.field_changed === "status" && item.new_value) {
    return `cambió el estado a ${item.new_value} en`;
  }
  if (item.field_changed === "fecha_limite") {
    return "actualizó la fecha límite en";
  }
  if (item.field_changed === "prioridad") {
    return "actualizó la prioridad en";
  }
  return "actualizó la tarea";
}

function buildInAppTargetUrl(item: Doc<"in_app_notifications">): string {
  if (item.module === "rfis") {
    const querySuffix =
      item.event_type === "response_added" ||
      item.event_type === "official_response_selected"
        ? "?tab=responses"
        : "";
    return `/proyecto/${item.proyecto}/rfis/${item.source_entity_id}${querySuffix}`;
  }
  return `/proyecto/${item.proyecto}/planos/${item.source_entity_id}${
    item.source_sub_id ? `?annotation=${item.source_sub_id}` : "?tab=comments"
  }`;
}

async function canSeeInAppNotification(
  ctx: AppCtx,
  cache: VisibilityCache,
  user: Doc<"users">,
  item: Doc<"in_app_notifications">,
) {
  if (!(await canSeeProjectCached(ctx, cache, user, item.proyecto))) {
    return false;
  }
  if (item.module === "rfis") {
    const key = item.source_entity_id;
    if (!cache.rfis.has(key)) {
      const rfiId = ctx.db.normalizeId("rfis", key);
      cache.rfis.set(key, rfiId ? await ctx.db.get(rfiId) : null);
    }
    const rfi = cache.rfis.get(key);
    if (!rfi || !canViewRfi(user, rfi)) return false;
  }
  return true;
}

async function getCachedRequisicion(
  ctx: AppCtx,
  cache: VisibilityCache,
  reqId: Id<"requisiciones">,
) {
  const key = String(reqId);
  if (!cache.requisiciones.has(key)) {
    cache.requisiciones.set(key, await ctx.db.get(reqId));
  }
  return cache.requisiciones.get(key) ?? null;
}

async function canSeeRequisicionDelivery(
  ctx: AppCtx,
  cache: VisibilityCache,
  user: Doc<"users">,
  delivery: Doc<"notification_deliveries">,
) {
  if (delivery.channel !== "in_app") return false;
  if (!(await canSeeProjectCached(ctx, cache, user, delivery.proyecto))) {
    return false;
  }
  if (user.role === "contratista") {
    if (!delivery.requisicion_id) return false;
    const req = await getCachedRequisicion(ctx, cache, delivery.requisicion_id);
    if (!req || req.solicitante_id !== user._id) return false;
  }
  return true;
}

async function getAccessibleProjectList(
  ctx: AppCtx,
  user: Doc<"users">,
  proyecto?: Id<"desarrollos">,
) {
  if (proyecto) {
    const project = await ctx.db.get(proyecto);
    if (!project || !canUserAccessDesarrollo(user, project)) {
      throw new Error("Proyecto no encontrado o sin acceso");
    }
    return [project];
  }
  const allProjects = await ctx.db.query("desarrollos").collect();
  return allProjects.filter((project) => canUserAccessDesarrollo(user, project));
}

export const getFeed = query({
  args: {
    proyecto: v.optional(v.id("desarrollos")),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<UnifiedNotificationItem[]> => {
    const user = await getCurrentUserOrThrow(ctx);
    const projects = await getAccessibleProjectList(ctx, user, args.proyecto);
    const limit = Math.min(Math.max(args.limit ?? 80, 1), 120);
    const scanLimit = args.proyecto ? limit : 160;
    const cache = createVisibilityCache();
    for (const project of projects) {
      cache.projects.set(String(project._id), project);
    }

    const [
      unifiedMentions,
      legacyPlanoMentions,
      inAppRows,
      reqDeliveries,
      mentionDedupeSet,
    ] = await Promise.all([
      args.proyecto
        ? ctx.db
            .query("mention_notifications")
            .withIndex("by_recipient_project", (q) =>
              q.eq("recipient_user_id", user._id).eq("proyecto", args.proyecto!),
            )
            .order("desc")
            .take(scanLimit)
        : ctx.db
            .query("mention_notifications")
            .withIndex("by_recipient", (q) =>
              q.eq("recipient_user_id", user._id),
            )
            .order("desc")
            .take(scanLimit),
      args.proyecto
        ? ctx.db
            .query("plano_mention_notifications")
            .withIndex("by_recipient_project", (q) =>
              q.eq("recipient_user_id", user._id).eq("proyecto", args.proyecto!),
            )
            .order("desc")
            .take(scanLimit)
        : ctx.db
            .query("plano_mention_notifications")
            .withIndex("by_recipient", (q) =>
              q.eq("recipient_user_id", user._id),
            )
            .order("desc")
            .take(scanLimit),
      args.proyecto
        ? ctx.db
            .query("in_app_notifications")
            .withIndex("by_recipient_project", (q) =>
              q.eq("recipient_user_id", user._id).eq("proyecto", args.proyecto!),
            )
            .order("desc")
            .take(scanLimit)
        : ctx.db
            .query("in_app_notifications")
            .withIndex("by_recipient", (q) =>
              q.eq("recipient_user_id", user._id),
            )
            .order("desc")
            .take(scanLimit),
      args.proyecto
        ? ctx.db
            .query("notification_deliveries")
            .withIndex("by_recipient_proyecto_channel_status", (q) =>
              q
                .eq("recipient_user_id", user._id)
                .eq("proyecto", args.proyecto!)
                .eq("channel", "in_app"),
            )
            .order("desc")
            .take(scanLimit)
        : ctx.db
            .query("notification_deliveries")
            .withIndex("by_recipient_channel_created", (q) =>
              q.eq("recipient_user_id", user._id).eq("channel", "in_app"),
            )
            .order("desc")
            .take(scanLimit),
      loadUserTaskMentionDedupeSet(ctx, user._id),
    ]);

    const visibleMentions: Doc<"mention_notifications">[] = [];
    for (const row of unifiedMentions) {
      if (await canSeeUnifiedNotification(ctx, cache, user, row)) {
        visibleMentions.push(row);
      }
    }

    const visibleLegacy: Doc<"plano_mention_notifications">[] = [];
    for (const row of legacyPlanoMentions) {
      if (
        args.proyecto ||
        (await canSeeProjectCached(ctx, cache, user, row.proyecto))
      ) {
        visibleLegacy.push(row);
      }
    }

    const visibleInApp: Doc<"in_app_notifications">[] = [];
    for (const row of inAppRows) {
      if (await canSeeInAppNotification(ctx, cache, user, row)) {
        visibleInApp.push(row);
      }
    }

    const visibleReqDeliveries: Doc<"notification_deliveries">[] = [];
    for (const row of reqDeliveries) {
      if (await canSeeRequisicionDelivery(ctx, cache, user, row)) {
        visibleReqDeliveries.push(row);
      }
    }

    const reqEventIds = Array.from(
      new Set(visibleReqDeliveries.map((d) => d.notification_event_id)),
    );
    const reqEvents = await mapReadBatches(reqEventIds, (id) => ctx.db.get(id));
    const reqEventById = new Map(
      reqEvents.flatMap((event) =>
        event ? [[String(event._id), event] as const] : [],
      ),
    );

    // Tasks
    const taskItemsLimit = args.proyecto ? 40 : 25;
    let taskFeedItems: UnifiedNotificationItem[] = [];
    if (args.proyecto) {
      const project = projects[0];
      const readStatus = await ctx.db
        .query("tarea_read_status")
        .withIndex("by_user_proyecto", (q) =>
          q.eq("user_id", user._id).eq("proyecto", args.proyecto!),
        )
        .first();
      const rawTaskItems = await getTaskNotificationItems(ctx, {
        proyecto: args.proyecto,
        user,
        lastReadAt: readStatus?.last_read_at ?? 0,
        limit: taskItemsLimit,
        excludeMentionDuplicates: true,
        mentionDedupeSet,
      });
      taskFeedItems = rawTaskItems.map((item) => ({
        id: `tarea:${item._id}`,
        source: "tarea",
        source_id: String(item._id),
        kind: "activity",
        module: "tareas",
        module_label: MODULE_LABELS.tareas,
        event_type: item.notification_type,
        proyecto: item.proyecto,
        proyecto_nombre: project?.nombre || "Proyecto",
        entity_id: String(item.task._id),
        target_title: item.task.titulo,
        action_text: taskActionText(item),
        excerpt:
          item.action === "comment_added" && item.new_value
            ? buildMentionExcerpt(item.new_value)
            : undefined,
        context_label: item.task.status,
        target_url: item.proyecto
          ? `/proyecto/${item.proyecto}/tareas?tarea=${item.task._id}`
          : `/tareas?tarea=${item.task._id}`,
        actor_name: item.changed_by_name,
        created_at: item.created_at,
        read_at: item.is_unread ? undefined : item.created_at,
        is_unread: item.is_unread,
      }));
    } else {
      const accessibleTasks = await collectAccessibleTasks(ctx);
      const organizationIds = Array.from(
        new Set(
          accessibleTasks
            .filter((task) => !task.proyecto)
            .map((task) => task.organization_id)
            .filter((id): id is string => Boolean(id)),
        ),
      );
      const [byProj, byOrg] = await Promise.all([
        Promise.all(
          projects.map(async (project) => {
            const readStatus = await ctx.db
              .query("tarea_read_status")
              .withIndex("by_user_proyecto", (q) =>
                q.eq("user_id", user._id).eq("proyecto", project._id),
              )
              .first();
            const items = await getTaskNotificationItems(ctx, {
              proyecto: project._id,
              user,
              lastReadAt: readStatus?.last_read_at ?? 0,
              limit: taskItemsLimit,
              excludeMentionDuplicates: true,
              mentionDedupeSet,
            });
            return items.map((item) => ({
              item,
              projectName: project.nombre,
            }));
          }),
        ),
        Promise.all(
          organizationIds.map(async (organizationId) => {
            const readStatus = await ctx.db
              .query("tarea_read_status")
              .withIndex("by_user_organization", (q) =>
                q
                  .eq("user_id", user._id)
                  .eq("organization_id", organizationId),
              )
              .first();
            const items = await getTaskNotificationItems(ctx, {
              organization_id: organizationId,
              user,
              lastReadAt: readStatus?.last_read_at ?? 0,
              limit: taskItemsLimit,
              excludeMentionDuplicates: true,
              mentionDedupeSet,
            });
            return items.map((item) => ({ item, projectName: "General" }));
          }),
        ),
      ]);
      taskFeedItems = [...byProj.flat(), ...byOrg.flat()].map(
        ({ item, projectName }) => ({
          id: `tarea:${item._id}`,
          source: "tarea",
          source_id: String(item._id),
          kind: "activity",
          module: "tareas",
          module_label: MODULE_LABELS.tareas,
          event_type: item.notification_type,
          proyecto: item.proyecto,
          proyecto_nombre: projectName,
          entity_id: String(item.task._id),
          target_title: item.task.titulo,
          action_text: taskActionText(item),
          excerpt:
            item.action === "comment_added" && item.new_value
              ? buildMentionExcerpt(item.new_value)
              : undefined,
          context_label: item.task.status,
          target_url: item.proyecto
            ? `/proyecto/${item.proyecto}/tareas?tarea=${item.task._id}`
            : `/tareas?tarea=${item.task._id}`,
          actor_name: item.changed_by_name,
          created_at: item.created_at,
          read_at: item.is_unread ? undefined : item.created_at,
          is_unread: item.is_unread,
        }),
      );
    }

    const hydratedMentions = await Promise.all(
      visibleMentions.map(async (notification): Promise<UnifiedNotificationItem> => {
        const project = notification.proyecto
          ? await getCachedProject(ctx, cache, notification.proyecto)
          : null;
        let targetTitle = notification.target_title;
        let contextLabel: string | undefined;
        if (notification.module === "planos") {
          const planoId = ctx.db.normalizeId(
            "planos",
            notification.source_entity_id,
          );
          const annotationId = notification.source_sub_id
            ? ctx.db.normalizeId("plano_anotaciones", notification.source_sub_id)
            : null;
          const [plano, annotation] = await Promise.all([
            planoId ? ctx.db.get(planoId) : Promise.resolve(null),
            annotationId ? ctx.db.get(annotationId) : Promise.resolve(null),
          ]);
          if (plano?.titulo) targetTitle = plano.titulo;
          if (annotation?.pagina) contextLabel = `Página ${annotation.pagina}`;
        } else if (notification.module === "programa_obra") {
          contextLabel =
            notification.source_sub_id === "familia" ? "Familia" : "Partida";
        } else if (notification.module === "bitacora_foto") {
          contextLabel = "Fotografía";
        }
        return {
          id: `mention:${notification._id}`,
          source: "mention",
          source_id: String(notification._id),
          kind: "mention",
          module: notification.module,
          module_label: MODULE_LABELS[notification.module],
          event_type: "mention",
          proyecto: notification.proyecto,
          proyecto_nombre: project?.nombre || (notification.proyecto ? undefined : "General"),
          entity_id: notification.source_entity_id,
          target_title: targetTitle,
          action_text: "te mencionó en",
          excerpt: notification.comment_excerpt,
          context_label: contextLabel,
          target_url: buildTargetUrl(notification),
          actor_name: notification.actor_name,
          created_at: notification.created_at,
          read_at: notification.read_at,
          is_unread: !notification.read_at,
        };
      }),
    );

    const hydratedLegacy = await Promise.all(
      visibleLegacy.map(async (notification): Promise<UnifiedNotificationItem> => {
        const [plano, annotation, project] = await Promise.all([
          ctx.db.get(notification.plano_id),
          notification.anotacion_id
            ? ctx.db.get(notification.anotacion_id)
            : Promise.resolve(null),
          getCachedProject(ctx, cache, notification.proyecto),
        ]);
        return {
          id: `legacy_mention:${notification._id}`,
          source: "legacy_mention",
          source_id: String(notification._id),
          kind: "mention",
          module: "planos",
          module_label: MODULE_LABELS.planos,
          event_type: "mention",
          proyecto: notification.proyecto,
          proyecto_nombre: project?.nombre || "Proyecto",
          entity_id: String(notification.plano_id),
          target_title: plano?.titulo || "Plano no disponible",
          action_text: "te mencionó en",
          excerpt: notification.comment_excerpt,
          context_label: annotation?.pagina
            ? `Página ${annotation.pagina}`
            : undefined,
          target_url: `/proyecto/${notification.proyecto}/planos/${notification.plano_id}${
            notification.anotacion_id
              ? `?annotation=${notification.anotacion_id}`
              : "?tab=comments"
          }`,
          actor_name: notification.actor_name,
          created_at: notification.created_at,
          read_at: notification.read_at,
          is_unread: !notification.read_at,
        };
      }),
    );

    const hydratedInApp = await Promise.all(
      visibleInApp.map(async (item): Promise<UnifiedNotificationItem> => {
        const project = await getCachedProject(ctx, cache, item.proyecto);
        return {
          id: `in_app:${item._id}`,
          source: "in_app",
          source_id: String(item._id),
          kind: "activity",
          module: item.module,
          module_label: MODULE_LABELS[item.module],
          event_type: item.event_type,
          proyecto: item.proyecto,
          proyecto_nombre: project?.nombre || "Proyecto",
          entity_id: item.source_entity_id,
          target_title: item.target_title,
          action_text: item.title,
          excerpt: item.excerpt,
          target_url: buildInAppTargetUrl(item),
          actor_name: item.actor_name,
          created_at: item.created_at,
          read_at: item.read_at,
          is_unread: !item.read_at,
        };
      }),
    );

    const hydratedReqs: UnifiedNotificationItem[] = [];
    for (const delivery of visibleReqDeliveries) {
      const event = reqEventById.get(String(delivery.notification_event_id));
      if (!event) continue;
      const project = await getCachedProject(ctx, cache, delivery.proyecto);
      const req = delivery.requisicion_id
        ? await getCachedRequisicion(ctx, cache, delivery.requisicion_id)
        : null;
      const reqLabel = req?.folio
        ? `${req.folio}${req.descripcion ? ` · ${req.descripcion}` : ""}`
        : req?.descripcion || event.subject || "Requisición";

      hydratedReqs.push({
        id: `requisicion:${delivery._id}`,
        source: "requisicion",
        source_id: String(delivery._id),
        kind: "activity",
        module: "requisiciones",
        module_label: MODULE_LABELS.requisiciones,
        event_type: event.type,
        proyecto: delivery.proyecto,
        proyecto_nombre: project?.nombre || "Proyecto",
        entity_id: String(delivery.requisicion_id || ""),
        target_title: reqLabel,
        action_text:
          REQUISICION_ACTION_TEXT[event.type] || "actualizó la requisición",
        excerpt: event.message,
        context_label: req?.status,
        target_url: delivery.requisicion_id
          ? `/proyecto/${delivery.proyecto}/requisiciones?requisicion=${delivery.requisicion_id}`
          : `/proyecto/${delivery.proyecto}/requisiciones`,
        actor_name: event.actor_name,
        created_at: delivery.created_at,
        read_at: delivery.read_at,
        is_unread: !delivery.read_at,
      });
    }

    return [
      ...hydratedMentions,
      ...hydratedLegacy,
      ...hydratedInApp,
      ...taskFeedItems,
      ...hydratedReqs,
    ]
      .sort((a, b) => b.created_at - a.created_at)
      .slice(0, limit);
  },
});

export const getUnreadSummary = query({
  args: { proyecto: v.optional(v.id("desarrollos")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUserOrThrow(ctx);
    const projects = await getAccessibleProjectList(ctx, user, args.proyecto);
    const cache = createVisibilityCache();
    for (const project of projects) {
      cache.projects.set(String(project._id), project);
    }

    const scanLimit = args.proyecto ? 120 : 200;
    const [
      unreadMentions,
      unreadLegacyMentions,
      unreadInApp,
      unreadReqDeliveries,
      mentionDedupeSet,
    ] = await Promise.all([
      args.proyecto
        ? ctx.db
            .query("mention_notifications")
            .withIndex("by_recipient_project_read", (q) =>
              q
                .eq("recipient_user_id", user._id)
                .eq("proyecto", args.proyecto!)
                .eq("read_at", undefined),
            )
            .take(scanLimit)
        : ctx.db
            .query("mention_notifications")
            .withIndex("by_recipient_read", (q) =>
              q.eq("recipient_user_id", user._id).eq("read_at", undefined),
            )
            .take(scanLimit),
      args.proyecto
        ? ctx.db
            .query("plano_mention_notifications")
            .withIndex("by_recipient_project_read", (q) =>
              q
                .eq("recipient_user_id", user._id)
                .eq("proyecto", args.proyecto!)
                .eq("read_at", undefined),
            )
            .take(scanLimit)
        : ctx.db
            .query("plano_mention_notifications")
            .withIndex("by_recipient_read", (q) =>
              q.eq("recipient_user_id", user._id).eq("read_at", undefined),
            )
            .take(scanLimit),
      args.proyecto
        ? ctx.db
            .query("in_app_notifications")
            .withIndex("by_recipient_project_read", (q) =>
              q
                .eq("recipient_user_id", user._id)
                .eq("proyecto", args.proyecto!)
                .eq("read_at", undefined),
            )
            .take(scanLimit)
        : ctx.db
            .query("in_app_notifications")
            .withIndex("by_recipient_read", (q) =>
              q.eq("recipient_user_id", user._id).eq("read_at", undefined),
            )
            .take(scanLimit),
      args.proyecto
        ? ctx.db
            .query("notification_deliveries")
            .withIndex("by_recipient_proyecto_channel_status", (q) =>
              q
                .eq("recipient_user_id", user._id)
                .eq("proyecto", args.proyecto!)
                .eq("channel", "in_app"),
            )
            .collect()
        : ctx.db
            .query("notification_deliveries")
            .withIndex("by_recipient_channel_created", (q) =>
              q.eq("recipient_user_id", user._id).eq("channel", "in_app"),
            )
            .order("desc")
            .take(scanLimit),
      loadUserTaskMentionDedupeSet(ctx, user._id),
    ]);

    const byModule: Record<MentionModule, number> = {
      tareas: 0,
      rfis: 0,
      requisiciones: 0,
      planos: 0,
      bitacora_foto: 0,
      programa_obra: 0,
    };
    let mentions = 0;

    for (const row of unreadMentions) {
      if (await canSeeUnifiedNotification(ctx, cache, user, row)) {
        mentions += 1;
        byModule[row.module] += 1;
      }
    }
    for (const row of unreadLegacyMentions) {
      if (
        args.proyecto ||
        (await canSeeProjectCached(ctx, cache, user, row.proyecto))
      ) {
        mentions += 1;
        byModule.planos += 1;
      }
    }
    for (const row of unreadInApp) {
      if (await canSeeInAppNotification(ctx, cache, user, row)) {
        byModule[row.module] += 1;
      }
    }
    for (const delivery of unreadReqDeliveries) {
      if (
        !delivery.read_at &&
        (await canSeeRequisicionDelivery(ctx, cache, user, delivery))
      ) {
        byModule.requisiciones += 1;
      }
    }

    if (args.proyecto) {
      const readStatus = await ctx.db
        .query("tarea_read_status")
        .withIndex("by_user_proyecto", (q) =>
          q.eq("user_id", user._id).eq("proyecto", args.proyecto!),
        )
        .first();
      const items = await getTaskNotificationItems(ctx, {
        proyecto: args.proyecto,
        user,
        lastReadAt: readStatus?.last_read_at ?? 0,
        limit: 100,
        unreadOnly: true,
        excludeMentionDuplicates: true,
        mentionDedupeSet,
      });
      byModule.tareas += items.length;
    } else {
      const accessibleTasks = await collectAccessibleTasks(ctx);
      const organizationIds = Array.from(
        new Set(
          accessibleTasks
            .filter((task) => !task.proyecto)
            .map((task) => task.organization_id)
            .filter((id): id is string => Boolean(id)),
        ),
      );
      const [projUnread, orgUnread] = await Promise.all([
        Promise.all(
          projects.map(async (project) => {
            const readStatus = await ctx.db
              .query("tarea_read_status")
              .withIndex("by_user_proyecto", (q) =>
                q.eq("user_id", user._id).eq("proyecto", project._id),
              )
              .first();
            return (
              await getTaskNotificationItems(ctx, {
                proyecto: project._id,
                user,
                lastReadAt: readStatus?.last_read_at ?? 0,
                limit: 100,
                unreadOnly: true,
                excludeMentionDuplicates: true,
                mentionDedupeSet,
              })
            ).length;
          }),
        ),
        Promise.all(
          organizationIds.map(async (organizationId) => {
            const readStatus = await ctx.db
              .query("tarea_read_status")
              .withIndex("by_user_organization", (q) =>
                q
                  .eq("user_id", user._id)
                  .eq("organization_id", organizationId),
              )
              .first();
            return (
              await getTaskNotificationItems(ctx, {
                organization_id: organizationId,
                user,
                lastReadAt: readStatus?.last_read_at ?? 0,
                limit: 100,
                unreadOnly: true,
                excludeMentionDuplicates: true,
                mentionDedupeSet,
              })
            ).length;
          }),
        ),
      ]);
      byModule.tareas +=
        projUnread.reduce((sum, n) => sum + n, 0) +
        orgUnread.reduce((sum, n) => sum + n, 0);
    }

    const total = Object.values(byModule).reduce((sum, count) => sum + count, 0);
    return {
      total,
      mentions,
      byModule,
    };
  },
});

export const markItemRead = mutation({
  args: {
    source: v.union(
      v.literal("mention"),
      v.literal("legacy_mention"),
      v.literal("in_app"),
      v.literal("tarea"),
      v.literal("requisicion"),
    ),
    source_id: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await getCurrentUserOrThrow(ctx);
    const cache = createVisibilityCache();
    const now = Date.now();

    if (args.source === "mention") {
      const id = ctx.db.normalizeId("mention_notifications", args.source_id);
      if (!id) return { updated: false };
      const item = await ctx.db.get(id);
      if (
        !item ||
        item.recipient_user_id !== user._id ||
        !(await canSeeUnifiedNotification(ctx, cache, user, item))
      ) {
        throw new Error("Notificación no encontrada o sin acceso");
      }
      if (!item.read_at) {
        await ctx.db.patch(item._id, { read_at: now });
      }
      if (item.module === "tareas") {
        const tareaId = ctx.db.normalizeId("tareas", item.source_entity_id);
        if (tareaId) {
          const histories = await ctx.db
            .query("tarea_history")
            .withIndex("by_tarea", (q) => q.eq("tarea_id", tareaId))
            .collect();
          for (const h of histories) {
            if (h.action !== "comment_added") continue;
            const matchesComment =
              (h.source_comment_id &&
                String(h.source_comment_id) === item.source_comment_id) ||
              (h.changed_by_id === item.actor_id &&
                h.new_value &&
                buildMentionExcerpt(h.new_value) === item.comment_excerpt);
            if (!matchesComment) continue;
            const existingRead = await ctx.db
              .query("tarea_notification_reads")
              .withIndex("by_user_history", (q) =>
                q.eq("user_id", user._id).eq("tarea_history_id", h._id),
              )
              .first();
            if (!existingRead) {
              await ctx.db.insert("tarea_notification_reads", {
                user_id: user._id,
                tarea_history_id: h._id,
                proyecto: h.proyecto,
                organization_id: h.organization_id,
                read_at: now,
              });
            }
          }
        }
      }
      return { updated: true };
    }

    if (args.source === "legacy_mention") {
      const id = ctx.db.normalizeId("plano_mention_notifications", args.source_id);
      if (!id) return { updated: false };
      const item = await ctx.db.get(id);
      if (
        !item ||
        item.recipient_user_id !== user._id ||
        !(await canSeeProjectCached(ctx, cache, user, item.proyecto))
      ) {
        throw new Error("Notificación no encontrada o sin acceso");
      }
      if (!item.read_at) {
        await ctx.db.patch(item._id, { read_at: now });
      }
      return { updated: true };
    }

    if (args.source === "in_app") {
      const id = ctx.db.normalizeId("in_app_notifications", args.source_id);
      if (!id) return { updated: false };
      const item = await ctx.db.get(id);
      if (
        !item ||
        item.recipient_user_id !== user._id ||
        !(await canSeeInAppNotification(ctx, cache, user, item))
      ) {
        throw new Error("Notificación no encontrada o sin acceso");
      }
      if (!item.read_at) {
        await ctx.db.patch(item._id, { read_at: now });
      }
      return { updated: true };
    }

    if (args.source === "tarea") {
      const id = ctx.db.normalizeId("tarea_history", args.source_id);
      if (!id) return { updated: false };
      const item = await ctx.db.get(id);
      if (!item) throw new Error("Notificación no encontrada");
      const task = await ctx.db.get(item.tarea_id);
      if (!task || !canSeeTaskHistory(user, task)) {
        throw new Error("Unauthorized");
      }
      if (task.proyecto) {
        if (!(await canSeeProjectCached(ctx, cache, user, task.proyecto))) {
          throw new Error("Unauthorized");
        }
      } else if (
        !hasGlobalAdminAccess(user) &&
        task.organization_id !== user.organization_id
      ) {
        throw new Error("Unauthorized");
      }
      const existing = await ctx.db
        .query("tarea_notification_reads")
        .withIndex("by_user_history", (q) =>
          q.eq("user_id", user._id).eq("tarea_history_id", item._id),
        )
        .first();
      if (!existing) {
        await ctx.db.insert("tarea_notification_reads", {
          user_id: user._id,
          tarea_history_id: item._id,
          proyecto: item.proyecto,
          organization_id: item.organization_id,
          read_at: now,
        });
      }
      return { updated: true };
    }

    // requisicion
    const deliveryId = ctx.db.normalizeId("notification_deliveries", args.source_id);
    if (!deliveryId) return { updated: false };
    const delivery = await ctx.db.get(deliveryId);
    if (
      !delivery ||
      delivery.recipient_user_id !== user._id ||
      !(await canSeeRequisicionDelivery(ctx, cache, user, delivery))
    ) {
      throw new Error("Notificación no encontrada o sin acceso");
    }
    if (!delivery.read_at) {
      await ctx.db.patch(delivery._id, { status: "read", read_at: now });
    }
    return { updated: true };
  },
});

export const markAllRead = mutation({
  args: {
    proyecto: v.optional(v.id("desarrollos")),
    filter: v.optional(
      v.union(
        v.literal("all"),
        v.literal("mentions"),
        v.literal("tareas"),
        v.literal("rfis"),
        v.literal("requisiciones"),
        v.literal("planos"),
      ),
    ),
  },
  handler: async (ctx, args) => {
    const user = await getCurrentUserOrThrow(ctx);
    const projects = await getAccessibleProjectList(ctx, user, args.proyecto);
    const cache = createVisibilityCache();
    for (const project of projects) {
      cache.projects.set(String(project._id), project);
    }

    const filter = args.filter ?? "all";
    const now = Date.now();
    let updated = 0;

    // 1. Mention notifications
    const mentionModules =
      filter === "all" || filter === "mentions"
        ? null
        : new Set<MentionModule>([filter]);
    const unreadMentions = args.proyecto
      ? await ctx.db
          .query("mention_notifications")
          .withIndex("by_recipient_project_read", (q) =>
            q
              .eq("recipient_user_id", user._id)
              .eq("proyecto", args.proyecto!)
              .eq("read_at", undefined),
          )
          .collect()
      : await ctx.db
          .query("mention_notifications")
          .withIndex("by_recipient_read", (q) =>
            q.eq("recipient_user_id", user._id).eq("read_at", undefined),
          )
          .collect();
    for (const mention of unreadMentions) {
      if (mentionModules && !mentionModules.has(mention.module)) continue;
      if (await canSeeUnifiedNotification(ctx, cache, user, mention)) {
        await ctx.db.patch(mention._id, { read_at: now });
        updated += 1;
      }
    }

    if (
      filter === "all" ||
      filter === "mentions" ||
      filter === "planos"
    ) {
      const legacyMentions = args.proyecto
        ? await ctx.db
            .query("plano_mention_notifications")
            .withIndex("by_recipient_project_read", (q) =>
              q
                .eq("recipient_user_id", user._id)
                .eq("proyecto", args.proyecto!)
                .eq("read_at", undefined),
            )
            .collect()
        : await ctx.db
            .query("plano_mention_notifications")
            .withIndex("by_recipient_read", (q) =>
              q.eq("recipient_user_id", user._id).eq("read_at", undefined),
            )
            .collect();
      for (const mention of legacyMentions) {
        if (await canSeeProjectCached(ctx, cache, user, mention.proyecto)) {
          await ctx.db.patch(mention._id, { read_at: now });
          updated += 1;
        }
      }
    }

    // 2. In-app notifications (rfis, planos)
    if (filter === "all" || filter === "rfis" || filter === "planos") {
      const inAppRows = args.proyecto
        ? await ctx.db
            .query("in_app_notifications")
            .withIndex("by_recipient_project_read", (q) =>
              q
                .eq("recipient_user_id", user._id)
                .eq("proyecto", args.proyecto!)
                .eq("read_at", undefined),
            )
            .collect()
        : await ctx.db
            .query("in_app_notifications")
            .withIndex("by_recipient_read", (q) =>
              q.eq("recipient_user_id", user._id).eq("read_at", undefined),
            )
            .collect();
      for (const row of inAppRows) {
        if (filter !== "all" && row.module !== filter) continue;
        if (await canSeeInAppNotification(ctx, cache, user, row)) {
          await ctx.db.patch(row._id, { read_at: now });
          updated += 1;
        }
      }
    }

    // 3. RFIs read status sync
    if (filter === "all" || filter === "rfis") {
      for (const project of projects) {
        const rfis = await ctx.db
          .query("rfis")
          .withIndex("by_proyecto_number", (q) => q.eq("proyecto", project._id))
          .collect();
        for (const rfi of rfis) {
          if (!canViewRfi(user, rfi)) continue;
          const existing = await ctx.db
            .query("rfi_read_status")
            .withIndex("by_rfi_user", (q) =>
              q.eq("rfi_id", rfi._id).eq("user_id", user._id),
            )
            .first();
          if (existing) {
            if (existing.last_read_at < now) {
              await ctx.db.patch(existing._id, { last_read_at: now });
            }
          } else {
            await ctx.db.insert("rfi_read_status", {
              rfi_id: rfi._id,
              proyecto: rfi.proyecto,
              user_id: user._id,
              last_read_at: now,
            });
          }
        }
      }
    }

    // 4. Tareas read status sync
    if (filter === "all" || filter === "tareas") {
      for (const project of projects) {
        const existing = await ctx.db
          .query("tarea_read_status")
          .withIndex("by_user_proyecto", (q) =>
            q.eq("user_id", user._id).eq("proyecto", project._id),
          )
          .first();
        if (existing) {
          await ctx.db.patch(existing._id, { last_read_at: now });
        } else {
          await ctx.db.insert("tarea_read_status", {
            user_id: user._id,
            proyecto: project._id,
            last_read_at: now,
          });
        }
      }
      if (!args.proyecto) {
        const accessibleTasks = await collectAccessibleTasks(ctx);
        const orgIds = Array.from(
          new Set(
            [
              user.organization_id,
              ...accessibleTasks
                .filter((task) => !task.proyecto)
                .map((task) => task.organization_id),
            ].filter((id): id is string => Boolean(id)),
          ),
        );
        for (const orgId of orgIds) {
          const existing = await ctx.db
            .query("tarea_read_status")
            .withIndex("by_user_organization", (q) =>
              q.eq("user_id", user._id).eq("organization_id", orgId),
            )
            .first();
          if (existing) {
            await ctx.db.patch(existing._id, { last_read_at: now });
          } else {
            await ctx.db.insert("tarea_read_status", {
              user_id: user._id,
              organization_id: orgId,
              last_read_at: now,
            });
          }
        }
      }
    }

    // 5. Requisiciones deliveries & read status sync
    if (filter === "all" || filter === "requisiciones") {
      const reqDeliveries = args.proyecto
        ? await ctx.db
            .query("notification_deliveries")
            .withIndex("by_recipient_proyecto_channel_status", (q) =>
              q
                .eq("recipient_user_id", user._id)
                .eq("proyecto", args.proyecto!)
                .eq("channel", "in_app"),
            )
            .collect()
        : await ctx.db
            .query("notification_deliveries")
            .withIndex("by_recipient_channel_created", (q) =>
              q.eq("recipient_user_id", user._id).eq("channel", "in_app"),
            )
            .collect();
      for (const delivery of reqDeliveries) {
        if (
          !delivery.read_at &&
          (await canSeeRequisicionDelivery(ctx, cache, user, delivery))
        ) {
          await ctx.db.patch(delivery._id, { status: "read", read_at: now });
          updated += 1;
        }
      }
      for (const project of projects) {
        const existing = await ctx.db
          .query("requisicion_read_status")
          .withIndex("by_user_proyecto", (q) =>
            q.eq("user_id", user._id).eq("proyecto", project._id),
          )
          .first();
        if (existing) {
          await ctx.db.patch(existing._id, { last_read_at: now });
        } else {
          await ctx.db.insert("requisicion_read_status", {
            user_id: user._id,
            proyecto: project._id,
            last_read_at: now,
          });
        }
      }
    }

    return { success: true, updated };
  },
});

export const markEntityRead = mutation({
  args: {
    module: v.union(
      v.literal("rfis"),
      v.literal("tareas"),
      v.literal("requisiciones"),
      v.literal("planos"),
    ),
    entity_id: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await getCurrentUserOrThrow(ctx);
    const now = Date.now();

    if (args.module === "rfis") {
      const rfiId = ctx.db.normalizeId("rfis", args.entity_id);
      if (!rfiId) return { updated: false };
      const rfi = await ctx.db.get(rfiId);
      if (!rfi) return { updated: false };
      const project = await ctx.db.get(rfi.proyecto);
      if (!project || !canUserAccessDesarrollo(user, project) || !canViewRfi(user, rfi)) {
        throw new Error("No tienes acceso a esta RFI");
      }
      const existing = await ctx.db
        .query("rfi_read_status")
        .withIndex("by_rfi_user", (q) =>
          q.eq("rfi_id", rfi._id).eq("user_id", user._id),
        )
        .first();
      if (existing) {
        if (existing.last_read_at < now) {
          await ctx.db.patch(existing._id, { last_read_at: now });
        }
      } else {
        await ctx.db.insert("rfi_read_status", {
          rfi_id: rfi._id,
          proyecto: rfi.proyecto,
          user_id: user._id,
          last_read_at: now,
        });
      }
      await Promise.all([
        markEntityInAppNotificationsRead(ctx, {
          userId: user._id,
          module: "rfis",
          sourceEntityId: String(rfi._id),
          now,
        }),
        markEntityMentionNotificationsRead(ctx, {
          userId: user._id,
          module: "rfis",
          sourceEntityId: String(rfi._id),
          now,
        }),
      ]);
      return { updated: true };
    }

    if (args.module === "planos") {
      const planoId = ctx.db.normalizeId("planos", args.entity_id);
      if (!planoId) return { updated: false };
      const plano = await ctx.db.get(planoId);
      if (!plano) return { updated: false };
      const project = await ctx.db.get(plano.proyecto);
      if (!project || !canUserAccessDesarrollo(user, project)) {
        throw new Error("No tienes acceso a este plano");
      }
      await Promise.all([
        markEntityInAppNotificationsRead(ctx, {
          userId: user._id,
          module: "planos",
          sourceEntityId: String(plano._id),
          now,
        }),
        markEntityMentionNotificationsRead(ctx, {
          userId: user._id,
          module: "planos",
          sourceEntityId: String(plano._id),
          now,
        }),
      ]);
      return { updated: true };
    }

    if (args.module === "requisiciones") {
      const reqId = ctx.db.normalizeId("requisiciones", args.entity_id);
      if (!reqId) return { updated: false };
      const req = await ctx.db.get(reqId);
      if (!req) return { updated: false };
      const project = await ctx.db.get(req.proyecto);
      if (
        !project ||
        !canUserAccessDesarrollo(user, project) ||
        (user.role === "contratista" && req.solicitante_id !== user._id)
      ) {
        throw new Error("Sin acceso a la requisición");
      }
      const deliveries = await ctx.db
        .query("notification_deliveries")
        .withIndex("by_recipient_proyecto_channel_status", (q) =>
          q
            .eq("recipient_user_id", user._id)
            .eq("proyecto", req.proyecto)
            .eq("channel", "in_app"),
        )
        .collect();
      for (const delivery of deliveries) {
        if (delivery.requisicion_id === req._id && !delivery.read_at) {
          await ctx.db.patch(delivery._id, { status: "read", read_at: now });
        }
      }
      await markEntityMentionNotificationsRead(ctx, {
        userId: user._id,
        module: "requisiciones",
        sourceEntityId: String(req._id),
        now,
      });
      return { updated: true };
    }

    // tareas
    const taskId = ctx.db.normalizeId("tareas", args.entity_id);
    if (!taskId) return { updated: false };
    const task = await ctx.db.get(taskId);
    if (!task) return { updated: false };
    if (task.proyecto) {
      const project = await ctx.db.get(task.proyecto);
      if (!project || !canUserAccessDesarrollo(user, project)) {
        throw new Error("Sin acceso a la tarea");
      }
    } else if (
      !hasGlobalAdminAccess(user) &&
      task.organization_id !== user.organization_id
    ) {
      throw new Error("Sin acceso a la tarea");
    }

    if (canSeeTaskHistory(user, task)) {
      const readStatus = task.proyecto
        ? await ctx.db
            .query("tarea_read_status")
            .withIndex("by_user_proyecto", (q) =>
              q.eq("user_id", user._id).eq("proyecto", task.proyecto!),
            )
            .first()
        : task.organization_id
          ? await ctx.db
              .query("tarea_read_status")
              .withIndex("by_user_organization", (q) =>
                q
                  .eq("user_id", user._id)
                  .eq("organization_id", task.organization_id!),
              )
              .first()
          : null;
      const lastReadAt = readStatus?.last_read_at ?? 0;
      const histories = await ctx.db
        .query("tarea_history")
        .withIndex("by_tarea", (q) => q.eq("tarea_id", task._id))
        .collect();
      for (const item of histories) {
        if (item.created_at <= lastReadAt) continue;
        if (item.changed_by_id === user._id) continue;
        const existingRead = await ctx.db
          .query("tarea_notification_reads")
          .withIndex("by_user_history", (q) =>
            q.eq("user_id", user._id).eq("tarea_history_id", item._id),
          )
          .first();
        if (!existingRead) {
          await ctx.db.insert("tarea_notification_reads", {
            user_id: user._id,
            tarea_history_id: item._id,
            proyecto: item.proyecto,
            organization_id: item.organization_id,
            read_at: now,
          });
        }
      }
    }

    await markEntityMentionNotificationsRead(ctx, {
      userId: user._id,
      module: "tareas",
      sourceEntityId: String(task._id),
      now,
    });
    return { updated: true };
  },
});

export { isTaskHistoryCoveredByMention, type InAppModule };
