import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import { chromium } from "@playwright/test";

const root = fileURLToPath(new URL("../", import.meta.url));
const outputDir = `${root}/output/comments-unification-evidence`;

const server = await createServer({
  configFile: false,
  root,
  cacheDir: `${root}/node_modules/.vite-comments-unification-evidence`,
  optimizeDeps: {
    entries: ["e2e/comments-unification-evidence/preview.html"],
    include: ["radix-ui"],
  },
  plugins: [react()],
  resolve: {
    alias: {
      "@": `${root}/src`,
      "convex/react": `${root}/e2e/mentions-evidence/convex-stub.ts`,
    },
  },
  server: {
    host: "127.0.0.1",
    port: 4198,
    strictPort: true,
    hmr: false,
    watch: { ignored: ["**/*"] },
  },
});

await server.listen();

let browser;
try {
  await mkdir(outputDir, { recursive: true });
  browser = await chromium.launch({ channel: "chrome", headless: true });

  const openView = async (view) => {
    const context = await browser.newContext({
      viewport: { width: 1360, height: 900 },
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(
      `http://127.0.0.1:4198/e2e/comments-unification-evidence/preview.html?view=${view}`,
    );
    await page.waitForLoadState("networkidle");
    return { context, page, errors };
  };

  // 1. Planos: in-place edit comparing original vs proposed text + @mentions + 5000 limit
  {
    const { context, page, errors } = await openView("planos");
    await page
      .getByRole("button", { name: "Editar comentario de Ana López", exact: true })
      .click();
    const box = page.getByRole("textbox", {
      name: "Texto propuesto",
      exact: true,
    });
    await box.fill(
      "Validar cruce de ducto en eje C-4 con @Luis Pérez y @Carla Ruiz antes de emitir rev. 03.",
    );
    await page.waitForTimeout(150);
    await page.screenshot({
      path: `${outputDir}/01-planos-comentarios-edicion.png`,
      animations: "disabled",
    });
    assert.deepEqual(errors, []);
    await context.close();
  }

  // 2. Tareas: optimistic concurrency conflict alert preserving draft
  {
    const { context, page, errors } = await openView("tareas");
    await page
      .getByRole("button", { name: "Editar comentario de Ana López", exact: true })
      .click();
    const box = page.getByRole("textbox", {
      name: "Texto propuesto",
      exact: true,
    });
    await box.fill("Confirmar volumen de concreto a 140 m³ con @Luis Pérez.");
    await page.evaluate(() => window.__simulateTaskConflict());
    await page
      .getByRole("alert")
      .filter({ hasText: "El comentario cambió mientras lo editabas." })
      .waitFor();
    await page.waitForTimeout(150);
    await page.screenshot({
      path: `${outputDir}/02-tareas-comentarios-conflicto.png`,
      animations: "disabled",
    });
    assert.deepEqual(errors, []);
    await context.close();
  }

  // 3. Requisiciones: new collaborative comment thread tab alongside detail
  {
    const { context, page, errors } = await openView("requisiciones");
    await page
      .getByText("Conversación colaborativa de esta requisición.", { exact: false })
      .waitFor();
    await page.waitForTimeout(150);
    await page.screenshot({
      path: `${outputDir}/03-requisiciones-hilo-comentarios.png`,
      animations: "disabled",
    });
    assert.deepEqual(errors, []);
    await context.close();
  }

  // 4. Requisiciones: square delete confirmation dialog preserving history notice
  {
    const { context, page, errors } = await openView("requisiciones-delete");
    await page
      .getByRole("button", { name: "Eliminar comentario de Ana López", exact: true })
      .click();
    await page
      .getByRole("alertdialog", { name: "¿Eliminar este comentario?" })
      .waitFor();
    await page.waitForTimeout(150);
    await page.screenshot({
      path: `${outputDir}/04-requisiciones-confirmacion-eliminacion.png`,
      animations: "disabled",
    });
    assert.deepEqual(errors, []);
    await context.close();
  }

  // 5. RFIs: immutable official responses + 5000 char counter
  {
    const { context, page, errors } = await openView("rfis");
    const box = page.locator("#response-body");
    await box.waitFor();
    await box.scrollIntoViewIfNeeded();
    await box.fill(
      "Se confirma el armado conforme al detalle estructural rev. 02; @Ana López favor de validar en campo.",
    );
    await page.getByText("/ 5000 caracteres", { exact: false }).waitFor();
    await page.waitForTimeout(150);
    await page.screenshot({
      path: `${outputDir}/05-rfi-respuestas-inmutables.png`,
      animations: "disabled",
    });
    assert.deepEqual(errors, []);
    await context.close();
  }

  console.log("Captured 5 comments unification evidence screenshots.");
} finally {
  await browser?.close();
  await server.close();
}
