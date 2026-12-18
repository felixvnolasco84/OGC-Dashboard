import { internalMutation, mutation, MutationCtx, query, QueryCtx } from "./workspaceServer";
import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { getCurrentUserOrThrow, getUserDesarrollos, hasGlobalAdminAccess } from "./permissions";
import { normalizeDatePreservingUnknown, normalizeTaskStatus } from "./dataHygiene";
import { mapReadBatches } from "./queryReads";
import type { TaskEmailNotificationType } from "./taskEmailTemplates";
import { commentOperation } from "./commentOperations";
import {
  assertCommentRevision,
  commentError,
  commentText,
} from "./commentRules";
import {
  buildMentionExcerpt,
  canSeeUnifiedNotification,
  createMentionNotifications,
  createVisibilityCache,
  getMentionableOrganizationUsers,
  getMentionableProjectUsers,
  mentionInputValidator,
  mentionsEqual,
  removeMentionNotificationsByComment,
  removeMentionNotificationsByEntity,
  resolveMentionsFromUsers,
  syncMentionNotificationsOnEdit,
  type ResolvedMention,
} from "./mentions";

// New internal functions are absent from generated types until `convex dev` runs once.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const convexInternal = internal as any;

const WRITE_ROLES = new Set(["admin", "user", "contratista", "finance"]);

type TaskScope = {
  proyecto?: Id<"desarrollos">;
  organization_id?: string;
};

async function ensureProjectAccess(ctx: QueryCtx | MutationCtx, proyecto: Id<"desarrollos">) {
  const user = await getCurrentUserOrThrow(ctx);

  if (hasGlobalAdminAccess(user)) {
    return user;
  }

  const project = await ctx.db.get(proyecto);
  if (!project) {
    throw new Error("Project not found");
  }

  if (user.role === "admin" && project.organization_id === user.organization_id) {
    return user;
  }

  if (!user.allowed_desarrollos.includes(proyecto)) {
    throw new Error("Unauthorized: No project access");
  }

  return user;
}

async function getTaskOrganization(
  ctx: QueryCtx | MutationCtx,
  task: TaskScope,
) {
  if (task.organization_id) return task.organization_id;
  if (!task.proyecto) return undefined;
  const project = await ctx.db.get(task.proyecto);
  return project?.organization_id;
}

async function ensureTaskAccess(ctx: QueryCtx | MutationCtx, task: TaskScope) {
  if (task.proyecto) return await ensureProjectAccess(ctx, task.proyecto);

  const user = await getCurrentUserOrThrow(ctx);
  const organizationId = await getTaskOrganization(ctx, task);
  if (!organizationId) {
    if (!hasGlobalAdminAccess(user)) throw new Error("Unauthorized: Task has no organization");
    return user;
  }
  if (!hasGlobalAdminAccess(user) && user.organization_id !== organizationId) {
    throw new Error("Unauthorized: No organization access");
  }
  return user;
}

async function resolveScope(
  ctx: QueryCtx | MutationCtx,
  args: { proyecto?: Id<"desarrollos">; organization_id?: string },
) {
  const user = args.proyecto
    ? await ensureProjectAccess(ctx, args.proyecto)
    : await getCurrentUserOrThrow(ctx);
  if (args.proyecto) {
    const project = await ctx.db.get(args.proyecto);
    if (!project) throw new Error("Project not found");
    return { user, organizationId: project.organization_id || user.organization_id };
  }

  const organizationId = args.organization_id || user.organization_id;
  if (!organizationId) throw new Error("Selecciona una organización para una tarea general");
  if (!hasGlobalAdminAccess(user) && organizationId !== user.organization_id) {
    throw new Error("Unauthorized: No organization access");
  }
  return { user, organizationId };
}

function canWrite(role: string) {
  return WRITE_ROLES.has(role);
}

async function ensureTaskCommentAccess(
  ctx: MutationCtx,
  taskId: Id<"tareas">,
) {
  const user = await getCurrentUserOrThrow(ctx);
  if (!canWrite(user.role)) {
    commentError(
      "FORBIDDEN",
      "No tienes permiso para publicar o modificar comentarios.",
    );
  }
  const task = await ctx.db.get(taskId);
  if (!task) {
    commentError("DESTINATION", "La tarea ya no está disponible.");
  }
  try {
    await ensureTaskAccess(ctx, task);
  } catch {
    commentError(
      "DESTINATION",
      "La tarea ya no está disponible o perdiste el acceso.",
    );
  }
  return { user, task };
}

function canManageTask(user: Doc<"users">, task: Doc<"tareas">) {
  return user.role === "admin" || task.created_by_id === user._id ||
    (task.tipo === "minuta" && task.origen === "sistema" && canWrite(user.role));
}

function canUpdateTaskStatus(user: Doc<"users">, task: Doc<"tareas">) {
  return canManageTask(user, task) || task.asignados.includes(user._id);
}

function stringifyValue(value: unknown) {
  if (value === undefined || value === null || value === "") return undefined;
  return typeof value === "string" ? value : JSON.stringify(value);
}

function omitUndefined<T extends Record<string, unknown>>(value: T) {
  return Object.fromEntries(
    Object.entries(value).filter(([, fieldValue]) => fieldValue !== undefined)
  ) as T;
}

async function replaceTaskDocument(
  ctx: MutationCtx,
  task: Doc<"tareas">,
  changes: Record<string, unknown>
) {
  const { _id, _creationTime, ...current } = task;
  await ctx.db.replace(
    task._id,
    omitUndefined({ ...current, ...changes }) as Omit<Doc<"tareas">, "_id" | "_creationTime">
  );
}

async function scheduleTaskEmail(
  ctx: MutationCtx,
  args: {
    taskId: Id<"tareas">;
    type: TaskEmailNotificationType;
    actorId?: Id<"users">;
    recipientIds?: Id<"users">[];
    detail?: string;
    oldValue?: string;
    newValue?: string;
    occurredAt: number;
    operationKey: string;
  },
) {
  await ctx.scheduler.runAfter(0, convexInternal.taskNotifications.dispatchTaskEmail, args);
}

function notificationTypeForStatus(oldStatus: string, newStatus: string): TaskEmailNotificationType {
  if (newStatus === "Completada") return "completed";
  if (newStatus === "Bloqueada") return "blocked";
  if (newStatus === "Cancelada") return "cancelled";
  if (["Completada", "Cancelada"].includes(oldStatus) && !["Completada", "Cancelada"].includes(newStatus)) {
    return "reopened";
  }
  return "status_changed";
}

function taskFollowerIds(task: Pick<Doc<"tareas">, "asignados" | "created_by_id">) {
  return Array.from(new Set([
    ...task.asignados,
    ...(task.created_by_id ? [task.created_by_id] : []),
  ]));
}

async function ensureAssignableUsersBelongToProject(
  ctx: QueryCtx | MutationCtx,
  asignados: Id<"users">[],
  proyecto: Id<"desarrollos">
) {
  if (new Set(asignados).size !== asignados.length) {
    throw new Error("La tarea no puede tener responsables duplicados");
  }

  const project = await ctx.db.get(proyecto);
  if (!project) {
    throw new Error("Project not found");
  }

  const assignedUsers = await mapReadBatches(
    asignados,
    (userId): Promise<Doc<"users"> | null> => ctx.db.get(userId),
  );
  for (const assignedUser of assignedUsers) {
    if (!assignedUser) {
      throw new Error("El responsable seleccionado no existe");
    }

    const belongsToProjectOrganization =
      Boolean(project.organization_id) &&
      assignedUser.organization_id === project.organization_id;
    const hasProjectAccess =
      hasGlobalAdminAccess(assignedUser) ||
      assignedUser.allowed_desarrollos.includes(proyecto) ||
      belongsToProjectOrganization;

    if (!hasProjectAccess) {
      throw new Error("Los responsables deben tener acceso al proyecto");
    }
  }
}

async function ensureAssignableUsersBelongToScope(
  ctx: QueryCtx | MutationCtx,
  asignados: Id<"users">[],
  scope: { proyecto?: Id<"desarrollos">; organization_id?: string },
) {
  if (new Set(asignados).size !== asignados.length) {
    throw new Error("La tarea no puede tener responsables duplicados");
  }
  if (scope.proyecto) {
    if (asignados.length) {
      await ensureAssignableUsersBelongToProject(ctx, asignados, scope.proyecto);
    }
    return;
  }
  if (!scope.organization_id) throw new Error("La tarea general requiere una organización");
  const assignedUsers = await mapReadBatches(
    asignados,
    (userId): Promise<Doc<"users"> | null> => ctx.db.get(userId),
  );
  for (const assignedUser of assignedUsers) {
    if (!assignedUser) throw new Error("El responsable seleccionado no existe");
    if (!hasGlobalAdminAccess(assignedUser) && assignedUser.organization_id !== scope.organization_id) {
      throw new Error("Los responsables deben pertenecer a la organización");
    }
  }
}

async function ensurePartidasBelongToProject(
  ctx: QueryCtx | MutationCtx,
  partidas: Id<"partidas">[] | undefined,
  proyecto?: Id<"desarrollos">
) {
  if (!proyecto && (partidas || []).length > 0) {
    throw new Error("Las tareas generales no pueden relacionarse con partidas");
  }
  const uniquePartidas = Array.from(new Set(partidas || []));
  const partidaDocs = await mapReadBatches(
    uniquePartidas,
    (partidaId): Promise<Doc<"partidas"> | null> => ctx.db.get(partidaId),
  );
  for (const partida of partidaDocs) {
    if (!partida || partida.proyecto !== proyecto) {
      throw new Error("Las partidas deben pertenecer al mismo proyecto de la tarea");
    }
  }
}

