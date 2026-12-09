import { jsPDF } from "jspdf";
import type {
  ReportInsights,
  ReportSection,
  ReportSnapshotV1,
} from "../../reportTypes";
import {
  PdfColor,
  PAGE_WIDTH,
  MARGIN,
  CONTENT_WIDTH,
  COLORS,
  currency,
  compactCurrency,
  preciseCurrency,
  number,
  metric,
  formatDate,
  formatChartDate,
  formatControlChartDate,
  niceAxisMax,
  axisCurrency,
  progressAxisMax,
  progressAxisCurrency,
  hexToPdfColor,
  selected,
  toneForMetric,
  summarizeWorkforceRoles,
  paintWhitePage,
  portraitSectionTitle,
  outlineCard,
  drawPortraitMetricCards,
  drawPortraitSummary,
  drawBulletedNarrativeCard,
} from "./primitives";


export function drawPortraitLineChart(
  doc: jsPDF,
  x: number,
  y: number,
  width: number,
  height: number,
  title: string,
  total: string,
  points: Array<{ date: string; value: number }>,
  color: PdfColor = COLORS.greenDark,
  showSettings = false,
) {
  doc.setFillColor(...COLORS.white);
  doc.setDrawColor(222, 222, 219);
  doc.setLineWidth(0.28);
  doc.roundedRect(x, y, width, height, 1.2, 1.2, "FD");
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.2);
  doc.setTextColor(...COLORS.text);
  doc.text(doc.splitTextToSize(title, width - 16)[0] || title, x + 5.2, y + 8);
  if (showSettings) {
    const gearX = x + width - 6.5;
    const gearY = y + 6.8;
    doc.setDrawColor(...COLORS.secondary);
    doc.setLineWidth(0.35);
    doc.circle(gearX, gearY, 1.15, "S");
    doc.circle(gearX, gearY, 0.38, "S");
    for (let index = 0; index < 8; index += 1) {
      const angle = Math.PI * index / 4;
      doc.line(
        gearX + Math.cos(angle) * 1.15,
        gearY + Math.sin(angle) * 1.15,
        gearX + Math.cos(angle) * 1.65,
        gearY + Math.sin(angle) * 1.65,
      );
    }
  }
  doc.setFontSize(4.3);
  doc.setTextColor(...COLORS.secondary);
  doc.text("Total", x + 5.2, y + 15.2);
  doc.setFontSize(6.1);
  doc.setTextColor(...COLORS.text);
  doc.text(total, x + 5.2, y + 19.5);

  const chartX = x + 13;
  const chartY = y + 25;
  const chartWidth = width - 19;
  const chartHeight = height - 33.5;
  const maxValue = niceAxisMax(Math.max(1, ...points.map((point) => point.value)));
  for (let index = 0; index <= 5; index += 1) {
    const gridY = chartY + chartHeight * index / 5;
    const gridValue = maxValue * (1 - index / 5);
    doc.setDrawColor(235, 235, 233);
    doc.setLineDashPattern([1.2, 1.6], 0);
    doc.setLineWidth(0.12);
    doc.line(chartX, gridY, chartX + chartWidth, gridY);
    doc.setFontSize(3.4);
    doc.setTextColor(...COLORS.secondary);
    doc.text(axisCurrency(gridValue), chartX - 1.5, gridY + 1, { align: "right" });
  }
  doc.setLineDashPattern([], 0);

  if (!points.length) {
    doc.setFontSize(6.5);
    doc.setTextColor(...COLORS.secondary);
    doc.text("Sin datos para mostrar", chartX + chartWidth / 2, chartY + chartHeight / 2, { align: "center" });
    return;
  }

  const pointTime = (date: string) => new Date(`${date}T00:00:00Z`).getTime();
  const minTime = pointTime(points[0].date);
  const maxTime = pointTime(points.at(-1)!.date);
  const plotted = points.map((point) => ({
    x: chartX + (maxTime === minTime ? 0.5 : (pointTime(point.date) - minTime) / (maxTime - minTime)) * chartWidth,
    y: chartY + chartHeight - point.value / maxValue * chartHeight,
  }));
  if (plotted.length > 1) {
    const polygon = [
      { x: plotted[0].x, y: chartY + chartHeight },
      ...plotted,
      { x: plotted[plotted.length - 1].x, y: chartY + chartHeight },
    ];
    const vectors = polygon.slice(1).map((point, index) => [
      point.x - polygon[index].x,
      point.y - polygon[index].y,
    ] as [number, number]);
    doc.saveGraphicsState();
    doc.lines(vectors, polygon[0].x, polygon[0].y, [1, 1], null, true);
    doc.clip();
    doc.discardPath();
    const blendWithWhite = (opacity: number): PdfColor => color.map((channel) => (
      Math.round(255 - (255 - channel) * opacity)
    )) as PdfColor;
    const bands = 40;
    for (let band = 0; band < bands; band += 1) {
      const ratio = (band + 0.5) / bands;
      const opacity = 0.42 + (0.02 - 0.42) * ratio;
      doc.setFillColor(...blendWithWhite(opacity));
      doc.rect(chartX, chartY + chartHeight * band / bands, chartWidth, chartHeight / bands + 0.08, "F");
    }
    doc.restoreGraphicsState();
    doc.setDrawColor(...color);
    doc.setLineWidth(0.45);
    plotted.slice(1).forEach((point, index) => {
      doc.line(plotted[index].x, plotted[index].y, point.x, point.y);
    });
  } else {
    doc.setFillColor(...color);
    doc.circle(plotted[0].x, plotted[0].y, 0.7, "F");
  }

  doc.setFontSize(3.4);
  doc.setTextColor(...COLORS.secondary);
  const tickCount = Math.min(7, points.length);
  const rendered = new Set<number>();
  for (let tick = 0; tick < tickCount; tick += 1) {
    const index = Math.round(tick / Math.max(1, tickCount - 1) * (points.length - 1));
    if (rendered.has(index)) continue;
    rendered.add(index);
    const tickX = plotted[index].x;
    doc.text(formatChartDate(points[index].date), tickX, y + height - 3.2, {
      align: tick === 0 ? "left" : tick === tickCount - 1 ? "right" : "center",
    });
  }
}


