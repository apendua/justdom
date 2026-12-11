import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import PluginHMR from "justdom-vite-hmr/plugin";

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    PluginHMR(),
    VitePWA({
      registerType: "autoUpdate",
      manifest: {
        name: "Vanilla Minesweeper",
        short_name: "Minesweeper",
        description:
          "A simple Minesweeper game built with Vanilla JS, mirrored into a headset by justdom-three",
        theme_color: "#ffffff",
        icons: [
          {
            src: "pwa-64x64.png",
            sizes: "64x64",
            type: "image/png",
          },
          {
            src: "pwa-192x192.png",
            sizes: "192x192",
            type: "image/png",
          },
          {
            src: "pwa-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "maskable-icon-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        // Workbox's default glob takes every built chunk, and a worker that
        // precaches the headset's chunks downloads them on every visit,
        // headset or not. `offerHeadset` imports `xr` (and three.js with
        // it) only where a session can be opened, `emulator` only behind
        // `?emulator` and `touch` only behind `?touch`; a headset fetches
        // them when it first asks. `touch` imports three.js too, which
        // splits three's core into a chunk the two share, and the limits
        // it shares with `justdom-three`'s pointer into another, and the
        // hover and key flags it shares with the panels into a third, and the
        // `pageHud` place it offers the diagnostics readout into a fourth.
        // `gifFrames` decodes a GIF where the browser has no `ImageDecoder`,
        // imported only when a panel shows one.
        globIgnores: [
          "**/xr-*.js",
          "**/three.module-*.js",
          "**/three.core-*.js",
          "**/emulator-*.js",
          "**/touch-*.js",
          "**/limits-*.js",
          "**/flags-*.js",
          "**/pageHud-*.js",
          "**/gifFrames-*.js",
        ],
      },
    }),
  ],
  build: {
    target: "esnext",
    sourcemap: true,
    // three.js and justdom-three, in the chunk a headset loads to mirror the
    // game.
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
    },
  },
  base: "/demos/minesweeper/",
});
