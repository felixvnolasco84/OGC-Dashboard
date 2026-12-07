import { memo, useCallback, useMemo, useState } from "react";
import {
  ResponsiveCell,
  ResponsiveRecordRow,
} from "@/components/ui/responsive-memo-row";
import { cn } from "@/lib/utils";
import { CollectedIncomeBreakdownDialog } from "./CollectedIncomeBreakdownDialog";
import { formatMultiplier, formatRunway } from "./pnlCalculations";
import { formatTableCurrency } from "./pnlFormatters";
import { PnlMetricCard, PnlMetricsGrid } from "./PnlMetrics";
import {
  DETAIL_TEXT_CLASS,
  SOFT_HIGHLIGHT_CLASS,
  type ProfitabilityProject,
  type ProfitabilitySummary,
} from "./pnlTypes";

const WipProjectRow = memo(function WipProjectRow({
  project,
  onSelect,
}: {
  project: ProfitabilityProject;
  onSelect: (project: ProfitabilityProject) => void;
}) {
  return (
    <ResponsiveRecordRow
      colSpan={9}
      hasExtra
      role="button"
      tabIndex={0}
      aria-label={`Ver desglose de ingresos de ${project.nombre}`}
      onClick={() => onSelect(project)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelect(project);
        }
      }}
      className="cursor-pointer border-b border-border bg-card transition-colors hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <ResponsiveCell label="Obra" className="px-8 py-6 align-middle text-base text-foreground">
        <span className="block max-w-[240px] truncate">{project.nombre}</span>
      </ResponsiveCell>
      <ResponsiveCell
        label="Presupuesto"
        className={cn("px-8 py-6 text-center align-middle text-base", DETAIL_TEXT_CLASS)}
      >
        {formatTableCurrency(project.wip.presupuesto)}
      </ResponsiveCell>
      <ResponsiveCell
        label="Costo real"
        className={cn("px-8 py-6 text-center align-middle text-base", DETAIL_TEXT_CLASS)}
      >
        {formatTableCurrency(project.wip.costoReal)}
      </ResponsiveCell>
      <ResponsiveCell
        label="EAC"
        className={cn("px-8 py-6 text-center align-middle text-base", DETAIL_TEXT_CLASS)}
      >
        {formatTableCurrency(project.wip.eac)}
      </ResponsiveCell>
      <ResponsiveCell
        label="Varianza"
        summary={false}
        className={cn(
          "px-8 py-6 text-center align-middle text-base",
          project.wip.varianza < 0 ? "text-danger" : "text-foreground",
        )}
      >
        {formatTableCurrency(project.wip.varianza)}
      </ResponsiveCell>
      <ResponsiveCell
        label="CPI"
        summary={false}
        className="px-8 py-6 text-center align-middle text-base text-foreground"
      >
        {formatMultiplier(project.wip.cpi)}
      </ResponsiveCell>
      <ResponsiveCell
        label="Cobrado registrado"
        summary={false}
        className={cn("px-8 py-6 text-center align-middle text-base", DETAIL_TEXT_CLASS)}
      >
        {formatTableCurrency(project.wip.pagado)}
      </ResponsiveCell>
      <ResponsiveCell
        label="Saldo"
        summary={false}
        className={cn(
          "px-8 py-6 text-center align-middle text-base",
          project.wip.saldo >= 0 ? "text-success" : "text-danger",
        )}
      >
        {formatTableCurrency(project.wip.saldo)}
      </ResponsiveCell>
      <ResponsiveCell
        label="Runway"
        summary={false}
        className={cn(
          SOFT_HIGHLIGHT_CLASS,
          "px-8 py-6 text-center align-middle text-base text-foreground",
        )}
      >
        {formatRunway(project.wip.runway)}
      </ResponsiveCell>
    </ResponsiveRecordRow>
  );
});

