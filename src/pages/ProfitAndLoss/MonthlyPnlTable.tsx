import { memo, useId, useMemo, useState } from "react";
import { Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import styles from "./monthly-pnl-table.module.css";
import { formatPercent, formatPnlValue, safeNumber } from "./pnlCalculations";
import { SOFT_HIGHLIGHT_CLASS, type PnlMonth, type PnlRow } from "./pnlTypes";

type RowWithTotal = PnlRow & { total?: number };

const MonthlyMatrixRow = memo(function MonthlyMatrixRow({
  row,
  months,
  highlightedMonthIndex,
}: {
  row: RowWithTotal;
  months: PnlMonth[];
  highlightedMonthIndex: number;
}) {
  const isSection = row.type === "section";
  const isSubtotal = row.type === "subtotal";
  const isMetric = row.type === "metric";
  const isDetail = row.type === "line";

  return (
    <tr
      className={cn(
        "border-b border-border",
        isSubtotal || isMetric ? "bg-muted/40" : "bg-card",
      )}
    >
      <td
        className={cn(
          "sticky left-0 z-10 whitespace-nowrap border-r border-border px-8 py-6 align-middle text-base",
          styles.concept,
          isSubtotal || isMetric ? styles.highlightedConcept : "bg-card",
          isSection ? "text-foreground" : "text-subtle-foreground",
          isSubtotal || isMetric ? "text-foreground" : "",
        )}
      >
        <div className="flex flex-col gap-1">
          <span>{row.label}</span>
          {isMetric && <span className="text-sm text-muted-foreground">%</span>}
        </div>
      </td>

      {months.map((month, monthIndex) => {
        const value = row.values?.[monthIndex];
        const percentage = row.percentages?.[monthIndex];
        const isHighlighted = monthIndex === highlightedMonthIndex;
        const isIntersection = isHighlighted && (isSubtotal || isMetric);

        return (
          <td
            key={`${row.label}-${month.key}`}
            className={cn(
              "px-8 py-6 text-center align-middle text-base",
              isIntersection ? "bg-muted" : isHighlighted ? "bg-muted/40" : "",
              isSection
                ? "text-subtle-foreground"
                : isDetail
                  ? "text-subtle-foreground"
                  : "text-foreground",
            )}
          >
            {!isSection && (
              <div className="flex flex-col gap-1">
                <span className={isMetric && safeNumber(value) >= 0 ? "text-success" : ""}>
                  {formatPnlValue(value)}
                </span>
                {isMetric && (
                  <span className="text-sm text-muted-foreground">
                    {formatPercent(percentage)}
                  </span>
                )}
              </div>
            )}
          </td>
        );
      })}
      <td
        className={cn(
          "border-l border-border bg-card px-8 py-6 text-center align-middle text-base font-medium",
          isSection || isDetail ? "text-subtle-foreground" : "text-foreground",
        )}
      >
        {!isSection && (
          <div className="flex flex-col gap-1">
            <span className={isMetric && safeNumber(row.total) >= 0 ? "text-success" : ""}>
              {formatPnlValue(row.total)}
            </span>
            {isMetric && (
              <span className="text-sm text-muted-foreground">
                {formatPercent(row.totalPercentage)}
              </span>
            )}
          </div>
        )}
      </td>
    </tr>
  );
});

export function MonthlyPnlTable({
  months,
  rows,
  highlightedMonthIndex,
  periodLabel,
  dataQualityNote,
}: {
  months: PnlMonth[];
  rows: PnlRow[];
  highlightedMonthIndex: number;
  periodLabel: string;
  dataQualityNote?: string;
}) {
  const [mobileMonthKey, setMobileMonthKey] = useState("");
  const [showComparison, setShowComparison] = useState(false);
  const comparisonId = useId();
  const foundMonth = months.findIndex((month) => month.key === mobileMonthKey);
  const mobileMonthIndex = foundMonth >= 0 ? foundMonth : Math.max(0, months.length - 1);
  const showMobileTotal = mobileMonthKey === "total";

  const rowsWithTotals = useMemo<RowWithTotal[]>(
    () =>
      rows.map((row) => ({
        ...row,
        total: row.values?.reduce((sum, value) => sum + safeNumber(value), 0),
      })),
    [rows],
  );

  return (
    <div className={cn("min-w-0 space-y-6", styles.report)}>
      <div className="flex flex-col items-start gap-2 md:flex-row md:items-center md:justify-between">
        <div className="flex shrink-0 items-center gap-2">
          <h2 className="text-left text-lg text-foreground md:whitespace-nowrap">
            ESTADO DE RESULTADOS
          </h2>
          {dataQualityNote && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-8 shrink-0 text-muted-foreground"
                  aria-label="Ver explicación del cálculo"
                >
                  <Info className="size-4" aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent
                side="bottom"
                align="start"
                className="w-[calc(100vw-2rem)] max-w-sm text-left leading-relaxed"
              >
                {dataQualityNote}
              </TooltipContent>
            </Tooltip>
          )}
        </div>
        <p className="text-left text-sm text-subtle-foreground md:text-right">
          Movimientos reales acumulados {periodLabel}
        </p>
      </div>

      <div className={cn("flex flex-wrap items-end gap-3", styles.compactControls)}>
        <Button
          type="button"
          variant="outline"
          className="h-11 max-w-full px-4"
          onClick={() => setShowComparison((value) => !value)}
          aria-expanded={showComparison}
          aria-controls={comparisonId}
        >
          {showComparison ? "Ocultar matriz comparativa" : "Mostrar matriz comparativa"}
        </Button>
        {!showComparison && (
          <div className="min-w-[min(100%,12rem)] flex-1 space-y-1">
            <Label htmlFor="mobile-pnl-month">Periodo</Label>
            <Select
              value={showMobileTotal ? "total" : months[mobileMonthIndex]?.key}
              onValueChange={setMobileMonthKey}
            >
              <SelectTrigger id="mobile-pnl-month" className="h-11 max-w-xs">
                <SelectValue placeholder="Seleccionar periodo" />
              </SelectTrigger>
              <SelectContent>
                {months.map((month) => (
                  <SelectItem key={month.key} value={month.key}>
                    {month.label}
                  </SelectItem>
                ))}
                <SelectItem value="total">Total del periodo</SelectItem>
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      <div
        id={comparisonId}
        role="region"
        aria-label="Matriz comparativa del estado de resultados"
        tabIndex={0}
        className={cn(
          "max-w-full overflow-x-auto border border-border bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          styles.comparison,
          showComparison && styles.comparisonOpen,
        )}
      >
        <table className="w-full min-w-[980px] border-collapse text-left">
          <thead>
            <tr className="border-b border-border text-sm text-muted-foreground">
              <th
                scope="col"
                className={cn(
                  "sticky left-0 z-20 w-[340px] border-r border-border bg-card px-8 py-4 font-normal",
                  styles.concept,
                )}
              >
                Concepto
              </th>
              {months.map((month) => (
                <th key={month.key} className="px-8 py-4 text-center font-normal">
                  {month.label}
                </th>
              ))}
              <th
                scope="col"
                className="border-l border-border bg-card px-8 py-4 text-center font-medium"
              >
                Total
              </th>
            </tr>
          </thead>
          <tbody>
            {rowsWithTotals.map((row, rowIndex) => (
              <MonthlyMatrixRow
                key={`${row.label}-${rowIndex}`}
                row={row}
                months={months}
                highlightedMonthIndex={highlightedMonthIndex}
              />
            ))}
          </tbody>
        </table>
      </div>

      <div className={cn("space-y-4", styles.compactControls, showComparison && "hidden")}>
        {rowsWithTotals.map((row, index) =>
          row.type === "section" ? (
            <h3 key={`${row.label}-${index}`} className="pt-4 font-medium">
              {row.label}
            </h3>
          ) : (
            <article
              key={`${row.label}-${index}`}
              className={cn(
                "min-w-0 border border-border p-4",
                showMobileTotal
                  ? "bg-card"
                  : (row.type === "subtotal" || row.type === "metric") && SOFT_HIGHLIGHT_CLASS,
              )}
            >
              <h3 className="break-words text-sm text-muted-foreground">{row.label}</h3>
              <p className="mt-2 break-words text-xl tabular-nums">
                {formatPnlValue(showMobileTotal ? row.total : row.values?.[mobileMonthIndex])}
              </p>
              {row.type === "metric" && (
                <p className="mt-1 text-sm">
                  {formatPercent(
                    showMobileTotal
                      ? row.totalPercentage
                      : row.percentages?.[mobileMonthIndex],
                  )}
                </p>
              )}
              <details className="mt-3 border-t border-border pt-2">
                <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">
                  Ver detalle completo
                </summary>
                <dl className="space-y-3">
                  {months.map((month, monthIndex) => (
                    <div key={month.key} className="flex flex-wrap justify-between gap-2 text-sm">
                      <dt>{month.label}</dt>
                      <dd className="tabular-nums">
                        {formatPnlValue(row.values?.[monthIndex])}
                        {row.type === "metric" && ` · ${formatPercent(row.percentages?.[monthIndex])}`}
                      </dd>
                    </div>
                  ))}
                  <div className="flex flex-wrap justify-between gap-2 border-t border-border bg-card pt-3 text-sm font-medium">
                    <dt>Total del periodo</dt>
                    <dd className="tabular-nums">
                      {formatPnlValue(row.total)}
                      {row.type === "metric" && ` · ${formatPercent(row.totalPercentage)}`}
                    </dd>
                  </div>
                </dl>
              </details>
            </article>
          ),
        )}
      </div>
    </div>
  );
}
