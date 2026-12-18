import { useCallback, useMemo, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { hasIncomeManagementAccess } from "../../../convex/ingresoRules";
import {
  getOgcTypeLabel,
  normalizeOgcClassification,
} from "../../../convex/ogcClassificationRules";
import { OgcInvoiceEvidenceDialog } from "@/components/modals/ogc-invoice-evidence-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { VirtualTableSpacerRow } from "@/components/ui/responsive-memo-row";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { OgcLedgerRow } from "./OgcLedgerRow";
import { OgcMovementAuditSheet } from "./OgcMovementAuditSheet";
import { createLedgerDraft, parseLedgerNumber } from "./pnlCalculations";
import {
  LEDGER_TYPES,
  type DesarrolloOption,
  type LedgerAction,
  type LedgerDraft,
  type OgcLedgerMovement,
} from "./pnlTypes";
import { SettingField } from "./PnlSettingsDialog";

export function OgcLedgerDialog({
  movements: loadedMovements,
  loadFailed,
  proyectos,
  open,
  onOpenChange,
  onCloseAutoFocus,
}: {
  movements: OgcLedgerMovement[] | undefined;
  loadFailed: boolean;
  proyectos: DesarrolloOption[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <OgcLedgerDialogContent
          movements={loadedMovements}
          loadFailed={loadFailed}
          proyectos={proyectos}
          onCloseAutoFocus={onCloseAutoFocus}
        />
      )}
    </Dialog>
  );
}

