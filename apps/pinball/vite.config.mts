import { defineConfig } from "vitest/config";
import { manualChunks } from "@apendua.dev/vite-chunks";
import HMRPlugin from "justdom-vite-hmr/plugin";
import XRProfilesPlugin from "@apendua.dev/media/vite";
import wasm from "vite-plugin-wasm";

export default defineConfig({
  plugins: [
    wasm(),
    HMRPlugin(),
    // The controller and hand models, from this repository rather than a
    // CDN: they are served at `<base>profiles/`, where `inputModels` from
    // `justdom-xr/scene` points three's factories.
    XRProfilesPlugin(),
  ],
  test: {
    // Rapier's wasm reads its clock through the page's `performance`, which
    // the plain node environment leaves it without.
    environment: "jsdom",
    // Rapier is one wasm module and the JavaScript glue it calls back into,
    // and vitest would otherwise load the glue twice: once through Vite for
    // the import here and once through node for the wasm's own import of it.
    // The two have separate heaps, so a callback handed to Rapier from one
    // side is looked up on the other and is not there. Transforming the
    // whole package keeps it to one.
    server: {
      deps: {
        inline: [/@dimforge\/rapier3d/],
      },
    },
    // The physics test loads Rapier, and Rapier reaches its .wasm through a
    // plain ESM import, which node still calls experimental:
    //
    //   ExperimentalWarning: Importing WebAssembly module instances is an
    //   experimental feature and might change at any time
    //
    // The tests pass, but the warning goes to stderr, and a build script that
    // writes to stderr is a warning to rush, which makes CI exit nonzero. It
    // is silenced in the worker that does the importing rather than
    // repo-wide, so a genuine warning from any other project still fails the
    // build. apps/marblerun does the same for the same reason.
    poolOptions: {
      forks: {
        execArgv: ["--disable-warning=ExperimentalWarning"],
      },
    },
  },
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
      output: { manualChunks },
    },
  },
  base: "/apps/pinball/",
});
