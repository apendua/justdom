import { flipperTip, RAIL_RADIUS, slab } from "../machine/geometry.ts";
import type { Machine, Point, Rail } from "../machine/types.ts";
import { palette } from "../palette.ts";
import {
  cellMiddle,
  createField,
  type Field,
  FIELD_STEP,
  nearestPart,
  type Part,
  reaches,
} from "./field.ts";
import { lampHole, lampOutline } from "./shapes.ts";
import type { Lamp, Style, Tail } from "./types.ts";

/**
 * The comet style: a night-blue playfield with rings round the bumpers, a
 * scatter of stars and a comet, and lamps printed where the ball runs.
 *
 * Every lamp's place follows from the parts, by these rules, in this order.
 * A lamp never overlaps one placed before it, and every lamp but a halo
 * stands where the ball's middle can get to (`field.ts`).
 *
 * 1. A halo, a ring round every bumper and every post, lit by a hit on it.
 * 2. A channel is the gap beside a rail, measured square to the rail, from
 *    the rail's surface to the next part's, when the ball fits in it with
 *    no more than `CHANNEL_WIDEST` to spare. The style samples each rail on
 *    both sides once for every whole `ARROW_SPACING` of its length, and at
 *    least once, spread evenly along it. A channel between two rails both
 *    shorter than `LANE_RAIL` is a top lane: a round rollover goes in its
 *    middle, and the rollovers are numbered across the table from the left.
 *    Any other channel gets an arrow in its middle, pointing along the rail
 *    down the slope.
 * 3. Three arrows up the plunger lane, pointing up.
 * 4. Down the table's middle line, the line between the flipper pivots: the
 *    letters of `LETTERS` in a row, as high as they fit under the lowest
 *    bumper; under them a star; and under that, three arrows pointing up,
 *    spread between the star and the flippers' swing. A machine without
 *    room for one of these goes without it.
 *
 * The ball trails the comet's tail behind it while it moves fast (`TAIL`,
 * drawn by `trail.ts`'s rules).
 *
 * The art is printed from the same machine: the field, darker where the
 * ball cannot go, rings round the middle of the bumpers, a comet whose head
 * is the star and whose tail points at the bumpers, the stars, a strip
 * behind the top lanes, the apron under the drain with the style's name and
 * the machine's numbers, and every lamp unlit.
 */
export const comet: Style = (machine) => {
  const field = createField(machine);
  const lamps = placeLamps(machine, field);
  return {
    lamps,
    lit: palette.comet.lit,
    edge: palette.comet.shade,
    tail: TAIL,
    art: printArt(machine, field, lamps),
  };
};

/** The comet's own tail, on the ball: a sixth of a second at 90 frames. */
const TAIL: Tail = { color: palette.comet.tail, length: 16, width: 0.9 };

/** How far a bumper's halo stands outside its skirt, in centimetres. */
const BUMPER_HALO = 1.8;

/** How far a post's halo stands outside its rubber, in centimetres. */
const POST_HALO = 1.3;

/** How far apart a rail's channel is sampled, in centimetres. */
const ARROW_SPACING = 10;

/**
 * The widest gap beside a rail that is a channel, in centimetres past the
 * ball's own width.
 */
const CHANNEL_WIDEST = 3.3;

/** A rail shorter than this, in centimetres, is a top lane's. */
const LANE_RAIL = 12;

/** The least room left between a lamp and a part or another lamp. */
const LAMP_GAP = 0.8;

const ARROW_SIZE = 1.4;
const ROLLOVER_SIZE = 1.15;
const SHOOTER_SIZE = 0.9;
const LETTERS = "COMET";
const LETTER_SIZE = 1.45;
const LETTER_PITCH = 4;
const STAR_SIZE = 2.6;
const LADDER_SIZE = 1.4;

/** How far the search for a free row steps, in centimetres. */
const SEARCH_STEP = 0.5;

/** Whether a lamp of `size` at `at` overlaps a lamp placed already. */
function overlaps(lamps: Lamp[], at: Point, size: number): boolean {
  return lamps.some(
    (lamp) => Math.hypot(lamp.at[0] - at[0], lamp.at[1] - at[1]) < lamp.size + size + LAMP_GAP,
  );
}

/** Whether a lamp of `size` fits at `at`: clear of the parts and the lamps. */
function fits(field: Field, lamps: Lamp[], at: Point, size: number): boolean {
  return (
    reaches(field, at) &&
    nearestPart(field.parts, at).distance >= size + LAMP_GAP &&
    !overlaps(lamps, at, size)
  );
}

