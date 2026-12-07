import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build, preview } from "vite";
import { chromium, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../", import.meta.url));
const [stage = "verificado"] = process.argv.slice(2);
if (!/^[a-z0-9-]+$/.test(stage)) throw new Error("Usa un nombre de etapa con letras, números o guiones.");
const verify = stage !== "antes";
const folder = `${process.env.OGC_INTERACTION_OUTPUT || `${root}/node_modules/.cache/responsive-interactions`}/${stage}`;
const outDir = `${root}/node_modules/.cache/responsive-interactions-build`;
const configFile = `${root}/e2e/platform-responsive/vite.config.mjs`;
const origin = "http://127.0.0.1:5293";
const widths = [{ width: 320, height: 280 }, { width: 667, height: 256 }, { width: 1440, height: 900 }];
const report = [];
const errors = [];

await mkdir(folder, { recursive: true });
await build({ configFile, configLoader: "runner", build: { outDir, emptyOutDir: true }, logLevel: "error" });
const server = await preview({ configFile, configLoader: "runner", build: { outDir }, preview: { host: "127.0.0.1", port: 5293, strictPort: true } });
let browser;

async function open(path, viewport) {
  const page = await browser.newPage({ viewport, hasTouch: viewport.width < 900, timezoneId: "America/Mexico_City", serviceWorkers: "block" });
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    return url.origin === origin || ["data:", "blob:"].includes(url.protocol) ? route.continue() : route.abort();
  });
  await page.clock.setFixedTime(new Date("2026-11-28T18:00:00Z"));
  await page.goto(origin + path, { waitUntil: "networkidle" });
  return page;
}

const frame = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const photo = (page, label, width) => page.screenshot({ path: `${folder}/${label}-${width}.png`, animations: "disabled" });

async function calendar(path, field, name, viewport) {
  const page = await open(path, viewport);
  try {
    const trigger = page.locator(field);
    await trigger.press("Enter");
    const calendar = page.locator('[data-slot="calendar"]');
    await expect(calendar).toBeVisible();
    await frame(page);
    const panel = calendar.locator("xpath=ancestor::*[@role='menu' or @role='dialog'][1]");
    const result = await panel.evaluate(element => {
      const focused = document.activeElement;
      const { x, y, width, height } = element.getBoundingClientRect();
      return {
        inside: x >= -1 && y >= -1 && x + width <= innerWidth + 1 && y + height <= innerHeight + 1,
        rows: element.querySelectorAll('[role="grid"] tbody tr').length,
        popupHeight: Math.round(height),
        contentHeight: element.scrollHeight,
        keyboardStartsOnDay: Boolean(focused?.matches("button[data-day]")),
      };
    });
    await photo(page, name, viewport.width);
    if (verify) {
      assert(result.inside, `${name} fuera de la ventana`);
      assert(result.keyboardStartsOnDay, `${name} debe abrir con el foco en el día activo`);
      if (viewport.height < 300) await expect(panel.getByRole("button", { name: "Cerrar" })).toBeInViewport();
      const initialDay = await page.evaluate(() => document.activeElement?.getAttribute("data-day"));
      await page.keyboard.press("ArrowRight");
      await expect.poll(() => panel.evaluate((element, previous) =>
        element.contains(document.activeElement) && document.activeElement?.matches("button[data-day]") &&
        document.activeElement.getAttribute("data-day") !== previous, initialDay)).toBe(true);
    }
    const day = calendar.locator('td[data-day="2026-11-16"] button');
    if (verify) await day.press("Enter");
    else await day.click();
    result.closesAfterSelection = await calendar.waitFor({ state: "hidden", timeout: 750 }).then(() => true, () => false);
    result.labelAfterSelection = await trigger.innerText();
    result.focusRestored = await trigger.evaluate(element => document.activeElement === element);
    if (verify) {
      assert(result.closesAfterSelection && result.focusRestored);
      assert.match(result.labelAfterSelection, /16/);
    }
    report.push({ name, ...viewport, ...result });
  } finally {
    await page.close();
  }
}

async function plan() {
  const viewport = { width: 320, height: 420 };
  const page = await open("/proyecto/project/planos/plan", viewport);
  try {
    const trigger = page.getByRole("button", { name: "Anotaciones y comentarios", exact: true });
    const panel = page.getByRole("dialog", { name: "Anotaciones y comentarios", exact: true });
    await trigger.press("Enter");
    await expect(panel).toBeVisible();
    await panel.getByRole("tab", { name: /^Comentarios/ }).click();
    await panel.locator("textarea").fill("Borrador de obra conservado al girar la pantalla");
    await photo(page, "planos-comentarios", viewport.width);
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    const focusRestored = await trigger.evaluate(element => document.activeElement === element);
    await trigger.press("Enter");
    await expect(panel).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 900 });
    const desktopDraft = page.locator("aside textarea");
    await expect(desktopDraft).toHaveValue("Borrador de obra conservado al girar la pantalla");
    await page.setViewportSize(viewport);
    await frame(page);
    const reopenedAfterRotation = await panel.isVisible();
    if (!reopenedAfterRotation) await trigger.scrollIntoViewIfNeeded();
    await photo(page, "planos-tras-rotacion", viewport.width);
    if (verify) {
      assert(focusRestored && !reopenedAfterRotation);
      await expect(trigger).toBeVisible();
      await trigger.press("Enter");
      await expect(panel.locator("textarea")).toHaveValue("Borrador de obra conservado al girar la pantalla");
    }
    report.push({ name: "planos-comentarios", ...viewport, focusRestored, reopenedAfterRotation });
  } finally {
    await page.close();
  }
}

