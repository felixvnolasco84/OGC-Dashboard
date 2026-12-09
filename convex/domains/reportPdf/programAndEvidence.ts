import { jsPDF } from "jspdf";
import { getProgramDelay } from "../../../src/lib/programa-obra-delay";
import type {
  ReportLogbookEntry,
  ReportLogbookPhoto,
  ReportLogbookSection,
  ReportProgramActivity,
  ReportSnapshotV1,
} from "../../reportTypes";
import {
  PdfColor,
  PAGE_WIDTH,
  PAGE_HEIGHT,
  MARGIN,
  CONTENT_WIDTH,
  COLORS,
  currency,
  number,
  formatDate,
  normalizedLabel,
  monthLabel,
  getProgramDisplayWindow,
  selectProgramActivities,
  loadLogbookAssets,
  paintWhitePage,
  portraitSectionTitle,
  outlineCard,
  measureBulletedNarrativeCard,
  drawBulletedNarrativeCard,
  drawImageCover,
} from "./primitives";


export const PROGRAM_MATRIX_Y = 40.5;

export const PROGRAM_HEADER_HEIGHT = 9.5;

export const PROGRAM_ROW_HEIGHT = 5.2;

export const PROGRAM_NARRATIVE_GAP = 7;

export const PROGRAM_PAGE_BOTTOM = PAGE_HEIGHT - MARGIN;

export const programMatrixHeight = (rows: ReportProgramActivity[]) =>
  Math.max(72, PROGRAM_HEADER_HEIGHT + rows.length * PROGRAM_ROW_HEIGHT);


export const DAY_MS = 86_400_000;

export const PROGRAM_DELAY_FILL: PdfColor = [239, 229, 228];

export const PROGRAM_DELAY_INK: PdfColor = [145, 78, 76];

export const reportProgramDelay = (activity: ReportProgramActivity, cutoff: string) => getProgramDelay({
  start: activity.bar_start ?? activity.start, end: activity.bar_end ?? activity.end,
  cutoff, overdue: activity.delayed, timing: activity.execution_timing,
});


/** Normalize complete intervals first; cropping never changes the progress ratio. */
export function getReportProgramGeometry(activity: ReportProgramActivity, cutoff: string) {
  const window = getProgramDisplayWindow(cutoff);
  const start = Date.parse(`${activity.bar_start ?? activity.start}T00:00:00Z`);
  const end = Date.parse(`${activity.bar_end ?? activity.end}T00:00:00Z`);
  const delay = reportProgramDelay(activity, cutoff);
  const clip = (from: number, to: number) => {
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from || to <= window.start || from >= window.endExclusive) return null;
    return {
      start: (Math.max(from, window.start) - window.start) / (window.endExclusive - window.start),
      end: (Math.min(to, window.endExclusive) - window.start) / (window.endExclusive - window.start),
    };
  };
  const valid = Number.isFinite(start) && Number.isFinite(end) && end >= start;
  const endExclusive = end + DAY_MS;
  const progress = Math.max(0, Math.min(100, activity.actual_progress_percent)) / 100;
  const delayEnd = delay ? Date.parse(`${delay.end}T00:00:00Z`) : NaN;
  // A late-start fragment stops where the real start (or reporting cutoff) begins.
  const delayEndExclusive = delayEnd + (delay?.kind === "late_start" && delayEnd < end ? 0 : DAY_MS);
  const scheduledEnd = Date.parse(`${activity.end}T00:00:00Z`);
  return {
    bar: valid ? clip(start, endExclusive) : null,
    progress: valid ? clip(start, start + (endExclusive - start) * progress) : null,
    delay: delay ? clip(Date.parse(`${delay.start}T00:00:00Z`), delayEndExclusive) : null,
    extension: valid && activity.extension_end ? clip(endExclusive, Date.parse(`${activity.extension_end}T00:00:00Z`) + DAY_MS) : null,
    delay_kind: delay?.kind ?? null,
    previous_pending: activity.delayed && Number.isFinite(scheduledEnd) && scheduledEnd < window.start,
    prior_late_start: !!delay && delay.kind === "late_start" && delayEndExclusive <= window.start,
  };
}


