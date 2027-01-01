import { DEGREES } from "../machine/geometry.ts";
import type { Point } from "../machine/types.ts";
import { n, svgPoint } from "./print.ts";
import type { Painting, Theme, Turning } from "./types.ts";

/**
 * Tulip: a pale field of flower rows fanning up from the drain, with a
 * mill's sails turning round the bumpers and a tulip over each flipper. The
 * parts are the blue and white of Delft tiles, and everywhere the ball cannot
 * go is leaf green.
 *
 * Its letters are Chango's, by Fontstage, under the SIL Open Font License.
 */

const c = {
  paper: "#f6eedb",
  white: "#fbf6e9",
  delft: "#24508f",
  leaf: "#2f7d4f",
  red: "#c8324f",
};

/** The rows' colours in turn, some left as bare paper. */
const ROWS = ["#e4572e", "#f6b22d", "#f08aa6", c.paper, c.red, "#f7cf5e", "#8d6cab", c.paper];

export const tulip: Theme = {
  name: "Tulip",
  word: "TULIP",
  letters: {
    outlines: {
      T: {
        width: 0.838,
        path: "M.629 -.061Q.628 -.039 .61 -.021Q.592 -.002 .562 0Q.505 .004 .425 .004Q.345 .004 .278 0Q.248 -.002 .23 -.021Q.212 -.039 .211 -.061Q.208 -.213 .208 -.321Q.208 -.428 .209 -.478Q.209 -.516 .175 -.516H.085Q.064 -.516 .051 -.526Q.038 -.536 .037 -.561Q.035 -.586 .035 -.613Q.035 -.64 .037 -.659Q.038 -.679 .053 -.69Q.067 -.7 .084 -.7Q.214 -.702 .436 -.702Q.658 -.702 .754 -.7Q.771 -.699 .786 -.689Q.8 -.679 .802 -.659Q.803 -.64 .803 -.614Q.803 -.588 .802 -.564Q.799 -.519 .753 -.519H.663Q.629 -.519 .629 -.484Q.632 -.358 .632 -.256Q.632 -.154 .629 -.061Z",
      },
      U: {
        width: 0.885,
        path: "M.448 -.595 .446 -.504V-.311Q.446 -.269 .472 -.246Q.498 -.223 .533 -.223Q.568 -.223 .594 -.246Q.619 -.269 .619 -.311V-.609Q.619 -.656 .631 -.678Q.644 -.7 .686 -.7H.778Q.81 -.7 .822 -.681Q.845 -.647 .845 -.418Q.845 -.343 .843 -.303Q.84 -.222 .805 -.159Q.771 -.095 .717 -.057Q.608 .02 .47 .02Q.288 .02 .169 -.065Q.109 -.108 .074 -.179Q.04 -.251 .039 -.346Q.038 -.393 .038 -.485Q.038 -.576 .041 -.617Q.043 -.657 .057 -.679Q.07 -.7 .111 -.7H.378Q.418 -.7 .431 -.679Q.448 -.652 .448 -.595Z",
      },
      L: {
        width: 0.858,
        path: "M.477 -.459 .476 -.259Q.476 -.215 .49 -.194Q.503 -.172 .546 -.172H.799Q.845 -.171 .845 -.102Q.845 -.049 .832 -.025Q.819 -.001 .779 0Q.638 .004 .5 .004Q.362 .004 .148 .002Q.112 .002 .089 -.015Q.067 -.033 .064 -.064Q.056 -.151 .056 -.339Q.056 -.526 .06 -.592Q.065 -.657 .079 -.679Q.093 -.7 .134 -.7H.402Q.444 -.7 .458 -.678Q.471 -.656 .474 -.607Q.477 -.558 .477 -.459Z",
      },
      I: {
        width: 0.544,
        path: "M.138 -.7H.406Q.448 -.7 .462 -.679Q.475 -.658 .48 -.593Q.484 -.527 .484 -.339Q.484 -.15 .476 -.062Q.473 -.039 .456 -.021Q.438 -.003 .409 -.001Q.352 .003 .277 .003Q.202 .003 .135 -.001Q.106 -.003 .088 -.021Q.071 -.039 .068 -.062Q.06 -.15 .06 -.339Q.06 -.527 .065 -.593Q.069 -.658 .083 -.679Q.096 -.7 .138 -.7Z",
      },
      P: {
        width: 0.894,
        path: "M.473 -.129V-.045Q.473 -.002 .414 .001Q.356 .004 .287 .004Q.219 .004 .131 -.001Q.102 -.003 .085 -.021Q.067 -.039 .064 -.062Q.056 -.15 .056 -.339Q.056 -.527 .062 -.613Q.068 -.699 .149 -.7Q.242 -.702 .348 -.702Q.454 -.702 .578 -.699Q.701 -.696 .779 -.606Q.857 -.516 .857 -.408Q.857 -.3 .788 -.23Q.719 -.16 .586 -.16H.508Q.495 -.16 .484 -.151Q.473 -.142 .473 -.129ZM.472 -.491 .474 -.306Q.474 -.287 .495 -.287Q.557 -.287 .593 -.322Q.628 -.356 .628 -.403Q.628 -.45 .595 -.484Q.561 -.518 .496 -.518Q.472 -.518 .472 -.491Z",
      },
    },
  },
  swatch: [c.paper, "#d8344a", c.delft],
  room: "#dfe9ee",
  light: 0.5,
  occlusion: 1.2,
  parts: {
    cabinet: c.delft,
    wall: c.white,
    flipper: c.delft,
    skirt: c.white,
    cap: "#d8344a",
    post: "#e4572e",
    slingshot: c.delft,
    rail: "#8fa3b8",
    gate: c.delft,
    deck: "#5aa0ff",
  },
  glow: "#ffe08a",
  lit: { amber: "#ffc531", coral: "#ff6a4d", cyan: "#5aa0ff", white: "#ffffff" },
  unlit: { amber: "#a8720f", coral: "#a32a3a", cyan: c.delft, white: "#5c7fae" },
  shade: { color: c.leaf, opacity: 1, soft: 0.7 },
  print: { wordmark: c.white, note: "#d9ecd8", drainLine: c.red, glyph: c.white },
  tail: { color: c.delft, length: 16, width: 0.9, blend: "ink" },
  paint,
  turning,
};

