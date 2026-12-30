import { defineConfig } from "vite";

export default defineConfig({
  build: {
    target: "esnext",
    sourcemap: true,
    chunkSizeWarningLimit: 1024,
    rollupOptions: {
      input: ["index.html", "story.html"],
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
