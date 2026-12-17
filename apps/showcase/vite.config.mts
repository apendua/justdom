import { defineConfig } from "vite";
import HMRPlugin from "justdom-vite-hmr/plugin";

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [HMRPlugin()],
  build: {
    target: "esnext",
    sourcemap: true,
    chunkSizeWarningLimit: 1024,
    rollupOptions: {
      // `@iwer/devui` draws its icons from lucide-react, whose modules open
      // with "use client". Rollup cannot carry a module-level directive
      // through bundling, so it drops it and warns — and a warning fails the
      // build here. Nothing in this app is server-rendered, so there is
      // nothing the directive would have done.
      onwarn(warning, warn) {
        if (warning.code === "MODULE_LEVEL_DIRECTIVE") {
          return;
        }
        warn(warning);
      },
      output: {
        // three goes in a chunk of its own, as in castle. The app's chunk
        // had grown to 1,020 kB of the 1024 kB budget every app here sets,
        // so the next few kB anywhere in justdom-three broke the build.
        // Splitting the renderer out leaves room to grow rather than moving
        // the threshold.
        manualChunks(id) {
          if (id.includes("/node_modules/three/")) {
            return "three";
          }
          return undefined;
        },
      },
    },
  },
  base: "/demos/showcase/",
});
