import { useMemo } from "react";
import { Link } from "react-router";
import {
  AlertTriangle,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Trash2,
  Upload,
} from "lucide-react";
import type { Id } from "../../../convex/_generated/dataModel";
import {
  calculateEstimacionBreakdown,
  formatEstimacionCode,
  type ContractSummary,
  type EstimacionTipo,
} from "../../../convex/estimacionRules";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MoneyInput } from "@/components/ui/money-input";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useTransactionDetailsModal } from "@/hooks/transaction-details-modal";
import { DOCUMENT_UPLOAD_RULE, formatFileSize, validateAttachmentFiles } from "@/lib/attachments";
import { appRoutes } from "@/lib/deepLinks";
import { formatCurrency } from "@/lib/money";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

export interface ContractSummaryOption {
  _id: Id<"subcontratistas">;
  nombre: string;
  numero_contrato?: string;
  tipo_documento?: "contrato" | "orden_trabajo";
  partida_id?: Id<"partidas">;
  partida_nombre?: string;
  monto?: number;
  iva_tipo?: "16" | "8" | "exento";
  iva_porcentaje?: number;
  anticipo_porcentaje?: number;
  anticipo_monto?: number;
  fondo_garantia_porcentaje?: number;
  retencion_iva_porcentaje?: number;
  retencion_isr_porcentaje?: number;
  tiene_estimaciones_previas?: boolean;
  estimaciones_previas_count?: number;
  estimado_previo_sin_iva?: number;
  anticipo_previo_amortizado?: number;
  fg_previo_retenido?: number;
  pagado_previo_con_iva?: number;
  partida?: {
    _id: Id<"partidas">;
    nombre: string;
    presupuesto_aprobado: number;
  } | null;
  summary: ContractSummary;
}

export interface EstimacionFormState {
  partidaId: string;
  subcontratistaId: Id<"subcontratistas"> | "";
  estimacionTipo: EstimacionTipo;
  periodoInicio: string;
  periodoFin: string;
  importeBruto: number;
  deductivasMonto: number;
  deductivasConcepto: string;
  liberarFg: boolean;
  excelFile: File | null;
  soporteFiles: File[];
}

