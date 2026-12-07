import { useMemo } from "react";
import { Table } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { buildStructureRows, formatPercent, formatWholePercent, safeDivide } from "./pnlCalculations";
import { formatAccountingCurrency, formatTableCurrency } from "./pnlFormatters";
import {
  DETAIL_TEXT_CLASS,
  SOFT_HIGHLIGHT_CLASS,
  STRONG_HIGHLIGHT_CLASS,
  getStructureGroupLabel,
  type AnnualPnlTotals,
} from "./pnlTypes";

export function AnnualPnlSummaryTables({
  totals,
  periodSubtitle,
  structureDescription,
}: {
  totals: AnnualPnlTotals;
  periodSubtitle: string;
  structureDescription?: string;
}) {
  const estructuraRows = useMemo(() => buildStructureRows(totals), [totals]);
  const costosEstructuraMasIndirectos = totals.costosEstructuraMasIndirectos;

  return (
    <div className="grid grid-cols-1 gap-10 xl:grid-cols-2">
      <div className="space-y-6">
        <div className="space-y-2 text-left">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
            <h2 className="text-left text-lg text-foreground">COSTO ESTRUCTURA OGC</h2>
            <p className="text-sm text-subtle-foreground">{periodSubtitle}</p>
          </div>
          {structureDescription && (
            <p className="text-xs text-muted-foreground">{structureDescription}</p>
          )}
        </div>

        <div className="overflow-x-auto border border-border bg-card">
          <Table mobileSummary={[0, 1, 2, 3]} className="w-full min-w-[620px] border-collapse text-left">
            <thead>
              <tr className="border-b border-border text-sm text-muted-foreground">
                <th className="px-8 py-4 font-normal">Categoría</th>
                <th className="px-8 py-4 text-center font-normal">Monto</th>
                <th className="px-8 py-4 text-center font-normal">% estructura</th>
              </tr>
            </thead>
            <tbody>
              {estructuraRows.map((row) => (
                <tr key={row.key} className="border-b border-border bg-card">
                  <td className="px-8 py-6 align-middle text-base text-foreground">
                    {getStructureGroupLabel(row)}
                  </td>
                  <td className={cn("px-8 py-6 text-center align-middle text-base", DETAIL_TEXT_CLASS)}>
                    {formatTableCurrency(row.amount)}
                  </td>
                  <td className={cn("px-8 py-6 text-center align-middle text-base", DETAIL_TEXT_CLASS)}>
                    {formatWholePercent(row.percent)}
                  </td>
                </tr>
              ))}
              <tr className={cn("border-b border-border", SOFT_HIGHLIGHT_CLASS)}>
                <td className="px-8 py-6 align-middle text-base text-foreground">TOTAL ESTRUCTURA</td>
                <td
                  className={cn(
                    STRONG_HIGHLIGHT_CLASS,
                    "px-8 py-6 text-center align-middle text-base",
                    DETAIL_TEXT_CLASS,
                  )}
                >
                  {formatTableCurrency(costosEstructuraMasIndirectos)}
                </td>
                <td
                  className={cn(
                    STRONG_HIGHLIGHT_CLASS,
                    "px-8 py-6 text-center align-middle text-base",
                    DETAIL_TEXT_CLASS,
                  )}
                >
                  {formatWholePercent(safeDivide(costosEstructuraMasIndirectos, totals.ingresosOgc))}
                </td>
              </tr>
            </tbody>
          </Table>
        </div>
      </div>

      <div className="space-y-6">
        <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
          <h2 className="text-lg text-foreground">EBITDA OGC</h2>
          <p className="text-sm text-subtle-foreground">{periodSubtitle}</p>
        </div>

        <div className="overflow-x-auto border border-border bg-card">
          <Table mobileSummary={[0, 1, 2, 3]} className="w-full min-w-[620px] border-collapse text-left">
            <thead>
              <tr className="border-b border-border text-sm text-muted-foreground">
                <th className="px-8 py-4 font-normal">Concepto</th>
                <th className="px-8 py-4 text-center font-normal">Monto</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-border bg-card">
                <td className="px-8 py-6 align-middle text-base text-foreground">HONORARIOS OGC</td>
                <td className={cn("px-8 py-6 text-center align-middle text-base", DETAIL_TEXT_CLASS)}>
                  {formatTableCurrency(totals.honorarios)}
                </td>
              </tr>
              <tr className="border-b border-border bg-card">
                <td className="px-8 py-6 align-middle text-base text-foreground">INDIRECTOS COBRADOS</td>
                <td className={cn("px-8 py-6 text-center align-middle text-base", DETAIL_TEXT_CLASS)}>
                  {formatTableCurrency(totals.indirectos)}
                </td>
              </tr>
              <tr className={cn("border-b border-border", SOFT_HIGHLIGHT_CLASS)}>
                <td className="px-8 py-6 align-middle text-base text-foreground">INGRESOS OGC</td>
                <td
                  className={cn(
                    STRONG_HIGHLIGHT_CLASS,
                    "px-8 py-6 text-center align-middle text-base",
                    DETAIL_TEXT_CLASS,
                  )}
                >
                  {formatTableCurrency(totals.ingresosOgc)}
                </td>
              </tr>
              <tr className="border-b border-border bg-card">
                <td className="px-8 py-6 align-middle text-base text-foreground">COSTOS OGC</td>
                <td className={cn("px-8 py-6 text-center align-middle text-base", DETAIL_TEXT_CLASS)}>
                  {formatAccountingCurrency(-Math.abs(costosEstructuraMasIndirectos))}
                </td>
              </tr>
              <tr className={cn("border-b border-border", SOFT_HIGHLIGHT_CLASS)}>
                <td className="px-8 py-6 align-middle text-base text-foreground">
                  <div className="flex flex-col gap-1">
                    <span>EBITDA</span>
                    <span className="text-sm text-muted-foreground">%</span>
                  </div>
                </td>
                <td className={cn(STRONG_HIGHLIGHT_CLASS, "px-8 py-6 text-center align-middle text-base")}>
                  <div className="flex flex-col gap-1">
                    <span className={totals.ebitda >= 0 ? "text-success" : "text-danger"}>
                      {formatTableCurrency(totals.ebitda)}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      {formatPercent(totals.ebitdaMargin)}
                    </span>
                  </div>
                </td>
              </tr>
            </tbody>
          </Table>
        </div>
      </div>
    </div>
  );
}
