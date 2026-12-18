import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import schema from "./schema";
import { api } from "./_generated/api";

const modules = import.meta.glob(["./**/*.ts", "./_generated/*.js"]);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("External transport prohibited in estimation tests");
    }),
  );
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function setupFixture() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const project = await ctx.db.insert("desarrollos", {
      nombre: "Larena - Torre I",
      descripcion: "",
      image: "",
      organization_id: "test-org",
      initial_budget_status: "completed",
    });
    const otherProject = await ctx.db.insert("desarrollos", {
      nombre: "Proyecto ajeno",
      descripcion: "",
      image: "",
      organization_id: "other-org",
    });

    const users = {};
    for (const role of ["admin", "finance", "user", "contratista", "viewer", "almacenista"]) {
      users[role] = await ctx.db.insert("users", {
        clerkId: role,
        name: role,
        email: `${role}@example.test`,
        role,
        organization_id: "test-org",
        allowed_desarrollos: [project],
        created_at: 0,
      });
    }

    const partida = await ctx.db.insert("partidas", {
      proyecto: project,
      nombre: "PLOMERÍA",
      familia: "",
      sub_partida: "",
      nivel: 1,
      unidad: "lote",
      cantidad: 1,
      precio_unitario: 2564842.77,
      presupuesto_original: 2564842.77,
      presupuesto_aprobado: 2564842.77,
      pagado: 0,
      por_gastar: 2564842.77,
      archivo_origen: "test.xlsx",
    });

    const proveedor = await ctx.db.insert("proveedores", {
      razon_social: "Instalaciones Hidrosanitarias SA de CV",
      rfc: "IHS200101ABC",
      tipo: "regular",
    });

    return { project, otherProject, users, partida, proveedor };
  });

  const as = (role) => t.withIdentity({ subject: role });
  return { t, ids, as };
}

