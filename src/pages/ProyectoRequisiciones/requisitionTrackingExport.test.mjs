import { afterEach, expect, it, vi } from "vitest";
import { downloadTracking } from "./requisitionTrackingExport";

const captures = vi.hoisted(() => ({ excel: vi.fn(), pdf: vi.fn() }));
vi.mock("xlsx", async importOriginal => ({ ...await importOriginal(), writeFile: captures.excel }));
vi.mock("jspdf", async importOriginal => {
  const { jsPDF } = await importOriginal();
  return {
    jsPDF: class {
      constructor(options) {
        const doc = new jsPDF(options);
        doc.save = filename => captures.pdf(filename, doc.output("arraybuffer"));
        return doc;
      }
    },
  };
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("writes both formats with the report's selected works, filters, folios and generation date", async () => {
  vi.stubGlobal("window", { location: { origin: "https://dashboard.example.test" } });
  const row = {
    folio: "PR-REQ-0001", obra: "Obra de prueba", fecha_solicitud: "13/12/2026",
    fecha_entrega: null, revision: "Aprobada", pago: "En proceso", entrega: "Parcial",
    renglones_por_cotizar: 1, subtotal_estimado_mxn: 0, url: "/proyecto/pr/requisiciones?requisicion=req",
  };
  const report = {
    items: [row], por_obra: [{ obra: row.obra, requisiciones: 1, subtotal_estimado_mxn: 0, renglones_por_cotizar: 1 }],
    filtros_aplicados: { desde: "2026-12-01", hasta: "2026-12-13", pendiente_operativo: "entrega" },
    total_requisiciones: 1, obras_consultadas: [row.obra], fecha_generacion: "2026-12-13T20:00:00.000Z",
  };
  await downloadTracking("excel", report);
  const [workbook, name] = captures.excel.mock.calls[0];
  expect(name).toBe("seguimiento-requisiciones.xlsx");
  expect(workbook.Sheets.Requisiciones.A2.v).toBe(row.folio);
  expect(workbook.Sheets.Requisiciones.H2.v).toBe(0);
  expect(workbook.Sheets.Filtros.B1.v).toContain("Ciudad de México");
  expect(workbook.Sheets.Filtros.B2.v).toBe(row.obra);
  expect(workbook.Sheets.Filtros.B8.v).toBe("Por entregar");

  vi.unstubAllGlobals();
  await downloadTracking("pdf", report);
  const [pdfName, bytes] = captures.pdf.mock.calls[0];
  expect(pdfName).toBe("seguimiento-requisiciones.pdf");
  const pdf = Buffer.from(bytes).toString("latin1");
  for (const value of [row.folio, row.obra, "Ciudad de México", "Por entregar", "$0.00"]) expect(pdf).toContain(value);
});