export function drawControlProgressChart(
  doc: jsPDF,
  snapshot: ReportSnapshotV1,
  y: number,
) {
  const points = snapshot.projection.timeline;
  const height = 60;
  outlineCard(doc, MARGIN, y, CONTENT_WIDTH, height);

  const headline = [
    ["Gasto", currency(snapshot.financial.accumulated_cost, snapshot.project.currency)],
    ["Por ejercer", currency(snapshot.financial.balance, snapshot.project.currency)],
    ["Honorarios", currency(snapshot.financial.honorarios || 0, snapshot.project.currency)],
  ];
  const metricStep = CONTENT_WIDTH * 0.16;
  headline.forEach(([label, value], index) => {
    const itemX = MARGIN + 7 + index * metricStep;
    doc.setFontSize(5.6);
    doc.setTextColor(...COLORS.secondary);
    doc.text(label, itemX, y + 10.5);
    doc.setFontSize(13.5);
    doc.setTextColor(...COLORS.text);
    doc.text(value, itemX, y + 20.2);
  });
  doc.setFontSize(5.4);
  doc.setTextColor(...COLORS.secondary);
  const projectedLegendX = PAGE_WIDTH - MARGIN - 63;
  const realLegendX = PAGE_WIDTH - MARGIN - 28;
  doc.text("Gasto Proyectado", projectedLegendX, y + 10.8);
  doc.text("Gasto Real", realLegendX, y + 10.8);
  doc.setFillColor(182, 195, 208);
  doc.circle(projectedLegendX - 3.5, y + 9.4, 1.35, "F");
  doc.setFillColor(147, 176, 195);
  doc.circle(realLegendX - 3.5, y + 9.4, 1.35, "F");

  const chartX = MARGIN + 17;
  const chartY = y + 27;
  const chartWidth = CONTENT_WIDTH - 24;
  const chartHeight = 23;
  const maxValue = progressAxisMax(Math.max(
    1,
    ...points.map((point) => Math.max(point.actual_cumulative, point.projected_cumulative || 0)),
  ));
  for (let index = 0; index <= 8; index += 1) {
    const gridY = chartY + chartHeight * index / 8;
    doc.setFontSize(4.2);
    doc.setTextColor(...COLORS.secondary);
    doc.text(progressAxisCurrency(maxValue * (1 - index / 8)), chartX - 2, gridY + 1.2, { align: "right" });
  }
  if (!points.length) {
    doc.setFontSize(6.5);
    doc.setTextColor(...COLORS.secondary);
    doc.text("Sin datos para mostrar", chartX + chartWidth / 2, chartY + chartHeight / 2, { align: "center" });
    return;
  }

  const timeFor = (date: string) => new Date(`${date}T00:00:00Z`).getTime();
  const positiveDates = points.filter((point) => (
    point.actual_cumulative > 0 || (point.projected_cumulative || 0) > 0
  ));
  const minTime = timeFor((positiveDates[0] || points[0]).date);
  const maxTime = timeFor((positiveDates.at(-1) || points.at(-1)!).date);
  const xForDate = (date: string) => {
    if (maxTime === minTime) return chartX + chartWidth / 2;
    return chartX + (timeFor(date) - minTime) / (maxTime - minTime) * chartWidth;
  };
  const yFor = (value: number) => chartY + chartHeight - value / maxValue * chartHeight;
  const projected = points
    .filter((point) => (point.projected_cumulative || 0) > 0)
    .map((point) => ({ date: point.date, value: point.projected_cumulative || 0 }));
  const actual = points
    .filter((point) => point.actual_cumulative > 0)
    .map((point) => ({ date: point.date, value: point.actual_cumulative }));
  const extendToLastDate = (series: Array<{ date: string; value: number }>) => {
    if (!series.length || timeFor(series.at(-1)!.date) >= maxTime) return series;
    return [...series, { date: (positiveDates.at(-1) || points.at(-1)!).date, value: series.at(-1)!.value }];
  };
  const projectedSeries = extendToLastDate(projected);
  const actualSeries = extendToLastDate(actual);
  const blendWithWhite = (color: PdfColor, opacity: number): PdfColor => color.map((channel) => (
    Math.round(255 - (255 - channel) * opacity)
  )) as PdfColor;
  const drawAreaSeries = (
    series: Array<{ date: string; value: number }>,
    color: PdfColor,
    topOpacity: number,
    bottomOpacity: number,
  ) => {
    if (!series.length) return;
    if (series.length === 1) {
      doc.setFillColor(...blendWithWhite(color, topOpacity));
      doc.rect(xForDate(series[0].date) - 0.6, yFor(series[0].value), 1.2, chartY + chartHeight - yFor(series[0].value), "F");
      return;
    }
    const plotted = series.map((point) => ({ x: xForDate(point.date), y: yFor(point.value) }));
    const polygon = [
      ...plotted,
      { x: plotted.at(-1)!.x, y: chartY + chartHeight },
      { x: plotted[0].x, y: chartY + chartHeight },
    ];
    const vectors = polygon.slice(1).map((point, index) => [
      point.x - polygon[index].x,
      point.y - polygon[index].y,
    ] as [number, number]);
    doc.saveGraphicsState();
    doc.lines(vectors, polygon[0].x, polygon[0].y, [1, 1], null, true);
    doc.clip();
    doc.discardPath();
    const bands = 64;
    for (let band = 0; band < bands; band += 1) {
      const ratio = (band + 0.5) / bands;
      const opacity = topOpacity + (bottomOpacity - topOpacity) * ratio;
      const bandY = chartY + chartHeight * band / bands;
      doc.setFillColor(...blendWithWhite(color, opacity));
      doc.rect(chartX, bandY, chartWidth, chartHeight / bands + 0.08, "F");
    }
    doc.restoreGraphicsState();
  };
  const maxProjected = projectedSeries.length ? Math.max(...projectedSeries.map((point) => point.value)) : 0;
  const maxActual = actualSeries.length ? Math.max(...actualSeries.map((point) => point.value)) : 0;
  if (maxProjected >= maxActual) {
    drawAreaSeries(projectedSeries, [182, 195, 208], 0.52, 0.16);
    drawAreaSeries(actualSeries, [147, 176, 195], 0.58, 0.20);
  } else {
    drawAreaSeries(actualSeries, [147, 176, 195], 0.58, 0.20);
    drawAreaSeries(projectedSeries, [182, 195, 208], 0.52, 0.16);
  }

  const tickSource = positiveDates.length ? positiveDates : points;
  const tickCount = Math.min(18, tickSource.length);
  const rendered = new Set<number>();
  for (let tick = 0; tick < tickCount; tick += 1) {
    const index = Math.round(tick / Math.max(1, tickCount - 1) * (tickSource.length - 1));
    if (rendered.has(index)) continue;
    rendered.add(index);
    const tickX = xForDate(tickSource[index].date);
    doc.setDrawColor(224, 224, 221);
    doc.setLineWidth(0.18);
    doc.line(tickX, chartY, tickX, chartY + chartHeight);
    doc.setFontSize(4.2);
    doc.setTextColor(...COLORS.secondary);
    doc.text(formatControlChartDate(tickSource[index].date), tickX, y + height - 5, {
      align: tick === 0 ? "left" : tick === tickCount - 1 ? "right" : "center",
    });
  }
}