export function WorkInProgressView({
  summary,
  periodLabel,
  periodYear,
  cutoffMonth,
  exchangeRates,
}: {
  summary: ProfitabilitySummary;
  periodLabel: string;
  periodYear: number;
  cutoffMonth: number;
  exchangeRates: { USD: number; EUR: number };
}) {
  const totals = summary.totals;
  const activeProjects = useMemo(
    () => summary.projects.filter((project) => project.status !== "Cancelado"),
    [summary.projects],
  );
  const [selectedProject, setSelectedProject] =
    useState<ProfitabilityProject | null>(null);
  const handleSelectProject = useCallback(
    (project: ProfitabilityProject) => setSelectedProject(project),
    [],
  );

  return (
    <>
      <PnlMetricsGrid>
        <PnlMetricCard
          label="Backlog total contratado"
          value={formatTableCurrency(totals.wip.presupuesto)}
          badge={`${totals.activeProjects} obras activas`}
        />
        <PnlMetricCard
          label="Costo real acumulado"
          value={formatTableCurrency(totals.wip.costoReal)}
          badge={`${(totals.wip.ejecutadoPercent * 100).toFixed(0)}% ejecutado`}
        />
        <PnlMetricCard
          label="Ingresos cobrados registrados"
          value={formatTableCurrency(totals.wip.pagado)}
          badge="Ingresos y OGC a la fecha"
          valueClassName="text-success"
        />
        <PnlMetricCard
          label="Backlog pendiente"
          value={formatTableCurrency(totals.wip.backlogPendiente)}
          badge="Por facturar"
        />
      </PnlMetricsGrid>

      <div className="space-y-6 border-t border-border-strong pt-6 sm:pt-8">
        <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
          <h2 className="text-lg text-foreground">OBRAS ACTIVAS - ESTADO AL CORTE</h2>
          <div className="text-left md:text-right">
            <p className="text-sm text-subtle-foreground">
              Costo real - Saldo y runway de Tesorería
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Saldo = cobrado acumulado - costo real. Runway = saldo disponible al
              ritmo semanal del promedio histórico de egresos.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto border border-border bg-card">
          <div className="relative min-w-0 w-full max-w-full overflow-auto">
            <table className="w-full min-w-[1180px] caption-bottom border-collapse text-left text-sm responsive-records">
              <thead>
                <tr className="border-b border-border text-sm text-muted-foreground">
                  <th className="w-[240px] px-8 py-4 font-normal">Obra</th>
                  <th className="px-8 py-4 text-center font-normal">Presupuesto</th>
                  <th className="px-8 py-4 text-center font-normal">Costo real</th>
                  <th className="px-8 py-4 text-center font-normal">EAC</th>
                  <th className="px-8 py-4 text-center font-normal">Varianza</th>
                  <th className="px-8 py-4 text-center font-normal">CPI</th>
                  <th className="px-8 py-4 text-center font-normal">
                    Cobrado registrado
                  </th>
                  <th className="px-8 py-4 text-center font-normal">Saldo</th>
                  <th className="px-8 py-4 text-center font-normal">Runway</th>
                </tr>
              </thead>
              <tbody>
                {activeProjects.map((project) => (
                  <WipProjectRow
                    key={project.id}
                    project={project}
                    onSelect={handleSelectProject}
                  />
                ))}

                {activeProjects.length === 0 && (
                  <tr className="responsive-record border-b border-border bg-card">
                    <td
                      className="responsive-record-cell px-8 py-6 align-middle text-base text-subtle-foreground"
                      colSpan={9}
                    >
                      No hay obras activas disponibles.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <CollectedIncomeBreakdownDialog
        key={selectedProject?.id || "closed"}
        project={selectedProject}
        periodLabel={periodLabel}
        periodYear={periodYear}
        cutoffMonth={cutoffMonth}
        exchangeRates={exchangeRates}
        onOpenChange={(open) => !open && setSelectedProject(null)}
      />
    </>
  );
}
