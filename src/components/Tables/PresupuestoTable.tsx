import React, { useState, useMemo } from "react";
import { Doc, Id } from "convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ChevronDown, ChevronRight } from "lucide-react";
import { cn, formatCurrency, formatPercentage } from "@/lib/utils";
import DropdownMenuComponentPartida from "../DropdownMenu/DropdownMenuComponenPartida";
import { useQuery } from "convex/react";
import { Link } from "react-router";
import { api } from "../../../convex/_generated/api";
import { appRoutes } from "@/lib/deepLinks";
import styles from "./PresupuestoTable.module.css";

// Hierarchical structure helper types
// Extend Doc<"partidas"> with hierarchical properties
type PartidaRow = Omit<Partial<Doc<"partidas">>, 'pagado' | 'total' | 'aprobado'> & {
  displayName: string; // For rendering partida/familia/sub_partida name
  presupuestoOriginal: number;
  presupuestoAprobado: number;
  pagado: number;
  porGastar: number; // Read from database: presupuesto_aprobado - pagado
  avance: number;
  expanded: boolean;
  detailsExpanded: boolean; // For showing precio unitario details
  level: number; // 0 = partida, 1 = familia, 2 = sub_partida
  children: PartidaRow[];
  originalDoc?: Doc<"partidas">; // Store original doc for level 2 items
  uniqueId: string; // Unique identifier for React keys
  // Precio unitario details
  unidad?: string;
  cantidad?: number;
  precioUnitario?: number;
};

type HierarchicalGroup = PartidaRow & {
  familias: Record<string, PartidaRow>;
};

// Compare approved vs original for "Presupuesto aprobado" column
const getApprovedVsOriginal = (original: number, approved: number) => {
  const difference = approved - original;
  const isSavings = difference < 0; // Approved < Original (savings)
  const isIncrement = difference > 0; // Approved > Original (increment)
  const isEqual = difference === 0;
  const absoluteDiff = Math.abs(difference);
  const formattedAmount = new Intl.NumberFormat('es-MX').format(absoluteDiff);
  return { isSavings, isIncrement, isEqual, formattedAmount };
};

// Helper to format por_gastar badge for "Pagado" column
const getPorGastarBadge = (porGastar: number) => {
  const isRemaining = porGastar > 0; // Positive = remaining to spend
  const isOverpayment = porGastar < 0; // Negative = overpayment
  const isEqual = porGastar === 0;
  const absoluteAmount = Math.abs(porGastar);
  const formattedAmount = new Intl.NumberFormat('es-MX').format(absoluteAmount);
  return { isRemaining, isOverpayment, isEqual, formattedAmount };
};

interface PresupuestoTableProps {
  onRequestDelete: (partida: Doc<"partidas">) => void;
  data: Doc<"partidas">[];
  status: "CanLoadMore" | "LoadingFirstPage" | "LoadingMore" | "Exhausted";
  showPrecioUnitario: boolean;
  filteredPayments?: Record<string, number>;
  filteredHonorarios?: number;
  filteredIndirectos?: number;
  proyectoId?: Id<"desarrollos">;
  dateFilterLabel?: string;
}

