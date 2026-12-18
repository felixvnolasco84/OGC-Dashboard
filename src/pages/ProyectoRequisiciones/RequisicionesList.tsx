import {
  forwardRef,
  useCallback,
  useImperativeHandle,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import type { Id } from "../../../convex/_generated/dataModel";
import { useDashboardVirtualizer } from "@/hooks/use-dashboard-virtualizer";
import type { RequisicionActionHandlers } from "./requisicionActions";
import { RequisicionCard } from "./RequisicionCard";
import type {
  PendingStatusChange,
  ProyectoRequisicion,
  RequisicionTabKey,
} from "./requisicionesTypes";

const EMPTY_QUANTITIES: Record<string, number> = {};

export interface RequisicionesListHandle {
  scrollToRequisicion: (requisicionId: Id<"requisiciones">) => void;
}

export const RequisicionesList = forwardRef<
  RequisicionesListHandle,
  {
    isLoading: boolean;
    requisiciones: ProyectoRequisicion[];
    expandedCards: Set<string>;
    unreadRequisiciones?: Record<string, number>;
    isSubmittingStatusHistory: boolean;
    pendingStatusChange: PendingStatusChange | null;
    activeTab: RequisicionTabKey;
    isReviewUser: boolean;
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
  }
>(function RequisicionesList(
  {
    isLoading,
    requisiciones,
    expandedCards,
    unreadRequisiciones,
    isSubmittingStatusHistory,
    pendingStatusChange,
    activeTab,
    isReviewUser,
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
  },
  ref,
) {
  const estimateSize = useCallback(
    (index: number) => {
      const req = requisiciones[index];
      if (!req) return 150;
      return expandedCards.has(req._id) ? 380 : 150;
    },
    [expandedCards, requisiciones],
  );

  const getItemKey = useCallback(
    (index: number) => requisiciones[index]?._id ?? index,
    [requisiciones],
  );

  const {
    listRef,
    virtualizer,
    measureElement,
    renderedIndexes,
    paddingTop,
    paddingBottom,
  } = useDashboardVirtualizer({
    count: requisiciones.length,
    estimateSize,
    overscan: 6,
    getItemKey,
  });

  useImperativeHandle(
    ref,
    () => ({
      scrollToRequisicion(requisicionId) {
        const index = requisiciones.findIndex((item) => item._id === requisicionId);
        if (index >= 0) {
          virtualizer.scrollToIndex(index, { align: "center" });
        }
      },
    }),
    [requisiciones, virtualizer],
  );

  return (
    <div className="min-w-0 px-4 md:px-6 xl:px-12">
      {isLoading ? (
        <div className="py-12 text-center text-muted-foreground">
          Cargando requisiciones...
        </div>
      ) : requisiciones.length === 0 ? (
        <div className="py-12 text-center text-muted-foreground">
          No se encontraron requisiciones
        </div>
      ) : (
        <div
          ref={listRef}
          style={{
            paddingTop: paddingTop > 0 ? paddingTop : undefined,
            paddingBottom: paddingBottom > 0 ? paddingBottom : undefined,
          }}
        >
          {renderedIndexes.map((index) => {
            const req = requisiciones[index];
            const isExpanded = expandedCards.has(req._id);
            const pipelineBusy =
              isSubmittingStatusHistory &&
              pendingStatusChange?.requisicionId === req._id;

            return (
              <div
                key={req._id}
                data-index={index}
                ref={measureElement}
                className="pb-4"
              >
                <RequisicionCard
                  req={req}
                  isExpanded={isExpanded}
                  unreadCount={unreadRequisiciones?.[req._id] ?? 0}
                  pipelineBusy={pipelineBusy}
                  canReview={
                    isReviewUser &&
                    (activeTab === "por_revisar" || req.tipo === "estimacion")
                  }
                  canOpenContract={canOpenContract}
                  editedQuantities={isExpanded ? editedQuantities : EMPTY_QUANTITIES}
                  reviewingItemId={isExpanded ? reviewingItemId : null}
                  actionHandlers={actionHandlers}
                  onToggleCard={onToggleCard}
                  onOpenDetails={onOpenDetails}
                  onOpenContextMenu={onOpenContextMenu}
                  onOpenKeyboardContextMenu={onOpenKeyboardContextMenu}
                  onQuantityChange={onQuantityChange}
                  onApproveItem={onApproveItem}
                  onRejectItem={onRejectItem}
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
});
