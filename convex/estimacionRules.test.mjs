import { describe, expect, it } from "vitest";
import {
  calculateContractSummary,
  calculateEstimacionBreakdown,
  formatContractCode,
  formatEstimacionCode,
  resolveEffectiveAmortizacionRate,
} from "./estimacionRules";

describe("estimacionRules — financial engine", () => {
  const larenaContract = {
    monto: 2206413.63,
    iva_tipo: "16",
    iva_porcentaje: 16,
    anticipo_porcentaje: 8.5,
    anticipo_monto: 187503.88,
    fondo_garantia_porcentaje: 5,
    tiene_estimaciones_previas: true,
    estimaciones_previas_count: 6,
    estimado_previo_sin_iva: 1627670.42,
    anticipo_previo_amortizado: 0,
    fg_previo_retenido: 0,
    pagado_previo_con_iva: 0,
  };

  it("matches the Larena Torre I Plomería Estimación 07 example to the cent", () => {
    const summary = calculateContractSummary(larenaContract, [], [], []);

    expect(summary.montoOriginal).toBe(2206413.63);
    expect(summary.montoVigente).toBe(2206413.63);
    expect(summary.totalConIva).toBe(2559439.81);
    expect(summary.estimadoAcumulado).toBe(1627670.42);
    expect(summary.porcentajeEstimado).toBe(73.77);
    expect(summary.saldoPorEstimar).toBe(578743.21);
    expect(summary.anticipoPorAmortizar).toBe(187503.88);
    expect(summary.nextSequenceNumbers.avance).toBe(7);
    expect(formatEstimacionCode("avance", summary.nextSequenceNumbers.avance)).toBe("EST-07");

    const breakdown = calculateEstimacionBreakdown(
      { tipo: "avance", importe_bruto_sin_iva: 217993.78 },
      larenaContract,
      summary,
      2564842.77,
    );

    expect(breakdown.amortizacionMonto).toBe(18525.39);
    expect(breakdown.fondoGarantiaMonto).toBe(10899.69);
    expect(breakdown.deductivasMonto).toBe(0);
    expect(breakdown.subtotal).toBe(188568.70);
    expect(breakdown.ivaMonto).toBe(30170.99);
    expect(breakdown.netoAPagar).toBe(218739.69);

    expect(breakdown.estimadoAcumuladoDespues).toBe(1845664.20);
    expect(breakdown.porcentajeEstimadoDespues).toBe(83.65);
    expect(breakdown.saldoPorEstimarDespues).toBe(360749.43);
    expect(breakdown.anticipoPorAmortizarDespues).toBe(168978.49);
    expect(breakdown.fgRetenidoDespues).toBe(10899.69);
    expect(breakdown.exceedsContract).toBe(false);
    expect(breakdown.exceedsPartidaBudget).toBe(false);
    expect(breakdown.amortizationShortfall).not.toBeNull();
    expect(breakdown.amortizationShortfall?.remainingAnticipo).toBe(168978.49);
  });

  it("handles Anticipo, Avance, Deductiva, and Finiquito with zero-cent cumulative reconciliation", () => {
    const cleanContract = {
      monto: 100000,
      iva_tipo: "16",
      iva_porcentaje: 16,
      anticipo_porcentaje: 20,
      anticipo_monto: 20000,
      fondo_garantia_porcentaje: 5,
    };

    // 1. Anticipo A-01
    let summary = calculateContractSummary(cleanContract);
    const anticipo = calculateEstimacionBreakdown(
      { tipo: "anticipo", importe_bruto_sin_iva: 20000 },
      cleanContract,
      summary,
    );
    expect(anticipo.amortizacionMonto).toBe(0);
    expect(anticipo.fondoGarantiaMonto).toBe(0);
    expect(anticipo.subtotal).toBe(20000);
    expect(anticipo.ivaMonto).toBe(3200);
    expect(anticipo.netoAPagar).toBe(23200);

    const ests = [
      {
        status: "Pagado",
        status_revision: "Aprobada",
        estimacion: {
          tipo: "anticipo",
          numero: 1,
          importe_bruto_sin_iva: 20000,
          amortizacion_monto: 0,
          fondo_garantia_monto: 0,
          deductivas_monto: 0,
          iva_monto: 3200,
          neto_a_pagar: 23200,
        },
      },
    ];

    // 2. Avance EST-01 for 60,000
    summary = calculateContractSummary(cleanContract, [], ests);
    expect(summary.estimadoAcumulado).toBe(0);
    expect(summary.nextSequenceNumbers.avance).toBe(1);
    const est1 = calculateEstimacionBreakdown(
      { tipo: "avance", importe_bruto_sin_iva: 60000 },
      cleanContract,
      summary,
    );
    expect(est1.amortizacionMonto).toBe(12000);
    expect(est1.fondoGarantiaMonto).toBe(3000);
    expect(est1.subtotal).toBe(45000);
    expect(est1.ivaMonto).toBe(7200);
    expect(est1.netoAPagar).toBe(52200);

    ests.push({
      status: "Pagado",
      status_revision: "Aprobada",
      estimacion: {
        tipo: "avance",
        numero: 1,
        importe_bruto_sin_iva: 60000,
        amortizacion_monto: 12000,
        fondo_garantia_monto: 3000,
        deductivas_monto: 0,
        iva_monto: 7200,
        neto_a_pagar: 52200,
      },
    });

    // 3. Finiquito FIN-01 for remaining 40,000 + releasing 3,000 FG
    summary = calculateContractSummary(cleanContract, [], ests);
    expect(summary.saldoPorEstimar).toBe(40000);
    expect(summary.anticipoPorAmortizar).toBe(8000);
    expect(summary.fgRetenido).toBe(3000);

    const fin = calculateEstimacionBreakdown(
      { tipo: "finiquito", importe_bruto_sin_iva: 40000, liberar_fondo_garantia: true },
      cleanContract,
      summary,
    );
    expect(fin.amortizacionMonto).toBe(8000);
    expect(fin.devolucionFgMonto).toBe(3000);
    expect(fin.subtotal).toBe(35000);
    expect(fin.ivaMonto).toBe(5600);
    expect(fin.netoAPagar).toBe(40600);
    expect(fin.anticipoPorAmortizarDespues).toBe(0);
    expect(fin.fgRetenidoDespues).toBe(0);
    expect(fin.saldoPorEstimarDespues).toBe(0);

    // Total paid across Anticipo + Avance + Finiquito MUST equal 100,000 * 1.16 = 116,000
    expect(anticipo.netoAPagar + est1.netoAPagar + fin.netoAPagar).toBe(116000);

    // 4. Deductiva DED-01
    const ded = calculateEstimacionBreakdown(
      { tipo: "deductiva", importe_bruto_sin_iva: 0, deductivas_monto: 5000 },
      cleanContract,
      summary,
    );
    expect(ded.subtotal).toBe(-5000);
    expect(ded.ivaMonto).toBe(-800);
    expect(ded.netoAPagar).toBe(-5800);
  });

  it("supports IVA 8% frontera, Exento (0%), change orders, amortization capping, and optional tax retentions", () => {
    const borderContract = {
      monto: 100000,
      iva_tipo: "8",
      anticipo_porcentaje: 30,
      fondo_garantia_porcentaje: 5,
      retencion_iva_porcentaje: 4,
      retencion_isr_porcentaje: 1.25,
    };
    const changeOrders = [
      { monto_sin_iva: 25000, status: "aprobada" },
      { monto_sin_iva: 10000, status: "pendiente" },
    ];
    const summary = calculateContractSummary(borderContract, changeOrders, [], [{ status: "Pagado", monto_total: 10000 }]);
    expect(summary.montoVigente).toBe(125000);
    expect(summary.ivaPorcentaje).toBe(8);
    expect(summary.totalConIva).toBe(135000);
    expect(summary.pagadoTotalConIva).toBe(10000);

    const b = calculateEstimacionBreakdown(
      { tipo: "avance", importe_bruto_sin_iva: 120000 },
      borderContract,
      summary,
    );
    // Capped at anticipoPorAmortizar = 30,000 (instead of 36,000)
    expect(b.amortizacionMonto).toBe(30000);
    expect(b.fondoGarantiaMonto).toBe(6000);
    expect(b.subtotal).toBe(84000);
    expect(b.ivaMonto).toBe(6720);
    expect(b.retencionIvaMonto).toBe(3360);
    expect(b.retencionIsrMonto).toBe(1050);
    expect(b.netoAPagar).toBe(86310);

    const exemptContract = { monto: 50000, iva_tipo: "exento", anticipo_porcentaje: 0, fondo_garantia_porcentaje: 0 };
    const exemptSummary = calculateContractSummary(exemptContract);
    expect(exemptSummary.totalConIva).toBe(50000);
    const exB = calculateEstimacionBreakdown({ tipo: "avance", importe_bruto_sin_iva: 60000 }, exemptContract, exemptSummary, 55000);
    expect(exB.ivaMonto).toBe(0);
    expect(exB.exceedsContract).toBe(true);
    expect(exB.contractExcessAmount).toBe(10000);
    expect(exB.exceedsPartidaBudget).toBe(true);
    expect(exB.partidaExcessAmount).toBe(5000);
  });

  it("formats contract & estimation codes and effective rate safely", () => {
    expect(formatContractCode("contrato", 1)).toBe("CTO-01");
    expect(formatContractCode("orden_trabajo", 3)).toBe("OT-03");
    expect(formatEstimacionCode("anticipo", 1)).toBe("A-01");
    expect(formatEstimacionCode("deductiva", 2)).toBe("DED-02");
    expect(formatEstimacionCode("finiquito", 1)).toBe("FIN-01");
    expect(resolveEffectiveAmortizacionRate({ monto: 0, anticipo_porcentaje: 15 })).toBe(15);
  });

  it("reconciles Carátula Acumulada system identity, caps FG release, and tracks anticipoPorSolicitar", () => {
    const contract = {
      monto: 100000,
      iva_tipo: "16",
      anticipo_porcentaje: 20,
      anticipo_monto: 20000,
      fondo_garantia_porcentaje: 5,
      retencion_iva_porcentaje: 4,
      retencion_isr_porcentaje: 1.25,
      tiene_estimaciones_previas: true,
      estimaciones_previas_count: 2,
      estimado_previo_sin_iva: 30000,
      anticipo_previo_amortizado: 6000,
      fg_previo_retenido: 1500,
      pagado_previo_con_iva: 25000,
    };
    const pendingReq = {
      status: "En proceso",
      status_revision: "Pendiente de revisión",
      estimacion: {
        tipo: "anticipo",
        numero: 1,
        importe_bruto_sin_iva: 20000,
        amortizacion_monto: 0,
        fondo_garantia_monto: 0,
        deductivas_monto: 0,
        iva_monto: 3200,
        neto_a_pagar: 23200,
      },
    };
    const approvedReq = {
      status: "En proceso",
      status_revision: "Aprobada",
      estimacion: {
        tipo: "avance",
        numero: 3,
        importe_bruto_sin_iva: 40000,
        amortizacion_monto: 8000,
        fondo_garantia_monto: 2000,
        devolucion_fg_monto: 0,
        deductivas_monto: 1000,
        iva_monto: 4640,
        retencion_iva_monto: 1160,
        retencion_isr_monto: 362.5,
        neto_a_pagar: 32117.5,
      },
    };

    const summary = calculateContractSummary(contract, [], [pendingReq, approvedReq], []);
    expect(summary.anticipoPorSolicitar).toBe(0);
    expect(summary.amortizacionSistema).toBe(8000);
    expect(summary.fgRetenidoSistema).toBe(2000);
    expect(summary.fgDevueltoSistema).toBe(0);
    expect(summary.retencionIvaSistema).toBe(1160);
    expect(summary.retencionIsrSistema).toBe(362.5);
    expect(summary.fgRetenido).toBe(3500);

    // Exact system identity: every line in Carátula Acumulada reconciles to totalAutorizadoSistemaConIva
    const caratulaSum =
      summary.estimadoAutorizadoSistema +
      summary.anticipoAutorizadoSistema -
      summary.amortizacionSistema -
      summary.fgRetenidoSistema +
      summary.fgDevueltoSistema -
      summary.deductivasAcumuladas +
      summary.ivaAutorizadoAcumulado -
      summary.retencionIvaSistema -
      summary.retencionIsrSistema;
    expect(caratulaSum).toBeCloseTo(summary.totalAutorizadoSistemaConIva, 2);

    // Finiquito devolucion_fg_override is capped at summary.fgRetenido (3500)
    const fin = calculateEstimacionBreakdown(
      {
        tipo: "finiquito",
        importe_bruto_sin_iva: 0,
        liberar_fondo_garantia: true,
        devolucion_fg_override: 99999,
      },
      contract,
      summary,
    );
    expect(fin.devolucionFgMonto).toBe(3500);
  });
});
