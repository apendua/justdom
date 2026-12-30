import type { Point } from "../machine/types.ts";
import { n, seeded, svgPoint } from "./print.ts";
import type { Painting, Theme } from "./types.ts";

/**
 * Ember: plates of black basalt over molten rock, whose joints glow hotter
 * the nearer they are to the bumpers, with sparks over all of it. The rubber
 * is yellow and orange and the cabinet black.
 *
 * Its letters are Bungee's, by The Bungee Project Authors, under the SIL Open
 * Font License.
 */

const c = {
  plates: ["#1d1518", "#231a1c", "#2a1e1f", "#191215"],
  spark: "#ffc15a",
  yellow: "#ffb02e",
  orange: "#ff5a22",
  pale: "#ffe9a8",
};

/** The colour of the joint round a plate, by how hot it is from 0 to 1. */
function joint(heat: number): string {
  if (heat > 0.78) {
    return "#ffb84a";
  }
  if (heat > 0.58) {
    return "#f2701f";
  }
  return heat > 0.36 ? "#a8330f" : "#4f1a10";
}

export const ember: Theme = {
  name: "Ember",
  word: "EMBER",
  letters: {
    outlines: {
      E: {
        width: 0.654,
        path: "M.569 0H.105Q.069 0 .069 -.036V-.684Q.069 -.72 .105 -.72H.569Q.605 -.72 .605 -.684V-.567Q.605 -.531 .569 -.531H.293V-.454H.488Q.524 -.454 .524 -.418V-.311Q.524 -.275 .488 -.275H.293V-.189H.569Q.605 -.189 .605 -.153V-.036Q.605 0 .569 0Z",
      },
      M: {
        width: 0.849,
        path: "M.254 0H.105Q.069 0 .069 -.036V-.684Q.069 -.72 .105 -.72H.266Q.296 -.72 .312 -.69L.402 -.527Q.407 -.518 .411 -.514Q.414 -.51 .42 -.51H.429Q.435 -.51 .439 -.514Q.442 -.518 .447 -.527L.536 -.69Q.552 -.72 .582 -.72H.744Q.78 -.72 .78 -.684V-.036Q.78 0 .744 0H.59Q.554 0 .554 -.036V-.388L.495 -.279Q.478 -.247 .442 -.247H.402Q.366 -.247 .349 -.279L.29 -.388V-.036Q.29 0 .254 0Z",
      },
      B: {
        width: 0.725,
        path: "M.489 0H.105Q.069 0 .069 -.036V-.684Q.069 -.72 .105 -.72H.424Q.522 -.72 .569 -.683Q.616 -.646 .616 -.567V-.519Q.616 -.436 .557 -.411Q.622 -.405 .653 -.368Q.683 -.33 .683 -.256V-.164Q.683 -.08 .636 -.04Q.589 0 .489 0ZM.294 -.288V-.17H.424Q.462 -.17 .462 -.21V-.249Q.462 -.288 .424 -.288ZM.294 -.55V-.442H.379Q.417 -.442 .417 -.482V-.51Q.417 -.55 .379 -.55Z",
      },
      R: {
        width: 0.743,
        path: "M.259 0H.105Q.069 0 .069 -.036V-.684Q.069 -.72 .105 -.72H.438Q.513 -.72 .556 -.699Q.599 -.678 .617 -.641Q.635 -.603 .635 -.553V-.507Q.635 -.465 .623 -.436Q.611 -.407 .579 -.393Q.634 -.387 .667 -.349Q.7 -.311 .7 -.248V-.036Q.7 0 .664 0H.509Q.473 0 .473 -.036V-.189Q.473 -.212 .465 -.222Q.456 -.232 .435 -.232H.295V-.036Q.295 0 .259 0ZM.295 -.54V-.412H.37Q.396 -.412 .405 -.425Q.414 -.439 .414 -.459V-.493Q.414 -.513 .405 -.526Q.396 -.54 .37 -.54Z",
      },
    },
  },
  swatch: ["#a8330f", c.orange, c.yellow],
  room: "#0a0506",
  light: 1,
  occlusion: 2.5,
  parts: {
    cabinet: "#171214",
    wall: "#4a3b3a",
    flipper: c.yellow,
    skirt: "#1a1214",
    cap: "#ff4d1c",
    post: c.yellow,
    slingshot: "#f2c078",
    rail: "#c9a68a",
    gate: c.pale,
    deck: c.pale,
  },
  glow: "#ff9a4a",
  lit: { amber: "#ffc84a", coral: c.orange, cyan: c.pale, white: "#fff3d6" },
  unlit: { amber: "#4a3212", coral: "#4d1a0e", cyan: "#51401f", white: "#4b3f38" },
  shade: { color: "#0b0708", opacity: 0.94, soft: 0.7 },
  print: { wordmark: "#ff8a2b", note: "#a3816f", drainLine: "#ffd05a", glyph: "#c08a4a" },
  tail: { color: "#ff9a3d", length: 16, width: 0.9, blend: "light" },
  paint,
};

