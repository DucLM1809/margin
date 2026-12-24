import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { en } from "./src/i18n/en";

// Brand colours for the manifest and theme-color: --forest and --paper in @margin/tokens.
const FOREST = "#1f3a2f";
const PAPER = "#f3ece0";

// The API is served on the app's own origin at /api/v1 (ADR-0006): on Vercel
// by a rewrite, here by a proxy to a local API (apps/api: `pnpm start`, or
// the one the Playwright tests start).
const API_URL = process.env["MARGIN_API_URL"] ?? "http://127.0.0.1:3000";
const apiProxy = { "/api": API_URL };

// The PDF engine's own files: its code, worker, character maps, fonts and
// decoders. Only a reader who imports a PDF downloads them (ADR-0010).
const PDF_ENGINE_CODE = "**/pdf-engine-*.js";
const PDF_ENGINE_FILES =
  /\/assets\/(?:pdf-engine-[^/]+\.js|pdf\.worker[^/]+\.mjs|[^/]+\.(?:bcmap|pfb|ttf|wasm))$/;

export default defineConfig({
  build: {
    // Vite inlines small files as data: URLs; the PDF engine has over a hundred, each rarely needed.
    assetsInlineLimit: (file) => (file.includes("/pdfjs-dist/") ? false : undefined),
  },
  server: { proxy: apiProxy },
  preview: { proxy: apiProxy },
  plugins: [
    react(),
    {
      name: "margin-html-strings",
      transformIndexHtml: (html) =>
        html
          .replaceAll("%APP_NAME%", en["app.name"])
          .replaceAll("%APP_DESCRIPTION%", en["app.description"])
          .replaceAll("%THEME_COLOR%", FOREST),
    },
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: "script",
      manifest: {
        name: en["app.name"],
        short_name: en["app.name"],
        description: en["app.description"],
        start_url: "/",
        display: "standalone",
        theme_color: FOREST,
        background_color: PAPER,
        icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
      },
      workbox: {
        // App shell plus Latin font files, so the app opens with no network.
        globPatterns: ["**/*.{js,css,html,svg}", "**/*-latin-*.woff2"],
        globIgnores: [PDF_ENGINE_CODE],
        // Kept once used, so later PDFs import with no network.
        runtimeCaching: [
          {
            urlPattern: PDF_ENGINE_FILES,
            handler: "CacheFirst",
            options: {
              cacheName: "pdf-engine",
              expiration: { maxEntries: 60 },
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/api\//],
        clientsClaim: true,
        skipWaiting: true,
      },
    }),
  ],
});
