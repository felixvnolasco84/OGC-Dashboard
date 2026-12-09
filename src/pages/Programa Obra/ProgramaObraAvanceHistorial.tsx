import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { History } from "lucide-react";
import { EntityHistoryTimeline } from "@/components/history/EntityHistoryTimeline";
import type { TimelineHistoryItem } from "@/components/history/historyTypes";
import { type ProgramaItem } from "./programa-obra-types";

type HistorialEntry = {
  _id: string;
  detalle_id: string;
  old_value?: number;
  new_value: number;
  changed_by_name?: string;
  created_at: number;
  execution_date?: string;
  actual_start?: string;
  old_actual_start?: string;
  actual_finish?: string;
  old_actual_finish?: string;
  old_progress_as_of?: string;
  reason?: string;
};

type Props = {
  item: ProgramaItem;
  historial: HistorialEntry[];
  onClose: () => void;
};

const formatPercent = (value: number | undefined) => {
  if (value == null) return "Sin avance";
  return `${Math.round(value * 100) / 100}%`;
};

export default function ProgramaObraAvanceHistorial({ item, historial, onClose }: Props) {
  const detalleId = item.detalleSchedule?._id;
  const itemHistorial = historial
    .filter((entry) => entry.detalle_id === detalleId)
    .sort((a, b) => b.created_at - a.created_at);

  const items: TimelineHistoryItem[] = itemHistorial.map((entry) => {
    const changes = [
      {
        field: "avance",
        fieldLabel: "Porcentaje de avance",
        oldValue: formatPercent(entry.old_value),
        newValue: formatPercent(entry.new_value),
      },
      {
        field: "actual_start",
        fieldLabel: "Inicio real",
        oldValue: entry.old_actual_start ?? "Sin fecha",
        newValue: entry.actual_start ?? "Sin fecha registrada",
      },
      {
        field: "progress_as_of",
        fieldLabel: "Avance al día",
        oldValue: entry.old_progress_as_of ?? "Sin fecha",
        newValue: entry.execution_date ?? "Desconocida",
      },
      ...(entry.actual_finish || entry.old_actual_finish
        ? [
            {
              field: "actual_finish",
              fieldLabel: "Terminación real",
              oldValue: entry.old_actual_finish ?? "Sin fecha",
              newValue: entry.actual_finish ?? "Sin fecha",
            },
          ]
        : []),
    ];

    return {
      id: entry._id,
      action: "progress",
      actionLabel: "Avance registrado",
      tone: "info",
      icon: History,
      title: `Avance ${formatPercent(entry.old_value)} → ${formatPercent(entry.new_value)}`,
      actorName: entry.changed_by_name ?? "Usuario no identificado",
      timestamp: entry.created_at,
      reason: entry.reason,
      changes,
    };
  });

  return (
    <Sheet open onOpenChange={onClose}>
      <SheetContent className="w-[520px] sm:max-w-[520px] overflow-y-auto">
        <SheetHeader>
          <SheetTitle className="text-left flex items-center gap-2">
            <History className="h-4 w-4" aria-hidden="true" />
            Historial de avance
          </SheetTitle>
          <SheetDescription className="text-left">
            {item.parentPartidaNombre ? `${item.parentPartidaNombre} / ` : ""}
            {item.partida}
          </SheetDescription>
        </SheetHeader>

        <div className="mt-6">
          <EntityHistoryTimeline
            items={items}
            compact
            emptyMessage="No hay modificaciones registradas para este avance."
          />
        </div>
      </SheetContent>
    </Sheet>
  );
}
