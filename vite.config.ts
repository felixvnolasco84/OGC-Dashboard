import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { criticalOfflineAssets } from "./scripts/pwa-critical-assets";

const offlineAssets = criticalOfflineAssets();

export default defineConfig({
  plugins: [
    react(),
    offlineAssets.plugin,
    VitePWA({
      registerType: "prompt",
      injectRegister: false,
      includeAssets: ["OGC-LOGO.svg", "logo.png"],
      manifest: {
        name: "OGC Dashboard",
        short_name: "OGC",
        description: "Dashboard de obra con Bitácora offline",
        theme_color: "#111827",
        background_color: "#ffffff",
        display: "standalone",
        start_url: "/",
        icons: [
          { src: "/OGC-LOGO.svg", sizes: "any", type: "image/svg+xml", purpose: "any maskable" },
        ],
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        globPatterns: ["index.html", "assets/*.{css,woff2}", "OGC-LOGO.svg", "logo.png"],
        manifestTransforms: [offlineAssets.transform],
        // Prefer current HTML on navigation. Keep the precached shell for offline startup.
        navigateFallback: null,
        directoryIndex: null,
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/.*\.(clerk\.accounts\.dev|clerk\.com|convex\.cloud|convex\.site)\//i,
            handler: "NetworkOnly",
          },
          {
            urlPattern: /\/api\//,
            handler: "NetworkOnly",
          },
          {
            urlPattern: ({ request, url, sameOrigin }) =>
              sameOrigin && request.mode === "navigate" && url.pathname !== "/api",
            handler: "NetworkOnly",
            options: { precacheFallback: { fallbackURL: "/index.html" } },
          },
          {
            // Hashed optional bundles are immutable. API/auth responses above
            // remain network-only; Bitacora's entire code closure is precached.
            urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith("/assets/"),
            handler: "CacheFirst",
            options: {
              cacheName: "ogc-static-assets",
              expiration: { maxEntries: 200, maxAgeSeconds: 30 * 24 * 60 * 60, purgeOnQuotaError: true },
            },
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  build: {
    manifest: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replaceAll("\\", "/");
          if (!normalized.includes("/node_modules/")) return;
          if (
            normalized.includes("/node_modules/react/") ||
            normalized.includes("/node_modules/react-dom/") ||
            normalized.includes("/node_modules/scheduler/") ||
            normalized.includes("/node_modules/react-router/")
          ) {
            return "vendor-react";
          }
          if (normalized.includes("/node_modules/@clerk/")) {
            return "vendor-clerk";
          }
          if (
            normalized.includes("/node_modules/convex/") ||
            normalized.includes("/node_modules/convex-helpers/")
          ) {
            return "vendor-convex";
          }
          if (
            normalized.includes("/node_modules/@radix-ui/") ||
            normalized.includes("/node_modules/radix-ui/")
          ) {
            return "vendor-radix";
          }
        },
      },
    },
  },
});
