import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { build, preview } from "vite";
import { chromium, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../", import.meta.url));
const folder = process.env.OGC_AUDIT_OUTPUT || `${root}/node_modules/.cache/platform-responsive`;
const verify = process.env.OGC_AUDIT_VERIFY === "1";
const accessOnly = process.env.OGC_AUDIT_ACCESS === "1";
const [stage, routePattern = ".*"] = process.argv.slice(2);
if (!stage || !/^[a-z0-9-]+$/.test(stage)) throw new Error("Indica una etapa apta para un nombre de archivo");

const outDir = `${root}/node_modules/.cache/platform-responsive-build`;
const configFile = `${root}/e2e/platform-responsive/vite.config.mjs`;
await mkdir(`${folder}/${stage}`, { recursive: true });
const source = await readFile(`${root}/src/main.tsx`, "utf8");
const parameters = { proyectoId: "project", salesProyectoId: "sale", planoId: "plan", rfiId: "rfi", id: "part", contratoId: "contract" };
const paths = [...source.matchAll(/<Route\s+(?:path="([^"]+)"|(index)\s)/g)].map(([, path]) => {
  const route = path || "/";
  const url = route.replace(/\/\*$/, "").replace(/:(\w+)/g, (_, key) => {
    if (!Object.hasOwn(parameters, key)) throw new Error(`Falta un parámetro ficticio para ${key}`);
    return parameters[key];
  });
  const label = url.slice(1).replaceAll("/", "-") || "inicio";
  return { route, url: url.replace(/\/planos\/plan$/, "/planos/plan0000000000000001").replace(/\/rfis\/rfi(\/|$)/, "/rfis/rfi00000000000000001$1"), label };
});
paths.push(
  { route: "/requisiciones/seguimiento", url: "/requisiciones/seguimiento", label: "requisiciones-seguimiento" },
  { route: "/accept-invitation/*", url: "/accept-invitation?__clerk_ticket=fixture", label: "invitacion-formulario" },
  { route: "/", url: "/?auditRole=almacenista", label: "inicio-almacenista" },
  { route: "/proyecto/:proyectoId/control", url: "/proyecto/project/control?auditRole=viewer&auditDenied", label: "control-acceso-denegado" },
  { route: "/proyecto/:proyectoId/rfis/:rfiId/editar", url: "/proyecto/project/rfis/rfi00000000000000001/editar?state=draft", label: "rfi-editar-borrador" },
  { route: "/dashboard", url: "/dashboard?auditDashboardData", label: "dashboard-con-datos" },
  { route: "/proyecto/:proyectoId/contratos/:contratoId", url: "/proyecto/project/contratos/contract?auditRole=contratista", label: "contrato-contratista" },
  { route: "/proyecto/:proyectoId/control", url: "/proyecto/project/control?auditFailure=taskNotifications", label: "control-notificaciones-fallidas" },
  { route: "/requisiciones/seguimiento", url: "/requisiciones/seguimiento?auditFailure=trackingSummary", label: "seguimiento-resumen-fallido" },
  { route: "/proyectos", url: "/proyectos?auditFailure=assistant", label: "proyectos-asistente-fallido" },
);

await build({ configFile, configLoader: "runner", build: { outDir, emptyOutDir: true }, logLevel: "error" });
const server = await preview({ configFile, configLoader: "runner", build: { outDir }, preview: { host: "127.0.0.1", port: 5296, strictPort: true } });
const origin = "http://127.0.0.1:5296";
let browser;
const reports = [];
const panels = [];
const viewport = (width) => ({ width, height: width === 320 ? 568 : width === 390 ? 844 : 900 });
const shots = new Set([320, 1024, 1440]);
const tabRoutes = new Set(["proyecto-project-reportes", "proyecto-project-requisiciones", "proyecto-project-autorizaciones"]);

