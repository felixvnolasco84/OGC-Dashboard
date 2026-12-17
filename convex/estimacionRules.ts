export type ContractDocType = "contrato" | "orden_trabajo";
export type IvaTipo = "16" | "8" | "exento";
export type EstimacionTipo = "anticipo" | "avance" | "deductiva" | "finiquito";
export type PeriodoEstimacion = "semanal" | "quincenal" | "mensual" | "por_avance";

export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function resolveIvaPercentage(ivaTipo?: IvaTipo | string | null, fallback = 16): number {
  if (ivaTipo === "16") return 16;
  if (ivaTipo === "8") return 8;
  if (ivaTipo === "exento") return 0;
  return Number.isFinite(fallback) ? fallback : 16;
}

export function formatContractCode(tipo: ContractDocType | string | undefined, seq: number): string {
  const prefix = tipo === "orden_trabajo" ? "OT" : "CTO";
  return `${prefix}-${String(Math.max(1, seq)).padStart(2, "0")}`;
}

export function formatEstimacionCode(tipo: EstimacionTipo, numero: number): string {
  const padded = String(Math.max(1, numero)).padStart(2, "0");
  switch (tipo) {
    case "anticipo":
      return `A-${padded}`;
    case "avance":
      return `EST-${padded}`;
    case "deductiva":
      return `DED-${padded}`;
    case "finiquito":
      return `FIN-${padded}`;
  }
}

export interface ContractRuleInput {
  monto?: number;
  iva_tipo?: IvaTipo | string;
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
}

export interface OrdenCambioRuleInput {
  monto_sin_iva: number;
  status: string;
}

export interface EstimacionDataRuleInput {
  tipo: EstimacionTipo;
  numero: number;
  importe_bruto_sin_iva: number;
  amortizacion_monto: number;
  fondo_garantia_monto: number;
  devolucion_fg_monto?: number;
  deductivas_monto: number;
  iva_monto: number;
  retencion_iva_monto?: number;
  retencion_isr_monto?: number;
  neto_a_pagar: number;
}

export interface EstimacionRequisitionRuleInput {
  status: string;
  status_revision?: string;
  estimacion?: EstimacionDataRuleInput;
}

export interface ContractTransactionRuleInput {
  status: string;
  monto_total: number;
}

export interface ContractSummary {
  montoOriginal: number;
  ordenesCambioAprobadas: number;
  montoVigente: number;
  ivaPorcentaje: number;
  totalConIva: number;
  effectiveAmortizacionPct: number;
  fondoGarantiaPct: number;
  retencionIvaPct: number;
  retencionIsrPct: number;
  estimacionesPreviasCount: number;
  estimadoPrevioSinIva: number;
  estimadoAutorizadoSistema: number;
  estimadoAcumulado: number;
  porcentajeEstimado: number;
  saldoPorEstimar: number;
  anticipoContratado: number;
  anticipoAutorizadoSistema: number;
  anticipoSolicitadoSistema: number;
  anticipoPorSolicitar: number;
  anticipoBase: number;
  amortizacionSistema: number;
  anticipoAmortizado: number;
  anticipoPorAmortizar: number;
  fgRetenidoSistema: number;
  fgDevueltoSistema: number;
  fgRetenido: number;
  deductivasAcumuladas: number;
  ivaAutorizadoAcumulado: number;
  retencionIvaSistema: number;
  retencionIsrSistema: number;
  totalAutorizadoSistemaConIva: number;
  pagadoPrevioConIva: number;
  pagadoSistemaConIva: number;
  pagadoTotalConIva: number;
  porcentajePagado: number;
  porPagar: number;
  nextSequenceNumbers: Record<EstimacionTipo, number>;
}

export function resolveEffectiveAmortizacionRate(contract: Pick<ContractRuleInput, "monto" | "anticipo_monto" | "anticipo_porcentaje">): number {
  const monto = contract.monto ?? 0;
  if (monto > 0 && contract.anticipo_monto !== undefined && contract.anticipo_monto > 0) {
    return (contract.anticipo_monto / monto) * 100;
  }
  return contract.anticipo_porcentaje ?? 0;
}

export function isEstimacionAuthorized(req: Pick<EstimacionRequisitionRuleInput, "status" | "status_revision">): boolean {
  if (req.status === "Cancelado") return false;
  return req.status_revision === "Aprobada" || req.status_revision === "Parcialmente Aprobada";
}

export function isEstimacionActiveForSequence(req: Pick<EstimacionRequisitionRuleInput, "status" | "status_revision">): boolean {
  return req.status !== "Cancelado" && req.status_revision !== "Rechazada";
}

