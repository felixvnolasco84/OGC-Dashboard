import type { Id } from "../../../convex/_generated/dataModel";
import type { OgcInvoiceProof } from "@/lib/ogcInvoiceEvidence";
import type { TopVariancePartida } from "@/components/Charts/TopVariancePartidasTable";

export type PnlTab = "pnl" | "wip" | "profitability" | "control";
export type PnlRowType = "section" | "line" | "subtotal" | "metric";

export type PnlMonth = {
  key: string;
  label: string;
};

export type PnlRow = {
  label: string;
  type: PnlRowType;
  values?: number[];
  percentages?: number[];
  totalPercentage?: number;
};

export type CollectedIncomeRecord = {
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

export type IncomeHistoryScope = "cutoff" | "all";

export type ProfitabilityProject = {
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

export type ProfitabilityStructureRow = {
  key: string;
  label: string;
  amount: number;
};

export type PnlMonthlyMovement = {
  honorarios: number;
  indirectos: number;
  indirectosLegacyCosto?: number;
  costosRealesIndirectos?: number;
  saldoIndirectos?: number;
  costosDirectosObra?: number;
  structureBreakdown: Record<string, number>;
  informativeBreakdown?: { siroc: number; ivaRetenciones: number };
};

export type DesarrolloOption = {
  _id: Id<"desarrollos">;
  nombre: string;
  ubicacion?: string;
};

export type OgcLedgerMovement = {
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

export type LedgerDraft = {
  tipo: string;
  categoria: string;
  monto: string;
  fecha: string;
  proyecto: string;
  descripcion: string;
  moneda: string;
  tipo_cambio: string;
};

export type LedgerAction = "void" | "duplicate" | "reconcile";

export type TaxSettings = {
  isr: number;
  ptu: number;
};

export type PnlQueryParams = {
  periodYear: number;
  cutoffMonth: number;
  usdToMxn: number;
  eurToMxn: number;
  locationKey?: string;
};

export type ControlQueryParams = {
  usdToMxn: number;
  eurToMxn: number;
  locationKey?: string;
};

export type ControlProgramStatus =
  | "no_schedule"
  | "completed"
  | "delayed"
  | "in_progress"
  | "pending";

export type ControlProgramPartida = {
  id: string;
  partida: string;
  presupuesto: number;
  pagado: number;
  fechaInicio: string | null;
  fechaFin: string | null;
  extensionFin: string | null;
  avanceReal: number;
  financiero: number;
  isComplete: boolean;
  isDelayed: boolean;
  programStatus: ControlProgramStatus;
};

export type ControlProgramProject = {
  id: string;
  nombre: string;
  status: string;
  hasSchedule: boolean;
  fechaInicio: string | null;
  fechaFin: string | null;
  extensionFin: string | null;
  presupuesto: number;
  pagado: number;
  avanceReal: number;
  financiero: number;
  isComplete: boolean;
  isDelayed: boolean;
  delayedPartidasCount: number;
  totalPartidasCount: number;
  programStatus: ControlProgramStatus;
  partidas: ControlProgramPartida[];
};

export type ControlProgramSummary = {
  totalProjects: number;
  projectsWithSchedule: number;
  projectsWithoutSchedule: number;
  delayedProjectsCount: number;
  delayedPartidasCount: number;
  overallProgressPercent: number;
  projects: ControlProgramProject[];
};

export type ControlSummary = {
  projectCount: number;
  currency: string;
  budget: {
    presupuestoAprobado: number;
    gastoTotal: number;
    porGastar: number;
    indirectosMonto: number;
    honorariosMonto: number;
  };
  earnedValue: {
    approvedBudget: number;
    physicalProgressPercent: number;
    earnedValue: number;
    actualCost: number;
    cpi: number | null;
    eac: number | null;
  };
  progressChartData: Array<{
    date: string;
    gastoTotal: number;
  }>;
  projectedSeries: Array<{
    date: string;
    amount: number;
  }>;
  topVariancePartidas: TopVariancePartida[];
  programaGeneral: ControlProgramSummary;
};

export type ProfitabilitySummary = {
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

export type PnlSummary = {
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

export type AnnualPnlTotals = Pick<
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

export const PNL_TABS: Array<{ id: PnlTab; label: string }> = [
  { id: "pnl", label: "P&L Mensual" },
  { id: "wip", label: "Work in progress" },
  { id: "profitability", label: "Project profitability" },
  { id: "control", label: "Control" },
];

export const MONTH_LABELS = [
  "Ene",
  "Feb",
  "Mar",
  "Abr",
  "May",
  "Jun",
  "Jul",
  "Ago",
  "Sep",
  "Oct",
  "Nov",
  "Dic",
];

export const DEFAULT_TAX_SETTINGS: TaxSettings = {
  isr: 0,
  ptu: 0,
};

export const TAX_SETTINGS_STORAGE_KEY = "ogc:pnl:tax-settings";
export const DEFAULT_USD_TO_MXN = 17;
export const DEFAULT_EUR_TO_MXN = 18.5;
export const DETAIL_TEXT_CLASS = "text-subtle-foreground";
export const SOFT_HIGHLIGHT_CLASS = "bg-muted/40";
export const STRONG_HIGHLIGHT_CLASS = "bg-muted";
export const OTHER_STRUCTURE_LABEL =
  "OTROS (SERVICIOS, OPERACIÓN OFICINA, COMISIONES)";

export const DEFAULT_STRUCTURE_GROUPS = [
  { key: "indirectos_reales", label: "COSTOS REALES DE INDIRECTOS" },
  { key: "nomina", label: "NOMINA" },
  { key: "cargas_sociales", label: "CARGAS SOCIALES ADMN (IMSS, ISN, INFONAVIT)" },
  { key: "transporte", label: "TRANSPORTE" },
  { key: "renta", label: "RENTA" },
  { key: "otros", label: OTHER_STRUCTURE_LABEL },
];

export const getStructureGroupLabel = (group: { key: string; label: string }) =>
  group.key === "otros" ? OTHER_STRUCTURE_LABEL : group.label;

export const LEDGER_TYPES = ["ingreso", "costo_estructura", "informativo"];
export const LEDGER_CATEGORIES = [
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
