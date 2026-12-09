import type { FunctionReturnType } from "convex/server";
import { ArrowRight, FileText } from "lucide-react";
import type { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { Table } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import {
  formatRfiCompactDate,
  formatRfiDueDistance,
  formatRfiRequestedDate,
  RFI_STATUS,
  type RfiDisplayStatus,
} from "./rfiUi";

export type ProjectRfiRow = FunctionReturnType<typeof api.rfis.listByProject>[number];

export const RFI_EXTRA_COLUMNS = [
  { id: "solicita", label: "Solicita" },
  { id: "responsable", label: "Responsable" },
  { id: "partida", label: "Partida / Referencia" },
  { id: "impacto", label: "Impacto" },
  { id: "adjunto", label: "Adjunto" },
  { id: "creado", label: "Solicitado" },
] as const;

export type RfiExtraColumnId = (typeof RFI_EXTRA_COLUMNS)[number]["id"];

function formatImpactSummary(rfi: ProjectRfiRow) {
  const parts: string[] = [];
  if (rfi.cost_impact === "yes") parts.push("Costo");
  if (rfi.schedule_impact === "yes") parts.push("Programa");
  return parts.length > 0 ? parts.join(" · ") : "—";
}

export function RfiCompactTableView({
  rfis,
  projectName,
  usersById,
  partidasById,
  isColumnVisible,
  onOpenRfi,
}: {
  rfis: ProjectRfiRow[];
  projectName: string;
  usersById: ReadonlyMap<string, { _id: Id<"users">; name: string }>;
  partidasById: ReadonlyMap<string, { _id: Id<"partidas">; nombre: string }>;
  isColumnVisible: (id: RfiExtraColumnId) => boolean;
  onOpenRfi: (id: Id<"rfis">) => void;
}) {
  return (
    <div className="min-w-0 max-w-full overflow-x-auto border border-border bg-card">
      <Table mobileSummary={[]} className="w-full min-w-[46rem]">
        <thead className="border-b border-border bg-card">
          <tr>
            <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground border-r border-border">
              RFI
            </th>
            {isColumnVisible("solicita") && (
              <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground border-r border-border">
                Solicita
              </th>
            )}
            {isColumnVisible("responsable") && (
              <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground border-r border-border">
                Responsable
              </th>
            )}
            {isColumnVisible("partida") && (
              <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground border-r border-border">
                Referencia
              </th>
            )}
            {isColumnVisible("impacto") && (
              <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground border-r border-border">
                Impacto
              </th>
            )}
            {isColumnVisible("adjunto") && (
              <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground border-r border-border">
                Adjunto
              </th>
            )}
            {isColumnVisible("creado") && (
              <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground border-r border-border">
                Solicitado
              </th>
            )}
            <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground border-r border-border">
              Vencimiento
            </th>
            <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground border-r border-border">
              Status
            </th>
            <th className="w-10 px-3 py-3" />
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rfis.map((rfi) => {
            const displayStatus = rfi.derived_status as RfiDisplayStatus;
            const status = RFI_STATUS[displayStatus] || RFI_STATUS.open;
            const creatorName = rfi.creator
              ? usersById.get(rfi.creator._id)?.name ?? rfi.creator.name
              : "Usuario sin nombre";
            const managerName = rfi.manager
              ? usersById.get(rfi.manager._id)?.name ?? rfi.manager.name
              : "";
            const assigneeNames = rfi.assignees.map(
              (person) => usersById.get(person._id)?.name ?? person.name,
            );
            const responsibleLabel =
              Array.from(new Set([managerName, ...assigneeNames].filter(Boolean))).join(", ") ||
              "Sin responsable";
            const referencedPartida = rfi.partida_id
              ? partidasById.get(String(rfi.partida_id))
              : undefined;
            const reference =
              [referencedPartida?.nombre, rfi.familia, rfi.sub_partida].filter(Boolean).join(" · ") ||
              projectName;

            return (
              <tr key={rfi._id} className="group hover:bg-background transition-colors">
                <td className="px-4 py-3 border-r border-border">
                  <button
                    type="button"
                    data-viewer-readonly-allow="true"
                    onClick={() => onOpenRfi(rfi._id)}
                    className="block w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="block text-xs text-muted-foreground">{rfi.code}</span>
                    <span className="mt-0.5 block text-sm font-medium text-foreground group-hover:underline">
                      {rfi.subject}
                    </span>
                  </button>
                </td>
                {isColumnVisible("solicita") && (
                  <td className="px-4 py-3 text-sm text-muted-foreground border-r border-border">
                    {creatorName}
                  </td>
                )}
                {isColumnVisible("responsable") && (
                  <td className="px-4 py-3 text-sm text-foreground border-r border-border max-w-56 truncate">
                    {responsibleLabel}
                  </td>
                )}
                {isColumnVisible("partida") && (
                  <td className="px-4 py-3 text-xs text-muted-foreground border-r border-border max-w-56 truncate">
                    {reference}
                  </td>
                )}
                {isColumnVisible("impacto") && (
                  <td className="px-4 py-3 text-xs text-foreground border-r border-border whitespace-nowrap">
                    {formatImpactSummary(rfi)}
                  </td>
                )}
                {isColumnVisible("adjunto") && (
                  <td className="px-4 py-3 text-xs text-muted-foreground border-r border-border">
                    {rfi.first_attachment ? (
                      <span className="inline-flex items-center gap-1.5 max-w-44 truncate text-foreground">
                        <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <span className="truncate">{rfi.first_attachment.nombre}</span>
                        {rfi.attachment_count > 1 && <span>+{rfi.attachment_count - 1}</span>}
                      </span>
                    ) : (
                      "—"
                    )}
                  </td>
                )}
                {isColumnVisible("creado") && (
                  <td className="px-4 py-3 text-xs text-muted-foreground border-r border-border whitespace-nowrap">
                    {formatRfiRequestedDate(rfi.created_at)}
                  </td>
                )}
                <td className="px-4 py-3 border-r border-border whitespace-nowrap">
                  <span
                    className={cn(
                      "block text-sm",
                      displayStatus === "overdue" ? "text-danger font-medium" : "text-foreground",
                    )}
                  >
                    {formatRfiCompactDate(rfi.due_date)}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {formatRfiDueDistance(rfi.due_date)}
                  </span>
                </td>
                <td className="px-4 py-3 border-r border-border whitespace-nowrap">
                  <span
                    className={cn(
                      "inline-flex items-center border px-2.5 py-1 text-xs",
                      status.className,
                    )}
                  >
                    {status.label}
                  </span>
                </td>
                <td className="px-3 py-3 text-right">
                  <button
                    type="button"
                    data-viewer-readonly-allow="true"
                    aria-label={`Abrir RFI ${rfi.code}`}
                    onClick={() => onOpenRfi(rfi._id)}
                    className="inline-flex h-8 w-8 items-center justify-center text-muted-foreground hover:text-foreground"
                  >
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </Table>
    </div>
  );
}
