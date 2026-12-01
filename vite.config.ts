import fs from "node:fs";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import { fileURLToPath, URL } from "node:url";

const srcDir = fileURLToPath(new URL("./src", import.meta.url));
const pkg = JSON.parse(
  fs.readFileSync(new URL("./package.json", import.meta.url), "utf-8")
) as { version?: string };

const APP_VERSION = pkg.version || "1.0.0";
export const CACHE_VERSION = "v1";

/**
 * Emits /sw-cache-cleanup.js imported by Workbox sw.js so changing CACHE_VERSION
 * automatically deletes any older "ask-elon-*" runtime caches on SW activate.
 */
function swCacheCleanupPlugin(cacheVersion: string): Plugin {
  const expectedSuffix = `-${cacheVersion}`;
  const scriptSource = [
    `// Auto-generated cache cleanup for Ask Elon PWA (${cacheVersion})`,
    `self.addEventListener("activate", function (event) {`,
    `  var expectedSuffix = ${JSON.stringify(expectedSuffix)};`,
    `  event.waitUntil(`,
    `    caches.keys().then(function (keys) {`,
    `      return Promise.all(`,
    `        keys`,
    `          .filter(function (key) {`,
    `            return (`,
    `              (key.indexOf("ask-elon-") === 0 && !key.endsWith(expectedSuffix)) ||`,
    `              key === "google-fonts-cache" ||`,
    `              key === "gstatic-fonts-cache"`,
    `            );`,
    `          })`,
    `          .map(function (key) {`,
    `            return caches.delete(key);`,
    `          })`,
    `      );`,
    `    })`,
    `  );`,
    `});`,
    "",
  ].join("\n");

  return {
    name: "ask-elon-sw-cache-cleanup",
    apply: "build",
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "sw-cache-cleanup.js",
        source: scriptSource,
      });
    },
  };
}

const offlineApiFallbackPlugin = {
  handlerDidError: async () =>
    new Response(
      JSON.stringify({
        offline: true,
        error: "Brak połączenia z internetem",
      }),
      {
        status: 503,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
        },
      }
    ),
};

const apiNoCacheNetworkFirstPlugins = [
  {
    cacheWillUpdate: async () => null,
  },
  offlineApiFallbackPlugin,
];

