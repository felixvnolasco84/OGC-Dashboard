import { jsPDF } from "jspdf";
import type {
  ReportInsights,
  ReportLogbookPhoto,
  ReportLogbookSection,
  ReportProgramActivity,
  ReportSnapshotV1,
} from "../../reportTypes";
import {
  PdfColor,
  ImageAsset,
  PAGE_WIDTH,
  PAGE_HEIGHT,
  MARGIN,
  CONTENT_WIDTH,
  COLORS,
  currency,
  number,
  formatDate,
  formatChartDate,
  niceAxisMax,
  axisCurrency,
  monthStart,
  monthLabel,
} from "./primitives";


export function newPage(doc: jsPDF, title?: string) {
  doc.addPage();
  doc.setFillColor(...COLORS.white);
  doc.rect(0, 0, PAGE_WIDTH, PAGE_HEIGHT, "F");
  if (!title) return;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...COLORS.secondary);
  doc.text(title.toUpperCase(), MARGIN, 13);
  doc.setDrawColor(...COLORS.border);
  doc.setLineWidth(0.25);
  doc.line(MARGIN, 17, PAGE_WIDTH - MARGIN, 17);
}


export function sectionTitle(doc: jsPDF, title: string, y: number, subtitle?: string) {
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10.5);
  doc.setTextColor(...COLORS.text);
  doc.text(title.toUpperCase(), MARGIN, y);
  if (subtitle) {
    doc.setFontSize(7.2);
    doc.setTextColor(...COLORS.secondary);
    doc.text(subtitle, PAGE_WIDTH - MARGIN, y, { align: "right" });
  }
}


export function roundedCard(doc: jsPDF, x: number, y: number, width: number, height: number) {
  doc.setFillColor(...COLORS.background);
  doc.setDrawColor(...COLORS.border);
  doc.setLineWidth(0.25);
  doc.roundedRect(x, y, width, height, 0.8, 0.8, "FD");
}


export function drawMetricStrip(
  doc: jsPDF,
  y: number,
  items: Array<{ label: string; value: string; tone?: PdfColor }>,
  options: { height?: number; gap?: number } = {},
) {
  const gap = options.gap ?? 2.4;
  const height = options.height ?? 25;
  const width = (CONTENT_WIDTH - gap * (items.length - 1)) / items.length;
  items.forEach((item, index) => {
    const x = MARGIN + index * (width + gap);
    roundedCard(doc, x, y, width, height);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...COLORS.secondary);
    doc.text(item.label, x + 5, y + 7.2);
    doc.setFontSize(15.5);
    doc.setTextColor(...(item.tone || COLORS.text));
    doc.text(doc.splitTextToSize(item.value, width - 10)[0] || "", x + 5, y + 18.5);
  });
}


export function drawSummary(doc: jsPDF, y: number, summary: string, warning?: string) {
  const lines = doc.splitTextToSize(summary || "Sin resumen disponible.", CONTENT_WIDTH - 12).slice(0, 4);
  const height = Math.max(29, 13 + lines.length * 4);
  roundedCard(doc, MARGIN, y, CONTENT_WIDTH, height);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(...COLORS.secondary);
  doc.text(lines, MARGIN + 5, y + 10);
  if (warning) {
    doc.setFillColor(...COLORS.blue);
    doc.roundedRect(PAGE_WIDTH - MARGIN - 5, y + 4, 2.4, 2.4, 0.3, 0.3, "F");
  }
  return height;
}


