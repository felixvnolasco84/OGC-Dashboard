import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { useMutation, useQuery } from "convex/react";
import { hasRoleAccess, projectModuleRoles } from "@/lib/access-roles";
import { useParams } from "react-router";
import { toast } from "sonner";
import { useUrlSearchParamsSync } from "@/hooks/use-url-state";
import {
  parseBooleanParam,
  parseEnumParam,
} from "@/lib/deepLinks";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { hasProviderManagementAccess } from "../../../convex/providerRules";
import RequisicionHistoryModal from "@/components/modals/RequisicionHistoryModal";
import RequisicionModal from "@/components/modals/RequisicionModal";
import { useRequisicionModal } from "@/hooks/nueva-requisicion-modal";
import { useRequisicionHistoryModal } from "@/hooks/requisicion-history-modal";
import {
  buildRequisicionActionGroups,
  type RequisicionActionHandlers,
} from "./requisicionActions";
import RequisicionContextMenu from "./RequisicionContextMenu";
import { RequisicionesHeader } from "./RequisicionesHeader";
import {
  REQUISICION_EXTRA_COLUMNS,
  RequisicionesCompactTable,
} from "./RequisicionesCompactTable";
import {
  RequisicionesList,
  type RequisicionesListHandle,
} from "./RequisicionesList";
import { type ActiveFilterChip } from "@/components/Tables/ActiveFilterChips";
import { useOptionalTableColumns } from "@/hooks/use-optional-table-columns";
import { RequisicionNotificationsDialog } from "./RequisicionNotificationsDialog";
import { RequisicionProviderDialog } from "./RequisicionProviderDialog";
import { RequisicionStatusDialogs } from "./RequisicionStatusDialogs";
import EstimacionReviewDialog from "@/components/modals/EstimacionReviewDialog";
import EstimacionPaymentDialog from "@/components/modals/EstimacionPaymentDialog";
import {
  formatDate,
  getRequisicionMontoTotal,
  parseDateForSort,
  type ProyectoRequisicion,
  type RequisicionClaseKey,
  type RequisicionTabKey,
} from "./requisicionesTypes";
import { useRequisicionDialogs } from "./useRequisicionDialogs";

const REQUISICION_TABS: readonly RequisicionTabKey[] = [
  "por_revisar",
  "aprobadas",
  "pagadas",
  "recibidas",
];
const REQUISICION_CLASES: readonly RequisicionClaseKey[] = [
  "todas",
  "materiales",
  "estimaciones",
];
const REQUISICION_SORT_FIELDS = ["fecha_solicitud", "tipo", "monto"] as const;
const REQUISICION_SORT_DIRS = ["asc", "desc"] as const;
const REQUISICION_VIEWS = ["cards", "table"] as const;

type RequisicionSortField = (typeof REQUISICION_SORT_FIELDS)[number];
type RequisicionSortDir = (typeof REQUISICION_SORT_DIRS)[number];
type RequisicionViewMode = (typeof REQUISICION_VIEWS)[number];