/** Where the rows meet, far under the drain, and how far up they run. */
const ROWS_MEET: Point = [0, -46];
const ROWS_REACH = 230;
const ROW_COUNT = 30;
/** The angles the rows fan between, in degrees. */
const FAN_FROM = 48;
const FAN = 84;

/** How far the mill's ring stands from the middle of the bumpers. */
const millRadius = (spread: number) => spread + 7;

/** A sail's slats: where the first stands, how far apart and how thick. */
const SLATS_FROM = 3;
const SLAT_STEP = 1.7;
const SLAT = 0.22;
/** The two rows of cells between a sail's slats, across the sail. */
const CELL_ROWS = [
  [0.3, 1.9],
  [2.14, 3.6],
] as const;
/** A sail's far side, across it. */
const SAIL_WIDTH = 3.84;

/**
 * One sail of the mill in the direction of +x from its hub, as an outline
 * and the cells cut out of it: the spar, and the lattice hung from one side
 * of it. The cells run the other way round from the outline, so they are
 * holes by either fill rule.
 */
function sail(length: number): Point[][] {
  const slats = Math.ceil((length - SLATS_FROM) / SLAT_STEP);
  const slat = (i: number) => SLATS_FROM + i * SLAT_STEP;
  const end = slat(slats - 1) + SLAT;
  const loops: Point[][] = [
    [
      [1.5, -0.3],
      [length + 1, -0.3],
      [length + 1, 0.3],
      [end, 0.3],
      [end, SAIL_WIDTH],
      [SLATS_FROM, SAIL_WIDTH],
      [SLATS_FROM, 0.3],
      [1.5, 0.3],
    ],
  ];
  for (let i = 0; i < slats - 1; i++) {
    const [from, to] = [slat(i) + SLAT, slat(i + 1)];
    for (const [top, bottom] of CELL_ROWS) {
      loops.push([
        [from, top],
        [from, bottom],
        [to, bottom],
        [to, top],
      ]);
    }
  }
  return loops;
}