export function drawGantt(
  doc: jsPDF,
  activities: ReportProgramActivity[],
  y: number,
  height: number,
  periodEnd: string,
  rangeActivities: ReportProgramActivity[] = activities,
) {
  const x = MARGIN;
  const width = CONTENT_WIDTH;
  roundedCard(doc, x, y, width, height);
  const valid = activities.filter((activity) => activity.start && activity.end);
  if (!valid.length) {
    doc.setFontSize(8.5);
    doc.setTextColor(...COLORS.secondary);
    doc.text("No hay actividades con fechas válidas para mostrar.", x + 6, y + height / 2);
    return;
  }
  const rangeValid = rangeActivities.filter((activity) => activity.start && activity.end);
  const rawMinTime = Math.min(...rangeValid.map((activity) => Date.parse(`${activity.start}T00:00:00Z`)));
  const rawMaxTime = Math.max(...rangeValid.flatMap((activity) => [activity.end, activity.extension_end]
    .filter((date): date is string => Boolean(date))
    .map((date) => Date.parse(`${date}T00:00:00Z`))));
  const minTime = monthStart(new Date(rawMinTime).toISOString().slice(0, 10));
  const rawMaxDate = new Date(rawMaxTime);
  const maxTime = Date.UTC(rawMaxDate.getUTCFullYear(), rawMaxDate.getUTCMonth() + 1, 1);
  const span = Math.max(86_400_000, maxTime - minTime);
  const chartX = x;
  const chartWidth = width;
  const headerHeight = 13.5;
  const rowHeight = (height - headerHeight) / activities.length;
  const dateToX = (date: string | number) => {
    const timestamp = typeof date === "number" ? date : Date.parse(`${date}T00:00:00Z`);
    return chartX + Math.max(0, Math.min(1, (timestamp - minTime) / span)) * chartWidth;
  };

  doc.setFillColor(...COLORS.white);
  doc.rect(x, y, width, headerHeight, "F");

  const parents = rangeValid.filter((activity) => activity.level === 1);
  const scheduleStart = Math.min(...rangeValid.map((activity) => Date.parse(`${activity.start}T00:00:00Z`)));
  const scheduleEnd = Math.max(...rangeValid.map((activity) => Date.parse(`${activity.end}T00:00:00Z`)));
  const masterX = dateToX(scheduleStart);
  const masterWidth = Math.max(1, dateToX(scheduleEnd) - masterX);
  const actualAverage = parents.length
    ? parents.reduce((sum, activity) => sum + activity.actual_progress_percent, 0) / parents.length
    : 0;
  const financialAverage = parents.length
    ? parents.reduce((sum, activity) => sum + (activity.financial_progress_percent ?? 0), 0) / parents.length
    : 0;
  doc.setFillColor(190, 227, 207);
  doc.rect(masterX, y + 0.8, masterWidth, 1.1, "F");
  doc.setFillColor(...COLORS.green);
  doc.rect(masterX, y + 0.8, masterWidth * Math.min(1, financialAverage / 100), 1.1, "F");
  doc.setFillColor(...COLORS.greenDark);
  doc.rect(masterX, y + 0.8, masterWidth * Math.min(1, actualAverage / 100), 1.1, "F");

  const firstYear = new Date(minTime).getUTCFullYear();
  const lastYear = new Date(maxTime - 1).getUTCFullYear();
  for (let year = firstYear; year <= lastYear; year += 1) {
    const yearStart = Math.max(minTime, Date.UTC(year, 0, 1));
    const yearEnd = Math.min(maxTime, Date.UTC(year + 1, 0, 1));
    doc.setFont("helvetica", "normal");
    doc.setFontSize(5.8);
    doc.setTextColor(...COLORS.secondary);
    doc.text(String(year), (dateToX(yearStart) + dateToX(yearEnd)) / 2, y + 4, { align: "center" });
  }

  let month = monthStart(new Date(minTime).toISOString().slice(0, 10));
  while (month < maxTime) {
    const next = Date.UTC(new Date(month).getUTCFullYear(), new Date(month).getUTCMonth() + 1, 1);
    const monthX = dateToX(month);
    const nextX = dateToX(Math.min(next, maxTime));
    doc.setDrawColor(210, 209, 206);
    doc.setLineWidth(0.2);
    doc.rect(monthX, y + 4.8, Math.max(0.1, nextX - monthX), headerHeight - 4.8);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.1);
    doc.setTextColor(...COLORS.secondary);
    const label = monthLabel(month);
    doc.text(label.charAt(0).toUpperCase() + label.slice(1), (monthX + nextX) / 2, y + 9.3, { align: "center" });
    for (let week = month + 7 * 86_400_000; week < next; week += 7 * 86_400_000) {
      const weekX = dateToX(week);
      doc.setDrawColor(236, 236, 234);
      doc.setLineDashPattern([0.7, 0.8], 0);
      doc.setLineWidth(0.12);
      doc.line(weekX, y + headerHeight, weekX, y + height);
    }
    month = next;
  }
  doc.setLineDashPattern([], 0);
  doc.setDrawColor(210, 209, 206);
  doc.line(x, y + headerHeight, x + width, y + headerHeight);

  activities.forEach((activity, index) => {
    const rowY = y + headerHeight + index * rowHeight;
    if (!activity.start || !activity.end) return;
    const start = Date.parse(`${activity.start}T00:00:00Z`);
    const end = Date.parse(`${activity.end}T00:00:00Z`);
    const barX = dateToX(start);
    const barWidth = Math.max(1.2, dateToX(end) - barX);

    if (activity.level === 1) {
      doc.setFillColor(241, 241, 241);
      doc.rect(barX, rowY, barWidth, rowHeight, "F");
      doc.setFillColor(186, 202, 187);
      doc.rect(barX, rowY + 0.4, barWidth, 0.85, "F");
      doc.setFillColor(...COLORS.greenDark);
      doc.rect(barX, rowY + 0.4, barWidth * Math.min(1, activity.actual_progress_percent / 100), 0.85, "F");
      doc.setFillColor(190, 227, 207);
      doc.rect(barX, rowY + 1.25, barWidth, 0.85, "F");
      doc.setFillColor(...COLORS.green);
      doc.rect(barX, rowY + 1.25, barWidth * Math.min(1, (activity.financial_progress_percent ?? 0) / 100), 0.85, "F");

      if (activity.extension_end && Date.parse(`${activity.extension_end}T00:00:00Z`) > end) {
        const extensionX = dateToX(activity.extension_end);
        doc.setFillColor(194, 139, 139);
        doc.rect(dateToX(end), rowY + 0.4, Math.max(0.8, extensionX - dateToX(end)), 1.7, "F");
      }

      doc.setFont("helvetica", "bold");
      doc.setFontSize(5.7);
      doc.setTextColor(...COLORS.text);
      doc.text(doc.splitTextToSize(activity.name, Math.max(8, barWidth - 2))[0] || "", barX + 1.4, rowY + rowHeight * 0.72);

      const milestone = activity.milestones?.find((item) => item.date >= activity.start! && item.date <= activity.end!);
      if (milestone) {
        const milestoneX = dateToX(milestone.date);
        const badgeWidth = milestone.type === "advance" ? 13 : 15;
        const badgeX = Math.max(x + 0.8, Math.min(x + width - badgeWidth - 0.8, milestoneX - badgeWidth / 2));
        doc.setFillColor(...(milestone.type === "advance" ? [175, 174, 162] as PdfColor : [196, 107, 52] as PdfColor));
        doc.roundedRect(badgeX, rowY + rowHeight * 0.37, badgeWidth, 3.6, 0.45, 0.45, "F");
        doc.setFont("helvetica", "normal");
        doc.setFontSize(4.8);
        doc.setTextColor(...COLORS.white);
        const milestoneLabel = milestone.type === "advance" ? "Anticipo" : milestone.type === "supply" ? "Suministro" : "Finiquito";
        doc.text(milestoneLabel, badgeX + 1.3, rowY + rowHeight * 0.37 + 2.45);
        if (milestone.type === "advance") {
          doc.setDrawColor(...COLORS.white);
          doc.setLineWidth(0.25);
          doc.line(badgeX + badgeWidth - 2.4, rowY + rowHeight * 0.37 + 1.9, badgeX + badgeWidth - 1.7, rowY + rowHeight * 0.37 + 2.5);
          doc.line(badgeX + badgeWidth - 1.7, rowY + rowHeight * 0.37 + 2.5, badgeX + badgeWidth - 0.8, rowY + rowHeight * 0.37 + 1.2);
        }
        if (milestone.percentage !== null && milestone.percentage !== undefined) {
          doc.setFontSize(4.5);
          doc.setTextColor(...COLORS.secondary);
          doc.text(`${number(milestone.percentage, 0)}%`, badgeX + badgeWidth / 2, rowY + rowHeight - 0.4, { align: "center" });
        }
      }
    } else {
      const parentStart = activity.parent_start ? dateToX(activity.parent_start) : barX;
      const parentEnd = activity.parent_end ? dateToX(activity.parent_end) : barX + barWidth;
      if (activity.level === 2) {
        doc.setFillColor(247, 247, 246);
        doc.rect(parentStart, rowY, Math.max(1, parentEnd - parentStart), rowHeight, "F");
        doc.setFillColor(212, 212, 207);
        doc.rect(parentStart, rowY, 0.6, rowHeight, "F");
      }
      const lineColor = activity.level === 2 ? [158, 185, 161] as PdfColor : [204, 204, 199] as PdfColor;
      const progressColor = activity.level === 2 ? [65, 120, 71] as PdfColor : [137, 137, 130] as PdfColor;
      doc.setFillColor(...lineColor);
      doc.rect(barX, rowY + 0.5, barWidth, 0.65, "F");
      doc.setFillColor(...progressColor);
      doc.rect(barX, rowY + 0.5, barWidth * Math.min(1, activity.actual_progress_percent / 100), 0.65, "F");
      doc.setFont("helvetica", "normal");
      doc.setFontSize(5.2);
      doc.setTextColor(...COLORS.secondary);
      doc.text(doc.splitTextToSize(activity.name, Math.max(8, barWidth - 2))[0] || "", barX + 1.4, rowY + rowHeight * 0.72);
    }

    doc.setFont("helvetica", "normal");
    doc.setFontSize(5.2);
    doc.setTextColor(...COLORS.secondary);
    doc.text(`${number(activity.actual_progress_percent, 0)}%`, Math.min(chartX + chartWidth - 1, barX + barWidth + 1.4), rowY + 1.35);
    doc.setDrawColor(210, 209, 206);
    doc.setLineWidth(0.12);
    doc.line(x, rowY + rowHeight, x + width, rowY + rowHeight);
  });

  const cutTime = Date.parse(`${periodEnd}T00:00:00Z`);
  if (cutTime >= minTime && cutTime <= maxTime) {
    const cutX = dateToX(cutTime);
    doc.setDrawColor(...COLORS.danger);
    doc.setLineDashPattern([1.2, 1.2], 0);
    doc.setLineWidth(0.35);
    doc.line(cutX, y + headerHeight, cutX, y + height);
    doc.setLineDashPattern([], 0);
  }
}


