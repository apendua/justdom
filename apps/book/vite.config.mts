import { defineConfig } from "vite";
import PluginHMR from "justdom-vite-hmr/plugin";

export default defineConfig({
  plugins: [PluginHMR()],
  build: {
    target: "esnext",
    sourcemap: true,
    // three.js and justdom-three, in the chunk that draws the book.
    chunkSizeWarningLimit: 1024,
    rollupOptions: {
      input: ["index.html", "genesis/index.html"],
      // The emulator's icons open with "use client", which Rollup drops with
      // a warning, and a warning fails the build here.
      onwarn(warning, warn) {
        if (warning.code !== "MODULE_LEVEL_DIRECTIVE") {
          warn(warning);
        }
      },
    },
  },
  // The fonts are served from the shared node_modules, outside this folder.
  server: { fs: { allow: ["../.."] } },
  base: "/demos/book/",
});
