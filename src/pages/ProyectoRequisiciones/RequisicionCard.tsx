import { Fragment, memo, useMemo, useState, type KeyboardEvent, type MouseEvent } from "react";
import { ChevronDown, ChevronUp, Loader2, MoreVertical } from "lucide-react";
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
import { cn } from "@/lib/utils";
import {
  buildRequisicionActionGroups,
  type RequisicionActionHandlers,
} from "./requisicionActions";
import RequisicionItems from "./RequisicionItems";
import {
  formatDate,
  getApprovedItemsCount,
  getPipelineStages,
  getRequisicionCategoryLabel,
  type ProyectoRequisicion,
} from "./requisicionesTypes";

export const RequisicionCard = memo(function RequisicionCard({
  req,
  isExpanded,
  unreadCount,
  pipelineBusy,
  canReview,
  editedQuantities,
  reviewingItemId,
  actionHandlers,
  onToggleCard,
  onOpenDetails,
  onOpenContextMenu,
  onOpenKeyboardContextMenu,
  onQuantityChange,
  onApproveItem,
  onRejectItem,
}: {
  req: ProyectoRequisicion;
  isExpanded: boolean;
  unreadCount: number;
  pipelineBusy: boolean;
  canReview: boolean;
  editedQuantities: Record<string, number>;
  reviewingItemId: string | null;
  actionHandlers: RequisicionActionHandlers;
  onToggleCard: (id: string) => void;
  onOpenDetails: (id: Id<"requisiciones">) => void;
  onOpenContextMenu: (
    event: MouseEvent<HTMLDivElement>,
    id: Id<"requisiciones">,
  ) => void;
  onOpenKeyboardContextMenu: (
    event: KeyboardEvent<HTMLDivElement>,
    id: Id<"requisiciones">,
  ) => void;
  onQuantityChange: (itemId: string, qty: number) => void;
  onApproveItem: (itemId: Id<"requisicion_items">, cantidad?: number) => void;
  onRejectItem: (itemId: Id<"requisicion_items">) => void;
}) {
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const itemCounts = useMemo(() => getApprovedItemsCount(req), [req]);
  const reqMontoTotal = useMemo(
    () => req.items?.reduce((sum, item) => sum + (item.monto || 0), 0) || 0,
    [req.items],
  );
  const categoryLabel = useMemo(() => getRequisicionCategoryLabel(req), [req]);
  const isPartial = req.status_revision === "Parcialmente Aprobada";
  const materialsBadgeText = isPartial
    ? `${itemCounts.approved} de ${itemCounts.total} materiales`
    : `${itemCounts.total} materiales`;
  const pipelineStages = useMemo(() => getPipelineStages(req), [req]);

  const actionGroups = useMemo(
    () => (dropdownOpen ? buildRequisicionActionGroups(req, actionHandlers) : []),
    [actionHandlers, dropdownOpen, req],
  );

  return (
    <div
      className="min-w-0 border border-border"
      data-requisicion-id={req._id}
      onContextMenu={(event) => onOpenContextMenu(event, req._id)}
      onKeyDown={(event) => onOpenKeyboardContextMenu(event, req._id)}
    >
      <div
        className="relative grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-4 p-3 cursor-pointer hover:bg-muted/50 transition-colors border-b md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] md:p-4 2xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1.3fr)_minmax(0,.7fr)_minmax(0,.9fr)_minmax(0,1.2fr)_auto] 2xl:gap-4 2xl:py-6"
        onClick={() => onToggleCard(req._id)}
      >
        <div className="order-1 col-span-2 flex min-w-0 flex-col items-start gap-3 md:flex-row md:items-center 2xl:col-span-1">
          <div className="h-10 w-10 rounded-full bg-disabled flex items-center justify-center text-sm text-muted-foreground flex-shrink-0">
            {req.solicitante_nombre?.charAt(0).toUpperCase() || "?"}
          </div>
          <div className="flex min-w-0 flex-col [overflow-wrap:anywhere]">
            <span className="text-sm text-muted-foreground">
              {req.solicitante_nombre || "-"}
            </span>
            <span className="text-xs text-muted-foreground">
              Solicitado el {formatDate(req.fecha_solicitud)}
            </span>
          </div>
        </div>

        <div className="order-3 col-span-2 flex min-w-0 flex-col md:col-span-3 2xl:order-2 2xl:col-span-1">
          <button
            type="button"
            data-requisicion-title
            data-viewer-readonly-allow="true"
            className="min-h-11 w-full text-left text-sm uppercase [overflow-wrap:anywhere] hover:underline focus-visible:outline focus-visible:outline-2"
            aria-label={`Ver detalles de ${categoryLabel}`}
            onClick={(event) => {
              event.stopPropagation();
              onOpenDetails(req._id);
            }}
          >
            {categoryLabel}
          </button>
          <Badge variant="outline" className="w-fit mt-1">
            {materialsBadgeText}
          </Badge>
          {unreadCount > 0 && (
            <Badge className="mt-1 w-fit bg-info text-on-color">
              {unreadCount} sin leer
            </Badge>
          )}
          {req.pago_obra?.estado === "pendiente" && (
            <Badge
              variant="outline"
              className="mt-1 max-w-full w-fit whitespace-normal text-left border-warning-border bg-warning-muted text-warning [overflow-wrap:anywhere]"
            >
              Pago en obra pendiente · $
              {req.pago_obra.importe.toLocaleString("es-MX")}
            </Badge>
          )}
        </div>

        <div className="order-4 flex min-w-0 flex-col items-start [overflow-wrap:anywhere] md:col-span-1 2xl:order-3">
          {req.fecha_entrega ? (
            <>
              <span className="text-sm">{req.fecha_entrega}</span>
              <span className="text-xs text-muted-foreground">
                Fecha de entrega
              </span>
            </>
          ) : (
            <span className="text-xs">Sin fecha de entrega</span>
          )}
        </div>

        <div className="order-5 flex min-w-0 flex-col items-end text-right [overflow-wrap:anywhere] md:col-span-2 2xl:order-4 2xl:col-span-1">
          <span className="text-xs text-muted-foreground">Monto Total</span>
          <span className="text-foreground">
            $
            {reqMontoTotal.toLocaleString("es-MX", {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </span>
        </div>

        <div
          className="order-6 col-span-2 min-w-0 cursor-default md:col-span-3 2xl:order-5 2xl:col-span-1"
          onClick={(e) => e.stopPropagation()}
        >
          <ul
            data-requisicion-progress
            aria-label={`Avance de requisición de ${req.solicitante_nombre || "solicitante"}`}
            aria-busy={pipelineBusy}
            className="grid grid-cols-3 gap-1"
          >
            {pipelineStages.map((stage) => (
              <li
                key={stage.key}
                className={cn(
                  "flex min-h-11 min-w-0 flex-col items-center gap-2 py-1 text-center text-xs",
                  stage.complete ? "text-foreground" : "text-muted-foreground",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex h-4 w-4 shrink-0 items-center justify-center rounded-full border bg-card",
                    stage.complete
                      ? "border-success bg-success"
                      : "border-border-strong",
                  )}
                />
                <span>{stage.label}</span>
              </li>
            ))}
          </ul>
        </div>

        <div
          className="absolute right-3 top-3 order-2 flex items-center justify-end gap-1 md:static md:self-start 2xl:order-6 2xl:self-center"
          onClick={(e) => e.stopPropagation()}
        >
          <DropdownMenu open={dropdownOpen} onOpenChange={setDropdownOpen}>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="h-11 w-11 p-0 hover:bg-muted"
                aria-label={`Acciones de requisición de ${req.solicitante_nombre || "solicitante"}: ${categoryLabel}`}
                title="Acciones de requisición"
              >
                <MoreVertical className="h-4 w-4 text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              aria-label={`Acciones de requisición de ${req.solicitante_nombre || "solicitante"}: ${categoryLabel}`}
              className="max-w-[calc(100vw-2rem)] border-border p-1 [&_[role=menuitem]]:min-h-11"
            >
              {actionGroups.map((group, groupIndex) => {
                const items = group.actions.map((action) => {
                  const Icon = action.busy ? Loader2 : action.icon;
                  return (
                    <DropdownMenuItem
                      key={action.label}
                      disabled={action.disabled}
                      className={cn(
                        "gap-2 focus:bg-muted focus:text-foreground",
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
                        <DropdownMenuSubTrigger className="gap-2 focus:bg-muted data-[state=open]:bg-muted">
                          <group.icon className="h-4 w-4" />
                          {group.label}
                        </DropdownMenuSubTrigger>
                        <DropdownMenuSubContent className="w-56 max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto border-border p-1 [&_[role=menuitem]]:min-h-11">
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
          <button
            onClick={() => onToggleCard(req._id)}
            data-viewer-readonly-allow="true"
            className="flex h-11 w-11 items-center justify-center hover:bg-muted rounded transition-colors"
            aria-label={isExpanded ? "Contraer requisición" : "Expandir requisición"}
            title={isExpanded ? "Contraer requisición" : "Expandir requisición"}
            aria-expanded={isExpanded}
            aria-controls={`requisicion-items-${req._id}`}
          >
            {isExpanded ? (
              <ChevronUp className="h-4 w-4 text-muted-foreground" />
            ) : (
              <ChevronDown className="h-4 w-4 text-muted-foreground" />
            )}
          </button>
        </div>
      </div>

      {isExpanded && (
        <div
          id={`requisicion-items-${req._id}`}
          className="min-w-0 px-3 pb-4 pt-4 md:px-4 md:pb-6 md:pt-6"
        >
          <RequisicionItems
            items={req.items ?? []}
            canReview={canReview}
            editedQuantities={editedQuantities}
            reviewingItemId={reviewingItemId}
            onQuantityChange={onQuantityChange}
            onApprove={onApproveItem}
            onReject={onRejectItem}
          />

          <div className="mt-4 border-l-2 border-border pl-3 [overflow-wrap:anywhere] md:ml-4 md:pl-4 xl:ml-12">
            <p className="text-xs text-muted-foreground mb-1">Nota General:</p>
            <p className="text-sm text-muted-foreground">
              {req.descripcion || (
                <span className="text-muted-foreground italic">Sin notas</span>
              )}
            </p>
          </div>
        </div>
      )}
    </div>
  );
});