export function drawLineChartCard(
  doc: jsPDF,
  x: number,
  y: number,
  width: number,
  height: number,
  title: string,
  totalLabel: string,
  total: string,
  points: Array<{ date: string; value: number }>,
  axisType: "currency" | "number" = "currency",
) {
  doc.setFillColor(252, 252, 252);
  doc.setDrawColor(228, 226, 220);
  doc.setLineWidth(0.25);
  doc.roundedRect(x, y, width, height, 0.8, 0.8, "FD");
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10.5);
  doc.setTextColor(...COLORS.text);
  doc.text(title, x + 6, y + 11);
  doc.setFontSize(7.5);
  doc.setTextColor(...COLORS.secondary);
  doc.text(totalLabel, x + 6, y + 21);
  doc.setFontSize(17);
  doc.setTextColor(...COLORS.text);
  doc.text(total, x + 6, y + 31);

  const chartX = x + 18;
  const chartY = y + 44;
  const chartWidth = width - 28;
  const chartHeight = height - 59;
  const maxValue = niceAxisMax(Math.max(1, ...points.map((point) => point.value)));
  for (let index = 0; index <= 3; index += 1) {
    const gridY = chartY + chartHeight * index / 3;
    const gridValue = maxValue * (1 - index / 3);
    doc.setDrawColor(234, 234, 234);
    doc.setLineDashPattern([1.5, 2], 0);
    doc.setLineWidth(0.16);
    doc.line(chartX, gridY, chartX + chartWidth, gridY);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(5.7);
    doc.setTextColor(119, 119, 112);
    doc.text(axisType === "currency" ? axisCurrency(gridValue) : number(gridValue, 0), chartX - 2, gridY + 1.5, { align: "right" });
  }
  doc.setLineDashPattern([], 0);
  if (points.length === 0) {
    doc.setFontSize(8.2);
    doc.setTextColor(...COLORS.text);
    doc.text("Sin datos para mostrar", chartX + chartWidth / 2, chartY + chartHeight / 2 - 1, { align: "center" });
    doc.setFontSize(6.4);
    doc.setTextColor(...COLORS.secondary);
    doc.text("Ajusta los filtros para ver informacion.", chartX + chartWidth / 2, chartY + chartHeight / 2 + 4, { align: "center" });
    return;
  }
  if (points.length === 1) {
    const pointX = chartX + chartWidth / 2;
    const pointY = chartY + chartHeight - points[0].value / maxValue * chartHeight;
    doc.setFillColor(...COLORS.greenDark);
    doc.circle(pointX, pointY, 1.15, "F");
    doc.setFontSize(6.2);
    doc.setTextColor(...COLORS.secondary);
    doc.text(formatChartDate(points[0].date), pointX, y + height - 5, { align: "center" });
    return;
  }
  const plotted = points.map((point, index) => ({
    x: chartX + index / (points.length - 1) * chartWidth,
    y: chartY + chartHeight - point.value / maxValue * chartHeight,
  }));
  const polygon = [
    { x: plotted[0].x, y: chartY + chartHeight },
    ...plotted,
    { x: plotted[plotted.length - 1].x, y: chartY + chartHeight },
  ];
  const vectors = polygon.slice(1).map((point, index) => [
    point.x - polygon[index].x,
    point.y - polygon[index].y,
  ] as [number, number]);
  doc.setFillColor(194, 213, 197);
  doc.lines(vectors, polygon[0].x, polygon[0].y, [1, 1], "F", true);
  doc.setDrawColor(...COLORS.greenDark);
  doc.setLineWidth(0.55);
  plotted.slice(1).forEach((point, index) => doc.line(plotted[index].x, plotted[index].y, point.x, point.y));
  const lastPoint = plotted[plotted.length - 1];
  doc.setFillColor(...COLORS.greenDark);
  doc.circle(lastPoint.x, lastPoint.y, 0.85, "F");

  doc.setFontSize(6.2);
  doc.setTextColor(...COLORS.secondary);
  const tickCount = Math.min(4, points.length);
  const renderedTicks = new Set<number>();
  for (let tick = 0; tick < tickCount; tick += 1) {
    const index = Math.round(tick / Math.max(1, tickCount - 1) * (points.length - 1));
    if (renderedTicks.has(index)) continue;
    renderedTicks.add(index);
    const tickX = chartX + index / (points.length - 1) * chartWidth;
    doc.text(formatChartDate(points[index].date), tickX, y + height - 5, {
      align: tick === 0 ? "left" : tick === tickCount - 1 ? "right" : "center",
    });
  }
}


