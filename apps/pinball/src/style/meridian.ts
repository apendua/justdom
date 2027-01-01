import { CLOCK } from "../machine/meridian.ts";
import { seeded } from "./print.ts";
import type { Theme } from "./types.ts";

/**
 * Meridian, a trial: walnut, midnight blue and brass, after the concept the
 * Meridian table was drawn from, with a clock face where that table's disc
 * turns. The bumpers are pocket watches.
 */

const c = {
  navy: "#14254a",
  deep: "#0c1733",
  gold: "#c9a050",
  pale: "#ecd9a6",
  amber: "#ffb14a",
};

const [LEFT, TOP, WIDTH, HEIGHT] = [-29, -109.5, 63, 120.5];
const random = seeded(19);
const f = (v: number) => v.toFixed(2);
const polar = (r: number, degrees: number, x = 0, y = 0) =>
  [
    x + r * Math.cos((degrees * Math.PI) / 180),
    y - r * Math.sin((degrees * Math.PI) / 180),
  ] as const;

const wood = `<linearGradient id="w" x1="0" x2="1"><stop offset="0" stop-color="#4a2616"/><stop offset=".3" stop-color="#653821"/><stop offset=".55" stop-color="#53301c"/><stop offset=".8" stop-color="#6b3c23"/><stop offset="1" stop-color="#472415"/></linearGradient>`;
const grain = Array.from({ length: 150 }, (_, i) => {
  const x = LEFT + (i + random()) * (WIDTH / 150);
  return `<path d="M${f(x)} ${TOP}q${f(random() * 1.6 - 0.8)} ${HEIGHT / 2} 0 ${HEIGHT}" stroke-opacity="${f(0.1 + 0.25 * random())}"/>`;
}).join("");

/** A patch of the night sky edged in brass, from points in the drawing. */
const sky = (...points: [number, number][]) =>
  `<path d="M${points.map(([x, y]) => `${x} ${-y}`).join("L")}Z" fill="url(#n)" stroke="${c.gold}" stroke-width=".3"/>`;

const stars = (count: number, x: number, y: number, r: number) =>
  Array.from({ length: count }, () => {
    const [sx, sy] = polar(r * Math.sqrt(random()), 360 * random(), x, y);
    return `<circle cx="${f(sx)}" cy="${f(sy)}" r="${f(0.05 + 0.13 * random() ** 3)}"/>`;
  }).join("");

/** A constellation: a few stars joined up. */
const constellation = (x: number, y: number, size: number) => {
  const points = Array.from({ length: 5 }, (_, i) => [
    x + size * (i / 2 - 1),
    y + size * (random() - 0.5) * 1.3,
  ]);
  return (
    `<path d="M${points.map((p) => p.map(f).join(" ")).join("L")}" fill="none" stroke="${c.pale}" stroke-opacity=".55" stroke-width=".08"/>` +
    points.map(([a, b]) => `<circle cx="${f(a)}" cy="${f(b)}" r=".2" fill="${c.pale}"/>`).join("")
  );
};

/** The clock face: a fixed brass ring, and inside it what the disc carries. */
const [CX, CY] = [CLOCK.at[0], -CLOCK.at[1]];
const ring = (r: number, width: number, color = c.gold) =>
  `<circle cx="${CX}" cy="${CY}" r="${r}" fill="none" stroke="${color}" stroke-width="${width}"/>`;
const ticks = (count: number, from: number, to: number, color: string, width: number) =>
  Array.from({ length: count }, (_, i) => {
    const a = (i * 360) / count;
    return `<path d="M${polar(from, a, CX, CY).map(f).join(" ")}L${polar(to, a, CX, CY).map(f).join(" ")}" stroke="${color}" stroke-width="${width}"/>`;
  }).join("");
