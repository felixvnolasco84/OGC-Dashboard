import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Id } from "../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { RFI_STATUS, type RfiDisplayStatus } from "./rfiUi";
import type { ProjectRfiRow } from "./RfiCompactTableView";

const MONTH_NAMES = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
];
const WEEK_DAYS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

export function RfiCalendarView({
  rfis,
  onOpenRfi,
}: {
  rfis: ProjectRfiRow[];
  onOpenRfi: (id: Id<"rfis">) => void;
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
    const grouped: Record<string, ProjectRfiRow[]> = {};
    const unscheduled: ProjectRfiRow[] = [];
    for (const rfi of rfis) {
      if (!rfi.due_date || !/^\d{4}-\d{2}-\d{2}$/.test(rfi.due_date)) {
        unscheduled.push(rfi);
        continue;
      }
      (grouped[rfi.due_date] ??= []).push(rfi);
    }
    return { byDate: grouped, withoutDate: unscheduled };
  }, [rfis]);

  const dateKey = (day: number) =>
    `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

  const monthDaysWithRfis = days.filter((day) => byDate[dateKey(day)]?.length);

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
            const items = byDate[dateKey(day)] ?? [];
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
                  {items.slice(0, 3).map((rfi) => {
                    const displayStatus = rfi.derived_status as RfiDisplayStatus;
                    const isOverdue = displayStatus === "overdue";
                    const isClosed = rfi.status === "closed";
                    return (
                      <button
                        key={rfi._id}
                        type="button"
                        onClick={() => onOpenRfi(rfi._id)}
                        title={`${rfi.code} · ${rfi.subject}`}
                        className={cn(
                          "block w-full truncate border px-1.5 py-1 text-left text-xs transition-colors hover:bg-muted",
                          isOverdue
                            ? "border-danger-border bg-card text-danger"
                            : isClosed
                              ? "border-border bg-muted/60 text-muted-foreground"
                              : "border-border bg-background text-foreground",
                        )}
                      >
                        <span className="font-medium">{rfi.code}</span> {rfi.subject}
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
          <h3 className="text-sm font-medium text-foreground">Vencimientos del mes</h3>
          {monthDaysWithRfis.length === 0 ? (
            <p className="text-sm text-muted-foreground">No hay RFIs con vencimiento este mes.</p>
          ) : (
            monthDaysWithRfis.map((day) => (
              <div key={day} className="space-y-1.5">
                <h4 className="text-xs font-medium text-muted-foreground">
                  {day} de {MONTH_NAMES[month].toLowerCase()}
                </h4>
                {byDate[dateKey(day)].map((rfi) => {
                  const status = RFI_STATUS[rfi.derived_status as RfiDisplayStatus] || RFI_STATUS.open;
                  return (
                    <button
                      key={rfi._id}
                      type="button"
                      onClick={() => onOpenRfi(rfi._id)}
                      className="flex w-full items-center justify-between gap-2 border border-border bg-background px-3 py-2 text-left text-sm"
                    >
                      <span className="min-w-0 truncate">
                        <span className="font-medium">{rfi.code}</span> · {rfi.subject}
                      </span>
                      <span className={cn("shrink-0 border px-2 py-0.5 text-xs", status.className)}>
                        {status.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      </section>

      {withoutDate.length > 0 && (
        <section
          data-viewer-readonly-allow="true"
          className="border border-border bg-card p-4"
        >
          <h3 className="text-sm font-medium text-foreground">
            Sin fecha de vencimiento ({withoutDate.length})
          </h3>
          <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
            {withoutDate.map((rfi) => {
              const status = RFI_STATUS[rfi.derived_status as RfiDisplayStatus] || RFI_STATUS.open;
              return (
                <button
                  key={rfi._id}
                  type="button"
                  onClick={() => onOpenRfi(rfi._id)}
                  className="flex items-center justify-between gap-2 border border-border bg-background px-3 py-2.5 text-left text-sm hover:bg-muted"
                >
                  <span className="min-w-0 truncate">
                    <span className="font-medium text-foreground">{rfi.code}</span>{" "}
                    <span className="text-muted-foreground">{rfi.subject}</span>
                  </span>
                  <span className={cn("shrink-0 border px-2 py-0.5 text-xs", status.className)}>
                    {status.label}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
