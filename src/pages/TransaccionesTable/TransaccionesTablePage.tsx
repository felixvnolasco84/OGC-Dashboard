import { Table } from "@/components/ui/table";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { formatCurrency } from "@/lib/money";
import { formatDate } from "@/lib/format";
import {
    getTransactionCategoryBadgeClass,
    getTransactionCurrencyBadgeClass,
    getTransactionStatusBadgeClass,
    getTransactionTypeBadgeClass,
} from "@/lib/transaction-badges";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import {
    ArrowDown,
    ArrowUp,
    ArrowUpDown,
    CalendarIcon,
    ChevronLeft,
    ChevronRight,
    Eye,
    FileText,
    Filter,
    Loader2,
    MoreVertical,
    Search,
    Trash2,
    X,
} from "lucide-react";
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
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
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
import { useTransactionDetailsModal } from "@/hooks/transaction-details-modal";
import { useAddPaymentModal } from "@/hooks/add-payment-modal";
import { useUploadTransactionsModal } from "@/hooks/upload-transactions-modal";
import { useUploadProjectTransactionsModal } from "@/hooks/upload-project-transactions-modal";
import { Id } from "../../../convex/_generated/dataModel";
import { toast } from "sonner";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Calendar } from "@/components/ui/calendar";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { type DateRange } from "react-day-picker";
import AssignProviderDialog from "@/components/providers/AssignProviderDialog";
import { InvoiceIntakeDialog } from "@/components/invoices/InvoiceIntakeDialog";
import { AddTransactionMenu } from "@/components/transactions/AddTransactionMenu";
import { TransactionModalUrlSync } from "@/components/transactions/TransactionModalUrlSync";
import { isTransactionDocumentsFilterValue } from "@/lib/deepLinks";
import { useSearchParams } from "react-router";

