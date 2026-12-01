import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import { fileURLToPath, URL } from "node:url";

const srcDir = fileURLToPath(new URL("./src", import.meta.url));

function resolveHmrConfig() {
  const rawAppUrl = (process.env.APP_URL || "").trim();
  if (rawAppUrl) {
    try {
      const parsed = new URL(rawAppUrl);
      const isHttps = parsed.protocol === "https:";
      const clientPort = parsed.port ? Number(parsed.port) : isHttps ? 443 : 80;
      return {
        protocol: isHttps ? ("wss" as const) : ("ws" as const),
        clientPort,
        path: "@vite/hmr",
      };
    } catch {
      // Fallback to local HMR settings if APP_URL is invalid
    }
  }

  return {
    clientPort: 3000,
    path: "@vite/hmr",
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ command }) => {
  const isBuild = command === "build";
  const hmrWatchDisabled = process.env.DISABLE_HMR === "true";

  return {
    // Both plugins use enforce: "pre" on disjoint file sets:
    // - react() is isolated to JS/TS/JSX/TSX transforms & Fast Refresh
    // - tailwindcss() is isolated to CSS compilation & Oxide scanning
    plugins: [
      react({
        jsxRuntime: "automatic",
        include: /\.[jt]sx?$/,
        exclude: [/node_modules/, /\.css(?:\?.*)?$/],
      }),
      tailwindcss({
        optimize: isBuild ? { minify: true } : false,
      }),
      VitePWA({
        selfDestroying: true,
        registerType: "autoUpdate",
        includeAssets: [
          "favicon.ico",
          "favicon.png",
          "apple-touch-icon.png",
          "pwa-192x192.png",
          "pwa-512x512.png",
          "pwa-maskable-512x512.png",
          "brand/*.png",
          "brand/*.webp",
        ],
        manifest: {
          id: "/",
          name: "Ask Elon - UK Employment Law Companion",
          short_name: "Ask Elon",
          description:
            "UK employment rights assistant for payslip audits, workplace dispute cases, and formal HR letters with offline Chat and Cases access.",
          theme_color: "#141B23",
          background_color: "#141B23",
          display: "standalone",
          start_url: "/",
          scope: "/",
          icons: [
            {
              src: "/pwa-192x192.png",
              sizes: "192x192",
              type: "image/png",
              purpose: "any",
            },
            {
              src: "/pwa-512x512.png",
              sizes: "512x512",
              type: "image/png",
              purpose: "any",
            },
            {
              src: "/pwa-maskable-512x512.png",
              sizes: "512x512",
              type: "image/png",
              purpose: "maskable",
            },
          ],
        },
        workbox: {
          globPatterns: ["**/*.{js,css,html,ico,png,svg,webp,woff,woff2}"],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          navigateFallback: "/index.html",
          navigateFallbackDenylist: [
            /^\/api\//,
            /^\/@vite\//,
            /^\/__/,
            /[?&]__(?:aistudio_auth_token|storage_access_granted|session_index)=/,
          ],
          runtimeCaching: [
            {
              // Never cache health probes so offline/online detection remains accurate
              urlPattern: /\/api\/health(?:\?.*)?$/i,
              handler: "NetworkOnly",
            },
            {
              // Never cache Stripe payment or subscription status endpoints
              urlPattern: /\/api\/payments\/.*/i,
              handler: "NetworkOnly",
            },
            {
              // Never cache Firebase Auth token endpoints
              urlPattern:
                /^https:\/\/(?:identitytoolkit|securetoken|apis)\.googleapis\.com\/.*/i,
              handler: "NetworkOnly",
            },
            {
              // Cache critical application data (profile & offline workspace snapshots) with NetworkFirst fallback
              urlPattern: /\/api\/(?:profile|offline-cache)\/.*/i,
              handler: "NetworkFirst",
              options: {
                cacheName: "ask-elon-critical-data",
                networkTimeoutSeconds: 3,
                expiration: {
                  maxEntries: 60,
                  maxAgeSeconds: 60 * 60 * 24 * 14, // 14 days
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              // Cache Google Fonts stylesheets
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: "CacheFirst",
              options: {
                cacheName: "google-fonts-cache",
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              // Cache Google Fonts webfonts
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: "CacheFirst",
              options: {
                cacheName: "gstatic-fonts-cache",
                expiration: {
                  maxEntries: 20,
                  maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              // Cache same-origin static images and brand assets for instant offline rendering
              urlPattern: ({ request, sameOrigin }) =>
                sameOrigin &&
                (request.destination === "image" ||
                  /\.(?:png|jpg|jpeg|svg|gif|webp|ico)$/i.test(new URL(request.url).pathname)),
              handler: "StaleWhileRevalidate",
              options: {
                cacheName: "ask-elon-static-media",
                expiration: {
                  maxEntries: 80,
                  maxAgeSeconds: 60 * 60 * 24 * 30, // 30 days
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
      }),
    ],

    resolve: {
      // Exact prefix regex prevents unnecessary checks on scoped packages (@google/*, @tailwindcss/*, etc.)
      alias: [
        { find: /^@\//, replacement: `${srcDir}/` },
      ],
      dedupe: ["react", "react-dom"],
    },

    optimizeDeps: {
      include: ["react", "react-dom", "lucide-react", "jspdf", "framer-motion"],
    },

    server: {
      host: "0.0.0.0",
      port: 3000,
      strictPort: true,
      allowedHosts: true,
      watch: hmrWatchDisabled ? null : undefined,
      hmr: resolveHmrConfig(),
    },

    preview: {
      host: "0.0.0.0",
      port: 3000,
      allowedHosts: true,
    },

    build: {
      target: "es2022",
      sourcemap: false,
      cssCodeSplit: true,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes("node_modules")) return;
            if (
              id.includes("/react/") ||
              id.includes("/react-dom/") ||
              id.includes("/scheduler/")
            ) {
              return "vendor-react";
            }
            if (id.includes("/lucide-react/")) {
              return "vendor-icons";
            }
            if (
              id.includes("/jspdf/") ||
              id.includes("/html2canvas/") ||
              id.includes("/dompurify/") ||
              id.includes("/canvg/")
            ) {
              return "vendor-pdf";
            }
          },
        },
      },
    },
  };
});
