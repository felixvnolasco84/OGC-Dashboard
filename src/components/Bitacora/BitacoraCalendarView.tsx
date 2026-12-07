import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Eye, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { BitacoraEntryView } from "@/lib/bitacora-offline/types";
import styles from "./BitacoraCalendarView.module.css";

interface Props {
  proyectoId: string;
  logEntries: BitacoraEntryView[];
  canCreate: boolean;
  onOpenModal: (data: {
    proyectoId: string;
    mode: "create" | "edit" | "view";
    logEntry?: BitacoraEntryView;
    fecha?: string;
  }) => void;
}

const monthNames = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const weekDays = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

export default function BitacoraCalendarView({ proyectoId, logEntries, canCreate, onOpenModal }: Props) {
  const [currentDate, setCurrentDate] = useState(new Date());
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const firstWeekday = new Date(year, month, 1).getDay();
  const days = Array.from({ length: new Date(year, month + 1, 0).getDate() }, (_, index) => index + 1);
  const byDate = useMemo(() => logEntries.reduce<Record<string, BitacoraEntryView[]>>((result, entry) => {
    (result[entry.fecha] ??= []).push(entry);
    return result;
  }, {}), [logEntries]);

  const dateKey = (day: number) => `${String(day).padStart(2, "0")}/${String(month + 1).padStart(2, "0")}/${year}`;
  const reportDays = days.filter((day) => byDate[dateKey(day)]?.length);
  const openEntry = (entry: BitacoraEntryView) => onOpenModal({ proyectoId, mode: "view", logEntry: entry });

  return (
    <section className={`${styles.calendar} border border-border bg-card text-left`}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border px-3 py-2 sm:px-5">
        <h2 className="text-lg font-semibold leading-snug text-foreground">{monthNames[month]} {year}</h2>
        <div className="flex items-center gap-1">
          <Button type="button" variant="outline" size="segment" onClick={() => setCurrentDate(new Date())}>Hoy</Button>
          <Button type="button" variant="ghost" size="actionIcon" aria-label="Mes anterior" onClick={() => setCurrentDate(new Date(year, month - 1, 1))}><ChevronLeft /></Button>
          <Button type="button" variant="ghost" size="actionIcon" aria-label="Mes siguiente" onClick={() => setCurrentDate(new Date(year, month + 1, 1))}><ChevronRight /></Button>
        </div>
      </div>
      <div className="grid grid-cols-7">
        {weekDays.map((day) => <div key={day} className="border-b border-border bg-muted px-0.5 py-2 text-center text-xs font-medium text-muted-foreground">{day}</div>)}
        {Array.from({ length: firstWeekday }, (_, index) => (
          <div key={index} aria-hidden="true" className={`${styles.dayCell} border-b border-r border-border bg-background`} />
        ))}
        {days.map((day) => {
          const entries = byDate[dateKey(day)] ?? [];
          return <div key={day} className={`${styles.dayCell} relative border-b border-r border-border [&:nth-child(7n)]:border-r-0`}>
            {canCreate ? (
              <Button
                type="button"
                aria-label={`Agregar reporte para el ${day} de ${monthNames[month]} de ${year}`}
                variant="calendarDay"
                size="bare"
                fullWidth
                onClick={() => onOpenModal({ proyectoId, mode: "create", fecha: dateKey(day) })}
              >
                <span>{day}</span><Plus aria-hidden="true" className="!size-3 text-muted-foreground" />
              </Button>
            ) : <div className={`${styles.dayNumber} text-xs font-medium text-foreground`}>{day}</div>}
            {!!entries.length && <span aria-hidden="true" className={`${styles.dayMarker} pointer-events-none absolute bottom-1 left-1/2 size-1 -translate-x-1/2 rounded-full bg-foreground`} />}
            <div className={`${styles.dayEntries} mt-1 space-y-1`}>
              {entries.slice(0, 3).map((entry) => (
                <Button
                  key={entry.client_id}
                  type="button"
                  variant="calendarEntry"
                  size="calendarEntry"
                  onClick={() => openEntry(entry)}
                >
                  <Eye aria-hidden="true" className="!size-3" /><span className="min-w-0 [overflow-wrap:anywhere]">{entry.categoria}</span>
                </Button>
              ))}
            </div>
          </div>;
        })}
      </div>
      <div className={`${styles.monthEntries} space-y-3 px-3 py-4 sm:px-5`}>
        <h3 className="text-sm font-semibold text-foreground">Reportes del mes</h3>
        {!reportDays.length && <p className="text-sm text-muted-foreground">Aún no hay reportes este mes.</p>}
        {reportDays.map((day) => (
          <div key={day} className="space-y-1.5">
            <h4 className="text-sm text-muted-foreground">{day} de {monthNames[month].toLowerCase()}</h4>
            {byDate[dateKey(day)].map((entry) => (
              <Button
                key={entry.client_id}
                type="button"
                variant="calendarEntry"
                size="choice"
                onClick={() => openEntry(entry)}
              >
                <Eye aria-hidden="true" /><span className="min-w-0 [overflow-wrap:anywhere]">{entry.categoria}</span>
              </Button>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
