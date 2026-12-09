import { useState, useEffect, useMemo, useRef } from "react";
import { useParams, useSearchParams } from "react-router";
import { useQuery, useMutation, useAction } from "convex/react";
import { syncTransactionDocuments } from "@/lib/transaction-document-sync";
import { api } from "../../../convex/_generated/api";
import { Input } from "@/components/ui/input";
import { Search, MoreVertical, FileText, ArrowUp, ArrowDown, X, Filter, CalendarIcon, Eye, Files, UserCog, Trash2, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/money";
import { Checkbox } from "@/components/ui/checkbox";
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
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import { InvoiceIntakeDialog } from "@/components/invoices/InvoiceIntakeDialog";
import { AddTransactionMenu } from "@/components/transactions/AddTransactionMenu";
import { ProjectTransactionTools } from "@/components/transactions/ProjectTransactionTools";
import { TransactionModalUrlSync } from "@/components/transactions/TransactionModalUrlSync";
import { isTransactionDocumentsFilterValue } from "@/lib/deepLinks";
import { useUploadProjectTransactionsModal } from "@/hooks/upload-project-transactions-modal";
import { useAddPaymentModal } from "@/hooks/add-payment-modal";

import { Id } from "../../../convex/_generated/dataModel";
import { toast } from "sonner";

import { Calendar } from "@/components/ui/calendar";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { type DateRange } from "react-day-picker";
import AssignProviderDialog from "@/components/providers/AssignProviderDialog";
import { cn } from "@/lib/utils";
import styles from "./ProyectoTransaccionesTablePage.module.css";

function searchDate(value: string | null) {
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
    const parsed = new Date(`${value}T00:00:00`);
    return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

function formatTransactionDate(value: string) {
    const parts = value.split("/").map(Number);
    if (parts.length !== 3 || parts.some((part) => !Number.isFinite(part))) return value;
    const [day, month, year] = parts;
    return new Intl.DateTimeFormat("es-MX", {
        day: "2-digit",
        month: "short",
        year: "numeric",
    }).format(new Date(year, month - 1, day));
}

const PAGE_SIZE_OPTIONS = [25, 50] as const;
const DEFAULT_PAGE_SIZE = 25;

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
    for (let item = start; item <= end; item += 1) {
        pages.push(item);
    }
    if (end < totalPages - 1) pages.push("ellipsis");
    pages.push(totalPages);
    return pages;
}

function pendingChipClass(active: boolean) {
    return cn(
        "inline-flex min-h-11 min-w-0 items-center justify-start gap-1.5 border px-2 py-2 text-left text-xs transition-colors disabled:pointer-events-none disabled:opacity-50 sm:px-3 sm:text-sm",
        active
            ? "border-foreground bg-foreground text-background"
            : "border-border bg-background text-foreground hover:bg-muted",
    );
}

function pendingHeaderCountClass(active: boolean) {
    return cn(
        "ml-2 inline-flex min-w-6 items-center justify-center rounded-none border px-1.5 py-0.5 text-xs font-medium transition-colors",
        active
            ? "border-foreground bg-foreground text-background"
            : "border-border bg-muted text-muted-foreground hover:bg-background hover:text-foreground",
    );
}

function getSelectionScopeKey(parts: Array<string | number | undefined | null>) {
    return parts.map((part) => (part == null ? "" : String(part))).join("\0");
}

const EXTRA_COLUMNS = [
    { id: "tipoPago", label: "Tipo de pago" },
    { id: "moneda", label: "Moneda" },
    { id: "documentos", label: "Documentos" },
] as const;

export default function ProyectoTransaccionesTablePage() {

    const isMobile = useIsMobile();
    const uploadProjectTransactionsModal = useUploadProjectTransactionsModal();
    const addPaymentModal = useAddPaymentModal();
    const currentUser = useQuery(api.users.getCurrentUser);
    const canCreateTransactions = Boolean(currentUser && currentUser.role !== "viewer");
    const canReviewInvoices = currentUser?.role === "admin" || currentUser?.role === "finance";
    const [invoiceOpen, setInvoiceOpen] = useState(false);
    const addTransactionTrigger = useRef<HTMLButtonElement>(null);
    const creationDialogWasOpen = useRef(false);
    const creationDialogOpen = addPaymentModal.isOpen || uploadProjectTransactionsModal.isOpen || invoiceOpen;

    useEffect(() => {
        const shouldRestoreFocus = creationDialogWasOpen.current && !creationDialogOpen;
        creationDialogWasOpen.current = creationDialogOpen;
        if (!shouldRestoreFocus) return;
        // The global creation dialogs unmount after their 200 ms exit animation.
        const timeout = window.setTimeout(() => {
            if (document.activeElement === document.body) addTransactionTrigger.current?.focus();
        }, 250);
        return () => window.clearTimeout(timeout);
    }, [creationDialogOpen]);

    const { proyectoId } = useParams<{ proyectoId: string }>();
    useEffect(() => {
        setInvoiceOpen(false);
        return () => {
            const payment = useAddPaymentModal.getState();
            if (payment.paymentContext?.projectId === proyectoId) payment.onClose();
            const upload = useUploadProjectTransactionsModal.getState();
            if (upload.proyectoId === proyectoId) upload.onClose();
        };
    }, [proyectoId]);
    const [searchParams, setSearchParams] = useSearchParams();
    const initialConcept = searchParams.get("concepto") || searchParams.get("factura") || searchParams.get("categoria_factura") || "";
    const initialStatus = readUrlParam(searchParams, "status", "all");
    const initialCurrency = readUrlParam(searchParams, "moneda", "all");
    const initialProvider = readUrlParam(searchParams, "proveedor", "all");
    const initialDocuments = searchParams.get("documentos") === "sin"
        ? "missing"
        : searchParams.get("documentos") === "con" ? "with" : "all";
    const initialFrom = searchDate(searchParams.get("desde"));
    const initialTo = searchDate(searchParams.get("hasta"));
    const initialInvoiceFrom = searchDate(searchParams.get("fecha_factura_desde"));
    const initialInvoiceTo = searchDate(searchParams.get("fecha_factura_hasta"));
    const initialMinAmount = readUrlParam(searchParams, "min", "");
    const initialMaxAmount = readUrlParam(searchParams, "max", "");
    const initialTipoPago = readUrlParam(searchParams, "tipo_pago", "all");
    const initialCategoria = readUrlParam(searchParams, "categoria", "all");
    const initialSortField = readUrlEnum(searchParams, "sort", ["fecha", "monto_total"] as const, "fecha");
    const initialSortDirection = readUrlEnum(searchParams, "dir", ["asc", "desc"] as const, "desc");
    const initialPage = readUrlPositiveInt(searchParams, "page", 1);
    const initialPageSize = readUrlPositiveInt(searchParams, "pageSize", DEFAULT_PAGE_SIZE, PAGE_SIZE_OPTIONS);
    const [searchTerm, setSearchTerm] = useState(initialConcept);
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
    const [syncingProjectId, setSyncingProjectId] = useState<string | null>(null);
    const isSyncing = syncingProjectId === proyectoId;
    
    // Advanced search filters
    const [minAmount, setMinAmount] = useState<string>(initialMinAmount);
    const [maxAmount, setMaxAmount] = useState<string>(initialMaxAmount);
    const [dateRange, setDateRange] = useState<DateRange | undefined>(
        initialFrom || initialTo ? { from: initialFrom, to: initialTo } : undefined
    );
    const [invoiceDateRange, setInvoiceDateRange] = useState<DateRange | undefined>(
        initialInvoiceFrom || initialInvoiceTo ? { from: initialInvoiceFrom, to: initialInvoiceTo } : undefined
    );
    const [statusFilter, setStatusFilter] = useState<string>(initialStatus);
    const [tipoPagoFilter, setTipoPagoFilter] = useState<string>(initialTipoPago);
    const [categoriaFilter, setCategoriaFilter] = useState<string>(initialCategoria);
    const [monedaFilter, setMonedaFilter] = useState<string>(initialCurrency);
    const [proveedorFilter, setProveedorFilter] = useState<string>(initialProvider);
    const [documentosFilter, setDocumentosFilter] = useState<"all" | "missing" | "with">(initialDocuments);
    const [selectedTransactionIds, setSelectedTransactionIds] = useState<Set<Id<"transacciones">>>(new Set());
    const [selectFilteredPending, setSelectFilteredPending] = useState(false);
    const [bulkAssignOpen, setBulkAssignOpen] = useState(false);
    const [bulkAssignConfirmOpen, setBulkAssignConfirmOpen] = useState(false);
    const [selectionScopeKey, setSelectionScopeKey] = useState(() => getSelectionScopeKey([
        proyectoId,
        initialConcept,
        initialMinAmount,
        initialMaxAmount,
        initialFrom?.getTime(),
        initialTo?.getTime(),
        initialInvoiceFrom?.getTime(),
        initialInvoiceTo?.getTime(),
        initialStatus,
        initialTipoPago,
        initialCategoria,
        initialCurrency,
        initialProvider,
        initialDocuments,
    ]));
    const [sortField, setSortField] = useState<"monto_total" | "fecha">(initialSortField);
    const [sortDirection, setSortDirection] = useState<"asc" | "desc">(initialSortDirection);
    const [page, setPage] = useState(initialPage);
    const [pageSize, setPageSize] = useState<number>(initialPageSize);
    const [debouncedSearch, setDebouncedSearch] = useState(initialConcept);
    const [showFilters, setShowFilters] = useState(
        Boolean(
            initialConcept || initialMinAmount || initialMaxAmount ||
            initialFrom || initialTo || initialInvoiceFrom || initialInvoiceTo ||
            initialStatus !== "all" || initialTipoPago !== "all" || initialCategoria !== "all" ||
            initialCurrency !== "all" || initialProvider !== "all" || initialDocuments !== "all"
        )
    );
    const extraColumns = useOptionalTableColumns(EXTRA_COLUMNS, { storageKey: "proyecto-transacciones" });
    const previousFilterKeyRef = useRef<string | null>(null);

    useEffect(() => {
        const timeout = window.setTimeout(() => setDebouncedSearch(searchTerm), 300);
        return () => window.clearTimeout(timeout);
    }, [searchTerm]);

    const filterResetKey = getSelectionScopeKey([
        debouncedSearch.trim(),
        minAmount,
        maxAmount,
        dateRange?.from?.getTime(),
        dateRange?.to?.getTime(),
        invoiceDateRange?.from?.getTime(),
        invoiceDateRange?.to?.getTime(),
        statusFilter,
        tipoPagoFilter,
        categoriaFilter,
        monedaFilter,
        proveedorFilter,
        documentosFilter,
        sortField,
        sortDirection,
        pageSize,
    ]);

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
                concepto: debouncedSearch.trim(),
                factura: debouncedSearch.trim() ? undefined : "",
                categoria_factura: debouncedSearch.trim() ? undefined : "",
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
                proveedor: proveedorFilter,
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
                proveedor: "all",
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
        invoiceDateRange?.from,
        invoiceDateRange?.to,
        statusFilter,
        tipoPagoFilter,
        categoriaFilter,
        monedaFilter,
        proveedorFilter,
        documentosFilter,
        sortField,
        sortDirection,
        page,
        pageSize,
    ]);

    // Fetch project
    const proyecto = useQuery(api.desarrollos.getById, proyectoId ? { id: proyectoId as Id<"desarrollos"> } : "skip");

    const transactionTotals = useQuery(
        api.transacciones.getTotalsByProyecto,
        proyectoId ? { proyecto_id: proyectoId as Id<"desarrollos"> } : "skip"
    );
    const tableFilters = useMemo(() => {
        if (!proyectoId) return null;
        return {
            proyecto_id: proyectoId as Id<"desarrollos">,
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
            proveedorId: proveedorFilter === "all" ? undefined : proveedorFilter,
            missingDocuments: documentosFilter === "missing"
                ? true
                : documentosFilter === "with" ? false : undefined,
        };
    }, [
        proyectoId,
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
        proveedorFilter,
        documentosFilter,
    ]);

    const transaccionesPage = useQuery(
        api.transacciones.listTableByProyecto,
        tableFilters
            ? {
                ...tableFilters,
                page,
                pageSize,
                sortField,
                sortDirection,
            }
            : "skip"
    );
    const filteredTransactionIds = useQuery(
        api.transacciones.listTableIdsByProyecto,
        selectFilteredPending && tableFilters ? tableFilters : "skip"
    );
    const proveedores = useQuery(
        api.proveedores.getByProyectoWithStats,
        proyectoId ? { proyecto_id: proyectoId as Id<"desarrollos"> } : "skip"
    );

    const deleteTransaction = useMutation(api.transacciones.deleteTransaction);
    const syncTransactionsWithDocuments = useAction(api.sync.verifyTransactionDocuments);

    // Subscribe only to the stable actions. Subscribing this large table to the
    // complete modal stores caused every modal open/close to rerender all rows.
    const openDetailsModal = useTransactionDetailsModal((state) => state.onOpen);

    const transacciones = transaccionesPage?.items ?? [];
    const matchedCount = transaccionesPage?.total ?? 0;
    const currentPage = transaccionesPage?.page ?? page;
    const currentPageSize = transaccionesPage?.pageSize ?? pageSize;
    const totalPages = transaccionesPage?.totalPages ?? 1;
    const missingProviderActive = proveedorFilter === "unassigned";
    const missingDocumentsActive = documentosFilter === "missing";
    const withoutProviderCount = transactionTotals?.withoutProvider ?? 0;
    const withoutDocumentsCount = transactionTotals?.withoutDocuments ?? 0;

    const nextSelectionScopeKey = getSelectionScopeKey([
        proyectoId,
        debouncedSearch,
        minAmount,
        maxAmount,
        dateRange?.from?.getTime(),
        dateRange?.to?.getTime(),
        invoiceDateRange?.from?.getTime(),
        invoiceDateRange?.to?.getTime(),
        statusFilter,
        tipoPagoFilter,
        categoriaFilter,
        monedaFilter,
        proveedorFilter,
        documentosFilter,
    ]);
    if (selectionScopeKey !== nextSelectionScopeKey) {
        setSelectionScopeKey(nextSelectionScopeKey);
        setSelectedTransactionIds(new Set());
        setSelectFilteredPending(false);
        setBulkAssignOpen(false);
        setBulkAssignConfirmOpen(false);
    }

    useEffect(() => {
        if (!selectFilteredPending || filteredTransactionIds === undefined) return;
        setSelectedTransactionIds(new Set(filteredTransactionIds));
        setSelectFilteredPending(false);
    }, [selectFilteredPending, filteredTransactionIds]);

    // Clear all filters
    const clearFilters = () => {
        setSearchTerm("");
        setDebouncedSearch("");
        setMinAmount("");
        setMaxAmount("");
        setDateRange(undefined);
        setInvoiceDateRange(undefined);
        setStatusFilter("all");
        setTipoPagoFilter("all");
        setCategoriaFilter("all");
        setMonedaFilter("all");
        setProveedorFilter("all");
        setDocumentosFilter("all");
        setSortField("fecha");
        setSortDirection("desc");
        setPage(1);
    };
    
    // Toggle sort
    const toggleSort = (field: "monto_total" | "fecha") => {
        if (sortField === field) {
            setSortDirection(prev => prev === "asc" ? "desc" : "asc");
        } else {
            setSortField(field);
            setSortDirection("desc");
        }
    };
    
    // Check if any filter is active
    const hasActiveFilters = Boolean(
        searchTerm || minAmount || maxAmount || dateRange?.from || dateRange?.to ||
        invoiceDateRange?.from || invoiceDateRange?.to ||
        statusFilter !== "all" || tipoPagoFilter !== "all" || categoriaFilter !== "all" ||
        monedaFilter !== "all" || proveedorFilter !== "all" || documentosFilter !== "all"
    );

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
        if (minAmount) {
            chips.push({
                id: "min",
                label: `Mín: ${minAmount}`,
                onRemove: () => setMinAmount(""),
            });
        }
        if (maxAmount) {
            chips.push({
                id: "max",
                label: `Máx: ${maxAmount}`,
                onRemove: () => setMaxAmount(""),
            });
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
            chips.push({
                id: "status",
                label: `Estado: ${statusFilter}`,
                onRemove: () => setStatusFilter("all"),
            });
        }
        if (tipoPagoFilter !== "all") {
            chips.push({
                id: "tipoPago",
                label: `Tipo: ${tipoPagoFilter}`,
                onRemove: () => setTipoPagoFilter("all"),
            });
        }
        if (categoriaFilter !== "all") {
            chips.push({
                id: "categoria",
                label: `Categoría: ${categoriaFilter}`,
                onRemove: () => setCategoriaFilter("all"),
            });
        }
        if (monedaFilter !== "all") {
            chips.push({
                id: "moneda",
                label: `Moneda: ${monedaFilter}`,
                onRemove: () => setMonedaFilter("all"),
            });
        }
        if (proveedorFilter !== "all") {
            const providerLabel = proveedorFilter === "unassigned"
                ? "Sin proveedor"
                : proveedores?.find((p) => p._id === proveedorFilter)?.razon_social || "Proveedor";
            chips.push({
                id: "proveedor",
                label: `Proveedor: ${providerLabel}`,
                onRemove: () => setProveedorFilter("all"),
            });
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
        proveedorFilter,
        proveedores,
        documentosFilter,
    ]);

    const toggleMissingProviderFilter = () => {
        setProveedorFilter(missingProviderActive ? "all" : "unassigned");
    };

    const toggleMissingDocumentsFilter = () => {
        setDocumentosFilter(missingDocumentsActive ? "all" : "missing");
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
    const visibleSelectedCount = visibleTransactionIds.filter((id) => selectedTransactionIds.has(id)).length;
    const hiddenSelectedCount = selectedTransactionIds.size - visibleSelectedCount;
    const allVisibleSelected = visibleTransactionIds.length > 0 &&
        visibleTransactionIds.every((id) => selectedTransactionIds.has(id));
    const tableColSpan = 8 + extraColumns.visibleCount;
    const allFilteredSelected = hasActiveFilters && matchedCount > 0 && selectedTransactionIds.size === matchedCount;
    const showSelectAllFiltered = hasActiveFilters &&
        allVisibleSelected &&
        !allFilteredSelected &&
        matchedCount > visibleTransactionIds.length;
    const toggleAllVisible = (checked: boolean) => {
        if (!checked && allFilteredSelected) {
            setSelectedTransactionIds(new Set());
            return;
        }
        setSelectedTransactionIds((current) => {
            const next = new Set(current);
            for (const id of visibleTransactionIds) {
                if (checked) next.add(id);
                else next.delete(id);
            }
            return next;
        });
    };

    const handleBulkAssignClick = () => {
        if (hiddenSelectedCount > 0) {
            setBulkAssignConfirmOpen(true);
            return;
        }
        setBulkAssignOpen(true);
    };

    const handleSync = async () => {
        if (!proyectoId || !canCreateTransactions || isSyncing) return;

        setSyncingProjectId(proyectoId);
        try {
            await syncTransactionDocuments(cursor => syncTransactionsWithDocuments({
                proyecto_id: proyectoId as Id<"desarrollos">,
                cursor,
            }));
        } catch (error) {
            console.error("Error syncing:", error);
            toast.error("Error al sincronizar", {
                description: error instanceof Error ? error.message : "Ocurrió un error inesperado.",
            });
        } finally {
            setSyncingProjectId((current) => current === proyectoId ? null : current);
        }
    };

    if (!proyecto) {
        return (
            <div className="bg-card min-h-screen flex items-center justify-center">
                <p className="text-muted-foreground">Cargando...</p>
            </div>
        );
    }




    return (
        <div className="flex min-h-[calc(100dvh-2.75rem)] flex-col bg-card lg:h-[calc(100dvh-2.5rem)] lg:min-h-0">
            <div className="mx-auto flex min-h-0 w-full min-w-0 flex-1 flex-col text-left">
                <div className="flex shrink-0 flex-col gap-3 px-3 pb-3 pt-4 sm:px-6 lg:px-8 lg:pt-6">
                    <header className="flex flex-wrap items-start gap-3">
                        <div className="min-w-0 grow basis-full xl:basis-72">
                            <p className="mb-1 text-sm text-muted-foreground">Transacciones</p>
                            <h1 className="text-2xl font-medium leading-tight text-foreground [overflow-wrap:anywhere]">
                                {proyecto.nombre}
                            </h1>
                        </div>
                        <dl className="grid w-full grid-cols-[minmax(0,2fr)_minmax(0,3fr)] divide-x divide-border border border-border bg-background sm:w-80">
                            <div className="px-3 py-2">
                                <dt className="text-xs text-muted-foreground">Registros</dt>
                                <dd className="text-base font-medium tabular-nums [overflow-wrap:anywhere]">
                                    {transactionTotals?.count ?? "—"}
                                </dd>
                            </div>
                            <div className="px-3 py-2">
                                <dt className="text-xs text-muted-foreground">Monto total</dt>
                                <dd className="text-base font-medium tabular-nums [overflow-wrap:anywhere]">
                                    {transactionTotals ? formatCurrency(transactionTotals.amount) : "—"}
                                </dd>
                            </div>
                        </dl>
                        <div className={cn(
                            "flex w-full items-center gap-2 sm:w-auto",
                            canCreateTransactions ? "max-sm:[&>button:first-child]:grow" : "max-sm:justify-end",
                        )}>
                            <AddTransactionMenu
                                key={`add-${proyecto._id}`}
                                primary
                                triggerRef={addTransactionTrigger}
                                visible={canCreateTransactions}
                                onAddPayment={() => addPaymentModal.onOpen({ projectId: proyecto._id })}
                                onUploadExcel={() => uploadProjectTransactionsModal.onOpen(proyecto._id, proyecto.nombre)}
                                onUploadInvoice={() => setInvoiceOpen(true)}
                            />
                            <ProjectTransactionTools
                                key={`tools-${proyecto._id}`}
                                projectId={proyecto._id}
                                canReviewInvoices={canReviewInvoices}
                                canSync={canCreateTransactions}
                                isSyncing={isSyncing}
                                onSync={handleSync}
                            />
                        </div>
                    </header>

                    <div role="group" aria-labelledby="transaction-pending-label" data-viewer-readonly-allow="true" className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] gap-2 sm:flex sm:flex-wrap sm:items-center">
                        <span id="transaction-pending-label" className="col-span-2 text-xs font-medium text-muted-foreground sm:text-sm">Pendientes</span>
                        <button
                            type="button"
                            aria-pressed={missingProviderActive}
                            onClick={toggleMissingProviderFilter}
                            disabled={!missingProviderActive && withoutProviderCount === 0 && transactionTotals != null}
                            className={pendingChipClass(missingProviderActive)}
                        >
                            <UserCog className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span><strong className="font-medium tabular-nums">{transactionTotals ? withoutProviderCount : "—"}</strong> sin proveedor</span>
                        </button>
                        <button
                            type="button"
                            aria-pressed={missingDocumentsActive}
                            onClick={toggleMissingDocumentsFilter}
                            disabled={!missingDocumentsActive && withoutDocumentsCount === 0 && transactionTotals != null}
                            className={pendingChipClass(missingDocumentsActive)}
                        >
                            <Files className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span><strong className="font-medium tabular-nums">{transactionTotals ? withoutDocumentsCount : "—"}</strong> sin documentos</span>
                        </button>
                    </div>

                    <div data-viewer-readonly-allow="true" className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
                        <div className="relative min-w-0 flex-1">
                            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                            <Input
                                type="search"
                                aria-label="Buscar transacciones"
                                placeholder="Buscar transacciones"
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                className="h-11 rounded-none border-border-strong pl-9"
                            />
                        </div>
                        <div className="flex flex-wrap items-center gap-2 max-sm:[&>button]:flex-1">
                            <Button
                                type="button"
                                variant={showFilters ? "default" : "outline"}
                                size="sm"
                                aria-expanded={showFilters}
                                aria-controls={showFilters ? "transaction-filters" : undefined}
                                onClick={() => setShowFilters(!showFilters)}
                                className="h-11 text-sm"
                            >
                                <Filter aria-hidden="true" />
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
                                    aria-label="Limpiar filtros"
                                    onClick={clearFilters}
                                    className="h-11 text-sm text-muted-foreground hover:text-foreground"
                                >
                                    <X aria-hidden="true" />
                                    Limpiar
                                </Button>
                            )}
                        </div>
                    </div>

                    <ActiveFilterChips chips={activeFilterChips} onClearAll={clearFilters} />
                    
                    {/* Advanced Filters Panel */}
                    {showFilters && (
                        <div id="transaction-filters" data-viewer-readonly-allow="true" className="space-y-4 border border-border bg-background p-3 sm:p-4">
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                                {/* Amount Range */}
                                <div className="space-y-2">
                                    <label htmlFor="transaction-min-amount" className="text-sm font-medium text-foreground">Monto mínimo</label>
                                    <Input
                                        id="transaction-min-amount"
                                        type="number"
                                        placeholder="0.00"
                                        value={minAmount}
                                        onChange={(e) => setMinAmount(e.target.value)}
                                        className="h-11 rounded-none"
                                    />
                                </div>
                                <div className="space-y-2">
                                    <label htmlFor="transaction-max-amount" className="text-sm font-medium text-foreground">Monto máximo</label>
                                    <Input
                                        id="transaction-max-amount"
                                        type="number"
                                        placeholder="999999.99"
                                        value={maxAmount}
                                        onChange={(e) => setMaxAmount(e.target.value)}
                                        className="h-11 rounded-none"
                                    />
                                </div>
                                
                                {/* Date Range */}
                                <div className="space-y-2">
                                    <label htmlFor="transaction-date-range" className="text-sm font-medium text-foreground">Fecha de pago</label>
                                    <DropdownMenu modal={false}>
                                        <DropdownMenuTrigger asChild>
                                            <Button
                                                variant="outline"
                                                id="transaction-date-range"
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

                                {/* Invoice Date Range */}
                                <div className="space-y-2">
                                    <label htmlFor="transaction-invoice-date-range" className="text-sm font-medium text-foreground">Fecha de factura</label>
                                    <DropdownMenu modal={false}>
                                        <DropdownMenuTrigger asChild>
                                            <Button
                                                variant="outline"
                                                id="transaction-invoice-date-range"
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
                            
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                                {/* Status Filter */}
                                <div className="min-w-0 space-y-2">
                                    <label htmlFor="transaction-status" className="text-sm font-medium text-foreground">Estado</label>
                                    <Select value={statusFilter} onValueChange={setStatusFilter}>
                                        <SelectTrigger id="transaction-status" className="h-11 rounded-none">
                                            <SelectValue placeholder="Todos" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="all">Todos</SelectItem>
                                            <SelectItem value="Pagado">Pagado</SelectItem>
                                            <SelectItem value="Por pagar">Por pagar</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                                
                                {/* Tipo Pago Filter */}
                                <div className="min-w-0 space-y-2">
                                    <label htmlFor="transaction-payment-type" className="text-sm font-medium text-foreground">Tipo de pago</label>
                                    <Select value={tipoPagoFilter} onValueChange={setTipoPagoFilter}>
                                        <SelectTrigger id="transaction-payment-type" className="h-11 rounded-none">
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
                                
                                {/* Categoria Filter */}
                                <div className="min-w-0 space-y-2">
                                    <label htmlFor="transaction-category" className="text-sm font-medium text-foreground">Categoría</label>
                                    <Select value={categoriaFilter} onValueChange={setCategoriaFilter}>
                                        <SelectTrigger id="transaction-category" className="h-11 rounded-none">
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
                                
                                {/* Moneda Filter */}
                                <div className="min-w-0 space-y-2">
                                    <label htmlFor="transaction-currency" className="text-sm font-medium text-foreground">Moneda</label>
                                    <Select value={monedaFilter} onValueChange={setMonedaFilter}>
                                        <SelectTrigger id="transaction-currency" className="h-11 rounded-none">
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
                            </div>

                            <div className="grid max-w-2xl grid-cols-1 gap-4 sm:grid-cols-2">
                                <div className="min-w-0 space-y-2">
                                    <label htmlFor="transaction-provider" className="text-sm font-medium text-foreground">Proveedor</label>
                                    <Select value={proveedorFilter} onValueChange={setProveedorFilter}>
                                        <SelectTrigger id="transaction-provider" className="h-11 rounded-none">
                                            <SelectValue placeholder="Todos los proveedores" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="all">Todos los proveedores</SelectItem>
                                            <SelectItem value="unassigned">Sin proveedor</SelectItem>
                                            {proveedores?.map((provider) => (
                                                <SelectItem key={provider._id} value={provider._id}>
                                                    {provider.razon_social}{provider.is_archived ? " (Archivado)" : ""}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="min-w-0 space-y-2">
                                    <label htmlFor="transaction-documents" className="text-sm font-medium text-foreground">Documentos</label>
                                    <Select
                                        value={documentosFilter}
                                        onValueChange={(value) => setDocumentosFilter(value as "all" | "missing" | "with")}
                                    >
                                        <SelectTrigger id="transaction-documents" className="h-11 rounded-none">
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
                            
                            {/* Sort Controls */}
                            <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                                <span className="text-sm font-medium text-foreground">Ordenar por:</span>
                                <Button
                                    variant={sortField === "fecha" ? "default" : "outline"}
                                    size="sm"
                                    aria-pressed={sortField === "fecha"}
                                    onClick={() => toggleSort("fecha")}
                                    className="h-11 sm:h-8"
                                >
                                    Fecha
                                    {sortField === "fecha" && (
                                        sortDirection === "asc" ? <ArrowUp className="h-4 w-4 ml-1" /> : <ArrowDown className="h-4 w-4 ml-1" />
                                    )}
                                </Button>
                                <Button
                                    variant={sortField === "monto_total" ? "default" : "outline"}
                                    size="sm"
                                    aria-pressed={sortField === "monto_total"}
                                    onClick={() => toggleSort("monto_total")}
                                    className="h-11 sm:h-8"
                                >
                                    Monto
                                    {sortField === "monto_total" && (
                                        sortDirection === "asc" ? <ArrowUp className="h-4 w-4 ml-1" /> : <ArrowDown className="h-4 w-4 ml-1" />
                                    )}
                                </Button>
                                <span className="w-full text-sm text-muted-foreground [overflow-wrap:anywhere] md:ml-auto md:w-auto">
                                    {matchedCount} de {transactionTotals?.count ?? 0} transacciones
                                    {hasActiveFilters && transaccionesPage ? ` · ${formatCurrency(transaccionesPage.matchedAmount)}` : ""}
                                </span>
                            </div>
                        </div>
                    )}
                    {selectedTransactionIds.size > 0 && (
                        <div className="flex flex-wrap items-center justify-between gap-3 border bg-background px-3 py-2 sm:px-4">
                            <div className="flex flex-col gap-1">
                                <span className="text-sm text-muted-foreground">
                                    {allFilteredSelected
                                        ? `${selectedTransactionIds.size} transacciones de este filtro seleccionadas`
                                        : `${selectedTransactionIds.size} transacción${selectedTransactionIds.size === 1 ? "" : "es"} seleccionada${selectedTransactionIds.size === 1 ? "" : "s"}`}
                                    {hiddenSelectedCount > 0
                                        ? ` · ${hiddenSelectedCount} selección${hiddenSelectedCount === 1 ? "" : "es"} oculta${hiddenSelectedCount === 1 ? "" : "s"}`
                                        : ""}
                                </span>
                                {hiddenSelectedCount > 0 && (
                                    <span className="text-xs text-muted-foreground">
                                        {hiddenSelectedCount === 1
                                            ? "No está visible en esta página. Al asignar proveedor también se incluirá ese registro."
                                            : "No están visibles en esta página. Al asignar proveedor también se incluirán esos registros."}
                                    </span>
                                )}
                                {showSelectAllFiltered && (
                                    <button
                                        type="button"
                                        className="text-left text-sm font-medium text-foreground underline-offset-4 hover:underline disabled:opacity-60"
                                        onClick={() => setSelectFilteredPending(true)}
                                        disabled={selectFilteredPending}
                                    >
                                        {selectFilteredPending
                                            ? "Seleccionando resultados filtrados..."
                                            : `Seleccionar las ${matchedCount} de este filtro`}
                                    </button>
                                )}
                            </div>
                            <div className="flex flex-wrap gap-2">
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-11 sm:h-8"
                                    onClick={() => {
                                        setSelectedTransactionIds(new Set());
                                        setBulkAssignConfirmOpen(false);
                                    }}
                                >
                                    Limpiar
                                </Button>
                                <Button size="sm" className="h-11 sm:h-8" onClick={handleBulkAssignClick}>
                                    Asignar proveedor
                                </Button>
                            </div>
                        </div>
                    )}
                </div>

                {visibleTransactionIds.length > 0 && (
                    <div className="border-t border-border px-3 sm:px-6 lg:hidden">
                        <label htmlFor="select-visible-transactions-mobile" className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm text-muted-foreground">
                            <Checkbox
                                id="select-visible-transactions-mobile"
                                aria-label={allFilteredSelected ? "Quitar selección de este filtro" : undefined}
                                checked={allVisibleSelected}
                                onCheckedChange={(checked) => toggleAllVisible(checked === true)}
                            />
                            Seleccionar transacciones visibles
                        </label>
                    </div>
                )}
                <div className="isolate min-w-0 flex-1 lg:min-h-48 lg:overflow-auto lg:border-y lg:border-border">
                    <table
                        role="table"
                        aria-label="Transacciones del proyecto"
                        className={cn(
                            styles.table,
                            "w-full border-separate border-spacing-0",
                            extraColumns.visibleCount > 0 ? "lg:min-w-[94rem]" : "lg:min-w-[70rem]",
                        )}
                    >
                        <thead className="sticky top-0 z-20 hidden bg-card lg:table-header-group [&_th:not(:first-child)]:px-4">
                            <tr>
                                <th className="sticky left-0 z-30 w-12 min-w-12 border-b border-r border-border bg-card py-4 text-center">
                                    <Checkbox
                                        aria-label={allFilteredSelected ? "Quitar selección de este filtro" : "Seleccionar transacciones visibles"}
                                        checked={allVisibleSelected}
                                        disabled={visibleTransactionIds.length === 0}
                                        onCheckedChange={(checked) => toggleAllVisible(checked === true)}
                                    />
                                </th>
                                <th className="sticky left-12 z-30 min-w-56 w-56 bg-card px-6 py-4 text-left text-sm font-normal text-muted-foreground border-b border-r border-border">
                                    Factura
                                </th>
                                <th className="min-w-56 px-6 py-4 text-left text-sm font-normal text-muted-foreground border-b border-r border-border">
                                    Concepto
                                </th>
                                <th className="min-w-44 px-6 py-4 text-left text-sm font-normal text-muted-foreground border-b border-r border-border">
                                    <span className="inline-flex items-center">
                                        Proveedor
                                        {withoutProviderCount > 0 && (
                                            <button
                                                type="button"
                                                data-viewer-readonly-allow="true"
                                                title="Filtrar sin proveedor"
                                                aria-pressed={missingProviderActive}
                                                onClick={toggleMissingProviderFilter}
                                                className={pendingHeaderCountClass(missingProviderActive)}
                                            >
                                                {withoutProviderCount}
                                            </button>
                                        )}
                                    </span>
                                </th>
                                <th className="min-w-32 whitespace-nowrap px-6 py-4 text-left text-sm font-normal text-muted-foreground border-b border-r border-border">
                                    Monto Total
                                </th>
                                <th className="min-w-28 px-6 py-4 text-left text-sm font-normal text-muted-foreground border-b border-r border-border">
                                    Fecha
                                </th>
                                {extraColumns.isVisible("tipoPago") && (
                                    <th className="min-w-32 px-6 py-4 text-left text-sm font-normal text-muted-foreground border-b border-r border-border">
                                        Tipo de Pago
                                    </th>
                                )}
                                <th className="min-w-28 px-6 py-4 text-left text-sm font-normal text-muted-foreground border-b border-r border-border">
                                    Estado
                                </th>
                                {extraColumns.isVisible("moneda") && (
                                    <th className="min-w-24 px-6 py-4 text-left text-sm font-normal text-muted-foreground border-b border-r border-border">
                                        Moneda
                                    </th>
                                )}
                                {extraColumns.isVisible("documentos") && (
                                    <th className="min-w-32 px-6 py-4 text-left text-sm font-normal text-muted-foreground border-b border-r border-border">
                                        <span className="inline-flex items-center">
                                            Documentos
                                            {withoutDocumentsCount > 0 && (
                                                <button
                                                    type="button"
                                                    data-viewer-readonly-allow="true"
                                                    title="Filtrar sin documentos"
                                                    aria-pressed={missingDocumentsActive}
                                                    onClick={toggleMissingDocumentsFilter}
                                                    className={pendingHeaderCountClass(missingDocumentsActive)}
                                                >
                                                    {withoutDocumentsCount}
                                                </button>
                                            )}
                                        </span>
                                    </th>
                                )}
                                <th className="w-14 min-w-14 px-6 py-4 text-left text-sm font-normal text-muted-foreground border-b border-border">
                                    <span className="sr-only">Acciones</span>
                                </th>
                            </tr>
                        </thead>
                        <tbody role="rowgroup">
                            {!transaccionesPage ? (
                                <tr role="row">
                                    <td role="cell" colSpan={tableColSpan} className="px-6 py-12 text-center text-muted-foreground">
                                        Cargando transacciones...
                                    </td>
                                </tr>
                            ) : transacciones.length === 0 ? (
                                <tr role="row">
                                    <td role="cell" colSpan={tableColSpan} className="px-6 py-12 text-center text-muted-foreground">
                                        No se encontraron transacciones
                                    </td>
                                </tr>
                            ) : (
                                transacciones.map((transaccion) => (
                                    <tr
                                        key={transaccion._id}
                                        role="row"
                                        data-selected={selectedTransactionIds.has(transaccion._id)}
                                        className={cn(styles.record, "group transition-colors lg:hover:bg-background")}
                                    >
                                        <td role="cell" className={cn(styles.selection, "sticky left-0 z-10 w-12 min-w-12 border-b border-r border-border bg-card py-4 text-center lg:group-hover:bg-background")}>
                                            <Checkbox
                                                aria-label={`Seleccionar transacción ${transaccion.factura || transaccion._id}`}
                                                checked={selectedTransactionIds.has(transaccion._id)}
                                                onCheckedChange={(checked) => toggleSelectedTransaction(transaccion._id, checked === true)}
                                            />
                                        </td>
                                        <td role="cell" className={cn(styles.invoice, "sticky left-12 z-10 w-56 min-w-56 border-b border-r border-border bg-card px-6 py-4 lg:group-hover:bg-background")}>
                                            {transaccion.factura ? (
                                                <button
                                                    type="button"
                                                    data-viewer-readonly-allow="true"
                                                    className="flex min-w-0 max-w-full items-start gap-2 text-left text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-lg:min-h-11 lg:max-w-48"
                                                    onClick={() => openDetailsModal(transaccion._id)}
                                                    aria-label={`Ver detalle de la factura ${transaccion.factura}`}
                                                    aria-describedby={transaccion.fecha ? `transaction-date-${transaccion._id}` : undefined}
                                                    title={transaccion.factura}
                                                >
                                                    <FileText className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                                                    <span className="min-w-0">
                                                        <span className="block text-sm font-medium [overflow-wrap:anywhere] lg:truncate">
                                                            {transaccion.factura}
                                                        </span>
                                                        {transaccion.fecha && (
                                                            <span id={`transaction-date-${transaccion._id}`} className="block text-xs text-muted-foreground no-underline">
                                                                {formatTransactionDate(transaccion.fecha)}
                                                            </span>
                                                        )}
                                                    </span>
                                                </button>
                                            ) : (
                                                <>
                                                    <span className="text-sm text-muted-foreground">Sin factura</span>
                                                    {transaccion.fecha && (
                                                        <span className="block text-xs text-muted-foreground lg:hidden">
                                                            {formatTransactionDate(transaccion.fecha)}
                                                        </span>
                                                    )}
                                                </>
                                            )}
                                        </td>
                                        <td role="cell" className={cn(styles.concept, "min-w-56 border-b border-r border-border px-6 py-4 text-sm text-foreground", !transaccion.concepto_adicional && styles.emptyConcept)}>
                                            <span className={styles.fieldLabel}>Concepto</span>
                                            <div className="max-w-80 whitespace-normal break-words">
                                                {transaccion.concepto_adicional || "—"}
                                            </div>
                                        </td>
                                        <td role="cell" className={cn(styles.provider, "border-b border-r border-border px-6 py-4")}>
                                            <span className={styles.fieldLabel}>Proveedor</span>
                                            <div className="text-left lg:max-w-44">
                                                <span className="block text-sm font-medium text-foreground [overflow-wrap:anywhere] lg:truncate" title={transaccion.proveedor?.razon_social}>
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
                                        <td role="cell" className={cn(styles.amount, "whitespace-nowrap border-b border-r border-border px-6 py-4 text-sm tabular-nums text-foreground")}>
                                            <span className={styles.fieldLabel}>Monto total</span>
                                            <span className="max-lg:font-medium">{formatCurrency(transaccion.monto_total)}</span>{" "}
                                            <span className="max-lg:text-xs max-lg:text-muted-foreground">{transaccion.moneda || "MXN"}</span>
                                        </td>
                                        <td role="cell" className={cn(styles.desktopDate, "whitespace-nowrap border-b border-r border-border px-6 py-4 text-sm text-foreground")}>
                                            {transaccion.fecha ? formatTransactionDate(transaccion.fecha) : "-"}
                                        </td>
                                        {extraColumns.isVisible("tipoPago") && (
                                            <td role="cell" className={cn(styles.extra, "border-b border-r border-border px-6 py-4 text-sm text-foreground")}>
                                                <span className={styles.fieldLabel}>Tipo de pago</span>
                                                <span className="lg:uppercase">{transaccion.tipo_pago || "-"}</span>
                                            </td>
                                        )}
                                        <td role="cell" className={cn(styles.status, "border-b border-r border-border px-6 py-4")}>
                                            <span className="sr-only lg:hidden">Estado</span>
                                            <span className={cn(
                                                "inline-block font-medium max-lg:px-2 max-lg:py-1 max-lg:text-xs lg:whitespace-nowrap lg:uppercase",
                                                transaccion.status === "Pagado" ? "text-success max-lg:bg-success-muted" :
                                                transaccion.status === "Por pagar" ? "text-warning max-lg:bg-warning-muted" :
                                                    "text-muted-foreground max-lg:bg-muted",
                                            )}>
                                                {transaccion.status || "Sin estado"}
                                            </span>
                                        </td>
                                        {extraColumns.isVisible("moneda") && (
                                            <td role="cell" className={cn(styles.extra, "border-b border-r border-border px-6 py-4 text-sm text-foreground")}>
                                                <span className={styles.fieldLabel}>Moneda</span>
                                                {transaccion.moneda || "MXN"}
                                            </td>
                                        )}
                                        {extraColumns.isVisible("documentos") && (
                                            <td role="cell" className={cn(styles.extra, "border-b border-r border-border px-6 py-4 text-sm")}>
                                                <span className={styles.fieldLabel}>Documentos</span>
                                                {(transaccion.documentsCount ?? 0) > 0 ? (
                                                    transaccion.documentsCount
                                                ) : (
                                                    <span className="text-muted-foreground">Sin documentos</span>
                                                )}
                                            </td>
                                        )}
                                        <td role="cell" className={cn(styles.actions, "border-b border-border px-6 py-4")}>
                                            <DropdownMenu>
                                                <DropdownMenuTrigger asChild>
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        data-viewer-readonly-allow="true"
                                                        className="h-11 w-11 lg:h-8 lg:w-8"
                                                        aria-label={`Acciones para ${transaccion.factura || "la transacción"}`}
                                                    >
                                                        <MoreVertical className="h-4 w-4 text-muted-foreground" />
                                                    </Button>
                                                </DropdownMenuTrigger>
                                                <DropdownMenuContent align="end" className="w-64 rounded-none">
                                                    <DropdownMenuItem onClick={() => openDetailsModal(transaccion._id)}>
                                                        <Eye className="h-4 w-4" />
                                                        Ver detalles
                                                    </DropdownMenuItem>
                                                    {canCreateTransactions && (
                                                        <>
                                                            <DropdownMenuSeparator />
                                                            <DropdownMenuItem
                                                                variant="destructive"
                                                                onSelect={() => openDeleteDialog(transaccion)}
                                                            >
                                                                <Trash2 className="h-4 w-4" />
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
                    </table>
                </div>
                {transaccionesPage && (
                    <div data-viewer-readonly-allow="true" className="flex shrink-0 flex-col flex-wrap gap-3 px-3 py-4 text-sm text-muted-foreground sm:px-6 md:flex-row md:items-center md:justify-between lg:px-8">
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
                                    )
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
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>¿Eliminar transacción?</AlertDialogTitle>
                        <AlertDialogDescription>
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
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={isDeleting}>Cancelar</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={(event) => {
                                event.preventDefault();
                                void handleDelete();
                            }}
                            disabled={isDeleting}
                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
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
            <AlertDialog open={bulkAssignConfirmOpen} onOpenChange={setBulkAssignConfirmOpen}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Hay selecciones ocultas</AlertDialogTitle>
                        <AlertDialogDescription>
                            {hiddenSelectedCount === 1
                                ? `1 selección no está visible en esta página. Si continúas, el proveedor se asignará a ${selectedTransactionIds.size} transacción${selectedTransactionIds.size === 1 ? "" : "es"}, incluida la que no ves.`
                                : `${hiddenSelectedCount} selecciones no están visibles en esta página. Si continúas, el proveedor se asignará a ${selectedTransactionIds.size} transacciones, incluidas las que no ves.`}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancelar</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={() => {
                                setBulkAssignConfirmOpen(false);
                                setBulkAssignOpen(true);
                            }}
                        >
                            Continuar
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
                key={proyecto._id}
                hideTrigger
                open={invoiceOpen}
                onOpenChange={setInvoiceOpen}
                projectId={proyecto._id}
                projectName={proyecto.nombre}
            />
            <TransactionModalUrlSync />
        </div>
    );
}