/** Fill the available sheet while retaining the imported hierarchy and order. */
export function paginateProgramActivities(doc: jsPDF, activities: ReportProgramActivity[], asOf: string) {
  const visible = new Set(selectProgramActivities(activities, asOf));
  const groups: Array<{ parent: ReportProgramActivity | null; children: ReportProgramActivity[] }> = [];
  for (const activity of activities) {
    if (activity.level === 1) groups.push({ parent: activity, children: [] });
    else {
      if (!groups.length) groups.push({ parent: null, children: [] });
      if (visible.has(activity)) groups[groups.length - 1].children.push(activity);
    }
  }
  const pages: Array<{ rows: ReportProgramActivity[]; matrixHeight: number; bullets: string[]; narrativeHeight: number }> = [];
  const layout = (rows: ReportProgramActivity[]) => {
    const bullets = programNarrative(rows, asOf);
    return { rows, bullets, matrixHeight: programMatrixHeight(rows), narrativeHeight: measureBulletedNarrativeCard(doc, bullets).height };
  };
  const fits = (rows: ReportProgramActivity[]) => {
    const measured = layout(rows);
    return PROGRAM_MATRIX_Y + measured.matrixHeight + PROGRAM_NARRATIVE_GAP + measured.narrativeHeight <= PROGRAM_PAGE_BOTTOM;
  };
  let current: ReportProgramActivity[] = [];
  const flush = () => {
    if (current.length) pages.push(layout(current));
    current = [];
  };
  for (const group of groups) {
    if (!group.children.length && (!group.parent || !visible.has(group.parent))) continue;
    if (group.parent) {
      // A parent must fit together with at least its first visible child.
      const firstRows = [group.parent, ...group.children.slice(0, 1)];
      if (!fits([...current, ...firstRows])) flush();
      current.push(group.parent);
    }
    for (const child of group.children) {
      if (!fits([...current, child])) {
        flush();
        // Repeat the partida when its families continue on the next sheet.
        if (group.parent) current.push(group.parent);
      }
      current.push(child);
    }
  }
  flush();
  if (!pages.length) pages.push(layout([]));
  return pages;
}


