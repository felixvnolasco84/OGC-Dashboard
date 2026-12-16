import type { ReactNode } from "react";
import ProgressChart from "@/components/Charts/ProgressChart";
import TopVariancePartidasTable from "@/components/Charts/TopVariancePartidasTable";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { ResponsiveCurrency } from "@/components/ui/responsive-currency";
import { cn } from "@/lib/utils";
import styles from "../Control/ControlPage.module.css";
import { ControlProgramSummary } from "./ControlProgramSummary";
import type { ControlSummary } from "./pnlTypes";

const CHART_PERIODO = "Diario";
const CHART_RANGO_FECHA = "Todo el tiempo";
const PANEL_PADDING = "p-4 md:p-5";

const formatNumber = (amount: number) => new Intl.NumberFormat("es-MX").format(amount);

const toFiniteNumber = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const trimTrailingZero = (value: number) => value.toFixed(1).replace(/\.0$/, "");

const formatCurrencyCompact = (amount: number) => {
  const safeAmount = toFiniteNumber(amount);
  const sign = safeAmount < 0 ? "-" : "";
  const absoluteAmount = Math.abs(safeAmount);

  const compact =
    absoluteAmount >= 1_000_000
      ? `${sign}$${trimTrailingZero(absoluteAmount / 1_000_000)}M`
      : absoluteAmount >= 1_000
        ? `${sign}$${trimTrailingZero(absoluteAmount / 1_000)}K`
        : `${sign}$${formatNumber(Math.round(absoluteAmount))}`;
  return <ResponsiveCurrency amount={safeAmount} compact={compact} />;
};

function getCurrencyDisplayParts(amount: number, currency: string) {
  const safeAmount = toFiniteNumber(amount);
  const formatter = new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const parts = formatter.formatToParts(safeAmount);
  const decimalIndex = parts.findIndex((part) => part.type === "decimal");

  if (decimalIndex === -1) {
    return {
      whole: formatter.format(safeAmount),
      fraction: "",
    };
  }

  return {
    whole: parts
      .slice(0, decimalIndex)
      .map((part) => part.value)
      .join(""),
    fraction: parts
      .slice(decimalIndex)
      .map((part) => part.value)
      .join(""),
  };
}

function CurrencyMetric({
  amount,
  currency = "MXN",
}: {
  amount: number;
  currency?: string;
}) {
  const { whole, fraction } = getCurrencyDisplayParts(amount, currency);

  return (
    <span className="tabular-nums">
      {whole}
      {fraction ? (
        <span className="ml-1 whitespace-nowrap text-[0.5em] leading-none">
          {fraction}
        </span>
      ) : null}
    </span>
  );
}

const formatDecimalMetric = (value: number | null) => {
  if (value === null || !Number.isFinite(value)) return "N/D";
  return value.toFixed(2);
};

function ControlMetricCard({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: ReactNode;
  tone?: "default" | "danger" | "success";
}) {
  const toneClass = {
    default: "text-foreground",
    danger: "text-danger",
    success: "text-success",
  }[tone];

  return (
    <Card className="min-w-0 rounded-md border border-border bg-card shadow-none">
      <CardContent className={cn("flex h-full flex-col gap-1.5 text-left", PANEL_PADDING)}>
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className={cn(styles.earnedValue, "mt-auto tabular-nums", toneClass)}>
          {value}
        </p>
      </CardContent>
    </Card>
  );
}

