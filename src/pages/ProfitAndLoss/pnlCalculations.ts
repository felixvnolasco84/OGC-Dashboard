import { formatPercentage } from "@/lib/utils";
import {
  DEFAULT_STRUCTURE_GROUPS,
  DEFAULT_TAX_SETTINGS,
  MONTH_LABELS,
  TAX_SETTINGS_STORAGE_KEY,
  getStructureGroupLabel,
  type AnnualPnlTotals,
  type LedgerDraft,
  type OgcLedgerMovement,
  type PnlMonth,
  type PnlMonthlyMovement,
  type PnlRow,
  type PnlSummary,
  type TaxSettings,
} from "./pnlTypes";

export const safeNumber = (value: unknown) => {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
};

export const safeDivide = (value: number, total: number) => {
  if (!Number.isFinite(value) || !Number.isFinite(total) || total === 0) return 0;
  return value / total;
};

export const parseLedgerNumber = (value: string, fallback = 0) => {
  const parsed = Number(String(value || "").replace(",", "."));
  return Number.isFinite(parsed) ? parsed : fallback;
};

export const toDateInputValue = (value?: string) => {
  if (!value) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const match = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return "";
  return `${match[3]}-${match[2]}-${match[1]}`;
};

export const formatLedgerTimestamp = (value?: number) => {
  if (!value) return "-";
  return new Intl.DateTimeFormat("es-MX", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
};

export const getLedgerStatusLabel = (
  movement: Pick<OgcLedgerMovement, "status" | "reconciled">,
) => {
  if (movement.status === "anulado") return "Anulado";
  if (movement.status === "duplicado") return "Duplicado";
  return movement.reconciled ? "Conciliado" : "Activo";
};

export const formatNumber = (amount: number) => {
  const rounded = Math.round(Math.abs(safeNumber(amount)));
  return new Intl.NumberFormat("es-MX").format(rounded);
};

export const formatPnlValue = (amount?: number) => {
  if (amount === undefined || !Number.isFinite(amount)) return "-";
  if (amount < 0) return `(${formatNumber(amount)})`;
  return formatNumber(amount);
};

export const formatPercent = (value?: number) => {
  return formatPercentage((value ?? 0) * 100);
};

export const formatCurrencyWithCode = (amount: number, currency: string) => {
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safeNumber(amount));
};

export const parseIncomeDate = (value?: string) => {
  if (!value) return null;
  const trimmed = value.trim();
  const isoMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const dayFirstMatch = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  const parts = isoMatch
    ? { year: Number(isoMatch[1]), month: Number(isoMatch[2]), day: Number(isoMatch[3]) }
    : dayFirstMatch
      ? {
          year: Number(dayFirstMatch[3]),
          month: Number(dayFirstMatch[2]),
          day: Number(dayFirstMatch[1]),
        }
      : null;

  if (!parts) {
    const parsed = new Date(trimmed);
    return Number.isFinite(parsed.getTime()) ? parsed : null;
  }

  const parsed = new Date(parts.year, parts.month - 1, parts.day);
  return parsed.getFullYear() === parts.year &&
    parsed.getMonth() === parts.month - 1 &&
    parsed.getDate() === parts.day
    ? parsed
    : null;
};

export const formatWholePercent = (value?: number) => {
  if (value === undefined || !Number.isFinite(value)) return "0%";
  return `${Math.round(value * 100)}%`;
};

export const formatMultiplier = (value?: number) => {
  if (value === undefined || !Number.isFinite(value) || value === 0) return "-";
  return `${value.toFixed(2)}x`;
};

export const formatRunway = (value?: number) => {
  if (value === undefined || !Number.isFinite(value) || value <= 0) return "-";
  return `${value.toFixed(1)} sem`;
};

export const buildMonths = (year: number, cutoffMonth: number): PnlMonth[] => {
  const safeCutoffMonth = Math.min(Math.max(Math.trunc(cutoffMonth), 1), 12);
  return MONTH_LABELS.slice(0, safeCutoffMonth).map((month, index) => ({
    key: `${year}-${index + 1}`,
    label: `${month} ${year}`,
  }));
};

export const buildPeriodLabel = (year: number, cutoffMonth: number) => {
  const monthLabel = MONTH_LABELS[Math.min(Math.max(cutoffMonth, 1), 12) - 1];
  return `Ene-${monthLabel} ${year}`;
};

export const parsePositiveNumber = (value: string, fallback: number) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
};

export const isValidTaxRate = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;