export function drawProgramMatrix(
  doc: jsPDF,
  snapshot: ReportSnapshotV1,
  rows: ReportProgramActivity[],
  y: number,
) {
  const height = programMatrixHeight(rows);
  const tableWidth = 50;
  const valueWidth = 14;
  const chartX = MARGIN + tableWidth;
  const chartWidth = CONTENT_WIDTH - tableWidth;
  const headerHeight = PROGRAM_HEADER_HEIGHT;
  const rowHeight = (height - headerHeight) / Math.max(1, rows.length);

  doc.setFillColor(...COLORS.white);
  doc.setDrawColor(213, 213, 210);
  doc.setLineWidth(0.2);
  doc.rect(MARGIN, y, CONTENT_WIDTH, height, "FD");
  if (!rows.length) {
    doc.setFontSize(7.5);
    doc.setTextColor(...COLORS.secondary);
    doc.text("No hay actividades con fechas válidas para mostrar.", MARGIN + 5, y + height / 2);
    return height;
  }

  const { start: minTime, endExclusive: maxTime } = getProgramDisplayWindow(snapshot.period.end);
  const span = Math.max(86_400_000, maxTime - minTime);
  const dateToX = (date: string | number) => {
    const timestamp = typeof date === "number" ? date : Date.parse(`${date}T00:00:00Z`);
    return chartX + Math.max(0, Math.min(1, (timestamp - minTime) / span)) * chartWidth;
  };

  doc.setFont("helvetica", "bold");
  doc.setFontSize(4.8);
  doc.setTextColor(...COLORS.secondary);
  doc.text("PARTIDA · FAMILIA", MARGIN + 2.5, y + 5.1);
  doc.text("PRESUPUESTO", MARGIN + tableWidth - valueWidth + 1.5, y + 5.1);
  doc.setDrawColor(217, 217, 214);
  doc.line(MARGIN + tableWidth - valueWidth, y, MARGIN + tableWidth - valueWidth, y + height);
  doc.line(chartX, y, chartX, y + height);

  const monthBoundaries: number[] = [];
  let month = minTime;
  let lastRenderedYear: number | null = null;
  while (month < maxTime) {
    const current = new Date(month);
    const next = Date.UTC(current.getUTCFullYear(), current.getUTCMonth() + 1, 1);
    const monthX = dateToX(month);
    const nextX = dateToX(Math.min(next, maxTime));
    monthBoundaries.push(monthX);
    doc.setFont("helvetica", "bold");
    if (lastRenderedYear !== current.getUTCFullYear()) {
      doc.setFontSize(3.8);
      doc.setTextColor(...COLORS.secondary);
      doc.text(String(current.getUTCFullYear()), monthX + 1, y + 2.4);
      lastRenderedYear = current.getUTCFullYear();
    }
    doc.setFont("helvetica", "normal");
    doc.setFontSize(4.4);
    doc.setTextColor(...COLORS.secondary);
    const label = monthLabel(month);
    doc.text(label.charAt(0).toUpperCase() + label.slice(1), (monthX + nextX) / 2, y + 5.6, { align: "center" });
    doc.setDrawColor(220, 220, 217);
    doc.line(monthX, y, monthX, y + height);
    const monthDays = Math.max(28, Math.round((next - month) / 86_400_000));
    for (let week = 0; week < 5; week += 1) {
      const weekTime = month + Math.min(monthDays, week * 7) * 86_400_000;
      const weekX = dateToX(weekTime);
      doc.setFontSize(3.2);
      doc.setTextColor(185, 185, 181);
      doc.text(`S${week + 1}`, weekX + 0.6, y + 8.4);
      doc.setDrawColor(235, 235, 233);
      doc.setLineDashPattern([0.5, 0.7], 0);
      doc.line(weekX, y + headerHeight, weekX, y + height);
    }
    month = next;
  }
  doc.setLineDashPattern([], 0);
  doc.line(MARGIN, y + headerHeight, PAGE_WIDTH - MARGIN, y + headerHeight);

  const varianceByName = new Map(snapshot.variances.map((item) => [normalizedLabel(item.name), item.approved_budget]));
  rows.forEach((activity, index) => {
    const rowY = y + headerHeight + index * rowHeight;
    if (activity.level === 1) {
      doc.setFillColor(250, 250, 249);
      doc.rect(MARGIN, rowY, tableWidth, rowHeight, "F");
    }
    doc.setDrawColor(224, 224, 221);
    doc.setLineWidth(0.14);
    doc.line(MARGIN, rowY + rowHeight, PAGE_WIDTH - MARGIN, rowY + rowHeight);

    doc.setFont("helvetica", activity.level === 1 ? "bold" : "normal");
    doc.setFontSize(activity.level === 1 ? 5.2 : 4.8);
    doc.setTextColor(activity.level === 1 ? COLORS.text[0] : 91, activity.level === 1 ? COLORS.text[1] : 91, activity.level === 1 ? COLORS.text[2] : 88);
    const indent = activity.level === 1 ? 4.8 : 8.2;
    const availableNameWidth = tableWidth - valueWidth - indent - 2;
    const rowName = doc.splitTextToSize(activity.name, availableNameWidth)[0] || activity.name;
    doc.text(rowName, MARGIN + indent, rowY + rowHeight * 0.63);
    if (activity.level === 1) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(5.5);
      doc.setTextColor(...COLORS.secondary);
      doc.text("v", MARGIN + 2, rowY + rowHeight * 0.63);
    }

    const matchingBudget = activity.approved_budget
      ?? varianceByName.get(normalizedLabel(activity.name))
      ?? varianceByName.get(normalizedLabel(activity.group));
    const value = activity.level === 1 && matchingBudget !== null && matchingBudget !== undefined
      ? currency(matchingBudget, snapshot.project.currency)
      : `Avance: ${number(activity.actual_progress_percent, 0)}%`;
    doc.setFont("helvetica", activity.level === 1 ? "bold" : "normal");
    doc.setFontSize(activity.level === 1 ? 4.6 : 3.9);
    doc.setTextColor(...COLORS.text);
    doc.text(value, MARGIN + tableWidth - 1.5, rowY + rowHeight * 0.63, { align: "right" });

    const geometry = getReportProgramGeometry(activity, snapshot.period.end);
    const isParent = activity.level === 1;
    const barY = rowY + (isParent ? 0 : 0.5);
    const barHeight = isParent ? rowHeight : Math.max(0.7, rowHeight - 1);
    const paintInterval = (interval: { start: number; end: number } | null, color: PdfColor, top: number, height: number) => {
      if (!interval) return;
      doc.setFillColor(...color);
      doc.rect(chartX + interval.start * chartWidth, top, (interval.end - interval.start) * chartWidth, height, "F");
    };
    paintInterval(geometry.bar, isParent ? [244, 239, 236] : [235, 235, 232], barY, barHeight);
    paintInterval(geometry.delay, PROGRAM_DELAY_FILL, barY, barHeight);
    if (isParent) paintInterval(geometry.bar, [190, 219, 199], barY, 0.9);
    paintInterval(geometry.progress, isParent ? [23, 151, 91] : [129, 176, 143], barY, isParent ? 0.9 : 0.65);
    paintInterval(geometry.extension, [186, 126, 121], rowY + 0.2, 0.8);

    if (geometry.previous_pending || geometry.prior_late_start) {
      doc.setFillColor(...PROGRAM_DELAY_INK);
      const middle = rowY + rowHeight / 2;
      doc.triangle(chartX + 0.4, middle, chartX + 1.6, middle - 1, chartX + 1.6, middle + 1, "F");
      doc.setFont("helvetica", "normal");
      doc.setFontSize(4.2);
      doc.setTextColor(...PROGRAM_DELAY_INK);
      const label = geometry.previous_pending
        ? `Pendiente anterior · venció ${formatDate(activity.end!)}` : "Inicio tardío anterior";
      doc.text(label, chartX + 2.5, rowY + rowHeight * 0.68);
      return;
    }
    // Context parents can have no scheduled interval inside the visible window.
    if (!geometry.bar && !geometry.extension) return;
    const interval = geometry.bar ?? geometry.extension!;
    const barX = chartX + interval.start * chartWidth;
    const barWidth = (interval.end - interval.start) * chartWidth;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(3.5);
    doc.setTextColor(...COLORS.secondary);
    const chartLabel = doc.splitTextToSize(activity.name.toUpperCase(), Math.max(7, barWidth - 1.8))[0] || "";
    doc.text(chartLabel, barX + 1, rowY + rowHeight * 0.68);
  });

  // Draw the structural grid last so row backgrounds and Gantt bars cannot
  // cover the table borders.
  doc.setLineDashPattern([], 0);
  doc.setDrawColor(210, 210, 207);
  doc.setLineWidth(0.2);
  doc.rect(MARGIN, y, CONTENT_WIDTH, height, "S");
  doc.line(MARGIN + tableWidth - valueWidth, y, MARGIN + tableWidth - valueWidth, y + height);
  doc.line(chartX, y, chartX, y + height);
  doc.line(MARGIN, y + headerHeight, PAGE_WIDTH - MARGIN, y + headerHeight);
  for (let index = 1; index < rows.length; index += 1) {
    const rowLineY = y + headerHeight + index * rowHeight;
    doc.line(MARGIN, rowLineY, PAGE_WIDTH - MARGIN, rowLineY);
  }
  monthBoundaries.slice(1).forEach((boundaryX) => {
    doc.line(boundaryX, y, boundaryX, y + height);
  });

  const cutTime = Date.parse(`${snapshot.period.end}T00:00:00Z`);
  if (cutTime >= minTime && cutTime <= maxTime) {
    const cutX = dateToX(cutTime);
    doc.setDrawColor(...COLORS.danger);
    doc.setLineDashPattern([1, 0.8], 0);
    doc.setLineWidth(0.35);
    doc.line(cutX, y + headerHeight, cutX, y + height);
    doc.setLineDashPattern([], 0);
  }
  return height;
}