async function measure(page) {
  return page.evaluate(() => {
    const main = document.querySelector("[data-dashboard-scroll]");
    const modal = document.querySelector('[role="dialog"][data-state="open"]');
    const surface = modal || main || document.documentElement;
    const bounds = surface.getBoundingClientRect();
    const beyond = [...surface.querySelectorAll("h1,h2,button,a,input,select")].filter((element) => {
      const box = element.getBoundingClientRect();
      if (!box.width || (box.left >= bounds.left - 2 && box.right <= bounds.right + 2)) return false;
      // Ignore content in purpose-built local scrollers, such as financial matrices.
      for (let ancestor = element.parentElement; ancestor && ancestor !== surface; ancestor = ancestor.parentElement) {
        if (["auto", "scroll", "hidden", "clip"].includes(getComputedStyle(ancestor).overflowX)) return false;
      }
      return true;
    }).slice(0, 12).map(element => element.getAttribute("aria-label") || element.textContent.trim() || element.getAttribute("placeholder"));
    return {
      viewport: innerWidth, documentWidth: document.documentElement.scrollWidth,
      mainWidth: main?.clientWidth, mainScrollWidth: main?.scrollWidth,
      modalWidth: modal?.clientWidth, modalScrollWidth: modal?.scrollWidth,
      clippedControls: beyond,
    };
  });
}

async function snapshot(page, label, width) {
  if (!accessOnly && shots.has(width)) await page.screenshot({ path: `${folder}/${stage}/${label}-${width}.png`, animations: "disabled", timeout: 5000 });
}

async function reportTabs(page) {
  return page.getByRole("tablist").evaluate(element => {
    const list = element.getBoundingClientRect();
    return [...element.querySelectorAll("[role=tab]")].map(tab => {
      const bounds = tab.getBoundingClientRect();
      return { label: tab.textContent, inside: bounds.left >= list.left - 1 && bounds.right <= list.right + 1 };
    });
  });
}

function assertFits(label, row) {
  assert(row.documentWidth <= row.viewport + 2, `${label} a ${row.viewport}px desborda el documento`);
  assert(!row.mainWidth || row.mainScrollWidth <= row.mainWidth + 2, `${label} a ${row.viewport}px desborda el área principal`);
  assert(!row.modalWidth || row.modalScrollWidth <= row.modalWidth + 2, `${label} a ${row.viewport}px desborda el panel`);
  assert.deepEqual(row.clippedControls, [], `${label} a ${row.viewport}px tiene controles fuera de su contenedor`);
}

