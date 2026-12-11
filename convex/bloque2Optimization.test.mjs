import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import schema from "./schema";
import { api } from "./_generated/api";

const modules = import.meta.glob(["./**/*.ts", "./_generated/*.js"]);

describe("Bloque 2: indexed queries, N+1 batching, syncGastado, and pagination", () => {
  it("preserves the original row order in construction and sales budgets", async () => {
    const t = convexTest(schema, modules);
    const { project, salesProject } = await t.run(async (ctx) => {
      const projectFields = { nombre: "Presupuesto", descripcion: "", image: "" };
      const project = await ctx.db.insert("desarrollos", projectFields);
      const salesProject = await ctx.db.insert("sales_projects", projectFields);
      const amounts = {
        unidad: "", cantidad: 1, precio_unitario: 100,
        presupuesto_original: 100, presupuesto_aprobado: 100, pagado: 0,
        sub_partida: "", archivo_origen: "",
      };
      const rows = [
        { nivel: 1, nombre: "ZANJAS", familia: "" },
        { nivel: 2, nombre: "ZANJAS", partida_nombre: "ZANJAS", familia: "EXCAVACIÓN" },
        { nivel: 1, nombre: "ACABADOS", familia: "" },
      ];
      for (const row of rows) {
        await ctx.db.insert("partidas", { ...amounts, ...row, proyecto: project });
        await ctx.db.insert("sales_partidas", { ...amounts, ...row, sales_proyecto: salesProject });
      }
      return { project, salesProject };
    });
    const rowLabels = (rows) => rows.map(({ nombre, familia }) => familia || nombre);

    const first = await t.query(api.partida.getByProjectPaginated, {
      projectId: project,
      paginationOpts: { numItems: 2, cursor: null },
    });
    expect(rowLabels(first.page)).toEqual(["ZANJAS", "EXCAVACIÓN"]);
    expect(first.isDone).toBe(false);

    const second = await t.query(api.partida.getByProjectPaginated, {
      projectId: project,
      paginationOpts: { numItems: 2, cursor: first.continueCursor },
    });
    expect(rowLabels(second.page)).toEqual(["ACABADOS"]);
    expect(second.isDone).toBe(true);

    const sales = await t.query(api.sales_partidas.getBySalesProject, { salesProjectId: salesProject });
    expect(rowLabels(sales)).toEqual(["ZANJAS", "EXCAVACIÓN", "ACABADOS"]);
  });

  it("syncGastadoForAllPartidas excludes unpaid transactions and updates rollup hierarchy", async () => {
    const t = convexTest(schema, modules);
    const { project, root, family, leaf } = await t.run(async (ctx) => {
      const proj = await ctx.db.insert("desarrollos", {
        nombre: "Proyecto Sync",
        descripcion: "Test",
        image: "",
        organization_id: "org-b2",
        initial_budget_status: "completed",
      });
      await ctx.db.insert("users", {
        clerkId: "admin-b2",
        email: "admin@b2.test",
        name: "Admin",
        role: "admin",
        organization_id: "org-b2",
        allowed_desarrollos: [proj],
        created_at: 0,
      });
      const r = await ctx.db.insert("partidas", {
        proyecto: proj,
        nombre: "OBRA",
        familia: "",
        sub_partida: "",
        nivel: 1,
        unidad: "pza",
        cantidad: 1,
        precio_unitario: 1000,
        presupuesto_original: 1000,
        presupuesto_aprobado: 1000,
        pagado: 999,
        por_gastar: 1,
        archivo_origen: "",
      });
      const f = await ctx.db.insert("partidas", {
        proyecto: proj,
        nombre: "OBRA",
        familia: "ACERO",
        sub_partida: "",
        partida_nombre: "OBRA",
        nivel: 2,
        unidad: "pza",
        cantidad: 1,
        precio_unitario: 1000,
        presupuesto_original: 1000,
        presupuesto_aprobado: 1000,
        pagado: 999,
        por_gastar: 1,
        archivo_origen: "",
      });
      const l = await ctx.db.insert("partidas", {
        proyecto: proj,
        nombre: "OBRA",
        familia: "ACERO",
        sub_partida: "VARILLA",
        partida_nombre: "OBRA",
        nivel: 3,
        unidad: "pza",
        cantidad: 1,
        precio_unitario: 1000,
        presupuesto_original: 1000,
        presupuesto_aprobado: 1000,
        pagado: 999,
        por_gastar: 1,
        archivo_origen: "",
      });
      const txPaid = await ctx.db.insert("transacciones", {
        proyecto: proj,
        monto_total: 400,
        fecha: "2026-06-01",
        tipo_pago: "transferencia",
        moneda: "MXN",
        tipo_cambio: "1",
        status: "Pagado",
      });
      const txPending = await ctx.db.insert("transacciones", {
        proyecto: proj,
        monto_total: 250,
        fecha: "2026-06-02",
        tipo_pago: "transferencia",
        moneda: "MXN",
        tipo_cambio: "1",
        status: "Por pagar",
      });
      await ctx.db.insert("pagos", {
        transaccion_id: txPaid,
        partida_id: l,
        proyecto_id: proj,
        monto: 400,
      });
      await ctx.db.insert("pagos", {
        transaccion_id: txPending,
        partida_id: l,
        proyecto_id: proj,
        monto: 250,
      });
      return { project: proj, root: r, family: f, leaf: l };
    });

    const summary = await t.withIdentity({ subject: "admin-b2" }).mutation(
      api.partida.syncGastadoForAllPartidas,
      { projectId: project },
    );

    expect(summary).toMatchObject({ total: 3, updated: 3, skipped: 0 });
    const updated = await t.run(async (ctx) => ({
      root: await ctx.db.get(root),
      family: await ctx.db.get(family),
      leaf: await ctx.db.get(leaf),
    }));
    expect(updated.leaf?.pagado).toBe(400);
    expect(updated.family?.pagado).toBe(400);
    expect(updated.root?.pagado).toBe(400);
    expect(updated.root?.por_gastar).toBe(600);
  });

  it("handles indexed partidas, sales_pagos, pagos, users, and ingresos_documentos without DB .filter()", async () => {
    const t = convexTest(schema, modules);
    const { project, salesProject, storageId } = await t.run(async (ctx) => {
      const proj = await ctx.db.insert("desarrollos", {
        nombre: "Proyecto Filtros",
        descripcion: "Test",
        image: "",
        organization_id: "org-f",
        initial_budget_status: "completed",
      });
      await ctx.db.insert("users", {
        clerkId: "user-f",
        email: "user@f.test",
        name: "User F",
        role: "admin",
        organization_id: "org-f",
        allowed_desarrollos: [proj],
        created_at: 0,
      });
      await ctx.db.insert("users", {
        clerkId: "pending:invited@f.test",
        email: "invited@f.test",
        name: "Invited",
        role: "user",
        invitation_status: "pending",
        organization_id: "org-f",
        allowed_desarrollos: [proj],
        created_at: 0,
      });
      await ctx.db.insert("partidas", {
        proyecto: proj,
        nombre: "OBRA",
        familia: "CIMBRA",
        sub_partida: "TRIPLAY",
        partida_nombre: "OBRA",
        nivel: 3,
        unidad: "m2",
        cantidad: 10,
        precio_unitario: 100,
        presupuesto_original: 1000,
        presupuesto_aprobado: 1000,
        pagado: 200,
        por_gastar: 0,
        archivo_origen: "",
      });

      const sp = await ctx.db.insert("sales_projects", {
        nombre: "Ventas Test",
        descripcion: "Test",
        image: "",
        organization_id: "org-f",
      });
      const spLeaf = await ctx.db.insert("sales_partidas", {
        sales_proyecto: sp,
        nombre: "TORRE A",
        familia: "ENGANCHES",
        sub_partida: "DEPTO 101",
        partida_nombre: "TORRE A",
        nivel: 3,
        unidad: "pza",
        cantidad: 1,
        precio_unitario: 500,
        presupuesto_original: 500,
        presupuesto_aprobado: 500,
        pagado: 500,
        por_gastar: 0,
        archivo_origen: "",
      });
      const stPaid = await ctx.db.insert("sales_transacciones", {
        sales_proyecto: sp,
        monto_total: 500,
        fecha: "2026-06-01",
        tipo_pago: "transferencia",
        moneda: "MXN",
        tipo_cambio: "1",
        status: "Pagado",
      });
      const stPending = await ctx.db.insert("sales_transacciones", {
        sales_proyecto: sp,
        monto_total: 300,
        fecha: "2026-06-02",
        tipo_pago: "transferencia",
        moneda: "MXN",
        tipo_cambio: "1",
        status: "Por pagar",
      });
      await ctx.db.insert("sales_pagos", {
        sales_transaccion_id: stPaid,
        sales_partida_id: spLeaf,
        monto: 500,
      });
      await ctx.db.insert("sales_pagos", {
        sales_transaccion_id: stPending,
        sales_partida_id: spLeaf,
        monto: 300,
      });

      const sId = await ctx.storage.store(new Blob(["pdf-content"], { type: "application/pdf" }));
      const userId = (await ctx.db.query("users").first())._id;
      const ing = await ctx.db.insert("ingresos", {
        proyecto: proj,
        monto: 1000,
        moneda: "MXN",
        fecha: "2026-06-01",
        descripcion: "Pago cliente",
        added_by_id: userId,
        added_by_name: "User F",
        created_at: 1,
      });
      await ctx.db.insert("ingresos_documentos", {
        ingreso_id: ing,
        proyecto: proj,
        nombre: "recibo.pdf",
        storage_id: sId,
        type: "comprobante",
        size: 11,
        uploaded_at: 1,
        uploaded_by_id: userId,
        uploaded_by_name: "User F",
      });
      return { project: proj, salesProject: sp, storageId: sId };
    });

    const authed = t.withIdentity({ subject: "user-f" });
    expect(await authed.query(api.partida.getByFamily, { family: "CIMBRA" })).toHaveLength(1);
    expect(await authed.query(api.partida.getBySubPartida, { sub_partida: "TRIPLAY" })).toHaveLength(1);
    expect(
      await authed.query(api.partida.getDistinctFamiliasByPartida, {
        partidaNombre: "OBRA",
        projectId: project,
      }),
    ).toEqual(["CIMBRA"]);
    expect(
      await authed.query(api.partida.getDistinctSubPartidasByFamilia, {
        partidaNombre: "OBRA",
        familia: "CIMBRA",
        projectId: project,
      }),
    ).toEqual(["TRIPLAY"]);

    const grouped = await authed.query(api.partida.getByDiferentFilters, {
      proyecto: project,
      partida: "OBRA",
      family: "CIMBRA",
      sub_partida: "TRIPLAY",
    });
    expect(grouped).toHaveLength(1);
    expect(grouped[0].name).toBe("OBRA");
    expect(grouped[0].familias[0].name).toBe("CIMBRA");
    expect(grouped[0].familias[0].subpartidas).toHaveLength(1);

    const salesByPartida = await authed.query(api.sales_pagos.getByPartidaName, {
      partida_name: "TORRE A",
      sales_proyecto_id: salesProject,
    });
    expect(salesByPartida).toHaveLength(1);
    expect(salesByPartida[0].monto).toBe(500);

    const salesByFamilia = await authed.query(api.sales_pagos.getByFamilia, {
      partida_name: "TORRE A",
      familia_name: "ENGANCHES",
      sales_proyecto_id: salesProject,
    });
    expect(salesByFamilia).toHaveLength(1);

    const docUrl = await authed.query(api.ingresos_documentos.getUrl, { storage_id: storageId });
    expect(typeof docUrl).toBe("string");

    const claimedId = await t
      .withIdentity({ subject: "clerk-new-invited", email: "invited@f.test", name: "Invited Real" })
      .mutation(api.users.storeUser, {});
    const claimedUser = await t.run((ctx) => ctx.db.get(claimedId));
    expect(claimedUser?.clerkId).toBe("clerk-new-invited");
    expect(claimedUser?.invitation_status).toBe("accepted");
  });

  it("paginates ogc_movimientos, requisiciones, documentos, tareas, programa_obra, transacciones, and pagos across pages", async () => {
    const t = convexTest(schema, modules);
    const { project, folderId } = await t.run(async (ctx) => {
      const proj = await ctx.db.insert("desarrollos", {
        nombre: "Proyecto Paginacion",
        descripcion: "Test",
        image: "",
        organization_id: "org-p",
        initial_budget_status: "completed",
      });
      const adminId = await ctx.db.insert("users", {
        clerkId: "global-admin-p",
        email: "admin@p.test",
        name: "Global Admin",
        role: "admin",
        allowed_desarrollos: [],
        created_at: 0,
      });
      const rootPartida = await ctx.db.insert("partidas", {
        proyecto: proj,
        nombre: "OBRA",
        familia: "",
        sub_partida: "",
        nivel: 1,
        unidad: "pza",
        cantidad: 1,
        precio_unitario: 1000,
        presupuesto_original: 1000,
        presupuesto_aprobado: 1000,
        pagado: 0,
        por_gastar: 1000,
        archivo_origen: "",
      });
      const folder = await ctx.db.insert("document_folders", {
        nombre: "Contratos",
        proyecto: proj,
        created_at: 1,
      });
      const progObra = await ctx.db.insert("programa_obra", {
        proyecto: proj,
        partida_id: rootPartida,
      });
      const progDetalle = await ctx.db.insert("programa_obra_detalle", {
        proyecto: proj,
        programa_obra_id: progObra,
        nivel: 2,
        partida: "OBRA",
        familia: "ACERO",
      });

      for (let i = 1; i <= 5; i++) {
        await ctx.db.insert("ogc_movimientos", {
          tipo: "ingreso",
          categoria: "General",
          monto: 100 * i,
          fecha: `2026-06-0${i}`,
          moneda: "MXN",
          status: "activo",
          organization_id: "org-p",
          created_by_id: adminId,
          created_by_name: "Global Admin",
          created_at: 1000 + i,
        });
        await ctx.db.insert("requisiciones", {
          proyecto: proj,
          tipo: "material",
          solicitante_id: adminId,
          solicitante_nombre: "Global Admin",
          fecha_solicitud: `2026-06-0${i}`,
          status: "En proceso",
          created_at: 1000 + i,
        });
        await ctx.db.insert("documentos", {
          nombre: `Doc ${i}`,
          descripcion: `Contrato ${i}`,
          type: "contrato",
          proyecto: proj,
          folder_id: folder,
          uploaded_at: 1000 + i,
        });
        await ctx.db.insert("tareas", {
          proyecto: proj,
          organization_id: "org-p",
          titulo: `Tarea ${i}`,
          asignados: [adminId],
          partidas: [],
          created_by_id: adminId,
          created_by_name: "Global Admin",
          status: "Pendiente",
          prioridad: "Media",
          created_at: 1000 + i,
        });
        await ctx.db.insert("programa_obra_avance_historial", {
          proyecto: proj,
          detalle_id: progDetalle,
          partida: "OBRA",
          familia: "ACERO",
          old_value: (i - 1) * 10,
          new_value: i * 10,
          created_at: 1000 + i,
        });
        await ctx.db.insert("programa_obra_comentarios", {
          proyecto: proj,
          parent_type: "partida",
          parent_id: "OBRA",
          comentario: `Nota ${i}`,
          fecha_inicio: "01/06/2026",
          fecha_fin: "05/06/2026",
          created_by_id: adminId,
          created_by_name: "Global Admin",
          created_at: 1000 + i,
        });
        const txId = await ctx.db.insert("transacciones", {
          proyecto: proj,
          monto_total: 100 * i,
          fecha: `2026-06-0${i}`,
          tipo_pago: "transferencia",
          moneda: "MXN",
          tipo_cambio: "1",
          status: "Pagado",
        });
        await ctx.db.insert("pagos", {
          transaccion_id: txId,
          partida_id: rootPartida,
          proyecto_id: proj,
          monto: 100 * i,
        });
      }
      return { project: proj, folderId: folder };
    });

    const authed = t.withIdentity({ subject: "global-admin-p" });
    const collectAllPages = async (fn, args) => {
      const rows = [];
      let cursor = null;
      let isDone = false;
      while (!isDone) {
        const res = await authed.query(fn, {
          ...args,
          paginationOpts: { cursor, numItems: 2 },
        });
        rows.push(...res.page);
        isDone = res.isDone;
        cursor = res.continueCursor;
      }
      return rows;
    };

    expect(await collectAllPages(api.ogc_movimientos.getPaginated, { includeInactive: true })).toHaveLength(5);
    expect(await collectAllPages(api.requisiciones.getByProyectoPaginated, { proyecto: project })).toHaveLength(5);
    expect(
      await collectAllPages(api.documentos.listPaginated, {
        folder_id: folderId,
        proyecto: project,
        type: "contrato",
      }),
    ).toHaveLength(5);
    expect(await collectAllPages(api.tareas.getAllAccessiblePaginated, {})).toHaveLength(5);
    expect(
      await collectAllPages(api.programa_obra.getAvanceHistorialByProyectoPaginated, {
        proyecto_id: project,
      }),
    ).toHaveLength(5);
    expect(
      await collectAllPages(api.programa_obra.getComentariosByProyectoPaginated, {
        proyecto_id: project,
      }),
    ).toHaveLength(5);
    expect(
      await collectAllPages(api.transacciones.getByProyectoWithDetailsPaginated, {
        proyecto_id: project,
      }),
    ).toHaveLength(5);
    expect(await collectAllPages(api.pagos.getAllPaginated, {})).toHaveLength(5);
  });
});