/** How far apart the plates' corners stand, across and up. */
const CORNER_ACROSS = 3.1;
const CORNER_UP = 1.8;

/** A plate's corners from its middle, in corners across and up. */
const PLATE: readonly Point[] = [
  [-2, 0],
  [-1, 3],
  [1, 3],
  [2, 0],
  [1, -3],
  [-1, -3],
];

function paint({ box, bumpers: { centre, spread } }: Painting): string {
  const random = seeded(11);
  const out: string[] = [];
  // Each corner is moved a little once, and shared by the plates that meet
  // at it.
  const corners = new Map<string, Point>();
  const corner = (i: number, j: number): Point => {
    const key = `${i} ${j}`;
    let at = corners.get(key);
    if (!at) {
      at = [i * CORNER_ACROSS + (random() - 0.5) * 2, j * CORNER_UP + (random() - 0.5) * 1.7];
      corners.set(key, at);
    }
    return at;
  };
  const polygon = (points: readonly Point[], paint: string) =>
    `<polygon points="${points.map(svgPoint).join(" ")}" ${paint}/>`;
  for (let row = -3; row < 42; row++) {
    for (let column = -8; column < 9; column++) {
      const across = column * 6 + (row % 2 ? 3 : 0);
      const plate = PLATE.map(([i, j]) => corner(across + i, row * 3 + j));
      const x = plate.reduce((sum, p) => sum + p[0], 0) / plate.length;
      const y = plate.reduce((sum, p) => sum + p[1], 0) / plate.length;
      const away = Math.hypot(x - centre[0], (y - centre[1]) * 0.8);
      const heat = Math.max(0, 1 - away / (spread + 30));
      // The hotter the joints, the wider: the plate's top is cut in further.
      const top = 0.94 - heat * 0.12;
      out.push(
        polygon(plate, `fill="${joint(heat)}" opacity="${n(0.35 + 0.65 * heat)}"`),
        polygon(
          plate.map((p): Point => [x + (p[0] - x) * top, y + (p[1] - y) * top]),
          `fill="${c.plates[Math.floor(random() * c.plates.length)]}"`,
        ),
      );
    }
  }
  out.push(
    `<radialGradient id="hot"><stop offset="0" stop-color="#ff7a22" stop-opacity="0.5"/><stop offset="1" stop-color="${c.orange}" stop-opacity="0"/></radialGradient>`,
    `<circle cx="${n(centre[0])}" cy="${n(-centre[1])}" r="${n(spread + 16)}" fill="url(#hot)"/>`,
  );
  for (let i = 0; i < 120; i++) {
    const x = box.min[0] + random() * (box.max[0] - box.min[0]);
    const y = random() * box.max[1];
    out.push(
      `<circle cx="${n(x)}" cy="${n(-y)}" r="${n(0.08 + 0.2 * random())}" fill="${c.spark}" opacity="${n(0.3 + 0.6 * random())}"/>`,
    );
  }
  return out.join("");
}
