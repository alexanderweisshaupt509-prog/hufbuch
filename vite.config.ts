import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

// GitHub Pages serves the app under /<repo>/
const base = process.env.BASE_PATH ?? "/hufbuch/";

export default defineConfig({
  base,
  define: { __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? "0.1.0") },
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: false, // Registrierung in src/lib/update.ts
      includeAssets: ["apple-touch-icon.png"],
      manifest: {
        name: "Hufbuch",
        short_name: "Hufbuch",
        description: "Training, Tagebuch und Gesundheit für Pferd und Pony",
        lang: "de",
        start_url: base,
        scope: base,
        display: "standalone",
        background_color: "#f7f2f6",
        theme_color: "#3b2559",
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        skipWaiting: true, // neue Version sofort aktivieren, das Neuladen steuert src/lib/update.ts
        clientsClaim: true,
        navigateFallback: `${base}index.html`,
        globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],
        runtimeCaching: [
          {
            // Zuletzt geladene Daten offline weiter anzeigen (immer erst Netz, ohne Netz der letzte Stand).
            urlPattern: ({ url, request }) => url.hostname.endsWith(".supabase.co") && url.pathname.startsWith("/rest/v1/") && request.method === "GET",
            handler: "NetworkFirst",
            options: {
              cacheName: "hufbuch-daten",
              expiration: { maxEntries: 400, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [200] },
              matchOptions: { ignoreVary: true },
            },
          },
          {
            // Fotos: jede Datei hat einen eigenen, unveränderlichen Pfad. Der signierte Teil der Adresse
            // ändert sich, deshalb ohne Query-String vergleichen.
            urlPattern: ({ url }) => url.hostname.endsWith(".supabase.co") && (url.pathname.startsWith("/storage/v1/object/sign/") || url.pathname.startsWith("/functions/v1/immich/foto/")),
            handler: "CacheFirst",
            options: {
              cacheName: "hufbuch-fotos",
              expiration: { maxEntries: 500, maxAgeSeconds: 60 * 60 * 24 * 60, purgeOnQuotaError: true },
              cacheableResponse: { statuses: [200] },
              matchOptions: { ignoreSearch: true },
            },
          },
        ],
      },
    }),
  ],
});