export function readTaxSettings(key = TAX_SETTINGS_STORAGE_KEY): TaxSettings {
  try {
    const stored = JSON.parse(
      window.localStorage.getItem(key) ?? "null",
    ) as Partial<TaxSettings> | null;
    return {
      isr: isValidTaxRate(stored?.isr) ? stored.isr : DEFAULT_TAX_SETTINGS.isr,
      ptu: isValidTaxRate(stored?.ptu) ? stored.ptu : DEFAULT_TAX_SETTINGS.ptu,
    };
  } catch {
    return DEFAULT_TAX_SETTINGS;
  }
}

export const buildMonthlyRows = (
  months: PnlMonth[],
  pnlSummary?: PnlSummary,
  taxSettings: TaxSettings = DEFAULT_TAX_SETTINGS,
): PnlRow[] => {
  const monthlyMovements = pnlSummary?.monthlyOgcMovements || {};
  const sourceGroups = pnlSummary?.structureGroups?.length
    ? pnlSummary.structureGroups
    : DEFAULT_STRUCTURE_GROUPS;
  const structureGroups = sourceGroups.some((group) => group.key === "indirectos_reales")
    ? sourceGroups
    : [DEFAULT_STRUCTURE_GROUPS[0], ...sourceGroups];

  const monthlyHonorarios = months.map((month) =>
    safeNumber(monthlyMovements[month.key]?.honorarios),
  );
  const monthlyIndirectos = months.map((month) =>
    safeNumber(monthlyMovements[month.key]?.indirectos),
  );
  const monthlyIngresos = monthlyHonorarios.map(
    (value, index) => value + monthlyIndirectos[index],
  );

  const legacyIndirectosCosts = months.map((month) =>
    safeNumber(monthlyMovements[month.key]?.indirectosLegacyCosto),
  );
  const costRows = structureGroups.map((group) =>
    months.map((month, index) => {
      const movementAmount = safeNumber(
        monthlyMovements[month.key]?.structureBreakdown?.[group.key],
      );
      return -Math.abs(
        movementAmount + (group.key === "indirectos_reales" ? legacyIndirectosCosts[index] : 0),
      );
    }),
  );
  const monthlyEstructura = months.map((_, index) =>
    costRows.reduce((sum, row) => sum + safeNumber(row[index]), 0),
  );
  const indirectosBalances = monthlyIndirectos.map(
    (amount, i) =>
      amount -
      legacyIndirectosCosts[i] -
      safeNumber(monthlyMovements[months[i].key]?.structureBreakdown?.indirectos_reales),
  );
  const ebitdaValues = monthlyIngresos.map(
    (value, index) => value + monthlyEstructura[index],
  );
  const isrValues = ebitdaValues.map(
    (value) => -Math.max(value, 0) * (taxSettings.isr / 100),
  );
  const ptuValues = ebitdaValues.map(
    (value) => -Math.max(value, 0) * (taxSettings.ptu / 100),
  );
  const sirocValues = months.map(
    (month) => -Math.abs(safeNumber(monthlyMovements[month.key]?.informativeBreakdown?.siroc)),
  );
  const ivaRetencionesValues = months.map(
    (month) =>
      -Math.abs(safeNumber(monthlyMovements[month.key]?.informativeBreakdown?.ivaRetenciones)),
  );
  const netValues = ebitdaValues.map(
    (value, index) => value + isrValues[index] + ptuValues[index],
  );
  const ebitdaPercentages = ebitdaValues.map((value, index) =>
    safeDivide(value, monthlyIngresos[index]),
  );
  const netPercentages = netValues.map((value, index) =>
    safeDivide(value, monthlyIngresos[index]),
  );
  const totalIngresos = monthlyIngresos.reduce((sum, amount) => sum + amount, 0);

  return [
    { label: "INGRESOS OGC", type: "section" },
    { label: "HONORARIOS", type: "line", values: monthlyHonorarios },
    { label: "INDIRECTOS COBRADOS", type: "line", values: monthlyIndirectos },
    { label: "TOTAL INGRESOS", type: "subtotal", values: monthlyIngresos },
    { label: "COSTO ESTRUCTURA", type: "section" },
    ...structureGroups.map((group, index) => ({
      label: getStructureGroupLabel(group),
      type: "line" as const,
      values: costRows[index],
    })),
    { label: "TOTAL ESTRUCTURA", type: "subtotal", values: monthlyEstructura },
    { label: "SALDO DE INDIRECTOS", type: "subtotal", values: indirectosBalances },
    {
      label: "EBITDA",
      type: "metric",
      values: ebitdaValues,
      percentages: ebitdaPercentages,
      totalPercentage: safeDivide(
        ebitdaValues.reduce((sum, amount) => sum + amount, 0),
        totalIngresos,
      ),
    },
    { label: "IMPUESTOS SOBRE RESULTADO", type: "section" },
    { label: "ISR CORPORATIVO", type: "line", values: isrValues },
    { label: "PTU", type: "line", values: ptuValues },
    {
      label: "UTILIDAD NETA",
      type: "metric",
      values: netValues,
      percentages: netPercentages,
      totalPercentage: safeDivide(
        netValues.reduce((sum, amount) => sum + amount, 0),
        totalIngresos,
      ),
    },
    { label: "INFORMATIVO", type: "section" },
    { label: "CARGA SOCIAL OBRA (SIROC - RECUPERABLE)", type: "line", values: sirocValues },
    { label: "FLUJO FISCAL (IVA + RETENCIONES)", type: "line", values: ivaRetencionesValues },
  ];
};

