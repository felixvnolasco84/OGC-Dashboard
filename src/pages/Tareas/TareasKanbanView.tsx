import { useMemo, useState } from "react";
import { CalendarClock, CheckCircle2, FolderKanban, Loader2 } from "lucide-react";
import type { Id } from "../../../convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatDate as formatSharedDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Task, TaskLabelOption } from "./tareasTypes";

function isTaskOverdue(task: Task): boolean {
  if (!task.fecha_limite || task.status === "Completada" || task.status === "Cancelada") {
    return false;
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(task.fecha_limite.trim());
  if (!match) return false;
  const due = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return due.getTime() < today.getTime();
}

function formatDueDate(date?: string): string | null {
  if (!date) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  if (!match) return date;
  return formatSharedDate(new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])), {
    fallback: date,
  });
}

export function TareasKanbanView({
  tasks,
  allTasks,
  statusLabels,
  canChangeStatus,
  updatingStatusId,
  onStatusChange,
  onOpenTask,
}: {
  tasks: Task[];
  allTasks: Task[];
  statusLabels: TaskLabelOption[];
  canChangeStatus: (task: Task) => boolean;
  updatingStatusId: string | null;
  onStatusChange: (task: Task, status: string) => void;
  onOpenTask: (taskId: Id<"tareas">) => void;
}) {
  const [draggedTaskId, setDraggedTaskId] = useState<Id<"tareas"> | null>(null);
  const [dragOverStatus, setDragOverStatus] = useState<string | null>(null);

  const subtaskStatsByParent = useMemo(() => {
    const map = new Map<string, { total: number; done: number }>();
    for (const task of allTasks) {
      if (!task.parent_task) continue;
      const current = map.get(task.parent_task) ?? { total: 0, done: 0 };
      current.total += 1;
      if (task.status === "Completada") current.done += 1;
      map.set(task.parent_task, current);
    }
    return map;
  }, [allTasks]);

  const visibleTasks = useMemo(() => {
    const filteredIds = new Set(tasks.map((task) => task._id));
    return tasks.filter((task) => !task.parent_task || !filteredIds.has(task.parent_task));
  }, [tasks]);

  const columns = useMemo(() => {
    const known = new Set(statusLabels.map((item) => item.label));
    const extra: TaskLabelOption[] = [];
    for (const task of visibleTasks) {
      if (!known.has(task.status)) {
        known.add(task.status);
        extra.push({
          id: task.status,
          label: task.status,
          color: "hsl(var(--subtle-foreground))",
        });
      }
    }
    return [...statusLabels, ...extra];
  }, [statusLabels, visibleTasks]);

  const tasksByStatus = useMemo(() => {
    const grouped = new Map<string, Task[]>();
    for (const column of columns) {
      grouped.set(column.label, []);
    }
    for (const task of visibleTasks) {
      const bucket = grouped.get(task.status) ?? [];
      bucket.push(task);
      grouped.set(task.status, bucket);
    }
    return grouped;
  }, [columns, visibleTasks]);

  if (visibleTasks.length === 0) {
    return (
      <div className="border border-border bg-card px-6 py-12 text-center text-sm text-muted-foreground">
        No hay tareas que coincidan con los filtros actuales.
      </div>
    );
  }

  return (
    <div className="min-w-0 max-w-full overflow-x-auto pb-2">
      <div className="grid auto-cols-[minmax(272px,1fr)] grid-flow-col gap-4">
        {columns.map((column) => {
          const columnTasks = tasksByStatus.get(column.label) ?? [];
          const isDropTarget = dragOverStatus === column.label;

          return (
            <section
              key={column.id}
              aria-label={`Columna ${column.label}`}
              onDragOver={(event) => {
                if (!draggedTaskId) return;
                event.preventDefault();
                if (dragOverStatus !== column.label) {
                  setDragOverStatus(column.label);
                }
              }}
              onDragLeave={() => {
                if (dragOverStatus === column.label) {
                  setDragOverStatus(null);
                }
              }}
              onDrop={(event) => {
                event.preventDefault();
                const droppedId = draggedTaskId;
                setDragOverStatus(null);
                setDraggedTaskId(null);
                if (!droppedId) return;
                const task = visibleTasks.find((item) => item._id === droppedId);
                if (!task || task.status === column.label || !canChangeStatus(task)) return;
                onStatusChange(task, column.label);
              }}
              className={cn(
                "flex min-h-[24rem] min-w-0 flex-col border border-border bg-background transition-colors",
                isDropTarget && "border-ring bg-muted/60",
              )}
            >
              <header className="flex items-center justify-between gap-2 border-b border-border bg-card px-3 py-3">
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: column.color }}
                    aria-hidden="true"
                  />
                  <h2 className="truncate text-sm font-medium text-foreground">
                    {column.label}
                  </h2>
                </div>
                <Badge variant="secondary" className="rounded-none bg-muted text-xs font-normal">
                  {columnTasks.length}
                </Badge>
              </header>

              <div className="flex flex-1 flex-col gap-2.5 p-3">
                {columnTasks.length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    Sin tareas
                  </p>
                ) : (
                  columnTasks.map((task) => {
                    const editableStatus = canChangeStatus(task);
                    const overdue = isTaskOverdue(task);
                    const dueLabel = formatDueDate(task.fecha_limite);
                    const subtaskStats = subtaskStatsByParent.get(task._id);
                    const isUpdating = updatingStatusId === task._id;

                    return (
                      <article
                        key={task._id}
                        draggable={editableStatus}
                        onDragStart={() => {
                          if (editableStatus) setDraggedTaskId(task._id);
                        }}
                        onDragEnd={() => {
                          setDraggedTaskId(null);
                          setDragOverStatus(null);
                        }}
                        className={cn(
                          "space-y-2.5 border border-border bg-card p-3 transition-colors hover:border-border-strong",
                          editableStatus && "cursor-grab active:cursor-grabbing",
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            data-viewer-readonly-allow="true"
                            onClick={() => onOpenTask(task._id)}
                            className="min-w-0 flex-1 text-left text-sm font-medium text-foreground hover:underline [overflow-wrap:anywhere]"
                          >
                            {task.titulo}
                          </button>
                          <Badge variant="outline" className="shrink-0 rounded-none px-1.5 py-0.5 text-[11px] font-normal">
                            {task.prioridad}
                          </Badge>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                          <span className="inline-flex items-center gap-1 truncate">
                            <FolderKanban className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span className="truncate">{task.proyecto_nombre || "General"}</span>
                          </span>
                          {dueLabel && (
                            <span
                              className={cn(
                                "inline-flex items-center gap-1 whitespace-nowrap",
                                overdue && "font-medium text-danger",
                              )}
                            >
                              <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              {dueLabel}
                            </span>
                          )}
                          {subtaskStats && subtaskStats.total > 0 && (
                            <span className="inline-flex items-center gap-1 whitespace-nowrap">
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              {subtaskStats.done}/{subtaskStats.total}
                            </span>
                          )}
                        </div>

                        {task.assigned_users && task.assigned_users.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {task.assigned_users.slice(0, 3).map((person) => (
                              <span
                                key={person._id}
                                className="max-w-32 truncate border border-border bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground"
                              >
                                {person.name || person.email}
                              </span>
                            ))}
                            {task.assigned_users.length > 3 && (
                              <span className="px-1 text-[11px] text-muted-foreground">
                                +{task.assigned_users.length - 3}
                              </span>
                            )}
                          </div>
                        )}

                        {editableStatus && (
                          <div className="pt-1 border-t border-border">
                            <Select
                              value={task.status}
                              disabled={isUpdating}
                              onValueChange={(nextStatus) => {
                                if (nextStatus !== task.status) {
                                  onStatusChange(task, nextStatus);
                                }
                              }}
                            >
                              <SelectTrigger
                                aria-label={`Cambiar estado de ${task.titulo}`}
                                className="h-8 rounded-none border-border bg-background text-xs"
                              >
                                {isUpdating ? (
                                  <span className="inline-flex items-center gap-1.5">
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                    Actualizando...
                                  </span>
                                ) : (
                                  <SelectValue />
                                )}
                              </SelectTrigger>
                              <SelectContent>
                                {columns.map((statusOption) => (
                                  <SelectItem key={statusOption.id} value={statusOption.label}>
                                    {statusOption.label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        )}
                      </article>
                    );
                  })
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
