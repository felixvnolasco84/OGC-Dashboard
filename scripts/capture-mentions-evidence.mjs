import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import { chromium } from "@playwright/test";

const root = fileURLToPath(new URL("../", import.meta.url));
const outputDir = `${root}/output/mentions-evidence`;

const server = await createServer({
  configFile: false,
  root,
  cacheDir: `${root}/node_modules/.vite-mentions-evidence`,
  optimizeDeps: {
    entries: ["e2e/mentions-evidence/preview.html"],
    include: ["radix-ui"],
  },
  plugins: [react()],
  resolve: {
    alias: {
      "@": `${root}/src`,
      "convex/react": `${root}/e2e/mentions-evidence/convex-stub.ts`,
    },
  },
  server: { host: "127.0.0.1", port: 4197, strictPort: true },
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
      `http://127.0.0.1:4197/e2e/mentions-evidence/preview.html?view=${view}`,
    );
    await page.waitForLoadState("networkidle");
    return { context, page, errors };
  };

  // 1. Unified MentionNotificationCenter
  {
    const { context, page, errors } = await openView("notifications");
    await page.getByRole("button", { name: "Menciones" }).click();
    await page.getByRole("heading", { name: "Menciones" }).waitFor();
    await page.waitForTimeout(200);
    await page.screenshot({
      path: `${outputDir}/01-centro-menciones-unificado.png`,
      animations: "disabled",
    });
    assert.deepEqual(errors, []);
    await context.close();
  }

  // 2. Tareas with @mention chip + autocomplete listbox
  {
    const { context, page, errors } = await openView("tareas");
    const textbox = page.locator("#task-evidence-composer");
    await textbox.click();
    await textbox.type("Validar avance con @Luis");
    await page.getByRole("option", { name: /Luis Pérez/i }).click();
    await textbox.type("y @");
    await page.getByRole("listbox", { name: "Integrantes disponibles" }).waitFor();
    await page.waitForTimeout(150);
    await page.screenshot({
      path: `${outputDir}/02-tareas-menciones.png`,
      animations: "disabled",
    });
    assert.deepEqual(errors, []);
    await context.close();
  }

  // 3. RFIs Respuestas tab opened via ?tab=responses + @mention
  {
    const { context, page, errors } = await openView("rfis");
    const textbox = page.locator("#response-body");
    await textbox.waitFor();
    await textbox.scrollIntoViewIfNeeded();
    await textbox.click();
    await textbox.type("Confirmado con ");
    await textbox.type("@Ana");
    await page.getByRole("option", { name: /Ana López/i }).click();
    await textbox.type("para liberar frente @");
    await page.getByRole("listbox", { name: "Integrantes disponibles" }).waitFor();
    await page.waitForTimeout(150);
    await page.screenshot({
      path: `${outputDir}/03-rfi-respuestas-menciones.png`,
      animations: "disabled",
    });
    assert.deepEqual(errors, []);
    await context.close();
  }

  // 4. Bitácora photo comments dark theme + @mention
  {
    const { context, page, errors } = await openView("bitacora");
    const panel = page.locator("[data-comment-panel]");
    await panel.waitFor();
    const textbox = panel.getByRole("textbox", { name: "Comentario", exact: true });
    await textbox.click();
    await textbox.type("Revisar cimbra @Carla");
    await page.getByRole("option", { name: /Carla Ruiz/i }).click();
    await textbox.type("y @");
    await page.getByRole("listbox", { name: "Integrantes disponibles" }).waitFor();
    await page.waitForTimeout(150);
    await page.screenshot({
      path: `${outputDir}/04-bitacora-fotos-menciones.png`,
      animations: "disabled",
    });
    assert.deepEqual(errors, []);
    await context.close();
  }

  // 5. Programa de Obra comments + @mention
  {
    const { context, page, errors } = await openView("programa");
    const panel = page.locator("[data-comment-panel]");
    await panel.waitFor();
    await page.getByRole("button", { name: "Agregar comentario" }).click();
    const textbox = panel.getByRole("textbox", { name: "Comentario", exact: true });
    await textbox.click();
    await textbox.type("Reprogramar colado con @Luis");
    await page.getByRole("option", { name: /Luis Pérez/i }).click();
    await textbox.type("y @");
    await page.getByRole("listbox", { name: "Integrantes disponibles" }).waitFor();
    await page.waitForTimeout(150);
    await page.screenshot({
      path: `${outputDir}/05-programa-obra-menciones.png`,
      animations: "disabled",
    });
    assert.deepEqual(errors, []);
    await context.close();
  }

  // 6. Requisiciones status comment dialog + @mention
  {
    const { context, page, errors } = await openView("requisiciones");
    const textbox = page.locator("#status-history-comment");
    await textbox.waitFor();
    await textbox.scrollIntoViewIfNeeded();
    await textbox.click();
    await textbox.type("Transferencia aplicada, @Carla");
    await page.getByRole("option", { name: /Carla Ruiz/i }).click();
    await textbox.type("favor de validar entrega con @");
    await page.getByRole("listbox", { name: "Integrantes disponibles" }).waitFor();
    await page.waitForTimeout(150);
    await page.screenshot({
      path: `${outputDir}/06-requisiciones-menciones.png`,
      animations: "disabled",
    });
    assert.deepEqual(errors, []);
    await context.close();
  }

  console.log("Captured 6 mention evidence screenshots successfully.");
} finally {
  await browser?.close();
  await server.close();
}