export function drawVarianceTable(doc: jsPDF, snapshot: ReportSnapshotV1, y: number) {
  const rows = snapshot.variances.slice(0, 5);
  const widths = [132, 42, 40, 36, 23];
  const headers = ["Partida", "Presupuesto", "Pagado", "Varianza", "Avance"];
  const rowHeight = 11;
  const tableWidth = widths.reduce((sum, width) => sum + width, 0);
  doc.setFillColor(...COLORS.white);
  doc.rect(MARGIN, y, tableWidth, rowHeight * (rows.length + 1), "F");
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.8);
  doc.setTextColor(...COLORS.secondary);
  let x = MARGIN;
  headers.forEach((header, index) => {
    doc.text(header, x + 4, y + 7);
    x += widths[index];
  });
  rows.forEach((row, rowIndex) => {
    const rowY = y + rowHeight * (rowIndex + 1);
    if (rowIndex % 2 === 0) {
      doc.setFillColor(...COLORS.background);
      doc.rect(MARGIN, rowY, tableWidth, rowHeight, "F");
    }
    const values = [
      row.name,
      currency(row.approved_budget, snapshot.project.currency),
      currency(row.actual_cost, snapshot.project.currency),
      currency(row.variance, snapshot.project.currency),
      row.approved_budget > 0 ? `${number(row.exercised_percent, 0)}%` : "N/D",
    ];
    let cellX = MARGIN;
    values.forEach((value, index) => {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(index === 0 ? 7.6 : 7.1);
      doc.setTextColor(...(index === 3
        ? row.variance < 0 ? COLORS.danger : COLORS.greenDark
        : COLORS.text));
      doc.text(doc.splitTextToSize(value, widths[index] - 8)[0] || "", cellX + 4, rowY + 7);
      cellX += widths[index];
    });
  });

  // Draw the grid last so alternating row fills cannot cover cell borders.
  const tableHeight = rowHeight * (rows.length + 1);
  doc.setDrawColor(...COLORS.border);
  doc.setLineWidth(0.25);
  doc.rect(MARGIN, y, tableWidth, tableHeight, "S");
  for (let rowIndex = 1; rowIndex <= rows.length; rowIndex += 1) {
    const lineY = y + rowHeight * rowIndex;
    doc.line(MARGIN, lineY, MARGIN + tableWidth, lineY);
  }
  x = MARGIN;
  widths.slice(0, -1).forEach((width) => {
    x += width;
    doc.line(x, y, x, y + tableHeight);
  });
  return y + rowHeight * (rows.length + 1);
}