export default function PresupuestoTable({ data, status, showPrecioUnitario, filteredPayments, filteredHonorarios, filteredIndirectos, proyectoId, dateFilterLabel, onRequestDelete }: PresupuestoTableProps) {
  // Get project's default currency based on transaction history
  const projectId = proyectoId || (data.length > 0 ? data[0].proyecto : undefined);
  const currencyInfo = useQuery(
    api.currency_helpers.getProjectDefaultCurrency,
    projectId ? { proyecto_id: projectId as Id<"desarrollos"> } : "skip"
  );
  const defaultCurrency = currencyInfo?.defaultCurrency || "MXN";

  // Get proyecto data for honorarios info
  const proyecto = useQuery(
    api.desarrollos.getById,
    projectId ? { id: projectId as Id<"desarrollos"> } : "skip"
  );

  const automaticPayments = useQuery(api.pagos.getPaymentsByDateRange,
    projectId && (proyecto?.indirectos_porcentaje !== undefined || proyecto?.fee_concepts?.length) ? { proyecto_id: projectId } : "skip");
  const contractsSummary = useQuery(
    api.subcontratistas.getContractsSummaryByProyecto,
    projectId ? { proyecto_id: projectId as Id<"desarrollos"> } : "skip",
  );
  const contractsByPartidaName = useMemo(() => {
    const map = new Map<string, { count: number; contratado: number; ejercido: number; firstContractId: string }>();
    for (const c of contractsSummary?.contracts ?? []) {
      const name = c.partida?.nombre || c.partida_nombre;
      if (!name) continue;
      const curr = map.get(name) ?? { count: 0, contratado: 0, ejercido: 0, firstContractId: c._id };
      curr.count += 1;
      curr.contratado += c.summary.montoVigente;
      curr.ejercido += c.summary.estimadoAcumulado;
      map.set(name, curr);
    }
    return map;
  }, [contractsSummary?.contracts]);
  const displayPayments = filteredPayments || automaticPayments?.paymentsByPartida;
  const automaticIndirectos = filteredPayments ? (filteredIndirectos ?? 0) : (automaticPayments?.indirectos ?? 0);

  // Helper to check if item is "Honorarios" (case-insensitive, trimmed)
  const isHonorariosItem = (nombre: string | undefined) => {
    return nombre?.toLowerCase().trim() === "honorarios";
  };


  // Transform flat partidas data into hierarchical structure based on nivel
  const hierarchicalData = useMemo(() => {

    // Build hierarchy using partida_nombre field for robust grouping
    const grouped: Record<string, HierarchicalGroup> = {};

    // First pass: Create all nivel 1 (partida) groups
    data.filter(item => item.nivel === 1).forEach(item => {
      const partidaKey = item.nombre;
      const presupuestoAprobado = item.presupuesto_aprobado || 0;
      const pagado = item.pagado || 0;
      // Use por_gastar from DB if available, otherwise calculate it
      const porGastar = item.por_gastar !== undefined ? item.por_gastar : (presupuestoAprobado - pagado);

      grouped[partidaKey] = {
        displayName: partidaKey,
        nombre: partidaKey,
        proyecto: item.proyecto,
        nivel: 1, // Partida level = nivel 1
        presupuestoOriginal: item.presupuesto_original || 0,
        presupuestoAprobado,
        pagado,
        porGastar, // Use por_gastar from database or calculated
        avance: 0,
        expanded: false,
        detailsExpanded: false,
        level: 0,
        children: [] as PartidaRow[],
        familias: {} as Record<string, PartidaRow>,
        originalDoc: item, // Store original database doc for editing
        uniqueId: `partida-${partidaKey}`, // Stable unique ID for partida level
        unidad: item.unidad,
        cantidad: item.cantidad,
        precioUnitario: item.precio_unitario,
      };
    });

    // Second pass: Add nivel 2 (familia) items to their parent partida
    data.filter(item => item.nivel === 2).forEach(item => {
      const partidaKey = item.partida_nombre || item.nombre;
      const partida = grouped[partidaKey];

      if (partida) {
        const familiaKey = item.familia;

        // Skip duplicates: if a familia with the same key already exists under
        // this partida, do not push another entry to children. This prevents
        // duplicate React keys and the sub-partida replication bug when the
        // same familia appears more than once for the same partida.
        if (partida.familias[familiaKey]) {
          return;
        }

        const presupuestoAprobado = item.presupuesto_aprobado || 0;
        const pagado = item.pagado || 0;
        // Use por_gastar from DB if available, otherwise calculate it
        const porGastar = item.por_gastar !== undefined ? item.por_gastar : (presupuestoAprobado - pagado);

        const familiaGroup: PartidaRow = {
          displayName: familiaKey,
          nombre: partidaKey,
          familia: familiaKey,
          partida_nombre: partidaKey, // Add parent reference for nivel 2
          proyecto: item.proyecto,
          nivel: 2, // Familia level = nivel 2
          presupuestoOriginal: item.presupuesto_original || 0,
          presupuestoAprobado,
          pagado,
          porGastar, // Use por_gastar from database or calculated
          avance: 0,
          expanded: false,
          detailsExpanded: false,
          level: 1,
          children: [] as PartidaRow[],
          originalDoc: item, // Store original database doc for editing
          uniqueId: `familia-${partidaKey}-${familiaKey}`, // Stable unique ID for familia level
          unidad: item.unidad,
          cantidad: item.cantidad,
          precioUnitario: item.precio_unitario,
        };
        partida.familias[familiaKey] = familiaGroup;
        partida.children.push(familiaGroup);
      }
    });

    // Third pass: Add nivel 3 (sub-partida) items to their parent familia
    const seenSubPartidaIds = new Set<string>();
    data.filter(item => item.nivel === 3).forEach(item => {
      const partidaKey = item.partida_nombre;
      const familiaKey = item.familia;

      if (partidaKey && grouped[partidaKey] && grouped[partidaKey].familias[familiaKey]) {
        // Defensively dedupe sub-partidas by their database id to avoid
        // duplicate rows if the source data contains repeats.
        if (seenSubPartidaIds.has(item._id)) {
          return;
        }
        seenSubPartidaIds.add(item._id);

        const familiaGroup = grouped[partidaKey].familias[familiaKey];
        const presupuestoAprobado = item.presupuesto_aprobado || 0;
        const pagado = item.pagado || 0;
        // Use por_gastar from DB if available, otherwise calculate it
        const porGastar = item.por_gastar !== undefined ? item.por_gastar : (presupuestoAprobado - pagado);

        familiaGroup.children.push({
          ...item,
          displayName: item.sub_partida || item.nombre, // Use sub_partida as display name for nivel 3
          sub_partida: item.sub_partida || item.nombre, // Ensure sub_partida is set
          presupuestoOriginal: item.presupuesto_original || 0,
          presupuestoAprobado,
          pagado,
          porGastar, // Use por_gastar from database or calculated
          avance: 0,
          expanded: false,
          detailsExpanded: false,
          level: 2,
          children: [],
          originalDoc: item,
          uniqueId: item._id, // Use database _id for nivel 3 items
          unidad: item.unidad,
          cantidad: item.cantidad,
          precioUnitario: item.precio_unitario,
        });
      }
    });

    // Calculate avance for all levels
    const result = Object.values(grouped).map((partidaGroup) => {
      // Calculate avance for partida level (pagado already set from database)
      partidaGroup.avance = partidaGroup.presupuestoAprobado > 0
        ? Math.round((partidaGroup.pagado / partidaGroup.presupuestoAprobado) * 100)
        : 0;

      partidaGroup.children.forEach((familia: PartidaRow) => {
        // Calculate avance for familia level (pagado already set from database)
        familia.avance = familia.presupuestoAprobado > 0
          ? Math.round((familia.pagado / familia.presupuestoAprobado) * 100)
          : 0;

        // Calculate avance for sub-partida level (pagado already set from database)
        familia.children.forEach((subPartida: PartidaRow) => {
          subPartida.avance = subPartida.presupuestoAprobado > 0
            ? Math.round((subPartida.pagado / subPartida.presupuestoAprobado) * 100)
            : 0;
        });

        // If familia has no children, clear children array
        if (familia.children.length === 0) {
          familia.children = [];
        }
      });

      // Return without familias object
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { familias, ...budgetItem } = partidaGroup;
      return budgetItem as PartidaRow;
    });

    return result;
  }, [data]);

  // Track expanded items by uniqueId. Decoupling UI state from the derived
  // hierarchical data avoids cloning the entire tree on every toggle and
  // prevents losing expansion when Convex re-publishes the underlying data.
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  // Function to toggle expanded state of an item using uniqueId
  const toggleExpanded = (uniqueId: string) => {
    setExpandedIds(prev => {
      const next = new Set(prev);
      if (next.has(uniqueId)) {
        next.delete(uniqueId);
      } else {
        next.add(uniqueId);
      }
      return next;
    });
  };

  // Function to flatten the hierarchical data for rendering. The expanded
  // flag is computed on the fly from `expandedIds` so children are only
  // included when their ancestor is currently expanded.
  const flattenData = (
    items: PartidaRow[],
    result: PartidaRow[] = []
  ): PartidaRow[] => {
    items.forEach(item => {
      const isExpanded = expandedIds.has(item.uniqueId);
      result.push({ ...item, expanded: isExpanded });
      if (isExpanded && item.children && item.children.length > 0) {
        flattenData(item.children, result);
      }
    });
    return result;
  };

  const flattenedData = flattenData(hierarchicalData);

  // Compute filtered pagado for an item (recursively aggregates children)
  const getFilteredPagado = (item: PartidaRow): number => {
    const configuredHonorariosId = proyecto?.fee_concepts?.find(c => c.concepto === "honorarios")?.partida_id;
    if (item.level === 0 && (isHonorariosItem(item.nombre) || Boolean(configuredHonorariosId && item.originalDoc?._id === configuredHonorariosId))) {
      return filteredPayments ? (filteredHonorarios ?? 0) : (automaticPayments?.honorarios ?? proyecto?.honorarios_monto ?? 0);
    }
    if (!displayPayments) return item.pagado;
    const directPayment = displayPayments[item.originalDoc?._id || ""] || 0;
    if (!item.children || item.children.length === 0) {
      return directPayment;
    }
    return directPayment + item.children.reduce((sum, child) => sum + getFilteredPagado(child), 0);
  };

  return (
    <div className="space-y-4 text-left">
      <div className={cn(styles.tableFrame, "bg-card lg:border lg:border-border")}>
        <Table className={styles.table} mobileSummary={showPrecioUnitario ? [0, 4, 5, 6, 7, 8] : [0, 1, 2, 3, 4, 5]}>
          <TableHeader variant="budget">
            <TableRow variant="budget">

              <TableHead variant="budget" className={styles.conceptColumn}>
                Partida - Familia - Subpartida
              </TableHead>
              {/* <TableHead
                className="px-6 py-4 text-left text-base font-medium text-muted-foreground border-r border-border cursor-pointer hover:bg-background"
                onClick={togglePrecioUnitario}
              >
                <div className="flex items-center gap-2">
                  <ChevronRight className={cn("h-4 w-4 text-muted-foreground transition-transform", showPrecioUnitario && "rotate-90")} />
                  <span>Precio unitario</span>
                </div>
              </TableHead> */}
              {showPrecioUnitario && (
                <>
                  <TableHead variant="budget">
                    Unidad
                  </TableHead>
                  <TableHead variant="budget">
                    Cantidad
                  </TableHead>
                  <TableHead variant="budget">
                    Precio Unitario
                  </TableHead>
                </>
              )}
              <TableHead variant="budget">
                Presupuesto original
              </TableHead>
              <TableHead variant="budget">
                Presupuesto aprobado
              </TableHead>
              <TableHead variant="budget">
                {dateFilterLabel ? `Pagado (${dateFilterLabel})` : "Pagado"}
              </TableHead>
              <TableHead variant="budget">
                Avance
              </TableHead>
              <TableHead variant="budget">
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>

            {flattenedData.map((item) => {
              // Calculate differences for each column
              const approvedDiff = getApprovedVsOriginal(item.presupuestoOriginal, item.presupuestoAprobado);
              const displayPagado = getFilteredPagado(item);
              const displayPorGastar = displayPayments ? item.presupuestoAprobado - displayPagado : item.porGastar;
              const displayAvance = item.presupuestoAprobado > 0 ? displayPagado / item.presupuestoAprobado * 100 : 0;
              const porGastarBadge = getPorGastarBadge(displayPorGastar);

              return (
                <React.Fragment key={item.uniqueId}>
                  <TableRow variant="budget">
                    <TableCell variant="budget" className={styles.fullWidth}>
                      <div
                        className={`${styles.rowHeading} flex items-center gap-2`}
                        style={{ "--budget-row-level": item.level } as React.CSSProperties}
                      >
                        {item.children && item.children.length > 0 ? (
                          <Button
                            variant="filter"
                            size="bare"
                            onClick={() => toggleExpanded(item.uniqueId)}
                            aria-label={`${item.expanded ? "Contraer" : "Expandir"} ${item.displayName}`}
                            aria-expanded={item.expanded}
                            data-viewer-readonly-allow="true"
                          >
                            {item.expanded ? (
                              <ChevronDown className="h-4 w-4 text-subtle-foreground" />
                            ) : (
                              <ChevronRight className="h-4 w-4 text-subtle-foreground" />
                            )}
                          </Button>
                        ) : (
                          <div className="w-4 shrink-0 max-lg:hidden" aria-hidden="true" />
                        )}
                        <span
                          className={cn(
                            styles.rowName,
                            item.level > 0 ? "text-muted-foreground" : "font-normal text-foreground",
                          )}
                          title={item.displayName}
                        >
                          {item.displayName}
                        </span>
                        {item.level === 0 && projectId && (() => {
                          const cInfo = contractsByPartidaName.get(item.displayName);
                          if (!cInfo) return null;
                          const pct = cInfo.contratado > 0 ? Math.round((cInfo.ejercido / cInfo.contratado) * 100) : 0;
                          return (
                            <Link
                              to={
                                cInfo.count === 1
                                  ? appRoutes.contrato(projectId, cInfo.firstContractId)
                                  : appRoutes.control(projectId, { autorizaciones: "presupuestos" })
                              }
                              data-viewer-readonly-allow="true"
                              className="ml-1 shrink-0"
                            >
                              <Badge variant="outline" className="rounded-none text-2xs font-normal hover:bg-muted">
                                {cInfo.count} {cInfo.count === 1 ? "contrato" : "contratos"} · {pct}% est.
                              </Badge>
                            </Link>
                          );
                        })()}
                      </div>
                    </TableCell>
                    {/* <TableCell variant="budgetMuted">
                    </TableCell> */}
                    {showPrecioUnitario && (
                      <>
                        <TableCell variant="budgetMuted">
                          {item.unidad || null}
                        </TableCell>
                        <TableCell variant="budgetMuted">
                          {item.cantidad ? item.cantidad.toLocaleString('es-MX') : null}
                        </TableCell>
                        <TableCell variant="budgetMuted">
                          {item.precioUnitario ? formatCurrency(item.precioUnitario, defaultCurrency) : null}
                        </TableCell>
                      </>
                    )}
                    <TableCell variant="budget">
                      {formatCurrency(item.presupuestoOriginal, defaultCurrency)}
                    </TableCell>
                    <TableCell variant="budget">
                      <div className="flex flex-col gap-1.5 text-left lg:gap-1">
                        <span>{formatCurrency(item.presupuestoAprobado, defaultCurrency)}</span>
                        {!approvedDiff.isEqual && (
                          <Badge
                            variant={approvedDiff.isSavings ? "success" : "warning"}
                          >
                            {approvedDiff.isSavings ? 'Ahorro' : 'Incremento'}: +{formatCurrency(Math.abs(item.presupuestoAprobado - item.presupuestoOriginal), defaultCurrency)}
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell variant="budget">
                      <div className="flex flex-col gap-1.5 text-left lg:gap-1">
                        {/* For Honorarios level 0 items, show honorarios_monto from proyecto in pagado column */}
                        {item.level === 0 && (isHonorariosItem(item.nombre) || Boolean(proyecto?.fee_concepts?.find(c => c.concepto === "honorarios")?.partida_id && item.originalDoc?._id === proyecto.fee_concepts.find(c => c.concepto === "honorarios")!.partida_id)) && proyecto?.honorarios_monto !== undefined ? (
                          <>
                            <span>{formatCurrency(displayPagado, defaultCurrency)}</span>
                            {proyecto.honorarios_modo === "transacciones" && (
                              <span className="text-xs text-muted-foreground">Incluye transacciones por pagar</span>
                            )}
                          </>
                        ) : (
                          <span>{formatCurrency(displayPagado, defaultCurrency)}</span>
                        )}
                        {!filteredPayments && !porGastarBadge.isEqual && (
                          <Badge
                            variant={porGastarBadge.isRemaining ? "neutral" : "danger"}
                          >
                            {porGastarBadge.isRemaining ? 'Por gastar' : 'Incremento'} - {formatCurrency(Math.abs(displayPorGastar), defaultCurrency)}
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell variant="budget">
                      <span>{formatPercentage(displayAvance)}</span>
                    </TableCell>
                    <TableCell variant="budgetMuted" className={`${styles.fullWidth} ${styles.actions}`}>
                      <DropdownMenuComponentPartida
                        onRequestDelete={onRequestDelete}
                        partida={item.originalDoc!}
                        level={item.level}
                        currency={defaultCurrency}
                        rowData={{
                          displayName: item.displayName,
                          presupuestoOriginal: item.presupuestoOriginal,
                          presupuestoAprobado: item.presupuestoAprobado,
                          pagado: displayPagado,
                          avance: displayAvance,
                          hasChildren: Boolean(item.children?.length),
                        }}
                      />
                    </TableCell>
                  </TableRow>
                </React.Fragment>
              );
            })}
            {proyecto?.indirectos_porcentaje !== undefined && !proyecto.fee_concepts?.some(c => c.concepto !== "honorarios") && (
              <TableRow variant="budget">
                <TableCell variant="budget" className={styles.fullWidth}>Indirectos automáticos</TableCell>
                {showPrecioUnitario && <><TableCell variant="budget">—</TableCell><TableCell variant="budget">—</TableCell><TableCell variant="budget">—</TableCell></>}
                <TableCell variant="budget">—</TableCell>
                <TableCell variant="budget">—</TableCell>
                <TableCell variant="budget">{formatCurrency(automaticIndirectos, defaultCurrency)}</TableCell>
                <TableCell variant="budget">—</TableCell>
                <TableCell variant="budgetMuted" className={`${styles.fullWidth} ${styles.actions}`}>Automático</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {(status === "CanLoadMore" || status === "LoadingMore") && (
        <div className="flex justify-center py-4">
          <div role="status" className="text-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-foreground mx-auto mb-2"></div>
            <p className="text-base text-subtle-foreground">Cargando más partidas...</p>
          </div>
        </div>
      )}

      {status === "Exhausted" && data.length > 100 && (
        <div className="flex justify-center py-4">
          <p className="text-base text-subtle-foreground">Todas las partidas han sido cargadas</p>
        </div>
      )}
    </div>
  );
}