export const hasMonthlyMovement = (movement?: PnlMonthlyMovement) => {
  if (!movement) return false;
  const structureTotal = Object.values(movement.structureBreakdown || {}).reduce(
    (sum, amount) => sum + safeNumber(amount),
    0,
  );
  const informativeTotal = Object.values(movement.informativeBreakdown || {}).reduce(
    (sum, amount) => sum + safeNumber(amount),
    0,
  );
  return (
    safeNumber(movement.honorarios) > 0 ||
    safeNumber(movement.indirectos) > 0 ||
    structureTotal > 0 ||
    informativeTotal > 0
  );
};

export const buildMonthlyDataNote = (months: PnlMonth[], pnlSummary?: PnlSummary) => {
  if (!pnlSummary) return undefined;

  const monthlyMovements = pnlSummary.monthlyOgcMovements || {};
  const monthsWithMovements = months.filter((month) =>
    hasMonthlyMovement(monthlyMovements[month.key]),
  ).length;
  const hasPeriodActivity =
    safeNumber(pnlSummary.totals.ingresosOgc) > 0 ||
    safeNumber(pnlSummary.totals.costosEstructuraOgc) > 0;

  if (hasPeriodActivity && monthsWithMovements < months.length) {
    return `Honorarios e indirectos calculados con las reglas de cada obra sobre pagos elegibles del periodo seleccionado. Indirectos agrupa los conceptos propios de Indirectos, General Conditions y Viáticos. Los viáticos dentro de otras partidas permanecen como costos de esas partidas. Costos reales de indirectos reúne los gastos OGC asignados a obras y los indirectos históricos de transacciones. Los informativos muestran movimientos cargados, sin afectar la utilidad. ${monthsWithMovements}/${months.length} meses tienen movimientos fechados; sin prorrateo lineal.`;
  }

  return "Los conceptos configurados usan los pagos Pagado del periodo seleccionado. Sus porcentajes se calculan con el monto original del concepto dividido entre el presupuesto aprobado total menos el aprobado de sus partidas excluidas, y se actualizan al cambiar ese presupuesto. Las exclusiones ajustan la base presupuestal del porcentaje. Indirectos agrupa los conceptos propios de Indirectos, General Conditions y Viáticos. Los viáticos dentro de otras partidas permanecen como costos de esas partidas. Costos reales de indirectos reúne los gastos OGC asignados a obras y los indirectos históricos de transacciones. Los informativos muestran movimientos cargados, sin afectar la utilidad. Cada importe se presenta en su fecha, sin prorrateo lineal.";
};

export const buildStructureRows = (totals: AnnualPnlTotals) => {
  const rows = totals.structureBreakdown.map((row) => ({
    ...row,
    amount:
      row.amount +
      (row.key === "indirectos_reales" ? safeNumber(totals.indirectosLegacyCosto) : 0),
  }));
  if (!rows.some((row) => row.key === "indirectos_reales")) {
    rows.unshift({
      key: "indirectos_reales",
      label: "COSTOS REALES DE INDIRECTOS",
      amount: safeNumber(totals.indirectosLegacyCosto),
    });
  }
  return rows.map((row) => ({
    ...row,
    percent: safeDivide(row.amount, totals.costosEstructuraMasIndirectos),
  }));
};

export const createLedgerDraft = (movement: OgcLedgerMovement): LedgerDraft => ({
  tipo: movement.tipo,
  categoria: movement.categoria,
  monto: String(movement.monto || ""),
  fecha: toDateInputValue(movement.fecha),
  proyecto: movement.proyecto || "empresa",
  descripcion: movement.descripcion || "",
  moneda: movement.moneda || "MXN",
  tipo_cambio: movement.tipo_cambio ? String(movement.tipo_cambio) : "",
});