async function insertHistory(
  ctx: MutationCtx,
  args: {
    task: Doc<"tareas"> | { _id: Id<"tareas">; proyecto?: Id<"desarrollos">; organization_id?: string };
    action: string;
    user: Doc<"users">;
    field_changed?: string;
    old_value?: unknown;
    new_value?: unknown;
    source_comment_id?: Id<"tarea_comments">;
  }
) {
  await ctx.db.insert("tarea_history", {
    tarea_id: args.task._id,
    proyecto: args.task.proyecto,
    organization_id: args.task.organization_id,
    action: args.action,
    field_changed: args.field_changed,
    old_value: stringifyValue(args.old_value),
    new_value: stringifyValue(args.new_value),
    source_comment_id: args.source_comment_id,
    changed_by_id: args.user._id,
    changed_by_name: args.user.name,
    created_at: Date.now(),
  });
}

async function deleteTaskTree(ctx: MutationCtx, taskId: Id<"tareas">) {
  const children = await ctx.db
    .query("tareas")
    .withIndex("by_parent_task", (q) => q.eq("parent_task", taskId))
    .collect();

  for (const child of children) {
    await deleteTaskTree(ctx, child._id);
  }

  const [comments, history] = await Promise.all([
    ctx.db
      .query("tarea_comments")
      .withIndex("by_tarea", (q) => q.eq("tarea_id", taskId))
      .collect(),
    ctx.db
      .query("tarea_history")
      .withIndex("by_tarea", (q) => q.eq("tarea_id", taskId))
      .collect(),
  ]);

  for (const comment of comments) {
    await removeMentionNotificationsByComment(ctx, "tareas", String(comment._id));
    await ctx.db.delete(comment._id);
  }
  for (const item of history) {
    await ctx.db.delete(item._id);
  }

  await removeMentionNotificationsByEntity(ctx, "tareas", String(taskId));
  await ctx.db.delete(taskId);
}

async function completeParentIfAllChildrenDone(
  ctx: MutationCtx,
  args: {
    parentTaskId?: Id<"tareas">;
    user: Doc<"users">;
  }
) {
  if (!args.parentTaskId) return;

  const parent = await ctx.db.get(args.parentTaskId);
  if (!parent || parent.status === "Completada") return;

  const children = await ctx.db
    .query("tareas")
    .withIndex("by_parent_task", (q) => q.eq("parent_task", args.parentTaskId))
    .collect();

  if (children.length === 0 || children.some((child) => child.status !== "Completada")) {
    return;
  }

  const now = Date.now();
  await ctx.db.patch(args.parentTaskId, {
    status: "Completada",
    updated_at: now,
    completed_at: parent.completed_at || now,
  });

  await insertHistory(ctx, {
    task: parent,
    action: "status_changed",
    field_changed: "status",
    old_value: parent.status,
    new_value: "Completada",
    user: args.user,
  });

  await scheduleTaskEmail(ctx, {
    taskId: parent._id,
    type: "completed",
    actorId: args.user._id,
    occurredAt: now,
    operationKey: `auto-completed:${parent._id}:${now}`,
    detail: "Todas las subtareas fueron completadas, por lo que la tarea principal se cerró automáticamente.",
    oldValue: parent.status,
    newValue: "Completada",
  });
}

async function enrichTasksBatch(ctx: QueryCtx | MutationCtx, tasks: readonly Doc<"tareas">[]) {
  if (tasks.length === 0) return [];
  const userIds = Array.from(
    new Set(
      tasks.flatMap((task) => [
        ...task.asignados,
        ...(task.created_by_id ? [task.created_by_id] : []),
      ]),
    ),
  );
  const partidaIds = Array.from(new Set(tasks.flatMap((task) => task.partidas || [])));
  const proyectoIds = Array.from(
    new Set(tasks.flatMap((task) => (task.proyecto ? [task.proyecto] : []))),
  );

  const [users, partidas, proyectos] = await Promise.all([
    mapReadBatches(userIds, (id): Promise<Doc<"users"> | null> => ctx.db.get(id)),
    mapReadBatches(partidaIds, (id): Promise<Doc<"partidas"> | null> => ctx.db.get(id)),
    mapReadBatches(proyectoIds, (id): Promise<Doc<"desarrollos"> | null> => ctx.db.get(id)),
  ]);

  const userById = new Map(users.flatMap((u) => (u ? [[String(u._id), u] as const] : [])));
  const partidaById = new Map(partidas.flatMap((p) => (p ? [[String(p._id), p] as const] : [])));
  const proyectoById = new Map(proyectos.flatMap((p) => (p ? [[String(p._id), p] as const] : [])));

  return tasks.map((task) => {
    const proyecto = task.proyecto ? proyectoById.get(String(task.proyecto)) ?? null : null;
    const creator = task.created_by_id ? userById.get(String(task.created_by_id)) ?? null : null;
    const assignedUsers = task.asignados
      .map((id) => userById.get(String(id)) ?? null)
      .filter((user): user is Doc<"users"> => user !== null);
    const assignedPartidas = (task.partidas || [])
      .map((id) => partidaById.get(String(id)) ?? null)
      .filter((partida): partida is Doc<"partidas"> => partida !== null);

    return {
      ...task,
      proyecto_nombre: proyecto?.nombre || "General",
      organization_id: task.organization_id || proyecto?.organization_id,
      tipo: task.tipo || (/^minuta\b/i.test(task.titulo) && !task.parent_task ? "minuta" : "tarea"),
      origen: task.origen || "usuario",
      assigned_users: assignedUsers.map((user) => ({
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
      })),
      assigned_partidas: assignedPartidas.map((partida) => ({
        _id: partida._id,
        nombre: partida.nombre,
        familia: partida.familia,
        sub_partida: partida.sub_partida,
        partida_nombre: partida.partida_nombre,
        nivel: partida.nivel,
      })),
      creator: creator
        ? {
          _id: creator._id,
          name: creator.name,
          email: creator.email,
        }
        : null,
    };
  });
}

async function enrichTask(ctx: QueryCtx | MutationCtx, task: Doc<"tareas">) {
  const [enriched] = await enrichTasksBatch(ctx, [task]);
  return enriched;
}

export async function collectAccessibleTasks(ctx: QueryCtx | MutationCtx) {
  const user = await getCurrentUserOrThrow(ctx);
  if (hasGlobalAdminAccess(user)) {
    return await ctx.db.query("tareas").collect();
  }

  const projects = await getUserDesarrollos(ctx);
  const [projectTasks, generalTasks] = await Promise.all([
    mapReadBatches(
      projects,
      (project): Promise<Doc<"tareas">[]> =>
        ctx.db.query("tareas").withIndex("by_proyecto", (q) => q.eq("proyecto", project._id)).collect(),
    ),
    user.organization_id
      ? ctx.db
          .query("tareas")
          .withIndex("by_organization", (q) => q.eq("organization_id", user.organization_id))
          .collect()
          .then((items) => items.filter((task) => !task.proyecto))
      : Promise.resolve([] as Doc<"tareas">[]),
  ]);
  const byId = new Map([...projectTasks.flat(), ...generalTasks].map((task) => [task._id, task]));
  const projectIdSet = new Set(projects.map((p) => p._id));

  const missingParentIds = Array.from(
    new Set(
      Array.from(byId.values())
        .map((task) => task.parent_task)
        .filter((parentId): parentId is Id<"tareas"> => Boolean(parentId) && !byId.has(parentId!)),
    ),
  );
  if (missingParentIds.length > 0) {
    const parents = await mapReadBatches(
      missingParentIds,
      (id): Promise<Doc<"tareas"> | null> => ctx.db.get(id),
    );
    for (const parent of parents) {
      if (parent && (
        parent.organization_id === user.organization_id ||
        Boolean(parent.proyecto && projectIdSet.has(parent.proyecto))
      )) {
        byId.set(parent._id, parent);
      }
    }
  }
  return Array.from(byId.values());
}

function sortTasks<T extends { status: string; position?: number; updated_at?: number; created_at: number }>(tasks: T[]) {
  return tasks.sort((a, b) => {
    if (a.position !== undefined || b.position !== undefined) {
      return (a.position ?? a.created_at) - (b.position ?? b.created_at);
    }
    const aCompleted = a.status === "Completada" ? 1 : 0;
    const bCompleted = b.status === "Completada" ? 1 : 0;
    if (aCompleted !== bCompleted) return aCompleted - bCompleted;
    return (b.updated_at || b.created_at) - (a.updated_at || a.created_at);
  });
}

export function canSeeTaskHistory(user: Doc<"users">, task: Doc<"tareas">) {
  if (user.role === "admin") return true;
  return task.created_by_id === user._id || task.asignados.includes(user._id);
}

function hasMention(value: string | undefined, user: Doc<"users">) {
  if (!value) return false;

  const text = value.toLowerCase();
  const name = user.name.trim().toLowerCase();
  const email = user.email.trim().toLowerCase();

  return Boolean(
    (name && (text.includes(`@${name}`) || text.includes(name))) ||
    (email && (text.includes(`@${email}`) || text.includes(email)))
  );
}

export function getTaskNotificationType(item: Doc<"tarea_history">, task: Doc<"tareas">, user: Doc<"users">) {
  if (item.action === "comment_added" && hasMention(item.new_value, user)) {
    return "mention";
  }

  if (item.action === "comment_added") {
    return "comment";
  }

  if (
    item.field_changed === "asignados" ||
    (item.action === "created" && task.asignados.includes(user._id))
  ) {
    return "assignment";
  }

  return "update";
}

export type TaskMentionDedupeSet = {
  commentIds: Set<string>;
  fallbackKeys: Set<string>;
};