export function drawControlDashboardPage(doc: jsPDF, snapshot: ReportSnapshotV1) {
  paintWhitePage(doc, true);
  drawWorkforceSection(doc, snapshot, 12);
  const configuredCharts = snapshot.control?.family_charts || [];
  const fallbackCharts = [
    {
      chart_id: "control-chart-1",
      title: "Gasto Mano de Obra",
      color: "#256A34",
      total: snapshot.workforce?.labor_cost_total || 0,
      timeline: (snapshot.workforce?.labor_cost_timeline || []),
    },
    {
      chart_id: "control-chart-2",
      title: "Indirectos",
      color: "#10B981",
      total: snapshot.financial.accumulated_cost,
      timeline: snapshot.projection.timeline.map((point) => ({
        date: point.date,
        cumulative: point.actual_cumulative,
      })),
    },
  ];
  const familyCharts = fallbackCharts.map((fallback, index) => configuredCharts[index] || fallback);
  const gap = 4.2;
  const familyChartWidth = (CONTENT_WIDTH - gap) / 2;
  familyCharts.forEach((chart, index) => {
    drawPortraitLineChart(
      doc,
      MARGIN + index * (familyChartWidth + gap),
      48,
      familyChartWidth,
      84,
      chart.title,
      compactCurrency(chart.total, snapshot.project.currency),
      chart.timeline.map((point) => ({ date: point.date, value: point.cumulative })),
      hexToPdfColor(chart.color, index === 0 ? COLORS.greenDark : COLORS.green),
      true,
    );
  });

  portraitSectionTitle(doc, "TOP 5 PARTIDAS CON MAYOR VARIANZA", 142);
  const rows = snapshot.variances.slice(0, 5);
  const widths = [0.42, 0.18, 0.18, 0.15, 0.07].map((ratio) => CONTENT_WIDTH * ratio);
  const headers = ["Partida", "Presupuesto", "Pagado", "Varianza", "Avance"];
  const tableY = 148;
  const headerHeight = 10;
  const rowHeight = 10.2;
  const tableHeight = headerHeight + rowHeight * Math.max(rows.length, 1);
  doc.setFillColor(...COLORS.white);
  doc.setDrawColor(218, 218, 215);
  doc.setLineWidth(0.22);
  doc.rect(MARGIN, tableY, CONTENT_WIDTH, tableHeight, "FD");
  let columnX = MARGIN;
  headers.forEach((header, index) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(5.2);
    doc.setTextColor(...COLORS.secondary);
    doc.text(header, columnX + 4, tableY + 6.3);
    columnX += widths[index];
  });
  doc.line(MARGIN, tableY + headerHeight, PAGE_WIDTH - MARGIN, tableY + headerHeight);
  if (!rows.length) {
    doc.setFontSize(5.8);
    doc.setTextColor(...COLORS.secondary);
    doc.text("Sin partidas para mostrar", MARGIN + 4, tableY + headerHeight + 6.4);
  }
  rows.forEach((row, index) => {
    const rowY = tableY + headerHeight + index * rowHeight;
    const values = [
      row.name,
      `${currency(row.approved_budget, snapshot.project.currency)} ${snapshot.project.currency}`,
      `${currency(row.actual_cost, snapshot.project.currency)} ${snapshot.project.currency}`,
      currency(row.variance, snapshot.project.currency),
      row.approved_budget > 0 ? `${number(row.exercised_percent, 0)}%` : "N/D",
    ];
    columnX = MARGIN;
    values.forEach((value, valueIndex) => {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(valueIndex === 0 ? 6.2 : 5.6);
      doc.setTextColor(...(valueIndex === 3
        ? row.variance < 0 ? COLORS.danger : row.variance > 0 ? COLORS.greenDark : COLORS.text
        : COLORS.text));
      doc.text(doc.splitTextToSize(value, widths[valueIndex] - 7)[0] || value, columnX + 4, rowY + 6.5);
      columnX += widths[valueIndex];
    });
    if (index < rows.length - 1) {
      doc.setDrawColor(226, 226, 223);
      doc.line(MARGIN, rowY + rowHeight, PAGE_WIDTH - MARGIN, rowY + rowHeight);
    }
  });
}


