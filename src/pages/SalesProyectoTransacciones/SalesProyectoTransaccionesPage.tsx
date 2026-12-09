import { Table } from "@/components/ui/table";
import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { useQuery, useAction } from "convex/react";
import { syncTransactionDocuments } from "@/lib/transaction-document-sync";
import { api } from "../../../convex/_generated/api";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
    ArrowDown,
    ArrowUp,
    ArrowUpDown,
    CalendarIcon,
    ChevronLeft,
    ChevronRight,
    FileText,
    Filter,
    MoreHorizontal,
    MoreVertical,
    RefreshCw,
    Search,
    Upload,
    X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/money";
import { formatDate } from "@/lib/format";
import {
    getTransactionCategoryBadgeClass,
    getTransactionCurrencyBadgeClass,
    getTransactionStatusBadgeClass,
    getTransactionTypeBadgeClass,
} from "@/lib/transaction-badges";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Id } from "../../../convex/_generated/dataModel";
import { toast } from "sonner";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { Calendar } from "@/components/ui/calendar";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { type DateRange } from "react-day-picker";
import { TableColumnPicker } from "@/components/Tables/TableColumnPicker";
import { ActiveFilterChips, type ActiveFilterChip } from "@/components/Tables/ActiveFilterChips";
import { useOptionalTableColumns } from "@/hooks/use-optional-table-columns";
import {
    readUrlEnum,
    readUrlParam,
    readUrlPositiveInt,
    syncUrlParams,
} from "@/hooks/use-url-filters";
import { useIsMobile } from "@/hooks/use-mobile";
import { useUploadSalesProjectTransactionsModal } from "@/hooks/upload-sales-project-transactions-modal";
import { useSaleTransactionDetailsModal } from "@/hooks/sale-transaction-details-modal";
import { useSaleTransactionConceptosModal } from "@/hooks/sale-transaction-conceptos-modal";
import { useSaleTransactionDocumentosModal } from "@/hooks/sale-transaction-documentos-modal";
import { SaleTransactionModalUrlSync } from "@/components/transactions/TransactionModalUrlSync";
import { isTransactionDocumentsFilterValue } from "@/lib/deepLinks";

const EXTRA_COLUMNS = [
    { id: "tipoPago", label: "Tipo de pago" },
    { id: "categoria", label: "Categoría" },
    { id: "moneda", label: "Moneda" },
    { id: "conceptos", label: "Conceptos" },
    { id: "docs", label: "Docs" },
    { id: "codigoReferencia", label: "Código referencia" },
] as const;

const PAGE_SIZE_OPTIONS = [25, 50] as const;
const DEFAULT_PAGE_SIZE = 25;

