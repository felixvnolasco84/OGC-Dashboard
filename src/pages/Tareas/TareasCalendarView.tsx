import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Id } from "../../../convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Task } from "./tareasTypes";

const MONTH_NAMES = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
];
const WEEK_DAYS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

function normalizeTaskDueDate(fecha?: string): string | null {
  if (!fecha) return null;
  const trimmed = fecha.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const slashMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
  if (slashMatch) {
    const [, day, month, year] = slashMatch;
    return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  }
  return null;
}

function isTaskOverdue(task: Task, normalizedYmd: string): boolean {
  if (task.status === "Completada" || task.status === "Cancelada") return false;
  const [year, month, day] = normalizedYmd.split("-").map(Number);
  const due = new Date(year, month - 1, day);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return due.getTime() < today.getTime();
}

export function TareasCalendarView({
  tasks,
  onOpenTask,
}: {
  tasks: Task[];
  onOpenTask: (taskId: Id<"tareas">) => void;
}) {
  const [currentDate, setCurrentDate] = useState(() => new Date());
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const firstWeekday = new Date(year, month, 1).getDay();
  const days = Array.from(
    { length: new Date(year, month + 1, 0).getDate() },
    (_, index) => index + 1,
  );

  const { byDate, withoutDate } = useMemo(() => {
    const grouped: Record<string, Task[]> = {};
    const unscheduled: Task[] = [];
    for (const task of tasks) {
      const normalized = normalizeTaskDueDate(task.fecha_limite);
      if (!normalized) {
        unscheduled.push(task);
        continue;
      }
      (grouped[normalized] ??= []).push(task);
    }
    return { byDate: grouped, withoutDate: unscheduled };
  }, [tasks]);

  const dateKey = (day: number) =>
    `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

  const monthDaysWithTasks = days.filter((day) => byDate[dateKey(day)]?.length);

  return (
    <div className="space-y-6">
      <section
        data-viewer-readonly-allow="true"
        className="border border-border bg-card text-left"
      >
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-3">
          <h2 className="text-lg font-medium text-foreground">
            {MONTH_NAMES[month]} {year}
          </h2>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 rounded-none"
              onClick={() => setCurrentDate(new Date())}
            >
              Hoy
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-9 w-9 rounded-none"
              aria-label="Mes anterior"
              onClick={() => setCurrentDate(new Date(year, month - 1, 1))}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-9 w-9 rounded-none"
              aria-label="Mes siguiente"
              onClick={() => setCurrentDate(new Date(year, month + 1, 1))}
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-7">
          {WEEK_DAYS.map((day) => (
            <div
              key={day}
              className="border-b border-border bg-muted px-1 py-2 text-center text-xs font-medium text-muted-foreground"
            >
              {day}
            </div>
          ))}
          {Array.from({ length: firstWeekday }, (_, index) => (
            <div
              key={`empty-${index}`}
              aria-hidden="true"
              className="min-h-20 border-b border-r border-border bg-background sm:min-h-28"
            />
          ))}
          {days.map((day) => {
            const key = dateKey(day);
            const items = byDate[key] ?? [];
            return (
              <div
                key={day}
                className="min-h-20 border-b border-r border-border p-1.5 sm:min-h-28 sm:p-2 [&:nth-child(7n)]:border-r-0"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-foreground">{day}</span>
                  {items.length > 0 && (
                    <span className="text-[11px] text-muted-foreground sm:hidden">
                      {items.length}
                    </span>
                  )}
                </div>
                <div className="mt-1 hidden space-y-1 sm:block">
                  {items.slice(0, 3).map((task) => {
                    const overdue = isTaskOverdue(task, key);
                    const done = task.status === "Completada";
                    return (
                      <button
                        key={task._id}
                        type="button"
                        onClick={() => onOpenTask(task._id)}
                        title={`${task.titulo} · ${task.status}`}
                        className={cn(
                          "block w-full truncate border px-1.5 py-1 text-left text-xs transition-colors hover:bg-muted",
                          overdue
                            ? "border-danger-border bg-card text-danger"
                            : done
                              ? "border-border bg-muted/60 text-muted-foreground line-through"
                              : "border-border bg-background text-foreground",
                        )}
                      >
                        {task.titulo}
                      </button>
                    );
                  })}
                  {items.length > 3 && (
                    <p className="px-1 text-[11px] text-muted-foreground">
                      +{items.length - 3} más
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="space-y-3 border-t border-border px-4 py-4 sm:hidden">
          <h3 className="text-sm font-medium text-foreground">Tareas del mes</h3>
          {monthDaysWithTasks.length === 0 ? (
            <p className="text-sm text-muted-foreground">No hay tareas con fecha límite este mes.</p>
          ) : (
            monthDaysWithTasks.map((day) => {
              const key = dateKey(day);
              return (
                <div key={day} className="space-y-1.5">
                  <h4 className="text-xs font-medium text-muted-foreground">
                    {day} de {MONTH_NAMES[month].toLowerCase()}
                  </h4>
                  {byDate[key].map((task) => (
                    <button
                      key={task._id}
                      type="button"
                      onClick={() => onOpenTask(task._id)}
                      className="flex w-full items-center justify-between gap-2 border border-border bg-background px-3 py-2 text-left text-sm"
                    >
                      <span
                        className={cn(
                          "min-w-0 truncate",
                          task.status === "Completada" && "line-through text-muted-foreground",
                          isTaskOverdue(task, key) && "text-danger",
                        )}
                      >
                        {task.titulo}
                      </span>
                      <Badge variant="outline" className="shrink-0 rounded-none text-xs font-normal">
                        {task.status}
                      </Badge>
                    </button>
                  ))}
                </div>
              );
            })
          )}
        </div>
      </section>

      {withoutDate.length > 0 && (
        <section
          data-viewer-readonly-allow="true"
          className="border border-border bg-card p-4"
        >
          <h3 className="text-sm font-medium text-foreground">
            Sin fecha límite ({withoutDate.length})
          </h3>
          <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
            {withoutDate.map((task) => (
              <button
                key={task._id}
                type="button"
                onClick={() => onOpenTask(task._id)}
                className="flex items-center justify-between gap-2 border border-border bg-background px-3 py-2.5 text-left text-sm hover:bg-muted"
              >
                <span className="min-w-0 truncate text-foreground">
                  {task.titulo}
                </span>
                <Badge variant="outline" className="shrink-0 rounded-none text-xs font-normal">
                  {task.status}
                </Badge>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
