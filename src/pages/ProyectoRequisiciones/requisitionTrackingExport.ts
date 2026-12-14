import type { FunctionReturnType } from "convex/server";
import type { api } from "../../../convex/_generated/api";
import { formatCurrency } from "@/lib/money";
import { operationalPendingLabels } from "@/lib/requisition-tracking";

type Report = Extract<FunctionReturnType<typeof api.requisitionTracking.report>, { items: unknown }>;
const title = "Seguimiento de requisiciones";
const headers = ["Folio", "Obra", "Solicitud", "Entrega solicitada", "Revisión", "Pago", "Entrega", "Estimado (MXN)", "Por cotizar"];
const summaryHeaders = ["Obra", "Requisiciones", "Estimado (MXN)", "Por cotizar"];

export async function downloadTracking(format: "excel" | "pdf", report: Report) {
  const filters = report.filtros_aplicados;
  const date = new Intl.DateTimeFormat("es-MX", {
    dateStyle: "medium", timeStyle: "short", timeZone: "America/Mexico_City",
  }).format(new Date(report.fecha_generacion ?? Date.now()));
  const rows = report.items.map(row => [
    row.folio, row.obra, row.fecha_solicitud, row.fecha_entrega, row.revision, row.pago, row.entrega,
    row.subtotal_estimado_mxn, row.renglones_por_cotizar,
  ]);
  const summary = report.por_obra.map(project =>
    [project.obra, project.requisiciones, project.subtotal_estimado_mxn, project.renglones_por_cotizar]);
  const filterLines = [
    ["Generado", `${date} (Ciudad de México)`],
    ["Obras", report.obras_consultadas?.join(", ") || "Todas las obras accesibles"],
    ["Periodo de registro", `${filters.desde ?? "Sin inicio"} a ${filters.hasta ?? "Sin fin"}`],
    ["Revisión", filters.revision ?? "Todos"],
    ["Pago", filters.pago ?? "Todos"],
    ["Entrega", filters.entrega ?? "Todos"],
    ["Folio", filters.folio ?? "Todos"],
    ["Pendiente operativo", operationalPendingLabels[filters.pendiente_operativo as keyof typeof operationalPendingLabels] ?? "Cualquiera"],
  ];
  if (format === "excel") {
    const XLSX = await import("xlsx");
    const book = XLSX.utils.book_new();
    const list = XLSX.utils.aoa_to_sheet([[...headers, "Enlace en OGC"], ...rows.map((row, i) => [
      ...row, new URL(report.items[i].url, window.location.origin).href,
    ])]);
    list["!cols"] = [18, 30, 14, 18, 24, 16, 15, 19, 13, 66].map(wch => ({ wch }));
    const totals = XLSX.utils.aoa_to_sheet([summaryHeaders, ...summary]);
    totals["!cols"] = [30, 16, 19, 14].map(wch => ({ wch }));
    XLSX.utils.book_append_sheet(book, list, "Requisiciones");
    XLSX.utils.book_append_sheet(book, totals, "Resumen por obra");
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(filterLines), "Filtros");
    XLSX.writeFile(book, "seguimiento-requisiciones.xlsx");
    return;
  }

  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const margin = 12;
  const pageHeight = pdf.internal.pageSize.getHeight();
  const pageWidth = pdf.internal.pageSize.getWidth();
  let y = 18;
  const displayRows = (records: (string | number | null)[][], amountColumn: number) => records.map(row =>
    row.map((value, index) => value === null ? "Sin registro" : index === amountColumn
      ? formatCurrency(value, "MXN") : String(value)));

  function table(columns: string[], data: string[][], widths: number[]) {
    pdf.setFontSize(9);
    const tableWidth = widths.reduce((total, width) => total + width, 0);
    function draw(values: string[], heading: boolean) {
      pdf.setFont("helvetica", heading ? "bold" : "normal");
      const wrapped = values.map((value, index) => pdf.splitTextToSize(value, widths[index] - 4) as string[]);
      const height = Math.max(8, ...wrapped.map(lines => lines.length * 4 + 3));
      if (!heading && y + height > pageHeight - margin) {
        pdf.addPage();
        y = margin;
        draw(columns, true);
        pdf.setFont("helvetica", "normal");
      }
      if (heading) pdf.setFillColor(235, 242, 241).rect(margin, y, tableWidth, height, "F");
      let x = margin;
      wrapped.forEach((lines, index) => { pdf.text(lines, x + 2, y + 4); x += widths[index]; });
      y += height;
      pdf.setDrawColor(220, 226, 225).line(margin, y, margin + tableWidth, y);
    }
    if (y + 18 > pageHeight - margin) { pdf.addPage(); y = margin; }
    draw(columns, true);
    for (const row of data) draw(row, false);
    y += 8;
  }
  pdf.setProperties({ title });
  pdf.setFont("helvetica", "bold").setFontSize(17).text(title, margin, y);
  y += 8;
  pdf.setFont("helvetica", "normal").setFontSize(10);
  pdf.text(`${report.total_requisiciones} requisiciones · OGC Dashboard`, margin, y);
  y += 5;
  const filterText = pdf.splitTextToSize(filterLines.map(([label, value]) => `${label} · ${value}`).join("  |  "), pageWidth - 2 * margin) as string[];
  for (const line of filterText) {
    if (y + 5 > pageHeight - margin) {
      pdf.addPage();
      y = margin;
    }
    pdf.text(line, margin, y);
    y += 5;
  }
  y += 4;
  table(summaryHeaders, displayRows(summary, 2), [110, 52, 58, 53]);
  table(headers, displayRows(rows, 7), [37, 49, 26, 28, 38, 25, 23, 29, 18]);
  pdf.save("seguimiento-requisiciones.pdf");
}