export function buildTaskMentionDedupeSet(
  rows: Array<
    Pick<
      Doc<"mention_notifications">,
      "module" | "source_comment_id" | "source_entity_id" | "actor_id" | "comment_excerpt"
    >
  >,
): TaskMentionDedupeSet {
  const commentIds = new Set<string>();
  const fallbackKeys = new Set<string>();
  for (const row of rows) {
    if (row.module !== "tareas") continue;
    commentIds.add(row.source_comment_id);
    fallbackKeys.add(
      `${row.source_entity_id}:${row.actor_id}:${row.comment_excerpt}`,
    );
  }
  return { commentIds, fallbackKeys };
}

export async function loadUserTaskMentionDedupeSet(
  ctx: QueryCtx,
  userId: Id<"users">,
  options?: { proyecto?: Id<"desarrollos">; limit?: number },
): Promise<TaskMentionDedupeSet> {
  const limit = options?.limit ?? 300;
  const rows = options?.proyecto
    ? await ctx.db
        .query("mention_notifications")
        .withIndex("by_recipient_project", (q) =>
          q.eq("recipient_user_id", userId).eq("proyecto", options.proyecto!),
        )
        .order("desc")
        .take(limit)
    : await ctx.db
        .query("mention_notifications")
        .withIndex("by_recipient", (q) => q.eq("recipient_user_id", userId))
        .order("desc")
        .take(limit);
  return buildTaskMentionDedupeSet(rows);
}

export async function loadUserTaskReadStatusMaps(
  ctx: QueryCtx | MutationCtx,
  userId: Id<"users">,
): Promise<{ byProject: Map<string, number>; byOrganization: Map<string, number> }> {
  const rows = await ctx.db
    .query("tarea_read_status")
    .withIndex("by_user_proyecto", (q) => q.eq("user_id", userId))
    .collect();
  const byProject = new Map<string, number>();
  const byOrganization = new Map<string, number>();
  for (const row of rows) {
    if (row.proyecto) {
      const key = String(row.proyecto);
      byProject.set(key, Math.max(byProject.get(key) ?? 0, row.last_read_at));
    } else if (row.organization_id) {
      byOrganization.set(
        row.organization_id,
        Math.max(byOrganization.get(row.organization_id) ?? 0, row.last_read_at),
      );
    }
  }
  return { byProject, byOrganization };
}

export async function getAccessibleGeneralTaskOrgIds(
  ctx: QueryCtx | MutationCtx,
  user: Doc<"users">,
  fallbackOrgIds?: Array<string | undefined>,
): Promise<string[]> {
  if (!hasGlobalAdminAccess(user)) {
    return user.organization_id ? [user.organization_id] : [];
  }
  const generalTasks = await ctx.db
    .query("tareas")
    .withIndex("by_proyecto", (q) => q.eq("proyecto", undefined))
    .collect();
  return Array.from(
    new Set(
      [
        ...generalTasks.map((task) => task.organization_id),
        ...(fallbackOrgIds ?? []),
      ].filter((id): id is string => Boolean(id)),
    ),
  );
}

export async function loadReadTaskHistoryIds(
  ctx: QueryCtx,
  args: {
    userId: Id<"users">;
    historyIds: Id<"tarea_history">[];
    proyecto?: Id<"desarrollos">;
    organization_id?: string;
  },
): Promise<Set<string>> {
  const uniqueIds = Array.from(new Set(args.historyIds));
  const readSet = new Set<string>();
  if (uniqueIds.length === 0) return readSet;

  if (uniqueIds.length <= 12) {
    const rows = await mapReadBatches(
      uniqueIds,
      (id): Promise<Doc<"tarea_notification_reads"> | null> =>
        ctx.db
          .query("tarea_notification_reads")
          .withIndex("by_user_history", (q) =>
            q.eq("user_id", args.userId).eq("tarea_history_id", id),
          )
          .first(),
    );
    for (const row of rows) {
      if (row) readSet.add(String(row.tarea_history_id));
    }
    return readSet;
  }

  const rows = args.proyecto
    ? await ctx.db
        .query("tarea_notification_reads")
        .withIndex("by_user_proyecto", (q) =>
          q.eq("user_id", args.userId).eq("proyecto", args.proyecto!),
        )
        .order("desc")
        .take(500)
    : args.organization_id
      ? await ctx.db
          .query("tarea_notification_reads")
          .withIndex("by_user_organization", (q) =>
            q.eq("user_id", args.userId).eq("organization_id", args.organization_id!),
          )
          .order("desc")
          .take(500)
      : await ctx.db
          .query("tarea_notification_reads")
          .withIndex("by_user_proyecto", (q) => q.eq("user_id", args.userId))
          .order("desc")
          .take(500);

  for (const row of rows) {
    readSet.add(String(row.tarea_history_id));
  }
  if (rows.length < 500) {
    return readSet;
  }

  const remainingIds = uniqueIds.filter((id) => !readSet.has(String(id)));
  if (remainingIds.length > 0) {
    const extraRows = await mapReadBatches(
      remainingIds,
      (id): Promise<Doc<"tarea_notification_reads"> | null> =>
        ctx.db
          .query("tarea_notification_reads")
          .withIndex("by_user_history", (q) =>
            q.eq("user_id", args.userId).eq("tarea_history_id", id),
          )
          .first(),
    );
    for (const row of extraRows) {
      if (row) readSet.add(String(row.tarea_history_id));
    }
  }
  return readSet;
}

export function isTaskHistoryCoveredByMention(
  item: Pick<
    Doc<"tarea_history">,
    "action" | "source_comment_id" | "tarea_id" | "changed_by_id" | "new_value"
  >,
  dedupeSet?: TaskMentionDedupeSet,
): boolean {
  if (!dedupeSet || item.action !== "comment_added") return false;
  if (item.source_comment_id && dedupeSet.commentIds.has(String(item.source_comment_id))) {
    return true;
  }
  if (!item.changed_by_id || !item.new_value) return false;
  const excerpt = buildMentionExcerpt(item.new_value);
  return dedupeSet.fallbackKeys.has(
    `${String(item.tarea_id)}:${String(item.changed_by_id)}:${excerpt}`,
  );
}

export async function getTaskNotificationItems(
  ctx: QueryCtx,
  args: {
    proyecto?: Id<"desarrollos">;
    organization_id?: string;
    user: Doc<"users">;
    lastReadAt: number;
    limit?: number;
    unreadOnly?: boolean;
    excludeMentionDuplicates?: boolean;
    mentionDedupeSet?: TaskMentionDedupeSet;
  }
) {
  const limit = args.limit ?? 40;
  const takeLimit = args.unreadOnly
    ? Math.min(Math.max(limit * 2, 60), 160)
    : Math.min(Math.max(limit * 3, 60), 200);
  let history: Doc<"tarea_history">[] = [];
  if (args.proyecto) {
    history = await ctx.db
      .query("tarea_history")
      .withIndex("by_proyecto", (q) => q.eq("proyecto", args.proyecto))
      .order("desc")
      .take(takeLimit);
  } else if (args.organization_id) {
    history = (await ctx.db
      .query("tarea_history")
      .withIndex("by_organization", (q) => q.eq("organization_id", args.organization_id))
      .order("desc")
      .take(takeLimit)).filter((item) => !item.proyecto);
  }

  const candidates = history.filter((item) => {
    if (args.unreadOnly && item.created_at <= args.lastReadAt) return false;
    if (item.changed_by_id && item.changed_by_id === args.user._id) return false;
    if (
      args.excludeMentionDuplicates &&
      isTaskHistoryCoveredByMention(item, args.mentionDedupeSet)
    ) {
      return false;
    }
    return true;
  });
  if (candidates.length === 0) return [];

  const taskById = new Map<string, Doc<"tareas">>();
  const resolveVisibleBatch = async (batch: Doc<"tarea_history">[]) => {
    const missingTaskIds = Array.from(
      new Set(
        batch
          .map((item) => item.tarea_id)
          .filter((id) => !taskById.has(String(id))),
      ),
    );
    if (missingTaskIds.length > 0) {
      const fetched = await mapReadBatches(
        missingTaskIds,
        (id): Promise<Doc<"tareas"> | null> => ctx.db.get(id),
      );
      for (const t of fetched) {
        if (t) taskById.set(String(t._id), t);
      }
    }
    const items: Array<{ item: Doc<"tarea_history">; task: Doc<"tareas"> }> = [];
    for (const item of batch) {
      const task = taskById.get(String(item.tarea_id));
      if (task && canSeeTaskHistory(args.user, task)) {
        items.push({ item, task });
      }
    }
    return items;
  };

  let visible: Array<{ item: Doc<"tarea_history">; task: Doc<"tareas"> }>;
  if (args.user.role === "admin" && !args.unreadOnly && candidates.length > limit + 15) {
    visible = await resolveVisibleBatch(candidates.slice(0, limit + 15));
    if (visible.length < limit) {
      const extra = await resolveVisibleBatch(candidates.slice(limit + 15));
      visible.push(...extra);
    }
  } else {
    visible = await resolveVisibleBatch(candidates);
  }

  if (!args.unreadOnly && visible.length > limit) {
    visible = visible.slice(0, limit);
  }

  const needingReadCheck = visible
    .filter((entry) => entry.item.created_at > args.lastReadAt)
    .map((entry) => entry.item._id);
  const readSet = await loadReadTaskHistoryIds(ctx, {
    userId: args.user._id,
    historyIds: needingReadCheck,
    proyecto: args.proyecto,
    organization_id: args.organization_id,
  });

  const enriched = [];
  for (const { item, task } of visible) {
    const isUnread = item.created_at > args.lastReadAt && !readSet.has(String(item._id));
    if (args.unreadOnly && !isUnread) {
      continue;
    }

    enriched.push({
      ...item,
      is_unread: isUnread,
      notification_type: getTaskNotificationType(item, task, args.user),
      task: {
        _id: task._id,
        titulo: task.titulo,
        status: task.status,
        prioridad: task.prioridad,
        fecha_limite: task.fecha_limite,
        asignados: task.asignados,
        created_by_id: task.created_by_id,
        created_by_name: task.created_by_name,
      },
    });

    if (enriched.length >= limit) {
      break;
    }
  }

  return enriched;
}

