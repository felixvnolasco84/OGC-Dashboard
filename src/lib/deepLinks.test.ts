import { describe, expect, it } from "vitest";
import {
  appRoutes,
  areSearchParamsEqual,
  buildUrlWithParams,
  isLikelyConvexId,
  isTransactionDocumentsFilterValue,
  mergeSearchParams,
  parseBooleanParam,
  parseEnumParam,
  parseIntParam,
  toAbsoluteAppUrl,
} from "./deepLinks";

describe("deepLinks helpers", () => {
  it("validates Convex-like IDs and rejects malformed strings", () => {
    expect(isLikelyConvexId("j572f9a1b2c3d4e5f6a7b8c9")).toBe(true);
    expect(isLikelyConvexId("k1701234567890abcdef1234567890ab")).toBe(true);
    expect(isLikelyConvexId("")).toBe(false);
    expect(isLikelyConvexId(null)).toBe(false);
    expect(isLikelyConvexId("sin")).toBe(false);
    expect(isLikelyConvexId("invalid-id-with-dashes")).toBe(false);
    expect(isLikelyConvexId("short123")).toBe(false);
  });

  it("distinguishes transaction documents filter values from transaction IDs", () => {
    expect(isTransactionDocumentsFilterValue("sin")).toBe(true);
    expect(isTransactionDocumentsFilterValue("con")).toBe(true);
    expect(isTransactionDocumentsFilterValue("j572f9a1b2c3d4e5f6a7b8c9")).toBe(false);
    expect(isTransactionDocumentsFilterValue(null)).toBe(false);
  });

  it("merges search params immutably, removes empty/null values, and preserves unrelated keys", () => {
    const initial = new URLSearchParams("foo=bar&tab=open&q=hola");
    const merged = mergeSearchParams(initial, {
      tab: null,
      q: "   ",
      rfi: "rfi1234567890123456",
      extra: undefined,
    });

    expect(initial.toString()).toBe("foo=bar&tab=open&q=hola");
    expect(merged.get("foo")).toBe("bar");
    expect(merged.get("rfi")).toBe("rfi1234567890123456");
    expect(merged.has("tab")).toBe(false);
    expect(merged.has("q")).toBe(false);
    expect(merged.has("extra")).toBe(false);
  });

  it("compares URLSearchParams regardless of insertion order", () => {
    const a = new URLSearchParams("a=1&b=2");
    const b = new URLSearchParams("b=2&a=1");
    const c = new URLSearchParams("a=1&b=3");

    expect(areSearchParamsEqual(a, b)).toBe(true);
    expect(areSearchParamsEqual(a, c)).toBe(false);
  });

  it("builds URLs and absolute URLs cleanly", () => {
    expect(buildUrlWithParams("/pnl", { tab: undefined, ledger: true, year: 2026 })).toBe(
      "/pnl?ledger=1&year=2026",
    );
    expect(buildUrlWithParams("/pnl", { ledger: false, empty: "" })).toBe("/pnl");
    expect(toAbsoluteAppUrl("/proyecto/123/rfis?tab=open", "https://app.ogc.mx/")).toBe(
      "https://app.ogc.mx/proyecto/123/rfis?tab=open",
    );
    expect(toAbsoluteAppUrl("https://other.test/path", "https://app.ogc.mx")).toBe(
      "https://other.test/path",
    );
  });

  it("parses enum, boolean, and bounded integer query params safely", () => {
    expect(parseEnumParam("open", ["all", "open", "closed"] as const, "all")).toBe("open");
    expect(parseEnumParam("invalid", ["all", "open", "closed"] as const, "all")).toBe("all");
    expect(parseEnumParam(null, ["all", "open", "closed"] as const, "all")).toBe("all");

    expect(parseBooleanParam("1")).toBe(true);
    expect(parseBooleanParam("true")).toBe(true);
    expect(parseBooleanParam("0")).toBe(false);
    expect(parseBooleanParam(null)).toBe(false);

    expect(parseIntParam("2025", 2000, 2100, 2026)).toBe(2025);
    expect(parseIntParam("1999", 2000, 2100, 2026)).toBe(2026);
    expect(parseIntParam("2025abc", 2000, 2100, 2026)).toBe(2026);
    expect(parseIntParam(null, 1, 12, 6)).toBe(6);
  });

  it("maintains exact parity with backend deep link generators", () => {
    expect(
      appRoutes.planos("proj1", { planoId: "plan1", annotation: "ann1" }),
    ).toBe("/proyecto/proj1/planos/plan1?annotation=ann1");
    expect(
      appRoutes.planos("proj1", { planoId: "plan1", tab: "comments" }),
    ).toBe("/proyecto/proj1/planos/plan1?tab=comments");
    expect(
      appRoutes.planos("proj1", { carpeta: "carp1" }),
    ).toBe("/proyecto/proj1/planos?carpeta=carp1");

    expect(appRoutes.proyectoTareas("proj1", { tarea: "task1" })).toBe(
      "/proyecto/proj1/tareas?tarea=task1",
    );
    expect(appRoutes.tareas({ proyecto: "proj1", tarea: "task1" })).toBe(
      "/tareas?proyecto=proj1&tarea=task1",
    );
    expect(appRoutes.tareas({ proyecto: "all", tab: "all" })).toBe("/tareas");

    expect(
      appRoutes.rfiDetail("proj1", "rfi1", { tab: "responses" }),
    ).toBe("/proyecto/proj1/rfis/rfi1?tab=responses");
    expect(appRoutes.rfiDetail("proj1", "rfi1", { tab: "general" })).toBe(
      "/proyecto/proj1/rfis/rfi1",
    );
    expect(appRoutes.rfis("proj1", { rfi: "rfi1", tab: "overdue" })).toBe(
      "/proyecto/proj1/rfis?rfi=rfi1&tab=overdue",
    );

    expect(appRoutes.bitacora("proj1", { photo: "photo1" })).toBe(
      "/proyecto/proj1/bitacora?photo=photo1",
    );
    expect(appRoutes.bitacora("proj1", { view: "calendar" })).toBe(
      "/proyecto/proj1/bitacora?view=calendar",
    );

    expect(
      appRoutes.programa("proj1", {
        commentType: "familia",
        commentParent: "det1",
      }),
    ).toBe("/proyecto/proj1/programa?commentType=familia&commentParent=det1");

    expect(appRoutes.requisiciones("proj1", { requisicion: "req1" })).toBe(
      "/proyecto/proj1/requisiciones?requisicion=req1",
    );

    expect(appRoutes.reportes("proj1", { tab: "historial" })).toBe(
      "/proyecto/proj1/reportes?tab=historial",
    );
    expect(appRoutes.reportes("proj1", { tab: "generar" })).toBe(
      "/proyecto/proj1/reportes",
    );

    expect(appRoutes.autorizaciones("proj1", { tab: "imss" })).toBe(
      "/proyecto/proj1/autorizaciones?tab=imss",
    );
    expect(appRoutes.control("proj1", { autorizaciones: "presupuestos" })).toBe(
      "/proyecto/proj1/control?autorizaciones=presupuestos",
    );
    expect(appRoutes.presupuesto("proj1", { ingresos: true, partida: ["A", "B"] })).toBe(
      "/proyecto/proj1/presupuesto?ingresos=1&partida=A%2CB",
    );
  });
});