const NUMERALS = ["XII", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"];
const clock =
  `<circle cx="${CX}" cy="${CY}" r="13" fill="${c.gold}"/>` +
  ring(13, 0.25, "#6d5224") +
  ticks(60, 12, 12.7, "#4d3817", 0.1) +
  `<circle cx="${CX}" cy="${CY}" r="${CLOCK.radius}" fill="url(#n)"/>` +
  ring(CLOCK.radius - 0.12, 0.24, "#6d5224") +
  ring(9.1, 0.08) +
  ticks(12, 1.6, 9.1, "#c9a05066", 0.07) +
  NUMERALS.map((numeral, i) => {
    const [x, y] = polar(10.1, 90 - i * 30, CX, CY);
    return `<text transform="translate(${f(x)} ${f(y)}) rotate(${i * 30})" y=".55" font-family="Georgia, 'Times New Roman', serif" font-size="1.55" font-weight="bold" fill="${c.pale}" text-anchor="middle">${numeral}</text>`;
  }).join("") +
  [40, 110, 165, 230, 300, 345].map((a) => constellation(...polar(7.4, a, CX, CY), 1.3)).join("") +
  ring(5.3, 1, c.gold) +
  ticks(24, 4.95, 5.65, "#4d3817", 0.09) +
  `<g fill="${c.pale}">${stars(60, CX, CY, 9)}</g>` +
  `<g transform="translate(${CX} ${CY}) rotate(52)"><path d="M-.3 0L0 -8.4L.3 0L.18 3.4H-.18Z" fill="${c.gold}"/></g>` +
  `<circle cx="${CX}" cy="${CY}" r="1.6" fill="${c.gold}" stroke="#4d3817" stroke-width=".15"/><circle cx="${CX}" cy="${CY}" r=".5" fill="#4d3817"/>`;

/** A flat gear of brass line, for the corners. */
const gear = (x: number, y: number, r: number) =>
  `<g transform="translate(${x} ${-y})" fill="none" stroke="${c.gold}"><circle r="${r}" stroke-width=".35"/><circle r="${f(r + 0.3)}" stroke-width=".5" stroke-dasharray=".5 .5"/><circle r="${f(r * 0.25)}" stroke-width=".3"/>` +
  [0, 60, 120]
    .map(
      (a) =>
        `<path transform="rotate(${a})" d="M${-r} 0H${f(-r * 0.25)}M${f(r * 0.25)} 0H${r}" stroke-width=".28"/>`,
    )
    .join("") +
  `</g>`;

const art =
  `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH * 16}" height="${HEIGHT * 16}" viewBox="${LEFT} ${TOP} ${WIDTH} ${HEIGHT}">` +
  `<defs>${wood}<radialGradient id="n" gradientUnits="userSpaceOnUse" cx="0" cy="-50" r="62"><stop offset="0" stop-color="#1c3566"/><stop offset="1" stop-color="${c.deep}"/></radialGradient></defs>` +
  `<rect x="${LEFT}" y="${TOP}" width="${WIDTH}" height="${HEIGHT}" fill="url(#w)"/>` +
  `<g fill="none" stroke="#1d0d06" stroke-width=".16">${grain}</g>` +
  // The sky: over the top, down between the blocks, and round the flippers.
  sky(
    [-6.6, 109],
    [31.5, 109],
    [31.5, 80],
    [13, 75.5],
    [11.8, 68],
    [7.8, 59.8],
    [5.5, 55],
    [-5.5, 55],
    [-8.2, 58.5],
    [-11.4, 67],
    [-6.6, 80],
  ) +
  sky([13, 78], [18.2, 78], [18.2, 54], [8, 42], [4, 45], [13, 57]) +
  sky([-13, 78], [-18.2, 78], [-18.2, 54], [-8, 42], [-4, 45], [-13, 57]) +
  sky([-3.4, 45], [3.4, 45], [4.4, 55], [-4.4, 55]) +
  sky(
    [-26.5, 32],
    [-9, 27],
    [0, 22],
    [9, 27],
    [26.6, 32],
    [26.6, 14.5],
    [7.9, 2.7],
    [-7.9, 2.7],
    [-26.5, 14.5],
  ) +
  `<path d="M-11 -4A13 13 0 0 1 11 -4L7 0H-7Z" transform="translate(0 -5)" fill="url(#w)" stroke="${c.gold}" stroke-width=".3"/>` +
  `<g fill="${c.pale}">${stars(140, 4, -88, 24)}${stars(70, -14, -22, 11)}${stars(70, 14, -22, 11)}</g>` +
  [
    [-4, -92],
    [8, -95],
    [18, -90],
    [3, -76],
    [-9, -24],
    [9, -23],
    [0, -50],
  ]
    .map(([x, y]) => constellation(x, y, 2.6))
    .join("") +
  clock +
  gear(9.5, 20.6, 1.9) +
  gear(-23, 68, 2.2) +
  gear(-21, 58, 1.5) +
  gear(22.5, 61, 2) +
  gear(-22, 1, 3) +
  gear(-15, -5, 1.8) +
  gear(22, 1, 3) +
  gear(15, -5, 1.8) +
  `</svg>`;
const url = `data:image/svg+xml,${encodeURIComponent(art)}`;

/** A watch's dial, its hands at a time of its own, in a cell 2 across. */
const watch = (x: number, y: number, hour: number, minute: number) =>
  `<g transform="translate(${x} ${y})"><circle r=".94" fill="${c.gold}"/><circle r=".8" fill="#f6ecd2"/>` +
  Array.from(
    { length: 12 },
    (_, i) =>
      `<path transform="rotate(${i * 30})" d="M0 -.74V-.56" stroke="#2a1c10" stroke-width=".06"/>`,
  ).join("") +
  `<g stroke="#1d130b" stroke-linecap="round"><path transform="rotate(${hour * 30 + minute / 2})" d="M0 .1V-.38" stroke-width=".09"/><path transform="rotate(${minute * 6})" d="M0 .12V-.58" stroke-width=".05"/></g><circle r=".07" fill="#1d130b"/></g>`;
const faces =
  `<svg xmlns="http://www.w3.org/2000/svg" width="768" height="512" viewBox="0 0 6 4"><defs>${wood}</defs>` +
  `<rect width="6" height="4" fill="${c.gold}"/>${watch(1, 1, 10, 9)}${watch(3, 1, 2, 48)}${watch(1, 3, 9, 15)}${watch(3, 3, 6, 0)}` +
  // The slingshot: walnut edged in brass, with a lamp in it.
  `<path d="M4.3 .09L5.84 3.9L4.1 2.8Z" fill="url(#w)" stroke="${c.gold}" stroke-width=".14"/><circle cx="4.66" cy="2.4" r=".28" fill="${c.amber}" stroke="${c.gold}" stroke-width=".08"/></svg>`;

const cap = { lit: c.amber, unlit: "#6e4c20" };

export const meridian: Theme = {
  name: "Meridian",
  word: "CLOCK",
  letters: { font: "Georgia, 'Times New Roman', serif" },
  swatch: ["#653821", "#23427c", c.gold],
  room: "#0d0b0c",
  light: 0.72,
  occlusion: 1.5,
  parts: {
    cabinet: "#3a2014",
    wall: "#8d6a33",
    flipper: "#d8bd85",
    skirt: "#a87d38",
    cap: c.gold,
    post: "#e0c89a",
    slingshot: c.gold,
    rail: "#d9b166",
    gate: c.gold,
    deck: c.gold,
    ornament: "#c2934a",
  },
  rim: "#7c5d28",
  backglass: {
    panel: c.navy,
    edge: "#a9813c",
    ink: c.pale,
    well: "#2c4274",
    font: "Georgia, 'Times New Roman', serif",
  },
  glow: c.amber,
  lit: { amber: c.amber, coral: "#ff7a4a", cyan: "#8fc4ff", white: "#fff1cf" },
  unlit: { amber: "#8a5a22", coral: "#6b3a25", cyan: "#2e4d78", white: "#8b7f66" },
  shade: { color: "#2b170e", opacity: 0.15, soft: 0.8 },
  print: { wordmark: "none", note: "none", drainLine: c.gold, glyph: "#2a1608" },
  tail: { color: "#ffe2a6", length: 16, width: 0.8, blend: "light" },
  picture: { url, card: url },
  faces: {
    url: `data:image/svg+xml,${encodeURIComponent(faces)}`,
    caps: [cap, cap, cap, cap],
  },
  paint: () => "",
};
