import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import { chromium } from "@playwright/test";

const root = fileURLToPath(new URL("../", import.meta.url));
const outputDir = `${root}/output/documents-evidence`;

const server = await createServer({
  configFile: false,
  root,
  cacheDir: `${root}/node_modules/.vite-documents-evidence`,
  optimizeDeps: {
    entries: ["e2e/documents-evidence/preview.html"],
    include: ["radix-ui", "pdfjs-dist", "jspdf"],
  },
  plugins: [react()],
  resolve: {
    alias: {
      "@": `${root}/src`,
      "convex/react": `${root}/e2e/documents-evidence/convex-stub.ts`,
    },
  },
  server: { host: "127.0.0.1", port: 4198, strictPort: true },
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
      `http://127.0.0.1:4198/e2e/documents-evidence/preview.html?view=${view}`,
    );
    await page.waitForLoadState("networkidle");
    return { context, page, errors };
  };

  // 1. Sales project document manager with folder sidebar, breadcrumbs, table & pagination
  {
    const { context, page, errors } = await openView("sales-manager");
    await page.getByText("Contrato_Compraventa_Depto402.pdf").waitFor();
    await page.waitForTimeout(250);
    await page.screenshot({
      path: `${outputDir}/01-gestor-documentos-ventas.png`,
      animations: "disabled",
    });
    assert.deepEqual(errors, []);
    await context.close();
  }

  // 2. Integrated in-app PDF/Image viewer opened from Sales document row
  {
    const { context, page, errors } = await openView("viewer");
    await page.getByRole("button", { name: "Ver Contrato_Compraventa_Depto402.pdf" }).click();
    await page.getByRole("dialog").waitFor();
    await page.locator('canvas[aria-label*="Contrato_Compraventa_Depto402"]').waitFor();
    await page.waitForTimeout(600);
    await page.screenshot({
      path: `${outputDir}/02-visor-integrado-pdf.png`,
      animations: "disabled",
    });
    assert.deepEqual(errors, []);
    await context.close();
  }

  // 3. Document replacement & version history dialog
  {
    const { context, page, errors } = await openView("doc-history");
    await page.getByText("Contrato_Compraventa_Depto402_v2.pdf").waitFor();
    await page.waitForTimeout(200);
    await page.screenshot({
      path: `${outputDir}/03-historial-reemplazo-documentos.png`,
      animations: "disabled",
    });
    assert.deepEqual(errors, []);
    await context.close();
  }

  // 4. Planos revision history & replacement dialog
  {
    const { context, page, errors } = await openView("plan-revisions");
    await page.getByText("A-101_Planta_Baja_RevB.pdf").waitFor();
    await page.waitForTimeout(200);
    await page.screenshot({
      path: `${outputDir}/04-revisiones-planos.png`,
      animations: "disabled",
    });
    assert.deepEqual(errors, []);
    await context.close();
  }

  // 5. Unified upload modal with destination folder & queued files
  {
    const { context, page, errors } = await openView("upload-modal");
    await page.getByText("Escritura_Depto402.pdf").waitFor();
    await page.waitForTimeout(200);
    await page.screenshot({
      path: `${outputDir}/05-subida-documentos-validacion.png`,
      animations: "disabled",
    });
    assert.deepEqual(errors, []);
    await context.close();
  }

  console.log("Captured 5 evidence screenshots in output/documents-evidence");
} finally {
  if (browser) await browser.close();
  await server.close();
}