/** A rail's length, end to end along its points. */
function railLength(rail: Rail): number {
  let length = 0;
  for (let i = 1; i < rail.points.length; i++) {
    const [a, b] = [rail.points[i - 1], rail.points[i]];
    length += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return length;
}

/** The point `s` along a rail, and the unit run it lies on. */
function alongRail(rail: Rail, s: number): { at: Point; along: Point } {
  let left = s;
  for (let i = 1; i < rail.points.length; i++) {
    const [a, b] = [rail.points[i - 1], rail.points[i]];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (left <= length || i === rail.points.length - 1) {
      const t = Math.min(1, left / length);
      const along: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
      return { at: [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])], along };
    }
    left -= length;
  }
  return { at: rail.points[0], along: [1, 0] };
}

/**
 * The gap square to a rail from `at` on it, out along `out`: how wide it is
 * from the rail's surface to the next part's, and which part that is, or
 * null when nothing stands within a channel's width.
 */
function across(
  field: Field,
  railIndex: number,
  at: Point,
  out: Point,
): { width: number; part: Part } | null {
  const widest = 2 * field.machine.ballRadius + CHANNEL_WIDEST;
  const skip = (part: Part) => part.kind === "rail" && part.index === railIndex;
  for (let t = 0; t <= widest; t += 0.1) {
    const q: Point = [at[0] + out[0] * (RAIL_RADIUS + t), at[1] + out[1] * (RAIL_RADIUS + t)];
    const { distance, part } = nearestPart(field.parts, q, skip);
    if (part && distance <= 0.05) {
      return { width: t, part };
    }
  }
  return null;
}

function placeLamps(machine: Machine, field: Field): Lamp[] {
  const lamps: Lamp[] = [];
  const r = machine.ballRadius;

  // 1. Halos.
  machine.bumpers.forEach((bumper, index) =>
    lamps.push({
      kind: "hit",
      part: "bumper",
      index,
      shape: "ring",
      at: bumper.at,
      size: bumper.radius + BUMPER_HALO,
      angle: 0,
      color: "coral",
    }),
  );
  machine.posts.forEach((post, index) =>
    lamps.push({
      kind: "hit",
      part: "post",
      index,
      shape: "ring",
      at: post.at,
      size: post.radius + POST_HALO,
      angle: 0,
      color: "coral",
    }),
  );

  // 2. Channels beside the rails.
  const rollovers: Point[] = [];
  machine.rails.forEach((rail, railIndex) => {
    const length = railLength(rail);
    const samples = Math.max(1, Math.floor(length / ARROW_SPACING));
    for (let k = 0; k < samples; k++) {
      const { at, along } = alongRail(rail, ((k + 0.5) * length) / samples);
      for (const side of [1, -1]) {
        const out: Point = [-along[1] * side, along[0] * side];
        const gap = across(field, railIndex, at, out);
        if (!gap || gap.width < 2 * r) {
          continue;
        }
        const reach = RAIL_RADIUS + gap.width / 2;
        const middle: Point = [at[0] + out[0] * reach, at[1] + out[1] * reach];
        if (!reaches(field, middle)) {
          continue;
        }
        const otherRail = gap.part.kind === "rail" ? machine.rails[gap.part.index] : null;
        const lane =
          otherRail !== null && railLength(rail) < LANE_RAIL && railLength(otherRail) < LANE_RAIL;
        if (lane) {
          if (!overlaps(lamps, middle, ROLLOVER_SIZE) && !rollovers.some((p) => near(p, middle))) {
            rollovers.push(middle);
          }
          continue;
        }
        const size = Math.min(ARROW_SIZE, gap.width / 2 - LAMP_GAP / 2);
        if (overlaps(lamps, middle, size)) {
          continue;
        }
        // Down the slope: the way along the rail whose y falls.
        const down = along[1] <= 0 ? along : ([-along[0], -along[1]] as Point);
        lamps.push({
          kind: "pass",
          shape: "arrow",
          at: middle,
          size,
          angle: (Math.atan2(down[1], down[0]) * 180) / Math.PI,
          color: "cyan",
        });
      }
    }
  });
  rollovers
    .sort((a, b) => a[0] - b[0])
    .forEach((at, index) =>
      lamps.push({
        kind: "lane",
        index,
        shape: "circle",
        at,
        size: ROLLOVER_SIZE,
        angle: 0,
        color: "amber",
      }),
    );

  // 3. The plunger lane.
  const { rest, laneTop } = machine.plunger;
  for (const share of [0.55, 0.7, 0.85]) {
    const at: Point = [rest[0], rest[1] + (laneTop - rest[1]) * share];
    if (fits(field, lamps, at, SHOOTER_SIZE)) {
      lamps.push({
        kind: "pass",
        shape: "arrow",
        at,
        size: SHOOTER_SIZE,
        angle: 90,
        color: "amber",
      });
    }
  }

  // 4. The middle line.
  const [left, right] = machine.flippers;
  const middleX = (left.pivot[0] + right.pivot[0]) / 2;
  const swingTop = Math.max(
    ...machine.flippers.flatMap((flipper) => [
      flipper.pivot[1] + flipper.baseRadius,
      flipperTip(flipper, flipper.rest)[1] + flipper.tipRadius,
      flipperTip(flipper, flipper.raised)[1] + flipper.tipRadius,
    ]),
  );
  const lowestBumper = Math.min(
    ...machine.bumpers.map((bumper) => bumper.at[1] - bumper.radius - BUMPER_HALO),
  );
  const top = Number.isFinite(lowestBumper) ? lowestBumper : machine.length * 0.6;

  let below = top;
  const row = (y: number): Point[] =>
    [...LETTERS].map((_, i) => [middleX + (i - (LETTERS.length - 1) / 2) * LETTER_PITCH, y]);
  for (let y = top - LETTER_SIZE - LAMP_GAP; y > swingTop + 10; y -= SEARCH_STEP) {
    const spots = row(y);
    if (spots.every((at) => fits(field, lamps, at, LETTER_SIZE))) {
      spots.forEach((at, index) =>
        lamps.push({
          kind: "letter",
          index,
          glyph: LETTERS[index],
          shape: "letter",
          at,
          size: LETTER_SIZE,
          angle: 0,
          color: "amber",
        }),
      );
      below = y - LETTER_SIZE;
      break;
    }
  }
  for (let y = below - STAR_SIZE - LAMP_GAP; y > swingTop + 6; y -= SEARCH_STEP) {
    const at: Point = [middleX, y];
    if (fits(field, lamps, at, STAR_SIZE)) {
      lamps.push({ kind: "pass", shape: "star", at, size: STAR_SIZE, angle: 90, color: "white" });
      below = y - STAR_SIZE;
      break;
    }
  }
  const floor = swingTop + LAMP_GAP;
  const span = below - LAMP_GAP - floor;
  if (span >= 3 * 2 * LADDER_SIZE) {
    for (let k = 0; k < 3; k++) {
      const at: Point = [middleX, floor + ((k + 0.5) * span) / 3];
      if (fits(field, lamps, at, LADDER_SIZE)) {
        lamps.push({
          kind: "pass",
          shape: "arrow",
          at,
          size: LADDER_SIZE,
          angle: 90,
          color: "coral",
        });
      }
    }
  }
  return lamps;
}