export function drawControlTablePages(
  doc: jsPDF,
  title: string,
  headers: string[],
  widths: number[],
  rows: string[][],
  options: {
    metrics?: Array<{ label: string; value: string }>;
    emptyMessage: string;
  },
) {
  const rawWidthTotal = widths.reduce((sum, width) => sum + width, 0);
  const normalizedWidths = widths.map((width) => width * CONTENT_WIDTH / rawWidthTotal);
  const pageSize = options.metrics ? 18 : 23;
  const chunks = rows.length
    ? Array.from({ length: Math.ceil(rows.length / pageSize) }, (_, index) =>
      rows.slice(index * pageSize, (index + 1) * pageSize))
    : [[]];
  chunks.forEach((chunk, pageIndex) => {
    paintWhitePage(doc, true);
    portraitSectionTitle(
      doc,
      `${title}${pageIndex ? ` - continuación ${pageIndex + 1}` : ""}`,
      27.5,
    );
    let tableY = 35;
    if (options.metrics?.length) {
      drawPortraitMetricCards(doc, tableY, options.metrics, 20);
      tableY += 28;
    }
    if (!chunk.length) {
      outlineCard(doc, MARGIN, tableY, CONTENT_WIDTH, 28);
      doc.setFontSize(7.2);
      doc.setTextColor(...COLORS.secondary);
      doc.text(options.emptyMessage, MARGIN + 5, tableY + 15);
      return;
    }

    const headerHeight = 9;
    const rowHeight = 9.7;
    const tableHeight = headerHeight + rowHeight * chunk.length;
    doc.setDrawColor(218, 218, 215);
    doc.setLineWidth(0.18);
    doc.rect(MARGIN, tableY, CONTENT_WIDTH, tableHeight, "S");
    let x = MARGIN;
    headers.forEach((header, index) => {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(4.4);
      doc.setTextColor(...COLORS.secondary);
      doc.text(header.toUpperCase(), x + 2, tableY + 5.8);
      x += normalizedWidths[index];
      if (index < normalizedWidths.length - 1) doc.line(x, tableY, x, tableY + tableHeight);
    });
    doc.line(MARGIN, tableY + headerHeight, PAGE_WIDTH - MARGIN, tableY + headerHeight);
    chunk.forEach((row, rowIndex) => {
      const rowY = tableY + headerHeight + rowIndex * rowHeight;
      if (rowIndex % 2 === 0) {
        doc.setFillColor(250, 250, 249);
        doc.rect(MARGIN, rowY, CONTENT_WIDTH, rowHeight, "F");
      }
      doc.setDrawColor(226, 226, 223);
      doc.line(MARGIN, rowY + rowHeight, PAGE_WIDTH - MARGIN, rowY + rowHeight);
      let cellX = MARGIN;
      row.forEach((value, valueIndex) => {
        doc.setFontSize(4.8);
        doc.setTextColor(...COLORS.text);
        const clipped = doc.splitTextToSize(value || "-", normalizedWidths[valueIndex] - 4).slice(0, 2);
        doc.text(clipped, cellX + 2, rowY + 4.1, { lineHeightFactor: 1.05 });
        cellX += normalizedWidths[valueIndex];
      });
    });

    // Restore the vertical rules after striped row fills.
    x = MARGIN;
    normalizedWidths.slice(0, -1).forEach((width) => {
      x += width;
      doc.setDrawColor(218, 218, 215);
      doc.line(x, tableY, x, tableY + tableHeight);
    });
    doc.setDrawColor(218, 218, 215);
    doc.rect(MARGIN, tableY, CONTENT_WIDTH, tableHeight, "S");
  });
}


