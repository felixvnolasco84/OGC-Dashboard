import { Fragment, useMemo, useState, type KeyboardEvent, type MouseEvent } from "react";
import { Loader2, MoreVertical } from "lucide-react";
import type { Id } from "../../../convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Table } from "@/components/ui/table";
import { formatCurrency } from "@/lib/money";
import { cn } from "@/lib/utils";
import {
  buildRequisicionActionGroups,
  type RequisicionActionHandlers,
} from "./requisicionActions";
import {
  formatDate,
  getApprovedItemsCount,
  getRequisicionCategoryLabel,
  getRequisicionMontoTotal,
  type PendingStatusChange,
  type ProyectoRequisicion,
} from "./requisicionesTypes";

export const REQUISICION_EXTRA_COLUMNS = [
  { id: "proveedor", label: "Proveedor" },
  { id: "tipo", label: "Tipo" },
  { id: "solicitante", label: "Solicitante" },
  { id: "items", label: "Materiales" },
  { id: "entrega", label: "Entrega" },
  { id: "monto", label: "Monto" },
] as const;

export type RequisicionExtraColumnId = (typeof REQUISICION_EXTRA_COLUMNS)[number]["id"];

function CompactRowActions({
  req,
  pipelineBusy,
  actionHandlers,
}: {
  req: ProyectoRequisicion;
  pipelineBusy: boolean;
  actionHandlers: RequisicionActionHandlers;
}) {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const actionGroups = useMemo(
    () => (dropdownOpen ? buildRequisicionActionGroups(req, actionHandlers) : []),
    [actionHandlers, dropdownOpen, req],
  );

  return (
    <DropdownMenu open={dropdownOpen} onOpenChange={setDropdownOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          data-viewer-readonly-allow="true"
          aria-label="Acciones de requisición"
          className="h-9 w-9 rounded-none"
        >
          {pipelineBusy ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <MoreVertical className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-60 max-w-[calc(100vw-2rem)] rounded-none border-border bg-card p-1 [&_[role=menuitem]]:min-h-10"
      >
        {actionGroups.map((group, groupIndex) => {
          const items = group.actions.map((action) => {
            const Icon = action.icon;
            return (
              <DropdownMenuItem
                key={action.label}
                disabled={action.disabled}
                className={cn(
                  "gap-2 rounded-none focus:bg-muted focus:text-foreground",
                  action.destructive &&
                    "text-destructive focus:bg-danger-muted focus:text-destructive",
                )}
                onSelect={action.onSelect}
              >
                <Icon
                  className={cn(
                    "h-4 w-4",
                    action.busy && "animate-spin",
                    action.complete && "text-success",
                  )}
                />
                {action.label}
                {action.complete && (
                  <span className="ml-auto h-2 w-2 rounded-full bg-success" />
                )}
              </DropdownMenuItem>
            );
          });
          return (
            <Fragment key={group.label}>
              {groupIndex === 0 && (
                <DropdownMenuLabel className="px-2 py-1.5 text-xs font-normal uppercase tracking-wide text-muted-foreground">
                  Acciones
                </DropdownMenuLabel>
              )}
              {(groupIndex === 1 || group.label === "Eliminar") && (
                <DropdownMenuSeparator className="bg-muted" />
              )}
              {group.icon ? (
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger className="gap-2 rounded-none focus:bg-muted data-[state=open]:bg-muted">
                    <group.icon className="h-4 w-4" />
                    {group.label}
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="w-56 max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto rounded-none border-border p-1 [&_[role=menuitem]]:min-h-10">
                    {items}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              ) : (
                items
              )}
            </Fragment>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function RequisicionesCompactTable({
  isLoading,
  requisiciones,
  unreadRequisiciones,
  isSubmittingStatusHistory,
  pendingStatusChange,
  actionHandlers,
  isColumnVisible,
  onOpenDetails,
  onOpenContextMenu,
  onOpenKeyboardContextMenu,
}: {
  isLoading: boolean;
  requisiciones: ProyectoRequisicion[];
  unreadRequisiciones?: Record<string, number>;
  isSubmittingStatusHistory: boolean;
  pendingStatusChange: PendingStatusChange | null;
  actionHandlers: RequisicionActionHandlers;
  isColumnVisible: (id: RequisicionExtraColumnId) => boolean;
  onOpenDetails: (id: Id<"requisiciones">) => void;
  onOpenContextMenu: (
    event: MouseEvent<HTMLTableRowElement>,
    id: Id<"requisiciones">,
  ) => void;
  onOpenKeyboardContextMenu: (
    event: KeyboardEvent<HTMLTableRowElement>,
    id: Id<"requisiciones">,
  ) => void;
}) {
  return (
    <div className="min-w-0 px-4 md:px-6 xl:px-12 pb-8">
      {isLoading ? (
        <div className="py-12 text-center text-muted-foreground">
          Cargando requisiciones...
        </div>
      ) : requisiciones.length === 0 ? (
        <div className="py-12 text-center text-muted-foreground">
          No se encontraron requisiciones
        </div>
      ) : (
        <div className="min-w-0 max-w-full overflow-x-auto border border-border bg-card">
          <Table mobileSummary={[]} className="w-full min-w-[44rem]">
            <thead className="border-b border-border bg-card">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground border-r border-border">
                  Fecha
                </th>
                <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground border-r border-border">
                  Requisición
                </th>
                {isColumnVisible("solicitante") && (
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground border-r border-border">
                    Solicitante
                  </th>
                )}
                {isColumnVisible("proveedor") && (
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground border-r border-border">
                    Proveedor
                  </th>
                )}
                {isColumnVisible("tipo") && (
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground border-r border-border">
                    Tipo
                  </th>
                )}
                {isColumnVisible("items") && (
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground border-r border-border">
                    Materiales
                  </th>
                )}
                <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground border-r border-border">
                  Estado
                </th>
                {isColumnVisible("entrega") && (
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground border-r border-border">
                    Entrega
                  </th>
                )}
                {isColumnVisible("monto") && (
                  <th className="px-4 py-3 text-right text-xs font-medium uppercase tracking-wide text-muted-foreground border-r border-border">
                    Monto
                  </th>
                )}
                <th className="w-12 px-3 py-3 text-right text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {requisiciones.map((req) => {
                const categoryLabel = getRequisicionCategoryLabel(req);
                const itemCounts = getApprovedItemsCount(req);
                const reqMontoTotal = getRequisicionMontoTotal(req);
                const unreadCount = unreadRequisiciones?.[req._id] ?? 0;
                const pipelineBusy =
                  isSubmittingStatusHistory &&
                  pendingStatusChange?.requisicionId === req._id;

                return (
                  <tr
                    key={req._id}
                    data-requisicion-id={req._id}
                    onContextMenu={(event) => onOpenContextMenu(event, req._id)}
                    onKeyDown={(event) => onOpenKeyboardContextMenu(event, req._id)}
                    className="hover:bg-background transition-colors"
                  >
                    <td className="px-4 py-3 text-xs text-muted-foreground border-r border-border whitespace-nowrap">
                      {formatDate(req.fecha_solicitud)}
                    </td>
                    <td className="px-4 py-3 border-r border-border">
                      <button
                        type="button"
                        data-requisicion-title
                        data-viewer-readonly-allow="true"
                        aria-label={`Ver detalles de ${categoryLabel}`}
                        onClick={() => onOpenDetails(req._id)}
                        className="text-left text-sm font-medium uppercase text-foreground hover:underline [overflow-wrap:anywhere]"
                      >
                        {categoryLabel}
                      </button>
                      {req.descripcion && (
                        <p className="mt-0.5 max-w-xs truncate text-xs text-muted-foreground">
                          {req.descripcion}
                        </p>
                      )}
                      {unreadCount > 0 && (
                        <Badge variant="secondary" className="mt-1 rounded-none px-1.5 py-0 text-[11px]">
                          {unreadCount} sin leer
                        </Badge>
                      )}
                    </td>
                    {isColumnVisible("solicitante") && (
                      <td className="px-4 py-3 text-sm text-foreground border-r border-border">
                        {req.solicitante_nombre || "—"}
                      </td>
                    )}
                    {isColumnVisible("proveedor") && (
                      <td className="px-4 py-3 text-sm text-foreground border-r border-border max-w-48 truncate">
                        {req.proveedor?.razon_social || "Sin proveedor"}
                      </td>
                    )}
                    {isColumnVisible("tipo") && (
                      <td className="px-4 py-3 text-xs uppercase text-muted-foreground border-r border-border whitespace-nowrap">
                        {req.tipo}
                      </td>
                    )}
                    {isColumnVisible("items") && (
                      <td className="px-4 py-3 text-xs text-foreground border-r border-border whitespace-nowrap">
                        {req.tipo === "estimacion"
                          ? req.estimacion?.tipo ?? "estimación"
                          : req.status_revision === "Parcialmente Aprobada"
                            ? `${itemCounts.approved}/${itemCounts.total}`
                            : itemCounts.total}
                      </td>
                    )}
                    <td className="px-4 py-3 border-r border-border whitespace-nowrap">
                      <div className="flex flex-col gap-1">
                        <Badge variant="outline" className="w-fit rounded-none text-xs font-normal">
                          {req.status || "En proceso"}
                        </Badge>
                        {req.status_revision && (
                          <span className="text-[11px] text-muted-foreground">
                            {req.status_revision}
                          </span>
                        )}
                      </div>
                    </td>
                    {isColumnVisible("entrega") && (
                      <td className="px-4 py-3 text-xs text-muted-foreground border-r border-border whitespace-nowrap">
                        {req.status_entrega || "Pendiente"}
                      </td>
                    )}
                    {isColumnVisible("monto") && (
                      <td className="px-4 py-3 text-right text-sm font-semibold text-foreground border-r border-border whitespace-nowrap tabular-nums">
                        {formatCurrency(reqMontoTotal)}
                      </td>
                    )}
                    <td className="px-3 py-3 text-right">
                      <CompactRowActions
                        req={req}
                        pipelineBusy={pipelineBusy}
                        actionHandlers={actionHandlers}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </div>
      )}
    </div>
  );
}
