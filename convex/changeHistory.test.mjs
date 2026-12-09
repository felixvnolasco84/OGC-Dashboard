import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import schema from "./schema";
import { api } from "./_generated/api";
import { diffFields, serializeHistoryValue } from "./changeHistory";
import { deleteStorageIfUnreferenced } from "./documentos";

const modules = import.meta.glob(["./**/*.ts", "./_generated/*.js"]);

describe("Change history, audit exposure, and financial file versioning", () => {
  it("computes deterministic field diffs and skips empty values", () => {
    expect(serializeHistoryValue("")).toBeUndefined();
    expect(serializeHistoryValue("  ")).toBeUndefined();
    expect(serializeHistoryValue(null)).toBeUndefined();
    expect(serializeHistoryValue(0)).toBe("0");
    expect(serializeHistoryValue(false)).toBe("false");
    expect(serializeHistoryValue({ b: 2, a: 1 })).toBe('{"a":1,"b":2}');

    const diffs = diffFields(
      { monto: 100, nota: "   ", moneda: "MXN", activo: true },
      { monto: 150, nota: undefined, moneda: "MXN", activo: false },
      ["monto", "nota", "moneda", "activo"],
    );
    expect(diffs).toEqual([
      { field: "monto", old_value: "100", new_value: "150" },
      { field: "activo", old_value: "true", new_value: "false" },
    ]);
  });

  it("records entity_change_history across all 7 entities and enforces role/project permissions", async () => {
    const t = convexTest(schema, modules);

    const ids = await t.run(async (ctx) => {
      const project = await ctx.db.insert("desarrollos", {
        nombre: "Obra Auditoría",
        descripcion: "",
        image: "",
        organization_id: "org-a",
        moneda_principal: "MXN",
      });
      const otherProject = await ctx.db.insert("desarrollos", {
        nombre: "Obra Ajena",
        descripcion: "",
        image: "",
        organization_id: "org-b",
      });
      const salesProject = await ctx.db.insert("sales_projects", {
        nombre: "Proyecto Ventas",
        descripcion: "",
        image: "",
        organization_id: "org-a",
      });
      const otherSalesProject = await ctx.db.insert("sales_projects", {
        nombre: "Ventas Ajeno",
        descripcion: "",
        image: "",
        organization_id: "org-b",
      });

      const admin = await ctx.db.insert("users", {
        clerkId: "admin-u",
        email: "admin@test.invalid",
        name: "Admin Test",
        role: "admin",
        organization_id: "org-a",
        allowed_desarrollos: [project],
        allowed_sales_projects: [salesProject],
        created_at: 0,
      });
      await ctx.db.insert("users", {
        clerkId: "viewer-u",
        email: "viewer@test.invalid",
        name: "Viewer Test",
        role: "viewer",
        organization_id: "org-a",
        allowed_desarrollos: [project],
        allowed_sales_projects: [salesProject],
        created_at: 0,
      });
      await ctx.db.insert("users", {
        clerkId: "contratista-u",
        email: "contratista@test.invalid",
        name: "Contratista Test",
        role: "contratista",
        organization_id: "org-a",
        allowed_desarrollos: [project],
        allowed_sales_projects: [],
        created_at: 0,
      });
      await ctx.db.insert("users", {
        clerkId: "outsider-u",
        email: "outsider@test.invalid",
        name: "Outsider Test",
        role: "user",
        organization_id: "org-b",
        allowed_desarrollos: [otherProject],
        allowed_sales_projects: [otherSalesProject],
        created_at: 0,
      });

      const rootPartida = await ctx.db.insert("partidas", {
        proyecto: project,
        nombre: "ESTRUCTURA",
        nivel: 1,
        familia: "",
        sub_partida: "",
        unidad: "lote",
        cantidad: 1,
        precio_unitario: 1000,
        presupuesto_original: 1000,
        presupuesto_aprobado: 1000,
        pagado: 0,
        por_gastar: 1000,
        archivo_origen: "test",
      });
      await ctx.db.insert("partidas", {
        proyecto: project,
        nivel: 2,
        nombre: "ESTRUCTURA",
        partida_nombre: "ESTRUCTURA",
        familia: "ACERO",
        sub_partida: "",
        unidad: "kg",
        cantidad: 1,
        precio_unitario: 1000,
        presupuesto_original: 1000,
        presupuesto_aprobado: 1000,
        pagado: 0,
        por_gastar: 1000,
        archivo_origen: "test",
      });
      await ctx.db.insert("meticas_presupuesto", {
        proyecto: project,
        presupuesto_original: 1000,
        presupuesto_aprobado: 1000,
        gasto_total: 0,
        por_gastar: 1000,
      });

      const planStorage1 = await ctx.storage.store(new Blob(["pdf-v1"], { type: "application/pdf" }));
      const planStorage2 = await ctx.storage.store(new Blob(["pdf-v2"], { type: "application/pdf" }));

      return {
        project,
        salesProject,
        admin,
        rootPartida,
        planStorage1,
        planStorage2,
      };
    });

    const adminClient = t.withIdentity({ subject: "admin-u" });
    const viewerClient = t.withIdentity({ subject: "viewer-u" });
    const contratistaClient = t.withIdentity({ subject: "contratista-u" });
    const outsiderClient = t.withIdentity({ subject: "outsider-u" });

    // 1. Partida: create, update, delete
    const subPartidaId = await adminClient.mutation(api.partida.createPartida, {
      proyecto: ids.project,
      nivel: 3,
      nombre: "ESTRUCTURA",
      partida_nombre: "ESTRUCTURA",
      familia: "ACERO",
      sub_partida: "VARILLA 3/8",
      unidad: "kg",
      cantidad: 10,
      precio_unitario: 50,
      presupuesto_original: 500,
      presupuesto_aprobado: 500,
      pagado: 0,
      archivo_origen: "test",
    });
    const impact = await adminClient.query(api.partida.getEditImpact, {
      id: subPartidaId,
      proyecto: ids.project,
      nivel: 3,
      changes: { presupuesto_aprobado: 650 },
    });
    await adminClient.mutation(api.partida.update, {
      id: subPartidaId,
      proyecto: ids.project,
      nivel: 3,
      changes: { presupuesto_aprobado: 650 },
      expectedReview: impact.expectedReview,
    });

    const partidaHistory = await viewerClient.query(api.changeHistory.getEntityHistory, {
      entity_type: "partida",
      entity_id: String(subPartidaId),
    });
    expect(partidaHistory.map((r) => r.action)).toEqual(["updated", "created"]);
    expect(partidaHistory[0].changes).toEqual([
      { field: "presupuesto_aprobado", old_value: "500", new_value: "650" },
    ]);

    // 2. Proveedor: create, update, archive, reactivate, merge
    const provA = await adminClient.mutation(api.proveedores.create, {
      razon_social: "Aceros Alfa SA",
      rfc: "AAL010101AAA",
    });
    const provB = await adminClient.mutation(api.proveedores.create, {
      razon_social: "Aceros Beta SA",
    });
    await adminClient.mutation(api.proveedores.update, {
      id: provA,
      razon_social: "Aceros Alfa SA de CV",
      banco: "BBVA",
    });
    await adminClient.mutation(api.proveedores.archive, { id: provA });
    await adminClient.mutation(api.proveedores.reactivate, { id: provA });
    await adminClient.mutation(api.proveedores.merge, {
      source_id: provB,
      target_id: provA,
    });

    const provAHistory = await adminClient.query(api.changeHistory.getEntityHistory, {
      entity_type: "proveedor",
      entity_id: String(provA),
    });
    expect(provAHistory.map((r) => r.action)).toEqual([
      "merged",
      "reactivated",
      "archived",
      "updated",
      "created",
    ]);

    // Non-admin cannot view provider history
    await expect(
      viewerClient.query(api.changeHistory.getEntityHistory, {
        entity_type: "proveedor",
        entity_id: String(provA),
      }),
    ).rejects.toThrow();

    // 3. Transaccion: create, saveEdit (line item + status), delete
    const txRes = await adminClient.mutation(api.transacciones.createTransaction, {
      proyecto: ids.project,
      proveedor_id: provA,
      monto_total: 200,
      fecha: "10/11/2026",
      tipo_pago: "transferencia",
      moneda: "MXN",
      tipo_cambio: "1",
      status: "Por pagar",
      categoria: "Material",
      factura: "FAC-100",
      lineItems: [
        {
          partida_id: subPartidaId,
          partida: "ESTRUCTURA",
          familia: "ACERO",
          sub_partida: "VARILLA 3/8",
          monto: 200,
        },
      ],
    });
    const editCtx = await adminClient.query(api.transacciones.getEditContext, {
      id: txRes.transaccionId,
    });
    expect(editCtx.status).toBe("ready");
    if (editCtx.status !== "ready") throw new Error("Expected ready edit context");
    const pagoId = editCtx.context.lineItems[0]._id;
    const txReview = await adminClient.query(api.transacciones.previewEdit, {
      id: txRes.transaccionId,
      fields: { status: "Pagado" },
      amounts: [{ id: pagoId, monto: 250 }],
      expectedSource: editCtx.context.source,
    });
    if (txReview.status !== "ready") throw new Error("Expected ready tx review");
    await adminClient.mutation(api.transacciones.saveEdit, {
      id: txRes.transaccionId,
      fields: { status: "Pagado" },
      amounts: [{ id: pagoId, monto: 250 }],
      expectedSource: editCtx.context.source,
      expectedScope: txReview.expectedScope,
    });
    await adminClient.mutation(api.transacciones.deleteTransaction, {
      id: txRes.transaccionId,
    });

    const txHistory = await adminClient.query(api.changeHistory.getEntityHistory, {
      entity_type: "transaccion",
      entity_id: String(txRes.transaccionId),
    });
    expect(txHistory.map((r) => r.action)).toEqual(["deleted", "updated", "created"]);
    expect(txHistory[1].changes?.some((c) => c.field === "status" && c.new_value === "Pagado")).toBe(true);
    expect(txHistory[1].changes?.some((c) => c.field.startsWith("concepto:") && c.new_value === "250")).toBe(true);

    // Delete subPartida after deleting transaction so deletion audit is also tested
    const delImpact = await adminClient.query(api.partida.getDeletionImpact, {
      id: subPartidaId,
      projectId: ids.project,
    });
    await adminClient.mutation(api.partida.deletePartida, {
      id: subPartidaId,
      projectId: ids.project,
      expectedScope: delImpact.expectedScope,
    });
    const partidaHistoryAfterDelete = await adminClient.query(api.changeHistory.getEntityHistory, {
      entity_type: "partida",
      entity_id: String(subPartidaId),
    });
    expect(partidaHistoryAfterDelete[0].action).toBe("deleted");

    // 4. Plano + annotations
    const planoId = await adminClient.mutation(api.planos.create, {
      proyecto: ids.project,
      storage_id: ids.planStorage1,
      nombre_archivo: "A-101.pdf",
      titulo: "Planta Baja",
      numero: "A-101",
      disciplina: "Arquitectura",
      revision: "Rev. A",
      status: "Vigente",
      type: "application/pdf",
      size: 1024,
    });
    await adminClient.mutation(api.planos.updateMetadata, {
      plano_id: planoId,
      titulo: "Planta Baja Nivel 1",
      numero: "A-101",
      disciplina: "Arquitectura",
      revision: "Rev. A",
      status: "Vigente",
    });
    await adminClient.mutation(api.planos.replacePlanFile, {
      plano_id: planoId,
      storage_id: ids.planStorage2,
      nombre_archivo: "A-101-revB.pdf",
      type: "application/pdf",
      size: 2048,
      revision: "Rev. B",
      nota: "Ajuste estructural",
    });
    const annId = await adminClient.mutation(api.planos.createAnnotation, {
      plano_id: planoId,
      pagina: 1,
      tipo: "pin",
      x: 0.5,
      y: 0.5,
      comentario: "Verificar cota de eje",
    });
    await adminClient.mutation(api.planos.setAnnotationStatus, {
      anotacion_id: annId,
      status: "Resuelta",
    });

    const planoHistory = await contratistaClient.query(api.changeHistory.getEntityHistory, {
      entity_type: "plano",
      entity_id: String(planoId),
    });
    expect(planoHistory.map((r) => r.action)).toEqual([
      "annotation_resolved",
      "annotation_created",
      "file_replaced",
      "updated",
      "created",
    ]);

    // 5. Ingreso
    const ingresoId = await adminClient.mutation(api.ingresos.create, {
      proyecto: ids.project,
      monto: 50000,
      fecha: "12/11/2026",
      moneda: "MXN",
      descripcion: "Anticipo cliente",
    });
    await adminClient.mutation(api.ingresos.update, {
      id: ingresoId,
      monto: 55000,
    });
    const ingresoHistory = await viewerClient.query(api.changeHistory.getEntityHistory, {
      entity_type: "ingreso",
      entity_id: String(ingresoId),
    });
    expect(ingresoHistory.map((r) => r.action)).toEqual(["updated", "created"]);

    // 6. Sales Partida & Sales Transaccion
    const salesPartidaId = await adminClient.mutation(api.sales_partidas.createSalesPartida, {
      sales_proyecto: ids.salesProject,
      nivel: 3,
      nombre: "TORRE A",
      familia: "ACABADOS",
      sub_partida: "PISO",
      unidad: "m2",
      cantidad: 100,
      precio_unitario: 400,
      presupuesto_original: 40000,
      presupuesto_aprobado: 40000,
      pagado: 0,
      archivo_origen: "test",
    });
    await adminClient.mutation(api.sales_partidas.update, {
      id: salesPartidaId,
      nivel: 3,
      nombre: "TORRE A",
      familia: "ACABADOS",
      sub_partida: "PISO",
      unidad: "m2",
      cantidad: 100,
      precio_unitario: 450,
      presupuesto_original: 40000,
      presupuesto_aprobado: 45000,
      pagado: 0,
      archivo_origen: "test",
      sales_proyecto: ids.salesProject,
    });
    const salesTxId = await adminClient.mutation(api.sales_transacciones.createSalesTransaction, {
      sales_proyecto: ids.salesProject,
      nombre_cliente: "Cliente Uno",
      monto_total: 10000,
      fecha: "15/11/2026",
      tipo_pago: "transferencia",
      moneda: "MXN",
      tipo_cambio: "1",
      status: "Pagado",
      lineItems: [{ sales_partida_id: salesPartidaId, monto: 10000 }],
    });
    await adminClient.mutation(api.sales_transacciones.deleteTransaction, {
      id: salesTxId,
    });

    const salesPartidaHistory = await viewerClient.query(api.changeHistory.getEntityHistory, {
      entity_type: "sales_partida",
      entity_id: String(salesPartidaId),
    });
    expect(salesPartidaHistory.map((r) => r.action)).toEqual(["updated", "created"]);

    const salesTxHistory = await viewerClient.query(api.changeHistory.getEntityHistory, {
      entity_type: "sales_transaccion",
      entity_id: String(salesTxId),
    });
    expect(salesTxHistory.map((r) => r.action)).toEqual(["deleted", "created"]);

    // 7. Aggregated project audit & permission boundaries
    const projectAuditViewer = await viewerClient.query(api.changeHistory.getProjectAuditHistory, {
      proyecto: ids.project,
    });
    expect(new Set(projectAuditViewer.map((r) => r.entity_type))).toEqual(
      new Set(["partida", "transaccion", "plano", "ingreso"]),
    );

    const projectAuditContratista = await contratistaClient.query(api.changeHistory.getProjectAuditHistory, {
      proyecto: ids.project,
    });
    expect(projectAuditContratista.length).toBeGreaterThan(0);
    expect(projectAuditContratista.every((r) => r.entity_type === "plano")).toBe(true);

    // Contratista is blocked from financial entity histories & sales audit
    await expect(
      contratistaClient.query(api.changeHistory.getEntityHistory, {
        entity_type: "transaccion",
        entity_id: String(txRes.transaccionId),
      }),
    ).rejects.toThrow();
    await expect(
      contratistaClient.query(api.changeHistory.getSalesProjectAuditHistory, {
        sales_proyecto: ids.salesProject,
      }),
    ).rejects.toThrow();

    // Outsider without project access is rejected
    await expect(
      outsiderClient.query(api.changeHistory.getProjectAuditHistory, {
        proyecto: ids.project,
      }),
    ).rejects.toThrow();
    await expect(
      outsiderClient.query(api.changeHistory.getSalesProjectAuditHistory, {
        sales_proyecto: ids.salesProject,
      }),
    ).rejects.toThrow();
  });

  it("logs comment_edited and comment_deleted in tarea_history", async () => {
    const t = convexTest(schema, modules);
    const { project } = await t.run(async (ctx) => {
      const p = await ctx.db.insert("desarrollos", {
        nombre: "Proyecto Tareas",
        descripcion: "",
        image: "",
        organization_id: "org-t",
      });
      await ctx.db.insert("users", {
        clerkId: "u-task",
        email: "task@test.invalid",
        name: "Task User",
        role: "admin",
        organization_id: "org-t",
        allowed_desarrollos: [p],
        created_at: 0,
      });
      return { project: p };
    });

    const authed = t.withIdentity({ subject: "u-task" });
    const taskId = await authed.mutation(api.tareas.create, {
      proyecto: project,
      titulo: "Revisar bitácora",
      asignados: [],
      status: "Pendiente",
      prioridad: "Media",
      categoria: "General",
    });
    const commentId = await authed.mutation(api.tareas.addComment, {
      id: taskId,
      comment: "Primer comentario",
      operationId: "operation-add-001",
    });
    await authed.mutation(api.tareas.editComment, {
      id: commentId,
      tarea_id: taskId,
      comment: "Comentario corregido",
      expectedRevision: 1,
      operationId: "operation-edit-001",
    });
    await authed.mutation(api.tareas.removeComment, {
      id: commentId,
      tarea_id: taskId,
      expectedRevision: 2,
      operationId: "operation-del-001",
    });

    const detail = await authed.query(api.tareas.getDetail, { id: taskId });
    const actions = detail?.history.map((h) => h.action) ?? [];
    expect(actions).toHaveLength(4);
    expect(new Set(actions)).toEqual(
      new Set(["comment_deleted", "comment_edited", "comment_added", "created"]),
    );
  });

  it("preserves replaced file versions and protects _storage in OGC and ingresos_documentos", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const project = await ctx.db.insert("desarrollos", {
        nombre: "Obra Docs Fin",
        descripcion: "",
        image: "",
        organization_id: "org-f",
      });
      const admin = await ctx.db.insert("users", {
        clerkId: "fin-admin",
        email: "fin@test.invalid",
        name: "Fin Admin",
        role: "finance",
        organization_id: "org-f",
        allowed_desarrollos: [project],
        created_at: 0,
      });
      const movId = await ctx.db.insert("ogc_movimientos", {
        tipo: "ingreso",
        categoria: "HONORARIOS",
        monto: 12000,
        fecha: "10/11/2026",
        moneda: "MXN",
        proyecto: project,
        status: "activo",
        organization_id: "org-f",
        created_by_id: admin,
        created_by_name: "Fin Admin",
        created_at: Date.now(),
      });

      const blob1 = new Blob(["proof-v1"], { type: "application/pdf" });
      const blob2 = new Blob(["proof-v2"], { type: "application/pdf" });
      const proof1 = await ctx.storage.store(blob1);
      const proof2 = await ctx.storage.store(blob2);
      const ingBlob1 = new Blob(["ing-v1"], { type: "application/pdf" });
      const ingBlob2 = new Blob(["ing-v2"], { type: "application/pdf" });
      const ingStorage1 = await ctx.storage.store(ingBlob1);
      const ingStorage2 = await ctx.storage.store(ingBlob2);

      return {
        project,
        movId,
        proof1,
        proof2,
        proof1Size: blob1.size,
        proof2Size: blob2.size,
        ingStorage1,
        ingStorage2,
      };
    });

    const finClient = t.withIdentity({ subject: "fin-admin" });

    // Seed an existing invoice proof on the OGC movement, then remove it via setInvoiceEvidence
    // (avoids convex-test's unsupported storage.getMetadata syscall while exercising the archive path)
    await t.run(async (ctx) => {
      await ctx.db.patch(ids.movId, {
        factura_referencia: "FOL-01",
        factura_comprobante: {
          storage_id: ids.proof1,
          nombre: "comprobante-v1.pdf",
          type: "application/pdf",
          size: ids.proof1Size,
          uploaded_at: Date.now(),
        },
      });
    });
    await finClient.mutation(api.ogc_movimientos.setInvoiceEvidence, {
      id: ids.movId,
      referencia: "FOL-02",
      remove_comprobante: true,
    });

    const proofHistory = await finClient.query(api.ogc_movimientos.getInvoiceProofHistory, {
      movimiento_id: ids.movId,
    });
    expect(proofHistory).toHaveLength(1);
    expect(proofHistory[0].nombre).toBe("comprobante-v1.pdf");
    expect(proofHistory[0].referencia).toBe("FOL-01");
    expect(proofHistory[0].url).toBeTruthy();

    const auditDesc = await finClient.query(api.ogc_movimientos.getAudit, {
      movimiento_id: ids.movId,
    });
    expect(auditDesc).toHaveLength(1);
    expect(auditDesc[0].action).toBe("invoice_evidence_updated");

    // deleteStorageIfUnreferenced must protect proof1 while referenced in financial_document_history
    await t.run(async (ctx) => {
      await deleteStorageIfUnreferenced(ctx, ids.proof1);
      const urlStillExists = await ctx.storage.getUrl(ids.proof1);
      expect(urlStillExists).toBeTruthy();
    });

    // Ingreso document replacement preserves previous version in financial_document_history
    const ingresoId = await finClient.mutation(api.ingresos.create, {
      proyecto: ids.project,
      monto: 30000,
      fecha: "14/11/2026",
      moneda: "MXN",
      descripcion: "Pago 1",
    });
    const docId = await finClient.mutation(api.ingresos_documentos.create, {
      ingreso_id: ingresoId,
      proyecto: ids.project,
      nombre: "factura-v1.pdf",
      storage_id: ids.ingStorage1,
      type: "factura",
      size: 6,
    });
    await finClient.mutation(api.ingresos_documentos.replace, {
      id: docId,
      storage_id: ids.ingStorage2,
      nombre: "factura-v2.pdf",
      type: "factura",
      size: 6,
    });

    const docHistory = await finClient.query(api.ingresos_documentos.getHistory, {
      documento_id: docId,
    });
    expect(docHistory).toHaveLength(1);
    expect(docHistory[0].nombre).toBe("factura-v1.pdf");
    expect(docHistory[0].url).toBeTruthy();

    await t.run(async (ctx) => {
      await deleteStorageIfUnreferenced(ctx, ids.ingStorage1);
      expect(await ctx.storage.getUrl(ids.ingStorage1)).toBeTruthy();
    });
  });
});