function near(a: Point, b: Point): boolean {
  return Math.hypot(a[0] - b[0], a[1] - b[1]) < 2 * ROLLOVER_SIZE + LAMP_GAP;
}

// ---- The print ----

const n = (v: number) => v.toFixed(2);
/** A drawing point in the SVG's frame, where `y` runs down the page. */
const svgPoint = ([x, y]: Point) => `${n(x)} ${n(-y)}`;

/** A lamp's outline, placed, as SVG path data. */
function lampPath(lamp: Lamp): string {
  const c = Math.cos((lamp.angle * Math.PI) / 180);
  const s = Math.sin((lamp.angle * Math.PI) / 180);
  const place = ([x, y]: Point): Point => [
    lamp.at[0] + lamp.size * (x * c - y * s),
    lamp.at[1] + lamp.size * (x * s + y * c),
  ];
  const loop = (points: Point[]) => `M${points.map((p) => svgPoint(place(p))).join("L")}Z`;
  const hole = lampHole(lamp.shape);
  return loop(lampOutline(lamp.shape)) + (hole ? loop(hole) : "");
}

/** A small seeded generator, so the same machine prints the same stars. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

function printArt(machine: Machine, field: Field, lamps: readonly Lamp[]): string {
  const c = palette.comet;
  const box = slab(machine);
  const width = box.max[0] - box.min[0];
  const height = box.max[1] - box.min[1];
  const out: string[] = [];
  const add = (s: string) => out.push(s);

  add(
    // A width and a height as well as the view box, so the document has a
    // size of its own when a browser draws it as an image: Firefox draws an
    // SVG without one as nothing.
    `<svg xmlns="http://www.w3.org/2000/svg" width="${n(width)}" height="${n(height)}" viewBox="${n(box.min[0])} ${n(-box.max[1])} ${n(width)} ${n(height)}">`,
  );
  add(
    `<defs><linearGradient id="field" x1="0" y1="1" x2="0" y2="0">` +
      `<stop offset="0" stop-color="${c.fieldNear}"/><stop offset="0.55" stop-color="${c.fieldMid}"/>` +
      `<stop offset="1" stop-color="${c.fieldFar}"/></linearGradient>` +
      `<radialGradient id="cluster"><stop offset="0" stop-color="${c.cluster}" stop-opacity="0.55"/>` +
      `<stop offset="1" stop-color="${c.cluster}" stop-opacity="0"/></radialGradient>` +
      `<filter id="soft" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="1.2"/></filter></defs>`,
  );
  add(
    `<rect x="${n(box.min[0])}" y="${n(-box.max[1])}" width="${n(width)}" height="${n(height)}" fill="url(#field)"/>`,
  );

  // Rings round the middle of the bumpers, and a glow under them.
  const bumpers = machine.bumpers;
  const centre: Point | null =
    bumpers.length > 0
      ? [
          bumpers.reduce((sum, b) => sum + b.at[0], 0) / bumpers.length,
          bumpers.reduce((sum, b) => sum + b.at[1], 0) / bumpers.length,
        ]
      : null;
  if (centre) {
    const spread = Math.max(
      ...bumpers.map((b) => Math.hypot(b.at[0] - centre[0], b.at[1] - centre[1]) + b.radius),
    );
    add(
      `<circle cx="${n(centre[0])}" cy="${n(-centre[1])}" r="${n(spread + 10)}" fill="url(#cluster)"/>`,
    );
    for (const [extra, dash] of [
      [3.5, "0.6 1.2"],
      [9, "2 1.4"],
    ] as const) {
      add(
        `<circle cx="${n(centre[0])}" cy="${n(-centre[1])}" r="${n(spread + extra)}" fill="none" stroke="${c.ring}" stroke-width="0.22" stroke-dasharray="${dash}"/>`,
      );
    }
  }

  // The comet: three strands from the star, the longest towards the bumpers.
  const star = lamps.find((lamp) => lamp.shape === "star");
  if (star && centre) {
    const dx = centre[0] - star.at[0];
    const dy = centre[1] - star.at[1];
    const length = Math.hypot(dx, dy) * 0.6;
    const heading = Math.atan2(dy, dx);
    const strands = [
      [0, 1, 2.4, 0.9],
      [-0.35, 0.8, 1.6, 0.6],
      [0.3, 0.75, 1.4, 0.5],
    ];
    strands.forEach(([turn, share, thick, opacity], i) => {
      const a = heading + turn;
      const end: Point = [
        star.at[0] + Math.cos(a) * length * share,
        star.at[1] + Math.sin(a) * length * share,
      ];
      const side: Point = [-Math.sin(a) * thick, Math.cos(a) * thick];
      const mid = (k: number, w: number): Point => [
        star.at[0] + (end[0] - star.at[0]) * k + side[0] * w,
        star.at[1] + (end[1] - star.at[1]) * k + side[1] * w,
      ];
      // The tail fades from the head to the strand's end.
      add(
        `<linearGradient id="tail${i}" gradientUnits="userSpaceOnUse" x1="${n(star.at[0])}" y1="${n(-star.at[1])}" x2="${n(end[0])}" y2="${n(-end[1])}">` +
          `<stop offset="0" stop-color="${c.tail}" stop-opacity="0.55"/>` +
          `<stop offset="1" stop-color="${c.tail}" stop-opacity="0"/></linearGradient>`,
      );
      add(
        `<path d="M${svgPoint(mid(0, 0.25))}Q${svgPoint(mid(0.5, 1))} ${svgPoint(end)}Q${svgPoint(mid(0.55, -0.4))} ${svgPoint(mid(0, -0.25))}Z" fill="url(#tail${i})" opacity="${opacity}"/>`,
      );
    });
  }

  // Stars, where the ball covers the field and nothing else is printed.
  const random = seeded(7);
  let covered = 0;
  for (let i = 0; i < field.cover.length; i++) {
    covered += field.cover[i];
  }
  const wanted = Math.round((covered * FIELD_STEP * FIELD_STEP) / 45);
  for (let tries = 0, placed = 0; placed < wanted && tries < wanted * 6; tries++) {
    const cell = Math.floor(random() * field.cover.length);
    const at = cellMiddle(field, cell);
    const radius = 0.08 + random() * 0.16;
    const opacity = 0.25 + random() * 0.5;
    if (!field.cover[cell] || field.clearance[cell] < 0.8 || at[1] < machine.drain) {
      continue;
    }
    if (
      lamps.some((lamp) => Math.hypot(lamp.at[0] - at[0], lamp.at[1] - at[1]) < lamp.size + 0.6)
    ) {
      continue;
    }
    add(
      `<circle cx="${n(at[0])}" cy="${n(-at[1])}" r="${n(radius)}" fill="${c.star}" opacity="${n(opacity)}"/>`,
    );
    placed++;
  }

  // A strip behind the top lanes.
  const rollovers = lamps.filter((lamp) => lamp.kind === "lane");
  if (rollovers.length > 0) {
    const xs = rollovers.map((lamp) => lamp.at[0]);
    const ys = rollovers.map((lamp) => lamp.at[1]);
    const pad = 3.2;
    add(
      `<rect x="${n(Math.min(...xs) - pad)}" y="${n(-(Math.max(...ys) + pad))}" width="${n(Math.max(...xs) - Math.min(...xs) + 2 * pad)}" height="${n(Math.max(...ys) - Math.min(...ys) + 2 * pad)}" fill="${c.laneStrip}" opacity="0.6"/>`,
    );
  }

  // Shade where the ball cannot go, one run of cells at a time, softened.
  const runs: string[] = [];
  for (let row = 0; row < field.rows; row++) {
    let start = -1;
    for (let column = 0; column <= field.columns; column++) {
      const open = column < field.columns && !field.cover[row * field.columns + column];
      if (open && start < 0) {
        start = column;
      } else if (!open && start >= 0) {
        const x = field.origin[0] + (start - 0.5) * FIELD_STEP;
        const y = field.origin[1] + (row + 0.5) * FIELD_STEP;
        runs.push(
          `<rect x="${n(x)}" y="${n(-y)}" width="${n((column - start) * FIELD_STEP)}" height="${n(FIELD_STEP)}"/>`,
        );
        start = -1;
      }
    }
  }
  add(`<g fill="${c.shade}" opacity="0.92" filter="url(#soft)">${runs.join("")}</g>`);

  // The apron, under the drain line.
  add(
    `<rect x="${n(box.min[0])}" y="${n(-machine.drain)}" width="${n(width)}" height="${n(machine.drain - box.min[1])}" fill="${c.shade}" opacity="0.55"/>`,
  );
  const [left, right] = machine.flippers;
  const leftTip = flipperTip(left, left.rest);
  const rightTip = flipperTip(right, right.rest);
  const lineY = Math.min(leftTip[1], rightTip[1]) - 2.2;
  add(
    `<line x1="${n(leftTip[0])}" y1="${n(-lineY)}" x2="${n(rightTip[0])}" y2="${n(-lineY)}" stroke="${c.drainLine}" stroke-width="0.15" stroke-dasharray="0.5 0.5" opacity="0.5"/>`,
  );
  const apronY = (machine.drain + Math.min(left.pivot[1], right.pivot[1])) / 2 - 1;
  const wordX = (-machine.width / 2 + leftTip[0]) / 2;
  const noteX = (machine.width / 2 + rightTip[0]) / 2;
  add(
    `<text x="${n(wordX)}" y="${n(-apronY)}" font-family="Impact, 'Arial Black', sans-serif" font-size="3.1" fill="${c.wordmark}" opacity="0.9" text-anchor="middle">COMET</text>`,
  );
  add(
    `<text x="${n(noteX)}" y="${n(-apronY)}" font-family="monospace" font-size="1.3" fill="${c.note}" text-anchor="middle">${machine.balls} BALLS · ${machine.tilt}°</text>`,
  );

  // Every lamp, unlit.
  for (const lamp of lamps) {
    add(
      `<path d="${lampPath(lamp)}" fill="${c.unlit[lamp.color]}" fill-rule="evenodd" stroke="#000" stroke-opacity="0.5" stroke-width="0.08"/>`,
    );
    if (lamp.kind === "letter") {
      add(
        `<text x="${n(lamp.at[0])}" y="${n(-lamp.at[1] + lamp.size * 0.38)}" font-family="Impact, 'Arial Black', sans-serif" font-size="${n(lamp.size * 1.07)}" fill="${c.glyph}" text-anchor="middle">${lamp.glyph}</text>`,
      );
    }
  }
  add("</svg>");
  return out.join("");
}
