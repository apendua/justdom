import type { Theme } from "./types.ts";

/**
 * Form, a trial: flat red, blue, yellow and black shapes on pale maple, after
 * the concept the Form table was drawn from. The art is a picture, though one
 * written here as an SVG, so that the plastics are printed with it too.
 */

const c = {
  maple: "#efe6d5",
  red: "#cf2a2a",
  blue: "#1f55a8",
  yellow: "#f0b91d",
  black: "#1d1c1b",
  white: "#f7f4ec",
};

/** The Form table's slab, in centimetres. */
const [LEFT, TOP, WIDTH, HEIGHT] = [-29, -109.5, 63, 120.5];

const shape = (fill: string, ...points: [number, number][]) =>
  `<path fill="${fill}" d="M${points.map(([x, y]) => `${x} ${-y}`).join("L")}Z"/>`;
const bar = (stroke: string, width: number, [a, b]: number[], [x, y]: number[]) =>
  `<path stroke="${stroke}" stroke-width="${width}" d="M${a} ${-b}L${x} ${-y}"/>`;
const disc = (fill: string, x: number, y: number, r: number) =>
  `<circle fill="${fill}" cx="${x}" cy="${-y}" r="${r}"/>`;
const ring = (stroke: string, width: number, x: number, y: number, r: number) =>
  `<circle fill="none" stroke="${stroke}" stroke-width="${width}" cx="${x}" cy="${-y}" r="${r}"/>`;

/** The maple's grain: faint lines up the table. */
const grain = Array.from({ length: 90 }, (_, i) => {
  const x = LEFT + (i + 0.5 + 0.35 * Math.sin(i * 7.3)) * (WIDTH / 90);
  const bend = 0.5 * Math.sin(i * 2.1);
  return `<path d="M${x.toFixed(2)} ${TOP}q${bend.toFixed(2)} ${HEIGHT / 2} 0 ${HEIGHT}"/>`;
}).join("");

const stripes = Array.from({ length: 8 }, (_, i) => {
  const [x, y] = [9.2 + i * 1.22, 43.9 - i * 1.73];
  return bar(i % 2 ? c.white : c.black, 2.15, [x, y], [x - 3.6, y - 2.55]);
}).join("");

const art =
  `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH * 16}" height="${HEIGHT * 16}" viewBox="${LEFT} ${TOP} ${WIDTH} ${HEIGHT}">` +
  `<rect x="${LEFT}" y="${TOP}" width="${WIDTH}" height="${HEIGHT}" fill="${c.maple}"/>` +
  `<g fill="none" stroke="#b89a6c" stroke-opacity=".16" stroke-width=".12">${grain}</g>` +
  // Round the hook.
  ring(c.red, 3.6, 14.2, 57.5, 9) +
  shape(c.yellow, [-9.3, 75.5], [-7.6, 86], [-0.5, 77]) +
  bar(c.black, 1.4, [-6.6, 78.3], [-0.6, 82.6]) +
  bar(c.blue, 2.6, [-9.2, 70.5], [-4.6, 59.5]) +
  // Under the ramp.
  bar(c.blue, 2, [-21.5, 45.6], [-13.4, 39.6]) +
  disc(c.red, -3.4, 35, 3.9) +
  shape(c.yellow, [-10.9, 28.6], [-9.3, 34], [-5.3, 29.9]) +
  bar(c.black, 0.7, [-9.7, 38.2], [1.2, 29.4]) +
  // The cross by the right flipper, and the ring by the left one.
  bar(c.black, 1.5, [0.9, 24.6], [26, 24.6]) +
  bar(c.yellow, 1.6, [8.4, 31], [8.4, 19]) +
  bar(c.blue, 1.1, [6.1, 21.8], [26, 21.8]) +
  ring(c.red, 4.4, -15.6, 13.6, 10.6) +
  // The apron under the outlanes, which is plain.
  shape(c.maple, [-29, 15], [-7.9, 2.5], [-7.9, -11], [-29, -11]) +
  // On the left plastic, and then the right one.
  shape(c.red, [-27, 59], [-23, 59], [-23, 49], [-27, 49]) +
  shape(c.yellow, [-27, 49], [-23.6, 49], [-19.6, 39], [-27, 39]) +
  shape(c.yellow, [20.5, 51.5], [27, 55], [27, 41.5]) +
  disc(c.blue, 20, 48.5, 2.5) +
  `<path fill="${c.black}" d="M20 -51A2.5 2.5 0 0 1 20 -46Z"/>` +
  bar(c.black, 0.5, [19, 54], [21.6, 41]) +
  shape(c.blue, [19.5, 59.5], [25.8, 69], [25.8, 62]) +
  stripes +
  `</svg>`;
const url = `data:image/svg+xml,${encodeURIComponent(art)}`;

/** One plain colour to each cell of the pictures' file. */
const faces =
  `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="64" viewBox="0 0 3 2">` +
  [c.red, c.blue, c.yellow, c.black]
    .map((fill, i) => `<rect x="${i % 2}" y="${i >> 1}" width="1" height="1" fill="${fill}"/>`)
    .join("") +
  `<rect x="2" width="1" height="2" fill="${c.yellow}"/></svg>`;

const cap = (lit: string) => ({ lit, unlit: "#c9bfab" });

export const form: Theme = {
  name: "Form",
  word: "FORM",
  letters: { font: "Futura, Jost, 'Century Gothic', sans-serif" },
  swatch: [c.red, c.blue, c.yellow],
  room: "#dddcd8",
  light: 0.5,
  occlusion: 1,
  parts: {
    cabinet: "#b98a58",
    wall: c.black,
    flipper: c.black,
    skirt: c.white,
    cap: c.red,
    post: "#b9bcc0",
    slingshot: c.yellow,
    rail: "#c9ced6",
    gate: "#9aa0a8",
    deck: c.white,
  },
  glow: "#ffdf9a",
  lit: { amber: c.yellow, coral: c.red, cyan: c.blue, white: "#ffffff" },
  unlit: { amber: "#c9a55a", coral: "#b06a5e", cyan: "#7b8fb0", white: "#b3a183" },
  shade: { color: c.maple, opacity: 0, soft: 0.5 },
  print: { wordmark: "none", note: "#a3967e", drainLine: c.black, glyph: c.white },
  tail: { color: c.black, length: 14, width: 0.7, blend: "ink" },
  picture: { url, card: url },
  faces: {
    url: `data:image/svg+xml,${encodeURIComponent(faces)}`,
    caps: [cap(c.red), cap(c.blue), cap(c.yellow), cap(c.black)],
  },
  paint: () => "",
};