const EXTRA_COLUMNS = [
    { id: "tipoPago", label: "Tipo de pago" },
    { id: "categoria", label: "Categoría" },
    { id: "moneda", label: "Moneda" },
    { id: "conceptos", label: "Conceptos" },
    { id: "docs", label: "Docs" },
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

export default function TransaccionesTablePage() {
    const isMobile = useIsMobile();
    const [searchParams, setSearchParams] = useSearchParams();

    const initialSearch = searchParams.get("q") || searchParams.get("concepto") || "";
    const initialProyecto = readUrlParam(searchParams, "proyecto", "");
    const initialProveedor = readUrlParam(searchParams, "proveedor", "all");
    const initialStatus = readUrlParam(searchParams, "status", "all");
    const initialTipoPago = readUrlParam(searchParams, "tipo_pago", "all");
    const initialCategoria = readUrlParam(searchParams, "categoria", "all");
    const initialMoneda = readUrlParam(searchParams, "moneda", "all");
    const initialMinAmount = readUrlParam(searchParams, "min", "");
    const initialMaxAmount = readUrlParam(searchParams, "max", "");
    const initialFrom = searchDate(searchParams.get("desde"));
    const initialTo = searchDate(searchParams.get("hasta"));
    const initialInvoiceFrom = searchDate(searchParams.get("fecha_factura_desde"));
    const initialInvoiceTo = searchDate(searchParams.get("fecha_factura_hasta"));
    const initialDocuments = searchParams.get("documentos") === "sin"
        ? "missing"
        : searchParams.get("documentos") === "con" ? "with" : "all";
    const initialSortField = readUrlEnum(searchParams, "sort", ["fecha", "monto_total"] as const, "fecha");
    const initialSortDirection = readUrlEnum(searchParams, "dir", ["asc", "desc"] as const, "desc");
    const initialPage = readUrlPositiveInt(searchParams, "page", 1);
    const initialPageSize = readUrlPositiveInt(searchParams, "pageSize", DEFAULT_PAGE_SIZE, PAGE_SIZE_OPTIONS);

    const [searchTerm, setSearchTerm] = useState(initialSearch);
    const [debouncedSearch, setDebouncedSearch] = useState(initialSearch);
    const [selectedProyecto, setSelectedProyecto] = useState<Id<"desarrollos"> | "">(
        initialProyecto as Id<"desarrollos"> | "",
    );
    const [selectedProveedor, setSelectedProveedor] = useState<string>(initialProveedor);
    const [minAmount, setMinAmount] = useState(initialMinAmount);
    const [maxAmount, setMaxAmount] = useState(initialMaxAmount);
    const [dateRange, setDateRange] = useState<DateRange | undefined>(
        initialFrom || initialTo ? { from: initialFrom, to: initialTo } : undefined,
    );
    const [invoiceDateRange, setInvoiceDateRange] = useState<DateRange | undefined>(
        initialInvoiceFrom || initialInvoiceTo ? { from: initialInvoiceFrom, to: initialInvoiceTo } : undefined,
    );
    const [statusFilter, setStatusFilter] = useState(initialStatus);
    const [tipoPagoFilter, setTipoPagoFilter] = useState(initialTipoPago);
    const [categoriaFilter, setCategoriaFilter] = useState(initialCategoria);
    const [monedaFilter, setMonedaFilter] = useState(initialMoneda);
    const [documentosFilter, setDocumentosFilter] = useState<"all" | "missing" | "with">(initialDocuments);
    const [sortField, setSortField] = useState<"monto_total" | "fecha">(initialSortField);
    const [sortDirection, setSortDirection] = useState<"asc" | "desc">(initialSortDirection);
    const [page, setPage] = useState(initialPage);
    const [pageSize, setPageSize] = useState<number>(initialPageSize);
    const [showFilters, setShowFilters] = useState(
        Boolean(
            initialMinAmount || initialMaxAmount || initialFrom || initialTo ||
            initialInvoiceFrom || initialInvoiceTo || initialStatus !== "all" ||
            initialTipoPago !== "all" || initialCategoria !== "all" ||
            initialMoneda !== "all" || initialDocuments !== "all",
        ),
    );

    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
    const [isDeleting, setIsDeleting] = useState(false);
    const isDeletingRef = useRef(false);
    const [transactionToDelete, setTransactionToDelete] = useState<{
        id: Id<"transacciones">;
        factura?: string;
        montoTotal: number;
        moneda?: string;
        proveedorNombre: string;
    } | null>(null);
    const [selectedTransactionIds, setSelectedTransactionIds] = useState<Set<Id<"transacciones">>>(new Set());
    const [bulkAssignOpen, setBulkAssignOpen] = useState(false);
    const [invoiceOpen, setInvoiceOpen] = useState(false);
    const [paymentProjectPickerOpen, setPaymentProjectPickerOpen] = useState(false);
    const [paymentProjectId, setPaymentProjectId] = useState<Id<"desarrollos"> | "">("");

    const extraColumns = useOptionalTableColumns(EXTRA_COLUMNS, { storageKey: "transacciones-global" });
    const addPaymentModal = useAddPaymentModal();
    const uploadTransactionsModal = useUploadTransactionsModal();
    const uploadProjectTransactionsModal = useUploadProjectTransactionsModal();
    const detailsModal = useTransactionDetailsModal();

    useEffect(() => {
        const timeout = window.setTimeout(() => setDebouncedSearch(searchTerm), 300);
        return () => window.clearTimeout(timeout);
    }, [searchTerm]);

    const filterResetKey = [
        debouncedSearch.trim(),
        selectedProyecto,
        selectedProveedor,
        minAmount,
        maxAmount,
        dateRange?.from?.getTime() ?? "",
        dateRange?.to?.getTime() ?? "",
        invoiceDateRange?.from?.getTime() ?? "",
        invoiceDateRange?.to?.getTime() ?? "",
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
            setSelectedTransactionIds(new Set());
        }
    }, [filterResetKey]);

    useEffect(() => {
        syncUrlParams(
            setSearchParams,
            {
                q: debouncedSearch.trim(),
                concepto: debouncedSearch.trim() ? undefined : "",
                proyecto: selectedProyecto,
                proveedor: selectedProveedor,
                min: minAmount.trim(),
                max: maxAmount.trim(),
                desde: dateRange?.from ? format(dateRange.from, "yyyy-MM-dd") : "",
                hasta: dateRange?.to ? format(dateRange.to, "yyyy-MM-dd") : "",
                fecha_factura_desde: invoiceDateRange?.from ? format(invoiceDateRange.from, "yyyy-MM-dd") : "",
                fecha_factura_hasta: invoiceDateRange?.to ? format(invoiceDateRange.to, "yyyy-MM-dd") : "",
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
                proveedor: "all",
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
        selectedProyecto,
        selectedProveedor,
        minAmount,
        maxAmount,
        dateRange?.from,
        dateRange?.to,
        invoiceDateRange?.from,
        invoiceDateRange?.to,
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
    const proyectos = useQuery(api.desarrollos.getAll);
    const proveedores = useQuery(api.proveedores.getAll);
    const deleteTransaction = useMutation(api.transacciones.deleteTransaction);

    const tableFilters = useMemo(
        () => ({
            proyecto_id: selectedProyecto || undefined,
            search: debouncedSearch.trim() || undefined,
            minAmount: parseOptionalAmount(minAmount),
            maxAmount: parseOptionalAmount(maxAmount),
            dateFrom: dateRange?.from ? format(dateRange.from, "yyyy-MM-dd") : undefined,
            dateTo: dateRange?.to ? format(dateRange.to, "yyyy-MM-dd") : undefined,
            invoiceDateFrom: invoiceDateRange?.from ? format(invoiceDateRange.from, "yyyy-MM-dd") : undefined,
            invoiceDateTo: invoiceDateRange?.to ? format(invoiceDateRange.to, "yyyy-MM-dd") : undefined,
            status: statusFilter === "all" ? undefined : statusFilter,
            tipoPago: tipoPagoFilter === "all" ? undefined : tipoPagoFilter,
            categoria: categoriaFilter === "all" ? undefined : categoriaFilter,
            moneda: monedaFilter === "all" ? undefined : monedaFilter,
            proveedorId: selectedProveedor === "all" ? undefined : selectedProveedor,
            missingDocuments: documentosFilter === "missing"
                ? true
                : documentosFilter === "with" ? false : undefined,
        }),
        [
            selectedProyecto,
            debouncedSearch,
            minAmount,
            maxAmount,
            dateRange?.from,
            dateRange?.to,
            invoiceDateRange?.from,
            invoiceDateRange?.to,
            statusFilter,
            tipoPagoFilter,
            categoriaFilter,
            monedaFilter,
            selectedProveedor,
            documentosFilter,
        ],
    );

    const transaccionesPage = useQuery(api.transacciones.listTableGlobal, {
        ...tableFilters,
        page,
        pageSize,
        sortField,
        sortDirection,
    });

    const transacciones = transaccionesPage?.items ?? [];
    const matchedCount = transaccionesPage?.total ?? 0;
    const matchedAmount = transaccionesPage?.matchedAmount ?? 0;
    const currentPage = transaccionesPage?.page ?? page;
    const currentPageSize = transaccionesPage?.pageSize ?? pageSize;
    const totalPages = transaccionesPage?.totalPages ?? 1;
    const isLoadingFirstPage = transaccionesPage === undefined;

    const canCreateTransactions = Boolean(currentUser && currentUser.role !== "viewer");

    const hasActiveFilters = Boolean(
        searchTerm.trim() ||
        selectedProyecto ||
        selectedProveedor !== "all" ||
        minAmount ||
        maxAmount ||
        dateRange?.from ||
        dateRange?.to ||
        invoiceDateRange?.from ||
        invoiceDateRange?.to ||
        statusFilter !== "all" ||
        tipoPagoFilter !== "all" ||
        categoriaFilter !== "all" ||
        monedaFilter !== "all" ||
        documentosFilter !== "all",
    );

    const clearFilters = () => {
        setSearchTerm("");
        setDebouncedSearch("");
        setSelectedProyecto("");
        setSelectedProveedor("all");
        setMinAmount("");
        setMaxAmount("");
        setDateRange(undefined);
        setInvoiceDateRange(undefined);
        setStatusFilter("all");
        setTipoPagoFilter("all");
        setCategoriaFilter("all");
        setMonedaFilter("all");
        setDocumentosFilter("all");
        setSortField("fecha");
        setSortDirection("desc");
        setPage(1);
    };

    const toggleSort = (field: "monto_total" | "fecha") => {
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
        if (selectedProyecto) {
            const projectLabel = proyectos?.find((p) => p._id === selectedProyecto)?.nombre || "Proyecto";
            chips.push({
                id: "proyecto",
                label: `Proyecto: ${projectLabel}`,
                onRemove: () => setSelectedProyecto(""),
            });
        }
        if (selectedProveedor !== "all") {
            const providerLabel = selectedProveedor === "unassigned"
                ? "Sin proveedor"
                : proveedores?.find((p) => p._id === selectedProveedor)?.razon_social || "Proveedor";
            chips.push({
                id: "proveedor",
                label: `Proveedor: ${providerLabel}`,
                onRemove: () => setSelectedProveedor("all"),
            });
        }
        if (minAmount) {
            chips.push({ id: "min", label: `Mín: ${minAmount}`, onRemove: () => setMinAmount("") });
        }
        if (maxAmount) {
            chips.push({ id: "max", label: `Máx: ${maxAmount}`, onRemove: () => setMaxAmount("") });
        }
        if (dateRange?.from || dateRange?.to) {
            const fromStr = dateRange?.from ? format(dateRange.from, "dd/MM/yyyy") : "…";
            const toStr = dateRange?.to ? format(dateRange.to, "dd/MM/yyyy") : "…";
            chips.push({
                id: "date",
                label: `Fecha: ${fromStr} - ${toStr}`,
                onRemove: () => setDateRange(undefined),
            });
        }
        if (invoiceDateRange?.from || invoiceDateRange?.to) {
            const fromStr = invoiceDateRange?.from ? format(invoiceDateRange.from, "dd/MM/yyyy") : "…";
            const toStr = invoiceDateRange?.to ? format(invoiceDateRange.to, "dd/MM/yyyy") : "…";
            chips.push({
                id: "invoiceDate",
                label: `Fecha factura: ${fromStr} - ${toStr}`,
                onRemove: () => setInvoiceDateRange(undefined),
            });
        }
        if (statusFilter !== "all") {
            chips.push({ id: "status", label: `Estado: ${statusFilter}`, onRemove: () => setStatusFilter("all") });
        }
        if (tipoPagoFilter !== "all") {
            chips.push({ id: "tipoPago", label: `Tipo: ${tipoPagoFilter}`, onRemove: () => setTipoPagoFilter("all") });
        }
        if (categoriaFilter !== "all") {
            chips.push({ id: "categoria", label: `Categoría: ${categoriaFilter}`, onRemove: () => setCategoriaFilter("all") });
        }
        if (monedaFilter !== "all") {
            chips.push({ id: "moneda", label: `Moneda: ${monedaFilter}`, onRemove: () => setMonedaFilter("all") });
        }
        if (documentosFilter !== "all") {
            chips.push({
                id: "documentos",
                label: documentosFilter === "missing" ? "Sin documentos" : "Con documentos",
                onRemove: () => setDocumentosFilter("all"),
            });
        }
        return chips;
    }, [
        searchTerm,
        selectedProyecto,
        proyectos,
        selectedProveedor,
        proveedores,
        minAmount,
        maxAmount,
        dateRange?.from,
        dateRange?.to,
        invoiceDateRange?.from,
        invoiceDateRange?.to,
        statusFilter,
        tipoPagoFilter,
        categoriaFilter,
        monedaFilter,
        documentosFilter,
    ]);

    const handleAddPayment = () => {
        if (selectedProyecto) {
            addPaymentModal.onOpen({ projectId: selectedProyecto });
            return;
        }
        setPaymentProjectId("");
        setPaymentProjectPickerOpen(true);
    };

    const handleUploadExcel = () => {
        if (selectedProyecto) {
            const proyecto = proyectos?.find((item) => item._id === selectedProyecto);
            if (proyecto) {
                uploadProjectTransactionsModal.onOpen(proyecto._id, proyecto.nombre);
                return;
            }
        }
        uploadTransactionsModal.onOpen();
    };

    const handleConfirmPaymentProject = () => {
        if (!paymentProjectId) return;
        addPaymentModal.onOpen({ projectId: paymentProjectId });
        setPaymentProjectPickerOpen(false);
        setPaymentProjectId("");
    };

    const handleDelete = async () => {
        if (!transactionToDelete || isDeletingRef.current) return;

        isDeletingRef.current = true;
        setIsDeleting(true);
        try {
            await deleteTransaction({ id: transactionToDelete.id });
            toast.success("Transacción eliminada", {
                description: "La transacción y sus conceptos han sido eliminados exitosamente.",
            });
            setDeleteDialogOpen(false);
            setTransactionToDelete(null);
        } catch (error) {
            console.error("Error deleting transaction:", error);
            toast.error("Error al eliminar", {
                description: error instanceof Error ? error.message : "No se pudo eliminar la transacción.",
            });
        } finally {
            isDeletingRef.current = false;
            setIsDeleting(false);
        }
    };

    const openDeleteDialog = (transaccion: {
        _id: Id<"transacciones">;
        factura?: string;
        monto_total: number;
        moneda?: string;
        proveedor?: { razon_social: string } | null;
    }) => {
        setTransactionToDelete({
            id: transaccion._id,
            factura: transaccion.factura,
            montoTotal: transaccion.monto_total,
            moneda: transaccion.moneda,
            proveedorNombre: transaccion.proveedor?.razon_social || "Sin proveedor",
        });
        setDeleteDialogOpen(true);
    };

    const toggleSelectedTransaction = (transactionId: Id<"transacciones">, checked: boolean) => {
        setSelectedTransactionIds((current) => {
            const next = new Set(current);
            if (checked) next.add(transactionId);
            else next.delete(transactionId);
            return next;
        });
    };

    const visibleTransactionIds = transacciones.map((transaction) => transaction._id);
    const allVisibleSelected = visibleTransactionIds.length > 0 &&
        visibleTransactionIds.every((id) => selectedTransactionIds.has(id));
    const tableColSpan = 8 + extraColumns.visibleCount;
    const toggleAllVisible = (checked: boolean) => {
        setSelectedTransactionIds((current) => {
            const next = new Set(current);
            for (const id of visibleTransactionIds) {
                if (checked) next.add(id);
                else next.delete(id);
            }
            return next;
        });
    };

    return (
        <div className="flex min-h-[calc(100dvh-2.5rem)] flex-col lg:h-[calc(100dvh-2.5rem)] bg-card">
            <div className="max-w-full mx-auto flex min-h-0 w-full flex-1 flex-col text-left">
                <div className="flex shrink-0 flex-col gap-3 px-4 pt-6 sm:px-6 lg:px-8">
                    <div className="mb-1 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                        <div className="min-w-0">
                            <h1 className="mb-2 break-words text-3xl font-normal text-foreground">Transacciones</h1>
                            <p className="text-sm text-muted-foreground">
                                Consulta y gestiona todas las transacciones registradas en el sistema
                            </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <AddTransactionMenu
                                visible={canCreateTransactions}
                                onAddPayment={handleAddPayment}
                                onUploadExcel={handleUploadExcel}
                                onUploadInvoice={() => setInvoiceOpen(true)}
                            />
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

                    {/* Search, Scope Selectors & Toolbar */}
                    <div data-viewer-readonly-allow="true" className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-[minmax(220px,1.4fr)_minmax(180px,1fr)_minmax(180px,1fr)_auto]">
                        <div className="relative md:col-span-2 xl:col-span-1">
                            <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle-foreground" aria-hidden="true" />
                            <Input
                                type="search"
                                aria-label="Buscar transacciones"
                                placeholder="Buscar por factura, concepto, proyecto o proveedor..."
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                className="h-11 rounded-none border-border-strong pl-10"
                            />
                        </div>

                        <Select
                            value={selectedProyecto || "all"}
                            onValueChange={(value) => {
                                setSelectedProyecto(value === "all" ? "" : (value as Id<"desarrollos">));
                            }}
                        >
                            <SelectTrigger aria-label="Filtrar por proyecto" className="h-11 rounded-none">
                                <SelectValue placeholder="Todos los proyectos" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">Todos los proyectos</SelectItem>
                                {proyectos?.map((proyecto) => (
                                    <SelectItem key={proyecto._id} value={proyecto._id}>
                                        {proyecto.nombre}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>

                        <Select
                            value={selectedProveedor}
                            onValueChange={setSelectedProveedor}
                        >
                            <SelectTrigger aria-label="Filtrar por proveedor" className="h-11 rounded-none">
                                <SelectValue placeholder="Todos los proveedores" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">Todos los proveedores</SelectItem>
                                <SelectItem value="unassigned">Sin proveedor</SelectItem>
                                {proveedores?.map((proveedor) => (
                                    <SelectItem key={proveedor._id} value={proveedor._id}>
                                        {proveedor.razon_social}{proveedor.is_archived ? " (Archivado)" : ""}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>

                        <div className="flex flex-wrap items-center gap-2">
                            <Button
                                type="button"
                                variant={showFilters ? "default" : "outline"}
                                size="sm"
                                aria-expanded={showFilters}
                                aria-controls={showFilters ? "global-transaction-filters" : undefined}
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
                            id="global-transaction-filters"
                            data-viewer-readonly-allow="true"
                            className="space-y-4 border border-border bg-background p-3 sm:p-4"
                        >
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                                <div className="space-y-2">
                                    <label htmlFor="global-tx-min-amount" className="text-sm font-medium text-foreground">Monto mínimo</label>
                                    <Input
                                        id="global-tx-min-amount"
                                        type="number"
                                        placeholder="0.00"
                                        value={minAmount}
                                        onChange={(e) => setMinAmount(e.target.value)}
                                        className="h-11 rounded-none"
                                    />
                                </div>
                                <div className="space-y-2">
                                    <label htmlFor="global-tx-max-amount" className="text-sm font-medium text-foreground">Monto máximo</label>
                                    <Input
                                        id="global-tx-max-amount"
                                        type="number"
                                        placeholder="999999.99"
                                        value={maxAmount}
                                        onChange={(e) => setMaxAmount(e.target.value)}
                                        className="h-11 rounded-none"
                                    />
                                </div>
                                <div className="space-y-2">
                                    <label htmlFor="global-tx-date-range" className="text-sm font-medium text-foreground">Fecha de pago</label>
                                    <DropdownMenu modal={false}>
                                        <DropdownMenuTrigger asChild>
                                            <Button
                                                variant="outline"
                                                id="global-tx-date-range"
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
                                <div className="space-y-2">
                                    <label htmlFor="global-tx-invoice-date-range" className="text-sm font-medium text-foreground">Fecha de factura</label>
                                    <DropdownMenu modal={false}>
                                        <DropdownMenuTrigger asChild>
                                            <Button
                                                variant="outline"
                                                id="global-tx-invoice-date-range"
                                                className="h-auto min-h-11 w-full justify-start whitespace-normal px-3 text-left font-normal"
                                            >
                                                <CalendarIcon className="mr-2 h-4 w-4 shrink-0" />
                                                {invoiceDateRange?.from ? (
                                                    invoiceDateRange.to ? (
                                                        <>
                                                            {format(invoiceDateRange.from, "dd MMM yyyy", { locale: es })} - {format(invoiceDateRange.to, "dd MMM yyyy", { locale: es })}
                                                        </>
                                                    ) : (
                                                        format(invoiceDateRange.from, "dd MMM yyyy", { locale: es })
                                                    )
                                                ) : invoiceDateRange?.to ? (
                                                    <>Hasta {format(invoiceDateRange.to, "dd MMM yyyy", { locale: es })}</>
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
                                                defaultMonth={invoiceDateRange?.from}
                                                selected={invoiceDateRange}
                                                onSelect={setInvoiceDateRange}
                                                numberOfMonths={isMobile ? 1 : 2}
                                            />
                                        </DropdownMenuContent>
                                    </DropdownMenu>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
                                <div className="min-w-0 space-y-2">
                                    <label htmlFor="global-tx-status" className="text-sm font-medium text-foreground">Estado</label>
                                    <Select value={statusFilter} onValueChange={setStatusFilter}>
                                        <SelectTrigger id="global-tx-status" className="h-11 rounded-none">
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
                                    <label htmlFor="global-tx-payment-type" className="text-sm font-medium text-foreground">Tipo de pago</label>
                                    <Select value={tipoPagoFilter} onValueChange={setTipoPagoFilter}>
                                        <SelectTrigger id="global-tx-payment-type" className="h-11 rounded-none">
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
                                    <label htmlFor="global-tx-category" className="text-sm font-medium text-foreground">Categoría</label>
                                    <Select value={categoriaFilter} onValueChange={setCategoriaFilter}>
                                        <SelectTrigger id="global-tx-category" className="h-11 rounded-none">
                                            <SelectValue placeholder="Todas" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="all">Todas</SelectItem>
                                            <SelectItem value="anticipo">Anticipo</SelectItem>
                                            <SelectItem value="material">Material</SelectItem>
                                            <SelectItem value="estimacion">Estimación</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="min-w-0 space-y-2">
                                    <label htmlFor="global-tx-currency" className="text-sm font-medium text-foreground">Moneda</label>
                                    <Select value={monedaFilter} onValueChange={setMonedaFilter}>
                                        <SelectTrigger id="global-tx-currency" className="h-11 rounded-none">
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
                                    <label htmlFor="global-tx-documents" className="text-sm font-medium text-foreground">Documentos</label>
                                    <Select
                                        value={documentosFilter}
                                        onValueChange={(value) => setDocumentosFilter(value as "all" | "missing" | "with")}
                                    >
                                        <SelectTrigger id="global-tx-documents" className="h-11 rounded-none">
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

                    {selectedTransactionIds.size > 0 && canCreateTransactions && (
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-3 border bg-background px-4 py-3">
                            <span className="text-sm text-muted-foreground">
                                {selectedTransactionIds.size} transacciones seleccionadas
                            </span>
                            <div className="flex gap-2">
                                <Button variant="outline" size="sm" onClick={() => setSelectedTransactionIds(new Set())}>
                                    Limpiar
                                </Button>
                                <Button size="sm" onClick={() => setBulkAssignOpen(true)}>
                                    Asignar proveedor
                                </Button>
                            </div>
                        </div>
                    )}
                </div>

                {/* Table */}
                <div className="mt-2 min-h-0 max-w-full flex-1 overflow-auto border-y border-border">
                    <Table mobileSummary={[]}
                        className={cn(
                            "w-full border-separate border-spacing-0",
                            extraColumns.visibleCount > 0 ? "min-w-[90rem]" : "min-w-[56rem]",
                        )}
                    >
                        <thead className="sticky top-0 z-20 bg-card">
                            <tr>
                                <th className="sticky left-0 z-30 w-12 min-w-12 bg-card px-4 py-4 text-center border-b border-r border-border">
                                    <input
                                        type="checkbox"
                                        aria-label="Seleccionar transacciones visibles"
                                        checked={allVisibleSelected}
                                        disabled={!canCreateTransactions || visibleTransactionIds.length === 0}
                                        onChange={(event) => toggleAllVisible(event.target.checked)}
                                    />
                                </th>
                                <th className="sticky left-12 z-30 min-w-56 w-56 bg-card px-6 py-4 text-left text-sm font-normal text-muted-foreground border-b border-r border-border">
                                    Proyecto
                                </th>
                                <th className="min-w-44 px-6 py-4 text-left text-sm font-normal text-muted-foreground border-b border-r border-border">
                                    Proveedor
                                </th>
                                <th className="min-w-40 px-6 py-4 text-left text-sm font-normal text-muted-foreground border-b border-r border-border">
                                    Factura
                                </th>
                                <th className="min-w-32 whitespace-nowrap px-6 py-4 text-left text-sm font-normal text-muted-foreground border-b border-r border-border">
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
                                <th className="min-w-28 px-6 py-4 text-left text-sm font-normal text-muted-foreground border-b border-r border-border">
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
                                    <th className="min-w-32 px-6 py-4 text-left text-sm font-normal text-muted-foreground border-b border-r border-border">
                                        Tipo de pago
                                    </th>
                                )}
                                {extraColumns.isVisible("categoria") && (
                                    <th className="min-w-28 px-6 py-4 text-left text-sm font-normal text-muted-foreground border-b border-r border-border">
                                        Categoría
                                    </th>
                                )}
                                <th className="min-w-28 px-6 py-4 text-left text-sm font-normal text-muted-foreground border-b border-r border-border">
                                    Status
                                </th>
                                {extraColumns.isVisible("moneda") && (
                                    <th className="min-w-24 px-6 py-4 text-left text-sm font-normal text-muted-foreground border-b border-r border-border">
                                        Moneda
                                    </th>
                                )}
                                {extraColumns.isVisible("conceptos") && (
                                    <th className="min-w-24 px-6 py-4 text-left text-sm font-normal text-muted-foreground border-b border-r border-border">
                                        Conceptos
                                    </th>
                                )}
                                {extraColumns.isVisible("docs") && (
                                    <th className="min-w-20 px-6 py-4 text-left text-sm font-normal text-muted-foreground border-b border-r border-border">
                                        Docs
                                    </th>
                                )}
                                <th className="w-14 min-w-14 px-6 py-4 text-left text-sm font-normal text-muted-foreground border-b border-border"></th>
                            </tr>
                        </thead>
                        <tbody>
                            {isLoadingFirstPage ? (
                                <tr>
                                    <td colSpan={tableColSpan} className="px-6 py-12 text-center text-muted-foreground">
                                        Cargando transacciones...
                                    </td>
                                </tr>
                            ) : transacciones.length === 0 ? (
                                <tr>
                                    <td colSpan={tableColSpan} className="px-6 py-12 text-center text-muted-foreground">
                                        No se encontraron transacciones
                                    </td>
                                </tr>
                            ) : (
                                transacciones.map((transaccion) => (
                                    <tr
                                        key={transaccion._id}
                                        className="group hover:bg-background transition-colors"
                                    >
                                        <td className="sticky left-0 z-10 w-12 min-w-12 bg-card px-4 py-4 text-center border-b border-r border-border group-hover:bg-background">
                                            <input
                                                type="checkbox"
                                                aria-label={`Seleccionar transacción ${transaccion.factura || transaccion._id}`}
                                                checked={selectedTransactionIds.has(transaccion._id)}
                                                disabled={!canCreateTransactions}
                                                onChange={(event) => toggleSelectedTransaction(transaccion._id, event.target.checked)}
                                            />
                                        </td>
                                        <td className="sticky left-12 z-10 min-w-56 w-56 bg-card px-6 py-4 border-b border-r border-border group-hover:bg-background">
                                            <div className="truncate text-sm font-medium text-foreground">
                                                {transaccion.proyectoNombre || "-"}
                                            </div>
                                        </td>
                                        <td className="px-6 py-4 border-b border-r border-border">
                                            <div className="text-left">
                                                <span className="block truncate text-sm font-medium text-foreground">
                                                    {transaccion.proveedor?.razon_social || "Sin proveedor"}
                                                </span>
                                                {transaccion.proveedor && (
                                                    <span className="block text-xs text-muted-foreground">
                                                        {transaccion.proveedor.is_archived
                                                            ? "Archivado"
                                                            : transaccion.proveedor.tipo === "generico"
                                                            ? "Genérico"
                                                            : transaccion.proveedor.is_complete ? "Completo" : "Incompleto"}
                                                    </span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="px-6 py-4 border-b border-r border-border">
                                            {transaccion.factura ? (
                                                <button
                                                    type="button"
                                                    data-viewer-readonly-allow="true"
                                                    className="flex min-w-0 items-center gap-2 text-left text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                                                    onClick={() => detailsModal.onOpen(transaccion._id)}
                                                    aria-label={`Ver detalle de la factura ${transaccion.factura}`}
                                                >
                                                    <FileText className="h-4 w-4 shrink-0 text-subtle-foreground" aria-hidden="true" />
                                                    <span className="truncate text-sm font-medium">
                                                        {transaccion.factura}
                                                    </span>
                                                </button>
                                            ) : (
                                                <span className="text-sm text-subtle-foreground">-</span>
                                            )}
                                        </td>
                                        <td className="whitespace-nowrap px-6 py-4 text-sm font-semibold text-foreground border-b border-r border-border">
                                            {formatCurrency(transaccion.monto_total)}
                                        </td>
                                        <td className="whitespace-nowrap px-6 py-4 text-sm text-muted-foreground border-b border-r border-border">
                                            {formatDate(transaccion.fecha, { fallback: "-" })}
                                        </td>
                                        {extraColumns.isVisible("tipoPago") && (
                                            <td className="px-6 py-4 border-b border-r border-border">
                                                <Badge
                                                    variant="outline"
                                                    className={`${getTransactionTypeBadgeClass(
                                                        transaccion.tipo_pago
                                                    )} px-3 py-1 text-xs font-normal capitalize rounded-none`}
                                                >
                                                    {transaccion.tipo_pago || "-"}
                                                </Badge>
                                            </td>
                                        )}
                                        {extraColumns.isVisible("categoria") && (
                                            <td className="px-6 py-4 border-b border-r border-border">
                                                {transaccion.categoria ? (
                                                    <Badge
                                                        variant="outline"
                                                        className={`${getTransactionCategoryBadgeClass(
                                                            transaccion.categoria
                                                        )} px-3 py-1 text-xs font-normal capitalize rounded-none`}
                                                    >
                                                        {transaccion.categoria}
                                                    </Badge>
                                                ) : (
                                                    <span className="text-sm text-subtle-foreground">-</span>
                                                )}
                                            </td>
                                        )}
                                        <td className="px-6 py-4 border-b border-r border-border">
                                            <Badge
                                                variant="outline"
                                                className={`${getTransactionStatusBadgeClass(
                                                    transaccion.status
                                                )} px-3 py-1 text-xs font-normal rounded-none`}
                                            >
                                                {transaccion.status || "-"}
                                            </Badge>
                                        </td>
                                        {extraColumns.isVisible("moneda") && (
                                            <td className="px-6 py-4 border-b border-r border-border">
                                                <Badge
                                                    variant="outline"
                                                    className={`${getTransactionCurrencyBadgeClass(
                                                        transaccion.moneda
                                                    )} px-2 py-1 text-xs font-medium rounded-none`}
                                                >
                                                    {transaccion.moneda || "MXN"}
                                                </Badge>
                                            </td>
                                        )}
                                        {extraColumns.isVisible("conceptos") && (
                                            <td className="px-6 py-4 text-sm text-center text-foreground border-b border-r border-border">
                                                <Badge variant="outline" className="px-2 py-1 text-xs">
                                                    {transaccion.lineItemsCount || 0}
                                                </Badge>
                                            </td>
                                        )}
                                        {extraColumns.isVisible("docs") && (
                                            <td className="px-6 py-4 text-sm text-center text-foreground border-b border-r border-border">
                                                <Badge variant="outline" className="px-2 py-1 text-xs">
                                                    {transaccion.documentsCount || 0}
                                                </Badge>
                                            </td>
                                        )}
                                        <td className="px-6 py-4 border-b border-border">
                                            <DropdownMenu>
                                                <DropdownMenuTrigger asChild>
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        data-viewer-readonly-allow="true"
                                                        className="h-8 w-8 text-muted-foreground hover:text-foreground"
                                                        aria-label={`Acciones para ${transaccion.factura || "la transacción"}`}
                                                    >
                                                        <MoreVertical className="h-4 w-4" />
                                                    </Button>
                                                </DropdownMenuTrigger>
                                                <DropdownMenuContent align="end" className="w-60 rounded-none p-1.5">
                                                    <DropdownMenuItem className="h-9 rounded-none" onSelect={() => detailsModal.onOpen(transaccion._id)}>
                                                        <Eye />
                                                        Ver detalles
                                                    </DropdownMenuItem>
                                                    {canCreateTransactions && (
                                                        <>
                                                            <DropdownMenuSeparator />
                                                            <DropdownMenuItem
                                                                variant="destructive"
                                                                className="h-9 rounded-none"
                                                                onSelect={() => openDeleteDialog(transaccion)}
                                                            >
                                                                <Trash2 />
                                                                Eliminar
                                                            </DropdownMenuItem>
                                                        </>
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
                        className="flex shrink-0 flex-col flex-wrap gap-3 px-4 py-4 text-sm text-muted-foreground sm:px-6 md:flex-row md:items-center md:justify-between lg:px-8"
                    >
                        <div className="flex flex-wrap items-center gap-3">
                            <span>
                                {matchedCount === 0
                                    ? "Sin transacciones"
                                    : `Mostrando ${(currentPage - 1) * currentPageSize + 1}-${Math.min(currentPage * currentPageSize, matchedCount)} de ${matchedCount} transacciones`}
                            </span>
                            <Select
                                value={String(pageSize)}
                                onValueChange={(value) => setPageSize(Number(value))}
                            >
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
                            <nav aria-label="Paginación de transacciones" className="flex items-center justify-between gap-1 sm:justify-start">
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
            <AlertDialog
                open={deleteDialogOpen}
                onOpenChange={(open) => {
                    if (isDeleting) return;
                    setDeleteDialogOpen(open);
                    if (!open) setTransactionToDelete(null);
                }}
            >
                <AlertDialogContent className="max-w-md gap-0 overflow-hidden rounded-none p-0">
                    <AlertDialogHeader className="border-b border-border px-6 py-5 pr-12">
                        <AlertDialogTitle className="text-lg font-medium">¿Eliminar transacción?</AlertDialogTitle>
                        <AlertDialogDescription className="pt-1 leading-6">
                            {transactionToDelete && (
                                <span className="mb-3 block space-y-1 font-medium text-foreground">
                                    <span className="block">
                                        Factura: {transactionToDelete.factura || "Sin factura"}
                                    </span>
                                    <span className="block">
                                        Monto: {formatCurrency(transactionToDelete.montoTotal)} {transactionToDelete.moneda || "MXN"}
                                    </span>
                                    <span className="block">
                                        Proveedor: {transactionToDelete.proveedorNombre}
                                    </span>
                                </span>
                            )}
                            Esta acción no se puede deshacer. Se eliminará la transacción, todos sus conceptos y documentos asociados de forma permanente.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter className="bg-muted/40 px-6 py-4">
                        <AlertDialogCancel
                            disabled={isDeleting}
                            className="h-9 border-0 bg-transparent px-3 shadow-none hover:bg-muted"
                        >
                            Cancelar
                        </AlertDialogCancel>
                        <AlertDialogAction
                            onClick={(event) => {
                                event.preventDefault();
                                void handleDelete();
                            }}
                            disabled={isDeleting}
                            className="h-9 bg-destructive px-4 text-destructive-foreground shadow-none hover:bg-destructive/90"
                        >
                            {isDeleting ? (
                                <>
                                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                    Eliminando...
                                </>
                            ) : (
                                "Eliminar"
                            )}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
            <AssignProviderDialog
                open={bulkAssignOpen}
                onOpenChange={(open) => {
                    setBulkAssignOpen(open);
                    if (!open) setSelectedTransactionIds(new Set());
                }}
                transactionId={null}
                transactionIds={[...selectedTransactionIds]}
            />
            <InvoiceIntakeDialog
                hideTrigger
                open={invoiceOpen}
                onOpenChange={setInvoiceOpen}
                defaultProjectId={selectedProyecto || undefined}
            />
            <Dialog
                open={paymentProjectPickerOpen}
                onOpenChange={(open) => {
                    setPaymentProjectPickerOpen(open);
                    if (!open) setPaymentProjectId("");
                }}
            >
                <DialogContent data-square-modal="" className="max-w-lg">
                    <DialogHeader>
                        <DialogTitle className="text-2xl font-normal">Agregar pago</DialogTitle>
                        <DialogDescription>
                            Selecciona el proyecto al que pertenece la transacción.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-2 py-2">
                        <Label htmlFor="payment-project">Proyecto *</Label>
                        <Select
                            value={paymentProjectId || undefined}
                            onValueChange={(value) => setPaymentProjectId(value as Id<"desarrollos">)}
                        >
                            <SelectTrigger id="payment-project" className="rounded-none h-11">
                                <SelectValue placeholder="Selecciona un proyecto" />
                            </SelectTrigger>
                            <SelectContent>
                                {proyectos?.map((proyecto) => (
                                    <SelectItem key={proyecto._id} value={proyecto._id}>
                                        {proyecto.nombre}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                    <DialogFooter>
                        <Button
                            type="button"
                            variant="outline"
                            className="rounded-none"
                            onClick={() => setPaymentProjectPickerOpen(false)}
                        >
                            Cancelar
                        </Button>
                        <Button
                            type="button"
                            className="rounded-none"
                            onClick={handleConfirmPaymentProject}
                            disabled={!paymentProjectId}
                        >
                            Continuar
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
            <TransactionModalUrlSync />
        </div>
    );
}
