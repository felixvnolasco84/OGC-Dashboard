import { BudgetOriginalDialog } from "@/components/Presupuesto/BudgetOriginal";
import { useState, useMemo, useRef, useEffect } from "react";
import { useNavigate, useParams } from "react-router";
import { api } from "../../../convex/_generated/api";
import { useQuery, usePaginatedQuery, useMutation } from "convex/react";

import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  X, Plus,
  ChevronRight,
  RefreshCw,
  CalendarIcon,
  CreditCard,
  FileText,
  MoreHorizontal,
  FileSpreadsheet,
  History,
  Receipt,
} from "lucide-react";
import { Calendar } from "@/components/ui/calendar";
import type { DateRange } from "react-day-picker";
import PresupuestoTable from "@/components/Tables/PresupuestoTable";
import { useAddPaymentModal } from "@/hooks/add-payment-modal";
import { useAddPartidaModal } from "@/hooks/add-partida-modal";
import { useIngresosModal } from "@/hooks/ingresos-modal";
import IngresosModal from "@/components/modals/ingresos-modal";
import { hasIncomeManagementAccess } from "../../../convex/ingresoRules";
import { Doc, Id } from "../../../convex/_generated/dataModel";
import { DeletePartidaDialog } from "@/components/Presupuesto/DeletePartidaDialog";
import { cn, formatPercentage } from "@/lib/utils";
import { InvoiceIntakeDialog } from "@/components/invoices/InvoiceIntakeDialog";
import { useUploadProjectTransactionsModal } from "@/hooks/upload-project-transactions-modal";
import { useIsMobile } from "@/hooks/use-mobile";
import { useUrlSearchParamsSync } from "@/hooks/use-url-state";
import { parseBooleanParam } from "@/lib/deepLinks";
import { toast } from "sonner";
import styles from "./PresupuestoPage.module.css";

const PARTIDAS_PAGE_SIZE = 5000;

type CurrencyMetricProps = {
  amount: number;
  currency: string;
  className?: string;
  fractionClassName?: string;
};

function getCurrencyDisplayParts(amount: number, currency: string) {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const formatter = new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const parts = formatter.formatToParts(safeAmount);
  const decimalIndex = parts.findIndex((part) => part.type === "decimal");

  if (decimalIndex === -1) {
    return {
      whole: formatter.format(safeAmount),
      fraction: "",
    };
  }

  return {
    whole: parts.slice(0, decimalIndex).map((part) => part.value).join(""),
    fraction: parts.slice(decimalIndex).map((part) => part.value).join(""),
  };
}

function CurrencyMetric({ amount, currency, className, fractionClassName }: CurrencyMetricProps) {
  const { whole, fraction } = getCurrencyDisplayParts(amount, currency);

  return (
    <span className={cn("tabular-nums [overflow-wrap:anywhere]", className)}>
      <span>{whole}</span>
      {fraction ? (
        <span className={cn("ml-1 text-xs leading-none", fractionClassName)}>
          {fraction}
        </span>
      ) : null}
    </span>
  );
}

function focusFilterInput(input: HTMLInputElement | null) {
  if (!input) return;
  // Let the menu place its initial focus before moving it to the search field.
  requestAnimationFrame(() => input.focus({ preventScroll: true }));
}

