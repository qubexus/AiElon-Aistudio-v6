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
  const activePrefix = `askelon-${cacheVersion}-`;
  const scriptSource = [
    `// Auto-generated cache cleanup for Ask Elon PWA (${cacheVersion})`,
    `self.addEventListener("activate", function (event) {`,
    `  var activePrefix = ${JSON.stringify(activePrefix)};`,
    `  event.waitUntil(`,
    `    caches.keys().then(function (keys) {`,
    `      return Promise.all(`,
    `        keys`,
    `          .filter(function (key) {`,
    `            return (`,
    `              (key.indexOf("askelon-") === 0 && key.indexOf(activePrefix) !== 0) ||`,
    `              key.indexOf("ask-elon-") === 0 ||`,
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
        includeManifestIcons: false,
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
          cacheId: `askelon-${CACHE_VERSION}`,
          globPatterns: ["**/*.{js,css,html,ico,png,svg,webp,woff2}"],
          globIgnores: [
            "**/node_modules/**/*",
            "sw.js",
            "workbox-*.js",
            "sw-cache-cleanup.js",
            "assets/aistudio/**",
          ],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          navigateFallback: "/index.html",
          navigateFallbackDenylist: [
            /^\/api\//,
            /^\/@vite\//,
            /^\/__/,
            /[?&]__(?:aistudio_auth_token|storage_access_granted|session_index)=/,
          ],
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          importScripts: ["/sw-cache-cleanup.js"],
          runtimeCaching: [
            {
              urlPattern: ({ url }) => url.pathname.startsWith("/api/"),
              handler: "NetworkOnly",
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
