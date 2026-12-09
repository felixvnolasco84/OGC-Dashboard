import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import { chromium } from "@playwright/test";

const root = fileURLToPath(new URL("../", import.meta.url));
const outputDir = `${root}/output/notifications-evidence`;

const server = await createServer({
  configFile: false,
  root,
  cacheDir: `${root}/node_modules/.vite-notifications-evidence`,
  optimizeDeps: {
    entries: ["e2e/notifications-evidence/preview.html"],
    include: ["radix-ui"],
  },
  plugins: [react()],
  resolve: {
    alias: {
      "@": `${root}/src`,
      "convex/react": `${root}/e2e/notifications-evidence/convex-stub.ts`,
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
      `http://127.0.0.1:4198/e2e/notifications-evidence/preview.html?view=${view}`,
    );
    await page.waitForLoadState("networkidle");
    return { context, page, errors };
  };

  // 1. Unified NotificationCenter
  {
    const { context, page, errors } = await openView("center");
    await page.getByRole("heading", { name: "Notificaciones" }).waitFor();
    await page.getByRole("button", { name: "Marcar todas como leídas" }).waitFor();
    await page.waitForTimeout(250);
    await page.screenshot({
      path: `${outputDir}/01-centro-notificaciones-unificado.png`,
      animations: "disabled",
    });
    assert.deepEqual(errors, []);
    await context.close();
  }

  // 2. Tareas unified into NotificationCenter filtered to Tareas
  {
    const { context, page, errors } = await openView("tareas");
    await page.getByRole("heading", { name: "Notificaciones" }).waitFor();
    await page.waitForTimeout(250);
    await page.screenshot({
      path: `${outputDir}/02-tareas-notificaciones-unificadas.png`,
      animations: "disabled",
    });
    assert.deepEqual(errors, []);
    await context.close();
  }

  // 3. RFIs unread tab, unread rows, and Sidebar dots
  {
    const { context, page, errors } = await openView("rfis");
    await page.getByRole("heading", { name: /RFIs Torre Norte/i }).waitFor();
    await page.getByRole("button", { name: /Sin leer/i }).waitFor();
    await page.waitForTimeout(250);
    await page.screenshot({
      path: `${outputDir}/03-rfis-sin-leer-y-sidebar.png`,
      animations: "disabled",
    });
    assert.deepEqual(errors, []);
    await context.close();
  }

  // 4. RFI transactional email template preview
  {
    const { context, page, errors } = await openView("email");
    await page.locator("iframe").waitFor();
    await page.waitForTimeout(300);
    await page.screenshot({
      path: `${outputDir}/04-correo-rfi-resend.png`,
      animations: "disabled",
    });
    assert.deepEqual(errors, []);
    await context.close();
  }

  console.log(`Captured 4 notification evidence images in ${outputDir}`);
} finally {
  await browser?.close();
  await server.close();
}
