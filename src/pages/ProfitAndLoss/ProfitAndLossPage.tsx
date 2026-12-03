import { useBackgroundReady } from "@/hooks/use-background-ready";
import { Table } from "@/components/ui/table";
import { ResponsiveCurrency } from "@/components/ui/responsive-currency";
import { useId, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { Id } from "../../../convex/_generated/dataModel";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { OgcMovementsUploadModal } from "@/components/modals/ogc-movements-upload-modal";
import { OgcInvoiceEvidenceDialog } from "@/components/modals/ogc-invoice-evidence-dialog";
import type { OgcInvoiceProof } from "@/lib/ogcInvoiceEvidence";
import { getOgcTypeLabel, isDispHonorarios, normalizeOgcClassification } from "../../../convex/ogcClassificationRules";
import { cn, formatPercentage } from "@/lib/utils";
import { Ban, CalendarDays, Check, Copy, Info, MoreHorizontal, Pencil, Percent, RefreshCcw, Save, ScrollText, Settings2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import {
  ALL_PROJECT_LOCATIONS,
  DEFAULT_PROJECT_LOCATIONS,
  NO_PROJECT_LOCATION,
  NO_PROJECT_LOCATION_LABEL,
  matchesProjectLocation,
} from "@/lib/project-locations";
import styles from "./monthly-pnl-table.module.css";

type PnlTab = "pnl" | "wip" | "profitability";
type PnlRowType = "section" | "line" | "subtotal" | "metric";

type PnlMonth = {
  key: string;
  label: string;
};

type PnlRow = {
  label: string;
  type: PnlRowType;
  values?: number[];
  percentages?: number[];
  totalPercentage?: number;
};

type CollectedIncomeRecord = {
  id: string;
  source: "ingresos" | "ogc";
  fecha: string;
  descripcion?: string;
  montoOriginal: number;
  moneda: string;
  tipoCambio: number;
  montoMxn: number;
  agregadoPor?: string;
  includedInCutoff: boolean;
};

type IncomeHistoryScope = "cutoff" | "all";

type ProfitabilityProject = {
  id: string;
  nombre: string;
  status?: string;
  honorarios: number;
  indirectos: number;
  indirectosLegacyCosto?: number;
  costosRealesIndirectos?: number;
  saldoIndirectos?: number;
  ingresosOgc: number;
  costosOgc: number;
  costosEstructuraOgc: number;
  costosEstructuraMasIndirectos: number;
  margen: number;
  margenPercent: number;
  ebitda: number;
  ebitdaMargin: number;
  wip: {
    presupuesto: number;
    costoReal: number;
    avance: number;
    valorGanado: number;
    restante: number;
    eac: number;
    varianza: number;
    cpi: number;
    pagado: number;
    ingresosBreakdown: CollectedIncomeRecord[];
    saldo: number;
    runway: number;
    averageMonthlyExpense: number;
  };
};

type ProfitabilityStructureRow = {
  key: string;
  label: string;
  amount: number;
};

type PnlMonthlyMovement = {
  honorarios: number;
  indirectos: number;
  indirectosLegacyCosto?: number;
  costosRealesIndirectos?: number;
  saldoIndirectos?: number;
  costosDirectosObra?: number;
  structureBreakdown: Record<string, number>;
  informativeBreakdown?: { siroc: number; ivaRetenciones: number };
};

type DesarrolloOption = {
  _id: Id<"desarrollos">;
  nombre: string;
  ubicacion?: string;
};

type OgcLedgerMovement = {
  _id: Id<"ogc_movimientos">;
  tipo: string;
  categoria: string;
  monto: number;
  fecha: string;
  descripcion?: string;
  moneda: string;
  tipo_cambio?: number;
  proyecto?: Id<"desarrollos">;
  status?: string;
  duplicate_key?: string;
  reconciled?: boolean;
  reconciliation_reference?: string;
  reconciliation_note?: string;
  void_reason?: string;
  created_by_name: string;
  created_at: number;
  updated_by_name?: string;
  updated_at?: number;
  archivo_origen?: string;
  fila_origen?: number;
  factura_referencia?: string;
  factura_comprobante?: OgcInvoiceProof;
  importacion?: {
    _id: Id<"ogc_movimientos_importaciones">;
    nombre: string;
    type: string;
    size: number;
    imported_at: number;
    imported_by_name: string;
    url: string | null;
  };
};

type LedgerDraft = {
  tipo: string;
  categoria: string;
  monto: string;
  fecha: string;
  proyecto: string;
  descripcion: string;
  moneda: string;
  tipo_cambio: string;
};

type LedgerAction = "void" | "duplicate" | "reconcile";

type TaxSettings = {
  isr: number;
  ptu: number;
};

type PnlQueryParams = {
  periodYear: number;
  cutoffMonth: number;
  usdToMxn: number;
  eurToMxn: number;
  locationKey?: string;
};

type ProfitabilitySummary = {
  projects: ProfitabilityProject[];
  unassignedOgc?: {
    ingresosOgc: number;
    costosOgc: number;
    margen: number;
  };
  totals: {
    honorarios: number;
    indirectos: number;
    indirectosLegacyCosto?: number;
    costosRealesIndirectos?: number;
    saldoIndirectos?: number;
    ingresosOgc: number;
    costosOgc: number;
    costosEstructuraOgc: number;
    costosEstructuraMasIndirectos: number;
    margen: number;
    margenPercent: number;
    ebitda: number;
    ebitdaMargin: number;
    currentMonthMargen: number;
    currentMonthMargenPercent: number;
    currentMonthIngresos?: number;
    currentMonthCostos?: number;
    activeProjects: number;
    structureBreakdown: ProfitabilityStructureRow[];
    hasOgcIncomeMovements?: boolean;
    hasOgcStructureMovements?: boolean;
    wip: {
      presupuesto: number;
      costoReal: number;
      pagado: number;
      saldo: number;
      ejecutadoPercent: number;
      backlogPendiente: number;
    };
  };
  period?: {
    year: number;
    cutoffMonth: number;
    currentMonthKey: string;
  };
};

type PnlSummary = {
  totals: {
    honorarios: number;
    indirectos: number;
    indirectosLegacyCosto?: number;
    costosRealesIndirectos?: number;
    saldoIndirectos?: number;
    ingresosOgc: number;
    costosEstructuraOgc: number;
    costosEstructuraMasIndirectos: number;
    ebitda: number;
    estructuraPercent: number;
    ebitdaMargin: number;
    activeProjects: number;
    structureBreakdown: ProfitabilityStructureRow[];
    hasOgcIncomeMovements?: boolean;
    hasOgcStructureMovements?: boolean;
  };
  monthlyOgcMovements?: Record<string, PnlMonthlyMovement>;
  structureGroups?: Array<{ key: string; label: string }>;
  period?: {
    year: number;
    cutoffMonth: number;
    currentMonthKey: string;
  };
  currency?: {
    display: string;
    rates: {
      USD: number;
      EUR: number;
    };
  };
};

type AnnualPnlTotals = Pick<
  PnlSummary["totals"],
  | "honorarios"
  | "indirectos"
  | "indirectosLegacyCosto"
  | "ingresosOgc"
  | "costosEstructuraOgc"
  | "costosEstructuraMasIndirectos"
  | "costosRealesIndirectos"
  | "saldoIndirectos"
  | "ebitda"
  | "ebitdaMargin"
  | "structureBreakdown"
>;

const PNL_TABS: Array<{ id: PnlTab; label: string }> = [
  { id: "pnl", label: "P&L Mensual" },
  { id: "wip", label: "Work in progress" },
  { id: "profitability", label: "Project profitability" },
];

const MONTH_LABELS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const DEFAULT_TAX_SETTINGS: TaxSettings = {
  isr: 4,
  ptu: 1,
};
const TAX_SETTINGS_STORAGE_KEY = "ogc:pnl:tax-settings";
const DEFAULT_USD_TO_MXN = 17;
const DEFAULT_EUR_TO_MXN = 18.5;
const DETAIL_TEXT_CLASS = "text-disabled-foreground";
const SOFT_HIGHLIGHT_CLASS = "bg-[#FBFAF2]";
const STRONG_HIGHLIGHT_CLASS = "bg-[#F7F5E6]";
const OTHER_STRUCTURE_LABEL = "OTROS (SERVICIOS, OPERACIÓN OFICINA, COMISIONES)";
const DEFAULT_STRUCTURE_GROUPS = [
  { key: "indirectos_reales", label: "COSTOS REALES DE INDIRECTOS" },
  { key: "nomina", label: "NOMINA" },
  { key: "cargas_sociales", label: "CARGAS SOCIALES ADMN (IMSS, ISN, INFONAVIT)" },
  { key: "transporte", label: "TRANSPORTE" },
  { key: "renta", label: "RENTA" },
  { key: "otros", label: OTHER_STRUCTURE_LABEL },
];
const getStructureGroupLabel = (group: { key: string; label: string }) =>
  group.key === "otros" ? OTHER_STRUCTURE_LABEL : group.label;
const LEDGER_TYPES = ["ingreso", "costo_estructura", "informativo"];
const LEDGER_CATEGORIES = [
  "HONORARIOS",
  "INDIRECTOS",
  "NOMINA",
  "CARGAS SOCIALES ADMN (IMSS, ISN, INFONAVIT)",
  "TRANSPORTE",
  "RENTA",
  "OTROS",
  "CARGA SOCIAL OBRA (SIROC-RECUPERABLE)",
  "FLUJO FISCAL (IVA + RETENCIONES)",
];

const safeNumber = (value: unknown) => {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
};

const safeDivide = (value: number, total: number) => {
  if (!Number.isFinite(value) || !Number.isFinite(total) || total === 0) return 0;
  return value / total;
};

const parseLedgerNumber = (value: string, fallback = 0) => {
  const parsed = Number(String(value || "").replace(",", "."));
  return Number.isFinite(parsed) ? parsed : fallback;
};

const toDateInputValue = (value?: string) => {
  if (!value) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const match = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return "";
  return `${match[3]}-${match[2]}-${match[1]}`;
};

const formatLedgerTimestamp = (value?: number) => {
  if (!value) return "-";
  return new Intl.DateTimeFormat("es-MX", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
};

const getLedgerStatusLabel = (movement: Pick<OgcLedgerMovement, "status" | "reconciled">) => {
  if (movement.status === "anulado") return "Anulado";
  if (movement.status === "duplicado") return "Duplicado";
  return movement.reconciled ? "Conciliado" : "Activo";
};

const formatNumber = (amount: number) => {
  const rounded = Math.round(Math.abs(safeNumber(amount)));
  return new Intl.NumberFormat("es-MX").format(rounded);
};

const formatPnlValue = (amount?: number) => {
  if (amount === undefined || !Number.isFinite(amount)) return "-";
  if (amount < 0) return `(${formatNumber(amount)})`;
  return formatNumber(amount);
};

const formatPercent = (value?: number) => {
  return formatPercentage((value ?? 0) * 100);
};

const formatMetricCurrency = (amount: number) => {
  const absolute = Math.abs(safeNumber(amount));
  const sign = amount < 0 ? "-" : "";
  const compact = absolute >= 1_000_000
    ? `${sign}$${(absolute / 1_000_000).toFixed(1)}M`
    : absolute >= 1_000
      ? `${sign}$${(absolute / 1_000).toFixed(1)}k`
      : `${sign}$${formatNumber(absolute)}`;
  return <ResponsiveCurrency amount={safeNumber(amount)} compact={compact} />;
};

const formatTableCurrency = (amount?: number) => {
  if (amount === undefined || !Number.isFinite(amount)) return "-";
  return formatMetricCurrency(amount);
};

const formatCurrencyWithCode = (amount: number, currency: string) => {
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safeNumber(amount));
};

const parseIncomeDate = (value?: string) => {
  if (!value) return null;
  const trimmed = value.trim();
  const isoMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const dayFirstMatch = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  const parts = isoMatch
    ? { year: Number(isoMatch[1]), month: Number(isoMatch[2]), day: Number(isoMatch[3]) }
    : dayFirstMatch
      ? { year: Number(dayFirstMatch[3]), month: Number(dayFirstMatch[2]), day: Number(dayFirstMatch[1]) }
      : null;

  if (!parts) {
    const parsed = new Date(trimmed);
    return Number.isFinite(parsed.getTime()) ? parsed : null;
  }

  const parsed = new Date(parts.year, parts.month - 1, parts.day);
  return parsed.getFullYear() === parts.year && parsed.getMonth() === parts.month - 1 && parsed.getDate() === parts.day
    ? parsed
    : null;
};

const formatAccountingCurrency = (amount?: number) => {
  if (amount === undefined || !Number.isFinite(amount)) return "-";
  if (amount < 0) return <>({formatMetricCurrency(Math.abs(amount))})</>;
  return formatMetricCurrency(amount);
};

const formatWholePercent = (value?: number) => {
  if (value === undefined || !Number.isFinite(value)) return "0%";
  return `${Math.round(value * 100)}%`;
};

const formatMultiplier = (value?: number) => {
  if (value === undefined || !Number.isFinite(value) || value === 0) return "-";
  return `${value.toFixed(2)}x`;
};

const formatRunway = (value?: number) => {
  if (value === undefined || !Number.isFinite(value) || value <= 0) return "-";
  return `${value.toFixed(1)} sem`;
};

const buildMonths = (year: number, cutoffMonth: number): PnlMonth[] => {
  const safeCutoffMonth = Math.min(Math.max(Math.trunc(cutoffMonth), 1), 12);
  return MONTH_LABELS.slice(0, safeCutoffMonth).map((month, index) => ({
    key: `${year}-${index + 1}`,
    label: `${month} ${year}`,
  }));
};

const buildPeriodLabel = (year: number, cutoffMonth: number) => {
  const monthLabel = MONTH_LABELS[Math.min(Math.max(cutoffMonth, 1), 12) - 1];
  return `Ene-${monthLabel} ${year}`;
};

const parsePositiveNumber = (value: string, fallback: number) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
};

const isValidTaxRate = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;

function readTaxSettings(): TaxSettings {
  try {
    const stored = JSON.parse(window.localStorage.getItem(TAX_SETTINGS_STORAGE_KEY) ?? "null") as Partial<TaxSettings> | null;
    return {
      isr: isValidTaxRate(stored?.isr) ? stored.isr : DEFAULT_TAX_SETTINGS.isr,
      ptu: isValidTaxRate(stored?.ptu) ? stored.ptu : DEFAULT_TAX_SETTINGS.ptu,
    };
  } catch {
    return DEFAULT_TAX_SETTINGS;
  }
}

const buildMonthlyRows = (
  months: PnlMonth[],
  pnlSummary?: PnlSummary,
  taxSettings: TaxSettings = DEFAULT_TAX_SETTINGS
): PnlRow[] => {
  const monthlyMovements = pnlSummary?.monthlyOgcMovements || {};
  const sourceGroups = pnlSummary?.structureGroups?.length ? pnlSummary.structureGroups : DEFAULT_STRUCTURE_GROUPS;
  const structureGroups = sourceGroups.some(group => group.key === "indirectos_reales")
    ? sourceGroups
    : [DEFAULT_STRUCTURE_GROUPS[0], ...sourceGroups];

  const monthlyHonorarios = months.map((month) => {
    return safeNumber(monthlyMovements[month.key]?.honorarios);
  });
  const monthlyIndirectos = months.map((month) => {
    return safeNumber(monthlyMovements[month.key]?.indirectos);
  });
  const monthlyIngresos = monthlyHonorarios.map((value, index) => value + monthlyIndirectos[index]);

  const legacyIndirectosCosts = months.map(month => safeNumber(monthlyMovements[month.key]?.indirectosLegacyCosto));
  const costRows = structureGroups.map((group) => {
    return months.map((month, index) => {
      const movementAmount = safeNumber(monthlyMovements[month.key]?.structureBreakdown?.[group.key]);
      return -Math.abs(movementAmount + (group.key === "indirectos_reales" ? legacyIndirectosCosts[index] : 0));
    });
  });
  const monthlyEstructura = months.map((_, index) => costRows.reduce((sum, row) => sum + safeNumber(row[index]), 0));
  const indirectosBalances = monthlyIndirectos.map((amount, i) => amount - legacyIndirectosCosts[i] - safeNumber(monthlyMovements[months[i].key]?.structureBreakdown?.indirectos_reales));
  const ebitdaValues = monthlyIngresos.map((value, index) => value + monthlyEstructura[index]);
  const isrValues = ebitdaValues.map((value) => -Math.max(value, 0) * (taxSettings.isr / 100));
  const ptuValues = ebitdaValues.map((value) => -Math.max(value, 0) * (taxSettings.ptu / 100));
  const sirocValues = months.map(month => -Math.abs(safeNumber(monthlyMovements[month.key]?.informativeBreakdown?.siroc)));
  const ivaRetencionesValues = months.map(month => -Math.abs(safeNumber(monthlyMovements[month.key]?.informativeBreakdown?.ivaRetenciones)));
  const netValues = ebitdaValues.map((value, index) => value + isrValues[index] + ptuValues[index]);
  const ebitdaPercentages = ebitdaValues.map((value, index) => safeDivide(value, monthlyIngresos[index]));
  const netPercentages = netValues.map((value, index) => safeDivide(value, monthlyIngresos[index]));
  const totalIngresos = monthlyIngresos.reduce((sum, amount) => sum + amount, 0);

  return [
    { label: "INGRESOS OGC", type: "section" },
    { label: "HONORARIOS", type: "line", values: monthlyHonorarios },
    { label: "INDIRECTOS COBRADOS", type: "line", values: monthlyIndirectos },
    { label: "TOTAL INGRESOS", type: "subtotal", values: monthlyIngresos },
    { label: "COSTO ESTRUCTURA", type: "section" },
    ...structureGroups.map((group, index) => ({ label: getStructureGroupLabel(group), type: "line" as const, values: costRows[index] })),
    { label: "TOTAL ESTRUCTURA", type: "subtotal", values: monthlyEstructura },
    { label: "SALDO DE INDIRECTOS", type: "subtotal", values: indirectosBalances },
    { label: "EBITDA", type: "metric", values: ebitdaValues, percentages: ebitdaPercentages,
      totalPercentage: safeDivide(ebitdaValues.reduce((sum, amount) => sum + amount, 0), totalIngresos) },
    { label: "IMPUESTOS SOBRE RESULTADO", type: "section" },
    { label: "ISR CORPORATIVO", type: "line", values: isrValues },
    { label: "PTU", type: "line", values: ptuValues },
    { label: "UTILIDAD NETA", type: "metric", values: netValues, percentages: netPercentages,
      totalPercentage: safeDivide(netValues.reduce((sum, amount) => sum + amount, 0), totalIngresos) },
    { label: "INFORMATIVO", type: "section" },
    { label: "CARGA SOCIAL OBRA (SIROC - RECUPERABLE)", type: "line", values: sirocValues },
    { label: "FLUJO FISCAL (IVA + RETENCIONES)", type: "line", values: ivaRetencionesValues },
  ];
};

const hasMonthlyMovement = (movement?: PnlMonthlyMovement) => {
  if (!movement) return false;
  const structureTotal = Object.values(movement.structureBreakdown || {}).reduce((sum, amount) => sum + safeNumber(amount), 0);
  const informativeTotal = Object.values(movement.informativeBreakdown || {}).reduce((sum, amount) => sum + safeNumber(amount), 0);
  return safeNumber(movement.honorarios) > 0 || safeNumber(movement.indirectos) > 0 || structureTotal > 0 || informativeTotal > 0;
};

const buildMonthlyDataNote = (months: PnlMonth[], pnlSummary?: PnlSummary) => {
  if (!pnlSummary) return undefined;

  const monthlyMovements = pnlSummary.monthlyOgcMovements || {};
  const monthsWithMovements = months.filter((month) => hasMonthlyMovement(monthlyMovements[month.key])).length;
  const hasPeriodActivity =
    safeNumber(pnlSummary.totals.ingresosOgc) > 0 || safeNumber(pnlSummary.totals.costosEstructuraOgc) > 0;

  if (hasPeriodActivity && monthsWithMovements < months.length) {
    return `Honorarios e indirectos calculados con las reglas de cada obra sobre pagos elegibles del periodo seleccionado. Indirectos agrupa los conceptos propios de Indirectos, General Conditions y Viáticos. Los viáticos dentro de otras partidas permanecen como costos de esas partidas. Costos reales de indirectos reúne los gastos OGC asignados a obras y los indirectos históricos de transacciones. Los informativos muestran movimientos cargados, sin afectar la utilidad. ${monthsWithMovements}/${months.length} meses tienen movimientos fechados; sin prorrateo lineal.`;
  }

  return "Los conceptos configurados usan los pagos Pagado del periodo seleccionado. Sus porcentajes se calculan con el monto original del concepto dividido entre el presupuesto aprobado total menos el aprobado de sus partidas excluidas, y se actualizan al cambiar ese presupuesto. Las exclusiones ajustan la base presupuestal del porcentaje. Indirectos agrupa los conceptos propios de Indirectos, General Conditions y Viáticos. Los viáticos dentro de otras partidas permanecen como costos de esas partidas. Costos reales de indirectos reúne los gastos OGC asignados a obras y los indirectos históricos de transacciones. Los informativos muestran movimientos cargados, sin afectar la utilidad. Cada importe se presenta en su fecha, sin prorrateo lineal.";
};

function MonthlyPnlTable({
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
  const rowsWithTotals = rows.map(row => ({
    ...row,
    total: row.values?.reduce((sum, value) => sum + safeNumber(value), 0),
  }));
  return (
    <div className={cn("min-w-0 space-y-6", styles.report)}>
      <div className="flex flex-col items-start gap-2 md:flex-row md:items-center md:justify-between">
        <div className="flex shrink-0 items-center gap-2">
          <h2 className="text-left text-lg text-foreground md:whitespace-nowrap">ESTADO DE RESULTADOS</h2>
          {dataQualityNote && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button type="button" variant="ghost" size="icon" className="size-8 shrink-0 text-muted-foreground" aria-label="Ver explicación del cálculo">
                  <Info className="size-4" aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" align="start" className="w-[calc(100vw-2rem)] max-w-sm text-left leading-relaxed">
                {dataQualityNote}
              </TooltipContent>
            </Tooltip>
          )}
        </div>
        <p className="text-left text-sm text-disabled-foreground md:text-right">Movimientos reales acumulados {periodLabel}</p>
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
            <Select value={showMobileTotal ? "total" : months[mobileMonthIndex]?.key} onValueChange={setMobileMonthKey}>
              <SelectTrigger id="mobile-pnl-month" className="h-11 max-w-xs"><SelectValue placeholder="Seleccionar periodo" /></SelectTrigger>
              <SelectContent>
                {months.map((month) => <SelectItem key={month.key} value={month.key}>{month.label}</SelectItem>)}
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
              <th scope="col" className={cn("sticky left-0 z-20 w-[340px] border-r border-border bg-card px-8 py-4 font-normal", styles.concept)}>Concepto</th>
              {months.map((month) => (
                <th key={month.key} className="px-8 py-4 text-center font-normal">
                  {month.label}
                </th>
              ))}
              <th scope="col" className="border-l border-border bg-card px-8 py-4 text-center font-medium">Total</th>
            </tr>
          </thead>
          <tbody>
            {rowsWithTotals.map((row, rowIndex) => {
              const isSection = row.type === "section";
              const isSubtotal = row.type === "subtotal";
              const isMetric = row.type === "metric";
              const isDetail = row.type === "line";

              return (
                <tr
                  key={`${row.label}-${rowIndex}`}
                  className={cn(
                    "border-b border-border",
                    isSubtotal || isMetric ? "bg-[#FBFAF2]" : "bg-card"
                  )}
                >
                  <td
                    className={cn(
                      "sticky left-0 z-10 whitespace-nowrap border-r border-border px-8 py-6 align-middle text-base",
                      styles.concept,
                      isSubtotal || isMetric ? "bg-[#FBFAF2]" : "bg-card",
                      isSection ? "text-foreground" : "text-disabled-foreground",
                      isSubtotal || isMetric ? "text-foreground" : ""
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
                          isIntersection ? "bg-[#F7F5E6]" : isHighlighted ? "bg-[#FBFAF2]" : "",
                          isSection ? "text-disabled-foreground" : isDetail ? "text-disabled-foreground" : "text-foreground"
                        )}
                      >
                        {!isSection && (
                          <div className="flex flex-col gap-1">
                            <span className={isMetric && safeNumber(value) >= 0 ? "text-[#1A5D21]" : ""}>
                              {formatPnlValue(value)}
                            </span>
                            {isMetric && (
                              <span className="text-sm text-muted-foreground">{formatPercent(percentage)}</span>
                            )}
                          </div>
                        )}
                      </td>
                    );
                  })}
                  <td className={cn(
                    "border-l border-border bg-card px-8 py-6 text-center align-middle text-base font-medium",
                    isSection || isDetail ? "text-disabled-foreground" : "text-foreground"
                  )}>
                    {!isSection && (
                      <div className="flex flex-col gap-1">
                        <span className={isMetric && safeNumber(row.total) >= 0 ? "text-[#1A5D21]" : ""}>
                          {formatPnlValue(row.total)}
                        </span>
                        {isMetric && <span className="text-sm text-muted-foreground">{formatPercent(row.totalPercentage)}</span>}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className={cn("space-y-4", styles.compactControls, showComparison && "hidden")}>
        {rowsWithTotals.map((row, index) => row.type === "section" ? <h3 key={`${row.label}-${index}`} className="pt-4 font-medium">{row.label}</h3> : (
          <article key={`${row.label}-${index}`} className={cn("min-w-0 border border-border p-4", showMobileTotal ? "bg-card" : (row.type === "subtotal" || row.type === "metric") && SOFT_HIGHLIGHT_CLASS)}>
            <h3 className="break-words text-sm text-muted-foreground">{row.label}</h3>
            <p className="mt-2 break-words text-xl tabular-nums">{formatPnlValue(showMobileTotal ? row.total : row.values?.[mobileMonthIndex])}</p>
            {row.type === "metric" && <p className="mt-1 text-sm">{formatPercent(showMobileTotal ? row.totalPercentage : row.percentages?.[mobileMonthIndex])}</p>}
            <details className="mt-3 border-t border-border pt-2">
              <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">Ver detalle completo</summary>
              <dl className="space-y-3">
                {months.map((month, monthIndex) => <div key={month.key} className="flex flex-wrap justify-between gap-2 text-sm"><dt>{month.label}</dt><dd className="tabular-nums">{formatPnlValue(row.values?.[monthIndex])}{row.type === "metric" && ` · ${formatPercent(row.percentages?.[monthIndex])}`}</dd></div>)}
                <div className="flex flex-wrap justify-between gap-2 border-t border-border bg-card pt-3 text-sm font-medium"><dt>Total del periodo</dt><dd className="tabular-nums">{formatPnlValue(row.total)}{row.type === "metric" && ` · ${formatPercent(row.totalPercentage)}`}</dd></div>
              </dl>
            </details>
          </article>
        ))}
      </div>
    </div>
  );
}

function PnlMetricsGrid({ children, columns = 4 }: { children: ReactNode; columns?: 3 | 4 }) {
  return (
    <div className={cn(
      "grid w-full min-w-0 grid-cols-1 gap-6 py-4 sm:grid-cols-2 sm:py-6",
      columns === 3 ? "lg:grid-cols-3 lg:gap-x-8" : "xl:grid-cols-4 xl:gap-x-8"
    )}>
      {children}
    </div>
  );
}

function PnlMetricCard({
  label,
  value,
  badge,
  valueClassName,
}: {
  label: string;
  value: ReactNode;
  badge: string;
  valueClassName?: string;
}) {
  return (
    <div className="min-w-0 space-y-2 text-left">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className={cn("break-words text-3xl tabular-nums text-foreground lg:text-4xl", valueClassName)}>{value}</p>
      <Badge variant="secondary" className="text-[10px] font-normal py-1.5 leading-none text-muted-foreground rounded-xl border-border-strong">
        {badge}
      </Badge>
    </div>
  );
}

function WorkInProgressView({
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
  const activeProjects = summary.projects.filter((project) => project.status !== "Cancelado");
  const [selectedProject, setSelectedProject] = useState<ProfitabilityProject | null>(null);

  return (
    <>
      <PnlMetricsGrid>
        <PnlMetricCard
          label="Backlog total contratado"
          value={formatMetricCurrency(totals.wip.presupuesto)}
          badge={`${totals.activeProjects} obras activas`}
        />
        <PnlMetricCard
          label="Costo real acumulado"
          value={formatMetricCurrency(totals.wip.costoReal)}
          badge={`${(totals.wip.ejecutadoPercent * 100).toFixed(0)}% ejecutado`}
        />
        <PnlMetricCard
          label="Ingresos cobrados registrados"
          value={formatMetricCurrency(totals.wip.pagado)}
          badge="Ingresos y OGC a la fecha"
          valueClassName="text-[#1A5D21]"
        />
        <PnlMetricCard
          label="Backlog pendiente"
          value={formatMetricCurrency(totals.wip.backlogPendiente)}
          badge="Por facturar"
        />
      </PnlMetricsGrid>

      <div className="space-y-6 border-t border-border-strong pt-6 sm:pt-8">
        <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
          <h2 className="text-lg text-foreground">OBRAS ACTIVAS - ESTADO AL CORTE</h2>
          <div className="text-left md:text-right">
            <p className="text-sm text-disabled-foreground">Costo real - Saldo y runway de Tesorería</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Saldo = cobrado acumulado - costo real. Runway = saldo disponible al ritmo semanal del promedio histórico de egresos.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto border border-border bg-card">
          <Table mobileSummary={[0, 1, 2, 3]} className="w-full min-w-[1180px] border-collapse text-left">
            <thead>
              <tr className="border-b border-border text-sm text-muted-foreground">
                <th className="w-[240px] px-8 py-4 font-normal">Obra</th>
                <th className="px-8 py-4 text-center font-normal">Presupuesto</th>
                <th className="px-8 py-4 text-center font-normal">Costo real</th>
                <th className="px-8 py-4 text-center font-normal">EAC</th>
                <th className="px-8 py-4 text-center font-normal">Varianza</th>
                <th className="px-8 py-4 text-center font-normal">CPI</th>
                <th className="px-8 py-4 text-center font-normal">Cobrado registrado</th>
                <th className="px-8 py-4 text-center font-normal">Saldo</th>
                <th className="px-8 py-4 text-center font-normal">Runway</th>
              </tr>
            </thead>
            <tbody>
              {activeProjects.map((project) => (
                <tr
                  key={project.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`Ver desglose de ingresos de ${project.nombre}`}
                  onClick={() => setSelectedProject(project)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setSelectedProject(project);
                    }
                  }}
                  className="cursor-pointer border-b border-border bg-card transition-colors hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <td className="px-8 py-6 align-middle text-base text-foreground">
                    <span className="block max-w-[240px] truncate">{project.nombre}</span>
                  </td>
                  <td className={cn("px-8 py-6 text-center align-middle text-base", DETAIL_TEXT_CLASS)}>
                    {formatTableCurrency(project.wip.presupuesto)}
                  </td>
                  <td className={cn("px-8 py-6 text-center align-middle text-base", DETAIL_TEXT_CLASS)}>
                    {formatTableCurrency(project.wip.costoReal)}
                  </td>
                  <td className={cn("px-8 py-6 text-center align-middle text-base", DETAIL_TEXT_CLASS)}>
                    {formatTableCurrency(project.wip.eac)}
                  </td>
                  <td className={cn("px-8 py-6 text-center align-middle text-base", project.wip.varianza < 0 ? "text-[#802424]" : "text-foreground")}>
                    {formatTableCurrency(project.wip.varianza)}
                  </td>
                  <td className="px-8 py-6 text-center align-middle text-base text-foreground">
                    {formatMultiplier(project.wip.cpi)}
                  </td>
                  <td className={cn("px-8 py-6 text-center align-middle text-base", DETAIL_TEXT_CLASS)}>
                    {formatTableCurrency(project.wip.pagado)}
                  </td>
                  <td className={cn("px-8 py-6 text-center align-middle text-base", project.wip.saldo >= 0 ? "text-[#1A5D21]" : "text-[#802424]")}>
                    {formatTableCurrency(project.wip.saldo)}
                  </td>
                  <td className={cn(SOFT_HIGHLIGHT_CLASS, "px-8 py-6 text-center align-middle text-base text-foreground")}>
                    {formatRunway(project.wip.runway)}
                  </td>
                </tr>
              ))}

              {activeProjects.length === 0 && (
                <tr className="border-b border-border bg-card">
                  <td className="px-8 py-6 align-middle text-base text-disabled-foreground" colSpan={9}>
                    No hay obras activas disponibles.
                  </td>
                </tr>
              )}
            </tbody>
          </Table>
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

function CollectedIncomeBreakdownDialog({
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
  const projectId = project?.id as Id<"desarrollos"> | undefined;
  const presupuestoIngresos = useQuery(
    api.ingresos.getByProyecto,
    projectId ? { proyecto_id: projectId } : "skip"
  );
  const ogcIngresos = useQuery(
    api.ogc_movimientos.getIncomeByProyecto,
    projectId ? { proyecto_id: projectId } : "skip"
  );

  if (!project) return null;

  const cutoffEnd = new Date(periodYear, cutoffMonth, 0, 23, 59, 59, 999).getTime();
  const getIncludedInCutoff = (fecha: string) => {
    const parsedDate = parseIncomeDate(fecha);
    return parsedDate !== null && parsedDate.getTime() <= cutoffEnd;
  };
  const getCurrencyDetails = (monto: number, moneda?: string, tipoCambio?: number) => {
    const normalizedCurrency = (moneda || "MXN").trim().toUpperCase();
    const configuredRate = normalizedCurrency === "USD"
      ? exchangeRates.USD
      : normalizedCurrency === "EUR"
        ? exchangeRates.EUR
        : 1;
    const appliedRate = normalizedCurrency === "MXN"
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
    ...(presupuestoIngresos || []).map((ingreso) => {
      const currency = getCurrencyDetails(ingreso.monto, ingreso.moneda);
      return {
        id: String(ingreso._id),
        source: "ingresos" as const,
        fecha: ingreso.fecha,
        descripcion: ingreso.descripcion,
        montoOriginal: Math.abs(safeNumber(ingreso.monto)),
        agregadoPor: ingreso.added_by_name,
        includedInCutoff: getIncludedInCutoff(ingreso.fecha),
        ...currency,
      };
    }),
    ...(ogcIngresos || []).map((movement) => {
      const currency = getCurrencyDetails(movement.monto, movement.moneda, movement.tipo_cambio);
      return {
        id: String(movement._id),
        source: "ogc" as const,
        fecha: movement.fecha,
        descripcion: movement.descripcion,
        montoOriginal: Math.abs(safeNumber(movement.monto)),
        agregadoPor: movement.created_by_name,
        includedInCutoff: getIncludedInCutoff(movement.fecha),
        ...currency,
      };
    }),
  ].sort((a, b) => (parseIncomeDate(b.fecha)?.getTime() || 0) - (parseIncomeDate(a.fecha)?.getTime() || 0));
  const allRecords = queriedRecords.length > 0
    ? queriedRecords
    : project.wip.ingresosBreakdown || [];
  const isLoadingRecords = presupuestoIngresos === undefined || ogcIngresos === undefined;
  const records = historyScope === "all"
    ? allRecords
    : allRecords.filter((record) => record.includedInCutoff);
  const presupuestoTotal = records
    .filter((record) => record.source === "ingresos")
    .reduce((sum, record) => sum + record.montoMxn, 0);
  const ogcTotal = records
    .filter((record) => record.source === "ogc")
    .reduce((sum, record) => sum + record.montoMxn, 0);
  const displayedTotal = presupuestoTotal + ogcTotal;
  const scopeLabel = historyScope === "all" ? "Todo el histórico" : `Corte actual · ${periodLabel}`;

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent data-square-modal="" className="max-h-[90vh] w-[calc(100vw-2rem)] max-w-5xl overflow-y-auto p-0">
        <DialogHeader className="border-b border-border px-6 py-5 pr-12 text-left">
          <DialogTitle className="text-2xl font-normal">Desglose de cobrado registrado</DialogTitle>
          <DialogDescription>
            {project.nombre} · {historyScope === "all"
              ? "Todos los ingresos registrados."
              : `Ingresos acumulados incluidos hasta ${periodLabel}.`}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3 border-b border-border px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <Label htmlFor="income-history-scope" className="text-xs font-normal text-muted-foreground">
              Periodo del desglose
            </Label>
            <p className="mt-1 text-sm text-foreground">{scopeLabel}</p>
          </div>
          <Select value={historyScope} onValueChange={(value) => setHistoryScope(value as IncomeHistoryScope)}>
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
            <p className="mt-1 text-lg font-medium tabular-nums">{formatCurrencyWithCode(presupuestoTotal, "MXN")}</p>
          </div>
          <div className="px-6 py-4">
            <p className="text-xs text-muted-foreground">Movimientos OGC</p>
            <p className="mt-1 text-lg font-medium tabular-nums">{formatCurrencyWithCode(ogcTotal, "MXN")}</p>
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
            Cálculo: ingresos de Presupuesto + movimientos OGC de tipo ingreso. Los montos en USD y EUR se convierten a MXN con el tipo de cambio configurado o el registrado en el movimiento OGC.
          </p>

          {isLoadingRecords ? (
            <div className="border border-border px-6 py-10 text-center text-sm text-muted-foreground">
              Cargando ingresos...
            </div>
          ) : records.length > 0 ? (
            <div className="overflow-x-auto border border-border">
              <Table mobileSummary={[0, 1, 2, 3]} className="w-full min-w-[960px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-border bg-muted/40 text-xs text-muted-foreground">
                    <th className="px-3 py-3 font-medium">Fecha</th>
                    <th className="px-3 py-3 font-medium">Origen</th>
                    <th className="px-3 py-3 font-medium">Descripción</th>
                    <th className="px-3 py-3 text-right font-medium">Monto original</th>
                    <th className="px-3 py-3 text-right font-medium">T. cambio</th>
                    <th className="px-3 py-3 text-right font-medium">Incluido en total</th>
                    <th className="px-3 py-3 font-medium">Agregado por</th>
                  </tr>
                </thead>
                <tbody>
                  {records.map((record) => (
                    <tr key={`${record.source}-${record.id}`} className="border-b border-border bg-card">
                      <td className="whitespace-nowrap px-3 py-3 text-sm font-medium tabular-nums">{record.fecha}</td>
                      <td className="px-3 py-3">
                        <Badge variant="secondary" className="border border-border text-[10px] font-normal text-muted-foreground">
                          {record.source === "ogc" ? "OGC" : "Presupuesto"}
                        </Badge>
                      </td>
                      <td className="max-w-[260px] px-3 py-3 text-sm text-muted-foreground">
                        <span className="block truncate" title={record.descripcion || undefined}>
                          {record.descripcion || "—"}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right text-sm tabular-nums text-muted-foreground">
                        {formatCurrencyWithCode(record.montoOriginal, record.moneda)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right text-sm tabular-nums text-muted-foreground">
                        {record.moneda === "MXN" ? "—" : record.tipoCambio.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right text-sm font-medium tabular-nums text-foreground">
                        {formatCurrencyWithCode(record.montoMxn, "MXN")}
                      </td>
                      <td className="px-3 py-3 text-sm text-muted-foreground">{record.agregadoPor || "—"}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-muted/40">
                    <td colSpan={5} className="px-3 py-3 text-sm font-medium text-foreground">
                      {historyScope === "all" ? "Total histórico" : "Total cobrado registrado"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right text-sm font-medium tabular-nums text-foreground">
                      {formatCurrencyWithCode(displayedTotal, "MXN")}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </Table>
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

const buildStructureRows = (totals: AnnualPnlTotals) => {
  const rows = totals.structureBreakdown.map(row => ({
    ...row,
    amount: row.amount + (row.key === "indirectos_reales" ? safeNumber(totals.indirectosLegacyCosto) : 0),
  }));
  if (!rows.some(row => row.key === "indirectos_reales")) {
    rows.unshift({ key: "indirectos_reales", label: "COSTOS REALES DE INDIRECTOS", amount: safeNumber(totals.indirectosLegacyCosto) });
  }
  return rows.map(row => ({ ...row, percent: safeDivide(row.amount, totals.costosEstructuraMasIndirectos) }));
};

function AnnualPnlSummaryTables({
  totals,
  periodLabel,
  showDataNote = false,
}: {
  totals: AnnualPnlTotals;
  periodLabel: string;
  showDataNote?: boolean;
}) {
  const estructuraRows = buildStructureRows(totals);
  const costosEstructuraMasIndirectos = totals.costosEstructuraMasIndirectos;

  return (
    <div className="grid grid-cols-1 gap-10 xl:grid-cols-2">
      <div className="space-y-6">
        <div className="space-y-2 text-left">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
            <h2 className="text-left text-lg text-foreground">COSTO ESTRUCTURA OGC</h2>
            <p className="text-sm text-disabled-foreground">Acumulado {periodLabel}</p>
          </div>
          {showDataNote && (
            <p className="text-xs text-muted-foreground">
              Gastos OGC cargados e indirectos de transacciones, distribuidos por la fecha capturada.
            </p>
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
                  <td className="px-8 py-6 align-middle text-base text-foreground">{getStructureGroupLabel(row)}</td>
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
                <td className={cn(STRONG_HIGHLIGHT_CLASS, "px-8 py-6 text-center align-middle text-base", DETAIL_TEXT_CLASS)}>
                  {formatTableCurrency(costosEstructuraMasIndirectos)}
                </td>
                <td className={cn(STRONG_HIGHLIGHT_CLASS, "px-8 py-6 text-center align-middle text-base", DETAIL_TEXT_CLASS)}>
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
          <p className="text-sm text-disabled-foreground">Acumulado {periodLabel}</p>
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
                <td className={cn(STRONG_HIGHLIGHT_CLASS, "px-8 py-6 text-center align-middle text-base", DETAIL_TEXT_CLASS)}>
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
                    <span className={totals.ebitda >= 0 ? "text-[#1A5D21]" : "text-[#802424]"}>
                      {formatTableCurrency(totals.ebitda)}
                    </span>
                    <span className="text-sm text-muted-foreground">{formatPercent(totals.ebitdaMargin)}</span>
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

function ProjectProfitabilityView({
  summary,
  currentMonthLabel,
}: {
  summary: ProfitabilitySummary;
  currentMonthLabel: string;
}) {
  const projects = summary.projects;
  const totals = summary.totals;
  const projectTotals = projects.reduce((acc, project) => ({
    ingresosOgc: acc.ingresosOgc + safeNumber(project.ingresosOgc),
    costosOgc: acc.costosOgc + safeNumber(project.costosOgc),
    margen: acc.margen + safeNumber(project.margen),
  }), { ingresosOgc: 0, costosOgc: 0, margen: 0 });
  const estructuraRows = buildStructureRows(totals);
  const honorariosOgc = totals.honorarios;
  const indirectosOgc = totals.indirectos;
  const ebitda = totals.ebitda;

  return (
    <>
      <PnlMetricsGrid>
        <PnlMetricCard
          label="Margen bruto total OGC"
          value={formatMetricCurrency(totals.margen)}
          badge={`Acumulado hasta ${currentMonthLabel}`}
          valueClassName={totals.margen >= 0 ? "text-foreground" : "text-[#802424]"}
        />
        <PnlMetricCard
          label="Margen bruto %"
          value={formatPercent(totals.margenPercent)}
          badge={`${summary.totals.activeProjects} obras activas`}
          valueClassName={totals.margenPercent >= 0 ? "text-foreground" : "text-[#802424]"}
        />
        <PnlMetricCard
          label="Margen mensual actual"
          value={formatMetricCurrency(totals.currentMonthMargen)}
          badge={currentMonthLabel}
          valueClassName={totals.currentMonthMargen >= 0 ? "text-foreground" : "text-[#802424]"}
        />
        <PnlMetricCard
          label="Margen mensual %"
          value={formatPercent(totals.currentMonthMargenPercent)}
          badge={currentMonthLabel}
          valueClassName={totals.currentMonthMargenPercent >= 0 ? "text-foreground" : "text-[#802424]"}
        />
      </PnlMetricsGrid>

      <div className="space-y-8 border-t border-border-strong pt-6 sm:pt-8">
        <div className="space-y-6">
          <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
            <h2 className="text-lg text-foreground">RENTABILIDAD POR OBRA - ACUMULADO AL CORTE</h2>
            <div className="text-left md:text-right">
              <p className="text-sm text-disabled-foreground">Ingresos por obra vs. costos reales OGC asignados y costos históricos de indirectos. El total suma las obras mostradas; los gastos sin obra se incluyen en EBITDA OGC.</p>
              <p className="mt-1 text-xs text-muted-foreground">Desde el inicio de cada obra hasta {currentMonthLabel}, con las reglas vigentes de Presupuesto. Los viáticos de colocación o envío dentro de otras partidas no son costos de estructura OGC.</p>
            </div>
          </div>

          <div className="overflow-x-auto border border-border bg-card">
            <Table mobileSummary={[0, 1, 2, 3]} className="w-full min-w-[980px] border-collapse text-left">
              <thead>
                <tr className="border-b border-border text-sm text-muted-foreground">
                  <th className="w-[420px] px-8 py-4 font-normal">Obra</th>
                  <th className="px-8 py-4 text-center font-normal">
                    <span className="block">Ingresos OGC</span>
                    <span className="mt-1 block text-xs text-disabled-foreground">Honorarios + indirectos cobrados</span>
                  </th>
                  <th className="px-8 py-4 text-center font-normal">
                    <span className="block">Costos OGC</span>
                    <span className="mt-1 block text-xs text-disabled-foreground">Costos reales OGC asignados + costo histórico de indirectos</span>
                  </th>
                  <th className="px-8 py-4 text-center font-normal">Margen</th>
                </tr>
              </thead>
              <tbody>
                {projects.map((project) => (
                  <tr key={project.id} className="border-b border-border bg-card">
                    <td className="px-8 py-6 align-middle text-base text-foreground">
                      <span className="block max-w-[360px] truncate">{project.nombre}</span>
                    </td>
                    <td className={cn("px-8 py-6 text-center align-middle text-base", DETAIL_TEXT_CLASS)}>
                      {formatTableCurrency(project.ingresosOgc)}
                    </td>
                    <td className={cn("px-8 py-6 text-center align-middle text-base", DETAIL_TEXT_CLASS)}>
                      {formatAccountingCurrency(-Math.abs(project.costosOgc))}
                  </td>
                  <td className={cn(SOFT_HIGHLIGHT_CLASS, "px-8 py-6 text-center align-middle text-base")}>
                    <div className="flex items-center justify-center gap-8">
                        <span className={project.margen >= 0 ? "text-[#1A5D21]" : "text-[#802424]"}>
                          {formatTableCurrency(project.margen)}
                        </span>
                        <span className={DETAIL_TEXT_CLASS}>{formatWholePercent(project.margenPercent)}</span>
                      </div>
                    </td>
                  </tr>
                ))}

                {projects.length === 0 && (
                  <tr className="border-b border-border bg-card">
                    <td className="px-8 py-6 align-middle text-base text-disabled-foreground" colSpan={4}>
                      No hay obras disponibles.
                    </td>
                  </tr>
                )}

                <tr className={cn("border-b border-border", SOFT_HIGHLIGHT_CLASS)}>
                  <td className="px-8 py-6 align-middle text-base text-foreground">TOTAL OGC</td>
                  <td className={cn("px-8 py-6 text-center align-middle text-base", DETAIL_TEXT_CLASS)}>
                    {formatTableCurrency(projectTotals.ingresosOgc)}
                  </td>
                  <td className={cn("px-8 py-6 text-center align-middle text-base", DETAIL_TEXT_CLASS)}>
                    {formatAccountingCurrency(-Math.abs(projectTotals.costosOgc))}
                  </td>
                  <td className={cn(STRONG_HIGHLIGHT_CLASS, "px-8 py-6 text-center align-middle text-base")}>
                    <div className="flex items-center justify-center gap-8">
                      <span className={projectTotals.margen >= 0 ? "text-[#1A5D21]" : "text-[#802424]"}>
                        {formatTableCurrency(projectTotals.margen)}
                      </span>
                      <span className={DETAIL_TEXT_CLASS}>{formatWholePercent(safeDivide(projectTotals.margen, projectTotals.ingresosOgc))}</span>
                    </div>
                  </td>
                </tr>
              </tbody>
            </Table>
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-10">
          <div className="space-y-6">
            <div className="space-y-2 text-left">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
                <h2 className="text-left text-lg text-foreground">COSTO ESTRUCTURA OGC</h2>
                <p className="text-sm text-disabled-foreground">Acumulado hasta {currentMonthLabel}</p>
              </div>
              <p className="text-xs text-muted-foreground">Indirectos de transacciones y gastos OGC asignados a obras en Costos reales de indirectos. Gastos sin obra por categoría.</p>
            </div>

            <div className="overflow-x-auto border border-border bg-card">
              <Table mobileSummary={[0, 1, 2, 3]} className="w-full min-w-[620px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-border text-sm text-muted-foreground">
                    <th className="px-8 py-4 font-normal">Categoria</th>
                    <th className="px-8 py-4 text-center font-normal">Monto</th>
                    <th className="px-8 py-4 text-center font-normal">% estructura</th>
                  </tr>
                </thead>
                <tbody>
                  {estructuraRows.map((row) => (
                    <tr key={row.label} className="border-b border-border bg-card">
                      <td className="px-8 py-6 align-middle text-base text-foreground">{getStructureGroupLabel(row)}</td>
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
                    <td className={cn(STRONG_HIGHLIGHT_CLASS, "px-8 py-6 text-center align-middle text-base", DETAIL_TEXT_CLASS)}>
                      {formatTableCurrency(totals.costosEstructuraMasIndirectos)}
                    </td>
                    <td className={cn(STRONG_HIGHLIGHT_CLASS, "px-8 py-6 text-center align-middle text-base", DETAIL_TEXT_CLASS)}>
                      {formatWholePercent(safeDivide(totals.costosEstructuraMasIndirectos, totals.ingresosOgc))}
                    </td>
                  </tr>
                </tbody>
              </Table>
            </div>
          </div>

          <div className="space-y-6">
            <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
              <h2 className="text-lg text-foreground">EBITDA OGC</h2>
              <p className="text-sm text-disabled-foreground">Acumulado hasta {currentMonthLabel}</p>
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
                      {formatTableCurrency(honorariosOgc)}
                    </td>
                  </tr>
                  <tr className="border-b border-border bg-card">
                    <td className="px-8 py-6 align-middle text-base text-foreground">INDIRECTOS COBRADOS</td>
                    <td className={cn("px-8 py-6 text-center align-middle text-base", DETAIL_TEXT_CLASS)}>
                      {formatTableCurrency(indirectosOgc)}
                    </td>
                  </tr>
                  <tr className={cn("border-b border-border", SOFT_HIGHLIGHT_CLASS)}>
                    <td className="px-8 py-6 align-middle text-base text-foreground">INGRESOS OGC</td>
                    <td className={cn(STRONG_HIGHLIGHT_CLASS, "px-8 py-6 text-center align-middle text-base", DETAIL_TEXT_CLASS)}>
                      {formatTableCurrency(totals.ingresosOgc)}
                    </td>
                  </tr>
                  <tr className="border-b border-border bg-card">
                    <td className="px-8 py-6 align-middle text-base text-foreground">COSTOS OGC</td>
                    <td className={cn("px-8 py-6 text-center align-middle text-base", DETAIL_TEXT_CLASS)}>
                      {formatAccountingCurrency(-Math.abs(totals.costosEstructuraMasIndirectos))}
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
                        <span className={ebitda >= 0 ? "text-[#1A5D21]" : "text-[#802424]"}>
                          {formatTableCurrency(ebitda)}
                        </span>
                        <span className="text-sm text-muted-foreground">{formatPercent(totals.ebitdaMargin)}</span>
                      </div>
                    </td>
                  </tr>
                </tbody>
              </Table>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

const createLedgerDraft = (movement: OgcLedgerMovement): LedgerDraft => ({
  tipo: movement.tipo,
  categoria: movement.categoria,
  monto: String(movement.monto || ""),
  fecha: toDateInputValue(movement.fecha),
  proyecto: movement.proyecto || "empresa",
  descripcion: movement.descripcion || "",
  moneda: movement.moneda || "MXN",
  tipo_cambio: movement.tipo_cambio ? String(movement.tipo_cambio) : "",
});

function OgcLedgerDialog({
  movements: loadedMovements,
  proyectos,
  open,
  onOpenChange,
  onCloseAutoFocus,
}: {
  movements: OgcLedgerMovement[] | undefined;
  proyectos: DesarrolloOption[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const movements = useMemo(() => loadedMovements ?? [], [loadedMovements]);
  const updateMovement = useMutation(api.ogc_movimientos.update);
  const voidMovement = useMutation(api.ogc_movimientos.voidMovement);
  const reconcileMovement = useMutation(api.ogc_movimientos.reconcile);
  const markDuplicate = useMutation(api.ogc_movimientos.markDuplicate);

  const [editingId, setEditingId] = useState<Id<"ogc_movimientos"> | null>(null);
  const [draft, setDraft] = useState<LedgerDraft | null>(null);
  const [action, setAction] = useState<{ type: LedgerAction; movement: OgcLedgerMovement } | null>(null);
  const [actionReason, setActionReason] = useState("");
  const [actionReference, setActionReference] = useState("");
  const [actionNote, setActionNote] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [invoiceSearch, setInvoiceSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);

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
        counts.set(movement.duplicate_key, (counts.get(movement.duplicate_key) || 0) + 1);
      });
    return counts;
  }, [movements]);

  const activeCount = movements.filter((movement) => !movement.status || movement.status === "activo").length;
  const reconciledCount = movements.filter((movement) => movement.reconciled && (!movement.status || movement.status === "activo")).length;
  const inactiveCount = movements.length - activeCount;
  const invoiceQuery = invoiceSearch.trim().toLocaleLowerCase("es-MX");
  const visibleMovements = movements.filter((movement) =>
    (typeFilter === "all" || getOgcTypeLabel(movement.tipo) === typeFilter) &&
    (categoryFilter === null || movement.categoria.trim() === categoryFilter) &&
    (!invoiceQuery || movement.factura_referencia?.toLocaleLowerCase("es-MX").includes(invoiceQuery)),
  );

  const startEdit = (movement: OgcLedgerMovement) => {
    setEditingId(movement._id);
    setDraft(createLedgerDraft(movement));
  };

  const cancelEdit = () => {
    setEditingId(null);
    setDraft(null);
  };

  const updateDraft = <K extends keyof LedgerDraft>(key: K, value: LedgerDraft[K]) => {
    setDraft((currentDraft) => {
      if (!currentDraft) return currentDraft;
      const updated = { ...currentDraft, [key]: value };
      const classification = normalizeOgcClassification(updated);
      return { ...updated, categoria: classification.categoria, tipo: classification.tipo || updated.tipo };
    });
  };

  const saveEdit = async () => {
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
          proyecto: draft.proyecto === "empresa" ? null : draft.proyecto as Id<"desarrollos">,
        },
        reason: "Edicion desde ledger P&L",
      });
      toast.success("Movimiento actualizado");
      cancelEdit();
    } catch (error) {
      toast.error("No se pudo actualizar", {
        description: error instanceof Error ? error.message : "Ocurrio un error inesperado.",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const openAction = (type: LedgerAction, movement: OgcLedgerMovement) => {
    setAction({ type, movement });
    setActionReason("");
    setActionReference(movement.reconciliation_reference || "");
    setActionNote(movement.reconciliation_note || "");
  };

  const closeAction = () => {
    setAction(null);
    setActionReason("");
    setActionReference("");
    setActionNote("");
  };

  const confirmAction = async () => {
    if (!action) return;

    setIsSaving(true);
    try {
      if (action.type === "void") {
        await voidMovement({ id: action.movement._id, reason: actionReason });
        toast.success("Movimiento anulado");
      } else if (action.type === "duplicate") {
        await markDuplicate({ id: action.movement._id, reason: actionReason || "Marcado como duplicado desde ledger P&L" });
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
        description: error instanceof Error ? error.message : "Ocurrio un error inesperado.",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const unreconcile = async (movement: OgcLedgerMovement) => {
    setIsSaving(true);
    try {
      await reconcileMovement({ id: movement._id, reconciled: false });
      toast.success("Conciliacion removida");
    } catch (error) {
      toast.error("No se pudo remover conciliacion", {
        description: error instanceof Error ? error.message : "Ocurrio un error inesperado.",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const actionTitle = action?.type === "void"
    ? "Anular movimiento"
    : action?.type === "duplicate"
      ? "Marcar duplicado"
      : "Conciliar movimiento";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onCloseAutoFocus={onCloseAutoFocus} className="max-h-[90vh] w-[calc(100vw-2rem)] max-w-[calc(100vw-2rem)] overflow-y-auto overflow-x-hidden">
        <DialogHeader>
          <DialogTitle className="text-2xl font-normal">LEDGER MOVIMIENTOS OGC</DialogTitle>
          <DialogDescription>
            Edicion, anulacion, deduplicacion y conciliacion con auditoria.
          </DialogDescription>
        </DialogHeader>

        {loadedMovements === undefined ? <p className="py-10 text-center text-sm text-muted-foreground">Cargando datos...</p> : <div className="space-y-6">
          <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
            <div className="border border-border bg-[#FBFAF2] px-4 py-3">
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
              <Label htmlFor="ogc-invoice-search">Buscar folio o referencia de factura</Label>
              <Input id="ogc-invoice-search" value={invoiceSearch} onChange={(event) => setInvoiceSearch(event.target.value)} placeholder="Folio de factura" />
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
                    return <SelectItem key={type} value={label}>{label}</SelectItem>;
                  })}
                </SelectContent>
              </Select>
            </div>
            <div className="flex min-w-0 flex-col gap-2">
              <Label htmlFor="ogc-category-filter">Categoría</Label>
              <Select
                value={categoryFilter === null ? "all" : `category:${categoryFilter}`}
                onValueChange={(value) => setCategoryFilter(value === "all" ? null : value.slice("category:".length))}
              >
                <SelectTrigger id="ogc-category-filter" className="[&>svg]:shrink-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-w-[var(--radix-select-content-available-width)]">
                  <SelectItem value="all">Todas las categorías</SelectItem>
                  {categoryOptions.map((category) => (
                    <SelectItem key={category} value={`category:${category}`}>{category || "Sin categoría"}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="overflow-hidden border border-border bg-card">
            <Table mobileSummary={[0, 1, 4, 5, 7, 8, 10]} className="w-full table-fixed border-collapse text-left text-xs xl:text-sm">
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
              <thead>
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
                {visibleMovements.length === 0 && (
                  <tr>
                    <td colSpan={11} className="px-4 py-6 text-center text-sm text-muted-foreground">
                      {movements.length === 0 ? "No hay movimientos OGC cargados." : "No hay movimientos que coincidan con los filtros."}
                    </td>
                  </tr>
                )}
                {visibleMovements.map((movement) => {
                  const isEditing = editingId === movement._id && draft;
                  const isActive = !movement.status || movement.status === "activo";
                  const duplicateCount = movement.duplicate_key ? duplicateCounts.get(movement.duplicate_key) || 0 : 0;

                  return (
                    <tr key={movement._id} className={cn("border-b border-border", isActive ? "bg-card" : "bg-background")}>
                      <td className="px-4 py-4 align-top">
                        <div className="flex flex-col gap-1">
                          <Badge variant="secondary" className={cn(
                            "w-fit rounded-xl text-[10px] font-normal",
                            movement.status === "anulado" ? "border-red-200 text-[#802424]" : "",
                            movement.status === "duplicado" ? "border-amber-200 text-amber-700" : "",
                            movement.reconciled && isActive ? "border-green-200 text-[#1A5D21]" : ""
                          )}>
                            {getLedgerStatusLabel(movement)}
                          </Badge>
                          {duplicateCount > 1 && (
                            <span className="text-xs text-amber-700">{duplicateCount} posibles duplicados</span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-4 align-top">
                        {isEditing ? (
                          <Input
                            type="date"
                            value={draft.fecha}
                            onChange={(event) => updateDraft("fecha", event.target.value)}
                            className="h-9"
                          />
                        ) : (
                          <span className={DETAIL_TEXT_CLASS}>{movement.fecha}</span>
                        )}
                      </td>
                      <td className="px-4 py-4 align-top">
                        {isEditing ? (
                          <Select value={draft.tipo} onValueChange={(value) => updateDraft("tipo", value)}>
                            <SelectTrigger className="h-9">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {LEDGER_TYPES.map((type) => (
                                <SelectItem key={type} value={type}>{getOgcTypeLabel(type)}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : getOgcTypeLabel(movement.tipo)}
                      </td>
                      <td className="px-4 py-4 align-top">
                        {isEditing ? (
                          <Select value={draft.categoria} onValueChange={(value) => updateDraft("categoria", value)}>
                            <SelectTrigger className="h-9">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {LEDGER_CATEGORIES.map((category) => (
                                <SelectItem key={category} value={category}>{category}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : movement.categoria}
                      </td>
                      <td className="px-4 py-4 text-right align-top">
                        {isEditing ? (
                          <Input
                            inputMode="decimal"
                            value={draft.monto}
                            onChange={(event) => updateDraft("monto", event.target.value)}
                            className="h-9 text-right"
                          />
                        ) : (
                          formatTableCurrency(movement.monto)
                        )}
                      </td>
                      <td className="px-4 py-4 align-top">
                        {isEditing ? (
                          <Select value={draft.moneda} onValueChange={(value) => updateDraft("moneda", value)}>
                            <SelectTrigger className="h-9">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="MXN">MXN</SelectItem>
                              <SelectItem value="USD">USD</SelectItem>
                              <SelectItem value="EUR">EUR</SelectItem>
                            </SelectContent>
                          </Select>
                        ) : movement.moneda}
                      </td>
                      <td className="px-4 py-4 align-top">
                        {isEditing ? (
                          <Input
                            inputMode="decimal"
                            value={draft.tipo_cambio}
                            onChange={(event) => updateDraft("tipo_cambio", event.target.value)}
                            placeholder={draft.moneda === "MXN" ? "-" : "0.00"}
                            disabled={draft.moneda === "MXN"}
                            className="h-9"
                          />
                        ) : movement.tipo_cambio ? movement.tipo_cambio.toFixed(4) : "-"}
                      </td>
                      <td className="px-4 py-4 align-top">
                        {isEditing ? (
                          <Select value={draft.proyecto} onValueChange={(value) => updateDraft("proyecto", value)}>
                            <SelectTrigger className="h-9">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="empresa">Empresa</SelectItem>
                              {proyectos.map((proyecto) => (
                                <SelectItem key={proyecto._id} value={proyecto._id}>{proyecto.nombre}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : movement.proyecto ? projectNameById.get(movement.proyecto) || "Obra" : "Empresa"}
                      </td>
                      <td className="px-4 py-4 align-top">
                        {isEditing ? (
                          <Input
                            value={draft.descripcion}
                            onChange={(event) => updateDraft("descripcion", event.target.value)}
                            className="h-9"
                          />
                        ) : (
                          <div className="space-y-2">
                            <span className="block max-w-[220px] truncate" title={movement.descripcion || ""}>{movement.descripcion || "-"}</span>
                            {movement.tipo === "ingreso" && <OgcInvoiceEvidenceDialog movement={movement} compact />}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-4 align-top text-xs text-muted-foreground">
                        <div className="space-y-1">
                          <p>Creado: {formatLedgerTimestamp(movement.created_at)}</p>
                          <p>Por: {movement.created_by_name}</p>
                          {movement.importacion?.url ? (
                            <p>
                              Archivo:{" "}
                              <a
                                href={movement.importacion.url}
                                target="_blank"
                                rel="noreferrer"
                                className="underline underline-offset-2"
                                title={`Abrir ${movement.importacion.nombre}`}
                              >
                                {movement.importacion.nombre}
                              </a>
                              {movement.fila_origen ? ` · fila ${movement.fila_origen}` : ""}
                            </p>
                          ) : movement.archivo_origen ? (
                            <p>
                              Archivo: {movement.archivo_origen}
                              {movement.fila_origen ? ` · fila ${movement.fila_origen}` : ""}
                            </p>
                          ) : null}
                          {movement.updated_at && <p>Ultimo cambio: {formatLedgerTimestamp(movement.updated_at)}</p>}
                          {movement.updated_by_name && <p>Por: {movement.updated_by_name}</p>}
                          {movement.void_reason && <p className="text-[#802424]">Motivo: {movement.void_reason}</p>}
                        </div>
                      </td>
                      <td className="px-4 py-4 align-top">
                        <div className="flex justify-end gap-1">
                          {isEditing ? (
                            <>
                              <Button type="button" variant="ghost" size="icon" onClick={saveEdit} disabled={isSaving} title="Guardar">
                                <Save className="h-4 w-4" />
                              </Button>
                              <Button type="button" variant="ghost" size="icon" onClick={cancelEdit} disabled={isSaving} title="Cancelar">
                                <X className="h-4 w-4" />
                              </Button>
                            </>
                          ) : (
                            <>
                              <Button type="button" variant="ghost" size="icon" onClick={() => startEdit(movement)} disabled={!isActive || isSaving} title="Editar">
                                <Pencil className="h-4 w-4" />
                              </Button>
                              {movement.reconciled ? (
                                <Button type="button" variant="ghost" size="icon" onClick={() => unreconcile(movement)} disabled={!isActive || isSaving} title="Desconciliar">
                                  <X className="h-4 w-4" />
                                </Button>
                              ) : (
                                <Button type="button" variant="ghost" size="icon" onClick={() => openAction("reconcile", movement)} disabled={!isActive || isSaving} title="Conciliar">
                                  <Check className="h-4 w-4" />
                                </Button>
                              )}
                              <Button type="button" variant="ghost" size="icon" onClick={() => openAction("duplicate", movement)} disabled={!isActive || isSaving} title="Marcar duplicado">
                                <Copy className="h-4 w-4" />
                              </Button>
                              <Button type="button" variant="ghost" size="icon" onClick={() => openAction("void", movement)} disabled={!isActive || isSaving} title="Anular">
                                <Ban className="h-4 w-4" />
                              </Button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}

              </tbody>
            </Table>
          </div>
        </div>}
      </DialogContent>

      <Dialog open={!!action} onOpenChange={(open) => !open && closeAction()}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-2xl font-normal">{actionTitle}</DialogTitle>
            <DialogDescription>
              {action?.movement.descripcion || action?.movement.categoria || "Movimiento OGC"}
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
                placeholder={action?.type === "void" ? "Motivo de anulacion" : "Motivo de deduplicacion"}
              />
            </SettingField>
          )}

          <DialogFooter className="gap-3">
            <Button type="button" variant="outline" onClick={closeAction} disabled={isSaving}>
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
    </Dialog>
  );
}

function SettingsGroup({
  icon,
  title,
  description,
  children,
  className,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0 space-y-4 border border-border bg-card p-4", className)}>
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center border border-border bg-[#FBFAF2] text-foreground">
          {icon}
        </div>
        <div className="min-w-0">
          <p className="text-sm text-foreground">{title}</p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">{description}</p>
        </div>
      </div>
      {children}
    </div>
  );
}

function SettingField({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={htmlFor} className="text-xs font-normal text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

function PnlSettingsDialog({
  open,
  onOpenChange,
  onCloseAutoFocus,
  periodLabel,
  periodYear,
  cutoffMonth,
  usdToMxn,
  eurToMxn,
  taxSettings,
  onPeriodYearChange,
  onCutoffMonthChange,
  onUsdToMxnChange,
  onEurToMxnChange,
  onTaxSettingChange,
  onReset,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus: (event: Event) => void;
  periodLabel: string;
  periodYear: number;
  cutoffMonth: number;
  usdToMxn: number;
  eurToMxn: number;
  taxSettings: TaxSettings;
  onPeriodYearChange: (value: number) => void;
  onCutoffMonthChange: (value: number) => void;
  onUsdToMxnChange: (value: number) => void;
  onEurToMxnChange: (value: number) => void;
  onTaxSettingChange: (key: keyof TaxSettings, value: number) => void;
  onReset: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
          <DialogContent onCloseAutoFocus={onCloseAutoFocus} className="max-h-[90vh] w-[calc(100vw-2rem)] max-w-5xl overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="text-2xl font-normal">Configuracion P&L</DialogTitle>
              <DialogDescription>
                Ajusta periodo, conversion de moneda e impuestos aplicados al estado de resultados.
              </DialogDescription>
            </DialogHeader>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[260px_1fr]">
              <div className="flex flex-col justify-between border border-border bg-[#FBFAF2] p-4">
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-sm text-foreground">
                    <Settings2 className="h-4 w-4" />
                    Supuestos activos
                  </div>
                  <p className="text-xs leading-5 text-muted-foreground">
                    Los cambios se reflejan inmediatamente en las metricas y tablas.
                  </p>
                </div>
                <div className="mt-5 space-y-3">
                  <div>
                    <p className="text-xs text-muted-foreground">Periodo activo</p>
                    <p className="text-base text-foreground">{periodLabel}</p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={onReset}
                    className="h-9 w-full justify-center bg-card text-foreground"
                  >
                    <RefreshCcw className="h-4 w-4" />
                    Restablecer
                  </Button>
                </div>
              </div>

              <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-3">
                <SettingsGroup
                  icon={<CalendarDays className="h-4 w-4" />}
                  title="Periodo"
                  description="Define el acumulado YTD y el mes resaltado."
                >
                  <div className="grid grid-cols-2 gap-3">
                    <SettingField label="Anio" htmlFor="pnl-period-year">
                      <Input
                        id="pnl-period-year"
                        type="number"
                        value={periodYear}
                        min={2020}
                        max={2100}
                        onChange={(event) => onPeriodYearChange(Math.trunc(parsePositiveNumber(event.target.value, periodYear)))}
                      />
                    </SettingField>
                    <SettingField label="Corte" htmlFor="pnl-cutoff-month">
                      <Select value={String(cutoffMonth)} onValueChange={(value) => onCutoffMonthChange(Number(value))}>
                        <SelectTrigger id="pnl-cutoff-month">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {MONTH_LABELS.map((month, index) => (
                            <SelectItem key={month} value={String(index + 1)}>
                              {month}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </SettingField>
                  </div>
                </SettingsGroup>

                <SettingsGroup
                  icon={<span className="text-sm leading-none">$</span>}
                  title="Conversion"
                  description="Tipo de cambio para movimientos no MXN."
                >
                  <div className="grid grid-cols-2 gap-3">
                    <SettingField label="USD/MXN" htmlFor="pnl-usd-rate">
                      <Input
                        id="pnl-usd-rate"
                        type="number"
                        inputMode="decimal"
                        value={usdToMxn}
                        min={0}
                        step="0.01"
                        onChange={(event) => onUsdToMxnChange(parsePositiveNumber(event.target.value, usdToMxn))}
                      />
                    </SettingField>
                    <SettingField label="EUR/MXN" htmlFor="pnl-eur-rate">
                      <Input
                        id="pnl-eur-rate"
                        type="number"
                        inputMode="decimal"
                        value={eurToMxn}
                        min={0}
                        step="0.01"
                        onChange={(event) => onEurToMxnChange(parsePositiveNumber(event.target.value, eurToMxn))}
                      />
                    </SettingField>
                  </div>
                </SettingsGroup>

                <SettingsGroup
                  icon={<Percent className="h-4 w-4" />}
                  title="Impuestos"
                  description="Los porcentajes se guardan en este navegador. SIROC e IVA/retenciones muestran los movimientos cargados."
                >
                  <div className="grid grid-cols-2 gap-3">
                    <SettingField label="ISR" htmlFor="pnl-isr">
                      <Input
                        id="pnl-isr"
                        type="number"
                        inputMode="decimal"
                        value={taxSettings.isr}
                        min={0}
                        step="0.1"
                        onChange={(event) => onTaxSettingChange("isr", event.target.valueAsNumber)}
                      />
                    </SettingField>
                    <SettingField label="PTU" htmlFor="pnl-ptu">
                      <Input
                        id="pnl-ptu"
                        type="number"
                        inputMode="decimal"
                        value={taxSettings.ptu}
                        min={0}
                        step="0.1"
                        onChange={(event) => onTaxSettingChange("ptu", event.target.valueAsNumber)}
                      />
                    </SettingField>
                  </div>
                </SettingsGroup>
              </div>
            </div>

            <DialogFooter className="gap-3 border-t pt-4">
              <DialogClose asChild>
                <Button type="button" className="h-10">
                  Listo
                </Button>
              </DialogClose>
            </DialogFooter>
          </DialogContent>
    </Dialog>
  );
}

export default function ProfitAndLossPage() {
  const [activeTab, setActiveTab] = useState<PnlTab>("pnl");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const toolsTriggerRef = useRef<HTMLButtonElement>(null);
  const [isOgcUploadOpen, setIsOgcUploadOpen] = useState(false);
  const [periodYear, setPeriodYear] = useState(() => new Date().getFullYear());
  const [cutoffMonth, setCutoffMonth] = useState(() => new Date().getMonth() + 1);
  const [usdToMxn, setUsdToMxn] = useState(DEFAULT_USD_TO_MXN);
  const [eurToMxn, setEurToMxn] = useState(DEFAULT_EUR_TO_MXN);
  const [taxSettings, setTaxSettings] = useState(readTaxSettings);
  const [locationFilter, setLocationFilter] = useState<string>(DEFAULT_PROJECT_LOCATIONS[0].key);

  const pnlQueryParams = useMemo<PnlQueryParams>(
    () => ({
      periodYear,
      cutoffMonth,
      usdToMxn,
      eurToMxn,
      ...(locationFilter === ALL_PROJECT_LOCATIONS
        ? {}
        : { locationKey: locationFilter }),
    }),
    [periodYear, cutoffMonth, usdToMxn, eurToMxn, locationFilter]
  );
  const ogcExchangeRates = useMemo(() => ({ USD: usdToMxn, EUR: eurToMxn }), [usdToMxn, eurToMxn]);

  const pnlSummary = useQuery(
    api.desarrollos.getPnlSummary,
    activeTab === "pnl" ? pnlQueryParams : "skip",
  ) as PnlSummary | undefined;
  const profitabilitySummary = useQuery(
    api.desarrollos.getProfitabilitySummary,
    activeTab === "pnl" ? "skip" : pnlQueryParams,
  ) as ProfitabilitySummary | undefined;
  const proyectos = useQuery(api.desarrollos.getAll) as DesarrolloOption[] | undefined;
  const projectLocations = useQuery(api.project_locations.list);
  const prepareLedger = useBackgroundReady(
    proyectos !== undefined && projectLocations !== undefined &&
    (activeTab === "pnl" ? pnlSummary !== undefined : profitabilitySummary !== undefined),
  );
  const ogcMovements = useQuery(api.ogc_movimientos.getAll,
    ledgerOpen || prepareLedger ? { includeInactive: true } : "skip",
  ) as OgcLedgerMovement[] | undefined;

  const ledgerProjects = useMemo(
    () => (proyectos || []).filter((project) =>
      matchesProjectLocation(project.ubicacion, locationFilter)
    ),
    [locationFilter, proyectos],
  );
  const ledgerMovements = useMemo(() => {
    if (!ogcMovements) return undefined;

    const projectIds = new Set(ledgerProjects.map((project) => String(project._id)));
    return ogcMovements.filter(
      (movement) => !isDispHonorarios(movement) &&
        (locationFilter === ALL_PROJECT_LOCATIONS || !movement.proyecto || projectIds.has(String(movement.proyecto))),
    );
  }, [ledgerProjects, locationFilter, ogcMovements]);

  const months = useMemo(() => buildMonths(periodYear, cutoffMonth), [periodYear, cutoffMonth]);
  const periodLabel = buildPeriodLabel(periodYear, cutoffMonth);
  const currentMonthLabel = `${MONTH_LABELS[cutoffMonth - 1]} ${periodYear}`;
  const ingresosYtd = safeNumber(pnlSummary?.totals.ingresosOgc);
  const estructuraYtd = safeNumber(pnlSummary?.totals.costosEstructuraMasIndirectos);
  const ebitdaYtd = safeNumber(pnlSummary?.totals.ebitda);
  const rows = useMemo(
    () => buildMonthlyRows(months, pnlSummary, taxSettings),
    [months, pnlSummary, taxSettings]
  );
  const monthlyDataNote = useMemo(
    () => buildMonthlyDataNote(months, pnlSummary),
    [months, pnlSummary]
  );

  const applyTaxSettings = (nextSettings: TaxSettings) => {
    setTaxSettings(nextSettings);
    try {
      window.localStorage.setItem(TAX_SETTINGS_STORAGE_KEY, JSON.stringify(nextSettings));
    } catch {
      toast.error("No se pudieron guardar los impuestos en este navegador.");
    }
  };

  const updateTaxSetting = (key: keyof TaxSettings, value: number) => {
    if (!isValidTaxRate(value)) return;
    applyTaxSettings({ ...taxSettings, [key]: value });
  };

  const resetSettings = () => {
    const now = new Date();
    setPeriodYear(now.getFullYear());
    setCutoffMonth(now.getMonth() + 1);
    setUsdToMxn(DEFAULT_USD_TO_MXN);
    setEurToMxn(DEFAULT_EUR_TO_MXN);
    applyTaxSettings(DEFAULT_TAX_SETTINGS);
    setLocationFilter(DEFAULT_PROJECT_LOCATIONS[0].key);
  };

  const focusToolsTrigger = (event: Event) => {
    event.preventDefault();
    toolsTriggerRef.current?.focus();
  };

  if (
    proyectos === undefined ||
    projectLocations === undefined
  ) {
    return (
      <div className="bg-card px-4 sm:px-6 xl:px-12 py-6 min-h-screen flex items-center justify-center">
        <p className="text-muted-foreground">Cargando datos...</p>
      </div>
    );
  }

  return (
    <div className="bg-card px-4 sm:px-6 xl:px-12 py-6">
      <OgcMovementsUploadModal
        open={isOgcUploadOpen}
        onOpenChange={setIsOgcUploadOpen}
        exchangeRates={ogcExchangeRates}
        periodYear={periodYear}
        cutoffMonth={cutoffMonth}
      />
      <PnlSettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        onCloseAutoFocus={focusToolsTrigger}
        periodLabel={periodLabel}
        periodYear={periodYear}
        cutoffMonth={cutoffMonth}
        usdToMxn={usdToMxn}
        eurToMxn={eurToMxn}
        taxSettings={taxSettings}
        onPeriodYearChange={setPeriodYear}
        onCutoffMonthChange={setCutoffMonth}
        onUsdToMxnChange={setUsdToMxn}
        onEurToMxnChange={setEurToMxn}
        onTaxSettingChange={updateTaxSetting}
        onReset={resetSettings}
      />
      <OgcLedgerDialog
        movements={ledgerMovements}
        proyectos={ledgerProjects}
        open={ledgerOpen}
        onOpenChange={setLedgerOpen}
        onCloseAutoFocus={focusToolsTrigger}
      />
      <div className="max-w-full mx-auto space-y-6">
        <div className="border-b border-border-strong">
          <div className="flex flex-col gap-4 md:flex-row md:flex-wrap md:items-end md:justify-between">
            <div className="flex flex-wrap items-end gap-x-6 gap-y-2 md:gap-x-8">
              {PNL_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    "pb-4 text-base text-muted-foreground border-b-2 transition-colors",
                    activeTab === tab.id
                      ? "border-foreground text-foreground"
                      : "border-transparent hover:text-foreground"
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div className="flex w-full flex-wrap items-center gap-2 pb-3 md:w-auto">
              <Select value={locationFilter} onValueChange={setLocationFilter}>
                <SelectTrigger
                  aria-label="Filtrar Profit & Loss por ubicación"
                  size="action"
                  className="w-full min-w-52 rounded-none bg-card text-foreground md:w-60"
                >
                  <SelectValue placeholder="Todas las ubicaciones" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_PROJECT_LOCATIONS}>Todas las ubicaciones</SelectItem>
                  {projectLocations.map((location) => (
                    <SelectItem key={location.key} value={location.key}>
                      {location.name}
                    </SelectItem>
                  ))}
                  <SelectItem value={NO_PROJECT_LOCATION}>
                    {NO_PROJECT_LOCATION_LABEL}
                  </SelectItem>
                </SelectContent>
              </Select>
              <Button
                type="button"
                onClick={() => setIsOgcUploadOpen(true)}
                size="action"
              >
                <Upload className="h-4 w-4" />
                Cargar movimientos
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    ref={toolsTriggerRef}
                    type="button"
                    variant="outline"
                    size="actionIcon"
                    aria-label="Herramientas de P&L"
                    title="Herramientas de P&L"
                  >
                    <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  className="w-60"
                  onCloseAutoFocus={(event) => {
                    if (settingsOpen || ledgerOpen) event.preventDefault();
                  }}
                >
                  <DropdownMenuLabel>Consultar</DropdownMenuLabel>
                  <DropdownMenuItem onSelect={() => setLedgerOpen(true)}>
                    <ScrollText aria-hidden="true" />
                    Movimientos OGC
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel>Configuración</DropdownMenuLabel>
                  <DropdownMenuItem onSelect={() => setSettingsOpen(true)}>
                    <Settings2 aria-hidden="true" />
                    Configurar P&L
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </div>

        {activeTab === "pnl" ? (
          pnlSummary === undefined ? (
            <p className="py-12 text-muted-foreground">Cargando datos...</p>
          ) : <>
            <PnlMetricsGrid columns={3}>
              <PnlMetricCard
                label="Ingresos OGC YTD"
                value={formatMetricCurrency(ingresosYtd)}
                badge={periodLabel}
              />
              <PnlMetricCard
                label="Estructura YTD"
                value={formatMetricCurrency(estructuraYtd)}
                badge={`${(safeDivide(estructuraYtd, ingresosYtd) * 100).toFixed(1)}% de ingresos`}
              />
              <PnlMetricCard
                label="EBITDA YTD"
                value={formatMetricCurrency(ebitdaYtd)}
                badge={`${(pnlSummary.totals.ebitdaMargin * 100).toFixed(1)}% de margen`}
                valueClassName={ebitdaYtd >= 0 ? "text-[#1A5D21]" : "text-[#802424]"}
              />
            </PnlMetricsGrid>

            <div className="space-y-8 border-t border-border-strong pt-6 sm:pt-8">
              <MonthlyPnlTable
                months={months}
                rows={rows}
                highlightedMonthIndex={months.length - 1}
                periodLabel={periodLabel}
                dataQualityNote={monthlyDataNote}
              />
              <AnnualPnlSummaryTables totals={pnlSummary.totals} periodLabel={periodLabel} />
            </div>
          </>
        ) : profitabilitySummary === undefined ? (
          <p className="py-12 text-muted-foreground">Cargando datos...</p>
        ) : activeTab === "wip" ? (
          <WorkInProgressView
            summary={profitabilitySummary}
            periodLabel={periodLabel}
            periodYear={periodYear}
            cutoffMonth={cutoffMonth}
            exchangeRates={ogcExchangeRates}
          />
        ) : (
          <ProjectProfitabilityView
            summary={profitabilitySummary}
            currentMonthLabel={currentMonthLabel}
          />
        )}
      </div>
    </div>
  );
}
