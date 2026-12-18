import { Fragment, memo, useMemo, useState, type KeyboardEvent, type MouseEvent } from "react";
import { Link } from "react-router";
import { ChevronDown, ChevronUp, ExternalLink, FileSpreadsheet, FileText, Loader2, MoreVertical } from "lucide-react";
import type { Id } from "../../../convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { appRoutes } from "@/lib/deepLinks";
import { formatCurrency } from "@/lib/money";
import { isRequisicionApproved } from "../../../convex/requisicionStateRules";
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
  getRequisicionMontoTotal,
  type ProyectoRequisicion,
} from "./requisicionesTypes";

export const RequisicionCard = memo(function RequisicionCard({
  req,
  isExpanded,
  unreadCount,
  pipelineBusy,
  canReview,
  canOpenContract,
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
  canOpenContract: boolean;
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
  const reqMontoTotal = useMemo(() => getRequisicionMontoTotal(req), [req]);
  const isEstimacion = req.tipo === "estimacion" && Boolean(req.estimacion);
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
          {isEstimacion && req.estimacion ? (
            <div className="mt-1 flex flex-wrap items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
              <Badge variant="outline" className="w-fit rounded-none capitalize">
                {req.estimacion.tipo}
              </Badge>
              {req.contrato && (canOpenContract ? (
                <Link
                  to={appRoutes.contrato(req.proyecto, req.contrato._id)}
                  data-viewer-readonly-allow="true"
                  className="inline-flex items-center gap-1 border border-border bg-muted/40 px-2 py-0.5 text-2xs font-medium text-foreground hover:bg-muted"
                >
                  {req.contrato.numero_contrato || "Contrato"}
                  <ExternalLink className="h-3 w-3" />
                </Link>
              ) : <Badge variant="outline">{req.contrato.numero_contrato || "Contrato"}</Badge>)}
              {req.estimacion.excede_contrato && (
                <Badge variant="outline" className="rounded-none border-danger-border bg-danger-muted text-danger text-2xs">
                  Excede contrato
                </Badge>
              )}
            </div>
          ) : (
            <Badge variant="outline" className="w-fit mt-1">
              {materialsBadgeText}
            </Badge>
          )}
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
          {isEstimacion && req.estimacion ? (
            req.estimacion.periodo_inicio && req.estimacion.periodo_fin ? (
              <>
                <span className="text-sm">
                  {req.estimacion.periodo_inicio} – {req.estimacion.periodo_fin}
                </span>
                <span className="text-xs text-muted-foreground">Período</span>
              </>
            ) : (
              <>
                <span className="text-sm capitalize">{req.estimacion.tipo}</span>
                <span className="text-xs text-muted-foreground">Tipo de estimación</span>
              </>
            )
          ) : req.fecha_entrega ? (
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
          <span className="text-xs text-muted-foreground">
            {isEstimacion ? "Neto a pagar" : "Monto Total"}
          </span>
          <span className="text-foreground tabular-nums">
            $
            {reqMontoTotal.toLocaleString("es-MX", {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </span>
          {isEstimacion && req.estimacion && (
            <span className="text-2xs text-muted-foreground tabular-nums">
              Importe {formatCurrency(req.estimacion.importe_bruto_sin_iva)}
            </span>
          )}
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
          {isEstimacion && req.estimacion ? (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              {/* Desglose */}
              <div className="space-y-1.5 border border-border bg-muted/20 p-3 text-xs">
                <p className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                  Desglose
                </p>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Importe</span>
                  <span className="tabular-nums font-medium">
                    {formatCurrency(req.estimacion.importe_bruto_sin_iva)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">
                    Amort. ({req.estimacion.amortizacion_porcentaje}%)
                  </span>
                  <span className="tabular-nums">
                    −{formatCurrency(req.estimacion.amortizacion_monto)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">
                    Fondo garantía ({req.estimacion.fondo_garantia_porcentaje}%)
                  </span>
                  <span className="tabular-nums">
                    −{formatCurrency(req.estimacion.fondo_garantia_monto)}
                  </span>
                </div>
                {(req.estimacion.devolucion_fg_monto ?? 0) > 0 && (
                  <div className="flex justify-between text-success">
                    <span>Devolución FG</span>
                    <span className="tabular-nums">
                      +{formatCurrency(req.estimacion.devolucion_fg_monto!)}
                    </span>
                  </div>
                )}
                {req.estimacion.deductivas_monto > 0 && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Deductivas</span>
                    <span className="tabular-nums">
                      −{formatCurrency(req.estimacion.deductivas_monto)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between border-t border-border pt-1">
                  <span className="text-muted-foreground">
                    IVA {req.estimacion.iva_porcentaje}%
                  </span>
                  <span className="tabular-nums">
                    {formatCurrency(req.estimacion.iva_monto)}
                  </span>
                </div>
                {(req.estimacion.retencion_iva_monto ?? 0) > 0 && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Ret. IVA</span>
                    <span className="tabular-nums">
                      −{formatCurrency(req.estimacion.retencion_iva_monto!)}
                    </span>
                  </div>
                )}
                {(req.estimacion.retencion_isr_monto ?? 0) > 0 && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Ret. ISR</span>
                    <span className="tabular-nums">
                      −{formatCurrency(req.estimacion.retencion_isr_monto!)}
                    </span>
                  </div>
                )}
              </div>

              {/* Soporte y Factura */}
              <div className="space-y-1.5 border border-border bg-muted/20 p-3 text-xs">
                <p className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                  Soporte y Factura
                </p>
                {req.documentos.length === 0 ? (
                  <p className="text-muted-foreground">Sin archivos adjuntos</p>
                ) : (
                  <div className="space-y-1">
                    {req.documentos.map((doc) => (
                      <a
                        key={doc._id}
                        href={doc.url || "#"}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1.5 text-foreground hover:underline"
                      >
                        {doc.categoria === "estimacion_excel" ? (
                          <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-success" />
                        ) : (
                          <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                        )}
                        <span className="truncate">{doc.nombre}</span>
                      </a>
                    ))}
                  </div>
                )}
                <div className="border-t border-border pt-1.5 text-2xs text-muted-foreground">
                  {req.pagos_vinculados && req.pagos_vinculados.length > 0 ? (
                    <p className="text-foreground">
                      Pagado: {formatCurrency(req.pagado_estimacion ?? 0)} ·{" "}
                      {req.tiene_factura ? "Factura adjunta ✓" : "Sin factura"}
                    </p>
                  ) : (
                    <p>Factura y comprobante se ligan al registrar pago.</p>
                  )}
                </div>
              </div>

              {/* Contrato */}
              <div className="space-y-1.5 border border-border bg-muted/20 p-3 text-xs">
                <p className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                  Contrato vinculado
                </p>
                <p className="font-medium text-foreground">
                  {req.contrato?.nombre || "—"}
                </p>
                <p className="text-muted-foreground">
                  {req.contrato?.numero_contrato || ""} ·{" "}
                  {req.partida?.nombre || req.contrato?.partida_nombre || ""}
                </p>
                {req.contrato && canOpenContract && (
                  <Button asChild variant="outline" size="sm" className="mt-1 h-8 rounded-none text-xs">
                    <Link
                      to={appRoutes.contrato(req.proyecto, req.contrato._id)}
                      data-viewer-readonly-allow="true"
                    >
                      <ExternalLink className="mr-1 h-3 w-3" />
                      Abrir ficha del contrato
                    </Link>
                  </Button>
                )}
              </div>

              {/* Acciones rápidas */}
              <div className="flex flex-col justify-center gap-2 border border-border bg-muted/20 p-3 text-xs">
                {canReview &&
                  req.status !== "Cancelado" &&
                  req.status_revision === "Pendiente de revisión" &&
                  actionHandlers.onOpenEstimacionReview && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => actionHandlers.onOpenEstimacionReview!(req._id, "review")}
                      className="h-9 rounded-none text-xs"
                    >
                      Revisar / Autorizar
                    </Button>
                  )}
                {canReview &&
                  isRequisicionApproved(req) &&
                  req.status !== "Pagado" &&
                  req.status !== "Cancelado" &&
                  req.estimacion.neto_a_pagar > 0 &&
                  actionHandlers.onOpenEstimacionPayment && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => actionHandlers.onOpenEstimacionPayment!(req._id)}
                      className="h-9 rounded-none text-xs"
                    >
                      Registrar pago
                    </Button>
                  )}
                {canReview &&
                  isRequisicionApproved(req) &&
                  req.status !== "Pagado" &&
                  req.status !== "Cancelado" &&
                  (req.pagado_estimacion ?? 0) === 0 &&
                  ["avance", "finiquito"].includes(req.estimacion.tipo) &&
                  actionHandlers.onOpenEstimacionReview && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        actionHandlers.onOpenEstimacionReview!(req._id, "adjust_amortizacion")
                      }
                      className="h-9 rounded-none text-xs"
                    >
                      Ajustar % amortización
                    </Button>
                  )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-viewer-readonly-allow="true"
                  onClick={() => onOpenDetails(req._id)}
                  className="h-9 rounded-none text-xs"
                >
                  Ver detalle completo
                </Button>
              </div>
            </div>
          ) : (
            <RequisicionItems
              items={req.items ?? []}
              canReview={canReview}
              editedQuantities={editedQuantities}
              reviewingItemId={reviewingItemId}
              onQuantityChange={onQuantityChange}
              onApprove={onApproveItem}
              onReject={onRejectItem}
            />
          )}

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
