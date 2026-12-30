import { defineConfig } from "vite";

export default defineConfig({
  build: {
    target: "esnext",
    sourcemap: true,
    chunkSizeWarningLimit: 1024,
    rollupOptions: {
      // The emulator's icons open with "use client", which Rollup drops with
      // a warning, and a warning fails the build here.
      onwarn(warning, warn) {
        if (warning.code !== "MODULE_LEVEL_DIRECTIVE") {
          warn(warning);
        }
      },
    },
  },
  base: "/demos/book/",
});