/** The mill's four sails, a quarter of a turn apart, as one path. */
function sails(length: number): string {
  let loops = sail(length);
  const out: string[] = [];
  for (let i = 0; i < 4; i++) {
    out.push(...loops.map((loop) => `M${loop.map(([x, y]) => `${n(x)} ${n(y)}`).join("L")}Z`));
    loops = loops.map((loop) => loop.map(([x, y]): Point => [-y, x]));
  }
  return out.join("");
}

function turning({ bumpers: { centre, spread } }: Painting): Turning {
  const length = millRadius(spread) - 3.4;
  return {
    at: centre,
    reach: length + 1,
    path: sails(length),
    color: c.delft,
    opacity: 0.6,
    from: 22,
    seconds: 40,
  };
}

const flower = (at: Point, color: string, turn: number) =>
  `<g transform="translate(${svgPoint(at)}) rotate(${turn}) scale(.8)">` +
  `<path d="M0 0Q.3 3 0 6" stroke="${c.leaf}" stroke-width=".45" fill="none"/>` +
  `<path d="M0 5Q-2.6 3.4 -2.4 0Q-.6 1.6 0 5M0 5Q2.6 3.4 2.4 0Q.6 1.6 0 5" fill="${c.leaf}"/>` +
  `<path d="M-1.7 -3.6Q-1 -3 -.85 -2.2Q-.4 -3.4 0 -4.2Q.4 -3.4 .85 -2.2Q1 -3 1.7 -3.6Q2.3 .4 0 .5Q-2.3 .4 -1.7 -3.6Z" fill="${color}"/></g>`;

function paint({ box, bumpers: { centre, spread } }: Painting): string {
  const [left, bottom] = box.min;
  const [right, top] = box.max;
  const out: string[] = [
    `<rect x="${n(left)}" y="${n(-top)}" width="${n(right - left)}" height="${n(top - bottom)}" fill="${c.paper}"/>`,
  ];
  const far = (degrees: number): Point => [
    ROWS_MEET[0] + ROWS_REACH * Math.cos(degrees * DEGREES),
    ROWS_MEET[1] + ROWS_REACH * Math.sin(degrees * DEGREES),
  ];
  for (let i = 0; i < ROW_COUNT; i++) {
    // Each row takes four fifths of its share, and the path between the rest.
    const from = FAN_FROM + (FAN * i) / ROW_COUNT;
    const to = FAN_FROM + (FAN * (i + 0.8)) / ROW_COUNT;
    out.push(
      `<path d="M${[ROWS_MEET, far(from), far(to)].map(svgPoint).join("L")}Z" fill="${ROWS[i % ROWS.length]}" opacity="0.62"/>`,
    );
  }
  // A clearing in the middle, so the lamps and the ball stand out over it.
  out.push(`<ellipse cx="0" cy="-34" rx="17" ry="25" fill="${c.paper}" opacity="0.9"/>`);
  const mill = millRadius(spread);
  const [x, y] = svgPoint(centre).split(" ");
  out.push(
    `<circle cx="${x}" cy="${y}" r="${n(mill)}" fill="${c.white}" fill-opacity="0.93" stroke="${c.delft}" stroke-width="0.5"/>`,
    `<circle cx="${x}" cy="${y}" r="${n(mill - 1.4)}" fill="none" stroke="${c.delft}" stroke-width="0.16"/>`,
  );
  out.push(flower([-10, 30], "#f0a01d", -10), flower([10, 30], "#8d6cab", 10));
  return out.join("");
}
