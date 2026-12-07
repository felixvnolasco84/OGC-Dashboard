import { memo, useMemo } from "react";
import {
  ResponsiveCell,
  ResponsiveRecordRow,
} from "@/components/ui/responsive-memo-row";
import { cn } from "@/lib/utils";
import { AnnualPnlSummaryTables } from "./AnnualPnlSummaryTables";
import { formatPercent, formatWholePercent, safeDivide, safeNumber } from "./pnlCalculations";
import { formatAccountingCurrency, formatTableCurrency } from "./pnlFormatters";
import { PnlMetricCard, PnlMetricsGrid } from "./PnlMetrics";
import {
  DETAIL_TEXT_CLASS,
  SOFT_HIGHLIGHT_CLASS,
  STRONG_HIGHLIGHT_CLASS,
  type ProfitabilityProject,
  type ProfitabilitySummary,
} from "./pnlTypes";

const ProjectProfitabilityRow = memo(function ProjectProfitabilityRow({
  project,
}: {
  project: ProfitabilityProject;
}) {
  return (
    <ResponsiveRecordRow colSpan={4} className="border-b border-border bg-card">
      <ResponsiveCell label="Obra" className="px-8 py-6 align-middle text-base text-foreground">
        <span className="block max-w-[360px] truncate">{project.nombre}</span>
      </ResponsiveCell>
      <ResponsiveCell
        label="Ingresos OGC"
        className={cn("px-8 py-6 text-center align-middle text-base", DETAIL_TEXT_CLASS)}
      >
        {formatTableCurrency(project.ingresosOgc)}
      </ResponsiveCell>
      <ResponsiveCell
        label="Costos OGC"
        className={cn("px-8 py-6 text-center align-middle text-base", DETAIL_TEXT_CLASS)}
      >
        {formatAccountingCurrency(-Math.abs(project.costosOgc))}
      </ResponsiveCell>
      <ResponsiveCell
        label="Margen"
        className={cn(
          SOFT_HIGHLIGHT_CLASS,
          "px-8 py-6 text-center align-middle text-base",
        )}
      >
        <div className="flex items-center justify-center gap-8">
          <span className={project.margen >= 0 ? "text-success" : "text-danger"}>
            {formatTableCurrency(project.margen)}
          </span>
          <span className={DETAIL_TEXT_CLASS}>
            {formatWholePercent(project.margenPercent)}
          </span>
        </div>
      </ResponsiveCell>
    </ResponsiveRecordRow>
  );
});

