import { memo, useMemo, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  ResponsiveCell,
  ResponsiveRecordRow,
  VirtualTableSpacerRow,
} from "@/components/ui/responsive-memo-row";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatCurrencyWithCode, parseIncomeDate, safeNumber } from "./pnlCalculations";
import type {
  CollectedIncomeRecord,
  IncomeHistoryScope,
  ProfitabilityProject,
} from "./pnlTypes";

const CollectedIncomeRow = memo(function CollectedIncomeRow({
  record,
  dataIndex,
  rowRef,
}: {
  record: CollectedIncomeRecord;
  dataIndex: number;
  rowRef: (node: HTMLTableRowElement | null) => void;
}) {
  return (
    <ResponsiveRecordRow
      rowRef={rowRef}
      dataIndex={dataIndex}
      colSpan={7}
      hasExtra
      className="border-b border-border bg-card"
    >
      <ResponsiveCell
        label="Fecha"
        className="whitespace-nowrap px-3 py-3 text-sm font-medium tabular-nums"
      >
        {record.fecha}
      </ResponsiveCell>
      <ResponsiveCell label="Origen" className="px-3 py-3">
        <Badge
          variant="secondary"
          className="border border-border text-2xs font-normal text-muted-foreground"
        >
          {record.source === "ogc" ? "OGC" : "Presupuesto"}
        </Badge>
      </ResponsiveCell>
      <ResponsiveCell
        label="Descripción"
        className="max-w-[260px] px-3 py-3 text-sm text-muted-foreground"
      >
        <span className="block truncate" title={record.descripcion || undefined}>
          {record.descripcion || "—"}
        </span>
      </ResponsiveCell>
      <ResponsiveCell
        label="Monto original"
        className="whitespace-nowrap px-3 py-3 text-right text-sm tabular-nums text-muted-foreground"
      >
        {formatCurrencyWithCode(record.montoOriginal, record.moneda)}
      </ResponsiveCell>
      <ResponsiveCell
        label="T. cambio"
        summary={false}
        className="whitespace-nowrap px-3 py-3 text-right text-sm tabular-nums text-muted-foreground"
      >
        {record.moneda === "MXN"
          ? "—"
          : record.tipoCambio.toLocaleString("es-MX", {
              minimumFractionDigits: 2,
              maximumFractionDigits: 4,
            })}
      </ResponsiveCell>
      <ResponsiveCell
        label="Incluido en total"
        summary={false}
        className="whitespace-nowrap px-3 py-3 text-right text-sm font-medium tabular-nums text-foreground"
      >
        {formatCurrencyWithCode(record.montoMxn, "MXN")}
      </ResponsiveCell>
      <ResponsiveCell
        label="Agregado por"
        summary={false}
        className="px-3 py-3 text-sm text-muted-foreground"
      >
        {record.agregadoPor || "—"}
      </ResponsiveCell>
    </ResponsiveRecordRow>
  );
});