try {
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const selected = new RegExp(routePattern);
  for (const path of paths.filter(path => selected.test(path.label))) {
    const page = await browser.newPage({ viewport: viewport(320), serviceWorkers: "block", hasTouch: true });
    const errors = new Set();
    const external = new Set();
    page.on("pageerror", error => errors.add(error.message));
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin === origin || ["data:", "blob:"].includes(url.protocol)) return route.continue();
      external.add(url.origin);
      return route.abort();
    });
    const widths = [];
    const states = [];
    try {
      await page.goto(origin + path.url, { waitUntil: "networkidle" });
      for (const width of accessOnly ? [390, 1440] : [320, 390, 768, 1024, 1440]) {
        await page.setViewportSize(viewport(width));
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        widths.push({
          ...(await measure(page)),
          ...(!accessOnly && tabRoutes.has(path.label) ? { tabs: await reportTabs(page) } : {}),
        });
        await snapshot(page, path.label, width);
      }
      if (!accessOnly && path.label === "admin") {
        await page.getByRole("combobox").first().click();
        await page.getByRole("option", { name: "Edificio Alameda · obra de prueba" }).click();
        for (const width of [320, 1024, 1440]) {
          await page.setViewportSize(viewport(width));
          const actions = page.getByRole("button", { name: "Cargar Datos", exact: true }).locator("..");
          await actions.scrollIntoViewIfNeeded();
          states.push({ label: "admin-acciones", ...(await measure(page)) });
          await snapshot(page, "admin-acciones", width);
          if (verify) {
            await expect(page.getByRole("button", { name: "Cargar Datos", exact: true })).toBeEnabled();
            await expect(page.getByRole("button", { name: "Eliminar", exact: true })).toBeEnabled();
          }
        }
      }
      if (!accessOnly && path.label === "upload") {
        const file = {
          name: "CONTROL_SEMANAL_2026_EDIFICIO_ALAMEDA_INSTALACIONES_HIDRAULICAS_REVISION_DE_CIERRE.xlsx",
          mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          buffer: Buffer.from("archivo ficticio, sin carga"),
        };
        if (verify) {
          const chooser = page.waitForEvent("filechooser", { timeout: 5000 });
          await page.getByRole("button", { name: "Explorar Archivos" }).press("Enter");
          await (await chooser).setFiles(file);
        } else {
          await page.locator('input[type="file"]').setInputFiles(file);
        }
        for (const width of [320, 1024, 1440]) {
          await page.setViewportSize(viewport(width));
          states.push({ label: "upload-archivo-seleccionado", ...(await measure(page)) });
          await snapshot(page, "upload-archivo-seleccionado", width);
        }
        await page.getByRole("button", { name: "Cancelar", exact: true }).click();
        if (verify) await expect(page.getByRole("button", { name: "Explorar Archivos" })).toBeVisible();
      }
      if (verify && path.label === "proyecto-project-reportes") {
        await page.setViewportSize(viewport(320));
        await page.getByRole("tab", { name: "Historial" }).press("Enter");
        await expect(page.getByRole("tab", { name: "Historial" })).toHaveAttribute("aria-selected", "true");
        await expect(page).toHaveURL(/tab=historial/);
        await page.getByRole("tab", { name: "Programaciones" }).click();
        await expect(page.getByRole("tab", { name: "Programaciones" })).toHaveAttribute("aria-selected", "true");
        await page.getByRole("tab", { name: "Generar ahora" }).click();
        await expect(page.getByText("Periodo y contenido", { exact: true })).toBeVisible();
      }
      if (verify && tabRoutes.has(path.label)) {
        assert(widths.every(row => row.tabs.length >= 3 && row.tabs.every(tab => tab.inside)), "Todas las pestañas deben verse sin deslizar");
        if (path.label !== "proyecto-project-reportes") {
          await page.setViewportSize(viewport(320));
          const target = path.label === "proyecto-project-autorizaciones" ? /^IMSS y SIROC/ : /^Recibidas/;
          const tab = page.getByRole("tab", { name: target });
          await tab.click();
          await expect(tab).toHaveAttribute("aria-selected", "true");
          states.push({ label: "ultima-pestana", ...(await measure(page)) });
        }
      }
      if (verify && path.label === "proyecto-project-planos") {
        await page.setViewportSize(viewport(320));
        const views = page.getByRole("navigation", { name: "Vistas de la biblioteca de planos" });
        assert(await views.evaluate(element => element.scrollWidth === element.clientWidth));
        const reviewed = views.getByRole("button", { name: /^Planos revisados/ });
        await reviewed.click();
        await expect(reviewed).toHaveAttribute("aria-pressed", "true");
      }
      if (verify && path.label === "proyecto-project-planos-plan") {
        await page.setViewportSize(viewport(320));
        await page.getByRole("button", { name: "Anotaciones y comentarios", exact: true }).click();
        const panel = page.getByRole("dialog");
        const list = panel.getByRole("tablist", { name: "Revisión del plano" });
        const comments = list.getByRole("tab", { name: /^Comentarios/ });
        await comments.click();
        await expect(comments).toHaveAttribute("aria-selected", "true");
        assert(await list.evaluate(element => element.scrollWidth === element.clientWidth));
        states.push({ label: "comentarios-de-plano", ...(await measure(page)) });
        await snapshot(page, "comentarios-de-plano", 320);
        await page.keyboard.press("Escape");
        await expect(panel).toBeHidden();
      }
      if (verify && ["sales-documentos", "proyecto-project-documentos"].includes(path.label)) {
        await page.setViewportSize(viewport(320));
        const row = page.locator("tr").filter({ hasText: "Anexo-contrato-cimentacion-con-revision-larga-2026.pdf" });
        assert(await row.evaluate(element => element.getBoundingClientRect().width >= element.closest("table").clientWidth - 2));
        await row.scrollIntoViewIfNeeded();
        await snapshot(page, `${path.label}-archivo`, 320);
      }
      if (verify && path.label === "dashboard") {
        await expect(page.getByText("No hay materiales registrados en esta familia.")).toBeVisible();
      }
      if (verify && path.label === "dashboard-con-datos") {
        const materials = page.getByRole("list", { name: "Materiales con mayor valor total" });
        await expect(materials).toBeHidden();
        await page.setViewportSize(viewport(320));
        await expect(materials.getByRole("listitem")).toHaveCount(3);
        await materials.scrollIntoViewIfNeeded();
        await snapshot(page, "dashboard-materiales", 320);
        const projects = page.getByRole("combobox", { name: "Proyecto", exact: true });
        await projects.click();
        await page.getByRole("option", { name: /^Edificio Mirador/ }).click();
        await expect(projects).toContainText("Edificio Mirador");
        const params = await page.evaluate(() => window.platformResponsiveFixture.queryArgs.get("transacciones:getByProyectoWithDetails"));
        assert(Object.values(params).includes("other"), "Los movimientos deben consultar el proyecto seleccionado");
        await page.getByRole("combobox", { name: "Familia de materiales" }).click();
        await page.getByRole("option", { name: "AGREGADOS", exact: true }).click();
        await expect(page.getByText("No hay materiales registrados en esta familia.")).toBeVisible();
      }
      if (verify && path.label === "proyecto-project-rfis") {
        const status = page.getByText("Abierto", { exact: true });
        const row = page.getByRole("button", { name: /RFI-027/ });
        const [badge, record] = await Promise.all([status.boundingBox(), row.boundingBox()]);
        assert(badge.x >= record.x && badge.x + badge.width <= record.x + record.width, "El estado del RFI debe verse entero");
        await page.setViewportSize(viewport(320));
        const views = page.getByRole("navigation", { name: "Vistas del registro RFI" });
        assert(await views.evaluate(element => element.scrollWidth === element.clientWidth), "Los filtros de RFI deben verse sin deslizar");
        await views.getByRole("button", { name: /^Cerradas/ }).click();
        await expect(page.getByText("No hay RFIs con los filtros actuales.")).toBeVisible();
        await views.getByRole("button", { name: /^Total/ }).click();
        await row.click();
        await expect(page.getByRole("dialog", { name: "Detalle de RFI" })).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog", { name: "Detalle de RFI" })).toBeHidden();
      }
      if (!accessOnly && path.label === "proyectos") {
        for (const [label, trigger] of [
          ["menu", "Toggle Sidebar"],
          ["asistente", "Abrir asistente de proyectos"],
          ["menciones", "Notificaciones"],
          ["nuevo-proyecto", "Nuevo proyecto"],
        ]) {
          for (const width of [320, 1024, 1440]) {
            if (label === "menu" && width >= 1024) continue;
            try {
              await page.setViewportSize(viewport(width));
              await page.goto(origin + path.url, { waitUntil: "networkidle" });
              const button = page.getByRole("button", { name: label === "menu" ? /Toggle Sidebar|Menú de navegación/ : trigger, exact: label !== "menu" });
              const dialog = page.getByRole("dialog");
              await button.click({ timeout: 5000 });
              await dialog.waitFor({ state: "visible", timeout: 5000 });
              await snapshot(page, label, width);
              const close = dialog.getByRole("button", { name: /^(Cerrar|Cerrar menú)$/ });
              const closeVisible = await close.isVisible();
              const layout = await measure(page);
              if (verify) {
                assertFits(label, layout);
                if (label === "asistente" && width === 320) {
                  const actions = dialog.getByRole("button", { name: "Nuevo chat", exact: true });
                  const [actionBox, closeBox] = await Promise.all([actions.boundingBox(), close.boundingBox()]);
                  assert(actionBox.y >= closeBox.y + closeBox.height || closeBox.x >= actionBox.x + actionBox.width);
                  await expect(dialog.getByRole("heading", { name: "¿Qué quieres revisar?" })).toBeInViewport();
                }
              }
              if (closeVisible) await close.click({ timeout: 5000 });
              else if (label === "menu") await page.mouse.click(width - 2, 180);
              else await page.keyboard.press("Escape");
              await dialog.waitFor({ state: "hidden", timeout: 5000 });
              const focusRestored = await button.evaluate(element => document.activeElement === element);
              panels.push({ label, ...layout, closeVisible, focusRestored });
              if (verify) {
                assert(closeVisible && focusRestored, `${label} debe permitir cerrar y recuperar el foco`);
                if (label === "menu") {
                  await button.press("Enter");
                  await expect(dialog).toBeVisible();
                  await dialog.getByRole("button", { name: "Cerrar menú" }).press("Escape");
                  await expect(dialog).toBeHidden();
                  await expect(button).toBeFocused();
                }
              }
            } catch (error) {
              errors.add(`${label}/${width}: ${error.message}`);
            }
          }
        }
      }
      if (accessOnly) {
        if (path.label === "proyectos-asistente-fallido") {
          await page.getByRole("button", { name: "Abrir asistente de proyectos", exact: true }).click();
          const alert = page.getByRole("alertdialog");
          await expect(alert).toBeVisible();
          await alert.getByRole("button", { name: "Cerrar", exact: true }).last().click();
          await expect(alert).toHaveCount(0);
          await expect(page.getByRole("heading", { name: "Proyectos", exact: true })).toBeVisible();
        }
        await expect(page.getByText("No se pudo mostrar esta vista", { exact: true })).toHaveCount(0);
        if (path.label === "control-notificaciones-fallidas") await expect(page.getByRole("heading", { name: /Edificio Alameda/ }).first()).toBeVisible();
        if (path.label === "seguimiento-resumen-fallido") await expect(page.getByText("No se pudo calcular el resumen. Ajusta los filtros para intentarlo de nuevo.")).toBeVisible();
        if (path.label === "contrato-contratista") await expect(page.getByRole("link", { name: /Requisiciones/ }).first()).toBeVisible();
        if (path.label === "inicio-almacenista") await expect(page.getByRole("link", { name: "Tareas", exact: true })).toHaveCount(0);
      }
    } catch (error) {
      errors.add(error.message);
    }
    const state = await page.evaluate(() => {
      const surface = document.querySelector("[data-dashboard-scroll] > div:last-child") || document.querySelector("#root");
      const fixture = window.platformResponsiveFixture;
      return {
        headings: [...surface.querySelectorAll("h1,h2")].slice(0, 8).map(element => element.textContent.trim()),
        text: surface.innerText.replace(/\s+/g, " ").trim().slice(0, 240),
        missingQueries: [...(fixture?.missing || [])].sort(),
        attemptedWrites: [...(fixture?.attemptedWrites || [])].sort(),
      };
    });
    reports.push({ ...path, actualPath: new URL(page.url()).pathname, ...state, widths, states, errors: [...errors], external: [...external] });
    console.log(`${path.label}  ${errors.size ? [...errors][0].split("\n")[0] : state.headings[0] || state.text || "vacío"}`);
    await page.close();
  }
  await writeFile(`${folder}/${stage}.json`, JSON.stringify({ routes: reports, panels }, null, 2) + "\n");
  if (verify || accessOnly) {
    for (const report of reports) {
      assert.deepEqual(report.errors, [], report.label);
      assert.deepEqual(report.attemptedWrites, [], report.label);
      assert.deepEqual(report.missingQueries, [], report.label);
      if (accessOnly) {
        assert(report.text && report.widths.length === 2, `${report.label} debe mostrar contenido en ambos anchos`);
      } else if (!["legal", "aviso-de-privacidad"].includes(report.label)) {
        assert(report.text && report.widths.length === 5, `${report.label} debe renderizar los cinco anchos`);
      }
      if (!accessOnly) for (const row of [...report.widths, ...report.states]) assertFits(report.label, row);
    }
  }
} finally {
  await browser?.close();
  await new Promise(resolve => server.httpServer.close(resolve));
}