export function drawPhotoCard(
  doc: jsPDF,
  photo: ReportLogbookPhoto | undefined,
  asset: ImageAsset | undefined,
  x: number,
  y: number,
  width: number,
  height: number,
) {
  doc.setFillColor(...COLORS.white);
  doc.setDrawColor(...COLORS.border);
  doc.roundedRect(x, y, width, height, 0.8, 0.8, "FD");
  const imageHeight = height - 15;
  if (asset) {
    let graphicsStateSaved = false;
    try {
      const targetX = x + 0.4;
      const targetY = y + 0.4;
      const targetWidth = width - 0.8;
      const targetHeight = imageHeight - 0.4;

      const properties = doc.getImageProperties(asset.data);
      const sourceRatio = properties.width / Math.max(1, properties.height);
      const targetRatio = targetWidth / targetHeight;
      const renderedWidth = sourceRatio > targetRatio
        ? targetHeight * sourceRatio
        : targetWidth;
      const renderedHeight = sourceRatio > targetRatio
        ? targetHeight
        : targetWidth / Math.max(0.01, sourceRatio);
      const renderedX = targetX + (targetWidth - renderedWidth) / 2;
      const renderedY = targetY + (targetHeight - renderedHeight) / 2;

      doc.saveGraphicsState();
      graphicsStateSaved = true;
      doc.roundedRect(targetX, targetY, targetWidth, targetHeight, 0.6, 0.6, null);
      doc.clip();
      doc.discardPath();
      doc.addImage(
        asset.data,
        asset.format,
        renderedX,
        renderedY,
        renderedWidth,
        renderedHeight,
        undefined,
        "FAST",
      );
      doc.restoreGraphicsState();
      graphicsStateSaved = false;
    } catch {
      if (graphicsStateSaved) doc.restoreGraphicsState();
      doc.setFillColor(...COLORS.hover);
      doc.rect(x + 0.4, y + 0.4, width - 0.8, imageHeight - 0.4, "F");
    }
  } else {
    doc.setFillColor(...COLORS.hover);
    doc.rect(x + 0.4, y + 0.4, width - 0.8, imageHeight - 0.4, "F");
    doc.setFontSize(7);
    doc.setTextColor(...COLORS.secondary);
    doc.text(photo ? "Vista previa no disponible" : "Sin evidencia", x + width / 2, y + imageHeight / 2, { align: "center" });
  }
  doc.setFont("helvetica", "normal");
  doc.setFontSize(5.6);
  doc.setTextColor(...COLORS.secondary);
  doc.text("COMENTARIOS (1)", x + 3, y + imageHeight + 4);
  doc.setFontSize(5.2);
  doc.setTextColor(...COLORS.text);
  const caption = photo?.caption || "Sin comentario registrado";
  doc.text(doc.splitTextToSize(caption, width - 6)[0] || "", x + 3, y + imageHeight + 10);
}


