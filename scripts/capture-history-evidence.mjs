import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import { chromium } from "@playwright/test";

const root = fileURLToPath(new URL("../", import.meta.url));
const outputDir = `${root}/output/history-evidence`;

const server = await createServer({
  configFile: false,
  root,
  cacheDir: `${root}/node_modules/.vite-history-evidence`,
  optimizeDeps: {
    entries: ["e2e/history-evidence/preview.html"],
    include: ["radix-ui", "jspdf"],
  },
  plugins: [react()],
  resolve: {
    alias: {
      "@": `${root}/src`,
      "convex/react": `${root}/e2e/history-evidence/convex-stub.ts`,
    },
  },
  server: { host: "127.0.0.1", port: 4199, strictPort: true },
});

await server.listen();

let browser;
try {
  await mkdir(outputDir, { recursive: true });
  browser = await chromium.launch({ channel: "chrome", headless: true });

  const openView = async (view) => {
    const context = await browser.newContext({
      viewport: { width: 1360, height: 860 },
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(
      `http://127.0.0.1:4199/e2e/history-evidence/preview.html?view=${view}`,
    );
    await page.waitForLoadState("networkidle");
    return { context, page, errors };
  };

  // 1. Project-level aggregated audit sheet with EntityHistoryTimeline & filters
  {
    const { context, page, errors } = await openView("project-audit");
    await page.getByText("Estructura › Acero › Varilla 3/8").waitFor();
    await page.waitForTimeout(250);
    await page.screenshot({
      path: `${outputDir}/01-auditoria-consolidada-proyecto.png`,
      animations: "disabled",
    });
    assert.deepEqual(errors, []);
    await context.close();
  }

  // 2. OGC movement audit sheet with readable before/after diffs
  {
    const { context, page, errors } = await openView("ogc-audit");
    await page.getByText("Auditoría del movimiento OGC").waitFor();
    await page.getByText("BBVA-NOV-8812").waitFor();
    await page.waitForTimeout(250);
    await page.screenshot({
      path: `${outputDir}/02-auditoria-movimiento-ogc.png`,
      animations: "disabled",
    });
    assert.deepEqual(errors, []);
    await context.close();
  }

  // 3. Partida entity change history dialog
  {
    const { context, page, errors } = await openView("partida-history");
    await page.getByText("Historial · Varilla 3/8").waitFor();
    await page.getByText("$545,000.00").waitFor();
    await page.waitForTimeout(250);
    await page.screenshot({
      path: `${outputDir}/03-historial-cambios-partida.png`,
      animations: "disabled",
    });
    assert.deepEqual(errors, []);
    await context.close();
  }

  // 4. Planos unified history dialog switched to Cambios y anotaciones tab
  {
    const { context, page, errors } = await openView("plan-tabs");
    await page.getByRole("tab", { name: "Cambios y anotaciones" }).click();
    await page.getByText("Verificar cota de eje C-4 en vestíbulo principal").waitFor();
    await page.waitForTimeout(250);
    await page.screenshot({
      path: `${outputDir}/04-planos-revisiones-y-cambios.png`,
      animations: "disabled",
    });
    assert.deepEqual(errors, []);
    await context.close();
  }

  // 5. OGC invoice evidence dialog with preserved previous versions
  {
    const { context, page, errors } = await openView("ogc-invoice-versions");
    await page.getByText("Versiones anteriores del comprobante").waitFor();
    await page.getByText("Factura_Honorarios_v1.pdf").waitFor();
    await page.waitForTimeout(250);
    await page.screenshot({
      path: `${outputDir}/05-comprobante-ogc-versiones.png`,
      animations: "disabled",
    });
    assert.deepEqual(errors, []);
    await context.close();
  }

  console.log("Captured 5 history evidence screenshots in output/history-evidence");
} finally {
  if (browser) await browser.close();
  await server.close();
}