export const getByProyecto = query({
  args: {
    proyecto: v.id("desarrollos"),
  },
  handler: async (ctx, args) => {
    await ensureProjectAccess(ctx, args.proyecto);

    const projectTasks = await ctx.db
      .query("tareas")
      .withIndex("by_proyecto", (q) => q.eq("proyecto", args.proyecto))
      .collect();

    const tasksById = new Map(projectTasks.map((task) => [task._id, task]));
    const missingParentIds = Array.from(
      new Set(
        projectTasks
          .map((task) => task.parent_task)
          .filter((id): id is Id<"tareas"> => Boolean(id) && !tasksById.has(id!)),
      ),
    );
    if (missingParentIds.length > 0) {
      const parents = await mapReadBatches(
        missingParentIds,
        (id): Promise<Doc<"tareas"> | null> => ctx.db.get(id),
      );
      for (const parent of parents) {
        if (parent) tasksById.set(parent._id, parent);
      }
    }

    const enriched = await enrichTasksBatch(ctx, Array.from(tasksById.values()));
    return sortTasks(enriched);
  },
});

export const getByProyectoPaginated = query({
  args: {
    proyecto: v.id("desarrollos"),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    await ensureProjectAccess(ctx, args.proyecto);

    const page = await ctx.db
      .query("tareas")
      .withIndex("by_proyecto", (q) => q.eq("proyecto", args.proyecto))
      .paginate(args.paginationOpts);

    const enriched = await enrichTasksBatch(ctx, page.page);

    return {
      ...page,
      page: sortTasks(enriched),
    };
  },
});

export const getAllAccessible = query({
  args: {},
  handler: async (ctx) => {
    const tasks = await collectAccessibleTasks(ctx);
    const enriched = await enrichTasksBatch(ctx, tasks);
    return sortTasks(enriched);
  },
});

export const getAllAccessiblePaginated = query({
  args: {
    proyecto: v.optional(v.id("desarrollos")),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const user = await getCurrentUserOrThrow(ctx);
    if (args.proyecto) {
      await ensureProjectAccess(ctx, args.proyecto);
      const page = await ctx.db
        .query("tareas")
        .withIndex("by_proyecto", (q) => q.eq("proyecto", args.proyecto))
        .order("desc")
        .paginate(args.paginationOpts);
      return {
        ...page,
        page: sortTasks(await enrichTasksBatch(ctx, page.page)),
      };
    }

    if (hasGlobalAdminAccess(user)) {
      const page = await ctx.db.query("tareas").order("desc").paginate(args.paginationOpts);
      return {
        ...page,
        page: sortTasks(await enrichTasksBatch(ctx, page.page)),
      };
    }

    if (user.organization_id && user.role === "admin") {
      const page = await ctx.db
        .query("tareas")
        .withIndex("by_organization", (q) => q.eq("organization_id", user.organization_id))
        .order("desc")
        .paginate(args.paginationOpts);
      return {
        ...page,
        page: sortTasks(await enrichTasksBatch(ctx, page.page)),
      };
    }

    const tasks = sortTasks(await collectAccessibleTasks(ctx));
    const numItems = Math.min(Math.max(args.paginationOpts.numItems, 1), 100);
    const offset = args.paginationOpts.cursor ? Number.parseInt(args.paginationOpts.cursor, 10) || 0 : 0;
    const slice = tasks.slice(offset, offset + numItems);
    const nextOffset = offset + slice.length;
    return {
      page: await enrichTasksBatch(ctx, slice),
      isDone: nextOffset >= tasks.length,
      continueCursor: nextOffset >= tasks.length ? "" : String(nextOffset),
    };
  },
});

export const getCatalogs = query({
  args: {
    proyecto: v.optional(v.id("desarrollos")),
  },
  handler: async (ctx, args) => {
    if (args.proyecto) {
      await ensureProjectAccess(ctx, args.proyecto);
    }
    const tasks = args.proyecto
      ? await ctx.db.query("tareas").withIndex("by_proyecto", (q) => q.eq("proyecto", args.proyecto)).collect()
      : await collectAccessibleTasks(ctx);
    const collectValues = (field: "status" | "prioridad" | "categoria") =>
      Array.from(
        new Set(
          tasks
            .map((task) => task[field])
            .filter((value): value is string => Boolean(value?.trim()))
        )
      ).sort((a, b) => a.localeCompare(b));

    return {
      statuses: collectValues("status"),
      priorities: collectValues("prioridad"),
      categories: collectValues("categoria"),
    };
  },
});

export const getDetail = query({
  args: {
    id: v.id("tareas"),
  },
  handler: async (ctx, args) => {
    const task = await ctx.db.get(args.id);
    if (!task) {
      throw new Error("Task not found");
    }

    const user = await ensureTaskAccess(ctx, task);

    const [enrichedTask, comments, history] = await Promise.all([
      enrichTask(ctx, task),
      ctx.db
        .query("tarea_comments")
        .withIndex("by_tarea", (q) => q.eq("tarea_id", args.id))
        .collect(),
      ctx.db
        .query("tarea_history")
        .withIndex("by_tarea", (q) => q.eq("tarea_id", args.id))
        .collect(),
    ]);

    return {
      task: enrichedTask,
      comments: comments
        .sort((a, b) => a.created_at - b.created_at)
        .map((comment) => ({
          ...comment,
          revision: comment.revision ?? 1,
          can_manage:
            canWrite(user.role) &&
            (user.role === "admin" || comment.user_id === user._id),
        })),
      history: history.sort((a, b) => b.created_at - a.created_at),
    };
  },
});

export const getNotifications = query({
  args: {
    proyecto: v.id("desarrollos"),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await ensureProjectAccess(ctx, args.proyecto);
    const readStatus = await ctx.db
      .query("tarea_read_status")
      .withIndex("by_user_proyecto", (q) =>
        q.eq("user_id", user._id).eq("proyecto", args.proyecto)
      )
      .first();

    return await getTaskNotificationItems(ctx, {
      proyecto: args.proyecto,
      user,
      lastReadAt: readStatus?.last_read_at ?? 0,
      limit: args.limit ?? 40,
    });
  },
});

export const getAllNotifications = query({
  args: {
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await getCurrentUserOrThrow(ctx);
    const [proyectos, organizationIds, readStatusMaps] = await Promise.all([
      getUserDesarrollos(ctx),
      getAccessibleGeneralTaskOrgIds(ctx, user),
      loadUserTaskReadStatusMaps(ctx, user._id),
    ]);
    const limitPerProject = Math.max(args.limit ?? 60, 20);

    const notificationsByProject = await Promise.all(
      proyectos.map(async (proyecto) => {
        const items = await getTaskNotificationItems(ctx, {
          proyecto: proyecto._id,
          user,
          lastReadAt: readStatusMaps.byProject.get(String(proyecto._id)) ?? 0,
          limit: limitPerProject,
        });

        return items.map((item) => ({
          ...item,
          proyecto_nombre: proyecto.nombre,
        }));
      })
    );

    const notificationsByOrganization = await Promise.all(
      organizationIds.map(async (organizationId) => {
        const items = await getTaskNotificationItems(ctx, {
          organization_id: organizationId,
          user,
          lastReadAt: readStatusMaps.byOrganization.get(organizationId) ?? 0,
          limit: limitPerProject,
        });
        return items.map((item) => ({ ...item, proyecto_nombre: "General" }));
      })
    );

    return [...notificationsByProject, ...notificationsByOrganization]
      .flat()
      .sort((a, b) => b.created_at - a.created_at)
      .slice(0, args.limit ?? 60);
  },
});

export const getUnreadSummary = query({
  args: {
    proyecto: v.id("desarrollos"),
  },
  handler: async (ctx, args) => {
    const user = await ensureProjectAccess(ctx, args.proyecto);
    const [readStatus, mentionDedupeSet, unreadTaskMentions] = await Promise.all([
      ctx.db
        .query("tarea_read_status")
        .withIndex("by_user_proyecto", (q) =>
          q.eq("user_id", user._id).eq("proyecto", args.proyecto)
        )
        .first(),
      loadUserTaskMentionDedupeSet(ctx, user._id, { proyecto: args.proyecto, limit: 300 }),
      ctx.db
        .query("mention_notifications")
        .withIndex("by_recipient_project_read", (q) =>
          q
            .eq("recipient_user_id", user._id)
            .eq("proyecto", args.proyecto)
            .eq("read_at", undefined),
        )
        .take(200),
    ]);

    const unreadItems = await getTaskNotificationItems(ctx, {
      proyecto: args.proyecto,
      user,
      lastReadAt: readStatus?.last_read_at ?? 0,
      limit: 100,
      unreadOnly: true,
      excludeMentionDuplicates: true,
      mentionDedupeSet,
    });
    const cache = createVisibilityCache();
    let mentionCount = 0;
    for (const mention of unreadTaskMentions) {
      if (
        mention.module === "tareas" &&
        (await canSeeUnifiedNotification(ctx, cache, user, mention))
      ) {
        mentionCount += 1;
      }
    }

    return {
      total: unreadItems.length + mentionCount,
      hasAssignments: unreadItems.some((item) => item.notification_type === "assignment"),
      hasMentions:
        mentionCount > 0 ||
        unreadItems.some((item) => item.notification_type === "mention"),
      hasComments: unreadItems.some((item) => item.notification_type === "comment"),
      hasUpdates: unreadItems.some((item) => item.notification_type === "update"),
    };
  },
});