export function logbookPhotoCardHeight(width: number) {
  const imageWidth = width - 0.8;
  const imageHeight = imageWidth * 9 / 16;
  return imageHeight + 15.4;
}


export function logbookSectionHeight(section: ReportLogbookSection) {
  const textHeight = section.incident ? 42 : 36;
  const gap = 2.5;
  const photoWidth = (CONTENT_WIDTH - gap * 2) / 3;
  return textHeight + 3 + logbookPhotoCardHeight(photoWidth);
}


export function drawLogbookSection(
  doc: jsPDF,
  section: ReportLogbookSection,
  assets: Map<string, ImageAsset>,
  y: number,
) {
  const hasIncident = Boolean(section.incident);
  const textHeight = hasIncident ? 42 : 36;
  roundedCard(doc, MARGIN, y, CONTENT_WIDTH, textHeight);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10.2);
  doc.setTextColor(...COLORS.text);
  doc.text(section.title, MARGIN + 6, y + 10);
  doc.setFontSize(7.4);
  doc.setTextColor(...COLORS.secondary);
  doc.text(
    `${formatDate(section.period_start)} - ${formatDate(section.period_end)} · ${section.author}`,
    PAGE_WIDTH - MARGIN - 6,
    y + 10,
    { align: "right" },
  );
  doc.setFontSize(7.7);
  const bullets = section.bullets.length
    ? section.bullets.slice(0, hasIncident ? 3 : 4)
    : ["Sin avances narrativos registrados en el periodo."];
  bullets.forEach((bullet, index) => {
    doc.setFillColor(...COLORS.pending);
    doc.circle(MARGIN + 7, y + 18.5 + index * 4.5, 0.65, "F");
    doc.setTextColor(...COLORS.secondary);
    doc.text(doc.splitTextToSize(bullet, CONTENT_WIDTH - 18)[0] || "", MARGIN + 10, y + 19.5 + index * 4.5);
  });
  if (section.incident) {
    doc.setFillColor(...COLORS.dangerPale);
    doc.roundedRect(MARGIN + 6, y + textHeight - 9, CONTENT_WIDTH - 12, 6.5, 0.6, 0.6, "F");
    doc.setTextColor(...COLORS.danger);
    doc.setFontSize(7.1);
    doc.text(doc.splitTextToSize(`Incidencia reportada: ${section.incident}`, CONTENT_WIDTH - 20)[0] || "", MARGIN + 9, y + textHeight - 4.5);
  }
  const photoY = y + textHeight + 3;
  const gap = 2.5;
  const photoWidth = (CONTENT_WIDTH - gap * 2) / 3;
  const photoHeight = logbookPhotoCardHeight(photoWidth);
  for (let index = 0; index < 3; index += 1) {
    const photo = section.photos[index];
    const asset = photo?.url ? assets.get(photo.url) : undefined;
    drawPhotoCard(doc, photo, asset, MARGIN + index * (photoWidth + gap), photoY, photoWidth, photoHeight);
  }
  return photoY + photoHeight;
}