export function programNarrative(activities: ReportProgramActivity[], cutoff: string) {
  const candidates = activities.filter((activity) => activity.level === 1).slice(0, 4);
  const selectedActivities = candidates.length ? candidates : activities.slice(0, 4);
  return selectedActivities.map((activity) => {
    const actual = number(activity.actual_progress_percent, 0);
    const planned = activity.planned_progress_percent;
    const progress = planned === null
      ? `registra ${actual}% de avance real`
      : `registra ${actual}% real frente a ${number(planned, 0)}% planeado`;
    const delay = reportProgramDelay(activity, cutoff);
    const timing = activity.delayed
      ? "presenta atraso y requiere seguimiento inmediato"
      : delay?.kind === "late_finish"
        ? "tiene una terminación real tardía registrada"
      : delay?.kind === "late_start"
        ? activity.execution_timing?.has_reported_progress
          ? "tiene un inicio real tardío registrado"
          : "no registra inicio después de la tolerancia de siete días"
      : planned !== null && activity.actual_progress_percent + 2 < planned
        ? "avanza por debajo del plan y conviene revisar el siguiente frente"
        : "se mantiene dentro de una trayectoria controlada";
    const window = activity.start && activity.end
      ? ` Su ventana programada va del ${formatDate(activity.start)} al ${formatDate(activity.end)}.`
      : "";
    return `${activity.name}: ${progress}; ${timing}.${window}`;
  });
}