export const getAllUnreadSummary = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUserOrThrow(ctx);
    const [proyectos, organizationIds, readStatusMaps, mentionDedupeSet, unreadMentions] = await Promise.all([
      getUserDesarrollos(ctx),
      getAccessibleGeneralTaskOrgIds(ctx, user),
      loadUserTaskReadStatusMaps(ctx, user._id),
      loadUserTaskMentionDedupeSet(ctx, user._id, { limit: 300 }),
      ctx.db
        .query("mention_notifications")
        .withIndex("by_recipient_read", (q) =>
          q.eq("recipient_user_id", user._id).eq("read_at", undefined),
        )
        .take(200),
    ]);
    const unreadByProject = await Promise.all(
      proyectos.map(async (proyecto) => {
        return await getTaskNotificationItems(ctx, {
          proyecto: proyecto._id,
          user,
          lastReadAt: readStatusMaps.byProject.get(String(proyecto._id)) ?? 0,
          limit: 100,
          unreadOnly: true,
          excludeMentionDuplicates: true,
          mentionDedupeSet,
        });
      })
    );

    const unreadByOrganization = await Promise.all(
      organizationIds.map(async (organizationId) => {
        return await getTaskNotificationItems(ctx, {
          organization_id: organizationId,
          user,
          lastReadAt: readStatusMaps.byOrganization.get(organizationId) ?? 0,
          limit: 100,
          unreadOnly: true,
          excludeMentionDuplicates: true,
          mentionDedupeSet,
        });
      })
    );

    const cache = createVisibilityCache();
    let mentionCount = 0;
    for (const mention of unreadMentions) {
      if (
        mention.module === "tareas" &&
        (await canSeeUnifiedNotification(ctx, cache, user, mention))
      ) {
        mentionCount += 1;
      }
    }

    const unreadItems = [...unreadByProject, ...unreadByOrganization].flat();
    return {
      total: unreadItems.length + mentionCount,
      hasAssignments: unreadItems.some((item) => item.notification_type === "assignment"),
      hasMentions:
        mentionCount > 0 ||
        unreadItems.some((item) => item.notification_type === "mention"),
      hasComments: unreadItems.some((item) => item.notification_type === "comment"),
      hasUpdates: unreadItems.some((item) => item.notification_type === "update"),
    };
  },
});

export const markNotificationsAsRead = mutation({
  args: {
    proyecto: v.optional(v.id("desarrollos")),
    organization_id: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = args.proyecto
      ? await ensureProjectAccess(ctx, args.proyecto)
      : await getCurrentUserOrThrow(ctx);
    const proyectos = args.proyecto
      ? [{ _id: args.proyecto }]
      : await getUserDesarrollos(ctx);
    const now = Date.now();

    for (const proyecto of proyectos) {
      const existing = await ctx.db
        .query("tarea_read_status")
        .withIndex("by_user_proyecto", (q) =>
          q.eq("user_id", user._id).eq("proyecto", proyecto._id)
        )
        .first();

      if (existing) {
        await ctx.db.patch(existing._id, { last_read_at: now });
      } else {
        await ctx.db.insert("tarea_read_status", {
          user_id: user._id,
          proyecto: proyecto._id,
          last_read_at: now,
        });
      }
    }

    const organizationIds = args.organization_id
      ? [args.organization_id]
      : user.organization_id
        ? [user.organization_id]
        : Array.from(
            new Set(
              (await getUserDesarrollos(ctx))
                .map((project) => project.organization_id)
                .filter((id): id is string => Boolean(id)),
            ),
          );
    for (const organizationId of organizationIds) {
      const existing = await ctx.db
        .query("tarea_read_status")
        .withIndex("by_user_organization", (q) =>
          q.eq("user_id", user._id).eq("organization_id", organizationId)
        )
        .first();
      if (existing) {
        await ctx.db.patch(existing._id, { last_read_at: now });
      } else {
        await ctx.db.insert("tarea_read_status", {
          user_id: user._id,
          organization_id: organizationId,
          last_read_at: now,
        });
      }
    }

    const unreadTaskMentions = args.proyecto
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
    const projectSet = new Set(proyectos.map((project) => String(project._id)));
    const orgSet = new Set(organizationIds);
    for (const mention of unreadTaskMentions) {
      if (mention.module !== "tareas") continue;
      if (args.proyecto && mention.proyecto !== args.proyecto) continue;
      if (
        !args.proyecto &&
        mention.proyecto &&
        !projectSet.has(String(mention.proyecto))
      ) {
        continue;
      }
      if (
        !args.proyecto &&
        !mention.proyecto &&
        mention.organization_id &&
        !orgSet.has(mention.organization_id)
      ) {
        continue;
      }
      await ctx.db.patch(mention._id, { read_at: now });
    }

    return { success: true };
  },
});

export const markNotificationAsRead = mutation({
  args: {
    id: v.id("tarea_history"),
  },
  handler: async (ctx, args) => {
    const item = await ctx.db.get(args.id);
    if (!item) {
      throw new Error("Notification not found");
    }

    const task = await ctx.db.get(item.tarea_id);
    const user = task ? await ensureTaskAccess(ctx, task) : await getCurrentUserOrThrow(ctx);
    if (!task || !canSeeTaskHistory(user, task)) {
      throw new Error("Unauthorized");
    }

    const existing = await ctx.db
      .query("tarea_notification_reads")
      .withIndex("by_user_history", (q) =>
        q.eq("user_id", user._id).eq("tarea_history_id", item._id)
      )
      .first();

    if (existing) {
      await ctx.db.patch(existing._id, { read_at: Date.now() });
    } else {
      await ctx.db.insert("tarea_notification_reads", {
        user_id: user._id,
        tarea_history_id: item._id,
        proyecto: item.proyecto,
        organization_id: item.organization_id,
        read_at: Date.now(),
      });
    }

    return { success: true };
  },
});