export default function PresupuestoPage() {
  const { proyectoId } = useParams<{ proyectoId: string }>();
  const navigate = useNavigate();
  const { searchParams, updateParams } = useUrlSearchParamsSync();
  const isMobile = useIsMobile();
  const currentUser = useQuery(api.users.getCurrentUser);
  const isAdmin = currentUser?.role === "admin";
  const canCreateTransactions = Boolean(currentUser && currentUser.role !== "viewer");
  const canWriteBudget = Boolean(currentUser && currentUser.role !== "viewer" && currentUser.role !== "almacenista");

  const [selectedPartidas, setSelectedPartidas] = useState<string[]>(() =>
    (searchParams.get("partida") || "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean),
  );
  const [selectedFamilias, setSelectedFamilias] = useState<string[]>([]);
  const [dateFilter, setDateFilter] = useState<"total" | "ultima_semana" | "este_mes" | "mes_pasado" | "rango">("total");
  const [calendarRange, setCalendarRange] = useState<DateRange | undefined>(undefined);
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [partidaSearchTerm, setPartidaSearchTerm] = useState("");
  const [familiaSearchTerm, setFamiliaSearchTerm] = useState("");
  const [isPartidaOpen, setIsPartidaOpen] = useState(false);
  const [isFamiliaOpen, setIsFamiliaOpen] = useState(false);
  const [isActionsOpen, setIsActionsOpen] = useState(false);
  const [budgetOriginalOpen, setBudgetOriginalOpen] = useState(false);
  const actionsTriggerRef = useRef<HTMLButtonElement>(null);
  const pendingActionRef = useRef<(() => void) | null>(null);
  const [showPrecioUnitario, setShowPrecioUnitario] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Doc<"partidas"> | null>(null);

  // Run modal actions only after Radix has removed the menu and restored focus.
  const runAfterActionsClose = (action: () => void) => {
    pendingActionRef.current = action;
    setIsActionsOpen(false);
  };

  useEffect(() => { setDeleteTarget(null); }, [proyectoId]);

  // Modals
  const addPaymentModal = useAddPaymentModal();
  const addPartidaModal = useAddPartidaModal();
  const ingresosModal = useIngresosModal();
  const uploadProjectTransactionsModal = useUploadProjectTransactionsModal();

  // Sync mutation
  const syncProjectData = useMutation(api.partida.syncProjectData);

  // Handler to open add payment modal
  const handleOpenAddPayment = () => {
    if (proyecto) {
      addPaymentModal.onOpen({
        projectId: proyecto._id,
      });
      setIsActionsOpen(false);
    }
  };

  // Handler to open ingresos modal
  const handleOpenIngresos = () => {
    if (proyecto) {
      ingresosModal.onOpen({
        projectId: proyecto._id,
        projectName: proyecto.nombre,
      });
      setIsActionsOpen(false);
    }
  };

  const handleOpenAddPartida = () => {
    if (proyecto) {
      addPartidaModal.onOpen({
        proyecto: proyecto._id,
        projectName: proyecto.nombre
      });
      setIsActionsOpen(false);
    }
  };

  // Handler for sync button
  const handleSync = async () => {
    if (!proyectoId) return;

    setIsSyncing(true);
    try {
      const result = await syncProjectData({
        projectId: proyectoId as Id<"desarrollos">
      });
      console.log("Sync completed:", result);
    } catch (error) {
      console.error("Sync failed:", error);
    } finally {
      setIsSyncing(false);
      setIsActionsOpen(false);
    }
  };

  // Function to toggle precio unitario columns visibility
  const togglePrecioUnitario = () => {
    setShowPrecioUnitario(!showPrecioUnitario);
  };

  // Compute date range from selected filter
  const dateRange = useMemo(() => {
    const today = new Date();
    const fmt = (d: Date) => d.toISOString().split("T")[0];

    switch (dateFilter) {
      case "total":
        return { start: undefined, end: undefined };
      case "ultima_semana": {
        const end = new Date(today);
        const start = new Date(today);
        start.setDate(today.getDate() - 7);
        return { start: fmt(start), end: fmt(end) };
      }
      case "este_mes": {
        const start = new Date(today.getFullYear(), today.getMonth(), 1);
        return { start: fmt(start), end: fmt(today) };
      }
      case "mes_pasado": {
        const start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
        const end = new Date(today.getFullYear(), today.getMonth(), 0);
        return { start: fmt(start), end: fmt(end) };
      }
      case "rango": {
        const fmtFrom = calendarRange?.from ? fmt(calendarRange.from) : undefined;
        const fmtTo = calendarRange?.to ? fmt(calendarRange.to) : undefined;
        return { start: fmtFrom, end: fmtTo };
      }
      default:
        return { start: undefined, end: undefined };
    }
  }, [dateFilter, calendarRange]);

  // Fetch current project
  const proyecto = useQuery(api.desarrollos.getById, proyectoId ? { id: proyectoId as Id<"desarrollos"> } : "skip");

  const prevIngresosStateRef = useRef<{ urlIngresos: boolean; isOpen: boolean }>({
    urlIngresos: parseBooleanParam(searchParams.get("ingresos")),
    isOpen: ingresosModal.isOpen,
  });
  const unauthorizedIngresosToastRef = useRef(false);
  const prevUrlPartidaRef = useRef<string>(searchParams.get("partida") || "");

  useEffect(() => {
    const urlPartida = searchParams.get("partida") || "";
    if (urlPartida === prevUrlPartidaRef.current) return;
    prevUrlPartidaRef.current = urlPartida;
    const parsed = urlPartida
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    setSelectedPartidas(parsed);
  }, [searchParams]);

  useEffect(() => {
    const serialized = selectedPartidas.filter(Boolean).join(",");
    if (serialized === (searchParams.get("partida") || "")) return;
    prevUrlPartidaRef.current = serialized;
    updateParams({ partida: serialized || null }, { replace: true });
  }, [searchParams, selectedPartidas, updateParams]);

  useEffect(() => {
    const urlIngresos = parseBooleanParam(searchParams.get("ingresos"));
    const isModalOpen = ingresosModal.isOpen;
    const prev = prevIngresosStateRef.current;

    const urlChanged = urlIngresos !== prev.urlIngresos;
    const justClosed = prev.isOpen && !isModalOpen;
    const justOpened = !prev.isOpen && isModalOpen;

    prevIngresosStateRef.current = { urlIngresos, isOpen: isModalOpen };

    if (!urlIngresos) {
      unauthorizedIngresosToastRef.current = false;
    }

    if (urlChanged && !urlIngresos) {
      if (isModalOpen && ingresosModal.context?.projectId === proyectoId) {
        ingresosModal.onClose();
      }
      return;
    }

    if (justClosed && urlIngresos) {
      updateParams({ ingresos: null }, { replace: true });
      return;
    }

    if (justOpened && !urlIngresos && ingresosModal.context?.projectId === proyectoId) {
      updateParams({ ingresos: "1" }, { replace: false });
      return;
    }

    if (!urlIngresos || !proyecto || currentUser === undefined) return;

    if (!hasIncomeManagementAccess(currentUser)) {
      if (!unauthorizedIngresosToastRef.current) {
        unauthorizedIngresosToastRef.current = true;
        toast.error("No tienes permiso para ver los ingresos de este proyecto.");
      }
      updateParams({ ingresos: null }, { replace: true });
      return;
    }

    if (!isModalOpen || ingresosModal.context?.projectId !== proyecto._id) {
      ingresosModal.onOpen({
        projectId: proyecto._id,
        projectName: proyecto.nombre,
      });
    }
  }, [currentUser, ingresosModal, proyecto, proyectoId, searchParams, updateParams]);

  // Get project's default currency (efficient - uses cached field)
  const currencyInfo = useQuery(
    api.currency_helpers.getProjectDefaultCurrency,
    proyectoId ? { proyecto_id: proyectoId as Id<"desarrollos"> } : "skip"
  );
  const moneda = currencyInfo?.defaultCurrency || "MXN";

  const shouldFetchFilteredPayments =
    dateFilter !== "total" && Boolean(proyectoId) && Boolean(dateRange.start || dateRange.end);

  // Get payments filtered by date range. The "total" view already uses cached metrics,
  // so avoid asking Convex to scan every transaction/payment in the project.
  const filteredPayments = useQuery(
    api.pagos.getPaymentsByDateRange,
    shouldFetchFilteredPayments && proyectoId
      ? {
        proyecto_id: proyectoId as Id<"desarrollos">,
        start_date: dateRange.start,
        end_date: dateRange.end,
      }
      : "skip"
  );


  const { results: allPartidas, status: partidasStatus, loadMore } = usePaginatedQuery(
    api.partida.getByProjectPaginated,
    proyectoId ? { projectId: proyectoId as Id<"desarrollos"> } : "skip",
    { initialNumItems: PARTIDAS_PAGE_SIZE }
  );

  useEffect(() => {
    if (partidasStatus === "CanLoadMore") {
      loadMore(PARTIDAS_PAGE_SIZE);
    }
  }, [partidasStatus, loadMore]);

  // Also remove stale filters after another user's deletion. Only a complete
  // result can prove that a name is gone; unloaded pages must not clear it.
  useEffect(() => {
    if (partidasStatus !== "Exhausted") return;
    const names = new Set(allPartidas.flatMap(p => [p.nombre, p.partida_nombre || p.nombre]));
    const families = new Set(allPartidas.map(p => p.familia));
    setSelectedPartidas(current => {
      const next = current.filter(name => names.has(name));
      return next.length === current.length ? current : next;
    });
    setSelectedFamilias(current => {
      const next = current.filter(name => families.has(name));
      return next.length === current.length ? current : next;
    });
  }, [allPartidas, partidasStatus]);


  // Get metrics for a proyecto
  const metrics = useQuery(
    api.meticas_presupuesto.getByProyecto,
    proyectoId ? { proyecto_id: proyectoId as Id<"desarrollos"> } : "skip"
  );

  // Get ingresos totals for a proyecto
  const ingresosTotals = useQuery(
    api.ingresos.getTotalsByProyecto,
    proyectoId ? { proyecto_id: proyectoId as Id<"desarrollos"> } : "skip"
  );

  const ogcIngresosTotals = useQuery(
    api.ogc_movimientos.getIncomeTotalsByProyecto,
    proyectoId ? { proyecto_id: proyectoId as Id<"desarrollos"> } : "skip"
  );

  // Get unique partidas and familias for filters (filter out empty strings)
  const uniquePartidas = useMemo(() =>
    Array.from(new Set(allPartidas?.map(p => p.nombre).filter(n => n && n.trim() !== '') || [])),
    [allPartidas]
  );

  const uniqueFamilias = useMemo(() =>
    Array.from(new Set(allPartidas?.map(p => p.familia).filter(f => f && f.trim() !== '') || [])),
    [allPartidas]
  );

  // Filter partidas list for search
  const filteredPartidasForSelect = useMemo(() => {
    if (!partidaSearchTerm) return uniquePartidas;
    return uniquePartidas.filter(p =>
      p.toLowerCase().includes(partidaSearchTerm.toLowerCase())
    );
  }, [uniquePartidas, partidaSearchTerm]);

  // Filter familias list for search
  const filteredFamiliasForSelect = useMemo(() => {
    if (!familiaSearchTerm) return uniqueFamilias;
    return uniqueFamilias.filter(f =>
      f.toLowerCase().includes(familiaSearchTerm.toLowerCase())
    );
  }, [uniqueFamilias, familiaSearchTerm]);

  // Filter data based on selections
  const filteredPartidas = useMemo(() => {
    if (!allPartidas) return [];

    // When filtering by familia, we need to:
    // 1. Keep nivel 1 (partida) items only if they have matching nivel 2/3 children
    // 2. Keep nivel 2 (familia) items that match the selected familias
    // 3. Keep nivel 3 (sub-partida) items that match the selected familias

    // First, determine which partida names have matching familias
    const partidasWithMatchingFamilias = new Set<string>();
    if (selectedFamilias.length > 0) {
      allPartidas.forEach(p => {
        if (p.nivel === 2 || p.nivel === 3) {
          if (p.familia && selectedFamilias.includes(p.familia)) {
            // Add the parent partida name
            partidasWithMatchingFamilias.add(p.partida_nombre || p.nombre);
          }
        }
      });
    }

    return allPartidas.filter(p => {
      // Filter by selected partidas (nombre)
      if (selectedPartidas.length > 0 && !selectedPartidas.includes(p.nombre)) {
        // For nivel 2/3, also check partida_nombre
        if (p.nivel === 2 || p.nivel === 3) {
          if (!selectedPartidas.includes(p.partida_nombre || "")) return false;
        } else {
          return false;
        }
      }

      // Filter by selected familias
      if (selectedFamilias.length > 0) {
        if (p.nivel === 1) {
          // For nivel 1 (partida), only include if it has matching children
          if (!partidasWithMatchingFamilias.has(p.nombre)) return false;
        } else {
          // For nivel 2/3, check if familia matches
          if (!p.familia || !selectedFamilias.includes(p.familia)) return false;
        }
      }

      return true;
    });
  }, [allPartidas, selectedPartidas, selectedFamilias]);

  // Calculate percentage differences
  const presupuestoReduction = metrics && metrics.presupuesto_original > 0
    ? ((metrics.presupuesto_aprobado - metrics.presupuesto_original) / metrics.presupuesto_original) * 100
    : 0;
  const avancePercentage = metrics && metrics.presupuesto_aprobado > 0
    ? (metrics.gasto_total / metrics.presupuesto_aprobado) * 100
    : 0;
  const totalIngresos = (ingresosTotals?.total_ingresos || 0) + (ogcIngresosTotals?.total_ingresos || 0);
  const isBudgetIncomplete = proyecto?.initial_budget_status === "incomplete";


  // Loading state
  if (!proyecto || partidasStatus === "LoadingFirstPage") {
    return <div className="bg-card px-4 sm:px-6 xl:px-12 py-6 min-h-screen flex items-center justify-center">
      <div className="text-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-foreground mx-auto mb-4"></div>
        <p className="text-muted-foreground">Cargando datos...</p>
      </div>
    </div>;
  }

  return (
    <div className={cn(styles.page, "flex min-w-0 flex-col gap-5 bg-card px-3 py-4 sm:gap-6 sm:px-6 sm:py-6 xl:px-8")}>
      {isBudgetIncomplete && <div role="status" className="border border-border p-4 text-sm">Creación incompleta. Consulta Excel de origen para reanudarla. Las partidas y los pagos conservan el avance confirmado.</div>}
      {/* Header */}
      <header className={cn(styles.header, "grid items-start gap-x-6 gap-y-3 border-b border-border pb-4 sm:pb-5")}>
        <div className="min-w-0 text-left">
          <p className="text-sm text-muted-foreground">Presupuesto</p>
          <h1 className="text-xl text-foreground [overflow-wrap:anywhere] sm:text-2xl">{proyecto.nombre}</h1>
        </div>
        <div className={cn(styles.headerActions, "grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-3")}>
          <Button
            type="button"
            variant="filter"
            size="bare"
            onClick={handleOpenIngresos}
            aria-label="Ver ingresos del proyecto"
            data-viewer-readonly-allow="true"
          >
            <span className="flex min-w-0 flex-col items-start gap-1">
              <span className="text-sm text-muted-foreground">Total Ingresos</span>
              <CurrencyMetric amount={totalIngresos} currency={moneda} className="text-2xl leading-tight sm:text-3xl" />
              <Badge asChild variant="secondary">
                <span className="max-w-full">
                  <span>
                    Neto{" "}
                    <CurrencyMetric
                      amount={totalIngresos - (metrics?.gasto_total || 0)}
                      currency={moneda}
                      fractionClassName="ml-0.5"
                    />
                  </span>
                </span>
              </Badge>
            </span>
          </Button>

          <DropdownMenu open={isActionsOpen} onOpenChange={setIsActionsOpen}>
            <DropdownMenuTrigger asChild>
              <Button
                ref={actionsTriggerRef}
                variant="outline"
                size="actionIcon"
                data-viewer-readonly-allow="true"
              >
                <span className="sr-only">Acciones de presupuesto</span>
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              sideOffset={6}
              variant="actions"
              onCloseAutoFocus={() => {
                const action = pendingActionRef.current;
                pendingActionRef.current = null;
                if (action) window.setTimeout(action, 0);
              }}
            >
              {(canCreateTransactions || canWriteBudget) && <>
                <DropdownMenuLabel variant="section">Crear y registrar</DropdownMenuLabel>
                <DropdownMenuGroup aria-label="Crear y registrar">
                  {canCreateTransactions && <DropdownMenuItem
                    disabled={isBudgetIncomplete}
                    onSelect={() => runAfterActionsClose(handleOpenAddPayment)}
                  >
                    <CreditCard className="h-4 w-4" />
                    Agregar pago
                  </DropdownMenuItem>}
                  {canWriteBudget && <DropdownMenuItem
                    disabled={isBudgetIncomplete}
                    onSelect={() => runAfterActionsClose(handleOpenAddPartida)}
                  >
                    <Plus className="h-4 w-4" />
                    Agregar partida
                  </DropdownMenuItem>}
                  {canCreateTransactions && <>
                    <DropdownMenuItem
                      disabled={isBudgetIncomplete}
                      onSelect={() => runAfterActionsClose(() => uploadProjectTransactionsModal.onOpen(proyecto._id, proyecto.nombre))}
                    >
                      <FileSpreadsheet className="h-4 w-4" />
                      Subir Excel
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={isBudgetIncomplete}
                      onSelect={() => runAfterActionsClose(() => setInvoiceOpen(true))}
                    >
                      <Receipt className="h-4 w-4" />
                      Cargar factura
                    </DropdownMenuItem>
                  </>}
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
              </>}
              <DropdownMenuLabel variant="section">Consultar</DropdownMenuLabel>
              <DropdownMenuGroup aria-label="Consultar">
                <DropdownMenuItem
                  disabled={isBudgetIncomplete}
                  onSelect={() => runAfterActionsClose(handleOpenIngresos)}
                >
                  <CreditCard className="h-4 w-4" />
                  {hasIncomeManagementAccess(currentUser) ? "Gestionar ingresos" : "Ver ingresos"}
                </DropdownMenuItem>
                <DropdownMenuItem
                  data-viewer-readonly-allow="true"
                  onSelect={() => runAfterActionsClose(() => setBudgetOriginalOpen(true))}
                >
                  <History className="h-4 w-4" />
                  Excel de origen
                </DropdownMenuItem>
                {isAdmin && (
                  <DropdownMenuItem
                    disabled={isBudgetIncomplete}
                    onSelect={() => runAfterActionsClose(() => {
                      navigate(`/proyecto/${proyectoId}/reportes?sections=executive,financial,earned_value,cashflow,variances`);
                    })}
                  >
                    <FileText className="h-4 w-4" />
                    Crear reporte financiero
                  </DropdownMenuItem>
                )}
              </DropdownMenuGroup>
              {canWriteBudget && <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel variant="section">Mantenimiento</DropdownMenuLabel>
                <DropdownMenuGroup aria-label="Mantenimiento">
                  <DropdownMenuItem
                    onSelect={() => runAfterActionsClose(() => { void handleSync(); })}
                    disabled={isSyncing || isBudgetIncomplete}
                  >
                    <RefreshCw className={cn("h-4 w-4", isSyncing && "animate-spin")} />
                    {isSyncing ? "Sincronizando..." : "Sincronizar datos"}
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </>}
            </DropdownMenuContent>
          </DropdownMenu>
          <BudgetOriginalDialog
            projectId={proyecto._id}
            open={budgetOriginalOpen}
            onOpenChange={setBudgetOriginalOpen}
            hideTrigger
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              actionsTriggerRef.current?.focus();
            }}
          />
        </div>
      </header>

      {/* Main Metrics */}
      <section aria-label="Resumen del presupuesto" className={cn(styles.metrics, "grid grid-cols-2 gap-x-3 gap-y-4 text-left sm:gap-5")}>
        {/* Presupuesto Original */}
        <div className="min-w-0 space-y-1">
          <p className="text-sm text-muted-foreground">Presupuesto Original</p>
          <div className={styles.metricAmount}>
            <CurrencyMetric amount={metrics?.presupuesto_original || 0} currency={moneda} />
          </div>
        </div>

        {/* Presupuesto Aprobado */}
        <div className="min-w-0 space-y-1">
          <p className="text-sm text-muted-foreground">Presupuesto aprobado</p>
          <div className={styles.metricAmount}>
            <CurrencyMetric amount={metrics?.presupuesto_aprobado || 0} currency={moneda} />
          </div>
          <Badge variant="success">
            {presupuestoReduction < 0 ? 'Reducción' : 'Aumento'} {formatPercentage(Math.abs(presupuestoReduction))}
          </Badge>
        </div>

        {/* Gasto Total */}
        <div className="min-w-0 space-y-1">
          <p className="text-sm text-muted-foreground">
            {dateFilter === "total" ? "Gasto Total" : `Pagado (${dateFilter === "ultima_semana" ? "Últ. 7 días" : dateFilter === "este_mes" ? "Este mes" : dateFilter === "mes_pasado" ? "Mes pasado" : "Rango"})`}
          </p>
          <div className={styles.metricAmount}>
            <CurrencyMetric
              amount={dateFilter === "total" ? (metrics?.gasto_total || 0) : (filteredPayments?.total || 0)}
              currency={moneda}
            />
          </div>
          <Badge variant="secondary">
            Avance {formatPercentage(avancePercentage)}
          </Badge>
        </div>

        {/* Por gastar */}
        <div className="min-w-0 space-y-1">
          <p className="text-sm text-muted-foreground">Por ejercer</p>
          <div className={styles.metricAmount}>
            <CurrencyMetric amount={metrics?.por_gastar || 0} currency={moneda} />
          </div>
          <Badge variant="secondary">
            Avance {formatPercentage(avancePercentage)}
          </Badge>
        </div>
      </section>

      {/* Filters */}
      <section aria-label="Filtros del presupuesto" className={cn(styles.filters, "grid grid-cols-2 items-start gap-x-3 gap-y-2 sm:gap-5")}>
        {/* Partida Filter - Multi-select */}
        <div className="flex min-w-0 flex-col border-b border-border text-left">
          <span className="text-sm text-muted-foreground">Partida</span>
          <DropdownMenu open={isPartidaOpen} onOpenChange={setIsPartidaOpen} modal={false}>
            <DropdownMenuTrigger asChild>
              <Button
                variant="filter"
                size="filter"
                aria-label="Filtrar por partida"
              >
                <span className="truncate">
                  {selectedPartidas.length === 0 ? (
                    "Todas"
                  ) : selectedPartidas.length === 1 ? (
                    selectedPartidas[0]
                  ) : (
                    `${selectedPartidas.length} seleccionadas`
                  )}
                </span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="w-80 max-w-[var(--radix-dropdown-menu-content-available-width)]"
            >
              <div className="p-3 border-b">
                <Input
                  ref={focusFilterInput}
                  placeholder="Buscar partidas..."
                  value={partidaSearchTerm}
                  onChange={(e) => setPartidaSearchTerm(e.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== "Escape") event.stopPropagation();
                  }}
                  density="compact"
                />
              </div>
              <div className="max-h-64 overflow-y-auto p-3 space-y-2">
                {filteredPartidasForSelect.length > 0 ? (
                  filteredPartidasForSelect.map((partida) => (
                    <DropdownMenuCheckboxItem
                      key={partida}
                      checked={selectedPartidas.includes(partida)}
                      onCheckedChange={(checked) => {
                        setSelectedPartidas((current) => checked
                          ? [...current, partida]
                          : current.filter((p) => p !== partida));
                      }}
                      onSelect={(event) => event.preventDefault()}
                    >
                      {partida}
                    </DropdownMenuCheckboxItem>
                  ))
                ) : (
                  <p className="text-base text-muted-foreground text-center py-2">
                    No se encontraron partidas
                  </p>
                )}
              </div>
              {selectedPartidas.length > 0 && (
                <div className="p-3 border-t flex justify-between items-center">
                  <span className="text-base text-muted-foreground">
                    {selectedPartidas.length} seleccionada(s)
                  </span>
                  <Button
                    variant="ghost"
                    size="compact"
                    onClick={() => setSelectedPartidas([])}
                  >
                    Limpiar
                  </Button>
                </div>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          {selectedPartidas.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 pb-1 [&>*]:max-w-full">
              {selectedPartidas.map((partida) => (
                <Badge
                  key={partida}
                  variant="secondary"
                >
                  <span className="truncate">{partida}</span>
                  <Button type="button" variant="quiet" size="badgeIcon" aria-label={`Quitar partida ${partida}`} onClick={() => setSelectedPartidas(selectedPartidas.filter(p => p !== partida))}><X /></Button>
                </Badge>
              ))}
            </div>
          )}
        </div>

        {/* Familia Filter - Multi-select */}
        <div className="flex min-w-0 flex-col border-b border-border text-left">
          <span className="text-sm text-muted-foreground">Familia</span>
          <DropdownMenu open={isFamiliaOpen} onOpenChange={setIsFamiliaOpen} modal={false}>
            <DropdownMenuTrigger asChild>
              <Button
                variant="filter"
                size="filter"
                aria-label="Filtrar por familia"
              >
                <span className="truncate">
                  {selectedFamilias.length === 0 ? (
                    "Todas"
                  ) : selectedFamilias.length === 1 ? (
                    selectedFamilias[0]
                  ) : (
                    `${selectedFamilias.length} seleccionadas`
                  )}
                </span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="w-80 max-w-[var(--radix-dropdown-menu-content-available-width)]"
            >
              <div className="p-3 border-b">
                <Input
                  ref={focusFilterInput}
                  placeholder="Buscar familias..."
                  value={familiaSearchTerm}
                  onChange={(e) => setFamiliaSearchTerm(e.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== "Escape") event.stopPropagation();
                  }}
                  density="compact"
                />
              </div>
              <div className="max-h-64 overflow-y-auto p-3 space-y-2">
                {filteredFamiliasForSelect.length > 0 ? (
                  filteredFamiliasForSelect.map((familia) => (
                    <DropdownMenuCheckboxItem
                      key={familia}
                      checked={selectedFamilias.includes(familia)}
                      onCheckedChange={(checked) => {
                        setSelectedFamilias((current) => checked
                          ? [...current, familia]
                          : current.filter((f) => f !== familia));
                      }}
                      onSelect={(event) => event.preventDefault()}
                    >
                      {familia}
                    </DropdownMenuCheckboxItem>
                  ))
                ) : (
                  <p className="text-base text-muted-foreground text-center py-2">
                    No se encontraron familias
                  </p>
                )}
              </div>
              {selectedFamilias.length > 0 && (
                <div className="p-3 border-t flex justify-between items-center">
                  <span className="text-base text-muted-foreground">
                    {selectedFamilias.length} seleccionada(s)
                  </span>
                  <Button
                    variant="ghost"
                    size="compact"
                    onClick={() => setSelectedFamilias([])}
                  >
                    Limpiar
                  </Button>
                </div>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          {selectedFamilias.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 pb-1 [&>*]:max-w-full">
              {selectedFamilias.map((familia) => (
                <Badge
                  key={familia}
                  variant="secondary"
                >
                  <span className="truncate">{familia}</span>
                  <Button type="button" variant="quiet" size="badgeIcon" aria-label={`Quitar familia ${familia}`} onClick={() => setSelectedFamilias(selectedFamilias.filter(f => f !== familia))}><X /></Button>
                </Badge>
              ))}
            </div>
          )}
        </div>

        {/* Fecha Filter */}
        <div className="flex min-w-0 flex-col border-b border-border text-left">
          <span className="text-sm text-muted-foreground">Fecha</span>
          <Select value={dateFilter} onValueChange={(v) => setDateFilter(v as typeof dateFilter)}>
            <SelectTrigger variant="filter" aria-label="Fecha">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="total">Hoy (total)</SelectItem>
              <SelectItem value="ultima_semana">Última semana</SelectItem>
              <SelectItem value="este_mes">Este mes</SelectItem>
              <SelectItem value="mes_pasado">Mes pasado</SelectItem>
              <SelectItem value="rango">Rango de fechas</SelectItem>
            </SelectContent>
          </Select>
          {dateFilter === "rango" && (
            <DropdownMenu open={isCalendarOpen} onOpenChange={setIsCalendarOpen} modal={false}>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="date"
                  size="filter"
                >
                  <CalendarIcon className="h-3.5 w-3.5 text-subtle-foreground" />
                  <span className="whitespace-normal">
                    {calendarRange?.from ? (
                      calendarRange.to ? (
                        <>
                          {calendarRange.from.toLocaleDateString("es-MX", { day: "2-digit", month: "short", year: "numeric" })}
                          {" — "}
                          {calendarRange.to.toLocaleDateString("es-MX", { day: "2-digit", month: "short", year: "numeric" })}
                        </>
                      ) : (
                        calendarRange.from.toLocaleDateString("es-MX", { day: "2-digit", month: "short", year: "numeric" })
                      )
                    ) : (
                      "Seleccionar rango"
                    )}
                  </span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" variant="calendar">
                <div onKeyDown={(event) => {
                  if (event.key !== "Escape") event.stopPropagation();
                }}>
                  <Calendar
                    autoFocus
                    mode="range"
                    selected={calendarRange}
                    onSelect={setCalendarRange}
                    numberOfMonths={isMobile ? 1 : 2}
                  />
                </div>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </section>

      <div className="flex min-w-0 flex-col gap-2">
        <div className={cn(styles.tableToolbar, "flex items-center")}>
          <Button type="button" onClick={togglePrecioUnitario} variant="filter" size="filter" aria-pressed={showPrecioUnitario}>
            Precio unitario
            <ChevronRight className={cn("h-4 w-4 text-muted-foreground transition-transform", showPrecioUnitario && "rotate-90")} />
          </Button>
        </div>
        <PresupuestoTable
          onRequestDelete={setDeleteTarget}
          data={filteredPartidas}
          status={partidasStatus}
          showPrecioUnitario={showPrecioUnitario}
          filteredPayments={dateFilter !== "total" ? filteredPayments?.paymentsByPartida : undefined}
          proyectoId={proyectoId as Id<"desarrollos">}
          filteredIndirectos={dateFilter !== "total" ? filteredPayments?.indirectos : undefined}
          filteredHonorarios={dateFilter !== "total" ? filteredPayments?.honorarios : undefined}
          dateFilterLabel={dateFilter === "total" ? undefined : dateFilter === "ultima_semana" ? "Últ. 7 días" : dateFilter === "este_mes" ? "Este mes" : dateFilter === "mes_pasado" ? "Mes pasado" : "Rango"}
        />
      </div>

      {/* Ingresos Modal */}
      <DeletePartidaDialog
        target={deleteTarget}
        currency={moneda}
        onClose={() => setDeleteTarget(null)}
        onDeleted={(removed) => {
          setSelectedPartidas(current => current.filter(name => !removed.partidas.includes(name)));
          setSelectedFamilias(current => current.filter(name => !removed.familias.includes(name)));
        }}
      />
      <IngresosModal />
      <InvoiceIntakeDialog
        hideTrigger
        open={invoiceOpen}
        onOpenChange={setInvoiceOpen}
        projectId={proyecto._id}
        projectName={proyecto.nombre}
      />
    </div>
  );
}