describe("Estimaciones & Contratos integration", () => {
  it("runs Larena Torre I formal contract, carry-over EST-07, review adjustment, partial & final payment, and budget sync", async () => {
    const f = await setupFixture();

    const contratoId = await f.as("admin").mutation(api.subcontratistas.createSubcontratista, {
      proyecto: f.ids.project,
      proveedor_id: f.ids.proveedor,
      tipo_documento: "contrato",
      nombre: "Instalaciones Hidrosanitarias SA de CV",
      partida_id: f.ids.partida,
      monto: 2206413.63,
      iva_tipo: "16",
      anticipo_porcentaje: 8.5,
      anticipo_monto: 187503.88,
      fondo_garantia_porcentaje: 5,
      tiene_estimaciones_previas: true,
      estimaciones_previas_count: 6,
      estimado_previo_sin_iva: 1627670.42,
      anticipo_previo_amortizado: 0,
      fg_previo_retenido: 0,
      pagado_previo_con_iva: 0,
    });

    // User creates Avance -> gets EST-07 with exact Larena numbers
    const estId = await f.as("user").mutation(api.requisiciones.createEstimacion, {
      proyecto: f.ids.project,
      subcontratista_id: contratoId,
      solicitante_id: f.ids.users.user,
      solicitante_nombre: "user",
      fecha_solicitud: "03/12/2026",
      estimacion_tipo: "avance",
      periodo_inicio: "2026-10-16",
      periodo_fin: "2026-12-03",
      importe_bruto_sin_iva: 217993.78,
      descripcion: "Amueblado PB a 5N, 80% de piezas instaladas.",
    });

    const created = await f.as("user").query(api.requisiciones.getById, { id: estId });
    expect(created.tipo).toBe("estimacion");
    expect(created.estimacion.codigo).toBe("EST-07");
    expect(created.estimacion.amortizacion_monto).toBe(18525.39);
    expect(created.estimacion.fondo_garantia_monto).toBe(10899.69);
    expect(created.estimacion.subtotal).toBe(188568.7);
    expect(created.estimacion.iva_monto).toBe(30170.99);
    expect(created.estimacion.neto_a_pagar).toBe(218739.69);

    // Finance reviews and adjusts amortization to 10%
    const reviewRes = await f.as("finance").mutation(api.requisiciones.reviewEstimacion, {
      id: estId,
      decision: "Aprobada",
      amortizacion_porcentaje_override: 10,
      amortizacion_ajuste_nota: "Subimos amortización para cubrir saldo de anticipo.",
      nota_revision: "Autorizada con ajuste de amortización.",
    });
    expect(reviewRes.status_revision).toBe("Aprobada");
    expect(reviewRes.estimacion.amortizacion_monto).toBe(21799.38);

    // Register partial payment of 100,000
    const pay1 = await f.as("finance").mutation(api.requisiciones.registerEstimacionPayment, {
      id: estId,
      mode: "create",
      monto_total: 100000,
      fecha: "2026-12-05",
      tipo_pago: "transferencia",
      factura_folio: "F-001",
    });
    expect(pay1.isFullyPaid).toBe(false);

    let afterPartial = await f.as("user").query(api.requisiciones.getById, { id: estId });
    expect(afterPartial.status).toBe("En proceso");
    expect(afterPartial.pagado_estimacion).toBe(100000);
    expect(afterPartial.tiene_factura).toBe(true);

    // Register remaining balance to complete payment
    const remaining = reviewRes.estimacion.neto_a_pagar - 100000;
    const pay2 = await f.as("finance").mutation(api.requisiciones.registerEstimacionPayment, {
      id: estId,
      mode: "create",
      monto_total: remaining,
      fecha: "2026-12-06",
      tipo_pago: "transferencia",
      factura_folio: "F-002",
    });
    expect(pay2.isFullyPaid).toBe(true);

    const afterFinal = await f.as("user").query(api.requisiciones.getById, { id: estId });
    expect(afterFinal.status).toBe("Pagado");

    // Verify partidas.pagado updated via triggers!
    const partidaDoc = await f.t.run((ctx) => ctx.db.get(f.ids.partida));
    expect(partidaDoc.pagado).toBeCloseTo(reviewRes.estimacion.neto_a_pagar, 2);

    // Verify Contract Master Detail Carátula Acumulada
    const detail = await f.as("viewer").query(api.subcontratistas.getContractDetail, {
      id: contratoId,
    });
    expect(detail.summary.porPagar).toBe(0);
    expect(detail.summary.pagadoTotalConIva).toBeCloseTo(reviewRes.estimacion.neto_a_pagar, 2);
    expect(detail.transacciones).toHaveLength(2);
    const contractorDetail = await f.as("contratista").query(api.subcontratistas.getContractDetail, { id: contratoId });
    expect(contractorDetail.contract._id).toBe(contratoId);
    expect(contractorDetail.estimaciones).toEqual([]);
    expect(contractorDetail.transacciones).toEqual([]);
    expect(await f.as("contratista").query(api.subcontratistas.getContractDetail, { id: "invalid" })).toBeNull();

    // Transaction details exposes linkedEstimacion & linkedContrato
    const txDetail = await f
      .as("user")
      .query(api.transacciones.getTransactionDetailsById, { id: pay1.transaccionId });
    expect(txDetail.linkedEstimacion?.codigo).toBe("EST-07");
    expect(txDetail.linkedContrato?._id).toBe(contratoId);
  });

  it("enforces over-contract justification, change orders, anticipo/deductiva/finiquito, and role permissions", async () => {
    const f = await setupFixture();

    const contratoId = await f.as("admin").mutation(api.subcontratistas.createSubcontratista, {
      proyecto: f.ids.project,
      proveedor_id: f.ids.proveedor,
      tipo_documento: "orden_trabajo",
      nombre: "Eléctrico Norte",
      partida_id: f.ids.partida,
      monto: 100000,
      iva_tipo: "16",
      anticipo_porcentaje: 20,
      anticipo_monto: 20000,
      fondo_garantia_porcentaje: 5,
    });

    // Change order OC-01 (+20,000) -> approved raises montoVigente to 120,000
    const ocId = await f.as("user").mutation(api.requisiciones.createOrdenCambio, {
      subcontratista_id: contratoId,
      titulo: "Tablero adicional",
      monto_sin_iva: 20000,
    });
    await expect(
      f.as("user").mutation(api.requisiciones.reviewOrdenCambio, { id: ocId, status: "aprobada" }),
    ).rejects.toThrow();
    await f.as("finance").mutation(api.requisiciones.reviewOrdenCambio, {
      id: ocId,
      status: "aprobada",
    });

    // Over-contract estimation without comment fails
    await expect(
      f.as("user").mutation(api.requisiciones.createEstimacion, {
        proyecto: f.ids.project,
        subcontratista_id: contratoId,
        solicitante_id: f.ids.users.user,
        solicitante_nombre: "user",
        fecha_solicitud: "10/12/2026",
        estimacion_tipo: "avance",
        importe_bruto_sin_iva: 130000,
      }),
    ).rejects.toThrow("excede el monto contratado vigente");

    // With justification comment, it succeeds and flags excede_contrato
    const overId = await f.as("user").mutation(api.requisiciones.createEstimacion, {
      proyecto: f.ids.project,
      subcontratista_id: contratoId,
      solicitante_id: f.ids.users.user,
      solicitante_nombre: "user",
      fecha_solicitud: "10/12/2026",
      estimacion_tipo: "avance",
      importe_bruto_sin_iva: 130000,
      descripcion: "Adicional autorizado en minuta pendiente de OC-02",
    });
    const overReq = await f.as("user").query(api.requisiciones.getById, { id: overId });
    expect(overReq.estimacion.excede_contrato).toBe(true);

    // Deductiva & Anticipo & Finiquito creation
    const antId = await f.as("contratista").mutation(api.requisiciones.createEstimacion, {
      proyecto: f.ids.project,
      subcontratista_id: contratoId,
      solicitante_id: f.ids.users.contratista,
      solicitante_nombre: "contratista",
      fecha_solicitud: "10/12/2026",
      estimacion_tipo: "anticipo",
      importe_bruto_sin_iva: 20000,
    });
    expect((await f.as("contratista").query(api.requisiciones.getById, { id: antId })).estimacion.codigo).toBe("A-01");

    const dedId = await f.as("user").mutation(api.requisiciones.createEstimacion, {
      proyecto: f.ids.project,
      subcontratista_id: contratoId,
      solicitante_id: f.ids.users.user,
      solicitante_nombre: "user",
      fecha_solicitud: "10/12/2026",
      estimacion_tipo: "deductiva",
      importe_bruto_sin_iva: 0,
      deductivas_monto: 2500,
      deductivas_concepto: "Daño en muro",
    });
    const dedReq = await f.as("user").query(api.requisiciones.getById, { id: dedId });
    expect(dedReq.estimacion.codigo).toBe("DED-01");
    expect(dedReq.estimacion.neto_a_pagar).toBe(-2900);

    // Role checks: viewer/finance/almacenista cannot create estimations
    for (const role of ["viewer", "finance", "almacenista"]) {
      await expect(
        f.as(role).mutation(api.requisiciones.createEstimacion, {
          proyecto: f.ids.project,
          subcontratista_id: contratoId,
          solicitante_id: f.ids.users[role],
          solicitante_nombre: role,
          fecha_solicitud: "10/12/2026",
          estimacion_tipo: "avance",
          importe_bruto_sin_iva: 1000,
        }),
      ).rejects.toThrow("Sin permisos");
    }

    // Cannot delete contract with linked estimations
    await expect(
      f.as("admin").mutation(api.subcontratistas.deleteSubcontratista, { id: contratoId }),
    ).rejects.toThrow("estimaciones o pagos vinculados");
  });

  it("prevents concurrent double-amortization on review, syncs deletion/edits of payments, and enforces guards", async () => {
    const f = await setupFixture();

    const cto1 = await f.as("admin").mutation(api.subcontratistas.createSubcontratista, {
      proyecto: f.ids.project,
      proveedor_id: f.ids.proveedor,
      tipo_documento: "contrato",
      nombre: "Contratista A",
      partida_id: f.ids.partida,
      monto: 100000,
      iva_tipo: "16",
      anticipo_porcentaje: 20,
      anticipo_monto: 20000,
      fondo_garantia_porcentaje: 5,
    });
    const cto2 = await f.as("admin").mutation(api.subcontratistas.createSubcontratista, {
      proyecto: f.ids.project,
      proveedor_id: f.ids.proveedor,
      tipo_documento: "contrato",
      nombre: "Contratista B",
      partida_id: f.ids.partida,
      monto: 50000,
      iva_tipo: "16",
    });
    await f.as("admin").mutation(api.subcontratistas.deleteSubcontratista, { id: cto1 });
    const cto3 = await f.as("admin").mutation(api.subcontratistas.createSubcontratista, {
      proyecto: f.ids.project,
      proveedor_id: f.ids.proveedor,
      tipo_documento: "contrato",
      nombre: "Contratista C",
      partida_id: f.ids.partida,
      monto: 100000,
      iva_tipo: "16",
      anticipo_porcentaje: 20,
      anticipo_monto: 20000,
      fondo_garantia_porcentaje: 5,
    });
    const cto3Doc = await f.t.run((ctx) => ctx.db.get(cto3));
    expect(cto3Doc.numero_contrato).toBe("CTO-03");
    expect(cto2).toBeTruthy();

    // Two concurrent pending estimations of 60,000 each -> at creation each assumes 12,000 amort
    const est1 = await f.as("user").mutation(api.requisiciones.createEstimacion, {
      proyecto: f.ids.project,
      subcontratista_id: cto3,
      solicitante_id: f.ids.users.user,
      solicitante_nombre: "user",
      fecha_solicitud: "11/12/2026",
      estimacion_tipo: "avance",
      importe_bruto_sin_iva: 60000,
    });
    const est2 = await f.as("user").mutation(api.requisiciones.createEstimacion, {
      proyecto: f.ids.project,
      subcontratista_id: cto3,
      solicitante_id: f.ids.users.user,
      solicitante_nombre: "user",
      fecha_solicitud: "11/12/2026",
      estimacion_tipo: "avance",
      importe_bruto_sin_iva: 60000,
      descripcion: "Excede monto para prueba concurrente",
    });

    // Approve est1 with 100% of remaining anticipo (33.33% -> capped at 20,000? Let's use 40% = 24,000 -> capped at 20,000)
    const rev1 = await f.as("finance").mutation(api.requisiciones.reviewEstimacion, {
      id: est1,
      decision: "Aprobada",
      amortizacion_porcentaje_override: 40,
      nota_revision: "Amortiza anticipo completo",
    });
    expect(rev1.estimacion.amortizacion_monto).toBe(20000);

    // Approve est2 WITHOUT override -> automatically recalculates and caps amortization at 0 (never over-amortizes!)
    const rev2 = await f.as("finance").mutation(api.requisiciones.reviewEstimacion, {
      id: est2,
      decision: "Aprobada",
      nota_revision: "Autorizada segunda estimación",
    });
    expect(rev2.estimacion.amortizacion_monto).toBe(0);
    // Cannot re-review an already reviewed estimation
    await expect(
      f.as("finance").mutation(api.requisiciones.reviewEstimacion, {
        id: est2,
        decision: "Rechazada",
        nota_revision: "Intento duplicado",
      }),
    ).rejects.toThrow("ya fue revisada");

    // Validation & legacy mutation guards
    await expect(
      f.as("user").mutation(api.requisiciones.createEstimacion, {
        proyecto: f.ids.project,
        subcontratista_id: cto3,
        solicitante_id: f.ids.users.user,
        solicitante_nombre: "user",
        fecha_solicitud: "11/12/2026",
        estimacion_tipo: "avance",
        importe_bruto_sin_iva: 1000,
        deductivas_monto: 5000,
        deductivas_concepto: "Exceso deductiva",
      }),
    ).rejects.toThrow("Deductiva");

    await expect(
      f.as("user").mutation(api.requisiciones.createEstimacion, {
        proyecto: f.ids.project,
        subcontratista_id: cto3,
        solicitante_id: f.ids.users.user,
        solicitante_nombre: "user",
        fecha_solicitud: "11/12/2026",
        estimacion_tipo: "finiquito",
        importe_bruto_sin_iva: 0,
        liberar_fondo_garantia: false,
      }),
    ).rejects.toThrow("no tiene importes");

    // Legacy requisition mutations must reject estimations
    await expect(
      f.as("admin").mutation(api.requisiciones.updateStatus, {
        id: est1,
        status: "Pagado",
        changed_by_id: f.ids.users.admin,
        changed_by_name: "admin",
      }),
    ).rejects.toThrow("flujo de pagos");

    await expect(
      f.as("user").mutation(api.requisiciones.requestOnsitePayment, {
        id: est1,
        importe: 1000,
        motivo: "Intento legado",
      }),
    ).rejects.toThrow("flujo de estimaciones");

    // Cannot change partida on a contract with linked estimations
    const otherPartida = await f.t.run((ctx) =>
      ctx.db.insert("partidas", {
        proyecto: f.ids.project,
        nombre: "ELÉCTRICO",
        familia: "",
        sub_partida: "",
        nivel: 1,
        unidad: "lote",
        cantidad: 1,
        precio_unitario: 100000,
        presupuesto_original: 100000,
        presupuesto_aprobado: 100000,
        pagado: 0,
        por_gastar: 100000,
        archivo_origen: "test.xlsx",
      }),
    );
    await expect(
      f.as("admin").mutation(api.subcontratistas.updateSubcontratista, {
        id: cto3,
        partida_id: otherPartida,
      }),
    ).rejects.toThrow("estimaciones o pagos vinculados");

    // Pay est1 in full
    const pay = await f.as("finance").mutation(api.requisiciones.registerEstimacionPayment, {
      id: est1,
      mode: "create",
      monto_total: rev1.estimacion.neto_a_pagar,
      fecha: "2026-12-12",
      tipo_pago: "transferencia",
      factura_folio: "F-100",
    });
    expect(pay.isFullyPaid).toBe(true);
    expect((await f.as("user").query(api.requisiciones.getById, { id: est1 })).status).toBe("Pagado");

    // Paid estimation cannot be cancelled
    await expect(
      f.as("admin").mutation(api.requisiciones.updateStatus, {
        id: est1,
        status: "Cancelado",
        changed_by_id: f.ids.users.admin,
        changed_by_name: "admin",
      }),
    ).rejects.toThrow("pagos registrados");

    // Edit linked transaction via applyPaymentEdit -> changing status to Por pagar reverts estimation to En proceso
    const editCtx = await f.as("admin").query(api.transacciones.getEditContext, {
      id: pay.transaccionId,
    });
    expect(editCtx.status).toBe("ready");
    const previewEdit = await f.as("admin").query(api.transacciones.previewEdit, {
      id: pay.transaccionId,
      fields: { status: "Por pagar" },
      amounts: editCtx.context.lineItems.map((i) => ({ id: i._id, monto: i.monto })),
      expectedSource: editCtx.context.source,
    });
    await f.as("admin").mutation(api.transacciones.saveEdit, {
      id: pay.transaccionId,
      fields: { status: "Por pagar" },
      amounts: editCtx.context.lineItems.map((i) => ({ id: i._id, monto: i.monto })),
      expectedSource: editCtx.context.source,
      expectedScope: previewEdit.expectedScope,
    });
    const afterEditReq = await f.as("user").query(api.requisiciones.getById, { id: est1 });
    expect(afterEditReq.status).toBe("En proceso");

    // Restore to Pagado via saveEdit, then delete transaction and verify revert to En proceso
    const editCtx2 = await f.as("admin").query(api.transacciones.getEditContext, {
      id: pay.transaccionId,
    });
    const previewEdit2 = await f.as("admin").query(api.transacciones.previewEdit, {
      id: pay.transaccionId,
      fields: { status: "Pagado" },
      amounts: editCtx2.context.lineItems.map((i) => ({ id: i._id, monto: i.monto })),
      expectedSource: editCtx2.context.source,
    });
    await f.as("admin").mutation(api.transacciones.saveEdit, {
      id: pay.transaccionId,
      fields: { status: "Pagado" },
      amounts: editCtx2.context.lineItems.map((i) => ({ id: i._id, monto: i.monto })),
      expectedSource: editCtx2.context.source,
      expectedScope: previewEdit2.expectedScope,
    });
    expect((await f.as("user").query(api.requisiciones.getById, { id: est1 })).status).toBe("Pagado");

    await f.as("admin").mutation(api.transacciones.deleteTransaction, { id: pay.transaccionId });
    const afterDeleteReq = await f.as("user").query(api.requisiciones.getById, { id: est1 });
    expect(afterDeleteReq.status).toBe("En proceso");
    expect((await f.t.run((ctx) => ctx.db.get(f.ids.partida))).pagado).toBe(0);

    // Pure FG release Finiquito succeeds, and Deductiva cannot register payment
    const finFg = await f.as("user").mutation(api.requisiciones.createEstimacion, {
      proyecto: f.ids.project,
      subcontratista_id: cto3,
      solicitante_id: f.ids.users.user,
      solicitante_nombre: "user",
      fecha_solicitud: "12/12/2026",
      estimacion_tipo: "finiquito",
      importe_bruto_sin_iva: 0,
      liberar_fondo_garantia: true,
      descripcion: "Liberación de FG",
    });
    const finDoc = await f.as("user").query(api.requisiciones.getById, { id: finFg });
    expect(finDoc.estimacion.devolucion_fg_monto).toBe(6000);
    expect(finDoc.estimacion.neto_a_pagar).toBe(6960);

    const dedReqId = await f.as("user").mutation(api.requisiciones.createEstimacion, {
      proyecto: f.ids.project,
      subcontratista_id: cto3,
      solicitante_id: f.ids.users.user,
      solicitante_nombre: "user",
      fecha_solicitud: "12/12/2026",
      estimacion_tipo: "deductiva",
      importe_bruto_sin_iva: 0,
      deductivas_monto: 1000,
      deductivas_concepto: "Cargo en finiquito",
    });
    await f.as("finance").mutation(api.requisiciones.reviewEstimacion, {
      id: dedReqId,
      decision: "Aprobada",
    });
    await expect(
      f.as("finance").mutation(api.requisiciones.registerEstimacionPayment, {
        id: dedReqId,
        mode: "create",
        monto_total: 100,
        fecha: "2026-12-12",
        tipo_pago: "transferencia",
      }),
    ).rejects.toThrow("no genera un importe a pagar");

    // Deductive OC exceeding montoVigente is blocked
    await expect(
      f.as("user").mutation(api.requisiciones.createOrdenCambio, {
        subcontratista_id: cto3,
        titulo: "Deductiva excesiva",
        monto_sin_iva: -150000,
      }),
    ).rejects.toThrow("por debajo de cero");
  });
});