export function drawControlImssPages(doc: jsPDF, snapshot: ReportSnapshotV1) {
  const control = snapshot.control;
  if (!control) return;

  const imssRows = control.imss.payments.map((row) => [
    row.concept,
    compactCurrency(row.amount, snapshot.project.currency),
    row.receipt_name || "Sin comprobante",
    row.support_name || "Sin soporte",
  ]);
  if (imssRows.length || control.imss.registered_cost > 0) {
    drawControlTablePages(
      doc,
      "Control - IMSS y SIROC",
      ["Concepto", "Monto", "Comprobante", "Soporte"],
      [50, 30, 52, 52],
      imssRows,
      {
        metrics: [
          { label: "Costo registrado IMSS", value: compactCurrency(control.imss.registered_cost, snapshot.project.currency) },
          { label: "Cuotas pagadas", value: compactCurrency(control.imss.paid_total, snapshot.project.currency) },
          { label: "Registros", value: String(control.imss.payments.length) },
        ],
        emptyMessage: "No hay pagos de cuotas IMSS registrados.",
      },
    );
  }
}


export function workforceRolesForOverview(
  roles: Array<{ label: string; count: number | null }>,
) {
  const summarized = summarizeWorkforceRoles(roles).slice(0, 4);
  const fallbacks = ["Oficiales albañiles", "Oficial carpintero", "Oficial fierrero", "Ayudantes"];
  while (summarized.length < 4) {
    summarized.push({ label: fallbacks[summarized.length], count: null });
  }
  return summarized;
}


