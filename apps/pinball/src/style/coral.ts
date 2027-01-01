import type { Point } from "../machine/types.ts";
import { n, seeded, svgPoint } from "./print.ts";
import type { Painting, Theme } from "./types.ts";

/**
 * Coral: a reef from above, in flat bays of colour that step from the pale
 * shallows by the player down to the deep, with corals branching in from both
 * sides, bubbles round the bumpers and a shoal under them. The rubber is
 * yellow and the cabinet sand.
 *
 * Its letters are Lilita One's, by Juan Montoreano, under the SIL Open Font
 * License.
 */

const c = {
  /** The bays, from the shallows. */
  bays: ["#e9d9ae", "#a9d8c0", "#5fbfb3", "#2c9d9e", "#17798a", "#115b75", "#0d4562"],
  red: "#ff7f6b",
  bubble: "#dff8f5",
  fish: "#fff4d6",
  yellow: "#ffd25e",
  foam: "#8ffff0",
};

/** Where each bay after the first begins, up the table. */
const SHORES = [2, 13, 27, 43, 61, 81];

/** A coral growing in from a side, its heading in radians. */
interface Coral {
  at: Point;
  heading: number;
  length: number;
  thick: number;
  color: string;
}

const CORALS: readonly Coral[] = [
  { at: [-26, 30], heading: 0.75, length: 5.4, thick: 1.3, color: c.red },
  { at: [-26, 52], heading: 0.35, length: 4.6, thick: 1.1, color: "#ffb199" },
  { at: [26, 34], heading: 2.4, length: 5.6, thick: 1.3, color: "#ff9d5c" },
  { at: [26, 57], heading: 2.8, length: 4.4, thick: 1.1, color: c.red },
  { at: [-26, 75], heading: 0.2, length: 3.6, thick: 0.9, color: "#e8619a" },
  { at: [26, 76], heading: 2.95, length: 3.4, thick: 0.9, color: "#e8619a" },
];

/** How many times a coral's branches fork. */
const FORKS = 4;

export const coral: Theme = {
  name: "Coral",
  word: "CORAL",
  letters: {
    outlines: {
      C: {
        width: 0.561,
        path: "M.449 -.495Q.444 -.495 .438 -.5Q.431 -.506 .407 -.512Q.384 -.519 .367 -.519Q.309 -.519 .274 -.478Q.238 -.437 .238 -.353Q.238 -.268 .275 -.227Q.311 -.186 .367 -.186Q.39 -.186 .418 -.193Q.447 -.199 .459 -.211Q.461 -.213 .467 -.213Q.473 -.213 .49 -.191Q.506 -.168 .52 -.132Q.534 -.095 .534 -.075Q.534 -.036 .474 -.013Q.414 .01 .332 .01Q.2 .01 .115 -.083Q.03 -.176 .03 -.346Q.03 -.515 .118 -.612Q.205 -.709 .336 -.709Q.409 -.709 .465 -.689Q.52 -.668 .52 -.633Q.52 -.598 .494 -.546Q.467 -.495 .449 -.495Z",
      },
      O: {
        width: 0.696,
        path: "M.348 .01Q.207 .01 .119 -.082Q.03 -.174 .03 -.351Q.03 -.527 .119 -.618Q.209 -.709 .35 -.709Q.492 -.709 .579 -.619Q.666 -.53 .666 -.349Q.666 -.167 .577 -.079Q.488 .01 .348 .01ZM.348 -.517Q.3 -.517 .268 -.473Q.235 -.429 .235 -.35Q.235 -.27 .266 -.228Q.297 -.185 .348 -.185Q.398 -.185 .429 -.228Q.461 -.271 .461 -.351Q.461 -.431 .428 -.474Q.396 -.517 .348 -.517Z",
      },
      R: {
        width: 0.59,
        path: "M.241 -.014Q.241 .002 .146 .002Q.05 .002 .05 -.013V-.665Q.05 -.7 .087 -.7H.278Q.541 -.7 .541 -.495Q.541 -.433 .517 -.383Q.493 -.332 .449 -.302L.575 -.092Q.567 -.068 .523 -.037Q.463 .006 .424 .006Q.385 .006 .366 -.022L.272 -.241H.241ZM.241 -.523V-.373H.246Q.341 -.373 .341 -.452Q.341 -.488 .323 -.506Q.304 -.523 .262 -.523Z",
      },
      A: {
        width: 0.655,
        path: "M.52 .002Q.433 .002 .426 -.026L.393 -.155H.234L.205 -.031Q.199 0 .109 0Q.061 0 .038 -.005Q.015 -.011 .015 -.014L.192 -.691Q.192 -.699 .329 -.699Q.466 -.699 .466 -.691L.639 -.013Q.639 -.006 .593 -.002Q.547 .002 .52 .002ZM.259 -.282H.364L.319 -.489H.313Z",
      },
      L: {
        width: 0.435,
        path: "M.04 -.059V-.681Q.04 -.702 .141 -.702Q.243 -.702 .243 -.681V-.191H.397Q.415 -.191 .422 -.144Q.425 -.121 .425 -.097Q.425 -.073 .422 -.048Q.414 0 .396 0H.088Q.066 0 .053 -.018Q.04 -.036 .04 -.059Z",
      },
    },
  },
  swatch: ["#2c9d9e", c.red, c.yellow],
  room: "#062433",
  light: 0.5,
  occlusion: 1.6,
  parts: {
    cabinet: "#d9c39a",
    wall: "#f3e6c6",
    flipper: "#ff6f5a",
    skirt: "#0c4a5c",
    cap: c.red,
    post: c.yellow,
    slingshot: "#ffe3a3",
    rail: "#d8f0ee",
    gate: c.foam,
    deck: c.foam,
  },
  glow: "#ffe9b0",
  lit: { amber: "#ffe08a", coral: "#ff8a70", cyan: c.foam, white: "#ffffff" },
  unlit: { amber: "#8a6a2c", coral: "#8c3a34", cyan: "#0c5560", white: "#3f7480" },
  shade: { color: "#0a3347", opacity: 0.96, soft: 0.7 },
  print: { wordmark: "#ffb199", note: "#9fd4d2", drainLine: c.red, glyph: "#fff1cf" },
  tail: { color: "#dffcf6", length: 16, width: 0.9, blend: "light" },
  paint,
};