export const getAssignableUsers = query({
  args: {
    proyecto: v.id("desarrollos"),
  },
  handler: async (ctx, args) => {
    const currentUser = await ensureProjectAccess(ctx, args.proyecto);
    const proyecto = await ctx.db.get(args.proyecto);
    if (!proyecto) {
      throw new Error("Project not found");
    }

    const users = await ctx.db.query("users").collect();
    return users
      .filter((user) => {
        if (hasGlobalAdminAccess(currentUser)) {
          return true;
        }

        const hasProjectAccess = user.allowed_desarrollos.includes(args.proyecto);
        const belongsToProjectOrganization =
          Boolean(proyecto.organization_id) &&
          user.organization_id === proyecto.organization_id;

        return hasProjectAccess || belongsToProjectOrganization;
      })
      .map((user) => ({
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
});

export const getAssignableUsersByProjects = query({
  args: {
    proyectos: v.array(v.id("desarrollos")),
  },
  handler: async (ctx, args) => {
    const uniqueProjectIds = Array.from(new Set(args.proyectos));
    const currentUser = await getCurrentUserOrThrow(ctx);
    const [users, projectDocs] = await Promise.all([
      ctx.db.query("users").collect(),
      mapReadBatches(uniqueProjectIds, (projectId): Promise<Doc<"desarrollos"> | null> => ctx.db.get(projectId)),
    ]);
    const projectById = new Map(
      projectDocs.flatMap((p) => (p ? [[p._id, p] as const] : [])),
    );
    const result: Record<string, {
      _id: Id<"users">;
      name: string;
      email: string;
      role: string;
    }[]> = {};

    for (const projectId of uniqueProjectIds) {
      const proyecto = projectById.get(projectId);
      if (!proyecto) {
        result[projectId] = [];
        continue;
      }

      if (!hasGlobalAdminAccess(currentUser)) {
        const hasProjectAccess =
          (currentUser.role === "admin" && proyecto.organization_id === currentUser.organization_id) ||
          currentUser.allowed_desarrollos.includes(projectId);

        if (!hasProjectAccess) {
          result[projectId] = [];
          continue;
        }
      }

      result[projectId] = users
        .filter((user) => {
          if (hasGlobalAdminAccess(currentUser)) {
            return true;
          }

          const hasProjectAccess = user.allowed_desarrollos.includes(projectId);
          const belongsToProjectOrganization =
            Boolean(proyecto.organization_id) &&
            user.organization_id === proyecto.organization_id;

          return hasProjectAccess || belongsToProjectOrganization;
        })
        .map((user) => ({
          _id: user._id,
          name: user.name,
          email: user.email,
          role: user.role,
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
    }

    return result;
  },
});

export const getOrganizationScopes = query({
  args: {},
  handler: async (ctx) => {
    const currentUser = await getCurrentUserOrThrow(ctx);
    const isGlobal = hasGlobalAdminAccess(currentUser);
    const [users, projects] = isGlobal
      ? await Promise.all([ctx.db.query("users").collect(), getUserDesarrollos(ctx)])
      : [[] as Doc<"users">[], [] as Doc<"desarrollos">[]];
    const ids = isGlobal
      ? Array.from(new Set([
        ...users.map((user) => user.organization_id),
        ...projects.map((project) => project.organization_id),
      ].filter((id): id is string => Boolean(id))))
      : currentUser.organization_id ? [currentUser.organization_id] : [];

    return ids.map((organizationId) => {
      const admin = users.find((user) =>
        user.organization_id === organizationId && user.role === "admin" && !hasGlobalAdminAccess(user)
      );
      return {
        id: organizationId,
        label: admin?.name?.trim() || admin?.email || organizationId,
      };
    }).sort((a, b) => a.label.localeCompare(b.label, "es"));
  },
});

export const getAssignableUsersForOrganization = query({
  args: { organization_id: v.string() },
  handler: async (ctx, args) => {
    const currentUser = await getCurrentUserOrThrow(ctx);
    if (!hasGlobalAdminAccess(currentUser) && currentUser.organization_id !== args.organization_id) {
      throw new Error("Unauthorized: No organization access");
    }
    const users = await ctx.db
      .query("users")
      .withIndex("by_organization", (q) => q.eq("organization_id", args.organization_id))
      .collect();
    return users.map((user) => ({
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
    })).sort((a, b) => a.name.localeCompare(b.name, "es"));
  },
});

export const create = mutation({
  args: {
    proyecto: v.optional(v.id("desarrollos")),
    organization_id: v.optional(v.string()),
    tipo: v.optional(v.union(v.literal("tarea"), v.literal("minuta"))),
    parent_task: v.optional(v.id("tareas")),
    titulo: v.string(),
    descripcion: v.optional(v.string()),
    asignados: v.array(v.id("users")),
    partidas: v.optional(v.array(v.id("partidas"))),
    status: v.optional(v.string()),
    prioridad: v.string(),
    fecha_limite: v.optional(v.string()),
    categoria: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user, organizationId } = await resolveScope(ctx, args);
    if (!canWrite(user.role)) {
      throw new Error("Unauthorized: Viewer role is read-only");
    }

    const titulo = args.titulo.trim();
    if (!titulo) {
      throw new Error("El título es obligatorio");
    }
    const tipo = args.parent_task ? "tarea" : (args.tipo || "tarea");
    await ensureAssignableUsersBelongToScope(
      ctx,
      args.asignados,
      { proyecto: args.proyecto, organization_id: organizationId },
    );
    if (args.parent_task) {
      const parent = await ctx.db.get(args.parent_task);
      if (!parent) throw new Error("La tarea padre no existe");
      const parentOrganization = await getTaskOrganization(ctx, parent);
      if (parentOrganization !== organizationId) {
        throw new Error("La subtarea debe pertenecer a la misma organización que la tarea padre");
      }
    }
    await ensurePartidasBelongToProject(ctx, args.partidas, args.proyecto);

    const normalizedStatus = normalizeTaskStatus(args.status || "Pendiente");
    const normalizedFechaLimite = normalizeDatePreservingUnknown(args.fecha_limite);
    const now = Date.now();
    const taskId = await ctx.db.insert("tareas", {
      proyecto: args.proyecto,
      organization_id: organizationId,
      tipo,
      origen: "usuario",
      parent_task: args.parent_task,
      position: now,
      titulo,
      descripcion: args.descripcion?.trim() || undefined,
      asignados: args.asignados,
      partidas: args.partidas || [],
      created_by_id: user._id,
      created_by_name: user.name,
      status: normalizedStatus,
      prioridad: args.prioridad,
      fecha_limite: normalizedFechaLimite,
      categoria: args.categoria,
      created_at: now,
    });

    await insertHistory(ctx, {
      task: { _id: taskId, proyecto: args.proyecto, organization_id: organizationId },
      action: "created",
      user,
      new_value: titulo,
    });

    if (args.asignados.length > 0) {
      await scheduleTaskEmail(ctx, {
        taskId,
        type: "assigned",
        actorId: user._id,
        recipientIds: args.asignados,
        occurredAt: now,
        operationKey: `created:${taskId}:${now}`,
      });
    }

    return taskId;
  },
});

export const update = mutation({
  args: {
    id: v.id("tareas"),
    proyecto: v.optional(v.union(v.id("desarrollos"), v.null())),
    organization_id: v.optional(v.string()),
    tipo: v.optional(v.union(v.literal("tarea"), v.literal("minuta"))),
    titulo: v.string(),
    descripcion: v.optional(v.string()),
    asignados: v.array(v.id("users")),
    partidas: v.optional(v.array(v.id("partidas"))),
    status: v.string(),
    prioridad: v.string(),
    fecha_limite: v.optional(v.union(v.string(), v.null())),
    categoria: v.optional(v.string()),
    parent_task: v.optional(v.union(v.id("tareas"), v.null())),
  },
  handler: async (ctx, args) => {
    const task = await ctx.db.get(args.id);
    if (!task) {
      throw new Error("Task not found");
    }

    const user = await ensureTaskAccess(ctx, task);
    if (!canWrite(user.role)) {
      throw new Error("Unauthorized: Viewer role is read-only");
    }

    const titulo = args.titulo.trim();
    if (!titulo) {
      throw new Error("El título es obligatorio");
    }

    const now = Date.now();
    const nextProject = args.proyecto === undefined ? task.proyecto : args.proyecto ?? undefined;
    const nextFechaLimite = normalizeDatePreservingUnknown(
      args.fecha_limite === undefined ? task.fecha_limite : args.fecha_limite ?? undefined,
    );
    const normalizedStatus = normalizeTaskStatus(args.status);
    const nextParentTask = args.parent_task === undefined ? task.parent_task : args.parent_task ?? undefined;
    const resolved = await resolveScope(ctx, {
      proyecto: nextProject,
      organization_id: args.organization_id || task.organization_id,
    });
    const nextOrganizationId = resolved.organizationId;
    if (nextParentTask) {
      const parent = await ctx.db.get(nextParentTask);
      const parentOrganization = parent ? await getTaskOrganization(ctx, parent) : undefined;
      if (!parent || parentOrganization !== nextOrganizationId || parent._id === args.id) {
        throw new Error("La subtarea debe pertenecer a la misma organización que la tarea padre");
      }
    }
    const nextType = nextParentTask ? "tarea" : (args.tipo || task.tipo || "tarea");
    await ensureAssignableUsersBelongToScope(
      ctx,
      args.asignados,
      { proyecto: nextProject, organization_id: nextOrganizationId },
    );
    await ensurePartidasBelongToProject(ctx, args.partidas, nextProject);
    const nextTask = {
      proyecto: nextProject,
      organization_id: nextOrganizationId,
      tipo: nextType,
      parent_task: nextParentTask,
      titulo,
      descripcion: args.descripcion?.trim() || undefined,
      asignados: args.asignados,
      partidas: args.partidas || [],
      status: normalizedStatus,
      prioridad: args.prioridad,
      fecha_limite: nextFechaLimite,
      categoria: args.categoria,
      updated_at: now,
      completed_at: normalizedStatus === "Completada"
        ? (task.completed_at || now)
        : undefined,
    };

    const trackedFields: Array<keyof typeof nextTask> = [
      "proyecto",
      "organization_id",
      "tipo",
      "titulo",
      "descripcion",
      "asignados",
      "partidas",
      "status",
      "prioridad",
      "fecha_limite",
      "categoria",
      "parent_task",
    ];

    const changedFields = trackedFields.filter((field) => {
      const previous = task[field as keyof Doc<"tareas">];
      const next = nextTask[field];
      return JSON.stringify(previous ?? null) !== JSON.stringify(next ?? null);
    });
    const changedNonStatusFields = changedFields.filter((field) => field !== "status");
    if (changedNonStatusFields.length > 0 && !canManageTask(user, task)) {
      throw new Error("Unauthorized: Only admins or creators can edit task details");
    }
    if (changedFields.includes("status") && !canUpdateTaskStatus(user, task)) {
      throw new Error("Unauthorized: Only assigned users or creators can update status");
    }

    await replaceTaskDocument(ctx, task, nextTask);

    if (nextProject !== task.proyecto || nextOrganizationId !== task.organization_id) {
      const [comments, history] = await Promise.all([
        ctx.db
          .query("tarea_comments")
          .withIndex("by_tarea", (q) => q.eq("tarea_id", args.id))
          .collect(),
        ctx.db
          .query("tarea_history")
          .withIndex("by_tarea", (q) => q.eq("tarea_id", args.id))
          .collect(),
      ]);

      for (const comment of comments) {
        await ctx.db.patch(comment._id, { proyecto: nextProject, organization_id: nextOrganizationId });
      }
      for (const item of history) {
        await ctx.db.patch(item._id, { proyecto: nextProject, organization_id: nextOrganizationId });
      }
    }

    const historyTask = { _id: task._id, proyecto: nextTask.proyecto, organization_id: nextOrganizationId };
    for (const field of changedFields) {
      const previous = task[field as keyof Doc<"tareas">];
      const next = nextTask[field];
      await insertHistory(ctx, {
        task: historyTask,
        action: field === "status" ? "status_changed" : "updated",
        field_changed: field,
        old_value: previous,
        new_value: next,
        user,
      });
    }

    if (changedFields.includes("asignados")) {
      const previousIds = new Set(task.asignados);
      const nextIds = new Set(nextTask.asignados);
      const added = nextTask.asignados.filter((id) => !previousIds.has(id));
      const removed = task.asignados.filter((id) => !nextIds.has(id));
      if (added.length > 0) {
        await scheduleTaskEmail(ctx, {
          taskId: task._id,
          type: "assigned",
          actorId: user._id,
          recipientIds: added,
          occurredAt: now,
          operationKey: `assigned:${task._id}:${now}`,
        });
      }
      if (removed.length > 0) {
        await scheduleTaskEmail(ctx, {
          taskId: task._id,
          type: "unassigned",
          actorId: user._id,
          recipientIds: removed,
          occurredAt: now,
          operationKey: `unassigned:${task._id}:${now}`,
        });
      }
    }
    if (changedFields.includes("status")) {
      await scheduleTaskEmail(ctx, {
        taskId: task._id,
        type: notificationTypeForStatus(task.status, nextTask.status),
        actorId: user._id,
        occurredAt: now,
        operationKey: `status:${task._id}:${now}`,
        oldValue: task.status,
        newValue: nextTask.status,
      });
    }
    if (changedFields.includes("fecha_limite")) {
      await scheduleTaskEmail(ctx, {
        taskId: task._id,
        type: "due_date_changed",
        actorId: user._id,
        occurredAt: now,
        operationKey: `due-date:${task._id}:${now}`,
        oldValue: task.fecha_limite,
        newValue: nextTask.fecha_limite,
      });
    }
    if (changedFields.includes("prioridad")) {
      await scheduleTaskEmail(ctx, {
        taskId: task._id,
        type: "priority_changed",
        actorId: user._id,
        occurredAt: now,
        operationKey: `priority:${task._id}:${now}`,
        oldValue: task.prioridad,
        newValue: nextTask.prioridad,
      });
    }

    await completeParentIfAllChildrenDone(ctx, {
      parentTaskId: nextTask.parent_task,
      user,
    });

    return { success: true };
  },
});

export const duplicate = mutation({
  args: {
    id: v.id("tareas"),
  },
  handler: async (ctx, args) => {
    const task = await ctx.db.get(args.id);
    if (!task) {
      throw new Error("Task not found");
    }

    const user = await ensureTaskAccess(ctx, task);
    if (!canWrite(user.role)) {
      throw new Error("Unauthorized: Viewer role is read-only");
    }

    const now = Date.now();
    const taskId = await ctx.db.insert("tareas", {
      proyecto: task.proyecto,
      organization_id: task.organization_id,
      tipo: task.tipo || "tarea",
      origen: "usuario",
      parent_task: task.parent_task,
      position: now,
      titulo: `${task.titulo} copia`,
      descripcion: task.descripcion,
      asignados: task.asignados,
      partidas: task.partidas || [],
      created_by_id: user._id,
      created_by_name: user.name,
      status: "Pendiente",
      prioridad: task.prioridad,
      fecha_limite: task.fecha_limite,
      categoria: task.categoria,
      created_at: now,
    });

    await insertHistory(ctx, {
      task: { _id: taskId, proyecto: task.proyecto, organization_id: task.organization_id },
      action: "created",
      user,
      new_value: `${task.titulo} copia`,
    });

    if (task.asignados.length > 0) {
      await scheduleTaskEmail(ctx, {
        taskId,
        type: "assigned",
        actorId: user._id,
        recipientIds: task.asignados,
        occurredAt: now,
        operationKey: `duplicated:${taskId}:${now}`,
      });
    }

    return taskId;
  },
});

export const reorderSiblings = mutation({
  args: {
    orderedIds: v.array(v.id("tareas")),
  },
  handler: async (ctx, args) => {
    if (args.orderedIds.length === 0) {
      return { success: true };
    }

    const fetchedTasks = await mapReadBatches(
      args.orderedIds,
      (id): Promise<Doc<"tareas"> | null> => ctx.db.get(id),
    );
    const tasks: Doc<"tareas">[] = [];
    for (const task of fetchedTasks) {
      if (!task) {
        throw new Error("Task not found");
      }
      tasks.push(task);
    }

    const [firstTask] = tasks;
    const user = await ensureTaskAccess(ctx, firstTask);
    if (!canWrite(user.role)) {
      throw new Error("Unauthorized: Viewer role is read-only");
    }

    for (const task of tasks) {
      if (task.proyecto !== firstTask.proyecto || task.organization_id !== firstTask.organization_id || task.parent_task !== firstTask.parent_task) {
        throw new Error("Solo se pueden reordenar tareas del mismo nivel");
      }
      if (!canManageTask(user, task)) {
        throw new Error("Unauthorized: Only admins or creators can reorder tasks");
      }
    }

    const now = Date.now();
    await mapReadBatches(
      tasks.map((task, index) => ({ task, index })),
      ({ task, index }) =>
        ctx.db.patch(task._id, {
          position: now + index,
          updated_at: now,
        }),
    );

    return { success: true };
  },
});

export const updateStatus = mutation({
  args: {
    id: v.id("tareas"),
    status: v.string(),
  },
  handler: async (ctx, args) => {
    const task = await ctx.db.get(args.id);
    if (!task) {
      throw new Error("Task not found");
    }

    const user = await ensureTaskAccess(ctx, task);
    if (!canWrite(user.role) || !canUpdateTaskStatus(user, task)) {
      throw new Error("Unauthorized: Only assigned users or creators can update status");
    }

    const normalizedStatus = normalizeTaskStatus(args.status);
    const now = Date.now();
    await ctx.db.patch(args.id, {
      status: normalizedStatus,
      updated_at: now,
      completed_at: normalizedStatus === "Completada"
        ? (task.completed_at || now)
        : undefined,
    });

    if (task.status !== normalizedStatus) {
      await insertHistory(ctx, {
        task,
        action: "status_changed",
        field_changed: "status",
        old_value: task.status,
        new_value: normalizedStatus,
        user,
      });

      await scheduleTaskEmail(ctx, {
        taskId: task._id,
        type: notificationTypeForStatus(task.status, normalizedStatus),
        actorId: user._id,
        occurredAt: now,
        operationKey: `status:${task._id}:${now}`,
        oldValue: task.status,
        newValue: args.status,
      });
    }

    await completeParentIfAllChildrenDone(ctx, {
      parentTaskId: task.parent_task,
      user,
    });

    return { success: true };
  },
});

export const addComment = mutation({
  args: {
    id: v.id("tareas"),
    comment: v.string(),
    operationId: v.string(),
    mentions: v.optional(v.array(mentionInputValidator)),
  },
  handler: async (ctx, args) => {
    const { user, task } = await ensureTaskCommentAccess(ctx, args.id);
    const comment = commentText(args.comment);

    let resolvedMentions: ResolvedMention[] = [];
    if (args.mentions && args.mentions.length > 0) {
      const mentionableUsers = task.proyecto
        ? await getMentionableProjectUsers(ctx, task.proyecto)
        : task.organization_id
          ? await getMentionableOrganizationUsers(ctx, task.organization_id)
          : [];
      resolvedMentions = resolveMentionsFromUsers(
        mentionableUsers,
        args.comment,
        comment,
        args.mentions,
        (msg) => commentError("INVALID", msg),
      );
    }

    const fingerprint =
      resolvedMentions.length > 0
        ? JSON.stringify(["task-add", args.id, comment, resolvedMentions])
        : JSON.stringify(["task-add", args.id, comment]);

    return commentOperation(
      ctx,
      user._id,
      { proyecto: task.proyecto, organizationId: task.organization_id },
      args.operationId,
      fingerprint,
      async () => {
        const now = Date.now();
        const commentId = await ctx.db.insert("tarea_comments", {
          tarea_id: args.id,
          proyecto: task.proyecto,
          organization_id: task.organization_id,
          user_id: user._id,
          user_name: user.name,
          comment,
          ...(resolvedMentions.length > 0
            ? {
                mentioned_user_ids: resolvedMentions.map((mention) => mention.user_id),
                mentioned_users: resolvedMentions,
              }
            : {}),
          created_at: now,
          revision: 1,
        });

        await insertHistory(ctx, {
          task,
          action: "comment_added",
          field_changed: "comment",
          new_value: comment,
          source_comment_id: commentId,
          user,
        });

        if (resolvedMentions.length > 0) {
          await createMentionNotifications(ctx, {
            module: "tareas",
            proyecto: task.proyecto,
            organization_id: task.organization_id,
            sourceEntityId: String(task._id),
            sourceCommentId: String(commentId),
            targetTitle: task.titulo,
            actor: user,
            text: comment,
            mentions: resolvedMentions,
            createdAt: now,
          });
        }

        const followerIds = taskFollowerIds(task);
        const followerUsers = (await Promise.all(followerIds.map((id) => ctx.db.get(id))))
          .filter((candidate) => candidate !== null);
        const followerMentionIds = followerUsers
          .filter((candidate) => candidate._id !== user._id && hasMention(comment, candidate))
          .map((candidate) => candidate._id);
        const explicitMentionIds = resolvedMentions
          .map((mention) => mention.user_id)
          .filter((id) => id !== user._id);
        const mentionedIds = Array.from(new Set([...followerMentionIds, ...explicitMentionIds]));
        if (mentionedIds.length > 0) {
          await scheduleTaskEmail(ctx, {
            taskId: task._id,
            type: "mentioned",
            actorId: user._id,
            recipientIds: mentionedIds,
            detail: comment,
            occurredAt: now,
            operationKey: `mention:${task._id}:${commentId}`,
          });
        }
        const mentionedSet = new Set(mentionedIds);
        const commentRecipients = followerIds.filter((id) => id !== user._id && !mentionedSet.has(id));
        if (commentRecipients.length > 0) {
          await scheduleTaskEmail(ctx, {
            taskId: task._id,
            type: "comment_added",
            actorId: user._id,
            recipientIds: commentRecipients,
            detail: comment,
            occurredAt: now,
            operationKey: `comment:${task._id}:${commentId}`,
          });
        }

        return commentId;
      },
    );
  },
});

export const editComment = mutation({
  args: {
    id: v.id("tarea_comments"),
    tarea_id: v.id("tareas"),
    comment: v.string(),
    expectedRevision: v.number(),
    operationId: v.string(),
    mentions: v.optional(v.array(mentionInputValidator)),
  },
  handler: async (ctx, args) => {
    const { user, task } = await ensureTaskCommentAccess(ctx, args.tarea_id);
    const text = commentText(args.comment);
    const hasMentionsArg = args.mentions !== undefined;
    let resolvedMentions: ResolvedMention[] = [];
    if (hasMentionsArg && args.mentions && args.mentions.length > 0) {
      const mentionableUsers = task.proyecto
        ? await getMentionableProjectUsers(ctx, task.proyecto)
        : task.organization_id
          ? await getMentionableOrganizationUsers(ctx, task.organization_id)
          : [];
      resolvedMentions = resolveMentionsFromUsers(
        mentionableUsers,
        args.comment,
        text,
        args.mentions,
        (msg) => commentError("INVALID", msg),
      );
    }

    const fingerprint =
      hasMentionsArg && resolvedMentions.length > 0
        ? JSON.stringify([
            "task-edit",
            args.tarea_id,
            args.id,
            args.expectedRevision,
            text,
            resolvedMentions,
          ])
        : JSON.stringify([
            "task-edit",
            args.tarea_id,
            args.id,
            args.expectedRevision,
            text,
          ]);

    return commentOperation(
      ctx,
      user._id,
      { proyecto: task.proyecto, organizationId: task.organization_id },
      args.operationId,
      fingerprint,
      async () => {
        const existing = await ctx.db.get(args.id);
        if (!existing) {
          commentError("DELETED", "El comentario ya fue eliminado.");
        }
        if (existing.tarea_id !== task._id) {
          commentError("DESTINATION", "El comentario pertenece a otra tarea.");
        }
        if (user.role !== "admin" && existing.user_id !== user._id) {
          commentError(
            "FORBIDDEN",
            "Solo el autor o un administrador puede editar este comentario.",
          );
        }
        assertCommentRevision(existing.revision, args.expectedRevision);
        const mentionsChanged =
          hasMentionsArg &&
          !mentionsEqual(existing.mentioned_users, resolvedMentions);
        if (existing.comment !== text || mentionsChanged) {
          const now = Date.now();
          const nextRevision = (existing.revision ?? 1) + 1;
          const followerIds = taskFollowerIds(task);
          const followerUsers = (
            await Promise.all(followerIds.map((fid) => ctx.db.get(fid)))
          ).filter((candidate): candidate is Doc<"users"> => candidate !== null);
          const previousMentionedSet = new Set(
            [
              ...followerUsers
                .filter(
                  (candidate) =>
                    candidate._id !== user._id &&
                    hasMention(existing.comment, candidate),
                )
                .map((candidate) => candidate._id),
              ...(existing.mentioned_user_ids ?? []).filter(
                (id) => id !== user._id,
              ),
            ].map(String),
          );

          const patch: {
            comment: string;
            revision: number;
            updated_at: number;
            mentioned_user_ids?: Id<"users">[];
            mentioned_users?: ResolvedMention[];
          } = {
            comment: text,
            revision: nextRevision,
            updated_at: now,
          };
          if (hasMentionsArg) {
            patch.mentioned_user_ids =
              resolvedMentions.length > 0
                ? resolvedMentions.map((m) => m.user_id)
                : undefined;
            patch.mentioned_users =
              resolvedMentions.length > 0 ? resolvedMentions : undefined;
          }
          await ctx.db.patch(args.id, patch);
          if (existing.comment !== text) {
            await insertHistory(ctx, {
              task,
              action: "comment_edited",
              field_changed: "comment",
              old_value: existing.comment,
              new_value: text,
              source_comment_id: existing._id,
              user,
            });
          }

          const nextExplicitMentions = hasMentionsArg
            ? resolvedMentions.map((m) => m.user_id)
            : (existing.mentioned_user_ids ?? []);

          if (
            resolvedMentions.length > 0 ||
            (existing.mentioned_user_ids?.length ?? 0) > 0
          ) {
            await syncMentionNotificationsOnEdit(ctx, {
              module: "tareas",
              proyecto: task.proyecto,
              organization_id: task.organization_id,
              sourceEntityId: String(task._id),
              sourceCommentId: String(existing._id),
              targetTitle: task.titulo,
              actor: user,
              text,
              mentions: hasMentionsArg
                ? resolvedMentions
                : (existing.mentioned_users ?? []).map((m) => ({
                    user_id: m.user_id,
                  })),
              updatedAt: now,
            });
          }

          const newlyMentionedIds = Array.from(
            new Set([
              ...followerUsers
                .filter(
                  (candidate) =>
                    candidate._id !== user._id && hasMention(text, candidate),
                )
                .map((candidate) => candidate._id),
              ...nextExplicitMentions.filter((id) => id !== user._id),
            ]),
          ).filter((id) => !previousMentionedSet.has(String(id)));

          if (newlyMentionedIds.length > 0) {
            await scheduleTaskEmail(ctx, {
              taskId: task._id,
              type: "mentioned",
              actorId: user._id,
              recipientIds: newlyMentionedIds,
              detail: text,
              occurredAt: now,
              operationKey: `mention-edit:${task._id}:${existing._id}:r${nextRevision}`,
            });
          }
        }
        return args.id;
      },
    );
  },
});

export const removeComment = mutation({
  args: {
    id: v.id("tarea_comments"),
    tarea_id: v.id("tareas"),
    expectedRevision: v.number(),
    operationId: v.string(),
  },
  handler: async (ctx, args) => {
    const { user, task } = await ensureTaskCommentAccess(ctx, args.tarea_id);
    return commentOperation(
      ctx,
      user._id,
      { proyecto: task.proyecto, organizationId: task.organization_id },
      args.operationId,
      JSON.stringify([
        "task-delete",
        args.tarea_id,
        args.id,
        args.expectedRevision,
      ]),
      async () => {
        const comment = await ctx.db.get(args.id);
        if (!comment) {
          commentError("DELETED", "El comentario ya fue eliminado.");
        }
        if (comment.tarea_id !== task._id) {
          commentError("DESTINATION", "El comentario pertenece a otra tarea.");
        }
        if (user.role !== "admin" && comment.user_id !== user._id) {
          commentError(
            "FORBIDDEN",
            "Solo el autor o un administrador puede eliminar este comentario.",
          );
        }
        assertCommentRevision(comment.revision, args.expectedRevision);
        await removeMentionNotificationsByComment(ctx, "tareas", String(args.id));
        await ctx.db.delete(args.id);
        await insertHistory(ctx, {
          task,
          action: "comment_deleted",
          field_changed: "comment",
          old_value: comment.comment,
          user,
        });
        return args.id;
      },
    );
  },
});

export const remove = mutation({
  args: {
    id: v.id("tareas"),
  },
  handler: async (ctx, args) => {
    const task = await ctx.db.get(args.id);
    if (!task) {
      throw new Error("Task not found");
    }

    const user = await ensureTaskAccess(ctx, task);
    if (!canManageTask(user, task)) {
      throw new Error("Unauthorized: Only admins or creators can delete tasks");
    }

    await deleteTaskTree(ctx, args.id);
    return { success: true };
  },
});

function mexicoCityWeekStart(timestamp: number) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(timestamp));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const localDate = new Date(`${values.year}-${values.month}-${values.day}T12:00:00.000Z`);
  const daysSinceMonday = (localDate.getUTCDay() + 6) % 7;
  localDate.setUTCDate(localDate.getUTCDate() - daysSinceMonday);
  return localDate.toISOString().slice(0, 10);
}

function weeklyMinuteTitle(weekStart: string) {
  const date = new Date(`${weekStart}T12:00:00.000Z`);
  const day = date.getUTCDate();
  const month = new Intl.DateTimeFormat("es-MX", { month: "long", timeZone: "UTC" }).format(date);
  return `Minuta Semana ${day} ${month.charAt(0).toUpperCase()}${month.slice(1)}`;
}

export const backfillLegacyTasksPage = internalMutation({
  args: {
    cursor: v.optional(v.union(v.string(), v.null())),
    batchSize: v.optional(v.number()),
    autoContinue: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const numItems = Math.min(Math.max(args.batchSize ?? 100, 1), 250);
    const page = await ctx.db
      .query("tareas")
      .paginate({ cursor: args.cursor ?? null, numItems });

    const incomplete = page.page.filter(
      (task) => !task.organization_id || !task.tipo || !task.origen,
    );
    const missingOrgProjectIds = Array.from(
      new Set(
        incomplete
          .filter((task) => !task.organization_id && task.proyecto)
          .map((task) => task.proyecto!),
      ),
    );
    const projects = await mapReadBatches(
      missingOrgProjectIds,
      (id): Promise<Doc<"desarrollos"> | null> => ctx.db.get(id),
    );
    const projectById = new Map(
      projects.flatMap((p) => (p ? [[String(p._id), p] as const] : [])),
    );

    await mapReadBatches(incomplete, (task) => {
      const project = task.proyecto ? projectById.get(String(task.proyecto)) : undefined;
      return ctx.db.patch(task._id, {
        organization_id: task.organization_id || project?.organization_id,
        tipo: task.tipo || (/^minuta\b/i.test(task.titulo) && !task.parent_task ? "minuta" : "tarea"),
        origen: task.origen || "usuario",
      });
    });

    if (!page.isDone && (args.autoContinue ?? true)) {
      await ctx.scheduler.runAfter(0, convexInternal.tareas.backfillLegacyTasksPage, {
        cursor: page.continueCursor,
        batchSize: numItems,
        autoContinue: true,
      });
    }

    return {
      processed: page.page.length,
      updated: incomplete.length,
      isDone: page.isDone,
      continueCursor: page.continueCursor,
    };
  },
});

export const generateWeeklyMinutes = internalMutation({
  args: { timestamp: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const now = args.timestamp ?? Date.now();
    const weekStart = mexicoCityWeekStart(now);

    const projects = await ctx.db.query("desarrollos").collect();
    const organizationIds = Array.from(new Set(
      projects
        .filter((project) => project.status !== "Cancelado")
        .map((project) => project.organization_id)
        .filter((id): id is string => Boolean(id))
    ));

    const existingMinutes = await mapReadBatches(
      organizationIds,
      (organizationId) =>
        ctx.db
          .query("tareas")
          .withIndex("by_organization_week_tipo", (q) =>
            q.eq("organization_id", organizationId).eq("week_start", weekStart).eq("tipo", "minuta")
          )
          .first(),
    );

    const missingOrganizationIds = organizationIds.filter((_, index) => !existingMinutes[index]);
    await mapReadBatches(missingOrganizationIds, (organizationId) =>
      ctx.db.insert("tareas", {
        organization_id: organizationId,
        tipo: "minuta",
        origen: "sistema",
        week_start: weekStart,
        position: now,
        titulo: weeklyMinuteTitle(weekStart),
        asignados: [],
        partidas: [],
        created_by_name: "Sistema",
        status: "Pendiente",
        prioridad: "Media",
        categoria: "General",
        created_at: now,
      }),
    );

    return { created: missingOrganizationIds.length, weekStart };
  },
});
