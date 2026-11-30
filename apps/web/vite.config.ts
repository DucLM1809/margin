import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: "script",
      manifest: {
        name: "Margin",
        short_name: "Margin",
        description: "Your books, read your way, with room in the margin.",
        start_url: "/",
        display: "standalone",
        theme_color: "#1f3a2f",
        background_color: "#f3ece0",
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