export function EstimacionFormSection({
  isViewMode,
  isEditMode = false,
  editingEstimacion,
  proyectoId,
  contracts,
  partidaContractTotals,
  state,
  onChange,
  savedEstimacion,
  savedContrato,
  savedPartidaNombre,
  linkedPayments,
  canOpenContract,
  canManageContracts,
}: {
  isViewMode: boolean;
  canOpenContract: boolean;
  canManageContracts: boolean;
  isEditMode?: boolean;
  editingEstimacion?: {
    tipo: EstimacionTipo;
    numero: number;
    codigo: string;
  } | null;
  proyectoId: Id<"desarrollos">;
  contracts: ContractSummaryOption[];
  partidaContractTotals: Record<string, { contratado: number }>;
  state: EstimacionFormState;
  onChange: (patch: Partial<EstimacionFormState>) => void;
  savedEstimacion?: {
    tipo: EstimacionTipo;
    numero: number;
    codigo: string;
    periodo_inicio?: string;
    periodo_fin?: string;
    importe_bruto_sin_iva: number;
    amortizacion_porcentaje: number;
    amortizacion_monto: number;
    fondo_garantia_porcentaje: number;
    fondo_garantia_monto: number;
    devolucion_fg_monto?: number;
    deductivas_monto: number;
    deductivas_concepto?: string;
    subtotal: number;
    iva_porcentaje: number;
    iva_monto: number;
    retencion_iva_monto?: number;
    retencion_isr_monto?: number;
    neto_a_pagar: number;
    amortizacion_ajustada_por_nombre?: string;
    amortizacion_ajuste_nota?: string;
    excede_contrato?: boolean;
    excede_presupuesto?: boolean;
  };
  savedContrato?: {
    _id: Id<"subcontratistas">;
    numero_contrato?: string;
    nombre: string;
    partida_nombre?: string;
  } | null;
  savedPartidaNombre?: string;
  linkedPayments?: Array<{
    _id: Id<"transacciones">;
    monto_total: number;
    fecha: string;
    status: string;
    tipo_pago: string;
    factura?: string;
    documentos: Array<{ _id: Id<"documentos">; nombre: string; type: string; url: string | null }>;
  }>;
}) {
  const openTransactionDetails = useTransactionDetailsModal((s) => s.onOpen);

  const partidasFromContracts = useMemo(() => {
    const map = new Map<string, { id: string; nombre: string }>();
    for (const c of contracts) {
      if (c.partida_id) {
        map.set(c.partida_id, {
          id: c.partida_id,
          nombre: c.partida?.nombre || c.partida_nombre || "Sin nombre",
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  }, [contracts]);

  const filteredContracts = useMemo(() => {
    const valid = contracts.filter((c) => Boolean(c.partida_id) && (c.monto ?? 0) > 0);
    if (!state.partidaId) return valid;
    return valid.filter((c) => c.partida_id === state.partidaId);
  }, [contracts, state.partidaId]);

  const selectedContract = useMemo(
    () => contracts.find((c) => c._id === state.subcontratistaId) ?? null,
    [contracts, state.subcontratistaId],
  );

  const liveBreakdown = useMemo(() => {
    if (!selectedContract) return null;
    const totalEnPartida = selectedContract.partida_id
      ? partidaContractTotals[selectedContract.partida_id]?.contratado
      : undefined;
    return calculateEstimacionBreakdown(
      {
        tipo: state.estimacionTipo,
        importe_bruto_sin_iva: state.importeBruto,
        deductivas_monto: state.deductivasMonto,
        liberar_fondo_garantia: state.liberarFg,
      },
      selectedContract,
      selectedContract.summary,
      selectedContract.partida?.presupuesto_aprobado,
      totalEnPartida,
    );
  }, [selectedContract, partidaContractTotals, state]);

  if (isViewMode && savedEstimacion) {
    return (
      <div className="space-y-4">
        <div className="border border-border bg-muted/20 p-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-mono text-sm font-semibold text-foreground">
                {savedEstimacion.codigo}
              </p>
              <p className="text-xs text-muted-foreground">
                {savedPartidaNombre || savedContrato?.partida_nombre || "Partida"} ·{" "}
                {savedContrato?.nombre || "Contrato"}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="rounded-none capitalize text-xs">
                {savedEstimacion.tipo}
              </Badge>
              {savedContrato && canOpenContract && (
                <Button asChild variant="outline" size="sm" className="h-8 rounded-none text-xs">
                  <Link
                    to={appRoutes.contrato(proyectoId, savedContrato._id)}
                    data-viewer-readonly-allow="true"
                  >
                    <ExternalLink className="mr-1 h-3 w-3" />
                    Ver contrato
                  </Link>
                </Button>
              )}
            </div>
          </div>

          {savedEstimacion.periodo_inicio && savedEstimacion.periodo_fin && (
            <p className="text-xs text-muted-foreground">
              Período: {savedEstimacion.periodo_inicio} al {savedEstimacion.periodo_fin}
            </p>
          )}
          {savedEstimacion.amortizacion_ajustada_por_nombre && (
            <p className="text-xs text-info">
              Amortización ajustada por {savedEstimacion.amortizacion_ajustada_por_nombre}
              {savedEstimacion.amortizacion_ajuste_nota
                ? `: ${savedEstimacion.amortizacion_ajuste_nota}`
                : ""}
            </p>
          )}
        </div>

        {/* Breakdown table */}
        <div className="border border-border">
          <div className="divide-y divide-border text-xs">
            <div className="flex justify-between px-3 py-2">
              <span className="text-muted-foreground">Importe estimado sin IVA</span>
              <span className="font-medium tabular-nums">
                {formatCurrency(savedEstimacion.importe_bruto_sin_iva)}
              </span>
            </div>
            <div className="flex justify-between px-3 py-2">
              <span className="text-muted-foreground">
                − Amortización ({savedEstimacion.amortizacion_porcentaje}%)
              </span>
              <span className="tabular-nums">
                −{formatCurrency(savedEstimacion.amortizacion_monto)}
              </span>
            </div>
            <div className="flex justify-between px-3 py-2">
              <span className="text-muted-foreground">
                − Fondo de garantía ({savedEstimacion.fondo_garantia_porcentaje}%)
              </span>
              <span className="tabular-nums">
                −{formatCurrency(savedEstimacion.fondo_garantia_monto)}
              </span>
            </div>
            {(savedEstimacion.devolucion_fg_monto ?? 0) > 0 && (
              <div className="flex justify-between px-3 py-2 text-success">
                <span>+ Devolución fondo de garantía</span>
                <span className="tabular-nums">
                  +{formatCurrency(savedEstimacion.devolucion_fg_monto!)}
                </span>
              </div>
            )}
            <div className="flex justify-between px-3 py-2">
              <span className="text-muted-foreground">
                − Deductivas
                {savedEstimacion.deductivas_concepto
                  ? ` (${savedEstimacion.deductivas_concepto})`
                  : ""}
              </span>
              <span className="tabular-nums">
                −{formatCurrency(savedEstimacion.deductivas_monto)}
              </span>
            </div>
            <div className="flex justify-between px-3 py-2 font-medium">
              <span>Subtotal</span>
              <span className="tabular-nums">{formatCurrency(savedEstimacion.subtotal)}</span>
            </div>
            <div className="flex justify-between px-3 py-2">
              <span className="text-muted-foreground">
                + IVA {savedEstimacion.iva_porcentaje}%
              </span>
              <span className="tabular-nums">{formatCurrency(savedEstimacion.iva_monto)}</span>
            </div>
            {(savedEstimacion.retencion_iva_monto ?? 0) > 0 && (
              <div className="flex justify-between px-3 py-2">
                <span className="text-muted-foreground">− Retención IVA</span>
                <span className="tabular-nums">
                  −{formatCurrency(savedEstimacion.retencion_iva_monto!)}
                </span>
              </div>
            )}
            {(savedEstimacion.retencion_isr_monto ?? 0) > 0 && (
              <div className="flex justify-between px-3 py-2">
                <span className="text-muted-foreground">− Retención ISR</span>
                <span className="tabular-nums">
                  −{formatCurrency(savedEstimacion.retencion_isr_monto!)}
                </span>
              </div>
            )}
          </div>
          <div className="flex justify-between bg-inverse px-3 py-2.5 text-sm font-medium text-on-color">
            <span>Neto a pagar</span>
            <span className="tabular-nums">{formatCurrency(savedEstimacion.neto_a_pagar)}</span>
          </div>
        </div>

        {/* Linked payments */}
        {linkedPayments && linkedPayments.length > 0 && (
          <div className="space-y-2 border border-border p-3">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Pagos y facturas vinculados
            </p>
            <div className="divide-y divide-border">
              {linkedPayments.map((tx) => (
                <div key={tx._id} className="flex items-center justify-between gap-2 py-2 text-xs">
                  <div>
                    <p className="font-medium text-foreground">
                      {formatCurrency(tx.monto_total)} · {tx.fecha}
                    </p>
                    <p className="text-muted-foreground capitalize">
                      {tx.tipo_pago}
                      {tx.factura ? ` · Factura ${tx.factura}` : ""}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-viewer-readonly-allow="true"
                    onClick={() => openTransactionDetails(tx._id)}
                    className="h-8 rounded-none px-2 text-xs"
                  >
                    Ver pago
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  const nextSeqNumber = selectedContract
    ? editingEstimacion && state.estimacionTipo === editingEstimacion.tipo
      ? editingEstimacion.numero
      : selectedContract.summary.nextSequenceNumbers[state.estimacionTipo]
    : 1;
  const nextCode =
    editingEstimacion && state.estimacionTipo === editingEstimacion.tipo
      ? editingEstimacion.codigo
      : formatEstimacionCode(state.estimacionTipo, nextSeqNumber);

  const handleSelectContrato = (contractId: Id<"subcontratistas">) => {
    const c = contracts.find((item) => item._id === contractId);
    if (!c) return;
    let nextImporte = state.importeBruto;
    if (state.estimacionTipo === "anticipo") {
      nextImporte = c.summary.anticipoPorSolicitar;
    } else if (state.estimacionTipo === "finiquito") {
      nextImporte = Math.max(0, c.summary.saldoPorEstimar);
    }
    onChange({
      subcontratistaId: contractId,
      partidaId: c.partida_id ?? state.partidaId,
      importeBruto: nextImporte,
    });
  };

  const handleSelectTipo = (nextTipo: EstimacionTipo) => {
    let nextImporte = state.importeBruto;
    if (selectedContract) {
      if (nextTipo === "anticipo") {
        nextImporte = selectedContract.summary.anticipoPorSolicitar;
      } else if (nextTipo === "finiquito") {
        nextImporte = Math.max(0, selectedContract.summary.saldoPorEstimar);
      } else if (nextTipo === "deductiva") {
        nextImporte = 0;
      }
    }
    onChange({ estimacionTipo: nextTipo, importeBruto: nextImporte });
  };

  const invalidPeriod = Boolean(
    state.periodoInicio && state.periodoFin && state.periodoInicio > state.periodoFin,
  );
  const selectedContractUnformalized = Boolean(
    selectedContract && (!selectedContract.partida_id || !(selectedContract.monto && selectedContract.monto > 0)),
  );
  const exceedsAnticipoContratado = Boolean(
    selectedContract &&
      state.estimacionTipo === "anticipo" &&
      selectedContract.summary.anticipoContratado > 0 &&
      state.importeBruto > selectedContract.summary.anticipoPorSolicitar + 0.01,
  );

  return (
    <div className="space-y-5">
      {/* Partida + Contrato */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">Partida</Label>
          <Select
            disabled={isEditMode}
            value={state.partidaId || "all"}
            onValueChange={(val) => {
              const nextPartida = val === "all" ? "" : val;
              const matchesCurrent =
                !nextPartida || selectedContract?.partida_id === nextPartida;
              onChange({
                partidaId: nextPartida,
                subcontratistaId: matchesCurrent ? state.subcontratistaId : "",
              });
            }}
          >
            <SelectTrigger className="h-10 rounded-none">
              <SelectValue placeholder="Todas las partidas con contrato" />
            </SelectTrigger>
            <SelectContent data-square-modal="" className="rounded-none">
              <SelectItem value="all">Todas las partidas con contrato</SelectItem>
              {partidasFromContracts.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.nombre}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">Contrato *</Label>
          <Select
            disabled={isEditMode}
            value={state.subcontratistaId || ""}
            onValueChange={(val) => handleSelectContrato(val as Id<"subcontratistas">)}
          >
            <SelectTrigger className="h-10 rounded-none">
              <SelectValue placeholder="Selecciona un contrato" />
            </SelectTrigger>
            <SelectContent data-square-modal="" className="rounded-none">
              {filteredContracts.map((c) => (
                <SelectItem key={c._id} value={c._id}>
                  {c.numero_contrato ? `${c.numero_contrato} · ` : ""}
                  {c.nombre}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {contracts.filter((c) => c.partida_id && (c.monto ?? 0) > 0).length === 0 && (
        <div className="border border-warning-border bg-warning-muted p-3 text-xs text-warning">
          No hay contratos formalizados con partida y monto en este proyecto. {canManageContracts ? (
            <>Registra o edita un contrato primero en{" "}<Link to={appRoutes.control(proyectoId, { autorizaciones: "presupuestos" })} className="underline font-medium">Presupuestos y contratos</Link>.</>
          ) : "Solicita al administrador que formalice el contrato."}
        </div>
      )}

      {selectedContractUnformalized && (
        <div className="border border-danger-border bg-danger-muted p-3 text-xs text-danger">
          Este contrato aún no tiene partida o monto sin IVA formalizado. {canManageContracts ? (
            <>Edítalo primero en{" "}<Link to={appRoutes.control(proyectoId, { autorizaciones: "presupuestos" })} className="underline font-medium">Presupuestos y contratos</Link>.</>
          ) : "Solicita al administrador que complete sus datos."}
        </div>
      )}

      {selectedContract && (
        <>
          {/* Contract Summary Card */}
          <div className="space-y-3 border border-border bg-muted/20 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-sm font-semibold text-foreground">
                Estimación {nextCode}
              </span>
              <span className="text-2xs text-muted-foreground">
                Número asignado automáticamente
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 text-xs">
              <div>
                <p className="text-2xs text-muted-foreground">Contratado s/IVA</p>
                <p className="font-medium tabular-nums text-foreground">
                  {formatCurrency(selectedContract.summary.montoVigente)}
                </p>
              </div>
              <div>
                <p className="text-2xs text-muted-foreground">Anticipo por amortizar</p>
                <p className="font-medium tabular-nums text-foreground">
                  {formatCurrency(selectedContract.summary.anticipoPorAmortizar)}
                </p>
              </div>
              <div>
                <p className="text-2xs text-muted-foreground">FG retenido</p>
                <p className="font-medium tabular-nums text-foreground">
                  {formatCurrency(selectedContract.summary.fgRetenido)}
                </p>
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-2xs text-muted-foreground tabular-nums">
                <span>
                  Estimado acumulado: {formatCurrency(selectedContract.summary.estimadoAcumulado)}
                </span>
                <span>{selectedContract.summary.porcentajeEstimado.toFixed(1)}%</span>
              </div>
              <Progress
                value={Math.min(100, selectedContract.summary.porcentajeEstimado)}
                className="h-1.5 bg-muted [&>div]:bg-foreground"
              />
            </div>
          </div>

          {/* Tipo de estimación */}
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Tipo de estimación</Label>
            <div className="grid grid-cols-4 border border-border">
              {(
                [
                  { id: "anticipo", label: "Anticipo" },
                  { id: "avance", label: "Avance" },
                  { id: "deductiva", label: "Deductiva" },
                  { id: "finiquito", label: "Finiquito" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelectTipo(opt.id)}
                  className={cn(
                    "h-10 text-xs transition-colors",
                    state.estimacionTipo === opt.id
                      ? "bg-inverse text-on-color font-medium"
                      : "bg-card text-muted-foreground hover:bg-muted",
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Period */}
          <div className="space-y-2">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">Período del</Label>
                <Input
                  type="date"
                  value={state.periodoInicio}
                  onChange={(e) => onChange({ periodoInicio: e.target.value })}
                  className="h-10 rounded-none"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">al</Label>
                <Input
                  type="date"
                  value={state.periodoFin}
                  onChange={(e) => onChange({ periodoFin: e.target.value })}
                  className="h-10 rounded-none"
                />
              </div>
            </div>
            {invalidPeriod && (
              <p className="text-xs text-danger">
                La fecha final del período no puede ser anterior a la fecha inicial.
              </p>
            )}
          </div>

          {/* Monto inputs */}
          {state.estimacionTipo !== "deductiva" && (
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">
                Importe de esta estimación sin IVA *
              </Label>
              <MoneyInput
                value={state.importeBruto}
                onChange={(v) => onChange({ importeBruto: v })}
                className="h-11 rounded-none text-base font-medium"
              />
              <p className="text-2xs text-muted-foreground">
                Debe coincidir con la carátula del Excel adjunto.
              </p>
            </div>
          )}

          {state.estimacionTipo !== "anticipo" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">
                  {state.estimacionTipo === "deductiva"
                    ? "Importe de deductiva sin IVA *"
                    : "Deductivas sin IVA (opcional)"}
                </Label>
                <MoneyInput
                  value={state.deductivasMonto}
                  onChange={(v) => onChange({ deductivasMonto: v })}
                  className="h-10 rounded-none"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">
                  Concepto de la deductiva
                  {state.estimacionTipo === "deductiva" || state.deductivasMonto > 0 ? " *" : ""}
                </Label>
                <Input
                  value={state.deductivasConcepto}
                  onChange={(e) => onChange({ deductivasConcepto: e.target.value })}
                  placeholder="Ej. cargo por material suministrado"
                  className="h-10 rounded-none"
                />
              </div>
            </div>
          )}

          {state.estimacionTipo === "finiquito" && selectedContract.summary.fgRetenido > 0 && (
            <label className="flex cursor-pointer items-center gap-2 border border-border bg-muted/20 px-3 py-2.5 text-xs">
              <Checkbox
                checked={state.liberarFg}
                onCheckedChange={(checked) => onChange({ liberarFg: Boolean(checked) })}
              />
              <span>
                Liberar fondo de garantía retenido (
                <strong className="tabular-nums">
                  {formatCurrency(selectedContract.summary.fgRetenido)}
                </strong>
                )
              </span>
            </label>
          )}

          {/* Live Breakdown */}
          {liveBreakdown && (
            <div className="space-y-3">
              <div className="border border-border">
                <div className="divide-y divide-border text-xs">
                  <div className="flex justify-between px-3 py-2">
                    <span className="text-muted-foreground">Importe estimado</span>
                    <span className="tabular-nums font-medium">
                      {formatCurrency(liveBreakdown.importeBrutoSinIva)}
                    </span>
                  </div>
                  <div className="flex justify-between px-3 py-2">
                    <span className="text-muted-foreground">
                      − Amortización de anticipo ({liveBreakdown.amortizacionPorcentaje.toFixed(2)}%)
                    </span>
                    <span className="tabular-nums">
                      −{formatCurrency(liveBreakdown.amortizacionMonto)}
                    </span>
                  </div>
                  <div className="flex justify-between px-3 py-2">
                    <span className="text-muted-foreground">
                      − Fondo de garantía ({liveBreakdown.fondoGarantiaPorcentaje.toFixed(2)}%)
                    </span>
                    <span className="tabular-nums">
                      −{formatCurrency(liveBreakdown.fondoGarantiaMonto)}
                    </span>
                  </div>
                  {liveBreakdown.devolucionFgMonto > 0 && (
                    <div className="flex justify-between px-3 py-2 text-success">
                      <span>+ Devolución fondo de garantía</span>
                      <span className="tabular-nums">
                        +{formatCurrency(liveBreakdown.devolucionFgMonto)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between px-3 py-2">
                    <span className="text-muted-foreground">− Deductivas</span>
                    <span className="tabular-nums">
                      −{formatCurrency(liveBreakdown.deductivasMonto)}
                    </span>
                  </div>
                  <div className="flex justify-between px-3 py-2 font-medium">
                    <span>Subtotal</span>
                    <span className="tabular-nums">{formatCurrency(liveBreakdown.subtotal)}</span>
                  </div>
                  <div className="flex justify-between px-3 py-2">
                    <span className="text-muted-foreground">
                      + IVA {liveBreakdown.ivaPorcentaje}%
                    </span>
                    <span className="tabular-nums">{formatCurrency(liveBreakdown.ivaMonto)}</span>
                  </div>
                  {liveBreakdown.retencionIvaMonto > 0 && (
                    <div className="flex justify-between px-3 py-2">
                      <span className="text-muted-foreground">
                        − Retención IVA ({liveBreakdown.retencionIvaPorcentaje}%)
                      </span>
                      <span className="tabular-nums">
                        −{formatCurrency(liveBreakdown.retencionIvaMonto)}
                      </span>
                    </div>
                  )}
                  {liveBreakdown.retencionIsrMonto > 0 && (
                    <div className="flex justify-between px-3 py-2">
                      <span className="text-muted-foreground">
                        − Retención ISR ({liveBreakdown.retencionIsrPorcentaje}%)
                      </span>
                      <span className="tabular-nums">
                        −{formatCurrency(liveBreakdown.retencionIsrMonto)}
                      </span>
                    </div>
                  )}
                </div>
                <div className="flex justify-between bg-inverse px-3 py-2.5 text-sm font-medium text-on-color">
                  <span>Neto a pagar</span>
                  <span className="tabular-nums">{formatCurrency(liveBreakdown.netoAPagar)}</span>
                </div>
              </div>

              <div className="flex flex-wrap justify-between gap-2 text-2xs text-muted-foreground tabular-nums">
                <span>
                  Con esta estimación: {liveBreakdown.porcentajeEstimadoDespues.toFixed(1)}% estimado · por estimar{" "}
                  {formatCurrency(liveBreakdown.saldoPorEstimarDespues)}
                </span>
                <span>FG acumulado {formatCurrency(liveBreakdown.fgRetenidoDespues)}</span>
              </div>

              {liveBreakdown.amortizationShortfall && (
                <div className="flex items-start gap-2 border border-warning-border bg-warning-muted p-3 text-xs text-warning">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <p>
                    Quedan{" "}
                    <strong>
                      {formatCurrency(liveBreakdown.amortizationShortfall.remainingAnticipo)}
                    </strong>{" "}
                    de anticipo y{" "}
                    <strong>
                      {formatCurrency(liveBreakdown.amortizationShortfall.remainingPorEstimar)}
                    </strong>{" "}
                    por estimar. Al {liveBreakdown.amortizationShortfall.currentPct}% quedarían ~
                    {formatCurrency(liveBreakdown.amortizationShortfall.unamortizedEstimate)} sin
                    amortizar. Control puede subir el % de amortización al revisar.
                  </p>
                </div>
              )}

              {state.estimacionTipo === "avance" && liveBreakdown.subtotal < 0 && (
                <div className="flex items-start gap-2 border border-danger-border bg-danger-muted p-3 text-xs text-danger">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <p>
                    Las deductivas y retenciones superan el importe del avance (subtotal negativo).
                    Ajusta los montos o registra una estimación tipo <strong>Deductiva</strong>.
                  </p>
                </div>
              )}

              {exceedsAnticipoContratado && selectedContract && (
                <div className="flex items-start gap-2 border border-warning-border bg-warning-muted p-3 text-xs text-warning">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <p>
                    El importe supera el anticipo pendiente por solicitar en contrato (
                    <strong>{formatCurrency(selectedContract.summary.anticipoPorSolicitar)}</strong>).
                  </p>
                </div>
              )}

              {liveBreakdown.exceedsContract && (
                <div className="flex items-start gap-2 border border-danger-border bg-danger-muted p-3 text-xs text-danger">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <p>
                    Esta estimación excede el monto contratado vigente por{" "}
                    <strong>{formatCurrency(liveBreakdown.contractExcessAmount)}</strong>. Debes
                    escribir una justificación en Comentarios (o levantar una Orden de Cambio).
                  </p>
                </div>
              )}

              {liveBreakdown.exceedsPartidaBudget && (
                <div className="flex items-start gap-2 border border-warning-border bg-warning-muted p-3 text-xs text-warning">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <p>
                    El acumulado contratado/estimado supera el presupuesto aprobado de la partida por{" "}
                    <strong>{formatCurrency(liveBreakdown.partidaExcessAmount)}</strong>.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Support files specifically for estimations */}
          <div className="space-y-3 border-t border-border pt-4">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Soporte de la estimación
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex items-center gap-2">
                <label className="flex min-h-14 flex-1 cursor-pointer flex-col justify-center border border-dashed border-border-strong p-3 text-xs hover:border-foreground">
                  <div className="flex items-center gap-2 font-medium text-foreground">
                    <FileSpreadsheet className="h-4 w-4 shrink-0 text-success" />
                    <span className="truncate">
                      {state.excelFile?.name || "Carátula y cuerpo (Excel)"}
                    </span>
                  </div>
                  <span className="mt-0.5 text-2xs text-muted-foreground">
                    {state.estimacionTipo === "avance" || state.estimacionTipo === "finiquito"
                      ? "Recomendado para avance"
                      : "Opcional (.xlsx, .xls, .pdf)"}
                  </span>
                  <input
                    type="file"
                    className="sr-only"
                    accept=".xls,.xlsx,.csv,.pdf"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (!file) return;
                      const { valid, rejected } = validateAttachmentFiles([file], DOCUMENT_UPLOAD_RULE);
                      if (rejected.length > 0) {
                        toast.error(rejected[0].reason);
                        return;
                      }
                      if (valid[0]) onChange({ excelFile: valid[0] });
                    }}
                  />
                </label>
                {state.excelFile && (
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Quitar archivo Excel"
                    onClick={() => onChange({ excelFile: null })}
                    className="h-14 w-10 shrink-0 rounded-none"
                  >
                    <Trash2 className="h-4 w-4 text-muted-foreground" />
                  </Button>
                )}
              </div>

              <label className="flex min-h-14 cursor-pointer flex-col justify-center border border-dashed border-border-strong p-3 text-xs hover:border-foreground">
                <div className="flex items-center gap-2 font-medium text-foreground">
                  <Upload className="h-4 w-4 shrink-0" />
                  <span>+ Generadores / fotos</span>
                </div>
                <span className="mt-0.5 text-2xs text-muted-foreground">
                  PDF, JPG, PNG — múltiple opcional
                </span>
                <input
                  type="file"
                  multiple
                  className="sr-only"
                  accept={DOCUMENT_UPLOAD_RULE.accept}
                  onChange={(e) => {
                    const list = e.target.files ? Array.from(e.target.files) : [];
                    e.target.value = "";
                    if (!list.length) return;
                    const { valid, rejected } = validateAttachmentFiles(list, DOCUMENT_UPLOAD_RULE);
                    if (rejected.length > 0) {
                      toast.error("Algunos archivos no son válidos");
                    }
                    if (valid.length > 0) {
                      onChange({ soporteFiles: [...state.soporteFiles, ...valid] });
                    }
                  }}
                />
              </label>
            </div>

            {state.soporteFiles.length > 0 && (
              <div className="space-y-1.5">
                {state.soporteFiles.map((file, idx) => (
                  <div
                    key={`${file.name}-${idx}`}
                    className="flex items-center justify-between border border-border bg-muted/30 px-3 py-1.5 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      <span className="truncate">{file.name}</span>
                      <span className="text-2xs text-muted-foreground">
                        ({formatFileSize(file.size)})
                      </span>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() =>
                        onChange({
                          soporteFiles: state.soporteFiles.filter((_, i) => i !== idx),
                        })
                      }
                      className="h-6 w-6 rounded-none"
                    >
                      <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