export function calculateContractSummary(
  contract: ContractRuleInput,
  ordenesCambio: readonly OrdenCambioRuleInput[] = [],
  estimaciones: readonly EstimacionRequisitionRuleInput[] = [],
  transacciones: readonly ContractTransactionRuleInput[] = [],
): ContractSummary {
  const montoOriginal = roundMoney(contract.monto ?? 0);
  const ordenesCambioAprobadas = roundMoney(
    ordenesCambio
      .filter((oc) => oc.status === "aprobada")
      .reduce((sum, oc) => sum + (oc.monto_sin_iva || 0), 0),
  );
  const montoVigente = roundMoney(montoOriginal + ordenesCambioAprobadas);
  const ivaPorcentaje = resolveIvaPercentage(contract.iva_tipo, contract.iva_porcentaje ?? 16);
  const totalConIva = roundMoney(montoVigente * (1 + ivaPorcentaje / 100));

  const effectiveAmortizacionPct = resolveEffectiveAmortizacionRate(contract);
  const fondoGarantiaPct = contract.fondo_garantia_porcentaje ?? 0;
  const retencionIvaPct = contract.retencion_iva_porcentaje ?? 0;
  const retencionIsrPct = contract.retencion_isr_porcentaje ?? 0;

  const hasCarryOver = Boolean(contract.tiene_estimaciones_previas);
  const estimacionesPreviasCount = hasCarryOver ? Math.max(0, Math.floor(contract.estimaciones_previas_count ?? 0)) : 0;
  const estimadoPrevioSinIva = hasCarryOver ? roundMoney(contract.estimado_previo_sin_iva ?? 0) : 0;
  const anticipoPrevioAmortizado = hasCarryOver ? roundMoney(contract.anticipo_previo_amortizado ?? 0) : 0;
  const fgPrevioRetenido = hasCarryOver ? roundMoney(contract.fg_previo_retenido ?? 0) : 0;
  const pagadoPrevioConIva = hasCarryOver ? roundMoney(contract.pagado_previo_con_iva ?? 0) : 0;

  const authorized = estimaciones.filter((req) => Boolean(req.estimacion) && isEstimacionAuthorized(req));

  const estimadoAutorizadoSistema = roundMoney(
    authorized
      .filter((req) => req.estimacion!.tipo === "avance" || req.estimacion!.tipo === "finiquito")
      .reduce((sum, req) => sum + req.estimacion!.importe_bruto_sin_iva, 0),
  );
  const estimadoAcumulado = roundMoney(estimadoPrevioSinIva + estimadoAutorizadoSistema);
  const porcentajeEstimado = montoVigente > 0 ? roundMoney((estimadoAcumulado / montoVigente) * 100) : 0;
  const saldoPorEstimar = roundMoney(montoVigente - estimadoAcumulado);

  const anticipoContratado = roundMoney(
    contract.anticipo_monto !== undefined
      ? contract.anticipo_monto
      : (montoOriginal * (contract.anticipo_porcentaje ?? 0)) / 100,
  );
  const anticipoSolicitadoSistema = roundMoney(
    estimaciones
      .filter((req) => Boolean(req.estimacion) && isEstimacionActiveForSequence(req) && req.estimacion!.tipo === "anticipo")
      .reduce((sum, req) => sum + req.estimacion!.importe_bruto_sin_iva, 0),
  );
  const anticipoAutorizadoSistema = roundMoney(
    authorized
      .filter((req) => req.estimacion!.tipo === "anticipo")
      .reduce((sum, req) => sum + req.estimacion!.importe_bruto_sin_iva, 0),
  );
  const anticipoBase = Math.max(anticipoContratado, anticipoAutorizadoSistema);
  const anticipoPorSolicitar = roundMoney(Math.max(0, anticipoContratado - anticipoSolicitadoSistema));

  const amortizacionAutorizadaSistema = roundMoney(
    authorized.reduce((sum, req) => sum + (req.estimacion!.amortizacion_monto || 0), 0),
  );
  const anticipoAmortizado = roundMoney(anticipoPrevioAmortizado + amortizacionAutorizadaSistema);
  const anticipoPorAmortizar = roundMoney(Math.max(0, anticipoBase - anticipoAmortizado));

  const fgRetenidoSistema = roundMoney(
    authorized.reduce((sum, req) => sum + (req.estimacion!.fondo_garantia_monto || 0), 0),
  );
  const fgDevueltoSistema = roundMoney(
    authorized.reduce((sum, req) => sum + (req.estimacion!.devolucion_fg_monto || 0), 0),
  );
  const fgRetenido = roundMoney(Math.max(0, fgPrevioRetenido + fgRetenidoSistema - fgDevueltoSistema));

  const deductivasAcumuladas = roundMoney(
    authorized.reduce((sum, req) => sum + (req.estimacion!.deductivas_monto || 0), 0),
  );
  const ivaAutorizadoAcumulado = roundMoney(
    authorized.reduce((sum, req) => sum + (req.estimacion!.iva_monto || 0), 0),
  );
  const retencionIvaSistema = roundMoney(
    authorized.reduce((sum, req) => sum + (req.estimacion!.retencion_iva_monto || 0), 0),
  );
  const retencionIsrSistema = roundMoney(
    authorized.reduce((sum, req) => sum + (req.estimacion!.retencion_isr_monto || 0), 0),
  );
  const totalAutorizadoSistemaConIva = roundMoney(
    authorized.reduce((sum, req) => sum + (req.estimacion!.neto_a_pagar || 0), 0),
  );

  const pagadoSistemaConIva = roundMoney(
    transacciones
      .filter((tx) => tx.status === "Pagado")
      .reduce((sum, tx) => sum + (tx.monto_total || 0), 0),
  );
  const pagadoTotalConIva = roundMoney(pagadoPrevioConIva + pagadoSistemaConIva);
  const porcentajePagado = totalConIva > 0 ? roundMoney((pagadoTotalConIva / totalConIva) * 100) : 0;
  const porPagar = roundMoney(Math.max(0, totalAutorizadoSistemaConIva - pagadoSistemaConIva));

  const activeSequence = estimaciones.filter((req) => Boolean(req.estimacion) && isEstimacionActiveForSequence(req));
  const maxNumberFor = (types: EstimacionTipo[]) =>
    activeSequence
      .filter((req) => types.includes(req.estimacion!.tipo))
      .reduce((max, req) => Math.max(max, req.estimacion!.numero), 0);

  const nextAvanceNum = Math.max(estimacionesPreviasCount, maxNumberFor(["avance", "finiquito"])) + 1;
  const nextSequenceNumbers: Record<EstimacionTipo, number> = {
    anticipo: maxNumberFor(["anticipo"]) + 1,
    avance: nextAvanceNum,
    deductiva: maxNumberFor(["deductiva"]) + 1,
    finiquito: maxNumberFor(["finiquito"]) + 1,
  };

  return {
    montoOriginal,
    ordenesCambioAprobadas,
    montoVigente,
    ivaPorcentaje,
    totalConIva,
    effectiveAmortizacionPct,
    fondoGarantiaPct,
    retencionIvaPct,
    retencionIsrPct,
    estimacionesPreviasCount,
    estimadoPrevioSinIva,
    estimadoAutorizadoSistema,
    estimadoAcumulado,
    porcentajeEstimado,
    saldoPorEstimar,
    anticipoContratado,
    anticipoAutorizadoSistema,
    anticipoSolicitadoSistema,
    anticipoPorSolicitar,
    anticipoBase,
    amortizacionSistema: amortizacionAutorizadaSistema,
    anticipoAmortizado,
    anticipoPorAmortizar,
    fgRetenidoSistema,
    fgDevueltoSistema,
    fgRetenido,
    deductivasAcumuladas,
    ivaAutorizadoAcumulado,
    retencionIvaSistema,
    retencionIsrSistema,
    totalAutorizadoSistemaConIva,
    pagadoPrevioConIva,
    pagadoSistemaConIva,
    pagadoTotalConIva,
    porcentajePagado,
    porPagar,
    nextSequenceNumbers,
  };
}