/** The wavy line a bay begins at, from the left edge to the right. */
function shore(index: number, left: number, right: number): string {
  const waves = 5;
  const width = (right - left) / waves;
  const height = (j: number) => SHORES[index] + 3 * Math.sin(index * 2.1 + j * 1.9);
  let path = `L${svgPoint([left, height(0)])}`;
  for (let j = 0; j < waves; j++) {
    const swell = (j % 2 ? 1 : -1) * (4 + 1.5 * Math.sin(index * 1.7 + j));
    const end: Point = [left + width * (j + 1), height(j + 1)];
    path += `Q${svgPoint([end[0] - width / 2, end[1] + swell])} ${svgPoint(end)}`;
  }
  return path;
}

function branch(
  { at, heading, length, thick, color }: Coral,
  forks: number,
  random: () => number,
): string {
  const end: Point = [at[0] + Math.cos(heading) * length, at[1] + Math.sin(heading) * length];
  let out = `<path d="M${svgPoint(at)}L${svgPoint(end)}" stroke="${color}" stroke-width="${n(thick)}" stroke-linecap="round"/>`;
  if (forks === 0) {
    return out;
  }
  const count = forks > 2 || random() < 0.6 ? 2 : 3;
  for (let i = 0; i < count; i++) {
    out += branch(
      {
        at: end,
        heading: heading + (i - (count - 1) / 2) * 0.75 + (random() - 0.5) * 0.3,
        length: length * (0.72 + 0.12 * random()),
        thick: thick * 0.74,
        color,
      },
      forks - 1,
      random,
    );
  }
  return out;
}

function paint({ box, bumpers: { centre, spread } }: Painting): string {
  const [left, bottom] = box.min;
  const [right, top] = box.max;
  const random = seeded(11);
  const out: string[] = [
    `<rect x="${n(left)}" y="${n(-top)}" width="${n(right - left)}" height="${n(top - bottom)}" fill="${c.bays[0]}"/>`,
  ];
  SHORES.forEach((_, i) => {
    const line = shore(i, left, right);
    out.push(
      `<path d="M${svgPoint([left, top])}${line}L${svgPoint([right, top])}Z" fill="${c.bays[i + 1]}"/>`,
      `<path d="M${line.slice(1)}" fill="none" stroke="#ffffff" stroke-opacity="0.28" stroke-width="0.22"/>`,
    );
  });
  for (const each of CORALS) {
    out.push(`<g opacity="0.82">${branch(each, FORKS, random)}</g>`);
  }
  for (let i = 0; i < 70; i++) {
    const a = random() * Math.PI * 2;
    const reach = spread * (0.3 + 1.1 * Math.sqrt(random()));
    const x = centre[0] + reach * Math.cos(a);
    const y = centre[1] + reach * Math.sin(a);
    out.push(
      `<circle cx="${n(x)}" cy="${n(-y)}" r="${n(0.25 + random() * 0.9)}" fill="${c.bubble}" fill-opacity="0.12" stroke="${c.bubble}" stroke-opacity="0.6" stroke-width="0.14"/>`,
    );
  }
  for (let i = 0; i < 16; i++) {
    const at: Point = [-9 + 18 * random(), 30 + 13 * random()];
    const size = 0.8 + 0.5 * random();
    const turn = -24 + 8 * random();
    out.push(
      `<path transform="translate(${svgPoint(at)}) rotate(${n(turn)}) scale(${n(size)})" d="M-1.5 0Q0 -1 1.4 0L2.2 -.7L2.2 .7L1.4 0Q0 1 -1.5 0Z" fill="${c.fish}" opacity="0.85"/>`,
    );
  }
  return out.join("");
}
