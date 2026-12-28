import { createHash } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { en } from "./src/i18n/en";
import vercel from "./vercel.json" with { type: "json" };

// Brand colours for the manifest and theme-color: --forest and --paper in @margin/tokens.
const FOREST = "#1f3a2f";
const PAPER = "#f3ece0";

// The API is served on the app's own origin at /api/v1 (ADR-0006): on Vercel
// by a rewrite, here by a proxy to a local API (apps/api: `pnpm start`, or
// the one the Playwright tests start).
const API_URL = process.env["MARGIN_API_URL"] ?? "http://127.0.0.1:3000";
const apiProxy = { "/api": API_URL };

// Only a reader who imports or opens a PDF downloads these files (ADR-0010).
const PDF_ENGINE_CODE = "**/pdf-engine-*.js";
const PDF_ENGINE_FILES =
  /\/assets\/(?:pdf-engine-[^/]+\.js|pdf\.worker[^/]+\.mjs|[^/]+\.(?:bcmap|pfb|wasm))$/;

const HEADERS_REVISION = createHash("md5").update(JSON.stringify(vercel.headers)).digest("hex");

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
    {
      name: "margin-deployed-headers",
      // So the Playwright tests, which run against `vite preview`, meet the deployed Content-Security-Policy.
      configurePreviewServer: ({ httpServer }) => {
        httpServer.prependListener(
          "request",
          (request: IncomingMessage, response: ServerResponse) => {
            const { pathname } = new URL(request.url ?? "/", "http://localhost");
            for (const { source, headers } of vercel.headers) {
              // shortcut: reads each source as a plain regular expression; use path-to-regexp once one has a :param.
              if (!new RegExp(`^${source}$`).test(pathname)) continue;
              for (const { key, value } of headers) response.setHeader(key, value);
            }
          },
        );
      },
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
        manifestTransforms: [
          // The cached page keeps the headers it came with, so new headers must make it a new revision.
          (entries) => ({
            manifest: entries.map((entry) =>
              entry.url === "index.html"
                ? { ...entry, revision: `${entry.revision}-${HEADERS_REVISION}` }
                : entry,
            ),
          }),
        ],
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