export function drawOverviewPage(
  doc: jsPDF,
  snapshot: ReportSnapshotV1,
  insights: ReportInsights,
  includeFinancialContent: boolean,
) {
  paintWhitePage(doc, true);
  const code = snapshot.project.currency;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.2);
  doc.setTextColor(...COLORS.text);
  doc.text("Reporte Semanal de Obra", MARGIN, 13.2);
  doc.setFontSize(12.8);
  doc.text(doc.splitTextToSize(snapshot.project.name, 118)[0] || snapshot.project.name, MARGIN, 25.5);
  doc.setFontSize(8.4);
  doc.setTextColor(...COLORS.secondary);
  doc.text(`Periodo del ${formatDate(snapshot.period.start)} al ${formatDate(snapshot.period.end)}`, MARGIN, 32.2);

  doc.setFontSize(6.8);
  doc.text("Total ingresos", PAGE_WIDTH - MARGIN, 12.4, { align: "right" });
  doc.setFontSize(13.2);
  doc.setTextColor(...COLORS.text);
  doc.text(preciseCurrency(snapshot.financial.accumulated_income, code), PAGE_WIDTH - MARGIN, 20.2, { align: "right" });

  const headlineWidth = CONTENT_WIDTH / 3;
  [
    { label: "Presupuesto aprobado", value: preciseCurrency(snapshot.financial.approved_budget, code), tone: COLORS.text },
    { label: "Gasto total", value: preciseCurrency(snapshot.financial.accumulated_cost, code), tone: COLORS.danger },
    { label: "Por ejercer", value: preciseCurrency(snapshot.financial.balance, code), tone: COLORS.text },
  ].forEach((item, index) => {
    const x = MARGIN + index * headlineWidth + 0.6;
    doc.setFontSize(6.6);
    doc.setTextColor(...COLORS.secondary);
    doc.text(item.label, x, 48.2);
    doc.setFontSize(item.value.length > 16 ? 12.2 : 13.5);
    doc.setTextColor(...item.tone);
    doc.text(item.value, x, 56.2);
  });
  doc.setDrawColor(198, 198, 194);
  doc.setLineWidth(0.25);
  doc.line(MARGIN, 64, PAGE_WIDTH - MARGIN, 64);

  portraitSectionTitle(doc, "Resumen ejecutivo", 75.5);
  drawPortraitSummary(doc, 80.8, insights.executive_summary);
  drawPortraitMetricCards(doc, 110.5, [
    { label: "Avance físico real", value: `${number(snapshot.earned_value.physical_progress_percent, 0)}%` },
    { label: "Valor ganado (EV)", value: compactCurrency(snapshot.earned_value.ev, code) },
    { label: "Costo real acum. (AC)", value: compactCurrency(snapshot.earned_value.ac, code) },
    { label: "CPI", value: metric(snapshot.earned_value.cpi), tone: toneForMetric(snapshot.earned_value.cpi) },
    {
      label: "EAC (Costo al cierre)",
      value: snapshot.earned_value.eac === null ? "N/D" : compactCurrency(snapshot.earned_value.eac, code),
      tone: toneForMetric(snapshot.earned_value.variance_at_completion),
    },
  ]);

  if (includeFinancialContent) {
    drawControlProgressChart(doc, snapshot, 139);
  } else {
    drawWorkforceSection(doc, snapshot, 143);
  }
}


