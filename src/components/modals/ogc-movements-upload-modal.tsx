import { useId, useMemo, useState, type ChangeEvent, type ReactNode } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { Id } from "../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatCurrency, formatFileSize } from "@/lib/format";
import { cn } from "@/lib/utils";
import { hashFile } from "@/lib/transactionImport";
import { parseOgcExcel } from "@/lib/ogcExcel";
import { getOgcTypeLabel, normalizeOgcClassification, type OgcMovementType } from "../../../convex/ogcClassificationRules";
import { OGC_INVOICE_FILE_ACCEPT, uploadOgcInvoiceProof, validateOgcInvoiceFile } from "@/lib/ogcInvoiceEvidence";
import { AlertTriangle, CheckCircle2, Copy, FileSpreadsheet, FileText, Image, Loader2, Paperclip, Plus, Trash2, Upload, X } from "lucide-react";
import { toast } from "sonner";

type ExchangeRateMode = "pnl" | "manual";
type DeliveryNoteStatus = "none" | "parcial" | "completa";
type UploadedDeliveryNoteStatus = Exclude<DeliveryNoteStatus, "none">;
type DeliveryNoteFile = {
  id: string;
  file: File;
};

type DeliveryNoteDocument = {
  storage_id: Id<"_storage">;
  nombre: string;
  type: string;
  size: number;
  uploaded_at: number;
};

type DesarrolloOption = {
  _id: Id<"desarrollos">;
  nombre: string;
};

type OgcUploadMovement = {
  rowIndex: number;
  captura_token?: string;
  tipo: OgcMovementType;
  categoria: string;
  monto: number;
  fecha: string;
  proyecto_nombre?: string;
  descripcion?: string;
  moneda: string;
  tipo_cambio?: number;
  factura_referencia?: string;
  nota_recepcion_status?: UploadedDeliveryNoteStatus;
  nota_recepcion_storage_id?: Id<"_storage">;
  nota_recepcion_nombre?: string;
  nota_recepcion_type?: string;
  nota_recepcion_size?: number;
  nota_recepcion_uploaded_at?: number;
  nota_recepcion_documentos?: DeliveryNoteDocument[];
};

type OgcUploadResult = {
  success: boolean;
  message?: string;
  fileName?: string;
  summary?: {
    totalRows: number;
    validRows: number;
    errors: number;
    totalAmount: number;
    ingresos: number;
    costosEstructura: number;
  };
  movimientos?: OgcUploadMovement[];
  errors?: Array<{ row: number; error: string }>;
};

type PreparedMovement = {
  tipo: OgcMovementType;
  categoria: string;
  monto: number;
  fecha: string;
  descripcion?: string;
  moneda: string;
  tipo_cambio?: number;
  proyecto?: Id<"desarrollos">;
  archivo_origen?: string;
  fila_origen?: number;
  captura_token?: string;
  factura_referencia?: string;
  nota_recepcion_status?: UploadedDeliveryNoteStatus;
  nota_recepcion_storage_id?: Id<"_storage">;
  nota_recepcion_nombre?: string;
  nota_recepcion_type?: string;
  nota_recepcion_size?: number;
  nota_recepcion_uploaded_at?: number;
  nota_recepcion_documentos?: DeliveryNoteDocument[];
};

type ValidationReport = {
  valid: PreparedMovement[];
  errors: Array<{ row: number; message: string }>;
  missingProjects: string[];
  totalAmount: number;
  ingresos: number;
  costosEstructura: number;
};

type BulkPreflight = {
  validRows: number[];
  duplicateRows: number[];
  rejectedRows: number[];
};

type ExcelPreviewState = {
  fileName: string;
  fileHash: string;
  movements: OgcUploadMovement[];
  report: ValidationReport;
  preflight: BulkPreflight;
  parserErrors: Array<{ row: number; message: string }>;
};

type ExistingOgcMovement = {
  tipo: string;
  categoria?: string;
  monto: number;
  fecha: string;
  moneda?: string;
  tipo_cambio?: number;
  proyecto?: Id<"desarrollos">;
  status?: string;
};

type PnlPeriodFilter = {
  year: number;
  cutoffMonth: number;
};

type ImpactTotals = {
  currentIngresos: number;
  currentCostos: number;
  incomingIngresos: number;
  incomingCostos: number;
  projectedIngresos: number;
  projectedCostos: number;
};

type ImpactGroupRow = ImpactTotals & {
  key: string;
  label: string;
};

type ExcelImpactReport = {
  totals: ImpactTotals;
  byProject: ImpactGroupRow[];
  byCategory: ImpactGroupRow[];
  inPeriodCount: number;
  outOfPeriodCount: number;
  outOfPeriodAmount: number;
};

type EditableMovementRow = {
  id: string;
  tipo: OgcMovementType;
  categoria: string;
  monto: string;
  fecha: string;
  proyecto: Id<"desarrollos"> | "empresa";
  descripcion: string;
  moneda: string;
  tipo_cambio_mode: ExchangeRateMode;
  tipo_cambio: string;
  factura_referencia: string;
  factura_file: File | null;
  nota_recepcion_status: DeliveryNoteStatus;
  nota_recepcion_files: DeliveryNoteFile[];
};

type ExchangeRateSettings = {
  USD: number;
  EUR: number;
};

type UploadedDeliveryNote = {
  status: UploadedDeliveryNoteStatus;
  documentos: DeliveryNoteDocument[];
};

const MAX_DELIVERY_NOTE_FILE_SIZE = 20 * 1024 * 1024;
const MAX_EXCEL_FILE_SIZE = 20 * 1024 * 1024;
const MAX_DELIVERY_NOTE_FILES_PER_ROW = 8;
const DELIVERY_NOTE_IMAGE_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif", ".gif", ".bmp", ".tif", ".tiff"];
const DELIVERY_NOTE_ACCEPT = [
  "image/*",
  "application/pdf",
  ".pdf",
  ...DELIVERY_NOTE_IMAGE_EXTENSIONS,
].join(",");

const CATEGORIES = [
  "HONORARIOS",
  "INDIRECTOS",
  "NOMINA",
  "CARGAS SOCIALES ADMN (IMSS, ISN, INFONAVIT)",
  "TRANSPORTE",
  "RENTA",
  "OTROS",
  "DISP HONORARIOS",
  "CARGA SOCIAL OBRA (SIROC-RECUPERABLE)",
  "FLUJO FISCAL (IVA + RETENCIONES)",
];
const MONTH_LABELS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const EMPTY_PREFLIGHT: BulkPreflight = { validRows: [], duplicateRows: [], rejectedRows: [] };
const EMPTY_IMPACT_TOTALS: ImpactTotals = {
  currentIngresos: 0,
  currentCostos: 0,
  incomingIngresos: 0,
  incomingCostos: 0,
  projectedIngresos: 0,
  projectedCostos: 0,
};

const normalizeLookupText = (value?: string) => {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
};

const isCompanyObraValue = (value?: string) => {
  const normalized = normalizeLookupText(value);
  return !normalized || normalized === "empresa";
};

const normalizeDate = (value?: string) => {
  const raw = String(value || "").trim();
  if (!raw) return "";

  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const [year, month, day] = raw.split("-");
    return `${day}/${month}/${year}`;
  }

  const slashMatch = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (slashMatch) {
    const day = slashMatch[1].padStart(2, "0");
    const month = slashMatch[2].padStart(2, "0");
    const year = slashMatch[3].length === 2 ? `20${slashMatch[3]}` : slashMatch[3];
    return `${day}/${month}/${year}`;
  }

  return raw;
};

const isValidDate = (value: string) => {
  const match = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return false;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const parsed = new Date(year, month - 1, day);
  return parsed.getFullYear() === year && parsed.getMonth() === month - 1 && parsed.getDate() === day;
};