export function ProjectProfitabilityView({
  summary,
  currentMonthLabel,
}: {
  summary: ProfitabilitySummary;
  currentMonthLabel: string;
}) {
  const projects = summary.projects;
  const totals = summary.totals;
  const projectTotals = useMemo(
    () =>
      projects.reduce(
        (acc, project) => ({
          ingresosOgc: acc.ingresosOgc + safeNumber(project.ingresosOgc),
          costosOgc: acc.costosOgc + safeNumber(project.costosOgc),
          margen: acc.margen + safeNumber(project.margen),
        }),
        { ingresosOgc: 0, costosOgc: 0, margen: 0 },
      ),
    [projects],
  );

  return (
    <>
      <PnlMetricsGrid>
        <PnlMetricCard
          label="Margen bruto total OGC"
          value={formatTableCurrency(totals.margen)}
          badge={`Acumulado hasta ${currentMonthLabel}`}
          valueClassName={totals.margen >= 0 ? "text-foreground" : "text-danger"}
        />
        <PnlMetricCard
          label="Margen bruto %"
          value={formatPercent(totals.margenPercent)}
          badge={`${summary.totals.activeProjects} obras activas`}
          valueClassName={totals.margenPercent >= 0 ? "text-foreground" : "text-danger"}
        />
        <PnlMetricCard
          label="Margen mensual actual"
          value={formatTableCurrency(totals.currentMonthMargen)}
          badge={currentMonthLabel}
          valueClassName={
            totals.currentMonthMargen >= 0 ? "text-foreground" : "text-danger"
          }
        />
        <PnlMetricCard
          label="Margen mensual %"
          value={formatPercent(totals.currentMonthMargenPercent)}
          badge={currentMonthLabel}
          valueClassName={
            totals.currentMonthMargenPercent >= 0 ? "text-foreground" : "text-danger"
          }
        />
      </PnlMetricsGrid>

      <div className="space-y-8 border-t border-border-strong pt-6 sm:pt-8">
        <div className="space-y-6">
          <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
            <h2 className="text-lg text-foreground">
              RENTABILIDAD POR OBRA - ACUMULADO AL CORTE
            </h2>
            <div className="text-left md:text-right">
              <p className="text-sm text-subtle-foreground">
                Ingresos por obra vs. costos reales OGC asignados y costos históricos de
                indirectos. El total suma las obras mostradas; los gastos sin obra se
                incluyen en EBITDA OGC.
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Desde el inicio de cada obra hasta {currentMonthLabel}, con las reglas
                vigentes de Presupuesto. Los viáticos de colocación o envío dentro de
                otras partidas no son costos de estructura OGC.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto border border-border bg-card">
            <div className="relative min-w-0 w-full max-w-full overflow-auto">
              <table className="w-full min-w-[980px] caption-bottom border-collapse text-left text-sm responsive-records">
                <thead>
                  <tr className="border-b border-border text-sm text-muted-foreground">
                    <th className="w-[420px] px-8 py-4 font-normal">Obra</th>
                    <th className="px-8 py-4 text-center font-normal">
                      <span className="block">Ingresos OGC</span>
                      <span className="mt-1 block text-xs text-subtle-foreground">
                        Honorarios + indirectos cobrados
                      </span>
                    </th>
                    <th className="px-8 py-4 text-center font-normal">
                      <span className="block">Costos OGC</span>
                      <span className="mt-1 block text-xs text-subtle-foreground">
                        Costos reales OGC asignados + costo histórico de indirectos
                      </span>
                    </th>
                    <th className="px-8 py-4 text-center font-normal">Margen</th>
                  </tr>
                </thead>
                <tbody>
                  {projects.map((project) => (
                    <ProjectProfitabilityRow key={project.id} project={project} />
                  ))}

                  {projects.length === 0 && (
                    <tr className="responsive-record border-b border-border bg-card">
                      <td
                        className="responsive-record-cell px-8 py-6 align-middle text-base text-subtle-foreground"
                        colSpan={4}
                      >
                        No hay obras disponibles.
                      </td>
                    </tr>
                  )}

                  <ResponsiveRecordRow
                    colSpan={4}
                    className={cn("border-b border-border", SOFT_HIGHLIGHT_CLASS)}
                  >
                    <ResponsiveCell
                      label="Obra"
                      className="px-8 py-6 align-middle text-base text-foreground"
                    >
                      TOTAL OGC
                    </ResponsiveCell>
                    <ResponsiveCell
                      label="Ingresos OGC"
                      className={cn(
                        "px-8 py-6 text-center align-middle text-base",
                        DETAIL_TEXT_CLASS,
                      )}
                    >
                      {formatTableCurrency(projectTotals.ingresosOgc)}
                    </ResponsiveCell>
                    <ResponsiveCell
                      label="Costos OGC"
                      className={cn(
                        "px-8 py-6 text-center align-middle text-base",
                        DETAIL_TEXT_CLASS,
                      )}
                    >
                      {formatAccountingCurrency(-Math.abs(projectTotals.costosOgc))}
                    </ResponsiveCell>
                    <ResponsiveCell
                      label="Margen"
                      className={cn(
                        STRONG_HIGHLIGHT_CLASS,
                        "px-8 py-6 text-center align-middle text-base",
                      )}
                    >
                      <div className="flex items-center justify-center gap-8">
                        <span
                          className={
                            projectTotals.margen >= 0
                              ? "text-success"
                              : "text-danger"
                          }
                        >
                          {formatTableCurrency(projectTotals.margen)}
                        </span>
                        <span className={DETAIL_TEXT_CLASS}>
                          {formatWholePercent(
                            safeDivide(projectTotals.margen, projectTotals.ingresosOgc),
                          )}
                        </span>
                      </div>
                    </ResponsiveCell>
                  </ResponsiveRecordRow>
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <AnnualPnlSummaryTables
          totals={totals}
          periodSubtitle={`Acumulado hasta ${currentMonthLabel}`}
          structureDescription="Indirectos de transacciones y gastos OGC asignados a obras en Costos reales de indirectos. Gastos sin obra por categoría."
        />
      </div>
    </>
  );
}
