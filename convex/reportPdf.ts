import { jsPDF } from "jspdf";
import type {
  ReportInsights,
  ReportSection,
  ReportSnapshotV1,
} from "./reportTypes";
import {
  COLORS,
  CONTENT_WIDTH,
  MARGIN,
  drawCoverMark,
  outlineCard,
  paintWhitePage,
  portraitSectionTitle,
  selected,
} from "./domains/reportPdf/primitives";
import {
  drawControlDashboardPage,
  drawControlImssPages,
  drawControlPage,
  drawOverviewPage,
} from "./domains/reportPdf/controlAndOverview";
import {
  drawEvidencePages,
  drawProgramPages,
} from "./domains/reportPdf/programAndEvidence";
import "./domains/reportPdf/legacyTemplates";

export { getProgramDisplayWindow } from "./domains/reportPdf/primitives";
export {
  getReportProgramGeometry,
  paginateProgramActivities,
} from "./domains/reportPdf/programAndEvidence";


export async function renderReportPdf(
  snapshot: ReportSnapshotV1,
  insights: ReportInsights,
  sections: ReportSection[],
) {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "letter", compress: true });
  const activities = snapshot.program.activities || [];
  const logbookSections = snapshot.logbook.sections || [];

  paintWhitePage(doc);
  drawCoverMark(doc);

  if (
    selected(sections, "executive")
    || selected(sections, "financial")
    || selected(sections, "earned_value")
    || selected(sections, "cashflow")
  ) {
    drawOverviewPage(doc, snapshot, insights, selected(sections, "financial"));
  }

  if (selected(sections, "financial")) {
    drawControlDashboardPage(doc, snapshot);
    drawControlImssPages(doc, snapshot);
  }

  if (selected(sections, "program")) {
    drawProgramPages(doc, snapshot, activities);
  }

  if (selected(sections, "logbook")) {
    if (logbookSections.length) {
      for (const section of logbookSections) await drawEvidencePages(doc, section);
    } else {
      paintWhitePage(doc, true);
      portraitSectionTitle(doc, "Bitácora y evidencia fotográfica", 28);
      outlineCard(doc, MARGIN, 34, CONTENT_WIDTH, 42);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(...COLORS.secondary);
      doc.text("No hay entradas de Bitácora en el periodo seleccionado.", MARGIN + 6, 55);
    }
  }

  if (selected(sections, "variances") || selected(sections, "requisitions") || selected(sections, "data_quality")) {
    drawControlPage(doc, snapshot, insights, sections);
  }

  return new Uint8Array(doc.output("arraybuffer"));
}