function OgcLedgerDialogContent({
  movements: loadedMovements,
  loadFailed,
  proyectos,
  onCloseAutoFocus,
}: {
  movements: OgcLedgerMovement[] | undefined;
  loadFailed: boolean;
  proyectos: DesarrolloOption[];
  onCloseAutoFocus: (event: Event) => void;
}) {
  const movements = useMemo(() => loadedMovements ?? [], [loadedMovements]);
  const currentUser = useQuery(api.users.getCurrentUser);
  const canManageIngresos = hasIncomeManagementAccess(currentUser);
  const updateMovement = useMutation(api.ogc_movimientos.update);
  const voidMovement = useMutation(api.ogc_movimientos.voidMovement);
  const reconcileMovement = useMutation(api.ogc_movimientos.reconcile);
  const markDuplicate = useMutation(api.ogc_movimientos.markDuplicate);

  const [editingId, setEditingId] = useState<Id<"ogc_movimientos"> | null>(null);
  const [draft, setDraft] = useState<LedgerDraft | null>(null);
  const [action, setAction] = useState<{
    type: LedgerAction;
    movement: OgcLedgerMovement;
  } | null>(null);
  const [actionReason, setActionReason] = useState("");
  const [actionReference, setActionReference] = useState("");
  const [actionNote, setActionNote] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [invoiceSearch, setInvoiceSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [invoiceMovement, setInvoiceMovement] = useState<OgcLedgerMovement | null>(null);
  const [auditMovement, setAuditMovement] = useState<OgcLedgerMovement | null>(null);
  const [tableScrollElement, setTableScrollElement] = useState<HTMLDivElement | null>(null);

  const categoryOptions = useMemo(() => {
    const categories = new Set(movements.map((movement) => movement.categoria.trim()));
    if (categoryFilter !== null) categories.add(categoryFilter);
    return [...categories].sort((a, b) => a.localeCompare(b, "es-MX"));
  }, [categoryFilter, movements]);

  const projectNameById = useMemo(() => {
    const lookup = new Map<string, string>();
    proyectos.forEach((proyecto) => lookup.set(proyecto._id, proyecto.nombre));
    return lookup;
  }, [proyectos]);

  const duplicateCounts = useMemo(() => {
    const counts = new Map<string, number>();
    movements
      .filter((movement) => !movement.status || movement.status === "activo")
      .forEach((movement) => {
        if (!movement.duplicate_key) return;
        counts.set(
          movement.duplicate_key,
          (counts.get(movement.duplicate_key) || 0) + 1,
        );
      });
    return counts;
  }, [movements]);

  const { activeCount, reconciledCount, inactiveCount } = useMemo(() => {
    let active = 0;
    let reconciled = 0;
    for (const movement of movements) {
      const isActive = !movement.status || movement.status === "activo";
      if (isActive) {
        active += 1;
        if (movement.reconciled) reconciled += 1;
      }
    }
    return {
      activeCount: active,
      reconciledCount: reconciled,
      inactiveCount: movements.length - active,
    };
  }, [movements]);

  const visibleMovements = useMemo(() => {
    const invoiceQuery = invoiceSearch.trim().toLocaleLowerCase("es-MX");
    return movements.filter(
      (movement) =>
        (typeFilter === "all" || getOgcTypeLabel(movement.tipo) === typeFilter) &&
        (categoryFilter === null || movement.categoria.trim() === categoryFilter) &&
        (!invoiceQuery ||
          movement.factura_referencia?.toLocaleLowerCase("es-MX").includes(invoiceQuery)),
    );
  }, [categoryFilter, invoiceSearch, movements, typeFilter]);

  const rowVirtualizer = useVirtualizer({
    count: visibleMovements.length,
    getScrollElement: () => tableScrollElement,
    estimateSize: () => 96,
    overscan: 8,
    initialRect: { width: 1100, height: 520 },
  });

  const startEdit = useCallback((movement: OgcLedgerMovement) => {
    setEditingId(movement._id);
    setDraft(createLedgerDraft(movement));
  }, []);

  const cancelEdit = useCallback(() => {
    setEditingId(null);
    setDraft(null);
  }, []);

  const updateDraft = useCallback(
    <K extends keyof LedgerDraft>(key: K, value: LedgerDraft[K]) => {
      setDraft((currentDraft) => {
        if (!currentDraft) return currentDraft;
        const updated = { ...currentDraft, [key]: value };
        const classification = normalizeOgcClassification(updated);
        return {
          ...updated,
          categoria: classification.categoria,
          tipo: classification.tipo || updated.tipo,
        };
      });
    },
    [],
  );

  const saveEdit = useCallback(async () => {
    if (!editingId || !draft) return;
    const monto = parseLedgerNumber(draft.monto);
    const tipoCambio = parseLedgerNumber(draft.tipo_cambio);

    setIsSaving(true);
    try {
      await updateMovement({
        id: editingId,
        patch: {
          tipo: draft.tipo,
          categoria: draft.categoria,
          monto,
          fecha: draft.fecha,
          descripcion: draft.descripcion.trim(),
          moneda: draft.moneda,
          tipo_cambio: draft.moneda === "MXN" ? undefined : tipoCambio,
          proyecto:
            draft.proyecto === "empresa"
              ? null
              : (draft.proyecto as Id<"desarrollos">),
        },
        reason: "Edicion desde ledger P&L",
      });
      toast.success("Movimiento actualizado");
      cancelEdit();
    } catch (error) {
      toast.error("No se pudo actualizar", {
        description:
          error instanceof Error ? error.message : "Ocurrio un error inesperado.",
      });
    } finally {
      setIsSaving(false);
    }
  }, [cancelEdit, draft, editingId, updateMovement]);

  const openAction = useCallback((type: LedgerAction, movement: OgcLedgerMovement) => {
    setAction({ type, movement });
    setActionReason("");
    setActionReference(movement.reconciliation_reference || "");
    setActionNote(movement.reconciliation_note || "");
  }, []);

  const closeAction = useCallback(() => {
    setAction(null);
    setActionReason("");
    setActionReference("");
    setActionNote("");
  }, []);

  const confirmAction = async () => {
    if (!action) return;

    setIsSaving(true);
    try {
      if (action.type === "void") {
        await voidMovement({ id: action.movement._id, reason: actionReason });
        toast.success("Movimiento anulado");
      } else if (action.type === "duplicate") {
        await markDuplicate({
          id: action.movement._id,
          reason: actionReason || "Marcado como duplicado desde ledger P&L",
        });
        toast.success("Movimiento marcado como duplicado");
      } else {
        await reconcileMovement({
          id: action.movement._id,
          reconciled: true,
          reference: actionReference,
          note: actionNote,
        });
        toast.success("Movimiento conciliado");
      }
      closeAction();
    } catch (error) {
      toast.error("No se pudo completar la accion", {
        description:
          error instanceof Error ? error.message : "Ocurrio un error inesperado.",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const unreconcile = useCallback(
    async (movement: OgcLedgerMovement) => {
      setIsSaving(true);
      try {
        await reconcileMovement({ id: movement._id, reconciled: false });
        toast.success("Conciliacion removida");
      } catch (error) {
        toast.error("No se pudo remover conciliacion", {
          description:
            error instanceof Error ? error.message : "Ocurrio un error inesperado.",
        });
      } finally {
        setIsSaving(false);
      }
    },
    [reconcileMovement],
  );

  const actionTitle =
    action?.type === "void"
      ? "Anular movimiento"
      : action?.type === "duplicate"
        ? "Marcar duplicado"
        : "Conciliar movimiento";

  const virtualItems = rowVirtualizer.getVirtualItems();
  const useFallbackSlice = virtualItems.length === 0 && visibleMovements.length > 0;
  const paddingTop = !useFallbackSlice && virtualItems.length > 0 ? virtualItems[0].start : 0;
  const paddingBottom =
    !useFallbackSlice && virtualItems.length > 0
      ? rowVirtualizer.getTotalSize() - virtualItems[virtualItems.length - 1].end
      : 0;
  const renderedIndexes = useFallbackSlice
    ? visibleMovements.slice(0, 15).map((_, index) => index)
    : virtualItems.map((item) => item.index);

  return (
    <>
      <DialogContent
        onCloseAutoFocus={onCloseAutoFocus}
        className="max-h-[90vh] w-[calc(100vw-2rem)] max-w-[calc(100vw-2rem)] overflow-y-auto overflow-x-hidden"
      >
        <DialogHeader>
          <DialogTitle className="text-2xl font-normal">
            LEDGER MOVIMIENTOS OGC
          </DialogTitle>
          <DialogDescription>
            Edicion, anulacion, deduplicacion y conciliacion con auditoria.
          </DialogDescription>
        </DialogHeader>

        {loadFailed ? (
          <p role="alert" className="py-10 text-center text-sm text-muted-foreground">
            No se pudieron cargar los movimientos OGC. Cierra y vuelve a abrir la ventana para reintentar.
          </p>
        ) : loadedMovements === undefined ? (
          <p className="py-10 text-center text-sm text-muted-foreground">
            Cargando datos...
          </p>
        ) : (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
              <div className="border border-border bg-muted/40 px-4 py-3">
                <p className="text-xs text-muted-foreground">Activos</p>
                <p className="text-lg text-foreground">{activeCount}</p>
              </div>
              <div className="border border-border bg-card px-4 py-3">
                <p className="text-xs text-muted-foreground">Conciliados</p>
                <p className="text-lg text-foreground">{reconciledCount}</p>
              </div>
              <div className="border border-border bg-card px-4 py-3">
                <p className="text-xs text-muted-foreground">Historicos</p>
                <p className="text-lg text-foreground">{inactiveCount}</p>
              </div>
            </div>

            <div className="grid max-w-5xl grid-cols-2 items-end gap-3 sm:grid-cols-3">
              <div className="col-span-2 flex min-w-0 flex-col gap-2 sm:col-span-1">
                <Label htmlFor="ogc-invoice-search">
                  Buscar folio o referencia de factura
                </Label>
                <Input
                  id="ogc-invoice-search"
                  value={invoiceSearch}
                  onChange={(event) => setInvoiceSearch(event.target.value)}
                  placeholder="Folio de factura"
                />
              </div>
              <div className="flex min-w-0 flex-col gap-2">
                <Label htmlFor="ogc-type-filter">Tipo</Label>
                <Select value={typeFilter} onValueChange={setTypeFilter}>
                  <SelectTrigger id="ogc-type-filter" className="[&>svg]:shrink-0">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos los tipos</SelectItem>
                    {LEDGER_TYPES.map((type) => {
                      const label = getOgcTypeLabel(type);
                      return (
                        <SelectItem key={type} value={label}>
                          {label}
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex min-w-0 flex-col gap-2">
                <Label htmlFor="ogc-category-filter">Categoría</Label>
                <Select
                  value={categoryFilter === null ? "all" : `category:${categoryFilter}`}
                  onValueChange={(value) =>
                    setCategoryFilter(
                      value === "all" ? null : value.slice("category:".length),
                    )
                  }
                >
                  <SelectTrigger id="ogc-category-filter" className="[&>svg]:shrink-0">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="max-w-[var(--radix-select-content-available-width)]">
                    <SelectItem value="all">Todas las categorías</SelectItem>
                    {categoryOptions.map((category) => (
                      <SelectItem key={category} value={`category:${category}`}>
                        {category || "Sin categoría"}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div
              ref={setTableScrollElement}
              className="max-h-[55vh] overflow-auto border border-border bg-card"
            >
              <table className="w-full table-fixed caption-bottom border-collapse text-left text-xs xl:text-sm responsive-records">
                <colgroup>
                  <col className="w-[8%]" />
                  <col className="w-[8%]" />
                  <col className="w-[9%]" />
                  <col className="w-[12%]" />
                  <col className="w-[8%]" />
                  <col className="w-[6%]" />
                  <col className="w-[6%]" />
                  <col className="w-[10%]" />
                  <col className="w-[12%]" />
                  <col className="w-[15%]" />
                  <col className="w-[6%]" />
                </colgroup>
                <thead className="sticky top-0 z-10 bg-card">
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="px-4 py-3 font-normal">Estado</th>
                    <th className="px-4 py-3 font-normal">Fecha</th>
                    <th className="px-4 py-3 font-normal">Tipo</th>
                    <th className="px-4 py-3 font-normal">Categoría</th>
                    <th className="px-4 py-3 text-right font-normal">Monto</th>
                    <th className="px-4 py-3 font-normal">Moneda</th>
                    <th className="px-4 py-3 font-normal">TC</th>
                    <th className="px-4 py-3 font-normal">Obra</th>
                    <th className="px-4 py-3 font-normal">Descripcion</th>
                    <th className="px-4 py-3 font-normal">Auditoria</th>
                    <th className="px-4 py-3 text-right font-normal">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleMovements.length === 0 ? (
                    <tr className="responsive-record">
                      <td
                        colSpan={11}
                        className="responsive-record-cell px-4 py-6 text-center text-sm text-muted-foreground"
                      >
                        {movements.length === 0
                          ? "No hay movimientos OGC cargados."
                          : "No hay movimientos que coincidan con los filtros."}
                      </td>
                    </tr>
                  ) : (
                    <>
                      <VirtualTableSpacerRow height={paddingTop} colSpan={11} />
                      {renderedIndexes.map((rowIndex) => {
                        const movement = visibleMovements[rowIndex];
                        const rowDraft = editingId === movement._id ? draft : null;
                        const duplicateCount = movement.duplicate_key
                          ? duplicateCounts.get(movement.duplicate_key) || 0
                          : 0;
                        const projectName = movement.proyecto
                          ? projectNameById.get(movement.proyecto) || "Obra"
                          : "Empresa";

                        return (
                          <OgcLedgerRow
                            key={movement._id}
                            movement={movement}
                            draft={rowDraft}
                            duplicateCount={duplicateCount}
                            projectName={projectName}
                            isSaving={isSaving}
                            canManageIngresos={canManageIngresos}
                            proyectos={proyectos}
                            dataIndex={rowIndex}
                            rowRef={rowVirtualizer.measureElement}
                            onStartEdit={startEdit}
                            onCancelEdit={cancelEdit}
                            onSaveEdit={saveEdit}
                            onUpdateDraft={updateDraft}
                            onOpenAction={openAction}
                            onUnreconcile={unreconcile}
                            onOpenInvoice={setInvoiceMovement}
                            onOpenAudit={setAuditMovement}
                          />
                        );
                      })}
                      <VirtualTableSpacerRow height={paddingBottom} colSpan={11} />
                    </>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </DialogContent>

      {invoiceMovement && (
        <OgcInvoiceEvidenceDialog
          hideTrigger
          open={Boolean(invoiceMovement)}
          onOpenChange={(next) => {
            if (!next) setInvoiceMovement(null);
          }}
          movement={invoiceMovement}
          compact
        />
      )}

      <OgcMovementAuditSheet
        movement={auditMovement}
        projectNameById={projectNameById}
        onClose={() => setAuditMovement(null)}
      />

      <Dialog open={!!action} onOpenChange={(next) => !next && closeAction()}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-2xl font-normal">{actionTitle}</DialogTitle>
            <DialogDescription>
              {action?.movement.descripcion ||
                action?.movement.categoria ||
                "Movimiento OGC"}
            </DialogDescription>
          </DialogHeader>

          {action?.type === "reconcile" ? (
            <div className="space-y-4">
              <SettingField label="Referencia">
                <Input
                  value={actionReference}
                  onChange={(event) => setActionReference(event.target.value)}
                  placeholder="Estado de cuenta, poliza o folio"
                />
              </SettingField>
              <SettingField label="Nota">
                <Input
                  value={actionNote}
                  onChange={(event) => setActionNote(event.target.value)}
                  placeholder="Detalle opcional"
                />
              </SettingField>
            </div>
          ) : (
            <SettingField label={action?.type === "void" ? "Motivo" : "Nota"}>
              <Input
                value={actionReason}
                onChange={(event) => setActionReason(event.target.value)}
                placeholder={
                  action?.type === "void"
                    ? "Motivo de anulacion"
                    : "Motivo de deduplicacion"
                }
              />
            </SettingField>
          )}

          <DialogFooter className="gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={closeAction}
              disabled={isSaving}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={confirmAction}
              disabled={isSaving || (action?.type === "void" && !actionReason.trim())}
            >
              Confirmar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