export function drawInsightCards(doc: jsPDF, insights: ReportInsights, y: number) {
  const cards = insights.insights.slice(0, 4);
  if (!cards.length) {
    roundedCard(doc, MARGIN, y, CONTENT_WIDTH, 22);
    doc.setFontSize(8);
    doc.setTextColor(...COLORS.secondary);
    doc.text("No se detectaron alertas respaldadas por las métricas disponibles.", MARGIN + 5, y + 12);
    return y + 22;
  }
  const gap = 3;
  const width = (CONTENT_WIDTH - gap) / 2;
  cards.forEach((insight, index) => {
    const x = MARGIN + (index % 2) * (width + gap);
    const rowY = y + Math.floor(index / 2) * 33;
    roundedCard(doc, x, rowY, width, 29);
    const tone = insight.severity === "critical" || insight.severity === "high"
      ? COLORS.danger
      : insight.severity === "medium" ? COLORS.blue : COLORS.green;
    doc.setFillColor(...tone);
    doc.rect(x, rowY, 1.3, 29, "F");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.1);
    doc.setTextColor(...COLORS.text);
    doc.text(doc.splitTextToSize(insight.title, width - 12)[0] || "", x + 5, rowY + 7);
    doc.setFontSize(6.5);
    doc.setTextColor(...COLORS.secondary);
    doc.text(doc.splitTextToSize(insight.statement, width - 10).slice(0, 2), x + 5, rowY + 13);
    doc.text(doc.splitTextToSize(`Acción: ${insight.recommended_action}`, width - 10).slice(0, 2), x + 5, rowY + 22);
  });
  return y + Math.ceil(cards.length / 2) * 33;
}


export function addFooters(doc: jsPDF, snapshot: ReportSnapshotV1) {
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    doc.setDrawColor(...COLORS.border);
    doc.setLineWidth(0.2);
    doc.line(MARGIN, PAGE_HEIGHT - 11, PAGE_WIDTH - MARGIN, PAGE_HEIGHT - 11);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.2);
    doc.setTextColor(...COLORS.secondary);
    doc.text(`${snapshot.project.name} · ${formatDate(snapshot.period.start)} - ${formatDate(snapshot.period.end)}`, MARGIN, PAGE_HEIGHT - 6.5);
    doc.setFillColor(...COLORS.green);
    doc.roundedRect(PAGE_WIDTH - MARGIN - 25, PAGE_HEIGHT - 8.7, 2.3, 2.3, 0.3, 0.3, "F");
    doc.text(`Página ${page} de ${pages}`, PAGE_WIDTH - MARGIN, PAGE_HEIGHT - 6.5, { align: "right" });
  }
}

// Kept temporarily for compatibility with older report compositions that may
// still be useful while the portrait template rolls out.
void [
  newPage,
  sectionTitle,
  drawMetricStrip,
  drawSummary,
  drawGantt,
  drawLineChartCard,
  drawVarianceTable,
  logbookSectionHeight,
  drawLogbookSection,
  drawInsightCards,
  addFooters,
];