export function drawWorkforceSection(
  doc: jsPDF,
  snapshot: ReportSnapshotV1,
  y: number,
) {
  const workforce = snapshot.workforce;
  portraitSectionTitle(doc, "Fuerza de trabajo semanal", y);
  const roles = workforceRolesForOverview(workforce?.roles || []);
  drawPortraitMetricCards(doc, y + 6.5, [
    {
      label: "Personal en obra",
      value: workforce?.total === null || workforce?.total === undefined ? "-" : String(workforce.total),
    },
    ...roles.map((role) => ({ label: role.label, value: role.count === null ? "-" : String(role.count) })),
  ]);
}


export function drawControlPage(
  doc: jsPDF,
  snapshot: ReportSnapshotV1,
  insights: ReportInsights,
  sections: ReportSection[],
) {
  paintWhitePage(doc, true);
  portraitSectionTitle(doc, "Control y seguimiento", 28);
  let y = 34;
  if (selected(sections, "requisitions")) {
    drawPortraitMetricCards(doc, y, [
      { label: "Requisiciones", value: String(snapshot.requisitions.total) },
      { label: "Por revisar", value: String(snapshot.requisitions.pending_review) },
      { label: "Por pagar", value: String(snapshot.requisitions.pending_payment) },
      { label: "Por entregar", value: String(snapshot.requisitions.pending_delivery) },
      { label: "Vencidas", value: String(snapshot.requisitions.overdue_deliveries), tone: snapshot.requisitions.overdue_deliveries ? COLORS.danger : COLORS.text },
    ]);
    y += 29;
  }

  if (selected(sections, "variances") && !selected(sections, "financial")) {
    portraitSectionTitle(doc, "TOP 5 PARTIDAS CON MAYOR VARIANZA", y);
    y += 5;
    const rows = snapshot.variances.slice(0, 5);
    const widths = [67, 29, 29, 31, 28];
    const headers = ["PARTIDA", "PRESUPUESTO", "PAGADO", "VARIANZA", "AVANCE"];
    const rowHeight = 9;
    doc.setDrawColor(...COLORS.border);
    doc.setLineWidth(0.2);
    doc.rect(MARGIN, y, CONTENT_WIDTH, rowHeight * (rows.length + 1), "S");
    let columnX = MARGIN;
    headers.forEach((header, index) => {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(4.6);
      doc.setTextColor(...COLORS.secondary);
      doc.text(header, columnX + 2.2, y + 5.6);
      columnX += widths[index];
      if (index < widths.length - 1) doc.line(columnX, y, columnX, y + rowHeight * (rows.length + 1));
    });
    rows.forEach((row, index) => {
      const rowY = y + rowHeight * (index + 1);
      if (index % 2 === 0) {
        doc.setFillColor(250, 250, 249);
        doc.rect(MARGIN, rowY, CONTENT_WIDTH, rowHeight, "F");
      }
      doc.line(MARGIN, rowY, PAGE_WIDTH - MARGIN, rowY);
      const values = [
        row.name,
        compactCurrency(row.approved_budget, snapshot.project.currency),
        compactCurrency(row.actual_cost, snapshot.project.currency),
        compactCurrency(row.variance, snapshot.project.currency),
        row.approved_budget > 0 ? `${number(row.exercised_percent, 0)}%` : "N/D",
      ];
      columnX = MARGIN;
      values.forEach((value, valueIndex) => {
        doc.setFontSize(valueIndex === 0 ? 5.8 : 5.3);
        doc.setTextColor(...(valueIndex === 3 && row.variance < 0 ? COLORS.danger : COLORS.text));
        doc.text(doc.splitTextToSize(value, widths[valueIndex] - 4)[0] || value, columnX + 2.2, rowY + 5.8);
        columnX += widths[valueIndex];
      });
    });

    // Redraw the complete grid after alternating row fills so every cell
    // keeps its border in the exported PDF.
    const tableHeight = rowHeight * (rows.length + 1);
    doc.setDrawColor(218, 218, 215);
    doc.setLineWidth(0.2);
    doc.rect(MARGIN, y, CONTENT_WIDTH, tableHeight, "S");
    for (let rowIndex = 1; rowIndex <= rows.length; rowIndex += 1) {
      doc.line(MARGIN, y + rowHeight * rowIndex, PAGE_WIDTH - MARGIN, y + rowHeight * rowIndex);
    }
    columnX = MARGIN;
    widths.slice(0, -1).forEach((width) => {
      columnX += width;
      doc.line(columnX, y, columnX, y + tableHeight);
    });
    y += rowHeight * (rows.length + 1) + 11;
  }

  if (insights.insights.length) {
    portraitSectionTitle(doc, "Insights y acciones recomendadas", y);
    y += 5.5;
    const insightBullets = insights.insights.slice(0, 4).map((insight) => `${insight.title}: ${insight.statement} Acción: ${insight.recommended_action}`);
    y += drawBulletedNarrativeCard(doc, y, insightBullets) + 9;
  }

  if (selected(sections, "data_quality")) {
    portraitSectionTitle(doc, "Calidad de datos y metodología", y);
    y += 5.5;
    const notes = [
      `Calidad de datos: ${number(snapshot.data_quality.score, 0)}/100.`,
      ...snapshot.data_quality.issues.slice(0, 3).map((issue) => `${issue.code}: ${issue.message}`),
      ...snapshot.methodology.slice(0, 2),
    ];
    drawBulletedNarrativeCard(doc, y, notes);
  }
}