export default function ProyectoRequisicionesPage() {
  const { proyectoId } = useParams<{ proyectoId: string }>();
  const { searchParams, updateParams } = useUrlSearchParamsSync();
  const invalidReqToastRef = useRef<string | null>(null);
  const invalidHistoryToastRef = useRef<string | null>(null);
  const prevReqStateRef = useRef<{
    urlReq: string | null;
    isOpen: boolean;
    reqId: Id<"requisiciones"> | null;
  }>({
    urlReq: null,
    isOpen: false,
    reqId: null,
  });
  const prevHistoryStateRef = useRef<{
    urlHistory: string | null;
    isOpen: boolean;
  }>({
    urlHistory: null,
    isOpen: false,
  });
  const prevNotificationsStateRef = useRef<{
    urlNotifications: boolean;
    isOpen: boolean;
  }>({
    urlNotifications: false,
    isOpen: false,
  });
  const listRef = useRef<RequisicionesListHandle>(null);

  const urlSearchQuery = searchParams.get("q") || "";
  const [searchTerm, setSearchTerm] = useState(urlSearchQuery);
  const statusFilter = searchParams.get("status") || "all";
  const tipoFilter = searchParams.get("tipo") || "all";
  const claseFilter = parseEnumParam<RequisicionClaseKey>(
    searchParams.get("clase"),
    REQUISICION_CLASES,
    "todas",
  );
  const proveedorFilter = searchParams.get("proveedor") || "all";
  const dateFrom = searchParams.get("desde") || "";
  const dateTo = searchParams.get("hasta") || "";
  const sortField = parseEnumParam<RequisicionSortField>(
    searchParams.get("sort"),
    REQUISICION_SORT_FIELDS,
    "fecha_solicitud",
  );
  const sortDirection = parseEnumParam<RequisicionSortDir>(
    searchParams.get("dir"),
    REQUISICION_SORT_DIRS,
    "desc",
  );
  const viewMode = parseEnumParam<RequisicionViewMode>(
    searchParams.get("view"),
    REQUISICION_VIEWS,
    "cards",
  );
  const [showFilters, setShowFilters] = useState(() =>
    Boolean(
      (searchParams.get("status") && searchParams.get("status") !== "all") ||
        (searchParams.get("tipo") && searchParams.get("tipo") !== "all") ||
        (searchParams.get("proveedor") && searchParams.get("proveedor") !== "all") ||
        searchParams.get("desde") ||
        searchParams.get("hasta"),
    ),
  );
  const extraColumns = useOptionalTableColumns(REQUISICION_EXTRA_COLUMNS, {
    storageKey: "proyecto-requisiciones-table",
  });

  useEffect(() => {
    setSearchTerm((current) => (current === urlSearchQuery ? current : urlSearchQuery));
  }, [urlSearchQuery]);

  const handleSearchTermChange = useCallback(
    (value: string) => {
      setSearchTerm(value);
      updateParams({ q: value.trim() ? value : null }, { replace: true });
    },
    [updateParams],
  );
  const [activeTab, setActiveTab] = useState<RequisicionTabKey>(() =>
    parseEnumParam(searchParams.get("tab"), REQUISICION_TABS, "por_revisar"),
  );
  const [expandedCards, setExpandedCards] = useState<Set<string>>(
    () => new Set(),
  );
  const [contextMenu, setContextMenu] = useState<{
    requisicionId: Id<"requisiciones">;
    x: number;
    y: number;
    returnFocus: HTMLElement | null;
  } | null>(null);
  const closeContextMenu = useCallback(() => setContextMenu(null), []);
  const [emailDialogOpen, setEmailDialogOpen] = useState(false);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const headerMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const pendingHeaderAction = useRef<{
    action: "history" | "notifications";
    context: string;
  } | null>(null);

  const [providerDialogOpen, setProviderDialogOpen] = useState(false);
  const [selectedRequisicionForProvider, setSelectedRequisicionForProvider] =
    useState<Id<"requisiciones"> | null>(null);
  const [estimacionReviewState, setEstimacionReviewState] = useState<{
    open: boolean;
    id: Id<"requisiciones"> | null;
    mode: "review" | "adjust_amortizacion";
  }>({ open: false, id: null, mode: "review" });
  const [estimacionPaymentId, setEstimacionPaymentId] =
    useState<Id<"requisiciones"> | null>(null);

  const [editedQuantities, setEditedQuantities] = useState<
    Record<string, number>
  >({});
  const [reviewingItemId, setReviewingItemId] = useState<string | null>(null);
  const reviewingItemRef = useRef(false);

  const proyecto = useQuery(
    api.desarrollos.getById,
    proyectoId ? { id: proyectoId as Id<"desarrollos"> } : "skip",
  );
  const requisiciones = useQuery(
    api.requisiciones.getByProyecto,
    proyectoId ? { proyecto: proyectoId as Id<"desarrollos"> } : "skip",
  );
  const currentUser = useQuery(api.users.getCurrentUser);
  const unreadRequisiciones = useQuery(
    api.requisicion_history.getUnreadRequisiciones,
    proyectoId ? { proyecto: proyectoId as Id<"desarrollos"> } : "skip",
  );
  const reviewSingleItemMutation = useMutation(
    api.requisiciones.reviewSingleItem,
  );

  const unreadNotificationCount = useMemo(
    () =>
      Object.values(unreadRequisiciones ?? {}).reduce(
        (total, count) => total + count,
        0,
      ),
    [unreadRequisiciones],
  );

  const headerContext = `${proyectoId}:${currentUser?._id}:${currentUser?.role}`;
  useEffect(() => {
    pendingHeaderAction.current = null;
    setHeaderMenuOpen(false);
  }, [headerContext]);

  const canManageProviders = hasProviderManagementAccess(currentUser);
  const defaultTab: RequisicionTabKey =
    currentUser?.role === "almacenista" ? "pagadas" : "por_revisar";

  useEffect(() => {
    const rawTab = searchParams.get("tab");
    const nextTab = rawTab
      ? parseEnumParam(rawTab, REQUISICION_TABS, defaultTab)
      : defaultTab;
    setActiveTab(nextTab);
  }, [defaultTab, searchParams]);

  const handleActiveTabChange = useCallback(
    (nextTab: RequisicionTabKey) => {
      setActiveTab(nextTab);
      updateParams(
        { tab: nextTab === defaultTab ? null : nextTab },
        { replace: true },
      );
    },
    [defaultTab, updateParams],
  );

  const requisicionModal = useRequisicionModal();
  const historyModal = useRequisicionHistoryModal();
  const canCreateRequisicion =
    currentUser?.role === "admin" ||
    currentUser?.role === "user" ||
    currentUser?.role === "contratista";

  useEffect(() => {
    if (!proyectoId || !currentUser || searchParams.get("nueva") !== "1") return;
    if (canCreateRequisicion && !searchParams.has("requisicion")) {
      requisicionModal.onOpen({ projectId: proyectoId as Id<"desarrollos"> }, "create");
    }
    updateParams({ nueva: null }, { replace: true });
  }, [canCreateRequisicion, currentUser, proyectoId, requisicionModal, searchParams, updateParams]);

  useEffect(() => {
    const urlReq = searchParams.get("requisicion");
    const isModalOpen = requisicionModal.isOpen;
    const modalMode = requisicionModal.mode;
    const modalReqId = requisicionModal.context?.requisicionId ?? null;
    const prev = prevReqStateRef.current;

    const urlChanged = urlReq !== prev.urlReq;
    const modalJustClosed = prev.isOpen && !isModalOpen;
    const modalOpenedOrChanged =
      isModalOpen &&
      (modalMode === "view" || modalMode === "edit") &&
      modalReqId &&
      (!prev.isOpen || modalReqId !== prev.reqId);

    prevReqStateRef.current = {
      urlReq,
      isOpen: isModalOpen,
      reqId: modalReqId,
    };

    if (urlChanged && !urlReq) {
      invalidReqToastRef.current = null;
      if (isModalOpen && modalReqId) {
        requisicionModal.onClose();
      }
      return;
    }

    if (modalJustClosed && prev.reqId && urlReq === prev.reqId) {
      updateParams({ requisicion: null }, { replace: true });
      return;
    }

    if (modalOpenedOrChanged && modalReqId !== urlReq) {
      updateParams({ requisicion: modalReqId }, { replace: false });
      return;
    }

    if (!urlReq || !proyectoId) return;

    if (!requisiciones) return;
    const requisicion = requisiciones.find((item) => item._id === urlReq);
    if (!requisicion) {
      if (invalidReqToastRef.current !== urlReq) {
        invalidReqToastRef.current = urlReq;
        toast.error("No se encontró la requisición o no tienes permiso para verla.");
      }
      updateParams({ requisicion: null }, { replace: true });
      return;
    }

    invalidReqToastRef.current = null;
    if (!isModalOpen || modalReqId !== requisicion._id) {
      requisicionModal.onOpen(
        {
          projectId: proyectoId as Id<"desarrollos">,
          requisicionId: requisicion._id,
        },
        "view",
      );
    }
  }, [proyectoId, requisicionModal, requisiciones, searchParams, updateParams]);

  useEffect(() => {
    const urlHistory = searchParams.get("history");
    const isHistoryOpen = historyModal.isOpen;
    const historyMode = historyModal.mode;
    const historyReqId = historyModal.requisicionId;
    const prev = prevHistoryStateRef.current;

    const urlChanged = urlHistory !== prev.urlHistory;
    const justClosed = prev.isOpen && !isHistoryOpen;
    const serializedModalHistory = isHistoryOpen
      ? historyMode === "single" && historyReqId
        ? historyReqId
        : "1"
      : null;

    prevHistoryStateRef.current = {
      urlHistory,
      isOpen: isHistoryOpen,
    };

    if (urlChanged && !urlHistory) {
      invalidHistoryToastRef.current = null;
      if (isHistoryOpen) historyModal.close();
      return;
    }

    if (justClosed && urlHistory) {
      updateParams({ history: null }, { replace: true });
      return;
    }

    if (isHistoryOpen && serializedModalHistory && serializedModalHistory !== urlHistory) {
      updateParams({ history: serializedModalHistory }, { replace: false });
      return;
    }

    if (!urlHistory || !proyectoId) return;

    if (urlHistory === "1" || urlHistory === "true") {
      invalidHistoryToastRef.current = null;
      if (!isHistoryOpen || historyMode !== "all") {
        historyModal.openAllHistory(proyectoId as Id<"desarrollos">);
      }
      return;
    }

    if (!requisiciones) return;
    const requisicion = requisiciones.find((item) => item._id === urlHistory);
    if (!requisicion) {
      if (invalidHistoryToastRef.current !== urlHistory) {
        invalidHistoryToastRef.current = urlHistory;
        toast.error("No se encontró el historial de la requisición solicitada.");
      }
      updateParams({ history: null }, { replace: true });
      return;
    }

    invalidHistoryToastRef.current = null;
    if (!isHistoryOpen || historyMode !== "single" || historyReqId !== requisicion._id) {
      historyModal.openSingleHistory(
        proyectoId as Id<"desarrollos">,
        requisicion._id,
      );
    }
  }, [historyModal, proyectoId, requisiciones, searchParams, updateParams]);

  useEffect(() => {
    const urlNotifications = parseBooleanParam(searchParams.get("notifications"));
    const prev = prevNotificationsStateRef.current;
    const urlChanged = urlNotifications !== prev.urlNotifications;
    const justClosed = prev.isOpen && !emailDialogOpen;
    const justOpened = !prev.isOpen && emailDialogOpen;

    prevNotificationsStateRef.current = {
      urlNotifications,
      isOpen: emailDialogOpen,
    };

    if (urlChanged) {
      setEmailDialogOpen(urlNotifications);
      return;
    }
    if (justClosed && urlNotifications) {
      updateParams({ notifications: null }, { replace: true });
    } else if (justOpened && !urlNotifications) {
      updateParams({ notifications: "1" }, { replace: false });
    }
  }, [emailDialogOpen, searchParams, updateParams]);

  const providerOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const req of requisiciones ?? []) {
      if (req.proveedor_id && req.proveedor?.razon_social) {
        map.set(req.proveedor_id, req.proveedor.razon_social);
      }
    }
    return Array.from(map.entries())
      .map(([id, label]) => ({ id, label }))
      .sort((a, b) => a.label.localeCompare(b.label, "es"));
  }, [requisiciones]);

  const requisicionesByClase = useMemo(() => {
    if (!requisiciones) return [];
    if (claseFilter === "materiales") {
      return requisiciones.filter((r) => r.tipo !== "estimacion");
    }
    if (claseFilter === "estimaciones") {
      return requisiciones.filter((r) => r.tipo === "estimacion");
    }
    return requisiciones;
  }, [requisiciones, claseFilter]);

  const claseCounts = useMemo<Record<RequisicionClaseKey, number>>(() => {
    if (!requisiciones) return { todas: 0, materiales: 0, estimaciones: 0 };
    const estimaciones = requisiciones.filter((r) => r.tipo === "estimacion").length;
    return {
      todas: requisiciones.length,
      materiales: requisiciones.length - estimaciones,
      estimaciones,
    };
  }, [requisiciones]);

  const filteredRequisiciones = useMemo(() => {
    if (!requisicionesByClase) return [];
    const searchLower = searchTerm.trim().toLowerCase();
    const fromTime = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : null;
    const toTime = dateTo ? new Date(`${dateTo}T23:59:59.999`).getTime() : null;

    const filtered = requisicionesByClase.filter((req) => {
      let matchesTab = true;
      switch (activeTab) {
        case "por_revisar":
          matchesTab = req.status_revision === "Pendiente de revisión";
          break;
        case "aprobadas":
          matchesTab =
            req.status_revision === "Aprobada" ||
            req.status_revision === "Parcialmente Aprobada";
          break;
        case "pagadas":
          matchesTab = req.status === "Pagado";
          break;
        case "recibidas":
          matchesTab =
            req.tipo === "estimacion"
              ? Boolean(req.tiene_factura)
              : req.status_entrega === "Completo";
          break;
      }

      const matchesSearch =
        !searchLower ||
        req.solicitante_nombre?.toLowerCase().includes(searchLower) ||
        req.descripcion?.toLowerCase().includes(searchLower) ||
        req.proveedor?.razon_social?.toLowerCase().includes(searchLower) ||
        req.contrato?.nombre?.toLowerCase().includes(searchLower) ||
        req.estimacion?.codigo?.toLowerCase().includes(searchLower) ||
        req.partida?.nombre?.toLowerCase().includes(searchLower) ||
        req.items?.some(
          (item) =>
            item.familia?.toLowerCase().includes(searchLower) ||
            item.sub_partida?.toLowerCase().includes(searchLower),
        );

      const matchesStatus =
        statusFilter === "all" || req.status === statusFilter;
      const matchesTipo = tipoFilter === "all" || req.tipo === tipoFilter;
      const matchesProveedor =
        proveedorFilter === "all" ||
        (proveedorFilter === "unassigned"
          ? !req.proveedor_id
          : req.proveedor_id === proveedorFilter);

      let matchesDate = true;
      if (fromTime !== null || toTime !== null) {
        const reqTime = parseDateForSort(req.fecha_solicitud);
        if (!reqTime) {
          matchesDate = false;
        } else {
          if (fromTime !== null && reqTime < fromTime) matchesDate = false;
          if (toTime !== null && reqTime > toTime) matchesDate = false;
        }
      }

      return matchesTab && matchesSearch && matchesStatus && matchesTipo && matchesProveedor && matchesDate;
    });

    filtered.sort((a, b) => {
      let comparison = 0;
      if (sortField === "fecha_solicitud") {
        comparison =
          parseDateForSort(a.fecha_solicitud) -
          parseDateForSort(b.fecha_solicitud);
      } else if (sortField === "tipo") {
        comparison = a.tipo.localeCompare(b.tipo);
      } else {
        comparison = getRequisicionMontoTotal(a) - getRequisicionMontoTotal(b);
      }
      return sortDirection === "asc" ? comparison : -comparison;
    });

    return filtered;
  }, [
    requisicionesByClase,
    searchTerm,
    statusFilter,
    tipoFilter,
    proveedorFilter,
    dateFrom,
    dateTo,
    sortField,
    sortDirection,
    activeTab,
  ]);

  const clearFilters = useCallback(() => {
    setSearchTerm("");
    updateParams(
      {
        q: null,
        status: null,
        tipo: null,
        proveedor: null,
        desde: null,
        hasta: null,
        sort: null,
        dir: null,
      },
      { replace: true },
    );
  }, [updateParams]);

  const toggleSort = useCallback(
    (field: RequisicionSortField) => {
      if (sortField === field) {
        const nextDir = sortDirection === "asc" ? "desc" : "asc";
        updateParams(
          {
            sort: field === "fecha_solicitud" ? null : field,
            dir: nextDir === "desc" ? null : nextDir,
          },
          { replace: true },
        );
      } else {
        updateParams(
          {
            sort: field === "fecha_solicitud" ? null : field,
            dir: null,
          },
          { replace: true },
        );
      }
    },
    [sortDirection, sortField, updateParams],
  );

  const hasActiveFilters = Boolean(
    searchTerm.trim() ||
      statusFilter !== "all" ||
      tipoFilter !== "all" ||
      proveedorFilter !== "all" ||
      dateFrom ||
      dateTo,
  );

  const activeFilterChips = useMemo<ActiveFilterChip[]>(() => {
    const chips: ActiveFilterChip[] = [];
    if (searchTerm.trim()) {
      chips.push({
        id: "search",
        label: `Búsqueda: ${searchTerm.trim()}`,
        onRemove: () => handleSearchTermChange(""),
      });
    }
    if (statusFilter !== "all") {
      chips.push({
        id: "status",
        label: `Estado: ${statusFilter}`,
        onRemove: () => updateParams({ status: null }, { replace: true }),
      });
    }
    if (tipoFilter !== "all") {
      chips.push({
        id: "tipo",
        label: `Tipo: ${tipoFilter}`,
        onRemove: () => updateParams({ tipo: null }, { replace: true }),
      });
    }
    if (proveedorFilter !== "all") {
      const label =
        proveedorFilter === "unassigned"
          ? "Sin proveedor"
          : providerOptions.find((p) => p.id === proveedorFilter)?.label || "Proveedor";
      chips.push({
        id: "proveedor",
        label: `Proveedor: ${label}`,
        onRemove: () => updateParams({ proveedor: null }, { replace: true }),
      });
    }
    if (dateFrom || dateTo) {
      chips.push({
        id: "date",
        label: `Fecha: ${dateFrom || "…"} - ${dateTo || "…"}`,
        onRemove: () => updateParams({ desde: null, hasta: null }, { replace: true }),
      });
    }
    return chips;
  }, [
    searchTerm,
    handleSearchTermChange,
    statusFilter,
    tipoFilter,
    proveedorFilter,
    providerOptions,
    dateFrom,
    dateTo,
    updateParams,
  ]);

  const tabCounts = useMemo(() => {
    if (!requisicionesByClase) {
      return { por_revisar: 0, aprobadas: 0, pagadas: 0, recibidas: 0 };
    }
    return {
      por_revisar: requisicionesByClase.filter(
        (r) => r.status_revision === "Pendiente de revisión",
      ).length,
      aprobadas: requisicionesByClase.filter(
        (r) =>
          r.status_revision === "Aprobada" ||
          r.status_revision === "Parcialmente Aprobada",
      ).length,
      pagadas: requisicionesByClase.filter((r) => r.status === "Pagado").length,
      recibidas: requisicionesByClase.filter((r) =>
        r.tipo === "estimacion"
          ? Boolean(r.tiene_factura)
          : r.status_entrega === "Completo",
      ).length,
    };
  }, [requisicionesByClase]);

  const montoTotal = useMemo(() => {
    if (!requisicionesByClase) return 0;
    return requisicionesByClase.reduce(
      (sum, req) => sum + getRequisicionMontoTotal(req),
      0,
    );
  }, [requisicionesByClase]);

  const isReviewUser =
    currentUser?.role === "admin" || currentUser?.role === "finance";

  const focusReviewMaterials = useCallback(
    (req: ProyectoRequisicion) => {
      if (!isReviewUser) return;
      setExpandedCards((current) => new Set(current).add(req._id));
      listRef.current?.scrollToRequisicion(req._id);
      requestAnimationFrame(() => {
        const materials = Array.from(
          document.querySelectorAll<HTMLElement>(
            `[data-requisicion-id="${req._id}"] [data-material-layout]`,
          ),
        ).find((element) => element.offsetHeight > 0);
        materials?.scrollIntoView({ block: "nearest" });
        materials
          ?.querySelector<HTMLInputElement>('input[type="number"]:not([disabled])')
          ?.focus({ preventScroll: true });
      });
      toast.info("Revisa las cantidades y aprueba o rechaza cada material.");
    },
    [isReviewUser],
  );

  const {
    isSubmittingStatusHistory,
    pendingStatusChange,
    openDeleteDialog,
    openRemissionDialog,
    openOnsitePaymentDialog,
    openPipelineStatusDialog,
    openPaymentStatusDialog,
    openDeliveryStatusDialog,
    dialogsProps,
  } = useRequisicionDialogs({
    requisiciones,
    currentUser,
    isReviewUser,
    onReviewApproval: focusReviewMaterials,
  });

  const toggleCard = useCallback((id: string) => {
    setExpandedCards((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleApproveItem = useCallback(
    async (itemId: Id<"requisicion_items">, cantidad?: number) => {
      if (!currentUser || reviewingItemRef.current) return;
      reviewingItemRef.current = true;
      setReviewingItemId(itemId);
      try {
        const result = await reviewSingleItemMutation({
          item_id: itemId,
          status_revision: "aprobado",
          cantidad_aprobada: cantidad,
          reviewer_id: currentUser._id,
          reviewer_name: currentUser.name,
        });
        if (result.allReviewed) {
          const statusMsg =
            result.status_revision === "Aprobada"
              ? "Requisición aprobada"
              : result.status_revision === "Rechazada"
                ? "Requisición rechazada"
                : "Requisición parcialmente aprobada";
          toast.success(statusMsg);
        }
      } catch (error) {
        console.error("Error approving item:", error);
        toast.error("Error al aprobar item");
      } finally {
        reviewingItemRef.current = false;
        setReviewingItemId(null);
      }
    },
    [currentUser, reviewSingleItemMutation],
  );

  const handleRejectItem = useCallback(
    async (itemId: Id<"requisicion_items">) => {
      if (!currentUser || reviewingItemRef.current) return;
      reviewingItemRef.current = true;
      setReviewingItemId(itemId);
      try {
        const result = await reviewSingleItemMutation({
          item_id: itemId,
          status_revision: "rechazado",
          reviewer_id: currentUser._id,
          reviewer_name: currentUser.name,
        });
        if (result.allReviewed) {
          const statusMsg =
            result.status_revision === "Aprobada"
              ? "Requisición aprobada"
              : result.status_revision === "Rechazada"
                ? "Requisición rechazada"
                : "Requisición parcialmente aprobada";
          toast.success(statusMsg);
        }
      } catch (error) {
        console.error("Error rejecting item:", error);
        toast.error("Error al rechazar item");
      } finally {
        reviewingItemRef.current = false;
        setReviewingItemId(null);
      }
    },
    [currentUser, reviewSingleItemMutation],
  );

  const updateEditedQty = useCallback((itemId: string, qty: number) => {
    setEditedQuantities((prev) => ({ ...prev, [itemId]: qty }));
  }, []);

  const openProviderDialog = useCallback((requisicionId: Id<"requisiciones">) => {
    setSelectedRequisicionForProvider(requisicionId);
    setProviderDialogOpen(true);
  }, []);

  const openRequisicionDetails = useCallback(
    (id: Id<"requisiciones">) => {
      if (!proyectoId) return;
      requisicionModal.onOpen(
        { projectId: proyectoId as Id<"desarrollos">, requisicionId: id },
        "view",
      );
    },
    [proyectoId, requisicionModal],
  );

  const openRequisicionEdit = useCallback(
    (id: Id<"requisiciones">) => {
      if (!proyectoId) return;
      requisicionModal.onOpen(
        { projectId: proyectoId as Id<"desarrollos">, requisicionId: id },
        "edit",
      );
    },
    [proyectoId, requisicionModal],
  );

  const openRequisicionContextMenu = useCallback(
    (event: MouseEvent<HTMLElement>, id: Id<"requisiciones">) => {
      if (
        event.target instanceof HTMLElement &&
        event.target.closest("input, textarea, [contenteditable=true]")
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const target =
        event.target instanceof HTMLElement
          ? event.target.closest<HTMLElement>("button")
          : null;
      setContextMenu({
        requisicionId: id,
        x: event.clientX,
        y: event.clientY,
        returnFocus:
          target ??
          event.currentTarget.querySelector<HTMLElement>(
            "[data-requisicion-title]",
          ),
      });
    },
    [],
  );

  const openKeyboardContextMenu = useCallback(
    (event: KeyboardEvent<HTMLElement>, id: Id<"requisiciones">) => {
      if (
        event.key !== "ContextMenu" &&
        !(event.shiftKey && event.key === "F10")
      ) {
        return;
      }
      if (
        !(event.target instanceof HTMLElement) ||
        event.target.closest("input, textarea, [contenteditable=true]")
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const bounds = event.target.getBoundingClientRect();
      setContextMenu({
        requisicionId: id,
        x: bounds.left,
        y: bounds.bottom,
        returnFocus: event.target,
      });
    },
    [],
  );

  const actionHandlers = useMemo<RequisicionActionHandlers>(
    () => ({
      proyectoId: proyectoId as Id<"desarrollos">,
      currentUser,
      isSubmittingStatusHistory,
      pendingStatusChange,
      onOpenDetails: openRequisicionDetails,
      onOpenHistory: historyModal.openSingleHistory,
      onOpenRemission: openRemissionDialog,
      onOpenOnsitePayment: openOnsitePaymentDialog,
      onOpenEdit: openRequisicionEdit,
      onOpenProvider: openProviderDialog,
      onOpenPipelineStage: openPipelineStatusDialog,
      onOpenPaymentStatus: openPaymentStatusDialog,
      onOpenDeliveryStatus: openDeliveryStatusDialog,
      onOpenDelete: openDeleteDialog,
      onOpenEstimacionReview: (id, mode = "review") =>
        setEstimacionReviewState({ open: true, id, mode }),
      onOpenEstimacionPayment: (id) => setEstimacionPaymentId(id),
    }),
    [
      currentUser,
      historyModal.openSingleHistory,
      isSubmittingStatusHistory,
      openDeleteDialog,
      openDeliveryStatusDialog,
      openOnsitePaymentDialog,
      openPaymentStatusDialog,
      openPipelineStatusDialog,
      openProviderDialog,
      openRemissionDialog,
      openRequisicionDetails,
      openRequisicionEdit,
      pendingStatusChange,
      proyectoId,
    ],
  );

  const contextMenuRequisicion = contextMenu
    ? filteredRequisiciones.find((req) => req._id === contextMenu.requisicionId)
    : undefined;
  useEffect(() => {
    if (contextMenu && !contextMenuRequisicion) closeContextMenu();
  }, [contextMenu, contextMenuRequisicion, closeContextMenu]);

  if (!proyecto) {
    return (
      <div className="bg-card min-h-screen flex items-center justify-center">
        <p className="text-muted-foreground">Cargando...</p>
      </div>
    );
  }

  return (
    <div className="min-w-0 bg-card min-h-screen" data-requisiciones-page>
      <div className="w-full min-w-0 max-w-full mx-auto py-4 text-left md:py-6 xl:py-8">
        <RequisicionesHeader
          projectName={proyecto.nombre}
          userRole={currentUser?.role}
          canCreateRequisicion={canCreateRequisicion}
          headerMenuOpen={headerMenuOpen}
          onHeaderMenuOpenChange={setHeaderMenuOpen}
          headerMenuTriggerRef={headerMenuTriggerRef}
          pendingHeaderAction={pendingHeaderAction}
          headerContext={headerContext}
          unreadNotificationCount={unreadNotificationCount}
          totalCount={requisiciones?.length || 0}
          montoTotal={montoTotal}
          filteredCount={filteredRequisiciones.length}
          searchTerm={searchTerm}
          onSearchTermChange={handleSearchTermChange}
          hasActiveFilters={hasActiveFilters}
          onClearFilters={clearFilters}
          showFilters={showFilters}
          onToggleFilters={() => setShowFilters((prev) => !prev)}
          statusFilter={statusFilter}
          onStatusFilterChange={(value) =>
            updateParams({ status: value === "all" ? null : value }, { replace: true })
          }
          tipoFilter={tipoFilter}
          onTipoFilterChange={(value) =>
            updateParams({ tipo: value === "all" ? null : value }, { replace: true })
          }
          proveedorFilter={proveedorFilter}
          onProveedorFilterChange={(value) =>
            updateParams({ proveedor: value === "all" ? null : value }, { replace: true })
          }
          providerOptions={providerOptions}
          dateFrom={dateFrom}
          onDateFromChange={(value) =>
            updateParams({ desde: value || null }, { replace: true })
          }
          dateTo={dateTo}
          onDateToChange={(value) =>
            updateParams({ hasta: value || null }, { replace: true })
          }
          sortField={sortField}
          sortDirection={sortDirection}
          onToggleSort={toggleSort}
          viewMode={viewMode}
          onViewModeChange={(nextView) =>
            updateParams({ view: nextView === "cards" ? null : nextView }, { replace: true })
          }
          isColumnVisible={extraColumns.isVisible}
          onToggleColumn={extraColumns.toggle}
          onResetColumns={extraColumns.reset}
          hasColumnOverrides={extraColumns.hasOverrides}
          activeFilterChips={activeFilterChips}
          activeClase={claseFilter}
          onActiveClaseChange={(nextClase) =>
            updateParams(
              { clase: nextClase === "todas" ? null : nextClase },
              { replace: true },
            )
          }
          claseCounts={claseCounts}
          activeTab={activeTab}
          onActiveTabChange={handleActiveTabChange}
          tabCounts={tabCounts}
          onCreateRequisicion={() =>
            requisicionModal.onOpen(
              { projectId: proyectoId as Id<"desarrollos"> },
              "create",
            )
          }
          onOpenHistory={() =>
            historyModal.openAllHistory(proyectoId as Id<"desarrollos">)
          }
          onOpenNotifications={() => setEmailDialogOpen(true)}
        />

        {viewMode === "table" ? (
          <RequisicionesCompactTable
            isLoading={!requisiciones}
            requisiciones={filteredRequisiciones}
            unreadRequisiciones={unreadRequisiciones}
            isSubmittingStatusHistory={isSubmittingStatusHistory}
            pendingStatusChange={pendingStatusChange}
            actionHandlers={actionHandlers}
            isColumnVisible={extraColumns.isVisible}
            onOpenDetails={openRequisicionDetails}
            onOpenContextMenu={openRequisicionContextMenu}
            onOpenKeyboardContextMenu={openKeyboardContextMenu}
          />
        ) : (
          <RequisicionesList
            ref={listRef}
            isLoading={!requisiciones}
            requisiciones={filteredRequisiciones}
            expandedCards={expandedCards}
            unreadRequisiciones={unreadRequisiciones}
            isSubmittingStatusHistory={isSubmittingStatusHistory}
            pendingStatusChange={pendingStatusChange}
            activeTab={activeTab}
            isReviewUser={isReviewUser}
            canOpenContract={Boolean(currentUser && hasRoleAccess(currentUser.role, projectModuleRoles.contratos))}
            editedQuantities={editedQuantities}
            reviewingItemId={reviewingItemId}
            actionHandlers={actionHandlers}
            onToggleCard={toggleCard}
            onOpenDetails={openRequisicionDetails}
            onOpenContextMenu={openRequisicionContextMenu}
            onOpenKeyboardContextMenu={openKeyboardContextMenu}
            onQuantityChange={updateEditedQty}
            onApproveItem={handleApproveItem}
            onRejectItem={handleRejectItem}
          />
        )}
      </div>

      {contextMenu && contextMenuRequisicion && (
        <RequisicionContextMenu
          position={contextMenu}
          groups={buildRequisicionActionGroups(
            contextMenuRequisicion,
            actionHandlers,
          )}
          ariaLabel={`Acciones de requisición de ${contextMenuRequisicion.solicitante_nombre || "solicitante"}, solicitada el ${formatDate(contextMenuRequisicion.fecha_solicitud)}`}
          returnFocus={contextMenu.returnFocus}
          onClose={closeContextMenu}
        />
      )}

      <RequisicionStatusDialogs {...dialogsProps} />

      {proyectoId && (
        <RequisicionNotificationsDialog
          open={emailDialogOpen}
          onOpenChange={setEmailDialogOpen}
          returnFocusRef={headerMenuTriggerRef}
          proyectoId={proyectoId as Id<"desarrollos">}
          projectName={proyecto.nombre}
          requisiciones={requisiciones}
          currentUser={currentUser}
        />
      )}

      <RequisicionProviderDialog
        open={providerDialogOpen}
        onOpenChange={setProviderDialogOpen}
        selectedRequisicionId={selectedRequisicionForProvider}
        canManageProviders={canManageProviders}
        currentUser={currentUser}
      />

      <RequisicionModal />
      <RequisicionHistoryModal returnFocusRef={headerMenuTriggerRef} />
      <EstimacionReviewDialog
        open={estimacionReviewState.open}
        onOpenChange={(open) =>
          setEstimacionReviewState((curr) => ({ ...curr, open }))
        }
        requisicionId={estimacionReviewState.id}
        mode={estimacionReviewState.mode}
      />
      <EstimacionPaymentDialog
        open={Boolean(estimacionPaymentId)}
        onOpenChange={(open) => !open && setEstimacionPaymentId(null)}
        requisicionId={estimacionPaymentId}
      />
    </div>
  );
}