async function gallery(viewport) {
  const page = await open("/proyecto/project/bitacora?auditPhotos", viewport);
  try {
    await page.getByRole("button", { name: /^Expandir reporte/ }).first().click();
    await page.locator('button[title="Abrir en la galería"]').first().click();
    const panel = page.getByRole("dialog");
    await expect(panel).toBeVisible();
    const image = panel.getByRole("img", { name: /^Evidencia 1/ });
    await expect.poll(() => image.evaluate(element => element.complete && element.naturalWidth > 0)).toBe(true);
    await frame(page);
    const result = await image.evaluate(element => {
      const rect = element.getBoundingClientRect();
      return { imageHeight: Math.round(rect.height), imageWidth: Math.round(rect.width) };
    });
    await photo(page, "bitacora-galeria", viewport.width);
    if (verify) {
      assert(result.imageHeight >= (viewport.height < 300 ? 105 : 350), "La foto necesita un área de visualización útil");
      const caption = panel.getByRole("region", { name: "Descripción de la fotografía" });
      if (viewport.height < 300) {
        await caption.press("End");
        await expect.poll(() => caption.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
      }
      await panel.getByRole("button", { name: "Fotografía siguiente", exact: true }).click();
      await expect(panel.getByRole("img", { name: /^Evidencia 2/ })).toBeVisible();
      await expect.poll(() => caption.evaluate(element => element.scrollTop)).toBeLessThanOrEqual(1);
      await page.keyboard.press("ArrowRight");
      await expect(panel.getByRole("img", { name: /^Evidencia 3/ })).toBeVisible();
      await panel.getByRole("button", { name: "Cerrar galería" }).click();
      await expect(panel).toBeHidden();
    }
    report.push({ name: "bitacora-galeria", ...viewport, ...result });
  } finally {
    await page.close();
  }
}

async function requisitionPayment() {
  const viewport = { width: 320, height: 280 };
  const page = await open("/proyecto/project/requisiciones", viewport);
  try {
    const approved = page.getByRole("tab", { name: /^Aprobadas/ });
    await approved.click();
    const card = page.locator('[data-requisicion-id="approved"]');
    await card.getByRole("button", { name: /^Acciones de requisición de/ }).click();
    await page.getByRole("menuitem", { name: "Registrar pago", exact: true }).click();
    const panel = page.getByRole("dialog", { name: "Cambiar a Pagada", exact: true });
    await expect(panel).toBeVisible();
    await panel.getByLabel("Comentario opcional", { exact: true }).fill("Validación responsive sin registrar un pago.");
    const cancel = panel.getByRole("button", { name: "Cancelar", exact: true });
    await cancel.scrollIntoViewIfNeeded();
    const box = await panel.evaluate(element => ({
      width: element.clientWidth, scrollWidth: element.scrollWidth,
      top: element.getBoundingClientRect().top, bottom: element.getBoundingClientRect().bottom,
    }));
    if (verify) {
      assert(box.scrollWidth <= box.width + 1 && box.top >= -1 && box.bottom <= viewport.height + 1);
      await expect(cancel).toBeInViewport();
      await expect(panel.getByRole("button", { name: "Guardar cambio", exact: true })).toBeInViewport();
    }
    await photo(page, "requisicion-pago", viewport.width);
    await cancel.press("Enter");
    await expect(panel).toBeHidden();
    await expect(approved).toHaveAttribute("aria-selected", "true");
    const mutations = await page.evaluate(() => [...window.platformResponsiveFixture.attemptedWrites]);
    assert.deepEqual(mutations, []);
    report.push({ name: "requisicion-pago", ...viewport, ...box, mutations });
  } finally {
    await page.close();
  }
}

try {
  browser = await chromium.launch({ channel: "chrome", headless: true });
  for (const viewport of widths) {
    await calendar("/proyecto/project/reportes", "#report-period-start", "reportes-fecha", viewport);
    await calendar("/proyecto/project/rfis/nueva", "#due-date", "rfi-fecha", viewport);
    await gallery(viewport);
  }
  await plan();
  await requisitionPayment();
  assert.deepEqual(errors, []);
} finally {
  await writeFile(`${folder}/mediciones.json`, JSON.stringify({ report, errors }, null, 2) + "\n");
  await browser?.close();
  await new Promise(resolve => server.httpServer.close(resolve));
}
console.log(`${report.length} interacciones revisadas en ${stage}`);
