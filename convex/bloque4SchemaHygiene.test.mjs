import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import schema from "./schema";
import { api, internal } from "./_generated/api";
import {
  normalizeCanonicalIsoDate,
  normalizeTaskStatus,
  normalizeTransactionStatusValue,
} from "./dataHygiene";

const modules = import.meta.glob(["./**/*.ts", "./_generated/*.js"]);

describe("Bloque 4: data hygiene normalizers, tightened status unions, and safe backfill migration", () => {
  it("normalizes mixed date formats and status tokens accurately", () => {
    expect(normalizeCanonicalIsoDate("15/06/2026")).toBe("2026-06-15");
    expect(normalizeCanonicalIsoDate("2026-06-15")).toBe("2026-06-15");
    expect(normalizeCanonicalIsoDate("15 Jun, 2026")).toBe("2026-06-15");
    expect(normalizeCanonicalIsoDate("15 junio 2026")).toBe("2026-06-15");
    expect(normalizeCanonicalIsoDate("sin-fecha")).toBeUndefined();
    expect(normalizeCanonicalIsoDate("03 de marzo de 2026")).toBe("2026-03-03");
    expect(normalizeCanonicalIsoDate("29/02/2024")).toBe("2024-02-29");
    expect(normalizeCanonicalIsoDate("29/02/2025")).toBeUndefined();

    expect(normalizeTaskStatus("en progreso")).toBe("En progreso");
    expect(() => normalizeTaskStatus("Estado Inventado")).toThrow();
    expect(normalizeTransactionStatusValue(" pagado ")).toBe("Pagado");
    expect(normalizeTransactionStatusValue("POR PAGAR")).toBe("Por pagar");
  });

  it("normalizes tarea fecha_limite and status on write mutations", async () => {
    const t = convexTest(schema, modules);
    const { project } = await t.run(async (ctx) => {
      const p = await ctx.db.insert("desarrollos", {
        nombre: "Proyecto Hyg",
        descripcion: "",
        image: "",
        organization_id: "org-hyg",
      });
      await ctx.db.insert("users", {
        clerkId: "u-hyg",
        email: "u@hyg.test",
        name: "Hyg",
        role: "admin",
        organization_id: "org-hyg",
        allowed_desarrollos: [p],
        created_at: 0,
      });
      return { project: p };
    });

    const authed = t.withIdentity({ subject: "u-hyg" });
    const taskId = await authed.mutation(api.tareas.create, {
      proyecto: project,
      titulo: "Revisar planos",
      asignados: [],
      status: "pendiente",
      prioridad: "Media",
      fecha_limite: "18/08/2026",
      categoria: "General",
    });

    const created = await t.run((ctx) => ctx.db.get(taskId));
    expect(created?.fecha_limite).toBe("2026-08-18");
    expect(created?.status).toBe("Pendiente");

    await expect(
      authed.mutation(api.tareas.updateStatus, { id: taskId, status: "NoExiste" }),
    ).rejects.toThrow();
  });

  it("audits and safely backfills legacy fecha and status values across pages", async () => {
    const t = convexTest(schema, modules);
    const { txId, invalidTxId } = await t.run(async (ctx) => {
      const p = await ctx.db.insert("desarrollos", {
        nombre: "Proj Migr",
        descripcion: "",
        image: "",
        organization_id: "org-m",
      });
      const t1 = await ctx.db.insert("transacciones", {
        proyecto: p,
        monto_total: 100,
        fecha: "05/04/2026",
        tipo_pago: "transferencia",
        moneda: "MXN",
        tipo_cambio: "1",
        status: "pagado",
      });
      const t2 = await ctx.db.insert("transacciones", {
        proyecto: p,
        monto_total: 50,
        fecha: "sin-fecha-valida",
        tipo_pago: "efectivo",
        moneda: "MXN",
        tipo_cambio: "1",
        status: "desconocido",
      });
      return { txId: t1, invalidTxId: t2 };
    });

    const preview = await t.mutation(internal.schemaHygieneMigrations.normalizeDatesAndStatusesPage, {
      tableIndex: 0,
      dryRun: true,
      autoContinue: false,
    });
    expect(preview.table).toBe("transacciones");
    expect(preview.updates).toBe(1);
    expect(preview.anomalies).toHaveLength(2);
    expect((await t.run((ctx) => ctx.db.get(txId)))?.fecha).toBe("05/04/2026");

    const applied = await t.mutation(internal.schemaHygieneMigrations.normalizeDatesAndStatusesPage, {
      tableIndex: 0,
      dryRun: false,
      autoContinue: false,
    });
    expect(applied.updates).toBe(1);
    const fixed = await t.run((ctx) => ctx.db.get(txId));
    expect(fixed?.fecha).toBe("2026-04-05");
    expect(fixed?.status).toBe("Pagado");

    // Anomalous row left intact rather than corrupted
    const untouched = await t.run((ctx) => ctx.db.get(invalidTxId));
    expect(untouched?.fecha).toBe("sin-fecha-valida");
    expect(untouched?.status).toBe("desconocido");
  });
});