export function CollectedIncomeBreakdownDialog({
  project,
  periodLabel,
  periodYear,
  cutoffMonth,
  exchangeRates,
  onOpenChange,
}: {
  project: ProfitabilityProject | null;
  periodLabel: string;
  periodYear: number;
  cutoffMonth: number;
  exchangeRates: { USD: number; EUR: number };
  onOpenChange: (open: boolean) => void;
}) {
  const [historyScope, setHistoryScope] = useState<IncomeHistoryScope>("cutoff");
  const [scrollElement, setScrollElement] = useState<HTMLDivElement | null>(null);
  const projectId = project?.id as Id<"desarrollos"> | undefined;
  const presupuestoIngresos = useQuery(
    api.ingresos.getByProyecto,
    projectId ? { proyecto_id: projectId } : "skip",
  );
  const ogcIngresos = useQuery(
    api.ogc_movimientos.getIncomeByProyecto,
    projectId ? { proyecto_id: projectId } : "skip",
  );

  const records = useMemo(() => {
    if (!project) return [];
    const cutoffEnd = new Date(periodYear, cutoffMonth, 0, 23, 59, 59, 999).getTime();
    const getIncludedInCutoff = (fecha: string) => {
      const parsedDate = parseIncomeDate(fecha);
      return parsedDate !== null && parsedDate.getTime() <= cutoffEnd;
    };
    const getCurrencyDetails = (
      monto: number,
      moneda?: string,
      tipoCambio?: number,
    ) => {
      const normalizedCurrency = (moneda || "MXN").trim().toUpperCase();
      const configuredRate =
        normalizedCurrency === "USD"
          ? exchangeRates.USD
          : normalizedCurrency === "EUR"
            ? exchangeRates.EUR
            : 1;
      const appliedRate =
        normalizedCurrency === "MXN"
          ? 1
          : Number.isFinite(tipoCambio) && safeNumber(tipoCambio) > 0
            ? safeNumber(tipoCambio)
            : configuredRate;

      return {
        moneda: normalizedCurrency,
        tipoCambio: appliedRate,
        montoMxn: Math.abs(safeNumber(monto)) * appliedRate,
      };
    };

    const queriedRecords: CollectedIncomeRecord[] = [
      ...(presupuestoIngresos || []).map((ingreso) => ({
        id: String(ingreso._id),
        source: "ingresos" as const,
        fecha: ingreso.fecha,
        descripcion: ingreso.descripcion,
        montoOriginal: Math.abs(safeNumber(ingreso.monto)),
        agregadoPor: ingreso.added_by_name,
        includedInCutoff: getIncludedInCutoff(ingreso.fecha),
        ...getCurrencyDetails(ingreso.monto, ingreso.moneda),
      })),
      ...(ogcIngresos || []).map((movement) => ({
        id: String(movement._id),
        source: "ogc" as const,
        fecha: movement.fecha,
        descripcion: movement.descripcion,
        montoOriginal: Math.abs(safeNumber(movement.monto)),
        agregadoPor: movement.created_by_name,
        includedInCutoff: getIncludedInCutoff(movement.fecha),
        ...getCurrencyDetails(movement.monto, movement.moneda, movement.tipo_cambio),
      })),
    ].sort(
      (a, b) =>
        (parseIncomeDate(b.fecha)?.getTime() || 0) -
        (parseIncomeDate(a.fecha)?.getTime() || 0),
    );

    const allRecords =
      queriedRecords.length > 0
        ? queriedRecords
        : project.wip.ingresosBreakdown || [];

    return historyScope === "all"
      ? allRecords
      : allRecords.filter((record) => record.includedInCutoff);
  }, [
    cutoffMonth,
    exchangeRates.EUR,
    exchangeRates.USD,
    historyScope,
    ogcIngresos,
    periodYear,
    presupuestoIngresos,
    project,
  ]);

  const rowVirtualizer = useVirtualizer({
    count: records.length,
    getScrollElement: () => scrollElement,
    estimateSize: () => 52,
    overscan: 8,
    initialRect: { width: 960, height: 360 },
  });

  if (!project) return null;

  const isLoadingRecords =
    presupuestoIngresos === undefined || ogcIngresos === undefined;
  const presupuestoTotal = records
    .filter((record) => record.source === "ingresos")
    .reduce((sum, record) => sum + record.montoMxn, 0);
  const ogcTotal = records
    .filter((record) => record.source === "ogc")
    .reduce((sum, record) => sum + record.montoMxn, 0);
  const displayedTotal = presupuestoTotal + ogcTotal;
  const scopeLabel =
    historyScope === "all" ? "Todo el histórico" : `Corte actual · ${periodLabel}`;

  const virtualItems = rowVirtualizer.getVirtualItems();
  const useFallbackSlice = virtualItems.length === 0 && records.length > 0;
  const paddingTop = !useFallbackSlice && virtualItems.length > 0 ? virtualItems[0].start : 0;
  const paddingBottom =
    !useFallbackSlice && virtualItems.length > 0
      ? rowVirtualizer.getTotalSize() - virtualItems[virtualItems.length - 1].end
      : 0;
  const renderedIndexes = useFallbackSlice
    ? records.slice(0, 15).map((_, index) => index)
    : virtualItems.map((item) => item.index);

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent
        data-square-modal=""
        className="max-h-[90vh] w-[calc(100vw-2rem)] max-w-5xl overflow-y-auto p-0"
      >
        <DialogHeader className="border-b border-border px-6 py-5 pr-12 text-left">
          <DialogTitle className="text-2xl font-normal">
            Desglose de cobrado registrado
          </DialogTitle>
          <DialogDescription>
            {project.nombre} ·{" "}
            {historyScope === "all"
              ? "Todos los ingresos registrados."
              : `Ingresos acumulados incluidos hasta ${periodLabel}.`}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3 border-b border-border px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <Label
              htmlFor="income-history-scope"
              className="text-xs font-normal text-muted-foreground"
            >
              Periodo del desglose
            </Label>
            <p className="mt-1 text-sm text-foreground">{scopeLabel}</p>
          </div>
          <Select
            value={historyScope}
            onValueChange={(value) => setHistoryScope(value as IncomeHistoryScope)}
          >
            <SelectTrigger id="income-history-scope" className="w-full sm:w-[220px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent data-square-modal="">
              <SelectItem value="cutoff">Corte actual</SelectItem>
              <SelectItem value="all">Todo el histórico</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <section className="grid grid-cols-1 divide-y divide-border border-b border-border bg-muted/40 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <div className="px-6 py-4">
            <p className="text-xs text-muted-foreground">Ingresos de Presupuesto</p>
            <p className="mt-1 text-lg font-medium tabular-nums">
              {formatCurrencyWithCode(presupuestoTotal, "MXN")}
            </p>
          </div>
          <div className="px-6 py-4">
            <p className="text-xs text-muted-foreground">Movimientos OGC</p>
            <p className="mt-1 text-lg font-medium tabular-nums">
              {formatCurrencyWithCode(ogcTotal, "MXN")}
            </p>
          </div>
          <div className="px-6 py-4">
            <p className="text-xs text-muted-foreground">
              {historyScope === "all" ? "Cobrado histórico" : "Cobrado registrado"}
            </p>
            <p className="mt-1 text-lg font-medium tabular-nums text-foreground">
              {formatCurrencyWithCode(displayedTotal, "MXN")}
            </p>
          </div>
        </section>

        <div className="space-y-4 px-6 py-5">
          <p className="text-xs text-muted-foreground">
            Cálculo: ingresos de Presupuesto + movimientos OGC de tipo ingreso. Los
            montos en USD y EUR se convierten a MXN con el tipo de cambio configurado
            o el registrado en el movimiento OGC.
          </p>

          {isLoadingRecords ? (
            <div className="border border-border px-6 py-10 text-center text-sm text-muted-foreground">
              Cargando ingresos...
            </div>
          ) : records.length > 0 ? (
            <div
              ref={setScrollElement}
              className="max-h-[420px] overflow-auto border border-border"
            >
              <table className="w-full min-w-[960px] border-collapse text-left caption-bottom text-sm responsive-records">
                <thead className="sticky top-0 z-10 bg-muted/40">
                  <tr className="border-b border-border bg-muted/40 text-xs text-muted-foreground">
                    <th className="px-3 py-3 font-medium">Fecha</th>
                    <th className="px-3 py-3 font-medium">Origen</th>
                    <th className="px-3 py-3 font-medium">Descripción</th>
                    <th className="px-3 py-3 text-right font-medium">Monto original</th>
                    <th className="px-3 py-3 text-right font-medium">T. cambio</th>
                    <th className="px-3 py-3 text-right font-medium">
                      Incluido en total
                    </th>
                    <th className="px-3 py-3 font-medium">Agregado por</th>
                  </tr>
                </thead>
                <tbody>
                  <VirtualTableSpacerRow height={paddingTop} colSpan={7} />
                  {renderedIndexes.map((rowIndex) => {
                    const record = records[rowIndex];
                    return (
                      <CollectedIncomeRow
                        key={`${record.source}-${record.id}`}
                        record={record}
                        dataIndex={rowIndex}
                        rowRef={rowVirtualizer.measureElement}
                      />
                    );
                  })}
                  <VirtualTableSpacerRow height={paddingBottom} colSpan={7} />
                </tbody>
                <tfoot>
                  <tr className="bg-muted/40">
                    <td
                      colSpan={5}
                      className="px-3 py-3 text-sm font-medium text-foreground"
                    >
                      {historyScope === "all"
                        ? "Total histórico"
                        : "Total cobrado registrado"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right text-sm font-medium tabular-nums text-foreground">
                      {formatCurrencyWithCode(displayedTotal, "MXN")}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          ) : (
            <div className="border border-border px-6 py-10 text-center text-sm text-muted-foreground">
              {historyScope === "all"
                ? "No hay ingresos registrados para esta obra."
                : "No hay ingresos registrados para esta obra al corte seleccionado."}
            </div>
          )}
        </div>

        <DialogFooter className="border-t border-border px-6 py-4">
          <DialogClose asChild>
            <Button type="button">Cerrar</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
