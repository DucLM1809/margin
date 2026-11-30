import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { en } from "./src/i18n/en";

// Brand colours for the manifest and theme-color: --forest and --paper in @margin/tokens.
const FOREST = "#1f3a2f";
const PAPER = "#f3ece0";

export default defineConfig({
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
        navigateFallback: "/index.html",
        clientsClaim: true,
        skipWaiting: true,
      },
    }),
  ],
});
