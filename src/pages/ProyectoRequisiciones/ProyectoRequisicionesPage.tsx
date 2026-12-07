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
import { useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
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
  RequisicionesList,
  type RequisicionesListHandle,
} from "./RequisicionesList";
import { RequisicionNotificationsDialog } from "./RequisicionNotificationsDialog";
import { RequisicionProviderDialog } from "./RequisicionProviderDialog";
import { RequisicionStatusDialogs } from "./RequisicionStatusDialogs";
import {
  formatDate,
  parseDateForSort,
  type ProyectoRequisicion,
  type RequisicionTabKey,
} from "./requisicionesTypes";
import { useRequisicionDialogs } from "./useRequisicionDialogs";

export default function ProyectoRequisicionesPage() {
  const { proyectoId } = useParams<{ proyectoId: string }>();
  const [searchParams] = useSearchParams();
  const openedDeepLinkRef = useRef<string>();
  const listRef = useRef<RequisicionesListHandle>(null);

  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [tipoFilter, setTipoFilter] = useState<string>("all");
  const [sortField, setSortField] = useState<"fecha_solicitud" | "tipo">(
    "fecha_solicitud",
  );
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("desc");
  const [showFilters, setShowFilters] = useState(false);
  const [activeTab, setActiveTab] =
    useState<RequisicionTabKey>("por_revisar");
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
  useEffect(() => {
    if (currentUser?.role === "almacenista") setActiveTab("pagadas");
  }, [currentUser?.role]);

  const requisicionModal = useRequisicionModal();
  const historyModal = useRequisicionHistoryModal();

  useEffect(() => {
    const requestedId = searchParams.get("requisicion");
    if (
      !requestedId ||
      openedDeepLinkRef.current === requestedId ||
      !proyectoId ||
      !requisiciones
    ) {
      return;
    }
    const requisicion = requisiciones.find((item) => item._id === requestedId);
    if (!requisicion) return;
    openedDeepLinkRef.current = requestedId;
    requisicionModal.onOpen(
      {
        projectId: proyectoId as Id<"desarrollos">,
        requisicionId: requisicion._id,
      },
      "view",
    );
  }, [proyectoId, requisicionModal, requisiciones, searchParams]);

  const filteredRequisiciones = useMemo(() => {
    if (!requisiciones) return [];
    const searchLower = searchTerm.toLowerCase();
    const filtered = requisiciones.filter((req) => {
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
          matchesTab = req.status_entrega === "Completo";
          break;
      }

      const matchesSearch =
        !searchTerm ||
        req.solicitante_nombre?.toLowerCase().includes(searchLower) ||
        req.descripcion?.toLowerCase().includes(searchLower) ||
        req.items?.some(
          (item) =>
            item.familia?.toLowerCase().includes(searchLower) ||
            item.sub_partida?.toLowerCase().includes(searchLower),
        );

      const matchesStatus =
        statusFilter === "all" || req.status === statusFilter;
      const matchesTipo = tipoFilter === "all" || req.tipo === tipoFilter;

      return matchesTab && matchesSearch && matchesStatus && matchesTipo;
    });

    filtered.sort((a, b) => {
      let comparison = 0;
      if (sortField === "fecha_solicitud") {
        comparison =
          parseDateForSort(a.fecha_solicitud) -
          parseDateForSort(b.fecha_solicitud);
      } else if (sortField === "tipo") {
        comparison = a.tipo.localeCompare(b.tipo);
      }
      return sortDirection === "asc" ? comparison : -comparison;
    });

    return filtered;
  }, [
    requisiciones,
    searchTerm,
    statusFilter,
    tipoFilter,
    sortField,
    sortDirection,
    activeTab,
  ]);

  const clearFilters = useCallback(() => {
    setSearchTerm("");
    setStatusFilter("all");
    setTipoFilter("all");
    setSortField("fecha_solicitud");
    setSortDirection("desc");
  }, []);

  const toggleSort = useCallback((field: "fecha_solicitud" | "tipo") => {
    setSortField((current) => {
      if (current === field) {
        setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
        return current;
      }
      setSortDirection("desc");
      return field;
    });
  }, []);

  const hasActiveFilters = Boolean(
    searchTerm || statusFilter !== "all" || tipoFilter !== "all",
  );

  const tabCounts = useMemo(() => {
    if (!requisiciones) {
      return { por_revisar: 0, aprobadas: 0, pagadas: 0, recibidas: 0 };
    }
    return {
      por_revisar: requisiciones.filter(
        (r) => r.status_revision === "Pendiente de revisión",
      ).length,
      aprobadas: requisiciones.filter(
        (r) =>
          r.status_revision === "Aprobada" ||
          r.status_revision === "Parcialmente Aprobada",
      ).length,
      pagadas: requisiciones.filter((r) => r.status === "Pagado").length,
      recibidas: requisiciones.filter((r) => r.status_entrega === "Completo")
        .length,
    };
  }, [requisiciones]);

  const montoTotal = useMemo(() => {
    if (!requisiciones) return 0;
    return requisiciones.reduce((sum, req) => {
      const reqTotal =
        req.items?.reduce((s, item) => s + (item.monto || 0), 0) || 0;
      return sum + reqTotal;
    }, 0);
  }, [requisiciones]);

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
    (event: MouseEvent<HTMLDivElement>, id: Id<"requisiciones">) => {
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
    (event: KeyboardEvent<HTMLDivElement>, id: Id<"requisiciones">) => {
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

  const canCreateRequisicion =
    currentUser?.role === "admin" ||
    currentUser?.role === "user" ||
    currentUser?.role === "contratista";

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
          onSearchTermChange={setSearchTerm}
          hasActiveFilters={hasActiveFilters}
          onClearFilters={clearFilters}
          showFilters={showFilters}
          onToggleFilters={() => setShowFilters((prev) => !prev)}
          statusFilter={statusFilter}
          onStatusFilterChange={setStatusFilter}
          tipoFilter={tipoFilter}
          onTipoFilterChange={setTipoFilter}
          sortField={sortField}
          sortDirection={sortDirection}
          onToggleSort={toggleSort}
          activeTab={activeTab}
          onActiveTabChange={setActiveTab}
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
    </div>
  );
}