export function drawProgramPages(doc: jsPDF, snapshot: ReportSnapshotV1, activities: ReportProgramActivity[]) {
  const pages = paginateProgramActivities(doc, activities, snapshot.period.end);
  pages.forEach((page, index) => {
    paintWhitePage(doc, true);
    portraitSectionTitle(doc, `Programa de obra - avance por concepto${index ? ` - continuación ${index + 1}` : ""}`, 31.5);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(5.5);
    doc.setTextColor(...COLORS.secondary);
    doc.text(`Verde: avance físico · Fondo rojo: atraso · Trazo adicional: tiempo extra · Línea punteada: corte ${formatDate(snapshot.period.end)}`, MARGIN, 36.8);
    const matrixHeight = drawProgramMatrix(doc, snapshot, page.rows, PROGRAM_MATRIX_Y);
    drawBulletedNarrativeCard(doc, PROGRAM_MATRIX_Y + matrixHeight + PROGRAM_NARRATIVE_GAP, page.bullets);
  });
}


export type EvidenceTextLine = { text: string; bold?: boolean; bullet?: boolean };


export function evidenceTextLines(doc: jsPDF, text: string, width: number, bold = false, bullet = false): EvidenceTextLine[] {
  doc.setFont("helvetica", bold ? "bold" : "normal");
  doc.setFontSize(7.5);
  return (doc.splitTextToSize(text, width) as string[])
    .map((line, index) => ({ text: line, bold, bullet: bullet && index === 0 }));
}


