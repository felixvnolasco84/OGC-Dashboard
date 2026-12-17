import { type MutableRefObject, type RefObject } from "react";
import {
  ArrowDown,
  ArrowUp,
  Clock,
  Filter,
  LayoutGrid,
  Mail,
  MoreHorizontal,
  Plus,
  Search,
  Table2,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ActiveFilterChips, type ActiveFilterChip } from "@/components/Tables/ActiveFilterChips";
import { TableColumnPicker } from "@/components/Tables/TableColumnPicker";
import { ViewModeToggle } from "@/components/Tables/ViewModeToggle";
import {
  REQUISICION_EXTRA_COLUMNS,
  type RequisicionExtraColumnId,
} from "./RequisicionesCompactTable";
import type { RequisicionClaseKey, RequisicionTabKey } from "./requisicionesTypes";

const VIEW_OPTIONS = [
  { id: "cards" as const, label: "Tarjetas", icon: LayoutGrid },
  { id: "table" as const, label: "Tabla", icon: Table2 },
];

export function RequisicionesHeader({
  projectName,
  userRole,
  canCreateRequisicion,
  headerMenuOpen,
  onHeaderMenuOpenChange,
  headerMenuTriggerRef,
  pendingHeaderAction,
  headerContext,
  unreadNotificationCount,
  totalCount,
  montoTotal,
  filteredCount,
  searchTerm,
  onSearchTermChange,
  hasActiveFilters,
  onClearFilters,
  showFilters,
  onToggleFilters,
  statusFilter,
  onStatusFilterChange,
  tipoFilter,
  onTipoFilterChange,
  proveedorFilter,
  onProveedorFilterChange,
  providerOptions,
  dateFrom,
  onDateFromChange,
  dateTo,
  onDateToChange,
  sortField,
  sortDirection,
  onToggleSort,
  viewMode,
  onViewModeChange,
  isColumnVisible,
  onToggleColumn,
  onResetColumns,
  hasColumnOverrides,
  activeFilterChips,
  activeClase,
  onActiveClaseChange,
  claseCounts,
  activeTab,
  onActiveTabChange,
  tabCounts,
  onCreateRequisicion,
  onOpenHistory,
  onOpenNotifications,
}: {
  projectName: string;
  userRole?: string;
  canCreateRequisicion: boolean;
  headerMenuOpen: boolean;
  onHeaderMenuOpenChange: (open: boolean) => void;
  headerMenuTriggerRef: RefObject<HTMLButtonElement>;
  pendingHeaderAction: MutableRefObject<{
    action: "history" | "notifications";
    context: string;
  } | null>;
  headerContext: string;
  unreadNotificationCount: number;
  totalCount: number;
  montoTotal: number;
  filteredCount: number;
  searchTerm: string;
  onSearchTermChange: (value: string) => void;
  hasActiveFilters: boolean;
  onClearFilters: () => void;
  showFilters: boolean;
  onToggleFilters: () => void;
  statusFilter: string;
  onStatusFilterChange: (value: string) => void;
  tipoFilter: string;
  onTipoFilterChange: (value: string) => void;
  proveedorFilter: string;
  onProveedorFilterChange: (value: string) => void;
  providerOptions: Array<{ id: string; label: string }>;
  dateFrom: string;
  onDateFromChange: (value: string) => void;
  dateTo: string;
  onDateToChange: (value: string) => void;
  sortField: "fecha_solicitud" | "tipo" | "monto";
  sortDirection: "asc" | "desc";
  onToggleSort: (field: "fecha_solicitud" | "tipo" | "monto") => void;
  viewMode: "cards" | "table";
  onViewModeChange: (view: "cards" | "table") => void;
  isColumnVisible: (id: RequisicionExtraColumnId) => boolean;
  onToggleColumn: (id: RequisicionExtraColumnId) => void;
  onResetColumns: () => void;
  hasColumnOverrides: boolean;
  activeFilterChips: ActiveFilterChip[];
  activeClase: RequisicionClaseKey;
  onActiveClaseChange: (clase: RequisicionClaseKey) => void;
  claseCounts: Record<RequisicionClaseKey, number>;
  activeTab: RequisicionTabKey;
  onActiveTabChange: (tab: RequisicionTabKey) => void;
  tabCounts: Record<RequisicionTabKey, number>;
  onCreateRequisicion: () => void;
  onOpenHistory: () => void;
  onOpenNotifications: () => void;
}) {
  return (
    <>
      <div className="flex min-w-0 flex-col gap-4 px-4 md:px-6 xl:px-12">
        <div className="mb-2 flex min-w-0 flex-col gap-4 2xl:flex-row 2xl:items-start 2xl:justify-between">
          <div>
            <p className="text-sm text-muted-foreground mb-1">Requisiciones</p>
            <h1 className="text-2xl text-foreground [overflow-wrap:anywhere]">
              {projectName}
            </h1>
          </div>
          <div className="flex min-w-0 flex-col gap-4 2xl:items-end">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              {canCreateRequisicion && (
                <Button type="button" onClick={onCreateRequisicion} size="action">
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Nueva requisición
                </Button>
              )}
              <div className="flex min-w-0 items-center gap-2">
                <DropdownMenu
                  open={headerMenuOpen}
                  onOpenChange={onHeaderMenuOpenChange}
                >
                  <DropdownMenuTrigger asChild>
                    <Button
                      ref={headerMenuTriggerRef}
                      type="button"
                      variant="outline"
                      size="actionIcon"
                      data-viewer-readonly-allow="true"
                      aria-label="Acciones de requisiciones"
                      aria-describedby={
                        unreadNotificationCount > 0
                          ? "requisiciones-unread-count"
                          : undefined
                      }
                    >
                      <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    className="w-56 max-w-[calc(100vw-2rem)] rounded-none"
                    onCloseAutoFocus={() => {
                      const pending = pendingHeaderAction.current;
                      pendingHeaderAction.current = null;
                      if (
                        !pending ||
                        pending.context !== headerContext ||
                        !headerMenuTriggerRef.current?.isConnected
                      ) {
                        return;
                      }
                      if (pending.action === "history") {
                        onOpenHistory();
                      } else if (userRole === "admin" || userRole === "finance") {
                        onOpenNotifications();
                      }
                    }}
                  >
                    <DropdownMenuGroup aria-label="Seguimiento">
                      <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
                        Seguimiento
                      </DropdownMenuLabel>
                      <DropdownMenuItem
                        className="min-h-11 rounded-none"
                        data-viewer-readonly-allow="true"
                        onSelect={() => {
                          pendingHeaderAction.current = {
                            action: "history",
                            context: headerContext,
                          };
                          onHeaderMenuOpenChange(false);
                        }}
                      >
                        <Clock aria-hidden="true" />
                        Historial
                      </DropdownMenuItem>
                      {(userRole === "admin" || userRole === "finance") && (
                        <DropdownMenuItem
                          className="min-h-11 rounded-none"
                          onSelect={() => {
                            pendingHeaderAction.current = {
                              action: "notifications",
                              context: headerContext,
                            };
                            onHeaderMenuOpenChange(false);
                          }}
                        >
                          <Mail aria-hidden="true" />
                          Notificaciones
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
                {unreadNotificationCount > 0 && (
                  <Badge
                    id="requisiciones-unread-count"
                    variant="secondary"
                    className="shrink-0"
                    role="status"
                  >
                    <span aria-hidden="true">
                      {unreadNotificationCount.toLocaleString("es-MX")}
                    </span>
                    <span className="sr-only">
                      {unreadNotificationCount}{" "}
                      {unreadNotificationCount === 1
                        ? "notificación de requisiciones sin leer"
                        : "notificaciones de requisiciones sin leer"}
                    </span>
                  </Badge>
                )}
              </div>
            </div>
            <dl className="flex min-w-0 flex-wrap gap-x-6 gap-y-2 text-sm">
              <div className="flex items-baseline gap-2">
                <dt className="text-muted-foreground">Total:</dt>
                <dd>{totalCount}</dd>
              </div>
              <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                <dt className="text-muted-foreground">Monto total:</dt>
                <dd className="[overflow-wrap:anywhere]">
                  $
                  {montoTotal.toLocaleString("es-MX", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </dd>
              </div>
            </dl>
          </div>
        </div>

        <div data-viewer-readonly-allow="true" className="mb-2 flex min-w-0 flex-col gap-2 lg:flex-row lg:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="absolute left-4 top-1/2 transform -translate-y-1/2 text-muted-foreground h-5 w-5" />
            <Input
              type="text"
              aria-label="Buscar requisiciones"
              placeholder="Buscar por solicitante, descripción, familia, material..."
              value={searchTerm}
              onChange={(e) => onSearchTermChange(e.target.value)}
              className="pl-12 pr-3 rounded-none border-border-strong h-12 text-base md:text-sm"
            />
          </div>
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
            {hasActiveFilters && (
              <Button
                variant="ghost"
                size="sm"
                onClick={onClearFilters}
                className="h-12 px-3 text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4 mr-1" />
                Limpiar
              </Button>
            )}
            <Button
              variant={showFilters ? "default" : "outline"}
              size="sm"
              onClick={onToggleFilters}
              className="h-12 rounded-none"
              aria-expanded={showFilters}
              aria-controls="requisicion-filters"
            >
              <Filter className="h-4 w-4 mr-1" />
              Filtros
            </Button>
            {viewMode === "table" && (
              <TableColumnPicker
                columns={REQUISICION_EXTRA_COLUMNS}
                isVisible={isColumnVisible}
                onToggle={onToggleColumn}
                onReset={onResetColumns}
                hasOverrides={hasColumnOverrides}
                className="h-12 text-sm"
              />
            )}
            <ViewModeToggle
              value={viewMode}
              onChange={onViewModeChange}
              options={VIEW_OPTIONS}
              ariaLabel="Vista de requisiciones"
            />
          </div>
        </div>

        <ActiveFilterChips chips={activeFilterChips} onClearAll={onClearFilters} className="mb-2" />

        {showFilters && (
          <div
            id="requisicion-filters"
            data-viewer-readonly-allow="true"
            className="mb-4 min-w-0 p-4 border border-border space-y-4"
          >
            <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <div className="space-y-2">
                <label htmlFor="req-status-filter" className="text-sm text-foreground">Estado</label>
                <Select value={statusFilter} onValueChange={onStatusFilterChange}>
                  <SelectTrigger id="req-status-filter" className="min-w-0 rounded-none h-11 [&>span]:truncate">
                    <SelectValue placeholder="Todos" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos</SelectItem>
                    <SelectItem value="En proceso">En proceso</SelectItem>
                    <SelectItem value="Cancelado">Cancelado</SelectItem>
                    <SelectItem value="Pagado">Pagado</SelectItem>
                    <SelectItem value="Recibido">Recibido</SelectItem>
                    <SelectItem value="Parcial">Parcial</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <label htmlFor="req-tipo-filter" className="text-sm text-foreground">Tipo</label>
                <Select value={tipoFilter} onValueChange={onTipoFilterChange}>
                  <SelectTrigger id="req-tipo-filter" className="min-w-0 rounded-none h-11 [&>span]:truncate">
                    <SelectValue placeholder="Todos" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos</SelectItem>
                    <SelectItem value="material">Material</SelectItem>
                    <SelectItem value="equipo">Equipo</SelectItem>
                    <SelectItem value="estimacion">Estimación</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <label htmlFor="req-provider-filter" className="text-sm text-foreground">Proveedor</label>
                <Select value={proveedorFilter} onValueChange={onProveedorFilterChange}>
                  <SelectTrigger id="req-provider-filter" className="min-w-0 rounded-none h-11 [&>span]:truncate">
                    <SelectValue placeholder="Todos" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos</SelectItem>
                    <SelectItem value="unassigned">Sin proveedor</SelectItem>
                    {providerOptions.map((provider) => (
                      <SelectItem key={provider.id} value={provider.id}>
                        {provider.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <label htmlFor="req-date-from" className="text-sm text-foreground">Desde</label>
                <Input
                  id="req-date-from"
                  type="date"
                  value={dateFrom}
                  onChange={(e) => onDateFromChange(e.target.value)}
                  className="h-11 min-w-0 rounded-none"
                />
              </div>

              <div className="space-y-2">
                <label htmlFor="req-date-to" className="text-sm text-foreground">Hasta</label>
                <Input
                  id="req-date-to"
                  type="date"
                  value={dateTo}
                  onChange={(e) => onDateToChange(e.target.value)}
                  className="h-11 min-w-0 rounded-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-border [&>button]:min-h-11">
              <span className="text-sm text-foreground">Ordenar por:</span>
              <Button
                variant={sortField === "fecha_solicitud" ? "default" : "outline"}
                size="sm"
                onClick={() => onToggleSort("fecha_solicitud")}
                className="rounded-none"
              >
                Fecha
                {sortField === "fecha_solicitud" &&
                  (sortDirection === "asc" ? (
                    <ArrowUp className="h-4 w-4 ml-1" />
                  ) : (
                    <ArrowDown className="h-4 w-4 ml-1" />
                  ))}
              </Button>
              <Button
                variant={sortField === "tipo" ? "default" : "outline"}
                size="sm"
                onClick={() => onToggleSort("tipo")}
                className="rounded-none"
              >
                Tipo
                {sortField === "tipo" &&
                  (sortDirection === "asc" ? (
                    <ArrowUp className="h-4 w-4 ml-1" />
                  ) : (
                    <ArrowDown className="h-4 w-4 ml-1" />
                  ))}
              </Button>
              <Button
                variant={sortField === "monto" ? "default" : "outline"}
                size="sm"
                onClick={() => onToggleSort("monto")}
                className="rounded-none"
              >
                Monto
                {sortField === "monto" &&
                  (sortDirection === "asc" ? (
                    <ArrowUp className="h-4 w-4 ml-1" />
                  ) : (
                    <ArrowDown className="h-4 w-4 ml-1" />
                  ))}
              </Button>
              <span className="w-full text-sm text-muted-foreground sm:ml-auto sm:w-auto">
                {filteredCount} de {totalCount} requisiciones
              </span>
            </div>
          </div>
        )}
      </div>

      <div className="min-w-0 px-4 md:px-6 xl:px-12 mb-4 space-y-2">
        <div
          role="group"
          aria-label="Filtrar por clase de requisición"
          className="flex min-w-0 flex-wrap items-center gap-1.5"
        >
          {(
            [
              ["todas", "Todas"],
              ["materiales", "Materiales"],
              ["estimaciones", "Estimaciones"],
            ] as const
          ).map(([key, label]) => (
            <Button
              key={key}
              type="button"
              variant={activeClase === key ? "default" : "outline"}
              size="sm"
              data-viewer-readonly-allow="true"
              onClick={() => onActiveClaseChange(key)}
              className="h-9 rounded-none gap-1.5 text-xs"
            >
              <span>{label}</span>
              <span className="tabular-nums opacity-80">{claseCounts[key]}</span>
            </Button>
          ))}
        </div>

        <Tabs
          value={activeTab}
          onValueChange={(value) => onActiveTabChange(value as RequisicionTabKey)}
        >
          <TabsList
            aria-label="Estado de las requisiciones"
            className="grid h-auto w-full grid-cols-2 flex-wrap justify-start overflow-visible rounded-none border-b border-border bg-transparent p-0 sm:flex"
          >
            {(
              [
                ["por_revisar", "Por revisar"],
                ["aprobadas", "Aprobadas"],
                ["pagadas", "Pagadas"],
                ["recibidas", "Recibidas"],
              ] as const
            ).map(([key, label]) => (
              <TabsTrigger
                key={key}
                value={key}
                data-viewer-readonly-allow="true"
                className="rounded-none border-b-2 border-transparent data-[state=active]:border-foreground data-[state=active]:bg-transparent data-[state=active]:shadow-none min-h-11 px-3 py-3 text-sm font-normal text-muted-foreground data-[state=active]:text-foreground gap-2 md:px-6"
              >
                {label}
                <Badge
                  variant="secondary"
                  className="rounded-full h-5 min-w-5 px-1.5 text-xs font-normal bg-muted"
                >
                  {tabCounts[key]}
                </Badge>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>
    </>
  );
}
