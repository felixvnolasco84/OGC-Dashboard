import { Table } from "@/components/ui/table";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { usePaginatedQuery, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { Input } from "@/components/ui/input";
import { ArrowDown, ArrowUp, ArrowUpDown, ReceiptText, Search, X } from "lucide-react";
import { Id } from "../../../convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { TableColumnPicker } from "@/components/Tables/TableColumnPicker";
import { ActiveFilterChips, type ActiveFilterChip } from "@/components/Tables/ActiveFilterChips";
import { useOptionalTableColumns } from "@/hooks/use-optional-table-columns";
import { readUrlEnum, readUrlParam, syncUrlParams } from "@/hooks/use-url-filters";
import { formatCurrency } from "@/lib/money";
import { hasProviderManagementAccess } from "../../../convex/providerRules";
import { appRoutes } from "@/lib/deepLinks";
import { PageHeader } from "@/components/ui/page-header";
import { PageSkeleton } from "@/components/ui/page-skeleton";

type StatusFilter = "all" | "active" | "archived" | "incomplete" | "generic";
type SortField = "name" | "transactions" | "amount";
type SortDirection = "asc" | "desc";

const STATUS_VALUES = ["all", "active", "archived", "incomplete", "generic"] as const;
const SORT_VALUES = ["name", "transactions", "amount"] as const;
const DIR_VALUES = ["asc", "desc"] as const;
const PAGE_SIZE = 25;

const STATUS_LABELS: Record<StatusFilter, string> = {
  all: "Todos los estados",
  active: "Activos",
  archived: "Archivados",
  incomplete: "Incompletos",
  generic: "Genéricos",
};

const EXTRA_COLUMNS = [
  { id: "rfc", label: "RFC" },
  { id: "direccion", label: "Dirección" },
  { id: "contacto", label: "Nombre Contacto" },
  { id: "telefono", label: "Teléfono Contacto" },
  { id: "cuenta", label: "Cuenta" },
  { id: "clabe", label: "CLABE" },
  { id: "banco", label: "Banco" },
] as const;

export default function ProyectoProveedoresTablePage() {
  const { proyectoId } = useParams<{ proyectoId: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [searchTerm, setSearchTerm] = useState(() => readUrlParam(searchParams, "q", ""));
  const [statusFilter, setStatusFilter] = useState<StatusFilter>(() =>
    readUrlEnum(searchParams, "status", STATUS_VALUES, "active"),
  );
  const [sortField, setSortField] = useState<SortField>(() =>
    readUrlEnum(searchParams, "sort", SORT_VALUES, "name"),
  );
  const [sortDirection, setSortDirection] = useState<SortDirection>(() =>
    readUrlEnum(searchParams, "dir", DIR_VALUES, "asc"),
  );

  const deferredSearchTerm = useDeferredValue(searchTerm.trim());
  const extraColumns = useOptionalTableColumns(EXTRA_COLUMNS, {
    storageKey: "proyecto-proveedores",
  });

  useEffect(() => {
    syncUrlParams(
      setSearchParams,
      {
        q: deferredSearchTerm,
        status: statusFilter,
        sort: sortField,
        dir: sortDirection,
      },
      {
        status: "active",
        sort: "name",
        dir: "asc",
      },
    );
  }, [setSearchParams, deferredSearchTerm, statusFilter, sortField, sortDirection]);

  const currentUser = useQuery(api.users.getCurrentUser);
  const canManageProviders = hasProviderManagementAccess(currentUser);

  const proyecto = useQuery(
    api.desarrollos.getById,
    proyectoId ? { id: proyectoId as Id<"desarrollos"> } : "skip",
  );

  const {
    results: proveedores,
    status: proveedoresStatus,
    loadMore: loadMoreProveedores,
  } = usePaginatedQuery(
    api.proveedores.getPaginatedByProyectoWithStats,
    proyectoId
      ? {
          proyecto_id: proyectoId as Id<"desarrollos">,
          search: deferredSearchTerm || undefined,
          status: statusFilter,
          sort: sortField,
          direction: sortDirection,
        }
      : "skip",
    { initialNumItems: PAGE_SIZE },
  );

  const isLoadingFirstPage = proveedoresStatus === "LoadingFirstPage";
  const isLoadingMore = proveedoresStatus === "LoadingMore";
  const canLoadMore = proveedoresStatus === "CanLoadMore";

  const handleSort = (field: SortField) => {
    if (deferredSearchTerm) return;
    if (sortField === field) {
      setSortDirection((current) => (current === "asc" ? "desc" : "asc"));
      return;
    }
    setSortField(field);
    setSortDirection(field === "name" ? "asc" : "desc");
  };

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) return <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />;
    return sortDirection === "asc"
      ? <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
      : <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />;
  };

  const clearFilters = () => {
    setSearchTerm("");
    setStatusFilter("active");
    setSortField("name");
    setSortDirection("asc");
  };

  const hasActiveFilters = Boolean(searchTerm.trim() || statusFilter !== "active");

  const activeFilterChips = useMemo<ActiveFilterChip[]>(() => {
    const chips: ActiveFilterChip[] = [];
    if (searchTerm.trim()) {
      chips.push({
        id: "search",
        label: `Búsqueda: ${searchTerm.trim()}`,
        onRemove: () => setSearchTerm(""),
      });
    }
    if (statusFilter !== "active") {
      chips.push({
        id: "status",
        label: `Estado: ${STATUS_LABELS[statusFilter]}`,
        onRemove: () => setStatusFilter("active"),
      });
    }
    return chips;
  }, [searchTerm, statusFilter]);

  if (!proyecto) {
    return <PageSkeleton variant="page" label="Cargando proveedores..." className="max-w-full mx-auto" />;
  }

  const totalColSpan = 3 + extraColumns.visibleCount;

  return (
    <div className="bg-card min-h-screen">
      <div className="max-w-full mx-auto py-8 text-left">
        <div className="flex flex-col gap-4 px-4 sm:px-6 xl:px-12">
          <PageHeader
            className="mb-4"
            eyebrow="Proveedores"
            title={proyecto.nombre}
            actions={
              <div className="flex flex-wrap items-center gap-2">
                {canManageProviders && (
                  <Button variant="outline" asChild>
                    <Link to={appRoutes.proveedores({ proyecto: proyectoId })}>Gestionar proveedores</Link>
                  </Button>
                )}
                <Badge variant="outline" className="rounded-none px-4 py-2 bg-muted">
                  <span className="text-sm font-normal">
                    Mostrando: {proveedores.length}{canLoadMore ? "+" : ""}
                  </span>
                </Badge>
              </div>
            }
          />

          {!canManageProviders && (
            <p className="text-sm text-muted-foreground">
              Solo consulta. La gestión de proveedores está disponible para administradores.
            </p>
          )}

          <div
            data-viewer-readonly-allow="true"
            className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-[minmax(220px,1.4fr)_minmax(180px,0.8fr)_minmax(200px,0.8fr)_auto]"
          >
            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-subtle-foreground h-4 w-4" aria-hidden="true" />
              <Input
                type="search"
                aria-label="Buscar proveedores del proyecto"
                placeholder="Buscar por razón social, RFC o contacto..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-10 rounded-none border-border-strong h-11"
              />
            </div>

            <Select value={statusFilter} onValueChange={(value) => setStatusFilter(value as StatusFilter)}>
              <SelectTrigger aria-label="Filtrar por estado de proveedor" className="h-11 rounded-none">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="active">Activos</SelectItem>
                <SelectItem value="all">Todos los estados</SelectItem>
                <SelectItem value="incomplete">Incompletos</SelectItem>
                <SelectItem value="generic">Genéricos</SelectItem>
                <SelectItem value="archived">Archivados</SelectItem>
              </SelectContent>
            </Select>

            <Select
              value={`${sortField}:${sortDirection}`}
              onValueChange={(value) => {
                const [field, direction] = value.split(":") as [SortField, SortDirection];
                setSortField(field);
                setSortDirection(direction);
              }}
              disabled={Boolean(deferredSearchTerm)}
            >
              <SelectTrigger aria-label="Ordenar proveedores" className="h-11 rounded-none">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="name:asc">Razón social: A–Z</SelectItem>
                <SelectItem value="name:desc">Razón social: Z–A</SelectItem>
                <SelectItem value="transactions:desc">Más transacciones</SelectItem>
                <SelectItem value="transactions:asc">Menos transacciones</SelectItem>
                <SelectItem value="amount:desc">Mayor monto</SelectItem>
                <SelectItem value="amount:asc">Menor monto</SelectItem>
              </SelectContent>
            </Select>

            <div className="flex flex-wrap items-center gap-2">
              <TableColumnPicker
                columns={EXTRA_COLUMNS}
                isVisible={extraColumns.isVisible}
                onToggle={extraColumns.toggle}
                onReset={extraColumns.reset}
                hasOverrides={extraColumns.hasOverrides}
                className="h-11 text-sm"
              />
              {hasActiveFilters && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={clearFilters}
                  className="h-11 rounded-none px-3 text-sm text-muted-foreground hover:text-foreground"
                >
                  <X className="mr-1 h-4 w-4" aria-hidden="true" />
                  Limpiar
                </Button>
              )}
            </div>
          </div>

          {deferredSearchTerm && (
            <p className="text-xs text-muted-foreground">
              La búsqueda ordena por relevancia de coincidencia.
            </p>
          )}

          <ActiveFilterChips chips={activeFilterChips} onClearAll={clearFilters} />
        </div>

        {/* Table */}
        <div className="mt-6 border border-border rounded-none">
          <Table mobileSummary={[0, 1, 2]} className="w-full">
            <thead className="border-b border-border bg-card">
              <tr>
                <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                  <button
                    type="button"
                    data-viewer-readonly-allow="true"
                    disabled={Boolean(deferredSearchTerm)}
                    onClick={() => handleSort("name")}
                    className="inline-flex items-center gap-1.5 text-left hover:text-foreground disabled:opacity-60"
                  >
                    Razón Social
                    {renderSortIcon("name")}
                  </button>
                </th>
                {extraColumns.isVisible("rfc") && (
                  <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                    RFC
                  </th>
                )}
                {extraColumns.isVisible("direccion") && (
                  <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                    Dirección
                  </th>
                )}
                {extraColumns.isVisible("contacto") && (
                  <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                    Nombre Contacto
                  </th>
                )}
                {extraColumns.isVisible("telefono") && (
                  <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                    Teléfono Contacto
                  </th>
                )}
                {extraColumns.isVisible("cuenta") && (
                  <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                    Cuenta
                  </th>
                )}
                {extraColumns.isVisible("clabe") && (
                  <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                    CLABE
                  </th>
                )}
                {extraColumns.isVisible("banco") && (
                  <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                    Banco
                  </th>
                )}
                <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                  <button
                    type="button"
                    data-viewer-readonly-allow="true"
                    disabled={Boolean(deferredSearchTerm)}
                    onClick={() => handleSort("transactions")}
                    className="inline-flex items-center gap-1.5 text-left hover:text-foreground disabled:opacity-60"
                  >
                    Transacciones
                    {renderSortIcon("transactions")}
                  </button>
                </th>
                <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                  <button
                    type="button"
                    data-viewer-readonly-allow="true"
                    disabled={Boolean(deferredSearchTerm)}
                    onClick={() => handleSort("amount")}
                    className="inline-flex items-center gap-1.5 text-left hover:text-foreground disabled:opacity-60"
                  >
                    Monto Total
                    {renderSortIcon("amount")}
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {isLoadingFirstPage ? (
                <tr>
                  <td colSpan={totalColSpan} className="px-6 py-12 text-center text-muted-foreground">
                    Cargando proveedores...
                  </td>
                </tr>
              ) : proveedores.length === 0 ? (
                <tr>
                  <td colSpan={totalColSpan} className="px-6 py-12 text-center text-muted-foreground">
                    No se encontraron proveedores en este proyecto
                  </td>
                </tr>
              ) : (
                proveedores.map((proveedor) => (
                  <tr
                    key={proveedor._id}
                    className="hover:bg-background transition-colors"
                  >
                    <td className="px-6 py-4 border-r border-border">
                      <div className="text-sm font-medium text-foreground">
                        {proveedor.razon_social}
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {proveedor.is_archived && <Badge variant="outline">Archivado</Badge>}
                        <Badge variant="outline">
                          {proveedor.tipo === "generico"
                            ? "Genérico"
                            : proveedor.is_complete
                              ? "Completo"
                              : "Incompleto"}
                        </Badge>
                      </div>
                    </td>
                    {extraColumns.isVisible("rfc") && (
                      <td className="px-6 py-4 text-sm text-foreground border-r border-border">
                        {proveedor.rfc || "—"}
                      </td>
                    )}
                    {extraColumns.isVisible("direccion") && (
                      <td className="px-6 py-4 text-sm text-foreground border-r border-border">
                        <div className="max-w-xs truncate">{proveedor.direccion || "—"}</div>
                      </td>
                    )}
                    {extraColumns.isVisible("contacto") && (
                      <td className="px-6 py-4 text-sm text-foreground border-r border-border">
                        {proveedor.nombre_contacto || "—"}
                      </td>
                    )}
                    {extraColumns.isVisible("telefono") && (
                      <td className="px-6 py-4 text-sm text-foreground border-r border-border">
                        {proveedor.telefono_contacto || "—"}
                      </td>
                    )}
                    {extraColumns.isVisible("cuenta") && (
                      <td className="px-6 py-4 text-sm text-foreground border-r border-border">
                        {proveedor.cuenta || "—"}
                      </td>
                    )}
                    {extraColumns.isVisible("clabe") && (
                      <td className="px-6 py-4 text-sm text-foreground border-r border-border">
                        {proveedor.clabe || "—"}
                      </td>
                    )}
                    {extraColumns.isVisible("banco") && (
                      <td className="px-6 py-4 text-sm text-foreground border-r border-border">
                        {proveedor.banco || "—"}
                      </td>
                    )}
                    <td className="px-6 py-4 text-sm text-foreground border-r border-border">
                      <Button
                        type="button"
                        variant="link"
                        data-viewer-readonly-allow="true"
                        className="h-auto p-0 font-normal"
                        onClick={() =>
                          navigate(
                            `/proyecto/${proyectoId}/transacciones?proveedor=${encodeURIComponent(proveedor._id)}`,
                          )
                        }
                        aria-label={`Ver ${proveedor.transaccionesCount} transacciones de ${proveedor.razon_social}`}
                      >
                        <ReceiptText className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                        {proveedor.transaccionesCount}
                      </Button>
                    </td>
                    <td className="px-6 py-4 text-sm font-semibold text-foreground border-r border-border">
                      {formatCurrency(proveedor.totalAmount)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </Table>
        </div>

        {(canLoadMore || isLoadingMore) && (
          <div data-viewer-readonly-allow="true" className="flex justify-center border-b border-border px-4 py-5">
            <Button
              type="button"
              variant="outline"
              onClick={() => loadMoreProveedores(PAGE_SIZE)}
              disabled={isLoadingMore}
            >
              {isLoadingMore ? "Cargando…" : "Cargar más proveedores"}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