// https://vitejs.dev/config/
export default defineConfig(({ command }) => {
  const isBuild = command === "build";
  const hmrWatchDisabled = process.env.DISABLE_HMR === "true";

  return {
    define: {
      __APP_VERSION__: JSON.stringify(APP_VERSION),
      __SW_CACHE_VERSION__: JSON.stringify(CACHE_VERSION),
    },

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
      swCacheCleanupPlugin(CACHE_VERSION),
      VitePWA({
        selfDestroying: false,
        registerType: "autoUpdate",
        injectRegister: null,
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
          importScripts: ["/sw-cache-cleanup.js"],
          navigateFallback: "/index.html",
          navigateFallbackDenylist: [
            /^\/api\//,
            /^\/@vite\//,
            /^\/__/,
            /[?&]__(?:aistudio_auth_token|storage_access_granted|session_index)=/,
          ],
          runtimeCaching: [
            // 1. Health probe: always NetworkOnly (no cache, no fallback)
            {
              urlPattern: ({ url }) => url.pathname === "/api/health",
              handler: "NetworkOnly",
            },

            // 2. Stripe payment routes: always NetworkOnly (all methods, no fallback)
            {
              urlPattern: ({ url }) => url.pathname.startsWith("/api/payments/"),
              method: "GET",
              handler: "NetworkOnly",
            },
            {
              urlPattern: ({ url }) => url.pathname.startsWith("/api/payments/"),
              method: "POST",
              handler: "NetworkOnly",
            },
            {
              urlPattern: ({ url }) => url.pathname.startsWith("/api/payments/"),
              method: "PUT",
              handler: "NetworkOnly",
            },
            {
              urlPattern: ({ url }) => url.pathname.startsWith("/api/payments/"),
              method: "PATCH",
              handler: "NetworkOnly",
            },
            {
              urlPattern: ({ url }) => url.pathname.startsWith("/api/payments/"),
              method: "DELETE",
              handler: "NetworkOnly",
            },

            // 3. Explicit NetworkOnly for Firebase Auth, Firestore, Firebase Storage, Gemini & Stripe external APIs
            {
              urlPattern:
                /^https:\/\/(?:identitytoolkit|securetoken|firestore|firebasestorage|storage|generativelanguage|aiplatform|apis)\.googleapis\.com\/.*/i,
              handler: "NetworkOnly",
            },
            {
              urlPattern:
                /^https:\/\/(?:js|api|checkout|billing)\.stripe\.com\/.*/i,
              handler: "NetworkOnly",
            },
            {
              urlPattern: /^https:\/\/m\.stripe\.network\/.*/i,
              handler: "NetworkOnly",
            },

            // 4. Explicit NetworkOnly for user files, documents, uploads & PDFs from Elon
            {
              urlPattern: ({ url }) =>
                url.pathname.startsWith("/uploads/") ||
                url.pathname.startsWith("/popups/") ||
                /\.pdf$/i.test(url.pathname),
              handler: "NetworkOnly",
            },

            // 5. All other /api/* GET requests: NetworkFirst (8s timeout), NEVER written to cache, 503 JSON offline fallback
            {
              urlPattern: ({ url }) =>
                url.pathname.startsWith("/api/") &&
                url.pathname !== "/api/health" &&
                !url.pathname.startsWith("/api/payments/"),
              method: "GET",
              handler: "NetworkFirst",
              options: {
                cacheName: `ask-elon-api-noop-${CACHE_VERSION}`,
                networkTimeoutSeconds: 8,
                plugins: apiNoCacheNetworkFirstPlugins,
              },
            },

            // 6. All other /api/* mutations (POST/PUT/PATCH/DELETE): NetworkOnly (never cached) with 503 JSON offline fallback
            {
              urlPattern: ({ url }) =>
                url.pathname.startsWith("/api/") &&
                !url.pathname.startsWith("/api/payments/"),
              method: "POST",
              handler: "NetworkOnly",
              options: {
                plugins: [offlineApiFallbackPlugin],
              },
            },
            {
              urlPattern: ({ url }) =>
                url.pathname.startsWith("/api/") &&
                !url.pathname.startsWith("/api/payments/"),
              method: "PUT",
              handler: "NetworkOnly",
              options: {
                plugins: [offlineApiFallbackPlugin],
              },
            },
            {
              urlPattern: ({ url }) =>
                url.pathname.startsWith("/api/") &&
                !url.pathname.startsWith("/api/payments/"),
              method: "PATCH",
              handler: "NetworkOnly",
              options: {
                plugins: [offlineApiFallbackPlugin],
              },
            },
            {
              urlPattern: ({ url }) =>
                url.pathname.startsWith("/api/") &&
                !url.pathname.startsWith("/api/payments/"),
              method: "DELETE",
              handler: "NetworkOnly",
              options: {
                plugins: [offlineApiFallbackPlugin],
              },
            },

            // 7. Never cache non-GET requests anywhere else
            {
              urlPattern: /.*/,
              method: "POST",
              handler: "NetworkOnly",
            },
            {
              urlPattern: /.*/,
              method: "PUT",
              handler: "NetworkOnly",
            },
            {
              urlPattern: /.*/,
              method: "PATCH",
              handler: "NetworkOnly",
            },
            {
              urlPattern: /.*/,
              method: "DELETE",
              handler: "NetworkOnly",
            },

            // 8. Static app images & icons: CacheFirst (30 days, max 100 entries)
            {
              urlPattern: ({ request, url }) =>
                request.destination === "image" &&
                url.origin === self.location.origin &&
                !url.pathname.startsWith("/api/") &&
                !url.pathname.startsWith("/uploads/") &&
                !url.pathname.startsWith("/popups/"),
              handler: "CacheFirst",
              options: {
                cacheName: `ask-elon-images-${CACHE_VERSION}`,
                expiration: {
                  maxEntries: 100,
                  maxAgeSeconds: 60 * 60 * 24 * 30, // 30 days
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },

            // 9. Google Fonts stylesheets & webfonts: CacheFirst (365 days)
            {
              urlPattern: /^https:\/\/fonts\.(?:googleapis|gstatic)\.com\/.*/i,
              handler: "CacheFirst",
              options: {
                cacheName: `ask-elon-fonts-${CACHE_VERSION}`,
                expiration: {
                  maxEntries: 30,
                  maxAgeSeconds: 60 * 60 * 24 * 365, // 365 days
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
      alias: [{ find: /^@\//, replacement: `${srcDir}/` }],
      dedupe: ["react", "react-dom"],
    },

    optimizeDeps: {
      include: [
        "react",
        "react-dom",
        "react-dom/client",
        "react/jsx-runtime",
        "react/jsx-dev-runtime",
        "lucide-react",
        "jspdf",
        "framer-motion",
        "firebase/app",
        "firebase/auth",
        "firebase/firestore",
        "@stripe/stripe-js",
        "@stripe/react-stripe-js",
        "clsx",
        "tailwind-merge",
      ],
    },

    server: {
      host: "0.0.0.0",
      port: 3000,
      strictPort: true,
      allowedHosts: true,
      watch: hmrWatchDisabled ? null : undefined,
      hmr: false,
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