export interface EstimacionBreakdownInput {
  tipo: EstimacionTipo;
  importe_bruto_sin_iva: number;
  deductivas_monto?: number;
  amortizacion_porcentaje_override?: number;
  amortizacion_monto_override?: number;
  liberar_fondo_garantia?: boolean;
  devolucion_fg_override?: number;
}

export interface EstimacionBreakdown {
  tipo: EstimacionTipo;
  importeBrutoSinIva: number;
  amortizacionPorcentaje: number;
  amortizacionMonto: number;
  fondoGarantiaPorcentaje: number;
  fondoGarantiaMonto: number;
  devolucionFgMonto: number;
  deductivasMonto: number;
  subtotal: number;
  ivaTipo: IvaTipo;
  ivaPorcentaje: number;
  ivaMonto: number;
  retencionIvaPorcentaje: number;
  retencionIvaMonto: number;
  retencionIsrPorcentaje: number;
  retencionIsrMonto: number;
  netoAPagar: number;
  estimadoAcumuladoDespues: number;
  porcentajeEstimadoDespues: number;
  saldoPorEstimarDespues: number;
  anticipoPorAmortizarDespues: number;
  fgRetenidoDespues: number;
  exceedsContract: boolean;
  contractExcessAmount: number;
  exceedsPartidaBudget: boolean;
  partidaExcessAmount: number;
  amortizationShortfall: {
    remainingAnticipo: number;
    remainingPorEstimar: number;
    unamortizedEstimate: number;
    currentPct: number;
  } | null;
}

