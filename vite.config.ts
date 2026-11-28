import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath, URL } from "node:url";

const srcDir = fileURLToPath(new URL("./src", import.meta.url));

// https://vitejs.dev/config/
export default defineConfig(({ command }) => {
  const isBuild = command === "build";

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
    ],

    resolve: {
      // Exact prefix regex prevents unnecessary checks on scoped packages (@google/*, @tailwindcss/*, etc.)
      alias: [
        { find: /^@\//, replacement: `${srcDir}/` },
      ],
      dedupe: ["react", "react-dom"],
    },

    optimizeDeps: {
      include: ["react", "react-dom", "lucide-react"],
    },

    server: {
      host: "0.0.0.0",
      port: 3000,
      allowedHosts: true,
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