export function ControlTabView({ summary }: { summary: ControlSummary }) {
  const currency = summary.currency || "MXN";
  const approvedBudget = toFiniteNumber(summary.budget.presupuestoAprobado);
  const totalSpent = toFiniteNumber(summary.budget.gastoTotal);
  const remainingBudget = toFiniteNumber(summary.budget.porGastar);
  const indirectosMonto = toFiniteNumber(summary.budget.indirectosMonto);
  const honorariosMonto = toFiniteNumber(summary.budget.honorariosMonto);
  const earnedValue = summary.earnedValue;

  const progressMetrics = [
    { label: "Gasto", amount: totalSpent },
    { label: "Por ejercer", amount: remainingBudget },
    { label: "Indirectos automáticos", amount: indirectosMonto },
    { label: "Honorarios", amount: honorariosMonto },
  ];

  return (
    <div className={cn("min-w-0", styles.page)}>
      <div className="grid min-w-0 gap-6 lg:gap-8">
        {summary.projectCount === 0 && (
          <p className="text-sm text-muted-foreground">
            No hay obras activas o entregadas en la ubicación seleccionada.
          </p>
        )}

        <dl
          aria-label="Resumen del presupuesto"
          className={cn(styles.budgetMetrics, "grid gap-x-4 gap-y-4 text-left")}
        >
          <div className="min-w-0">
            <dt className="mb-1 text-xs text-muted-foreground">
              Presupuesto aprobado
            </dt>
            <dd className={cn(styles.budgetValue, "text-foreground")}>
              <CurrencyMetric amount={approvedBudget} currency={currency} />
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="mb-1 text-xs text-muted-foreground">Gasto total</dt>
            <dd className="space-y-2">
              <div className={cn(styles.budgetValue, "text-danger")}>
                <CurrencyMetric amount={totalSpent} currency={currency} />
              </div>
              <Badge
                variant="secondary"
                className="rounded-xl border-border-strong py-1.5 text-2xs font-normal leading-none text-muted-foreground"
              >
                Avance{" "}
                {approvedBudget > 0
                  ? Math.round((totalSpent / approvedBudget) * 100)
                  : 0}
                %
              </Badge>
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="mb-1 text-xs text-muted-foreground">Por gastar</dt>
            <dd className="space-y-2">
              <div className={cn(styles.budgetValue, "text-success")}>
                <CurrencyMetric amount={remainingBudget} currency={currency} />
              </div>
              <Badge
                variant="secondary"
                className="rounded-xl border-border-strong py-1.5 text-2xs font-normal leading-none text-muted-foreground"
              >
                Pendiente{" "}
                {approvedBudget > 0
                  ? Math.round((remainingBudget / approvedBudget) * 100)
                  : 0}
                %
              </Badge>
            </dd>
          </div>
        </dl>

        <section
          aria-label="Valor ganado"
          className={cn(
            styles.earnedMetrics,
            "grid gap-3 border-t border-border pt-6 lg:pt-8",
          )}
        >
          <ControlMetricCard
            label="Avance físico real"
            value={`${Math.round(toFiniteNumber(earnedValue.physicalProgressPercent))}%`}
          />
          <ControlMetricCard
            label="Valor ganado (EV)"
            value={formatCurrencyCompact(earnedValue.earnedValue)}
          />
          <ControlMetricCard
            label="Costo real acum. (AC)"
            value={formatCurrencyCompact(earnedValue.actualCost)}
          />
          <ControlMetricCard
            label="CPI"
            value={formatDecimalMetric(earnedValue.cpi)}
            tone={
              earnedValue.cpi === null
                ? "default"
                : earnedValue.cpi > 1
                  ? "success"
                  : earnedValue.cpi < 1
                    ? "danger"
                    : "default"
            }
          />
          <ControlMetricCard
            label="EAC (Costo al cierre)"
            value={
              earnedValue.eac === null
                ? "N/D"
                : formatCurrencyCompact(earnedValue.eac)
            }
            tone={
              earnedValue.eac === null || earnedValue.approvedBudget <= 0
                ? "default"
                : earnedValue.eac < earnedValue.approvedBudget
                  ? "success"
                  : earnedValue.eac > earnedValue.approvedBudget
                    ? "danger"
                    : "default"
            }
          />
        </section>

        <section
          aria-label="Evolución del gasto"
          className={cn(
            "grid min-w-0 gap-4 rounded-md border border-border bg-card",
            PANEL_PADDING,
          )}
        >
          <dl
            className={cn(
              styles.progressMetrics,
              "flex flex-wrap gap-x-1 gap-y-3 text-left sm:gap-x-4",
            )}
          >
            {progressMetrics.map(({ label, amount }) => (
              <div key={label} className="flex flex-col justify-between gap-1">
                <dt className={cn(styles.progressLabel, "text-muted-foreground")}>
                  {label}
                </dt>
                <dd className={cn(styles.progressValue, "tabular-nums")}>
                  ${formatNumber(Math.round(amount || 0))}
                </dd>
              </div>
            ))}
          </dl>

          <ul
            aria-label="Series del gráfico de gastos"
            className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground"
          >
            <li className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="h-3 w-3 shrink-0 rounded-full bg-chart-projected"
              />
              Gasto Proyectado
            </li>
            <li className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="h-3 w-3 shrink-0 rounded-full bg-chart-real"
              />
              Gasto Real
            </li>
          </ul>

          <ProgressChart
            data={summary.progressChartData}
            projectedSeries={summary.projectedSeries}
            selectedPeriodo={CHART_PERIODO}
            selectedRangoFecha={CHART_RANGO_FECHA}
          />
        </section>

        <TopVariancePartidasTable
          rows={summary.topVariancePartidas}
          currency={currency}
          className="mt-0 min-w-0"
        />

        <ControlProgramSummary
          program={summary.programaGeneral}
          currency={currency}
        />
      </div>
    </div>
  );
}