export function calculateEstimacionBreakdown(
  input: EstimacionBreakdownInput,
  contract: ContractRuleInput,
  summary: ContractSummary,
  partidaPresupuestoAprobado?: number,
  totalContratadoEnPartida?: number,
): EstimacionBreakdown {
  const ivaTipo: IvaTipo =
    contract.iva_tipo === "8" || contract.iva_tipo === "exento" ? contract.iva_tipo : "16";
  const ivaPorcentaje = summary.ivaPorcentaje;
  const retencionIvaPorcentaje = summary.retencionIvaPct;
  const retencionIsrPorcentaje = summary.retencionIsrPct;

  let importeBrutoSinIva = 0;
  let amortizacionPorcentaje = 0;
  let amortizacionMonto = 0;
  let fondoGarantiaPorcentaje = 0;
  let fondoGarantiaMonto = 0;
  let devolucionFgMonto = 0;
  let deductivasMonto = 0;
  let subtotal = 0;
  let ivaMonto = 0;

  if (input.tipo === "anticipo") {
    importeBrutoSinIva = roundMoney(Math.max(0, input.importe_bruto_sin_iva));
    subtotal = importeBrutoSinIva;
    ivaMonto = roundMoney((subtotal * ivaPorcentaje) / 100);
  } else if (input.tipo === "avance") {
    importeBrutoSinIva = roundMoney(Math.max(0, input.importe_bruto_sin_iva));
    deductivasMonto = roundMoney(Math.max(0, input.deductivas_monto ?? 0));
    amortizacionPorcentaje = Math.max(0, Math.min(100, input.amortizacion_porcentaje_override ?? summary.effectiveAmortizacionPct));
    const rawAmort = roundMoney((importeBrutoSinIva * amortizacionPorcentaje) / 100);
    amortizacionMonto = roundMoney(Math.min(Math.max(0, rawAmort), summary.anticipoPorAmortizar));

    fondoGarantiaPorcentaje = summary.fondoGarantiaPct;
    fondoGarantiaMonto = roundMoney((importeBrutoSinIva * fondoGarantiaPorcentaje) / 100);

    subtotal = roundMoney(importeBrutoSinIva - amortizacionMonto - fondoGarantiaMonto - deductivasMonto);
    ivaMonto = roundMoney((subtotal * ivaPorcentaje) / 100);
  } else if (input.tipo === "deductiva") {
    deductivasMonto = roundMoney(Math.max(0, input.deductivas_monto ?? input.importe_bruto_sin_iva));
    subtotal = roundMoney(-deductivasMonto);
    ivaMonto = roundMoney(-roundMoney((deductivasMonto * ivaPorcentaje) / 100));
  } else {
    // finiquito
    importeBrutoSinIva = roundMoney(Math.max(0, input.importe_bruto_sin_iva));
    deductivasMonto = roundMoney(Math.max(0, input.deductivas_monto ?? 0));
    if (input.amortizacion_monto_override !== undefined) {
      amortizacionMonto = roundMoney(Math.min(Math.max(0, input.amortizacion_monto_override), summary.anticipoPorAmortizar));
    } else if (input.amortizacion_porcentaje_override !== undefined) {
      amortizacionPorcentaje = Math.max(0, Math.min(100, input.amortizacion_porcentaje_override));
      amortizacionMonto =
        importeBrutoSinIva > 0
          ? roundMoney(
              Math.min(roundMoney((importeBrutoSinIva * amortizacionPorcentaje) / 100), summary.anticipoPorAmortizar),
            )
          : 0;
    } else {
      amortizacionMonto = summary.anticipoPorAmortizar;
    }
    if (importeBrutoSinIva > 0 && amortizacionPorcentaje === 0 && amortizacionMonto > 0) {
      amortizacionPorcentaje = roundMoney((amortizacionMonto / importeBrutoSinIva) * 100);
    }

    devolucionFgMonto =
      input.liberar_fondo_garantia === false
        ? 0
        : roundMoney(
            Math.min(Math.max(0, input.devolucion_fg_override ?? summary.fgRetenido), summary.fgRetenido),
          );

    subtotal = roundMoney(importeBrutoSinIva - amortizacionMonto - deductivasMonto + devolucionFgMonto);
    ivaMonto = roundMoney((subtotal * ivaPorcentaje) / 100);
  }

  const retentionBase = Math.max(0, subtotal);
  const retencionIvaMonto = roundMoney((retentionBase * retencionIvaPorcentaje) / 100);
  const retencionIsrMonto = roundMoney((retentionBase * retencionIsrPorcentaje) / 100);
  const netoAPagar = roundMoney(subtotal + ivaMonto - retencionIvaMonto - retencionIsrMonto);

  const addsToProgress = input.tipo === "avance" || input.tipo === "finiquito";
  const estimadoAcumuladoDespues = addsToProgress
    ? roundMoney(summary.estimadoAcumulado + importeBrutoSinIva)
    : summary.estimadoAcumulado;
  const porcentajeEstimadoDespues =
    summary.montoVigente > 0
      ? roundMoney((estimadoAcumuladoDespues / summary.montoVigente) * 100)
      : 0;
  const saldoPorEstimarDespues = roundMoney(summary.montoVigente - estimadoAcumuladoDespues);

  const anticipoBaseDespues =
    input.tipo === "anticipo"
      ? Math.max(summary.anticipoBase, roundMoney(summary.anticipoAutorizadoSistema + importeBrutoSinIva))
      : summary.anticipoBase;
  const anticipoPorAmortizarDespues = roundMoney(
    Math.max(0, anticipoBaseDespues - summary.anticipoAmortizado - amortizacionMonto),
  );
  const fgRetenidoDespues = roundMoney(
    Math.max(0, summary.fgRetenido + fondoGarantiaMonto - devolucionFgMonto),
  );

  const contractExcessAmount =
    addsToProgress && summary.montoVigente > 0
      ? roundMoney(Math.max(0, estimadoAcumuladoDespues - summary.montoVigente))
      : 0;
  const exceedsContract = contractExcessAmount > 0.01;

  const partidaEffectiveExposure = Math.max(totalContratadoEnPartida ?? summary.montoVigente, estimadoAcumuladoDespues);
  const partidaExcessAmount =
    partidaPresupuestoAprobado !== undefined && partidaPresupuestoAprobado > 0
      ? roundMoney(Math.max(0, partidaEffectiveExposure - partidaPresupuestoAprobado))
      : 0;
  const exceedsPartidaBudget = partidaExcessAmount > 0.01;

  let amortizationShortfall: EstimacionBreakdown["amortizationShortfall"] = null;
  if (input.tipo === "avance" && anticipoPorAmortizarDespues > 0.01) {
    const futureAmortCapacity = roundMoney(
      (Math.max(0, saldoPorEstimarDespues) * amortizacionPorcentaje) / 100,
    );
    if (anticipoPorAmortizarDespues > futureAmortCapacity + 0.01) {
      amortizationShortfall = {
        remainingAnticipo: anticipoPorAmortizarDespues,
        remainingPorEstimar: Math.max(0, saldoPorEstimarDespues),
        unamortizedEstimate: roundMoney(anticipoPorAmortizarDespues - futureAmortCapacity),
        currentPct: roundMoney(amortizacionPorcentaje),
      };
    }
  }

  return {
    tipo: input.tipo,
    importeBrutoSinIva,
    amortizacionPorcentaje: roundMoney(amortizacionPorcentaje),
    amortizacionMonto,
    fondoGarantiaPorcentaje: roundMoney(fondoGarantiaPorcentaje),
    fondoGarantiaMonto,
    devolucionFgMonto,
    deductivasMonto,
    subtotal,
    ivaTipo,
    ivaPorcentaje,
    ivaMonto,
    retencionIvaPorcentaje,
    retencionIvaMonto,
    retencionIsrPorcentaje,
    retencionIsrMonto,
    netoAPagar,
    estimadoAcumuladoDespues,
    porcentajeEstimadoDespues,
    saldoPorEstimarDespues,
    anticipoPorAmortizarDespues,
    fgRetenidoDespues,
    exceedsContract,
    contractExcessAmount,
    exceedsPartidaBudget,
    partidaExcessAmount,
    amortizationShortfall,
  };
}