const parseAmount = (value?: string | number) => {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;

  const raw = String(value || "")
    .trim()
    .replace(/\s|\u00a0/g, "")
    .replace(/[$%]/g, "");

  const isParenthesizedNegative = raw.startsWith("(") && raw.endsWith(")");
  const cleaned = raw.replace(/[()]/g, "").replace(/[^0-9.,-]/g, "");
  const lastComma = cleaned.lastIndexOf(",");
  const lastDot = cleaned.lastIndexOf(".");
  let normalized = cleaned;

  if (lastComma !== -1 && lastDot !== -1) {
    const decimalSeparator = lastComma > lastDot ? "," : ".";
    const groupSeparator = decimalSeparator === "," ? "." : ",";
    normalized = cleaned.replace(new RegExp(`\\${groupSeparator}`, "g"), "").replace(decimalSeparator, ".");
  } else if (lastComma !== -1) {
    normalized = cleaned.replace(/\./g, "").replace(",", ".");
  } else if ((cleaned.match(/\./g) || []).length > 1) {
    normalized = cleaned.replace(/\.(?=.*\.)/g, "");
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return 0;
  return isParenthesizedNegative ? -Math.abs(parsed) : parsed;
};

const formatMxn = (value: number) => formatCurrency(value);

const formatPeriodLabel = (period?: PnlPeriodFilter) => {
  if (!period) return "todos los movimientos";
  return `${MONTH_LABELS[0]}–${MONTH_LABELS[period.cutoffMonth - 1]} ${period.year}`;
};

const convertMovementToMxn = (
  monto: number,
  moneda: string | undefined,
  tipoCambio: number | undefined,
  rates: ExchangeRateSettings
) => {
  const amount = Math.abs(Number.isFinite(monto) ? monto : 0);
  const currency = (moneda || "MXN").toUpperCase();
  if (currency === "USD") return amount * (tipoCambio && tipoCambio > 0 ? tipoCambio : rates.USD);
  if (currency === "EUR") return amount * (tipoCambio && tipoCambio > 0 ? tipoCambio : rates.EUR);
  return amount;
};

const isFechaInPeriod = (fecha: string, period?: PnlPeriodFilter) => {
  if (!period) return true;
  const normalized = normalizeDate(fecha);
  const match = normalized.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return false;
  const month = Number(match[2]);
  const year = Number(match[3]);
  return year === period.year && month >= 1 && month <= period.cutoffMonth;
};

const addImpactAmount = (totals: ImpactTotals, tipo: string, amount: number, bucket: "current" | "incoming") => {
  if (tipo === "informativo") return;
  const isIngreso = tipo === "ingreso";
  if (bucket === "current") {
    if (isIngreso) totals.currentIngresos += amount;
    else totals.currentCostos += amount;
    return;
  }
  if (isIngreso) totals.incomingIngresos += amount;
  else totals.incomingCostos += amount;
};

const finalizeImpactTotals = (totals: ImpactTotals): ImpactTotals => ({
  ...totals,
  projectedIngresos: totals.currentIngresos + totals.incomingIngresos,
  projectedCostos: totals.currentCostos + totals.incomingCostos,
});

const getOrCreateImpactRow = (rows: Map<string, ImpactGroupRow>, key: string, label: string) => {
  const existing = rows.get(key);
  if (existing) return existing;
  const created: ImpactGroupRow = { key, label, ...EMPTY_IMPACT_TOTALS };
  rows.set(key, created);
  return created;
};

const buildExcelImpact = ({
  existingMovements,
  incoming,
  projectNameById,
  exchangeRates,
  period,
}: {
  existingMovements: ExistingOgcMovement[];
  incoming: PreparedMovement[];
  projectNameById: Map<string, string>;
  exchangeRates: ExchangeRateSettings;
  period?: PnlPeriodFilter;
}): ExcelImpactReport => {
  const totals: ImpactTotals = { ...EMPTY_IMPACT_TOTALS };
  const byProject = new Map<string, ImpactGroupRow>();
  const byCategory = new Map<string, ImpactGroupRow>();
  let inPeriodCount = 0;
  let outOfPeriodCount = 0;
  let outOfPeriodAmount = 0;

  const applyAmount = (
    tipo: string,
    categoria: string,
    proyecto: Id<"desarrollos"> | undefined,
    amount: number,
    bucket: "current" | "incoming"
  ) => {
    addImpactAmount(totals, tipo, amount, bucket);
    const projectKey = proyecto || "empresa";
    const projectLabel = proyecto ? projectNameById.get(proyecto) || "Obra" : "Empresa";
    addImpactAmount(getOrCreateImpactRow(byProject, projectKey, projectLabel), tipo, amount, bucket);
    const categoryKey = `${tipo}:${categoria || "OTROS"}`;
    const categoryLabel = `${categoria || "OTROS"} · ${getOgcTypeLabel(tipo)}`;
    addImpactAmount(getOrCreateImpactRow(byCategory, categoryKey, categoryLabel), tipo, amount, bucket);
  };

  existingMovements.forEach((movement) => {
    if (movement.status && movement.status !== "activo") return;
    if (!isFechaInPeriod(movement.fecha, period)) return;
    const amount = convertMovementToMxn(movement.monto, movement.moneda, movement.tipo_cambio, exchangeRates);
    const classification = normalizeOgcClassification(movement);
    if (classification.tipo) applyAmount(classification.tipo, classification.categoria, movement.proyecto, amount, "current");
  });

  incoming.forEach((movement) => {
    const amount = convertMovementToMxn(movement.monto, movement.moneda, movement.tipo_cambio, exchangeRates);
    if (!isFechaInPeriod(movement.fecha, period)) {
      outOfPeriodCount += 1;
      outOfPeriodAmount += amount;
      return;
    }
    inPeriodCount += 1;
    applyAmount(movement.tipo, movement.categoria || "OTROS", movement.proyecto, amount, "incoming");
  });

  const affected = (rows: Map<string, ImpactGroupRow>) =>
    Array.from(rows.values())
      .filter((row) => row.incomingIngresos !== 0 || row.incomingCostos !== 0)
      .map((row) => ({ ...row, ...finalizeImpactTotals(row) }))
      .sort((a, b) => a.label.localeCompare(b.label, "es"));

  return {
    totals: finalizeImpactTotals(totals),
    byProject: affected(byProject),
    byCategory: affected(byCategory),
    inPeriodCount,
    outOfPeriodCount,
    outOfPeriodAmount,
  };
};

const createMovementRow = (overrides: Partial<EditableMovementRow> = {}): EditableMovementRow => ({
  id: crypto.randomUUID(),
  tipo: "costo_estructura",
  categoria: "OTROS",
  monto: "",
  fecha: new Date().toISOString().slice(0, 10),
  proyecto: "empresa",
  descripcion: "",
  moneda: "MXN",
  tipo_cambio_mode: "pnl",
  tipo_cambio: "",
  factura_referencia: "",
  factura_file: null,
  nota_recepcion_status: "none",
  nota_recepcion_files: [],
  ...overrides,
});

const rowHasUserInput = (row: EditableMovementRow) => {
  return Boolean(
    row.monto.trim() ||
    row.descripcion.trim() ||
    row.proyecto !== "empresa" ||
    row.tipo !== "costo_estructura" ||
    row.categoria !== "OTROS"
    || row.factura_referencia.trim() !== ""
    || Boolean(row.factura_file)
  );
};

const isAcceptedDeliveryNoteFile = (file: File) => {
  const lowerName = file.name.toLowerCase();
  return (
    file.type.startsWith("image/") ||
    file.type === "application/pdf" ||
    lowerName.endsWith(".pdf") ||
    DELIVERY_NOTE_IMAGE_EXTENSIONS.some((extension) => lowerName.endsWith(extension))
  );
};

const isDeliveryNoteImageFile = (file: File) => {
  const lowerName = file.name.toLowerCase();
  return file.type.startsWith("image/") || DELIVERY_NOTE_IMAGE_EXTENSIONS.some((extension) => lowerName.endsWith(extension));
};

const getDeliveryNoteFileKey = (file: File) => {
  return `${file.name.toLowerCase()}-${file.size}-${file.lastModified}`;
};

export function OgcMovementsUploadModal({
  open,
  onOpenChange,
  exchangeRates = { USD: 17, EUR: 18.5 },
  periodYear,
  cutoffMonth,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  exchangeRates?: ExchangeRateSettings;
  periodYear?: number;
  cutoffMonth?: number;
}) {
  const fileInputId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [manualRows, setManualRows] = useState<EditableMovementRow[]>(() => [createMovementRow()]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [result, setResult] = useState<OgcUploadResult | null>(null);
  const [excelPreview, setExcelPreview] = useState<ExcelPreviewState | null>(null);
  const [excelInvoiceEdits, setExcelInvoiceEdits] = useState<Record<number, { referencia: string; file: File | null }>>({});
  const [partialSave, setPartialSave] = useState(false);
  const proyectos = useQuery(api.desarrollos.getAll) as DesarrolloOption[] | undefined;
  const existingMovements = useQuery(
    api.ogc_movimientos.getAll,
    open ? { includeInactive: false } : "skip"
  ) as ExistingOgcMovement[] | undefined;
  const generateOgcUploadUrl = useMutation(api.ogc_movimientos.generateUploadUrl);
  const startOgcImport = useMutation(api.ogc_movimientos.startImport);
  const attachOgcImportFile = useMutation(api.ogc_movimientos.attachImportFile);
  const completeOgcImport = useMutation(api.ogc_movimientos.completeImport);
  const failOgcImport = useMutation(api.ogc_movimientos.failImport);
  const validateBulkCreateMovements = useMutation(api.ogc_movimientos.validateBulkCreate);
  const bulkCreateMovements = useMutation(api.ogc_movimientos.bulkCreate);
  const setInvoiceEvidence = useMutation(api.ogc_movimientos.setInvoiceEvidence);
  const pnlPeriod = useMemo<PnlPeriodFilter | undefined>(() => {
    if (!periodYear || !cutoffMonth) return undefined;
    return { year: periodYear, cutoffMonth };
  }, [periodYear, cutoffMonth]);

  const projectLookup = useMemo(() => {
    const lookup = new Map<string, Id<"desarrollos">>();
    proyectos?.forEach((proyecto) => {
      lookup.set(normalizeLookupText(proyecto.nombre), proyecto._id);
    });
    return lookup;
  }, [proyectos]);

  const projectNameById = useMemo(() => {
    const lookup = new Map<string, string>();
    proyectos?.forEach((proyecto) => {
      lookup.set(proyecto._id, proyecto.nombre);
    });
    return lookup;
  }, [proyectos]);

  const resetState = () => {
    setFile(null);
    setManualRows([createMovementRow()]);
    setResult(null);
    setExcelPreview(null);
    setExcelInvoiceEdits({});
    setPartialSave(false);
  };

  const getConfiguredExchangeRate = (currency?: string) => {
    const normalizedCurrency = (currency || "MXN").toUpperCase();
    if (normalizedCurrency === "USD") return Number.isFinite(exchangeRates.USD) && exchangeRates.USD > 0 ? exchangeRates.USD : 0;
    if (normalizedCurrency === "EUR") return Number.isFinite(exchangeRates.EUR) && exchangeRates.EUR > 0 ? exchangeRates.EUR : 0;
    return 0;
  };

  const handleClose = (nextOpen: boolean) => {
    if (isProcessing) return;
    if (!nextOpen) resetState();
    onOpenChange(nextOpen);
  };

  const validateMovements = (movements: OgcUploadMovement[], sourceName?: string): ValidationReport => {
    const errors: ValidationReport["errors"] = [];
    const missingProjects = new Set<string>();
    const valid: PreparedMovement[] = [];

    movements.forEach((movement) => {
      const rowErrors: string[] = [];
      const classification = normalizeOgcClassification(movement);
      if (!classification.tipo) rowErrors.push("Tipo de movimiento invalido");
      const monto = Math.abs(safeAmount(movement.monto));
      const fecha = normalizeDate(movement.fecha);
      const moneda = (movement.moneda || "MXN").toUpperCase();
      const tipoCambio = safeAmount(movement.tipo_cambio || getConfiguredExchangeRate(moneda));
      const projectName = normalizeLookupText(movement.proyecto_nombre);
      const isCompanyRow = isCompanyObraValue(movement.proyecto_nombre);
      const proyecto = isCompanyRow ? undefined : projectLookup.get(projectName);

      if (monto <= 0) rowErrors.push("Monto invalido");
      if (!isValidDate(fecha)) rowErrors.push("Fecha invalida");
      if (moneda !== "MXN" && tipoCambio <= 0) rowErrors.push("Tipo de cambio requerido");
      if (movement.factura_referencia && movement.factura_referencia.trim().length > 120) {
        rowErrors.push("Referencia de factura demasiado larga");
      }
      if (!isCompanyRow && !proyecto) {
        missingProjects.add(movement.proyecto_nombre || "Sin nombre");
        rowErrors.push("Obra no encontrada");
      }

      if (rowErrors.length > 0 || !classification.tipo) {
        errors.push({ row: movement.rowIndex, message: rowErrors.join(", ") });
        return;
      }

      valid.push({
        tipo: classification.tipo,
        categoria: classification.categoria,
        monto,
        fecha,
        descripcion: movement.descripcion || undefined,
        factura_referencia: classification.tipo === "ingreso" ? movement.factura_referencia?.trim() || undefined : undefined,
        moneda,
        tipo_cambio: moneda === "MXN" ? undefined : tipoCambio,
        proyecto,
        archivo_origen: sourceName,
        fila_origen: movement.rowIndex,
        captura_token: movement.captura_token,
        nota_recepcion_status: movement.nota_recepcion_status,
        nota_recepcion_storage_id: movement.nota_recepcion_storage_id,
        nota_recepcion_nombre: movement.nota_recepcion_nombre,
        nota_recepcion_type: movement.nota_recepcion_type,
        nota_recepcion_size: movement.nota_recepcion_size,
        nota_recepcion_uploaded_at: movement.nota_recepcion_uploaded_at,
        nota_recepcion_documentos: movement.nota_recepcion_documentos,
      });
    });

    return {
      valid,
      errors,
      missingProjects: Array.from(missingProjects),
      totalAmount: valid.reduce((sum, movement) => sum + movement.monto, 0),
      ingresos: valid.filter((movement) => movement.tipo === "ingreso").length,
      costosEstructura: valid.filter((movement) => movement.tipo === "costo_estructura").length,
    };
  };

  const safeAmount = (value: number) => {
    return Number.isFinite(value) ? value : 0;
  };

  const rowsToMovements = (
    rows: EditableMovementRow[],
    uploadedNotes = new Map<string, UploadedDeliveryNote>()
  ): OgcUploadMovement[] => {
    return rows.flatMap((row, index) => {
      if (!rowHasUserInput(row)) return [];

      const uploadedNote = uploadedNotes.get(row.id);
      const primaryDocument = uploadedNote?.documentos[0];

      return [{
        rowIndex: index + 1,
        captura_token: row.id,
        tipo: row.tipo,
        categoria: row.categoria,
        monto: Math.abs(parseAmount(row.monto)),
        fecha: normalizeDate(row.fecha),
        proyecto_nombre: row.proyecto === "empresa" ? "" : projectNameById.get(row.proyecto) || "",
        descripcion: row.descripcion.trim(),
        factura_referencia: row.tipo === "ingreso" ? row.factura_referencia.trim() || undefined : undefined,
        moneda: row.moneda,
        tipo_cambio: row.moneda === "MXN"
          ? undefined
          : row.tipo_cambio_mode === "pnl"
            ? getConfiguredExchangeRate(row.moneda)
            : parseAmount(row.tipo_cambio),
        nota_recepcion_status: uploadedNote?.status,
        nota_recepcion_storage_id: primaryDocument?.storage_id,
        nota_recepcion_nombre: primaryDocument?.nombre,
        nota_recepcion_type: primaryDocument?.type,
        nota_recepcion_size: primaryDocument?.size,
        nota_recepcion_uploaded_at: primaryDocument?.uploaded_at,
        nota_recepcion_documentos: uploadedNote?.documentos,
      }];
    });
  };

  const updateManualRow = <K extends keyof EditableMovementRow>(
    id: string,
    key: K,
    value: EditableMovementRow[K]
  ) => {
    setManualRows((currentRows) =>
      currentRows.map((row) => {
        if (row.id !== id) return row;
        const updated = { ...row, [key]: value };
        const classification = normalizeOgcClassification(updated);
        return {
          ...updated,
          tipo: classification.tipo || updated.tipo,
          categoria: classification.categoria,
          ...(classification.tipo !== "ingreso" ? { factura_referencia: "", factura_file: null } : {}),
        };
      })
    );
  };

  const addManualRow = () => {
    const lastRow = manualRows[manualRows.length - 1];
    setManualRows((currentRows) => [
      ...currentRows,
      createMovementRow({
        tipo: lastRow?.tipo || "costo_estructura",
        categoria: lastRow?.categoria || "OTROS",
        fecha: lastRow?.fecha || new Date().toISOString().slice(0, 10),
        moneda: lastRow?.moneda || "MXN",
        tipo_cambio_mode: lastRow?.tipo_cambio_mode || "pnl",
        tipo_cambio: lastRow?.tipo_cambio || "",
      }),
    ]);
  };

  const duplicateManualRow = (row: EditableMovementRow) => {
    setManualRows((currentRows) => {
      const index = currentRows.findIndex((currentRow) => currentRow.id === row.id);
      const duplicate = createMovementRow({
        ...row,
        id: crypto.randomUUID(),
        nota_recepcion_status: "none",
        nota_recepcion_files: [],
        factura_referencia: "",
        factura_file: null,
      });

      if (index === -1) return [...currentRows, duplicate];
      return [
        ...currentRows.slice(0, index + 1),
        duplicate,
        ...currentRows.slice(index + 1),
      ];
    });
  };

  const addManualRowDeliveryNotes = (id: string, files: File[]) => {
    setManualRows((currentRows) =>
      currentRows.map((row) => {
        if (row.id !== id) return row;
        const existingKeys = new Set(row.nota_recepcion_files.map((item) => getDeliveryNoteFileKey(item.file)));
        const availableSlots = Math.max(MAX_DELIVERY_NOTE_FILES_PER_ROW - row.nota_recepcion_files.length, 0);
        const seenKeys = new Set(existingKeys);
        const nextFiles = files
          .filter((file) => {
            const key = getDeliveryNoteFileKey(file);
            if (seenKeys.has(key)) return false;
            seenKeys.add(key);
            return true;
          })
          .slice(0, availableSlots)
          .map((file) => ({ id: crypto.randomUUID(), file }));

        return {
          ...row,
          nota_recepcion_files: [...row.nota_recepcion_files, ...nextFiles],
          nota_recepcion_status: nextFiles.length > 0 && row.nota_recepcion_status === "none" ? "completa" : row.nota_recepcion_status,
        };
      })
    );
  };

  const removeManualRowDeliveryNote = (rowId: string, noteId?: string) => {
    setManualRows((currentRows) =>
      currentRows.map((row) => {
        if (row.id !== rowId) return row;
        const nextFiles = noteId
          ? row.nota_recepcion_files.filter((note) => note.id !== noteId)
          : [];

        return {
          ...row,
          nota_recepcion_files: nextFiles,
          nota_recepcion_status: nextFiles.length > 0 ? row.nota_recepcion_status : "none",
        };
      })
    );
  };

  const handleDeliveryNoteFileChange = (id: string, event: ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = Array.from(event.target.files || []);
    event.target.value = "";

    if (selectedFiles.length === 0) return;
    const invalidFiles = selectedFiles.filter((file) => !isAcceptedDeliveryNoteFile(file));
    if (invalidFiles.length > 0) {
      toast.error("Archivo invalido", {
        description: invalidFiles.length === 1
          ? `${invalidFiles[0].name} no es foto o PDF.`
          : `${invalidFiles.length} archivos no son fotos o PDFs.`,
      });
      return;
    }
    const oversizedFiles = selectedFiles.filter((file) => file.size > MAX_DELIVERY_NOTE_FILE_SIZE);
    if (oversizedFiles.length > 0) {
      toast.error("Archivo demasiado grande", {
        description: `Cada nota debe pesar maximo ${formatFileSize(MAX_DELIVERY_NOTE_FILE_SIZE)}.`,
      });
      return;
    }

    const currentRow = manualRows.find((row) => row.id === id);
    const currentCount = currentRow?.nota_recepcion_files.length || 0;
    if (currentCount >= MAX_DELIVERY_NOTE_FILES_PER_ROW) {
      toast.warning("Limite de documentos", {
        description: `Puedes adjuntar hasta ${MAX_DELIVERY_NOTE_FILES_PER_ROW} documentos por concepto.`,
      });
      return;
    }

    const filesToAdd = selectedFiles.slice(0, MAX_DELIVERY_NOTE_FILES_PER_ROW - currentCount);
    if (filesToAdd.length < selectedFiles.length) {
      toast.warning("Se omitieron algunos archivos", {
        description: `Solo se agregaron ${filesToAdd.length} por el limite de ${MAX_DELIVERY_NOTE_FILES_PER_ROW} documentos.`,
      });
    }

    addManualRowDeliveryNotes(id, filesToAdd);
  };

  const handleManualInvoiceFileChange = (id: string, event: ChangeEvent<HTMLInputElement>) => {
    const selectedFile = event.target.files?.[0];
    event.target.value = "";
    if (!selectedFile) return;
    const error = validateOgcInvoiceFile(selectedFile);
    if (error) {
      toast.error(error);
      return;
    }
    updateManualRow(id, "factura_file", selectedFile);
  };

  const uploadManualRowNotes = async (rows: EditableMovementRow[]) => {
    const uploadedNotes = new Map<string, UploadedDeliveryNote>();

    for (const row of rows) {
      if (row.nota_recepcion_files.length === 0 || row.nota_recepcion_status === "none") continue;
      const documentos: DeliveryNoteDocument[] = [];

      for (const note of row.nota_recepcion_files) {
        const uploadUrl = await generateOgcUploadUrl();
        const uploadResult = await fetch(uploadUrl, {
          method: "POST",
          headers: { "Content-Type": note.file.type || "application/octet-stream" },
          body: note.file,
        });

        if (!uploadResult.ok) {
          throw new Error(`No se pudo subir ${note.file.name}.`);
        }

        const { storageId } = await uploadResult.json();
        documentos.push({
          storage_id: storageId as Id<"_storage">,
          nombre: note.file.name,
          type: note.file.type || "application/octet-stream",
          size: note.file.size,
          uploaded_at: Date.now(),
        });
      }

      uploadedNotes.set(row.id, {
        status: row.nota_recepcion_status,
        documentos,
      });
    }

    return uploadedNotes;
  };

  const removeManualRow = (id: string) => {
    setManualRows((currentRows) => {
      const nextRows = currentRows.filter((row) => row.id !== id);
      return nextRows.length > 0 ? nextRows : [createMovementRow()];
    });
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const selectedFile = event.target.files?.[0];
    if (!selectedFile) return;

    const extension = selectedFile.name.toLowerCase().slice(selectedFile.name.lastIndexOf("."));
    if (![".xlsx", ".xls", ".xlsm"].includes(extension)) {
      toast.error("Archivo invalido", { description: "Sube un Excel .xlsx, .xls o .xlsm." });
      event.target.value = "";
      return;
    }
    if (selectedFile.size > MAX_EXCEL_FILE_SIZE) {
      toast.error("Archivo demasiado grande", {
        description: `El Excel debe pesar maximo ${formatFileSize(MAX_EXCEL_FILE_SIZE)}.`,
      });
      event.target.value = "";
      return;
    }

    setFile(selectedFile);
    setResult(null);
    setExcelPreview(null);
    setExcelInvoiceEdits({});
    event.target.value = "";
  };

  const parseFile = async (selectedFile: File): Promise<OgcUploadResult> => {
    const parsed = await parseOgcExcel(await selectedFile.arrayBuffer());
    if (!parsed.movimientos.length && !parsed.errors.length) throw new Error("El Excel no contiene movimientos.");
    return parsed;
  };

  const runBulkPreflight = async (
    movements: PreparedMovement[],
    fileHash: string
  ): Promise<BulkPreflight> => {
    if (movements.length === 0) return { ...EMPTY_PREFLIGHT };

    const preflight: BulkPreflight = { validRows: [], duplicateRows: [], rejectedRows: [] };
    const chunkSize = 100;
    for (let index = 0; index < movements.length; index += chunkSize) {
      const chunk = movements.slice(index, index + chunkSize);
      const result = await validateBulkCreateMovements({
        movimientos: chunk,
        allow_repeated_rows: true,
        file_hash: fileHash,
      });
      preflight.validRows.push(...result.validRows);
      preflight.duplicateRows.push(...result.duplicateRows);
      preflight.rejectedRows.push(...result.rejectedRows);
    }
    return preflight;
  };

  const saveValidatedMovements = async (
    report: ValidationReport,
    importacionId?: Id<"ogc_movimientos_importaciones">,
    parserErrorCount = 0,
    invoiceFiles = new Map<number, File>()
  ) => {
    if (report.valid.length === 0) {
      throw new Error("No hay movimientos validos para guardar.");
    }

    let createdCount = 0;
    let duplicateCount = 0;
    let resumedCount = 0;
    let rejectedCount = 0;
    const savedRows = new Map<number, { id: Id<"ogc_movimientos">; has_comprobante: boolean; comprobante_nombre?: string; comprobante_size?: number; factura_referencia?: string }>();
    const chunkSize = 100;
    try {
      const rowsToCreate = report.valid;
      for (let index = 0; index < rowsToCreate.length; index += chunkSize) {
        const chunk = rowsToCreate.slice(index, index + chunkSize);
        const created = await bulkCreateMovements({ movimientos: chunk, importacion_id: importacionId });
        createdCount += created.created;
        duplicateCount += created.skippedDuplicates || 0;
        resumedCount += created.alreadyImported || 0;
        rejectedCount += created.rejected || 0;
        for (const item of created.rowResults) {
          savedRows.set(item.row, { id: item.id, has_comprobante: item.has_comprobante, comprobante_nombre: item.comprobante_nombre, comprobante_size: item.comprobante_size, factura_referencia: item.factura_referencia });
        }
      }

      for (const movement of report.valid) {
        if (movement.tipo !== "ingreso" || movement.fila_origen == null) continue;
        const saved = savedRows.get(movement.fila_origen);
        if (!saved || (invoiceFiles.has(movement.fila_origen) && !saved.has_comprobante)) continue;
        const incomingReference = movement.factura_referencia?.trim().replace(/\s+/g, " ") || "";
        const storedReference = saved.factura_referencia?.trim().replace(/\s+/g, " ") || "";
        if (incomingReference !== storedReference) {
          try {
            await setInvoiceEvidence({ id: saved.id, referencia: incomingReference });
          } catch (error) {
            throw new Error(`Fila ${movement.fila_origen}: ${error instanceof Error ? error.message : "No se pudo actualizar la referencia."}`);
          }
          saved.factura_referencia = incomingReference;
        }
      }

      for (const [row, invoiceFile] of invoiceFiles) {
        const saved = savedRows.get(row);
        if (!saved) continue;
        if (saved.has_comprobante && saved.comprobante_nombre === invoiceFile.name && saved.comprobante_size === invoiceFile.size) continue;
        const movement = report.valid.find((item) => item.fila_origen === row);
        if (!movement?.factura_referencia) throw new Error(`Fila ${row}: falta la referencia de factura.`);
        try {
          const comprobante = await uploadOgcInvoiceProof(invoiceFile, generateOgcUploadUrl);
          await setInvoiceEvidence({ id: saved.id, referencia: movement.factura_referencia, comprobante });
        } catch (error) {
          throw new Error(`Fila ${row}: ${error instanceof Error ? error.message : "No se pudo vincular el comprobante."}`);
        }
      }
    } catch (error) {
      if (savedRows.size > 0) setPartialSave(true);
      throw error;
    }

    const skippedDetails = [
      report.errors.length ? `${report.errors.length} filas omitidas` : "",
      report.missingProjects.length ? `${report.missingProjects.length} obras no encontradas` : "",
      duplicateCount ? `${duplicateCount} duplicadas` : "",
      resumedCount ? `${resumedCount} ya guardadas en este intento` : "",
      rejectedCount ? `${rejectedCount} rechazadas` : "",
      report.valid.length - createdCount - duplicateCount - resumedCount - rejectedCount > 0
        ? `${report.valid.length - createdCount - duplicateCount - resumedCount - rejectedCount} no guardadas`
        : "",
    ].filter(Boolean).join(", ");

    if (importacionId) {
      try {
        await completeOgcImport({
          id: importacionId,
          duplicados_omitidos: duplicateCount,
          rechazados: rejectedCount + report.errors.length + parserErrorCount,
        });
      } catch (error) {
        setPartialSave(true);
        throw error;
      }
    }

    toast.success("Carga OGC completada", {
      description: `${createdCount} movimientos guardados${skippedDetails ? `, ${skippedDetails}` : ""}.`,
    });
    resetState();
    onOpenChange(false);
  };

  const handleValidateExcel = async () => {
    if (!file) {
      toast.error("Selecciona un archivo");
      return;
    }

    if (!proyectos || existingMovements === undefined) {
      toast.error("Espera a que carguen las obras y movimientos actuales");
      return;
    }

    setIsProcessing(true);

    try {
      const [parsed, fileHash] = await Promise.all([parseFile(file), hashFile(file)]);
      setResult(parsed);

      const movements = parsed.movimientos || [];
      const excelRows = movements.map((movement) => movement.rowIndex);
      if (excelRows.some((row) => !Number.isInteger(row) || row <= 0) || new Set(excelRows).size !== excelRows.length) {
        throw new Error("El lector devolvió filas sin número único; no es seguro vincular comprobantes.");
      }
      const report = validateMovements(movements, file.name);
      const preflight = await runBulkPreflight(report.valid, fileHash);
      const parserErrors = (parsed.errors || []).map((error) => ({
        row: error.row,
        message: error.error,
      }));

      setExcelPreview({
        fileName: file.name,
        fileHash,
        movements,
        report,
        preflight,
        parserErrors,
      });
      setExcelInvoiceEdits({});

      const createCount = preflight.validRows.length;
      const issueCount = parserErrors.length + report.errors.length + preflight.duplicateRows.length + preflight.rejectedRows.length;
      if (createCount === 0) {
        toast.error("El archivo no tiene movimientos listos para cargar", {
          description: issueCount > 0 ? `${issueCount} observaciones encontradas.` : parsed.message,
        });
      } else if (issueCount > 0) {
        toast.warning("Validacion con observaciones", {
          description: `${createCount} se cargarian, ${issueCount} con error, duplicado o rechazados.`,
        });
      } else {
        toast.success("Archivo validado", {
          description: `${createCount} movimientos listos para cargar.`,
        });
      }
    } catch (error) {
      setExcelPreview(null);
      toast.error("Error al validar el Excel", {
        description: error instanceof Error ? error.message : "Ocurrio un error inesperado.",
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleConfirmExcel = async () => {
    if (!excelPreview || !file) return;

    setIsProcessing(true);
    let importacionId: Id<"ogc_movimientos_importaciones"> | undefined;
    try {
      const report: ValidationReport = {
        ...excelPreview.report,
        valid: excelPreview.report.valid.map((movement) => ({
          ...movement,
          factura_referencia: movement.tipo === "ingreso"
            ? (excelInvoiceEdits[movement.fila_origen || 0]?.referencia ?? movement.factura_referencia)?.trim() || undefined
            : undefined,
        })),
      };
      const invoiceFiles = new Map<number, File>();
      for (const movement of report.valid) {
        const row = movement.fila_origen || 0;
        const edit = excelInvoiceEdits[row];
        if (!edit || movement.tipo !== "ingreso") continue;
        if ((movement.factura_referencia?.length || 0) > 120) throw new Error(`Fila ${row}: la referencia excede 120 caracteres.`);
        if (edit.file) {
          if (!movement.factura_referencia) throw new Error(`Fila ${row}: el comprobante requiere folio o referencia.`);
          const fileError = validateOgcInvoiceFile(edit.file);
          if (fileError) throw new Error(`Fila ${row}: ${fileError}`);
          invoiceFiles.set(row, edit.file);
        }
      }
      const preflight = await runBulkPreflight(report.valid, excelPreview.fileHash);
      if (JSON.stringify(preflight) !== JSON.stringify(excelPreview.preflight)) {
        setExcelPreview({ ...excelPreview, report, preflight });
        toast.info("La referencia cambió la detección de duplicados. Revisa el nuevo resultado y confirma otra vez.");
        return;
      }
      if (preflight.validRows.length === 0) throw new Error("No hay movimientos válidos para guardar.");

      const importStart = await startOgcImport({
        nombre: file.name,
        type: file.type || "application/octet-stream",
        size: file.size,
        file_hash: excelPreview.fileHash,
        total_filas: report.valid.length,
      });
      if (importStart.already_completed) {
        throw new Error("Este archivo ya fue importado anteriormente.");
      }
      if (importStart.already_in_progress) {
        throw new Error("Este archivo ya se esta importando en otra sesion.");
      }
      importacionId = importStart.id;

      if (importStart.needs_upload) {
        const uploadUrl = await generateOgcUploadUrl();
        const uploadResult = await fetch(uploadUrl, {
          method: "POST",
          headers: { "Content-Type": file.type || "application/octet-stream" },
          body: file,
        });
        if (!uploadResult.ok) {
          throw new Error("No se pudo guardar el archivo Excel en Convex.");
        }

        const { storageId } = await uploadResult.json();
        await attachOgcImportFile({
          id: importacionId,
          storage_id: storageId as Id<"_storage">,
        });
      }

      await saveValidatedMovements(
        report,
        importacionId,
        excelPreview.parserErrors.length,
        invoiceFiles
      );
    } catch (error) {
      if (importacionId) {
        await failOgcImport({ id: importacionId }).catch(() => undefined);
      }
      toast.error("Error al cargar movimientos OGC", {
        description: error instanceof Error ? error.message : "Ocurrio un error inesperado.",
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const handlePreviewManual = () => {
    const parsed = rowsToMovements(manualRows);

    if (parsed.length === 0) {
      toast.error("Agrega al menos una fila de movimientos");
      return;
    }

    const report = validateMovements(parsed, "captura masiva");
    if (report.errors.length > 0) {
      toast.warning("Vista previa con advertencias", {
        description: `${report.valid.length} validos, ${report.errors.length} con error.`,
      });
    } else {
      toast.success("Vista previa lista", { description: `${report.valid.length} movimientos validos.` });
    }
  };

  const handleSaveManual = async () => {
    if (!proyectos) {
      toast.error("Espera a que carguen las obras");
      return;
    }

    const preliminaryMovements = rowsToMovements(manualRows);
    const preliminaryReport = validateMovements(preliminaryMovements, "captura masiva");
    setIsProcessing(true);
    try {
      const invoiceFiles = new Map<number, File>();
      manualRows.forEach((row, index) => {
        const rowNumber = index + 1;
        if (row.tipo !== "ingreso" || !row.factura_file) return;
        if (!row.factura_referencia.trim()) throw new Error(`Fila ${rowNumber}: el comprobante requiere folio o referencia.`);
        const fileError = validateOgcInvoiceFile(row.factura_file);
        if (fileError) throw new Error(`Fila ${rowNumber}: ${fileError}`);
        invoiceFiles.set(rowNumber, row.factura_file);
      });
      const preflight = await validateBulkCreateMovements({ movimientos: preliminaryReport.valid });
      const rowsThatWillCreate = new Set(preflight.validRows);
      const existingRows = new Set(preflight.existingRows);
      const rowsReadyToSave = manualRows.filter((row, index) => rowHasUserInput(row) && rowsThatWillCreate.has(index + 1) && !existingRows.has(index + 1));
      const uploadedNotes = await uploadManualRowNotes(rowsReadyToSave);
      const parsed = rowsToMovements(manualRows, uploadedNotes);
      const report = validateMovements(parsed, "captura masiva");
      await saveValidatedMovements(report, undefined, 0, invoiceFiles);
    } catch (error) {
      toast.error("Error al guardar movimientos", {
        description: error instanceof Error ? error.message : "Ocurrio un error inesperado.",
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const manualMovements = rowsToMovements(manualRows);
  const manualReport = validateMovements(manualMovements, "captura masiva");
  const excelImpact = useMemo(() => {
    if (!excelPreview || existingMovements === undefined) return null;
    const rowsToCreate = new Set(excelPreview.preflight.validRows);
    return buildExcelImpact({
      existingMovements,
      incoming: excelPreview.report.valid.filter((movement) => (
        movement.fila_origen != null && rowsToCreate.has(movement.fila_origen)
      )),
      projectNameById,
      exchangeRates,
      period: pnlPeriod,
    });
  }, [excelPreview, existingMovements, projectNameById, exchangeRates, pnlPeriod]);
  const deliveryNoteSummary = useMemo(() => {
    const activeRows = manualRows.filter(rowHasUserInput);
    const total = activeRows.length;
    const complete = activeRows.filter((row) => row.nota_recepcion_files.length > 0 && row.nota_recepcion_status === "completa").length;
    const partial = activeRows.filter((row) => row.nota_recepcion_files.length > 0 && row.nota_recepcion_status === "parcial").length;
    const documents = activeRows.reduce((sum, row) => sum + row.nota_recepcion_files.length, 0);
    const hasAllComplete = total > 0 && complete === total;

    return { total, complete, partial, documents, hasAllComplete };
  }, [manualRows]);

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent data-square-modal="" className={cn(
        "max-h-[90vh] w-[calc(100vw-2rem)] overflow-x-hidden overflow-y-auto sm:w-full",
        excelPreview ? "max-w-5xl" : "max-w-4xl"
      )}>
        <DialogHeader>
          <DialogTitle className="text-2xl font-normal">Cargar movimientos OGC</DialogTitle>
          <DialogDescription>
            Sube ingresos y costos de estructura. Las filas con obra se reflejan en rentabilidad; las filas sin obra quedan solo a nivel empresa.
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="manual" className="min-w-0 space-y-5">
          <TabsList className="rounded-none">
            <TabsTrigger value="manual" className="rounded-none">Captura masiva</TabsTrigger>
            <TabsTrigger value="excel" className="rounded-none">Archivo Excel</TabsTrigger>
          </TabsList>

          <TabsContent value="manual" className="min-w-0 space-y-5">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div className="min-w-0">
                <span className="text-sm font-medium text-foreground">Movimientos manuales</span>
                <p className="mt-1 text-xs text-muted-foreground">
                  Agrega filas editables; selecciona una obra solo cuando el movimiento aplique a una obra especifica.
                  TC P&L: USD {exchangeRates.USD.toLocaleString("es-MX", { maximumFractionDigits: 4 })} / EUR {exchangeRates.EUR.toLocaleString("es-MX", { maximumFractionDigits: 4 })}.
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span
                    className={cn(
                      "h-2.5 w-2.5 rounded-none",
                      deliveryNoteSummary.hasAllComplete
                        ? "bg-success"
                        : deliveryNoteSummary.partial > 0
                          ? "bg-warning"
                          : "bg-disabled"
                    )}
                  />
                  <span>
                    Notas de recepcion: {deliveryNoteSummary.complete}/{deliveryNoteSummary.total} completas
                    {deliveryNoteSummary.partial > 0 ? `, ${deliveryNoteSummary.partial} parciales` : ""}
                    {deliveryNoteSummary.documents > 0 ? `, ${deliveryNoteSummary.documents} archivos` : ""}
                  </span>
                </div>
              </div>
              <Button type="button" variant="outline" onClick={addManualRow} disabled={isProcessing || partialSave}>
                <Plus className="h-4 w-4" />
                Agregar fila
              </Button>
            </div>

            <EditableMovementsTable
              rows={manualRows}
              proyectos={proyectos || []}
              exchangeRates={exchangeRates}
              errors={manualReport.errors}
              disabled={isProcessing || partialSave}
              invoiceDisabled={isProcessing}
              onUpdate={updateManualRow}
              onInvoiceFileChange={handleManualInvoiceFileChange}
              onDeliveryNoteFileChange={handleDeliveryNoteFileChange}
              onRemoveDeliveryNote={removeManualRowDeliveryNote}
              onDuplicate={duplicateManualRow}
              onRemove={removeManualRow}
            />

            {partialSave && <p className="border border-warning-border bg-warning-muted p-3 text-sm text-warning">Algunos movimientos ya se guardaron. Reintenta para vincular los comprobantes pendientes; también podrás hacerlo desde el ledger.</p>}
            <MovementPreview report={manualReport} movements={manualMovements} compact />

            <div className="flex flex-col-reverse gap-3 border-t pt-4 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" onClick={() => handleClose(false)} disabled={isProcessing}>
                Cancelar
              </Button>
              <Button type="button" variant="outline" onClick={handlePreviewManual} disabled={isProcessing || manualRows.length === 0}>
                Vista previa
              </Button>
              <Button type="button" onClick={handleSaveManual} disabled={isProcessing || manualReport.valid.length === 0}>
                {isProcessing ? <><Loader2 className="h-4 w-4 animate-spin" /> Guardando...</> : partialSave ? "Reintentar pendientes" : "Guardar movimientos"}
              </Button>
            </div>
          </TabsContent>

          <TabsContent value="excel" className="min-w-0 space-y-5">
            <div className="space-y-2">
              <Label htmlFor={fileInputId} className="text-sm font-medium">Archivo Excel</Label>
              <div className="border border-dashed border-border-strong p-6">
                {file ? (
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-3 min-w-0">
                      <FileSpreadsheet className="h-8 w-8 text-success" aria-hidden="true" />
                      <div className="min-w-0">
                        <p className="truncate text-sm text-foreground">{file.name}</p>
                        <p className="text-xs text-muted-foreground">{formatFileSize(file.size)}</p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setFile(null);
                        setResult(null);
                        setExcelPreview(null);
                      }}
                      disabled={isProcessing || partialSave}
                    >
                      Cambiar
                    </Button>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-4 text-center">
                    <Upload className="h-10 w-10 text-subtle-foreground" aria-hidden="true" />
                    <div>
                      <p className="text-sm text-foreground">Excel con columnas: tipo, categoria, monto, fecha, obra, descripcion</p>
                      <p className="mt-1 text-xs text-muted-foreground">Obra vacia o “Empresa” queda a nivel empresa. Primero se valida el archivo; no se guarda hasta que confirmes.</p>
                    </div>
                    <Button type="button" variant="outline" onClick={() => document.getElementById(fileInputId)?.click()}>
                      Seleccionar archivo
                    </Button>
                  </div>
                )}
                <input
                  id={fileInputId}
                  type="file"
                  accept=".xlsx,.xls,.xlsm"
                  className="hidden"
                  onChange={handleFileChange}
                />
              </div>
            </div>

            {partialSave && excelPreview && <p className="border border-warning-border bg-warning-muted p-3 text-sm text-warning">Algunas filas ya se guardaron. Reintenta para completar los comprobantes pendientes; los ingresos guardados conservarán su vínculo.</p>}
            {excelPreview && excelImpact ? (
              <ExcelValidationPreview
                preview={excelPreview}
                impact={excelImpact}
                period={pnlPeriod}
                invoiceEdits={excelInvoiceEdits}
                onInvoiceEdit={(row, patch) => setExcelInvoiceEdits((current) => ({
                  ...current,
                  [row]: { ...(current[row] || { referencia: "", file: null }), ...patch },
                }))}
                disabled={isProcessing}
                referenceDisabled={isProcessing}
              />
            ) : result?.summary && !excelPreview ? (
              <div className="border border-border bg-muted p-4 text-sm text-foreground">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:grid-cols-4">
                  <SummaryStat label="Filas validas" value={result.summary.validRows} />
                  <SummaryStat label="Ingresos" value={result.summary.ingresos} />
                  <SummaryStat label="Costos" value={result.summary.costosEstructura} />
                  <SummaryStat label="Errores" value={result.summary.errors} />
                </div>
              </div>
            ) : null}

            <div className="flex flex-col-reverse gap-3 border-t pt-4 sm:flex-row sm:justify-end">
              {excelPreview ? (
                <>
                  <Button type="button" variant="outline" onClick={() => handleClose(false)} disabled={isProcessing}>
                    Cancelar
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setExcelPreview(null)}
                    disabled={isProcessing || partialSave}
                  >
                    Volver
                  </Button>
                  <Button
                    type="button"
                    onClick={handleConfirmExcel}
                    disabled={isProcessing || (excelPreview.preflight.validRows.length === 0 && !excelPreview.report.valid.some((movement) => movement.tipo === "ingreso"))}
                  >
                    {isProcessing
                      ? <><Loader2 className="h-4 w-4 animate-spin" /> Guardando...</>
                      : partialSave ? "Reintentar pendientes" : `Confirmar carga (${excelPreview.preflight.validRows.length})`}
                  </Button>
                </>
              ) : (
                <>
                  <Button type="button" variant="outline" onClick={() => handleClose(false)} disabled={isProcessing}>
                    Cancelar
                  </Button>
                  <Button
                    type="button"
                    onClick={handleValidateExcel}
                    disabled={!file || isProcessing || !proyectos || existingMovements === undefined}
                  >
                    {isProcessing
                      ? <><Loader2 className="h-4 w-4 animate-spin" /> Validando...</>
                      : "Validar archivo"}
                  </Button>
                </>
              )}
            </div>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

function SummaryStat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-lg text-foreground">{value}</p>
    </div>
  );
}

function deltaClass(value: number, invert = false) {
  if (Math.abs(value) < 0.005) return "text-muted-foreground";
  const positive = invert ? value < 0 : value > 0;
  return positive ? "text-success" : "text-danger";
}

function formatDelta(value: number) {
  if (Math.abs(value) < 0.005) return "Sin cambio";
  const sign = value > 0 ? "+" : "";
  return `${sign}${formatMxn(value)}`;
}

function ValueChange({
  current,
  projected,
  invert = false,
}: {
  current: number;
  projected: number;
  invert?: boolean;
}) {
  const delta = projected - current;
  return (
    <div className="min-w-0">
      <p className="text-sm text-foreground">
        <span className="text-muted-foreground">{formatMxn(current)}</span>
        <span className="mx-1.5 text-subtle-foreground" aria-hidden="true">→</span>
        {formatMxn(projected)}
      </p>
      <p className={cn("text-xs", deltaClass(delta, invert))}>{formatDelta(delta)}</p>
    </div>
  );
}

function ExcelValidationPreview({
  preview,
  impact,
  period,
  invoiceEdits,
  onInvoiceEdit,
  disabled,
  referenceDisabled,
}: {
  preview: ExcelPreviewState;
  impact: ExcelImpactReport;
  period?: PnlPeriodFilter;
  invoiceEdits: Record<number, { referencia: string; file: File | null }>;
  onInvoiceEdit: (row: number, patch: Partial<{ referencia: string; file: File | null }>) => void;
  disabled: boolean;
  referenceDisabled: boolean;
}) {
  const createCount = preview.preflight.validRows.length;
  const duplicateCount = preview.preflight.duplicateRows.length;
  const rejectedCount = preview.preflight.rejectedRows.length;
  const validationErrors = [
    ...preview.parserErrors,
    ...preview.report.errors,
    ...preview.preflight.rejectedRows.map((row) => ({ row, message: "Fila rechazada por datos invalidos" })),
  ].filter((error, index, all) => (
    all.findIndex((item) => item.row === error.row && item.message === error.message) === index
  ));
  const duplicateRows = new Set(preview.preflight.duplicateRows);
  const hasBlockingIssues = createCount === 0;
  const hasObservations = validationErrors.length > 0 || duplicateCount > 0 || preview.report.missingProjects.length > 0;
  const duplicateMovements = preview.movements.filter((movement) => duplicateRows.has(movement.rowIndex));

  return (
    <div className="space-y-5">
      <div className={cn(
        "flex items-start gap-2 border p-3 text-sm",
        hasBlockingIssues
          ? "border-danger-border bg-danger-muted text-danger"
          : hasObservations
            ? "border-warning-border bg-warning-muted text-warning"
            : "border-success-border bg-success-muted text-foreground"
      )}>
        {hasBlockingIssues ? (
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        ) : (
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
        )}
        <div>
          <p className="font-medium">
            {hasBlockingIssues
              ? "La carga esta bloqueada"
              : hasObservations
                ? "El archivo se puede cargar con observaciones"
                : "Archivo listo para cargar"}
          </p>
          <p className="mt-1 text-xs">
            Se guardarían {createCount} movimientos nuevos. El impacto corresponde a {formatPeriodLabel(period)}.
            Los informativos se conservan sin afectar el P&L. Los duplicados no modifican valores actuales.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 md:grid-cols-4">
        <div className="border border-border bg-muted p-3">
          <p className="text-xs text-muted-foreground">Se crearian</p>
          <p className="text-lg text-foreground">{createCount}</p>
        </div>
        <div className="border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Duplicados</p>
          <p className="text-lg text-foreground">{duplicateCount}</p>
        </div>
        <div className="border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Con error</p>
          <p className="text-lg text-foreground">{validationErrors.length}</p>
        </div>
        <div className="border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Rechazados</p>
          <p className="text-lg text-foreground">{rejectedCount}</p>
        </div>
      </div>

      <div className="space-y-3">
        <div>
          <p className="text-sm text-foreground">Impacto si se confirma la carga</p>
          <p className="text-xs text-muted-foreground">
            Valores actuales vs proyectados en {formatPeriodLabel(period)}. Montos en MXN.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="border border-border bg-card p-3">
            <p className="text-xs text-muted-foreground">Ingresos</p>
            <ValueChange current={impact.totals.currentIngresos} projected={impact.totals.projectedIngresos} />
          </div>
          <div className="border border-border bg-card p-3">
            <p className="text-xs text-muted-foreground">Costos de estructura</p>
            <ValueChange current={impact.totals.currentCostos} projected={impact.totals.projectedCostos} invert />
          </div>
          <div className="border border-border bg-muted p-3">
            <p className="text-xs text-muted-foreground">Neto (ingresos - costos)</p>
            <ValueChange
              current={impact.totals.currentIngresos - impact.totals.currentCostos}
              projected={impact.totals.projectedIngresos - impact.totals.projectedCostos}
            />
          </div>
        </div>

        {impact.outOfPeriodCount > 0 && (
          <p className="text-xs text-warning">
            {impact.outOfPeriodCount} movimientos ({formatMxn(impact.outOfPeriodAmount)}) se crearian pero no afectan este periodo P&L.
          </p>
        )}
      </div>

      {impact.byProject.length > 0 && (
        <ImpactGroupTable
          title="Obras afectadas"
          rows={impact.byProject}
        />
      )}

      {impact.byCategory.length > 0 && (
        <ImpactGroupTable
          title="Categorias afectadas"
          rows={impact.byCategory}
        />
      )}

      {createCount > 0 && impact.inPeriodCount === 0 && (
        <p className="text-xs text-muted-foreground">
          Los movimientos validos no cambian los totales del periodo actual, pero si se confirman se guardarian en el ledger.
        </p>
      )}

      {validationErrors.length > 0 && (
        <div className="border border-danger-border bg-danger-muted p-3 text-sm text-danger">
          <p className="mb-2 font-medium">Errores de validacion</p>
          <div className="max-h-40 space-y-1 overflow-y-auto">
            {validationErrors.slice(0, 12).map((error) => (
              <p key={`${error.row}-${error.message}`}>Fila {error.row}: {error.message}</p>
            ))}
            {validationErrors.length > 12 && (
              <p>Y {validationErrors.length - 12} errores mas.</p>
            )}
          </div>
        </div>
      )}

      {preview.report.missingProjects.length > 0 && (
        <div className="border border-warning-border bg-warning-muted p-3 text-sm text-warning">
          <p className="font-medium">Obras no encontradas</p>
          <p className="mt-1 text-xs">{preview.report.missingProjects.join(", ")}</p>
        </div>
      )}

      {duplicateMovements.length > 0 && (
        <div className="border border-warning-border bg-warning-muted p-3 text-sm text-warning">
          <p className="font-medium">Duplicados que no se cargaran</p>
          <p className="mt-1 text-xs">
            Filas {duplicateMovements.slice(0, 12).map((movement) => movement.rowIndex).join(", ")}
            {duplicateMovements.length > 12 ? ` y ${duplicateMovements.length - 12} mas` : ""}.
            Estos valores ya existen y permanecen igual.
          </p>
        </div>
      )}

      {preview.movements.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm text-foreground">Filas del archivo</p>
          <MovementPreview
            report={{ ...preview.report, errors: validationErrors }}
            movements={preview.movements}
            duplicateRows={duplicateRows}
            compact={false}
            showSummary={false}
            showErrors={false}
            maxRows={20}
          />
        </div>
      )}
      <ExcelInvoiceEditor
        movements={preview.report.valid.filter((movement) => movement.tipo === "ingreso" && !preview.preflight.rejectedRows.includes(movement.fila_origen || 0))}
        duplicateRows={duplicateRows}
        edits={invoiceEdits}
        onEdit={onInvoiceEdit}
        disabled={disabled}
        referenceDisabled={referenceDisabled}
      />
    </div>
  );
}

function ExcelInvoiceEditor({
  movements,
  duplicateRows,
  edits,
  onEdit,
  disabled,
  referenceDisabled,
}: {
  movements: PreparedMovement[];
  duplicateRows: Set<number>;
  edits: Record<number, { referencia: string; file: File | null }>;
  onEdit: (row: number, patch: Partial<{ referencia: string; file: File | null }>) => void;
  disabled: boolean;
  referenceDisabled: boolean;
}) {
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const filtered = movements.filter((movement) => !search || String(movement.fila_origen || "").includes(search.trim()));
  const pageSize = 10;
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pageCount - 1);
  const visible = filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  if (movements.length === 0) return null;

  return (
    <section className="space-y-3 border border-border p-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-medium">Facturas de ingresos ({movements.length})</p>
          <p className="text-xs text-muted-foreground">Completa el folio y, si lo tienes, adjunta un PDF o imagen a la fila correspondiente. Una referencia distinta puede resolver un duplicado.</p>
        </div>
        <Input className="sm:w-36" inputMode="numeric" placeholder="Buscar fila" value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} />
      </div>
      <div className="max-h-96 space-y-2 overflow-y-auto">
        {visible.map((movement) => {
          const row = movement.fila_origen || 0;
          const edit = edits[row];
          return (
            <div key={row} className="grid gap-2 border border-border bg-card p-3 md:grid-cols-[6rem_minmax(0,1fr)_minmax(0,1fr)] md:items-center">
              <div className="text-xs"><span className="font-medium">Fila {row}</span>{duplicateRows.has(row) && <span className="block text-warning">Duplicado actual</span>}</div>
              <Input
                value={edit?.referencia ?? movement.factura_referencia ?? ""}
                onChange={(event) => onEdit(row, { referencia: event.target.value })}
                placeholder="Folio o referencia"
                maxLength={120}
                disabled={referenceDisabled}
                aria-label={`Folio de factura de la fila ${row}`}
              />
              <div className="flex min-w-0 items-center gap-2">
                <Input
                  type="file"
                  accept={OGC_INVOICE_FILE_ACCEPT}
                  disabled={disabled}
                  className="min-w-0"
                  aria-label={`Comprobante de la fila ${row}`}
                  onChange={(event) => {
                    const selected = event.target.files?.[0];
                    event.target.value = "";
                    if (!selected) return;
                    const error = validateOgcInvoiceFile(selected);
                    if (error) toast.error(`Fila ${row}: ${error}`);
                    else onEdit(row, { file: selected });
                  }}
                />
                {edit?.file && <Button type="button" variant="ghost" size="icon" disabled={disabled} title="Quitar comprobante" aria-label={`Quitar comprobante de la fila ${row}`} onClick={() => onEdit(row, { file: null })}><X className="h-4 w-4" aria-hidden="true" /></Button>}
              </div>
              {edit?.file && <p className="truncate text-xs text-muted-foreground md:col-start-3" title={edit.file.name}>{edit.file.name}</p>}
              {edit?.file && !(edit.referencia ?? movement.factura_referencia)?.trim() && <p className="text-xs text-danger md:col-start-2 md:col-span-2">Agrega un folio o referencia para este comprobante.</p>}
            </div>
          );
        })}
        {visible.length === 0 && <p className="text-xs text-muted-foreground">No se encontró esa fila.</p>}
      </div>
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>Página {currentPage + 1} de {pageCount}</span>
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Anterior</Button>
          <Button type="button" variant="outline" size="sm" disabled={currentPage >= pageCount - 1} onClick={() => setPage(currentPage + 1)}>Siguiente</Button>
        </div>
      </div>
    </section>
  );
}

function ImpactGroupTable({
  title,
  rows,
}: {
  title: string;
  rows: ImpactGroupRow[];
}) {
  return (
    <div className="space-y-2">
      <p className="text-sm text-foreground">{title}</p>
      <div className="max-h-64 min-w-0 overflow-y-auto border border-border text-sm">
        <div className="hidden grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)] border-b border-border bg-muted text-muted-foreground md:grid">
          <p className="px-3 py-2">{title === "Obras afectadas" ? "Obra" : "Categoria"}</p>
          <p className="px-3 py-2">Ingresos</p>
          <p className="px-3 py-2">Costos</p>
        </div>
        {rows.map((row) => (
          <div
            key={row.key}
            className="grid min-w-0 grid-cols-1 gap-2 border-b border-border p-3 last:border-b-0 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)] md:gap-0 md:p-0"
          >
            <PreviewCell label={title === "Obras afectadas" ? "Obra" : "Categoria"}>
              {row.label}
            </PreviewCell>
            <PreviewCell label="Ingresos">
              <ValueChange current={row.currentIngresos} projected={row.projectedIngresos} />
            </PreviewCell>
            <PreviewCell label="Costos">
              <ValueChange current={row.currentCostos} projected={row.projectedCostos} invert />
            </PreviewCell>
          </div>
        ))}
      </div>
    </div>
  );
}

function EditableMovementsTable({
  rows,
  proyectos,
  exchangeRates,
  errors,
  disabled,
  invoiceDisabled,
  onUpdate,
  onInvoiceFileChange,
  onDeliveryNoteFileChange,
  onRemoveDeliveryNote,
  onDuplicate,
  onRemove,
}: {
  rows: EditableMovementRow[];
  proyectos: DesarrolloOption[];
  exchangeRates: ExchangeRateSettings;
  errors: ValidationReport["errors"];
  disabled: boolean;
  invoiceDisabled: boolean;
  onUpdate: <K extends keyof EditableMovementRow>(id: string, key: K, value: EditableMovementRow[K]) => void;
  onInvoiceFileChange: (id: string, event: ChangeEvent<HTMLInputElement>) => void;
  onDeliveryNoteFileChange: (id: string, event: ChangeEvent<HTMLInputElement>) => void;
  onRemoveDeliveryNote: (rowId: string, noteId?: string) => void;
  onDuplicate: (row: EditableMovementRow) => void;
  onRemove: (id: string) => void;
}) {
  const getConfiguredExchangeRate = (currency?: string) => {
    const normalizedCurrency = (currency || "MXN").toUpperCase();
    if (normalizedCurrency === "USD") return Number.isFinite(exchangeRates.USD) && exchangeRates.USD > 0 ? exchangeRates.USD : 0;
    if (normalizedCurrency === "EUR") return Number.isFinite(exchangeRates.EUR) && exchangeRates.EUR > 0 ? exchangeRates.EUR : 0;
    return 0;
  };

  const formatExchangeRate = (value: number) => {
    return value > 0 ? String(value) : "";
  };

  const errorsByRow = useMemo(() => {
    const map = new Map<number, string>();
    errors.forEach((error) => map.set(error.row, error.message));
    return map;
  }, [errors]);

  return (
    <div className="min-w-0 space-y-3">
      {rows.map((row, index) => {
        const rowError = errorsByRow.get(index + 1);
        const configuredExchangeRate = getConfiguredExchangeRate(row.moneda);
        const isPnlExchangeRate = row.tipo_cambio_mode === "pnl";
        const hasDeliveryNotes = row.nota_recepcion_files.length > 0;
        const deliveryNoteInputId = `delivery-note-${row.id}`;

        return (
          <div
            key={row.id}
            className={cn(
              "min-w-0 border border-border p-3",
              rowError ? "bg-danger-muted" : "bg-card"
            )}
          >
            <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12">
              <div className="min-w-0 sm:col-span-2 lg:col-span-1">
                <FieldLabel>Fila</FieldLabel>
                <div className="flex h-9 items-center gap-2 text-sm text-foreground">
                  <span>{index + 1}</span>
                  {rowError && <AlertTriangle className="h-4 w-4 shrink-0 text-danger" aria-hidden="true" />}
                </div>
              </div>

              <div className="min-w-0 lg:col-span-2">
                <FieldLabel>Tipo</FieldLabel>
                <Select
                  value={row.tipo}
                  onValueChange={(value) => onUpdate(row.id, "tipo", value as OgcMovementType)}
                  disabled={disabled}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent data-square-modal="">
                    <SelectItem value="costo_estructura">Costo estructura</SelectItem>
                    <SelectItem value="ingreso">Ingreso</SelectItem>
                    <SelectItem value="informativo">Informativo</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="min-w-0 lg:col-span-3">
                <FieldLabel>Categoria</FieldLabel>
                <Select
                  value={row.categoria}
                  onValueChange={(value) => onUpdate(row.id, "categoria", value)}
                  disabled={disabled}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent data-square-modal="">
                    {CATEGORIES.map((category) => (
                      <SelectItem key={category} value={category}>{category}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="min-w-0 lg:col-span-2">
                <FieldLabel htmlFor={`ogc-monto-${row.id}`}>Monto</FieldLabel>
                <Input
                  id={`ogc-monto-${row.id}`}
                  inputMode="decimal"
                  value={row.monto}
                  onChange={(event) => onUpdate(row.id, "monto", event.target.value)}
                  placeholder="0.00"
                  disabled={disabled}
                />
              </div>

              <div className="min-w-0 lg:col-span-2">
                <FieldLabel htmlFor={`ogc-fecha-${row.id}`}>Fecha</FieldLabel>
                <Input
                  id={`ogc-fecha-${row.id}`}
                  type="date"
                  value={row.fecha}
                  onChange={(event) => onUpdate(row.id, "fecha", event.target.value)}
                  disabled={disabled}
                />
              </div>

              <div className="min-w-0 lg:col-span-3">
                <FieldLabel>Obra</FieldLabel>
                <Select
                  value={row.proyecto}
                  onValueChange={(value) => onUpdate(row.id, "proyecto", value as EditableMovementRow["proyecto"])}
                  disabled={disabled}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent data-square-modal="">
                    <SelectItem value="empresa">Empresa</SelectItem>
                    {proyectos.map((proyecto) => (
                      <SelectItem key={proyecto._id} value={proyecto._id}>{proyecto.nombre}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="min-w-0 lg:col-span-3">
                <FieldLabel htmlFor={`ogc-desc-${row.id}`}>Descripcion</FieldLabel>
                <Input
                  id={`ogc-desc-${row.id}`}
                  value={row.descripcion}
                  onChange={(event) => onUpdate(row.id, "descripcion", event.target.value)}
                  placeholder="Detalle del movimiento"
                  disabled={disabled}
                />
              </div>

              <div className="min-w-0 lg:col-span-1">
                <FieldLabel>Moneda</FieldLabel>
                <Select
                  value={row.moneda}
                  onValueChange={(value) => {
                    onUpdate(row.id, "moneda", value);
                    if (value === "MXN") {
                      onUpdate(row.id, "tipo_cambio_mode", "pnl");
                      onUpdate(row.id, "tipo_cambio", "");
                    }
                  }}
                  disabled={disabled}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent data-square-modal="">
                    <SelectItem value="MXN">MXN</SelectItem>
                    <SelectItem value="USD">USD</SelectItem>
                    <SelectItem value="EUR">EUR</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="min-w-0 lg:col-span-2">
                <FieldLabel>TC</FieldLabel>
                <div className="flex min-w-0 gap-2">
                  <Select
                    value={row.tipo_cambio_mode}
                    onValueChange={(value) => {
                      const mode = value as ExchangeRateMode;
                      onUpdate(row.id, "tipo_cambio_mode", mode);
                      if (mode === "manual" && !row.tipo_cambio.trim() && configuredExchangeRate > 0) {
                        onUpdate(row.id, "tipo_cambio", formatExchangeRate(configuredExchangeRate));
                      }
                    }}
                    disabled={disabled || row.moneda === "MXN"}
                  >
                    <SelectTrigger className="w-[88px] shrink-0">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent data-square-modal="">
                      <SelectItem value="pnl">P&L</SelectItem>
                      <SelectItem value="manual">Manual</SelectItem>
                    </SelectContent>
                  </Select>
                  <Input
                    inputMode="decimal"
                    value={isPnlExchangeRate && row.moneda !== "MXN" ? formatExchangeRate(configuredExchangeRate) : row.tipo_cambio}
                    onChange={(event) => onUpdate(row.id, "tipo_cambio", event.target.value)}
                    placeholder={row.moneda === "MXN" ? "-" : "0.00"}
                    disabled={disabled || row.moneda === "MXN" || isPnlExchangeRate}
                  />
                </div>
              </div>

              {row.tipo === "ingreso" && (
                <div className="min-w-0 space-y-2 sm:col-span-2 lg:col-span-10">
                  <FieldLabel>Factura del ingreso</FieldLabel>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Input
                      value={row.factura_referencia}
                      onChange={(event) => onUpdate(row.id, "factura_referencia", event.target.value)}
                      placeholder="Folio o referencia (opcional)"
                      maxLength={120}
                      disabled={invoiceDisabled}
                      aria-label={`Folio de factura de la fila ${index + 1}`}
                    />
                    <div className="flex min-w-0 items-center gap-2">
                      <Input
                        type="file"
                        accept={OGC_INVOICE_FILE_ACCEPT}
                        onChange={(event) => onInvoiceFileChange(row.id, event)}
                        disabled={invoiceDisabled}
                        className="min-w-0"
                        aria-label={`Comprobante de la fila ${index + 1}`}
                      />
                      {row.factura_file && <Button type="button" variant="ghost" size="icon" disabled={invoiceDisabled} title="Quitar comprobante" aria-label={`Quitar comprobante de la fila ${index + 1}`} onClick={() => onUpdate(row.id, "factura_file", null)}><X className="h-4 w-4" aria-hidden="true" /></Button>}
                    </div>
                  </div>
                  {row.factura_file && <p className="truncate text-xs text-muted-foreground">{row.factura_file.name} · {formatFileSize(row.factura_file.size)}</p>}
                  {row.factura_file && !row.factura_referencia.trim() && <p className="text-xs text-danger">Agrega un folio o referencia para este comprobante.</p>}
                </div>
              )}

              <div className="min-w-0 sm:col-span-2 lg:col-span-10">
                <div
                  className={cn(
                    "min-w-0 border px-3 py-2",
                    hasDeliveryNotes ? "border-success-border bg-success-muted" : "border-dashed border-border-strong bg-card"
                  )}
                >
                  <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-center gap-2">
                      <CheckCircle2
                        className={cn(
                          "h-5 w-5 shrink-0",
                          row.nota_recepcion_status === "completa" && hasDeliveryNotes
                            ? "text-success"
                            : row.nota_recepcion_status === "parcial" && hasDeliveryNotes
                              ? "text-warning"
                              : "text-subtle-foreground"
                        )}
                        aria-label={hasDeliveryNotes ? `Evidencia ${row.nota_recepcion_status}` : "Sin evidencia"}
                      />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-foreground">Notas de recepcion</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {hasDeliveryNotes
                            ? `${row.nota_recepcion_files.length} archivo${row.nota_recepcion_files.length === 1 ? "" : "s"} adjunto${row.nota_recepcion_files.length === 1 ? "" : "s"}`
                            : "Fotos o PDFs de notas"}
                        </p>
                      </div>
                    </div>
                    <div className="flex min-w-0 items-center gap-2">
                      <Select
                        value={row.nota_recepcion_status}
                        onValueChange={(value) => {
                          if (value === "none") {
                            onRemoveDeliveryNote(row.id);
                            return;
                          }
                          onUpdate(row.id, "nota_recepcion_status", value as DeliveryNoteStatus);
                        }}
                        disabled={disabled || !hasDeliveryNotes}
                      >
                        <SelectTrigger className="h-8 w-[118px] shrink-0">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent data-square-modal="">
                          <SelectItem value="none">Sin nota</SelectItem>
                          <SelectItem value="parcial">Parcial</SelectItem>
                          <SelectItem value="completa">Completa</SelectItem>
                        </SelectContent>
                      </Select>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => document.getElementById(deliveryNoteInputId)?.click()}
                        disabled={disabled || row.nota_recepcion_files.length >= MAX_DELIVERY_NOTE_FILES_PER_ROW}
                        title="Agregar fotos o PDFs"
                        className="h-8 shrink-0"
                      >
                        <Paperclip className="h-4 w-4" />
                        Agregar
                      </Button>
                    </div>
                  </div>
                  <input
                    id={deliveryNoteInputId}
                    type="file"
                    multiple
                    accept={DELIVERY_NOTE_ACCEPT}
                    className="hidden"
                    onChange={(event) => onDeliveryNoteFileChange(row.id, event)}
                    disabled={disabled}
                  />
                  {hasDeliveryNotes && (
                    <div className="mt-2 flex min-w-0 flex-wrap gap-1.5">
                      {row.nota_recepcion_files.map((note) => (
                        <span
                          key={note.id}
                          className="inline-flex max-w-full items-center gap-1 border border-border bg-card px-2 py-1 text-xs text-foreground"
                          title={`${note.file.name} - ${formatFileSize(note.file.size)}`}
                        >
                          {isDeliveryNoteImageFile(note.file) ? (
                            <Image className="h-3.5 w-3.5 shrink-0 text-success" aria-hidden="true" />
                          ) : (
                            <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                          )}
                          <span className="max-w-[180px] truncate">{note.file.name}</span>
                          <span className="shrink-0 text-subtle-foreground">{formatFileSize(note.file.size)}</span>
                          <button
                            type="button"
                            onClick={() => onRemoveDeliveryNote(row.id, note.id)}
                            disabled={disabled}
                            className="shrink-0 text-subtle-foreground hover:text-danger disabled:cursor-not-allowed disabled:opacity-50"
                            title="Quitar archivo"
                            aria-label={`Quitar ${note.file.name}`}
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="min-w-0 sm:col-span-2 lg:col-span-2">
                <FieldLabel>Acciones</FieldLabel>
                <div className="flex h-9 justify-start gap-1 lg:justify-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => onDuplicate(row)}
                    disabled={disabled}
                    title="Duplicar fila"
                    aria-label={`Duplicar fila ${index + 1}`}
                  >
                    <Copy className="h-4 w-4" aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => onRemove(row.id)}
                    disabled={disabled}
                    title="Eliminar fila"
                    aria-label={`Eliminar fila ${index + 1}`}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>

              {rowError && (
                <p className="min-w-0 break-words text-xs text-danger sm:col-span-2 lg:col-span-12">
                  {rowError}
                </p>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function FieldLabel({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) {
  if (!htmlFor) {
    return (
      <span className="mb-1 block text-xs font-normal text-muted-foreground">
        {children}
      </span>
    );
  }
  return (
    <Label htmlFor={htmlFor} className="mb-1 block text-xs font-normal text-muted-foreground">
      {children}
    </Label>
  );
}

function MovementPreview({
  report,
  movements,
  duplicateRows,
  compact = false,
  showSummary = true,
  showErrors = true,
  maxRows,
}: {
  report: ValidationReport;
  movements: OgcUploadMovement[];
  duplicateRows?: Set<number>;
  compact?: boolean;
  showSummary?: boolean;
  showErrors?: boolean;
  maxRows?: number;
}) {
  const errorRows = new Set(report.errors.map((error) => error.row));
  const visibleLimit = maxRows ?? (compact ? 5 : 8);
  const visibleMovements = movements.slice(0, visibleLimit);

  return (
    <div className="space-y-3">
      {showSummary && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 md:grid-cols-4">
          <div className="border border-border bg-muted p-3">
            <p className="text-xs text-muted-foreground">Validos</p>
            <p className="flex items-center gap-2 text-lg text-foreground"><CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" />{report.valid.length}</p>
          </div>
          <div className="border border-border bg-card p-3">
            <p className="text-xs text-muted-foreground">Con error</p>
            <p className="flex items-center gap-2 text-lg text-foreground"><AlertTriangle className="h-4 w-4 text-danger" aria-hidden="true" />{report.errors.length}</p>
          </div>
          <div className="border border-border bg-card p-3">
            <p className="text-xs text-muted-foreground">Ingresos</p>
            <p className="text-lg text-foreground">{report.ingresos}</p>
          </div>
          <div className="border border-border bg-card p-3">
            <p className="text-xs text-muted-foreground">Costos</p>
            <p className="text-lg text-foreground">{report.costosEstructura}</p>
          </div>
        </div>
      )}

      <div className={compact ? "min-w-0 border border-border text-sm" : "max-h-72 min-w-0 overflow-y-auto border border-border text-sm"}>
        <div className="hidden grid-cols-[4rem_minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.3fr)] border-b border-border bg-muted text-muted-foreground md:grid">
          <p className="px-3 py-2">Fila</p>
          <p className="px-3 py-2">Tipo</p>
          <p className="px-3 py-2">Categoria</p>
          <p className="px-3 py-2">Monto</p>
          <p className="px-3 py-2">Fecha</p>
          <p className="px-3 py-2">Obra</p>
        </div>

        {visibleMovements.length === 0 && (
          <p className="px-3 py-4 text-sm text-muted-foreground">No hay filas para mostrar.</p>
        )}

        {visibleMovements.map((movement) => (
          <div
            key={movement.rowIndex}
            className={cn(
              "grid min-w-0 grid-cols-1 gap-2 border-b border-border p-3 md:grid-cols-[4rem_minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.3fr)] md:gap-0 md:p-0",
              errorRows.has(movement.rowIndex)
                ? "bg-danger-muted"
                : duplicateRows?.has(movement.rowIndex)
                  ? "bg-warning-muted"
                  : "bg-card"
            )}
          >
            <PreviewCell label="Fila">{movement.rowIndex}</PreviewCell>
            <PreviewCell label="Tipo">{getOgcTypeLabel(movement.tipo)}</PreviewCell>
            <PreviewCell label="Categoria">{movement.categoria}</PreviewCell>
            <PreviewCell label="Monto">${movement.monto.toLocaleString("es-MX")}</PreviewCell>
            <PreviewCell label="Fecha">{movement.fecha}</PreviewCell>
            <PreviewCell label="Obra">{isCompanyObraValue(movement.proyecto_nombre) ? "Empresa" : movement.proyecto_nombre}</PreviewCell>
          </div>
        ))}
        {movements.length > visibleMovements.length && (
          <p className="px-3 py-2 text-xs text-muted-foreground">
            Mostrando {visibleMovements.length} de {movements.length} filas.
          </p>
        )}
      </div>

      {showErrors && report.errors.length > 0 && (
        <div className="border border-danger-border bg-danger-muted p-3 text-sm text-danger">
          {report.errors.slice(0, 4).map((error) => (
            <p key={`${error.row}-${error.message}`}>Fila {error.row}: {error.message}</p>
          ))}
        </div>
      )}
    </div>
  );
}

function PreviewCell({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0 break-words md:px-3 md:py-2">
      <span className="mr-2 text-xs text-muted-foreground md:hidden">{label}</span>
      <div className="min-w-0 md:inline">{children}</div>
    </div>
  );
}
