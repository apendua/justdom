import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";
import CommitMetaPlugin, { readCommit } from "./vite/commitMeta.js";
import ProbeResultsPlugin from "./vite/probeResults.js";

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    // `<meta name="justdom-commit">`, so that a headset run of the published
    // desk can say which build it measured. See `vite/commitMeta.js`.
    CommitMetaPlugin({ commit: readCommit(fileURLToPath(new URL(".", import.meta.url))) }),
    // Where the paint-order probe saves its runs, so that one taken on the
    // headset lands as a file under the dev server. Development only; see
    // `vite/probeResults.js`.
    ProbeResultsPlugin({
      dir: fileURLToPath(new URL("probe-results", import.meta.url)),
      base: "/demos/desk/",
      prefix: "paint-order-probe",
    }),
  ],
  build: {
    target: "esnext",
    sourcemap: true,
    chunkSizeWarningLimit: 1024,
    rollupOptions: {
      // `@iwer/devui` draws its icons from lucide-react, whose modules open
      // with "use client". Rollup cannot carry a module-level directive
      // through bundling, so it drops it and warns, and a warning fails the
      // build here. Nothing in this app is server-rendered, so there is
      // nothing the directive would have done.
      onwarn(warning, warn) {
        if (warning.code === "MODULE_LEVEL_DIRECTIVE") {
          return;
        }
        warn(warning);
      },
      output: {
        // three.js's core in a chunk of its own, apart from the renderer.
        // The scene loads both, where a session can be opened. A page under
        // `?panels=texture` loads the core alone, for the test of
        // HTML-in-Canvas (`src/texture/support.ts`). The page without the
        // flag loads neither.
        manualChunks: (id) =>
          id.includes("/node_modules/three/build/three.core") ? "three.core" : undefined,
      },
    },
  },
  base: "/demos/desk/",
});
