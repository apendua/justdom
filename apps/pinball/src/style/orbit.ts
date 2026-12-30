import cardUrl from "./orbit/card.webp?inline";
import partsUrl from "./orbit/parts.webp";
import playfieldUrl from "./orbit/playfield.webp";
import type { Theme } from "./types.ts";

/**
 * Orbit: a painted sky of planets, nebulae and comets, cut from the concept
 * the Nova table was drawn after, with steel walls, cream flippers and a purple
 * deck. The field is a picture, so there is nothing for `paint` to draw. The
 * bumpers' caps and the slingshots carry faces cut from the same concept, and
 * each bumper's ring lights in the colour of its face.
 */

const c = {
  amber: "#ffc45e",
  coral: "#ff5f8f",
  cyan: "#5fd4ff",
  white: "#fff3d6",
  brass: "#b98a4a",
  navy: "#141a30",
};

export const orbit: Theme = {
  name: "Orbit",
  word: "ORBIT",
  letters: { font: "Impact, 'Arial Black', sans-serif" },
  swatch: ["#4a3a8c", c.coral, c.cyan],
  room: "#0a0a14",
  light: 0.8,
  occlusion: 1.8,
  parts: {
    cabinet: "#20283f",
    wall: "#737a86",
    flipper: "#d9b57c",
    skirt: "#a8906a",
    cap: "#e8b45a",
    post: "#8c3f2c",
    slingshot: "#d8c094",
    rail: "#c9ced6",
    gate: c.cyan,
    deck: "#8d5cf0",
  },
  glow: c.amber,
  lit: { amber: c.amber, coral: c.coral, cyan: c.cyan, white: c.white },
  unlit: { amber: "#6b5230", coral: "#6b2f45", cyan: "#27536b", white: "#6d6a66" },
  shade: { color: c.navy, opacity: 0.35, soft: 1.2 },
  print: { wordmark: c.amber, note: "#a9a3c8", drainLine: c.coral, glyph: "#f0d6a8" },
  tail: { color: "#a9e4ff", length: 18, width: 0.9, blend: "light" },
  picture: { url: playfieldUrl, card: cardUrl },
  faces: {
    url: partsUrl,
    // In the order the picture has them: a ringed planet, a blue star, a moon
    // in orange rays and a sun.
    caps: [
      { lit: "#ff6a78", unlit: "#6b3038" },
      { lit: "#58b4ff", unlit: "#244a70" },
      { lit: "#ff9a4a", unlit: "#6b4426" },
      { lit: "#ffe08a", unlit: "#6b5c34" },
    ],
  },
  paint: () => "",
};