export function evidencePhotoLines(doc: jsPDF, photo: ReportLogbookPhoto, width: number, number: number) {
  const lines = evidenceTextLines(doc, `Foto ${number} · ${formatDate(photo.date)} · ${photo.author}`, width, true);
  const notes = photo.notes ?? (photo.caption ? [{ text: photo.caption, source: "description" as const }] : []);
  for (const note of notes) {
    const label = note.source === "description" ? "Descripción" : `Comentario${note.author ? ` · ${note.author}` : ""}`;
    lines.push(...evidenceTextLines(doc, label, width, true));
    // Preserve paragraphs and all wrapped lines, including very long comments.
    for (const paragraph of note.text.split(/\r?\n/).filter(Boolean)) {
      lines.push(...evidenceTextLines(doc, paragraph, width));
    }
  }
  return lines;
}


export async function drawEvidencePages(doc: jsPDF, section: ReportLogbookSection) {
  const bottom = PAGE_HEIGHT - MARGIN;
  const lineHeight = 4.05;
  const padding = 5;
  const photoGap = 4;
  const photoWidth = (CONTENT_WIDTH - photoGap) / 2;
  const imageHeight = 55;
  const photoById = new Map(section.photos.map((photo, index) => [photo.id, { photo, number: index + 1 }]));
  // Old artifacts have category summaries rather than dated entries.
  const entries: ReportLogbookEntry[] = section.entries ?? [{
    id: section.id, date: "", author: section.author,
    progress: section.bullets, incident: section.incident,
    photo_ids: section.photos.map((photo) => photo.id),
  }];
  let y = 0;
  let started = false;
  let currentEntry: ReportLogbookEntry;

  const drawLines = (lines: EvidenceTextLine[], x: number, top: number) => {
    for (const [index, line] of lines.entries()) {
      doc.setFont("helvetica", line.bold ? "bold" : "normal");
      doc.setFontSize(7.5);
      doc.setTextColor(...(line.bold ? COLORS.text : COLORS.secondary));
      const baseline = top + index * lineHeight;
      if (line.bullet) {
        doc.setFillColor(...COLORS.secondary);
        doc.circle(x - 2.4, baseline - 0.9, 0.35, "F");
      }
      doc.text(line.text, x, baseline);
    }
  };
  const drawEntryHeading = (continued = false) => {
    const date = currentEntry.date ? formatDate(currentEntry.date)
      : `${formatDate(section.period_start)} - ${formatDate(section.period_end)}`;
    const heading = `${date} · ${currentEntry.author}${continued ? " · continuación" : ""}`;
    const lines = evidenceTextLines(doc, heading, CONTENT_WIDTH, true);
    drawLines(lines, MARGIN, y + 3);
    y += lines.length * lineHeight + 5;
  };
  const startPage = (continued = false) => {
    paintWhitePage(doc, true);
    portraitSectionTitle(doc, section.title, 27.5);
    y = 35;
    started = true;
    drawEntryHeading(continued);
  };
  const narrative = (entry: ReportLogbookEntry) => {
    const width = CONTENT_WIDTH - padding * 2 - 3;
    const lines = evidenceTextLines(doc, "Avance general", width, true);
    const progress = entry.progress.length ? entry.progress : ["Sin avance general registrado."];
    for (const item of progress) {
      const heading = /:\s*$/.test(item);
      lines.push(...evidenceTextLines(doc, item, width, heading, !heading));
    }
    if (entry.incident) {
      lines.push(...evidenceTextLines(doc, "Retos / Incidencias", width, true));
      lines.push(...evidenceTextLines(doc, entry.incident, width));
    }
    let offset = 0;
    while (offset < lines.length) {
      let capacity = Math.floor((bottom - y - padding * 2) / lineHeight);
      if (capacity < Math.min(3, lines.length - offset)) {
        startPage(true);
        capacity = Math.floor((bottom - y - padding * 2) / lineHeight);
      }
      const chunk = lines.slice(offset, offset + capacity);
      const height = chunk.length * lineHeight + padding * 2;
      outlineCard(doc, MARGIN, y, CONTENT_WIDTH, height);
      drawLines(chunk, MARGIN + padding + 3, y + padding + 2.5);
      y += height + 5;
      offset += chunk.length;
    }
  };

  for (const entry of entries) {
    currentEntry = entry;
    // Reserve room for the entry heading and the beginning of its narrative.
    const headingLines = evidenceTextLines(doc, `${formatDate(entry.date)} · ${entry.author}`, CONTENT_WIDTH, true).length;
    if (!started || bottom - y < headingLines * lineHeight + 37) startPage();
    else drawEntryHeading();
    narrative(entry);
    const photos = entry.photo_ids.flatMap((id) => {
      const item = photoById.get(id);
      return item ? [item] : [];
    });
    for (let offset = 0; offset < photos.length; offset += 2) {
      const row = photos.slice(offset, offset + 2);
      // Fetch only the upcoming row instead of loading/capping the entire report.
      const assets = await loadLogbookAssets(row.map((item) => item.photo));
      let columns = row.map(({ photo, number }) => ({
        photo, number, lines: evidencePhotoLines(doc, photo, photoWidth - padding * 2, number), offset: 0,
      }));
      let first = true;
      let expanded = false;
      while (columns.some((column) => column.offset < column.lines.length)) {
        // A long comment may outlive its neighboring photo. Use the full page
        // width for that continuation rather than leaving a column empty.
        if (!first && !expanded) {
          const remainingColumns = columns.filter((column) => column.offset < column.lines.length);
          if (remainingColumns.length === 1) {
            const column = remainingColumns[0];
            const remainingLines = column.lines.slice(column.offset);
            const reflowed: EvidenceTextLine[] = [];
            let paragraph = "";
            let bold = remainingLines[0].bold;
            for (const line of remainingLines) {
              if (line.bold !== bold) {
                reflowed.push(...evidenceTextLines(doc, paragraph, CONTENT_WIDTH - padding * 2, bold));
                paragraph = "";
                bold = line.bold;
              }
              paragraph += `${paragraph ? " " : ""}${line.text}`;
            }
            reflowed.push(...evidenceTextLines(doc, paragraph, CONTENT_WIDTH - padding * 2, bold));
            columns = [{ ...column, lines: reflowed, offset: 0 }];
            expanded = true;
          }
        }
        const cardWidth = !first && columns.length === 1 ? CONTENT_WIDTH : photoWidth;
        const imageSpace = first ? imageHeight + 2 : 6;
        const remaining = Math.max(...columns.map((column) => column.lines.length - column.offset));
        const minimum = imageSpace + padding * 2 + Math.min(4, remaining) * lineHeight;
        if (bottom - y < minimum) startPage(true);
        const capacity = Math.floor((bottom - y - imageSpace - padding * 2) / lineHeight);
        const count = Math.min(capacity, remaining);
        const height = imageSpace + count * lineHeight + padding * 2;
        columns.forEach((column, index) => {
          if (!first && column.offset >= column.lines.length) return;
          const x = MARGIN + index * (photoWidth + photoGap);
          outlineCard(doc, x, y, cardWidth, height);
          if (first) {
            drawImageCover(doc, column.photo.url ? assets.get(column.photo.url) : undefined,
              column.photo, x + 0.5, y + 0.5, photoWidth - 1, imageHeight);
          } else {
            drawLines([{ text: `Foto ${column.number} · continuación`, bold: true }], x + padding, y + 5);
          }
          const chunk = column.lines.slice(column.offset, column.offset + count);
          drawLines(chunk, x + padding, y + imageSpace + padding + 2.5);
          column.offset += chunk.length;
        });
        y += height + 5;
        first = false;
      }
    }
    y += 3;
  }
}
