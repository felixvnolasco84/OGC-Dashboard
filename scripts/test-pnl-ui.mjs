import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { mkdir } from "node:fs/promises";
import { build, preview } from "vite";
import react from "@vitejs/plugin-react";
import { chromium, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../", import.meta.url));
const outDir = `${root}/node_modules/.cache/pnl-loading-ui-${process.pid}`;
const port = Number(process.env.PNL_UI_PORT || 4198);
const screenshotDir = process.env.PNL_UI_SCREENSHOT_DIR;
if (screenshotDir) await mkdir(screenshotDir, { recursive: true });
await build({
  configFile: false, root, plugins: [react()],
  resolve: { alias: { "@": `${root}/src`, "convex/react": `${root}/e2e/indirectos/convex-stub.ts` } },
  build: { outDir, emptyOutDir: true, rollupOptions: { input: `${root}/e2e/indirectos/preview.html` } },
  logLevel: "error",
});
const server = await preview({ configFile: false, root, build: { outDir }, preview: { host: "127.0.0.1", port, strictPort: true } });
const fixtureUrl = `http://127.0.0.1:${port}/e2e/indirectos/preview.html`;
const openTools = page => page.getByRole("button", { name: "Herramientas de P&L", exact: true }).click();
const openLedger = async page => {
  await openTools(page);
  await page.getByRole("menuitem", { name: "Movimientos OGC", exact: true }).click();
};
const openSettings = async page => {
  await openTools(page);
  await page.getByRole("menuitem", { name: "Configurar P&L", exact: true }).click();
  return page.getByRole("dialog", { name: "Configuracion P&L", exact: true });
};
const assertOpaqueStickyConcepts = async matrix => {
  const result = await matrix.evaluate(async element => {
    const originalScroll = element.scrollLeft;
    element.scrollLeft = element.scrollWidth;
    await new Promise(resolve => requestAnimationFrame(resolve));
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    const cells = [...element.querySelectorAll("tbody tr > td:first-child")].map(cell => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = getComputedStyle(cell).backgroundColor;
      context.fillRect(0, 0, 1, 1);
      return {
        label: cell.innerText.trim(),
        alpha: context.getImageData(0, 0, 1, 1).data[3],
        left: cell.getBoundingClientRect().left,
      };
    });
    const scrolled = element.scrollLeft;
    const left = element.getBoundingClientRect().left;
    element.scrollLeft = originalScroll;
    return { cells, scrolled, left };
  });
  assert(result.scrolled > 0, "La matriz debe permitir desplazamiento horizontal");
  for (const cell of result.cells) {
    assert.equal(cell.alpha, 255, `El fondo de ${cell.label} debe ocultar los importes al desplazarse`);
    assert(Math.abs(cell.left - result.left) < 3, `La etiqueta ${cell.label} debe permanecer fija`);
  }
};
let browser;
try {
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const compactPage = await browser.newPage({ viewport: { width: 320, height: 568 } });
  await compactPage.goto(`${fixtureUrl}?reportScenario=rowTotals`);
  const monthlyHeading = compactPage.getByRole("heading", { name: "ESTADO DE RESULTADOS", exact: true });
  const comparisonToggle = compactPage.getByRole("button", { name: /matriz comparativa/ });
  const matrix = compactPage.getByRole("region", { name: "Matriz comparativa del estado de resultados", exact: true });
  const period = compactPage.getByRole("combobox", { name: "Periodo", exact: true });
  await expect(comparisonToggle).toBeVisible();
  assert((await comparisonToggle.boundingBox()).y - (await monthlyHeading.boundingBox()).y < 160);
  await period.click();
  await compactPage.getByRole("option", { name: "Total del periodo", exact: true }).click();
  await comparisonToggle.click();
  await expect(comparisonToggle).toHaveAttribute("aria-expanded", "true");
  await expect(matrix).toBeVisible();
  await expect(period).toBeHidden();
  assert((await matrix.boundingBox()).y - (await monthlyHeading.boundingBox()).y < 200);
  const concept = matrix.getByRole("columnheader", { name: "Concepto", exact: true });
  const matrixLeft = (await matrix.boundingBox()).x;
  assert((await concept.boundingBox()).width < (await matrix.boundingBox()).width / 2);
  await compactPage.keyboard.press("Tab");
  await expect(matrix).toBeFocused();
  await compactPage.keyboard.press("ArrowRight");
  await expect.poll(() => matrix.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
  assert(Math.abs((await concept.boundingBox()).x - matrixLeft) < 3);
  await assertOpaqueStickyConcepts(matrix);
  assert.equal(await compactPage.evaluate(() => document.documentElement.scrollWidth), 320);
  await comparisonToggle.click();
  await expect(matrix).toBeHidden();
  await expect(period).toHaveText("Total del periodo");

  await compactPage.setViewportSize({ width: 1024, height: 900 });
  await compactPage.addStyleTag({ content: "#root > main { padding: 0; }" });
  const expandedSidebar = await compactPage.addStyleTag({ content: "#root { margin-left: 256px; }" });
  await expect(period).toBeVisible();
  await expect(matrix).toBeHidden();
  await expandedSidebar.evaluate(element => element.remove());
  await expect(period).toBeHidden();
  await expect(matrix).toBeVisible();
  await assertOpaqueStickyConcepts(matrix);
  await compactPage.close();

  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 1000 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    // A pending secondary ledger cannot delay or blank the visible report.
    await page.goto(`${fixtureUrl}?reportLoading=ledger`);
    await expect(page.getByText("Ingresos OGC YTD", { exact: true })).toBeVisible();
    await openLedger(page);
    await expect(page.getByRole("dialog").getByText("Cargando datos...", { exact: true })).toBeVisible();
    await page.evaluate(() => window.feeFixtureChange({ reportLoading: null }));
    await expect(page.getByText("No hay movimientos OGC cargados.", { exact: true })).toBeVisible();

    // A failed background ledger subscription must leave the financial report accessible.
    await page.goto(`${fixtureUrl}?reportLoading=ledgerError`);
    await expect(page.getByText("Ingresos OGC YTD", { exact: true })).toBeVisible();
    await openLedger(page);
    await expect(page.getByRole("alert")).toContainText("No se pudieron cargar los movimientos OGC");
    await page.evaluate(() => window.feeFixtureChange({ reportLoading: null }));
    await expect(page.getByText("No hay movimientos OGC cargados.", { exact: true })).toBeVisible();

    // A stalled, inactive report must not block the initial monthly report.
    await page.goto(`${fixtureUrl}?reportLoading=profitability`);
    await expect(page.getByText("Ingresos OGC YTD", { exact: true })).toBeVisible();
    assert.deepEqual(await page.evaluate(() => window.pnlFixtureQueries), ["desarrollos:getPnlSummaryScope", "desarrollos:getPnlProjectSummary"]);

    await page.evaluate(() => window.feeFixtureChange({ reportLoading: "pnlProject" }));
    await expect(page.getByText("Cargando datos...", { exact: true })).toBeVisible();
    await expect(page.getByText("Ingresos OGC YTD", { exact: true })).toHaveCount(0);
    await page.evaluate(() => window.feeFixtureChange({ reportLoading: "profitability" }));
    await expect(page.getByText("Ingresos OGC YTD", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Work in progress", exact: true }).click();
    await expect(page.getByText("Cargando datos...", { exact: true })).toBeVisible();
    // Navigation stays available while the selected report is pending.
    await page.getByRole("button", { name: "P&L Mensual", exact: true }).click();
    await expect(page.getByText("Ingresos OGC YTD", { exact: true })).toBeVisible();

    await page.evaluate(() => window.feeFixtureChange({ reportLoading: null }));
    await page.getByRole("button", { name: "Work in progress", exact: true }).click();
    await expect(page.getByText("Backlog total contratado", { exact: true })).toBeVisible();
    await expect(page.getByText("Obra de prueba", { exact: true }).first()).toBeVisible();
    const beforeProfitability = await page.evaluate(() => window.pnlFixtureQueries.length);
    await page.getByRole("button", { name: "Project profitability", exact: true }).click();
    await expect(page.getByText("Margen bruto total OGC", { exact: true })).toBeVisible();
    assert.equal(await page.evaluate(() => window.pnlFixtureQueries.length), beforeProfitability);

    await page.getByRole("button", { name: "Control", exact: true }).click();
    await expect(page.getByText("Presupuesto aprobado", { exact: true })).toBeVisible();
    await expect(page.getByText("Avance físico real", { exact: true })).toBeVisible();
    await expect(page.getByText("Gasto Proyectado", { exact: true })).toBeVisible();
    await expect(page.getByText("Gasto Real", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "TOP 5 PARTIDAS CON MAYOR VARIANZA", exact: true })).toHaveCount(0);
    const programSection = page.getByRole("region", { name: "Programa general resumido", exact: true });
    await expect(programSection.getByRole("heading", { name: "PROGRAMA GENERAL RESUMIDO", exact: true })).toBeVisible();
    const activeProgramContainer = width === 390
      ? programSection.getByLabel("Programa general resumido móvil", { exact: true })
      : programSection.getByLabel("Cronograma general de obras", { exact: true });
    await expect(activeProgramContainer.getByText("Obra de prueba", { exact: true }).first()).toBeVisible();
    await expect(activeProgramContainer.getByText("Obra sin programa", { exact: true }).first()).toBeVisible();
    await expect(activeProgramContainer.getByText("Sin programa cargado", { exact: true }).first()).toBeVisible();
    await programSection.getByRole("button", { name: /^Con retraso/ }).click();
    await expect(activeProgramContainer.getByText("Obra sin programa", { exact: true })).toHaveCount(0);
    await programSection.getByRole("button", { name: /^Todas/ }).click();
    await expect(activeProgramContainer.getByText("Obra sin programa", { exact: true }).first()).toBeVisible();
    const expandControlBtn = width === 390
      ? activeProgramContainer.getByRole("button", { name: "Expandir partidas de Obra de prueba", exact: true })
      : activeProgramContainer.getByRole("button", { name: "Expandir Obra de prueba", exact: true });
    await expandControlBtn.click();
    await expect(activeProgramContainer.getByText("OBRA", { exact: true }).first()).toBeVisible();

    await page.evaluate(() => window.feeFixtureChange({ reportLoading: "pnl" }));
    await page.getByRole("button", { name: "P&L Mensual", exact: true }).click();
    await expect(page.getByText("Cargando datos...", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Work in progress", exact: true })).toBeVisible();
    await page.evaluate(() => window.feeFixtureChange({ reportLoading: null }));
    await expect(page.getByText("Ingresos OGC YTD", { exact: true })).toBeVisible();

    // Imported informatives remain visible even without income. Historical
    // costs appear with real indirect costs and reduce EBITDA only once.
    await page.goto(`${fixtureUrl}?reportScenario=importedCosts`);
    if (width === 390) await page.getByRole("button", { name: "Mostrar matriz comparativa", exact: true }).click();
    const monthlyTable = page.getByRole("table").first();
    const monthlyRow = label => monthlyTable.getByRole("row").filter({ has: page.getByText(label, { exact: true }) });
    await expect(monthlyRow("COSTOS REALES DE INDIRECTOS").getByText("(9,000)", { exact: true }).first()).toBeVisible();
    await expect(monthlyRow("TOTAL ESTRUCTURA").getByText("(21,000)", { exact: true }).first()).toBeVisible();
    await expect(monthlyRow("SALDO DE INDIRECTOS").getByText("1,000", { exact: true }).first()).toBeVisible();
    await expect(monthlyRow("EBITDA").getByText("4,000", { exact: true }).first()).toBeVisible();
    await expect(monthlyRow("UTILIDAD NETA").getByText("4,000", { exact: true }).first()).toBeVisible();
    const sirocRow = monthlyRow("CARGA SOCIAL OBRA (SIROC - RECUPERABLE)");
    await expect(sirocRow.getByText("(150)", { exact: true })).toBeVisible();
    await expect(sirocRow.getByText("(8,500)", { exact: true }).first()).toBeVisible();
    await expect(monthlyRow("FLUJO FISCAL (IVA + RETENCIONES)").getByText("(1,250)", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("COSTO HISTÓRICO DE INDIRECTOS", { exact: true })).toHaveCount(0);
    const annualStructure = page.getByRole("table").nth(1);
    const annualIndirects = annualStructure.getByRole("row").filter({ hasText: "COSTOS REALES DE INDIRECTOS" });
    await expect(annualIndirects.locator('[title="$9,000.00"]')).toBeVisible();
    await expect(annualIndirects.getByText("43%", { exact: true })).toBeVisible();
    const annualEbitda = page.getByRole("table").nth(2);
    await expect(annualEbitda.getByText("SALDO DE INDIRECTOS", { exact: true })).toHaveCount(0);
    const annualCosts = annualEbitda.getByRole("row").filter({ has: page.getByText("COSTOS OGC", { exact: true }) });
    await expect(annualCosts.locator('[title="$21,000.00"]')).toBeVisible();
    const importedSettings = await openSettings(page);
    const importedIsr = importedSettings.getByLabel("ISR", { exact: true });
    const importedPtu = importedSettings.getByLabel("PTU", { exact: true });
    await expect(importedSettings.getByLabel("SIROC", { exact: true })).toHaveCount(0);
    await expect(importedSettings.getByLabel("IVA/Ret", { exact: true })).toHaveCount(0);
    await expect(importedIsr).toHaveValue("0");
    await expect(importedPtu).toHaveValue("0");
    await importedIsr.fill("12");
    await importedPtu.fill("1");
    await importedSettings.getByRole("button", { name: "Listo", exact: true }).click();
    await expect(monthlyRow("UTILIDAD NETA").getByText("3,480", { exact: true }).first()).toBeVisible();
    await expect(sirocRow.getByText("(8,500)", { exact: true }).first()).toBeVisible();

    // Edited tax rates survive a page reload, including when set back to zero.
    await page.reload();
    await openSettings(page);
    await expect(importedIsr).toHaveValue("12");
    await expect(importedPtu).toHaveValue("1");
    await importedIsr.fill("0");
    await importedPtu.fill("0");
    await importedSettings.getByRole("button", { name: "Listo", exact: true }).click();
    if (width === 390) await page.getByRole("button", { name: "Mostrar matriz comparativa", exact: true }).click();
    await expect(monthlyRow("UTILIDAD NETA").getByText("4,000", { exact: true }).first()).toBeVisible();
    await page.reload();
    await openSettings(page);
    await expect(importedIsr).toHaveValue("0");
    await expect(importedPtu).toHaveValue("0");
    await importedSettings.getByRole("button", { name: "Listo", exact: true }).click();
    if (width === 390) await page.getByRole("button", { name: "Mostrar matriz comparativa", exact: true }).click();
    await expect(monthlyRow("UTILIDAD NETA").getByText("4,000", { exact: true }).first()).toBeVisible();
    await openSettings(page);
    await importedIsr.fill("12");
    await importedPtu.fill("1");
    await importedSettings.getByRole("button", { name: "Restablecer", exact: true }).click();
    await expect(importedIsr).toHaveValue("0");
    await expect(importedPtu).toHaveValue("0");
    await importedSettings.getByRole("button", { name: "Listo", exact: true }).click();

    // Accumulated amounts include negative months; percentages divide the
    // accumulated result by accumulated income instead of adding monthly rates.
    await page.goto(`${fixtureUrl}?reportScenario=rowTotals`);
    if (width === 390) await page.getByRole("button", { name: "Mostrar matriz comparativa", exact: true }).click();
    await expect(monthlyTable.getByRole("columnheader").last()).toHaveText("Total");
    const totalCell = label => monthlyRow(label).getByRole("cell").last();
    for (const [label, expected] of [
      ["HONORARIOS", "10,000"], ["INDIRECTOS COBRADOS", "1,000"], ["TOTAL INGRESOS", "11,000"],
      ["COSTOS REALES DE INDIRECTOS", "(3,000)"], ["TOTAL ESTRUCTURA", "(3,000)"],
      ["CARGA SOCIAL OBRA (SIROC - RECUPERABLE)", "(8,650)"], ["FLUJO FISCAL (IVA + RETENCIONES)", "(1,250)"],
    ]) await expect(totalCell(label)).toHaveText(expected);
    await expect(totalCell("EBITDA").getByText("8,000", { exact: true })).toBeVisible();
    await expect(totalCell("EBITDA").getByText("72.73%", { exact: true })).toBeVisible();
    await expect(totalCell("UTILIDAD NETA").getByText("8,000", { exact: true })).toBeVisible();
    await expect(totalCell("UTILIDAD NETA").getByText("72.73%", { exact: true })).toBeVisible();
    assert.equal(await totalCell("EBITDA").evaluate(cell => getComputedStyle(cell).backgroundColor), "rgb(255, 255, 255)");
    const novemberCell = monthlyRow("EBITDA").getByRole("cell").nth(11);
    assert.notEqual(await novemberCell.evaluate(cell => getComputedStyle(cell).backgroundColor), "rgb(255, 255, 255)");
    await assertOpaqueStickyConcepts(page.getByRole("region", { name: "Matriz comparativa del estado de resultados", exact: true }));
    if (width === 390) {
      await page.getByRole("button", { name: "Ocultar matriz comparativa", exact: true }).click();
      await page.getByRole("combobox", { name: "Periodo", exact: true }).click();
      await page.getByRole("option", { name: "Total del periodo", exact: true }).click();
      const mobileEbitda = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "EBITDA", exact: true }) });
      await expect(mobileEbitda.getByText("8,000", { exact: true })).toBeVisible();
      await expect(mobileEbitda.getByText("72.73%", { exact: true })).toBeVisible();
    }
    if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/pnl-totals-${width}.png`, fullPage: true, animations: "disabled" });

    // Accumulated income, corporate costs and excluded dispersions render in
    // both responsive layouts, including the secondary ledger.
    await page.goto(`${fixtureUrl}?reportScenario=profitabilityFixes`);
    await expect(page.getByText("Ingresos OGC YTD", { exact: true })).toBeVisible();
    await expect(page.getByText("DISP HONORARIOS", { exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Project profitability", exact: true }).click();
    const projectRow = page.getByRole("row").filter({ hasText: "Obra de prueba" });
    await expect(page.getByText("SALDO DE INDIRECTOS", { exact: true })).toHaveCount(0);
    await expect(projectRow.locator('[title="$13,735,506.49"]')).toBeVisible();
    const projectTable = page.getByRole("table").first();
    const projectTotal = projectTable.getByRole("row").filter({ has: page.getByText("TOTAL OGC", { exact: true }) });
    await expect(projectTotal.locator('[title="$14,000,506.49"]')).toBeVisible();
    await expect(projectTotal.locator('[title="$77,000.00"]')).toBeVisible();
    await expect(projectTotal.locator('[title="$13,923,506.49"]')).toBeVisible();
    await expect(projectTotal.getByText("99%", { exact: true })).toBeVisible();
    const consolidatedCosts = page.getByRole("row").filter({ has: page.getByText("COSTOS OGC", { exact: true }) });
    await expect(consolidatedCosts.locator('[title="$89,000.00"]')).toBeVisible();
    const corporateRow = page.getByRole("row").filter({ hasText: "OGC sin obra asignada" });
    await expect(corporateRow).toHaveCount(0);
    const nominaRow = page.getByRole("row").filter({ has: page.getByText("NOMINA", { exact: true }) });
    await expect(nominaRow.locator('[title="$12,000.00"]')).toBeVisible();
    await expect(page.getByText("DISP HONORARIOS", { exact: true })).toHaveCount(0);
    await openLedger(page);
    const ledger = page.getByRole("dialog");
    await expect(ledger.getByText("Nómina corporativa de prueba", { exact: true })).toBeVisible();
    await expect(ledger.getByText(/DISP|Dispersión excluida/)).toHaveCount(0);

    // The tools menu only navigates. Settings apply immediately, and closing
    // either dialog returns keyboard focus to the persistent toolbar button.
    await page.goto(`${fixtureUrl}?reportScenario=tools`);
    const tools = page.getByRole("button", { name: "Herramientas de P&L", exact: true });
    const location = page.getByRole("combobox", { name: "Filtrar Profit & Loss por ubicación", exact: true });
    await expect(location).toHaveText("Los Cabos");
    for (const name of ["P&L Mensual", "Work in progress", "Project profitability", "Control", "Cargar movimientos"]) {
      await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    const originalArgs = await page.evaluate(() => window.pnlFixtureQueryArgs.at(-1).args);
    await tools.focus();
    await tools.press("Enter");
    await expect(page.getByRole("menuitem", { name: "Movimientos OGC", exact: true })).toBeFocused();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    assert.deepEqual(await page.evaluate(() => window.pnlFixtureQueryArgs.at(-1).args), originalArgs);
    if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/p19-menu-${width}.png`, animations: "disabled" });
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("menuitem", { name: "Configurar P&L", exact: true })).toBeFocused();
    await page.keyboard.press("Enter");
    const settings = page.getByRole("dialog", { name: "Configuracion P&L", exact: true });
    await expect(settings).toBeVisible();
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(settings.getByRole("button", { name: "Restablecer", exact: true })).toBeFocused();
    await expect(settings.getByRole("button", { name: /Guardar/ })).toHaveCount(0);
    const originalUsd = await settings.getByLabel("USD/MXN", { exact: true }).inputValue();
    const originalIsr = await settings.getByLabel("ISR", { exact: true }).inputValue();
    await settings.getByLabel("USD/MXN", { exact: true }).fill("22");
    await expect.poll(() => page.evaluate(() => window.pnlFixtureQueryArgs.at(-1).args.usdToMxn)).toBe(22);
    const isrRow = page.locator("tr").filter({ hasText: "ISR CORPORATIVO" });
    const beforeIsr = await isrRow.textContent();
    await settings.getByLabel("ISR", { exact: true }).fill("12");
    await expect(isrRow).not.toHaveText(beforeIsr);
    if (screenshotDir) {
      await settings.evaluate(element => { element.scrollTop = 0; });
      await page.screenshot({ path: `${screenshotDir}/p19-settings-${width}.png`, animations: "disabled" });
    }
    await settings.getByRole("button", { name: "Listo", exact: true }).click();
    await expect(settings).toHaveCount(0);
    await expect(tools).toBeFocused();
    await openTools(page);
    await page.getByRole("menuitem", { name: "Configurar P&L", exact: true }).click();
    await expect(settings.getByLabel("USD/MXN", { exact: true })).toHaveValue("22");
    await expect(settings.getByLabel("ISR", { exact: true })).toHaveValue("12");
    await settings.getByRole("button", { name: "Restablecer", exact: true }).click();
    await expect(settings).toBeVisible();
    await expect(settings.getByLabel("USD/MXN", { exact: true })).toHaveValue(originalUsd);
    await expect(settings.getByLabel("ISR", { exact: true })).toHaveValue(originalIsr);
    await page.keyboard.press("Escape");
    await expect(settings).toHaveCount(0);
    await expect(tools).toBeFocused();

    await openLedger(page);
    await expect(ledger).toBeVisible();
    await expect(ledger.getByText("Movimiento Cabos de prueba", { exact: true })).toBeVisible();
    await expect(ledger.getByText("Movimiento CDMX de prueba", { exact: true })).toHaveCount(0);
    if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/p19-ledger-${width}.png`, animations: "disabled" });

    const ledgerCategory = ledger.getByRole("combobox", { name: "Categoría", exact: true });
    const ledgerType = ledger.getByRole("combobox", { name: "Tipo", exact: true });
    const ledgerInvoice = ledger.getByLabel("Buscar folio o referencia de factura", { exact: true });
    const cabosIncome = ledger.getByText("Movimiento Cabos de prueba", { exact: true });
    const cabosCost = ledger.getByText("Costo Cabos de prueba", { exact: true });
    const historicCost = ledger.getByText("Gasto histórico de prueba", { exact: true });
    const noMatches = ledger.getByText("No hay movimientos que coincidan con los filtros.", { exact: true });

    await ledgerType.click();
    await page.getByRole("option", { name: "Costo estructura", exact: true }).click();
    await expect(cabosIncome).toHaveCount(0);
    await expect(cabosCost).toBeVisible();
    await expect(historicCost).toBeVisible();

    await ledgerCategory.click();
    await page.getByRole("option", { name: "HONORARIOS", exact: true }).click();
    await expect(historicCost).toHaveCount(0);
    await expect(cabosCost).toBeVisible();
    await ledgerInvoice.fill(" cab-001 ");
    await expect(noMatches).toBeVisible();

    await ledgerType.click();
    await page.getByRole("option", { name: "Todos los tipos", exact: true }).click();
    await expect(cabosIncome).toBeVisible();
    await expect(cabosCost).toHaveCount(0);
    await ledgerInvoice.clear();
    await ledgerCategory.click();
    await page.getByRole("option", { name: "GASTOS HISTÓRICOS", exact: true }).click();
    await expect(historicCost).toBeVisible();
    await expect(cabosIncome).toHaveCount(0);
    await ledgerCategory.click();
    await page.getByRole("option", { name: "Todas las categorías", exact: true }).click();
    await expect(cabosIncome).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(ledger).toHaveCount(0);
    await expect(tools).toBeFocused();
    await location.click();
    await page.getByRole("option", { name: "Ciudad de México", exact: true }).click();
    await expect(location).toHaveText("Ciudad de México");
    await openLedger(page);
    await expect(ledger.getByText("Movimiento CDMX de prueba", { exact: true })).toBeVisible();
    await expect(ledger.getByText("Movimiento Cabos de prueba", { exact: true })).toHaveCount(0);
    await ledger.getByRole("button", { name: "Cerrar", exact: true }).click();
    await expect(tools).toBeFocused();
    await page.getByRole("button", { name: "Cargar movimientos", exact: true }).click();
    const upload = page.getByRole("dialog", { name: "Cargar movimientos OGC", exact: true });
    await expect(upload).toBeVisible();
    if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/p19-upload-${width}.png`, animations: "disabled" });
    await page.keyboard.press("Escape");
    await expect(upload).toHaveCount(0);
    assert.equal(await page.evaluate(() => window.indirectosMutation), undefined);
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log("P&L UI passed: report navigation/loading, financial regression, tools menu, keyboard/focus, immediate settings, reset, location-scoped ledger filters and original upload, mobile and desktop. Synthetic fixtures only; no mutations.");
} finally {
  await browser?.close();
  await new Promise((resolve, reject) => server.httpServer.close(error => error ? reject(error) : resolve()));
}