function searchDate(value: string | null) {
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
    const parsed = new Date(`${value}T00:00:00`);
    return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

function parseOptionalAmount(value: string) {
    if (!value.trim()) return undefined;
    const amount = Number.parseFloat(value);
    return Number.isFinite(amount) ? amount : undefined;
}

function getPaginationPages(page: number, totalPages: number) {
    if (totalPages <= 7) {
        return Array.from({ length: totalPages }, (_, index) => index + 1);
    }
    const pages: Array<number | "ellipsis"> = [1];
    const start = Math.max(2, page - 1);
    const end = Math.min(totalPages - 1, page + 1);
    if (start > 2) pages.push("ellipsis");
    for (let item = start; item <= end; item += 1) pages.push(item);
    if (end < totalPages - 1) pages.push("ellipsis");
    pages.push(totalPages);
    return pages;
}

export default function SalesProyectoTransaccionesPage() {
    const isMobile = useIsMobile();
    const uploadSalesProjectTransactionsModal = useUploadSalesProjectTransactionsModal();
    const detailsModal = useSaleTransactionDetailsModal();
    const conceptosModal = useSaleTransactionConceptosModal();
    const documentosModal = useSaleTransactionDocumentosModal();

    const { salesProyectoId } = useParams<{ salesProyectoId: string }>();
    const [searchParams, setSearchParams] = useSearchParams();

    const initialSearch = readUrlParam(searchParams, "q", "");
    const initialMinAmount = readUrlParam(searchParams, "min", "");
    const initialMaxAmount = readUrlParam(searchParams, "max", "");
    const initialFrom = searchDate(searchParams.get("desde"));
    const initialTo = searchDate(searchParams.get("hasta"));
    const initialStatus = readUrlParam(searchParams, "status", "all");
    const initialTipoPago = readUrlParam(searchParams, "tipo_pago", "all");
    const initialCategoria = readUrlParam(searchParams, "categoria", "all");
    const initialMoneda = readUrlParam(searchParams, "moneda", "all");
    const initialDocuments = searchParams.get("documentos") === "sin"
        ? "missing"
        : searchParams.get("documentos") === "con" ? "with" : "all";
    const initialSortField = readUrlEnum(searchParams, "sort", ["fecha", "monto_total"] as const, "fecha");
    const initialSortDirection = readUrlEnum(searchParams, "dir", ["asc", "desc"] as const, "desc");
    const initialPage = readUrlPositiveInt(searchParams, "page", 1);
    const initialPageSize = readUrlPositiveInt(searchParams, "pageSize", DEFAULT_PAGE_SIZE, PAGE_SIZE_OPTIONS);

    const [searchTerm, setSearchTerm] = useState(initialSearch);
    const [debouncedSearch, setDebouncedSearch] = useState(initialSearch);
    const [minAmount, setMinAmount] = useState(initialMinAmount);
    const [maxAmount, setMaxAmount] = useState(initialMaxAmount);
    const [dateRange, setDateRange] = useState<DateRange | undefined>(
        initialFrom || initialTo ? { from: initialFrom, to: initialTo } : undefined,
    );
    const [statusFilter, setStatusFilter] = useState(initialStatus);
    const [tipoPagoFilter, setTipoPagoFilter] = useState(initialTipoPago);
    const [categoriaFilter, setCategoriaFilter] = useState(initialCategoria);
    const [monedaFilter, setMonedaFilter] = useState(initialMoneda);
    const [documentosFilter, setDocumentosFilter] = useState<"all" | "missing" | "with">(initialDocuments);
    const [sortField, setSortField] = useState<"fecha" | "monto_total">(initialSortField);
    const [sortDirection, setSortDirection] = useState<"asc" | "desc">(initialSortDirection);
    const [page, setPage] = useState(initialPage);
    const [pageSize, setPageSize] = useState<number>(initialPageSize);
    const [showFilters, setShowFilters] = useState(
        Boolean(
            initialMinAmount || initialMaxAmount || initialFrom || initialTo ||
            initialStatus !== "all" || initialTipoPago !== "all" || initialCategoria !== "all" ||
            initialMoneda !== "all" || initialDocuments !== "all",
        ),
    );
    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
    const [transactionToDelete, setTransactionToDelete] = useState<Id<"sales_transacciones"> | null>(null);
    const [isSyncing, setIsSyncing] = useState(false);

    const extraColumns = useOptionalTableColumns(EXTRA_COLUMNS, {
        storageKey: "sales-proyecto-transacciones",
    });

    useEffect(() => {
        const timeout = window.setTimeout(() => setDebouncedSearch(searchTerm), 300);
        return () => window.clearTimeout(timeout);
    }, [searchTerm]);

    const filterResetKey = [
        debouncedSearch.trim(),
        minAmount,
        maxAmount,
        dateRange?.from?.getTime() ?? "",
        dateRange?.to?.getTime() ?? "",
        statusFilter,
        tipoPagoFilter,
        categoriaFilter,
        monedaFilter,
        documentosFilter,
        sortField,
        sortDirection,
        pageSize,
    ].join("\0");
    const previousFilterKeyRef = useRef<string | null>(null);
    useEffect(() => {
        if (previousFilterKeyRef.current === null) {
            previousFilterKeyRef.current = filterResetKey;
            return;
        }
        if (previousFilterKeyRef.current !== filterResetKey) {
            previousFilterKeyRef.current = filterResetKey;
            setPage(1);
        }
    }, [filterResetKey]);

    useEffect(() => {
        syncUrlParams(
            setSearchParams,
            {
                q: debouncedSearch.trim(),
                min: minAmount.trim(),
                max: maxAmount.trim(),
                desde: dateRange?.from ? format(dateRange.from, "yyyy-MM-dd") : "",
                hasta: dateRange?.to ? format(dateRange.to, "yyyy-MM-dd") : "",
                status: statusFilter,
                tipo_pago: tipoPagoFilter,
                categoria: categoriaFilter,
                moneda: monedaFilter,
                documentos:
                    documentosFilter === "missing"
                        ? "sin"
                        : documentosFilter === "with"
                            ? "con"
                            : isTransactionDocumentsFilterValue(searchParams.get("documentos"))
                                ? ""
                                : undefined,
                sort: sortField,
                dir: sortDirection,
                page: String(page),
                pageSize: String(pageSize),
            },
            {
                status: "all",
                tipo_pago: "all",
                categoria: "all",
                moneda: "all",
                sort: "fecha",
                dir: "desc",
                page: "1",
                pageSize: String(DEFAULT_PAGE_SIZE),
            },
        );
    }, [
        setSearchParams,
        debouncedSearch,
        minAmount,
        maxAmount,
        dateRange?.from,
        dateRange?.to,
        statusFilter,
        tipoPagoFilter,
        categoriaFilter,
        monedaFilter,
        documentosFilter,
        sortField,
        sortDirection,
        page,
        pageSize,
    ]);

    const currentUser = useQuery(api.users.getCurrentUser);
    const canManage = Boolean(currentUser && currentUser.role !== "viewer");

    const salesProyecto = useQuery(
        api.sales_projects.getById,
        salesProyectoId ? { id: salesProyectoId as Id<"sales_projects"> } : "skip",
    );

    const transaccionesPage = useQuery(
        api.sales_transacciones.listTableBySalesProyecto,
        salesProyectoId
            ? {
                  sales_proyecto_id: salesProyectoId as Id<"sales_projects">,
                  search: debouncedSearch.trim() || undefined,
                  minAmount: parseOptionalAmount(minAmount),
                  maxAmount: parseOptionalAmount(maxAmount),
                  dateFrom: dateRange?.from ? format(dateRange.from, "yyyy-MM-dd") : undefined,
                  dateTo: dateRange?.to ? format(dateRange.to, "yyyy-MM-dd") : undefined,
                  status: statusFilter === "all" ? undefined : statusFilter,
                  tipoPago: tipoPagoFilter === "all" ? undefined : tipoPagoFilter,
                  categoria: categoriaFilter === "all" ? undefined : categoriaFilter,
                  moneda: monedaFilter === "all" ? undefined : monedaFilter,
                  missingDocuments: documentosFilter === "missing"
                      ? true
                      : documentosFilter === "with" ? false : undefined,
                  page,
                  pageSize,
                  sortField,
                  sortDirection,
              }
            : "skip",
    );

    const syncSalesTransactionsWithDocuments = useAction(api.sync.verifySalesTransactionDocuments);

    const transacciones = transaccionesPage?.items ?? [];
    const matchedCount = transaccionesPage?.total ?? 0;
    const matchedAmount = transaccionesPage?.matchedAmount ?? 0;
    const currentPage = transaccionesPage?.page ?? page;
    const currentPageSize = transaccionesPage?.pageSize ?? pageSize;
    const totalPages = transaccionesPage?.totalPages ?? 1;

    const hasActiveFilters = Boolean(
        searchTerm.trim() ||
        minAmount ||
        maxAmount ||
        dateRange?.from ||
        dateRange?.to ||
        statusFilter !== "all" ||
        tipoPagoFilter !== "all" ||
        categoriaFilter !== "all" ||
        monedaFilter !== "all" ||
        documentosFilter !== "all",
    );

    const clearFilters = () => {
        setSearchTerm("");
        setDebouncedSearch("");
        setMinAmount("");
        setMaxAmount("");
        setDateRange(undefined);
        setStatusFilter("all");
        setTipoPagoFilter("all");
        setCategoriaFilter("all");
        setMonedaFilter("all");
        setDocumentosFilter("all");
        setSortField("fecha");
        setSortDirection("desc");
        setPage(1);
    };

    const toggleSort = (field: "fecha" | "monto_total") => {
        if (sortField === field) {
            setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
        } else {
            setSortField(field);
            setSortDirection("desc");
        }
    };

    const activeFilterChips = useMemo<ActiveFilterChip[]>(() => {
        const chips: ActiveFilterChip[] = [];
        if (searchTerm.trim()) {
            chips.push({
                id: "search",
                label: `Búsqueda: ${searchTerm.trim()}`,
                onRemove: () => {
                    setSearchTerm("");
                    setDebouncedSearch("");
                },
            });
        }
        if (minAmount) chips.push({ id: "min", label: `Mín: ${minAmount}`, onRemove: () => setMinAmount("") });
        if (maxAmount) chips.push({ id: "max", label: `Máx: ${maxAmount}`, onRemove: () => setMaxAmount("") });
        if (dateRange?.from || dateRange?.to) {
            const fromStr = dateRange?.from ? format(dateRange.from, "dd/MM/yyyy") : "…";
            const toStr = dateRange?.to ? format(dateRange.to, "dd/MM/yyyy") : "…";
            chips.push({
                id: "date",
                label: `Fecha: ${fromStr} - ${toStr}`,
                onRemove: () => setDateRange(undefined),
            });
        }
        if (statusFilter !== "all") chips.push({ id: "status", label: `Estado: ${statusFilter}`, onRemove: () => setStatusFilter("all") });
        if (tipoPagoFilter !== "all") chips.push({ id: "tipoPago", label: `Tipo: ${tipoPagoFilter}`, onRemove: () => setTipoPagoFilter("all") });
        if (categoriaFilter !== "all") chips.push({ id: "categoria", label: `Categoría: ${categoriaFilter}`, onRemove: () => setCategoriaFilter("all") });
        if (monedaFilter !== "all") chips.push({ id: "moneda", label: `Moneda: ${monedaFilter}`, onRemove: () => setMonedaFilter("all") });
        if (documentosFilter !== "all") {
            chips.push({
                id: "documentos",
                label: documentosFilter === "missing" ? "Sin documentos" : "Con documentos",
                onRemove: () => setDocumentosFilter("all"),
            });
        }
        return chips;
    }, [searchTerm, minAmount, maxAmount, dateRange?.from, dateRange?.to, statusFilter, tipoPagoFilter, categoriaFilter, monedaFilter, documentosFilter]);

    const handleDelete = async () => {
        if (!transactionToDelete) return;
        toast.info("Próximamente", {
            description: "La funcionalidad de eliminar transacciones de ventas estará disponible pronto.",
        });
        setDeleteDialogOpen(false);
        setTransactionToDelete(null);
    };

    const openDeleteDialog = (transactionId: Id<"sales_transacciones">) => {
        setTransactionToDelete(transactionId);
        setDeleteDialogOpen(true);
    };

    const handleSync = async () => {
        if (!salesProyectoId || !salesProyecto || isSyncing) return;

        setIsSyncing(true);
        try {
            await syncTransactionDocuments((cursor) =>
                syncSalesTransactionsWithDocuments({
                    sales_proyecto_id: salesProyectoId as Id<"sales_projects">,
                    cursor,
                }),
            );
        } catch (error) {
            console.error("Error syncing:", error);
            toast.error("Error al sincronizar", {
                description: error instanceof Error ? error.message : "Ocurrió un error inesperado.",
            });
        } finally {
            setIsSyncing(false);
        }
    };

    if (!salesProyecto) {
        return (
            <div className="bg-card min-h-screen flex items-center justify-center">
                <p className="text-muted-foreground">Cargando...</p>
            </div>
        );
    }

    const totalColSpan = 6 + extraColumns.visibleCount;

    return (
        <div className="bg-card min-h-screen">
            <div className="max-w-full mx-auto py-8 text-left">
                <div className="flex flex-col gap-4 px-4 sm:px-6 xl:px-12">
                    <div className="mb-4 space-y-4">
                        <div className="responsive-header">
                            <div>
                                <p className="text-sm text-muted-foreground mb-1">Transacciones</p>
                                <h1 className="text-2xl text-foreground">{salesProyecto.nombre}</h1>
                            </div>
                            <div className="flex items-center gap-2">
                                <Button
                                    onClick={() => {
                                        if (!salesProyectoId) return;
                                        uploadSalesProjectTransactionsModal.onOpen(salesProyectoId as Id<"sales_projects">, salesProyecto.nombre);
                                    }}
                                    disabled={!salesProyectoId || !canManage}
                                    size="action"
                                    className="flex-1 sm:flex-none"
                                >
                                    <Upload aria-hidden="true" />
                                    Subir transacciones
                                </Button>
                                <DropdownMenu key={salesProyectoId}>
                                    <DropdownMenuTrigger asChild>
                                        <Button
                                            variant="outline"
                                            size="actionIcon"
                                            disabled={!salesProyectoId || !canManage}
                                            aria-label={isSyncing ? "Más acciones de transacciones: sincronizando documentos" : "Más acciones de transacciones"}
                                        >
                                            {isSyncing ? <RefreshCw className="animate-spin" aria-hidden="true" /> : <MoreHorizontal aria-hidden="true" />}
                                        </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end" className="w-64 max-w-[calc(100vw-2rem)] rounded-none">
                                        <DropdownMenuLabel>Mantenimiento</DropdownMenuLabel>
                                        <DropdownMenuGroup>
                                            <DropdownMenuItem onSelect={handleSync} disabled={isSyncing || !salesProyectoId}>
                                                <RefreshCw className={isSyncing ? "animate-spin" : undefined} aria-hidden="true" />
                                                {isSyncing ? "Sincronizando..." : "Sincronizar documentos"}
                                            </DropdownMenuItem>
                                        </DropdownMenuGroup>
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <Badge variant="outline" className="rounded-none px-4 py-2 bg-muted">
                                <span className="text-sm font-normal">
                                    {hasActiveFilters ? "Coincidencias" : "Total"}: {matchedCount}
                                </span>
                            </Badge>
                            <Badge variant="outline" className="rounded-none px-4 py-2 bg-muted">
                                <span className="text-sm font-normal">
                                    {hasActiveFilters ? "Monto filtrado" : "Monto total"}: {formatCurrency(matchedAmount)}
                                </span>
                            </Badge>
                        </div>
                    </div>

                    {/* Search Bar & Toolbar */}
                    <div data-viewer-readonly-allow="true" className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
                        <div className="relative min-w-0 flex-1">
                            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-subtle-foreground h-4 w-4" aria-hidden="true" />
                            <Input
                                type="search"
                                aria-label="Buscar transacciones de ventas"
                                placeholder="Buscar por factura, cliente, código de referencia o tipo de pago..."
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                className="pl-10 rounded-none border-border-strong h-11"
                            />
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <Button
                                type="button"
                                variant={showFilters ? "default" : "outline"}
                                size="sm"
                                aria-expanded={showFilters}
                                aria-controls={showFilters ? "sales-project-tx-filters" : undefined}
                                onClick={() => setShowFilters((prev) => !prev)}
                                className="h-11 rounded-none px-3 text-sm"
                            >
                                <Filter className="mr-1.5 h-4 w-4" aria-hidden="true" />
                                Filtros
                            </Button>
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

                    <ActiveFilterChips chips={activeFilterChips} onClearAll={clearFilters} />

                    {showFilters && (
                        <div
                            id="sales-project-tx-filters"
                            data-viewer-readonly-allow="true"
                            className="space-y-4 border border-border bg-background p-3 sm:p-4"
                        >
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                                <div className="space-y-2">
                                    <label htmlFor="sales-tx-min" className="text-sm font-medium text-foreground">Monto mínimo</label>
                                    <Input
                                        id="sales-tx-min"
                                        type="number"
                                        placeholder="0.00"
                                        value={minAmount}
                                        onChange={(e) => setMinAmount(e.target.value)}
                                        className="h-11 rounded-none"
                                    />
                                </div>
                                <div className="space-y-2">
                                    <label htmlFor="sales-tx-max" className="text-sm font-medium text-foreground">Monto máximo</label>
                                    <Input
                                        id="sales-tx-max"
                                        type="number"
                                        placeholder="999999.99"
                                        value={maxAmount}
                                        onChange={(e) => setMaxAmount(e.target.value)}
                                        className="h-11 rounded-none"
                                    />
                                </div>
                                <div className="space-y-2 sm:col-span-2">
                                    <label htmlFor="sales-tx-date-range" className="text-sm font-medium text-foreground">Rango de fechas</label>
                                    <DropdownMenu modal={false}>
                                        <DropdownMenuTrigger asChild>
                                            <Button
                                                variant="outline"
                                                id="sales-tx-date-range"
                                                className="h-auto min-h-11 w-full justify-start whitespace-normal px-3 text-left font-normal"
                                            >
                                                <CalendarIcon className="mr-2 h-4 w-4 shrink-0" />
                                                {dateRange?.from ? (
                                                    dateRange.to ? (
                                                        <>
                                                            {format(dateRange.from, "dd MMM yyyy", { locale: es })} - {format(dateRange.to, "dd MMM yyyy", { locale: es })}
                                                        </>
                                                    ) : (
                                                        format(dateRange.from, "dd MMM yyyy", { locale: es })
                                                    )
                                                ) : dateRange?.to ? (
                                                    <>Hasta {format(dateRange.to, "dd MMM yyyy", { locale: es })}</>
                                                ) : (
                                                    "Seleccionar rango"
                                                )}
                                            </Button>
                                        </DropdownMenuTrigger>
                                        <DropdownMenuContent
                                            align="start"
                                            collisionPadding={12}
                                            className="max-h-[var(--radix-dropdown-menu-content-available-height)] w-auto max-w-[calc(100vw-1.5rem)] overflow-y-auto p-0"
                                        >
                                            <Calendar
                                                mode="range"
                                                defaultMonth={dateRange?.from}
                                                selected={dateRange}
                                                onSelect={setDateRange}
                                                numberOfMonths={isMobile ? 1 : 2}
                                            />
                                        </DropdownMenuContent>
                                    </DropdownMenu>
                                </div>
                            </div>
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
                                <div className="min-w-0 space-y-2">
                                    <label htmlFor="sales-tx-status" className="text-sm font-medium text-foreground">Estado</label>
                                    <Select value={statusFilter} onValueChange={setStatusFilter}>
                                        <SelectTrigger id="sales-tx-status" className="h-11 rounded-none">
                                            <SelectValue placeholder="Todos" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="all">Todos</SelectItem>
                                            <SelectItem value="Pagado">Pagado</SelectItem>
                                            <SelectItem value="Por pagar">Por pagar</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="min-w-0 space-y-2">
                                    <label htmlFor="sales-tx-type" className="text-sm font-medium text-foreground">Tipo de pago</label>
                                    <Select value={tipoPagoFilter} onValueChange={setTipoPagoFilter}>
                                        <SelectTrigger id="sales-tx-type" className="h-11 rounded-none">
                                            <SelectValue placeholder="Todos" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="all">Todos</SelectItem>
                                            <SelectItem value="efectivo">Efectivo</SelectItem>
                                            <SelectItem value="transferencia">Transferencia</SelectItem>
                                            <SelectItem value="tarjeta">Tarjeta</SelectItem>
                                            <SelectItem value="cheque">Cheque</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="min-w-0 space-y-2">
                                    <label htmlFor="sales-tx-category" className="text-sm font-medium text-foreground">Categoría</label>
                                    <Select value={categoriaFilter} onValueChange={setCategoriaFilter}>
                                        <SelectTrigger id="sales-tx-category" className="h-11 rounded-none">
                                            <SelectValue placeholder="Todas" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="all">Todas</SelectItem>
                                            <SelectItem value="venta">Venta</SelectItem>
                                            <SelectItem value="anticipo">Anticipo</SelectItem>
                                            <SelectItem value="pago_final">Pago final</SelectItem>
                                            <SelectItem value="material">Material</SelectItem>
                                            <SelectItem value="estimacion">Estimación</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="min-w-0 space-y-2">
                                    <label htmlFor="sales-tx-currency" className="text-sm font-medium text-foreground">Moneda</label>
                                    <Select value={monedaFilter} onValueChange={setMonedaFilter}>
                                        <SelectTrigger id="sales-tx-currency" className="h-11 rounded-none">
                                            <SelectValue placeholder="Todas" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="all">Todas</SelectItem>
                                            <SelectItem value="MXN">MXN</SelectItem>
                                            <SelectItem value="USD">USD</SelectItem>
                                            <SelectItem value="EUR">EUR</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="min-w-0 space-y-2">
                                    <label htmlFor="sales-tx-docs" className="text-sm font-medium text-foreground">Documentos</label>
                                    <Select
                                        value={documentosFilter}
                                        onValueChange={(value) => setDocumentosFilter(value as "all" | "missing" | "with")}
                                    >
                                        <SelectTrigger id="sales-tx-docs" className="h-11 rounded-none">
                                            <SelectValue placeholder="Todos" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="all">Todos</SelectItem>
                                            <SelectItem value="with">Con documentos</SelectItem>
                                            <SelectItem value="missing">Sin documentos</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                            </div>
                        </div>
                    )}
                </div>

                {/* Table */}
                <div className="mt-6 border border-border rounded-none">
                    <Table mobileSummary={[]} className="w-full">
                        <thead className="border-b border-border">
                            <tr>
                                <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                                    Factura
                                </th>
                                <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                                    <button
                                        type="button"
                                        data-viewer-readonly-allow="true"
                                        onClick={() => toggleSort("monto_total")}
                                        className="inline-flex items-center gap-1.5 text-left hover:text-foreground"
                                    >
                                        Monto Total
                                        {sortField === "monto_total" ? (
                                            sortDirection === "asc" ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />
                                        ) : (
                                            <ArrowUpDown className="h-3.5 w-3.5" />
                                        )}
                                    </button>
                                </th>
                                <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                                    <button
                                        type="button"
                                        data-viewer-readonly-allow="true"
                                        onClick={() => toggleSort("fecha")}
                                        className="inline-flex items-center gap-1.5 text-left hover:text-foreground"
                                    >
                                        Fecha
                                        {sortField === "fecha" ? (
                                            sortDirection === "asc" ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />
                                        ) : (
                                            <ArrowUpDown className="h-3.5 w-3.5" />
                                        )}
                                    </button>
                                </th>
                                {extraColumns.isVisible("tipoPago") && (
                                    <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                                        Tipo de pago
                                    </th>
                                )}
                                {extraColumns.isVisible("categoria") && (
                                    <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                                        Categoría
                                    </th>
                                )}
                                <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                                    Cliente
                                </th>
                                <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                                    Status
                                </th>
                                {extraColumns.isVisible("moneda") && (
                                    <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                                        Moneda
                                    </th>
                                )}
                                {extraColumns.isVisible("conceptos") && (
                                    <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                                        Conceptos
                                    </th>
                                )}
                                {extraColumns.isVisible("docs") && (
                                    <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                                        Docs
                                    </th>
                                )}
                                {extraColumns.isVisible("codigoReferencia") && (
                                    <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border">
                                        Código ref.
                                    </th>
                                )}
                                <th className="px-6 py-4 text-left text-sm font-normal text-muted-foreground border-r border-border"></th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                            {!transaccionesPage ? (
                                <tr>
                                    <td colSpan={totalColSpan} className="px-6 py-12 text-center text-muted-foreground">
                                        Cargando transacciones...
                                    </td>
                                </tr>
                            ) : transacciones.length === 0 ? (
                                <tr>
                                    <td colSpan={totalColSpan} className="px-6 py-12 text-center text-muted-foreground">
                                        No se encontraron transacciones
                                    </td>
                                </tr>
                            ) : (
                                transacciones.map((transaccion) => (
                                    <tr key={transaccion._id} className="hover:bg-background transition-colors">
                                        <td className="px-6 py-4 border-r border-border">
                                            <button
                                                type="button"
                                                data-viewer-readonly-allow="true"
                                                onClick={() => detailsModal.onOpen(transaccion._id)}
                                                className="flex items-center gap-2 text-left text-foreground hover:underline"
                                            >
                                                {transaccion.factura && (
                                                    <FileText className="h-4 w-4 text-subtle-foreground" aria-hidden="true" />
                                                )}
                                                <span className="text-sm font-medium">
                                                    {transaccion.factura || "Sin factura"}
                                                </span>
                                            </button>
                                        </td>
                                        <td className="px-6 py-4 text-sm font-semibold text-foreground border-r border-border">
                                            {formatCurrency(transaccion.monto_total)}
                                        </td>
                                        <td className="px-6 py-4 text-sm text-muted-foreground border-r border-border">
                                            {formatDate(transaccion.fecha, { fallback: "-" })}
                                        </td>
                                        {extraColumns.isVisible("tipoPago") && (
                                            <td className="px-6 py-4 border-r border-border">
                                                <Badge
                                                    variant="outline"
                                                    className={`${getTransactionTypeBadgeClass(transaccion.tipo_pago)} px-3 py-1 text-xs font-normal capitalize rounded-none`}
                                                >
                                                    {transaccion.tipo_pago || "-"}
                                                </Badge>
                                            </td>
                                        )}
                                        {extraColumns.isVisible("categoria") && (
                                            <td className="px-6 py-4 border-r border-border">
                                                {transaccion.categoria ? (
                                                    <Badge
                                                        variant="outline"
                                                        className={`${getTransactionCategoryBadgeClass(transaccion.categoria)} px-3 py-1 text-xs font-normal capitalize rounded-none`}
                                                    >
                                                        {transaccion.categoria}
                                                    </Badge>
                                                ) : (
                                                    <span className="text-sm text-subtle-foreground">-</span>
                                                )}
                                            </td>
                                        )}
                                        <td className="px-6 py-4 border-r border-border text-xs">
                                            {transaccion.nombre_cliente || "-"}
                                        </td>
                                        <td className="px-6 py-4 border-r border-border">
                                            <Badge
                                                variant="outline"
                                                className={`${getTransactionStatusBadgeClass(transaccion.status)} px-3 py-1 text-xs font-normal rounded-none`}
                                            >
                                                {transaccion.status || "-"}
                                            </Badge>
                                        </td>
                                        {extraColumns.isVisible("moneda") && (
                                            <td className="px-6 py-4 border-r border-border">
                                                <Badge
                                                    variant="outline"
                                                    className={`${getTransactionCurrencyBadgeClass(transaccion.moneda)} px-2 py-1 text-xs font-medium rounded-none`}
                                                >
                                                    {transaccion.moneda || "MXN"}
                                                </Badge>
                                            </td>
                                        )}
                                        {extraColumns.isVisible("conceptos") && (
                                            <td className="px-6 py-4 text-sm text-center text-foreground border-r border-border">
                                                <Badge variant="outline" className="px-2 py-1 text-xs">
                                                    {transaccion.conceptosCount || 0}
                                                </Badge>
                                            </td>
                                        )}
                                        {extraColumns.isVisible("docs") && (
                                            <td className="px-6 py-4 text-sm text-center text-foreground border-r border-border">
                                                <Badge variant="outline" className="px-2 py-1 text-xs">
                                                    {transaccion.documentosCount || 0}
                                                </Badge>
                                            </td>
                                        )}
                                        {extraColumns.isVisible("codigoReferencia") && (
                                            <td className="px-6 py-4 text-xs text-muted-foreground border-r border-border">
                                                {transaccion.codigo_referencia || "-"}
                                            </td>
                                        )}
                                        <td className="px-6 py-4 border-r border-border">
                                            <DropdownMenu modal={false}>
                                                <DropdownMenuTrigger asChild>
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="sm"
                                                        data-viewer-readonly-allow="true"
                                                        aria-label={`Acciones para ${transaccion.factura || "la transacción"}`}
                                                        className="h-8 w-8 p-0"
                                                    >
                                                        <MoreVertical className="h-4 w-4 text-subtle-foreground" aria-hidden="true" />
                                                    </Button>
                                                </DropdownMenuTrigger>
                                                <DropdownMenuContent align="end">
                                                    <DropdownMenuItem onSelect={() => detailsModal.onOpen(transaccion._id)}>
                                                        Ver detalles
                                                    </DropdownMenuItem>
                                                    <DropdownMenuItem onSelect={() => conceptosModal.onOpen(transaccion._id)}>
                                                        Ver conceptos
                                                    </DropdownMenuItem>
                                                    <DropdownMenuItem onSelect={() => documentosModal.onOpen(transaccion._id)}>
                                                        Ver documentos
                                                    </DropdownMenuItem>
                                                    {canManage && (
                                                        <DropdownMenuItem variant="destructive" onSelect={() => openDeleteDialog(transaccion._id)}>
                                                            Eliminar
                                                        </DropdownMenuItem>
                                                    )}
                                                </DropdownMenuContent>
                                            </DropdownMenu>
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </Table>
                </div>

                {transaccionesPage && (
                    <div
                        data-viewer-readonly-allow="true"
                        className="flex flex-col flex-wrap gap-3 px-4 py-4 text-sm text-muted-foreground sm:px-6 md:flex-row md:items-center md:justify-between xl:px-12"
                    >
                        <div className="flex flex-wrap items-center gap-3">
                            <span>
                                {matchedCount === 0
                                    ? "Sin transacciones"
                                    : `Mostrando ${(currentPage - 1) * currentPageSize + 1}-${Math.min(currentPage * currentPageSize, matchedCount)} de ${matchedCount} transacciones`}
                            </span>
                            <Select value={String(pageSize)} onValueChange={(value) => setPageSize(Number(value))}>
                                <SelectTrigger aria-label="Transacciones por página" className="h-11 w-40 rounded-none sm:h-9">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {PAGE_SIZE_OPTIONS.map((size) => (
                                        <SelectItem key={size} value={String(size)}>
                                            {size} por página
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                        {totalPages > 1 && (
                            <nav aria-label="Paginación de transacciones de ventas" className="flex items-center justify-between gap-1 sm:justify-start">
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className="h-11 w-11 sm:h-9 sm:w-9"
                                    aria-label="Página anterior"
                                    onClick={() => setPage(currentPage - 1)}
                                    disabled={currentPage <= 1}
                                >
                                    <ChevronLeft className="h-4 w-4" />
                                </Button>
                                <span className="tabular-nums sm:hidden">Página {currentPage} de {totalPages}</span>
                                {getPaginationPages(currentPage, totalPages).map((item, index) =>
                                    item === "ellipsis" ? (
                                        <span key={`ellipsis-${index}`} className="hidden px-2 text-muted-foreground sm:inline">
                                            ...
                                        </span>
                                    ) : (
                                        <Button
                                            key={item}
                                            type="button"
                                            variant={item === currentPage ? "default" : "ghost"}
                                            className="hidden h-9 w-9 px-0 sm:inline-flex"
                                            aria-current={item === currentPage ? "page" : undefined}
                                            aria-label={`Página ${item}`}
                                            onClick={() => setPage(item)}
                                        >
                                            {item}
                                        </Button>
                                    ),
                                )}
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className="h-11 w-11 sm:h-9 sm:w-9"
                                    aria-label="Página siguiente"
                                    onClick={() => setPage(currentPage + 1)}
                                    disabled={currentPage >= totalPages}
                                >
                                    <ChevronRight className="h-4 w-4" />
                                </Button>
                            </nav>
                        )}
                    </div>
                )}
            </div>

            {/* Delete Confirmation Dialog */}
            <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>¿Eliminar transacción?</AlertDialogTitle>
                        <AlertDialogDescription>
                            Esta acción no se puede deshacer. Se eliminará la transacción, todos sus conceptos (line items)
                            y documentos asociados de forma permanente.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancelar</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={handleDelete}
                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                        >
                            Eliminar
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
            <SaleTransactionModalUrlSync enableDocuments />
        </div>
    );
}
