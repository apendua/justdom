import { onPlayfield, RAIL_RADIUS, swingTop } from "../machine/geometry.ts";
import type { Insert, Machine, Point, Rail } from "../machine/types.ts";
import { type Field, nearestPart, type Part, reaches } from "./field.ts";
import type { Lamp } from "./types.ts";

/**
 * Where a table's lamps go, in every theme. Each lamp's place follows from
 * the parts, by these rules, in this order. A lamp never overlaps one placed
 * before it, and every lamp but a halo stands where the ball's middle can
 * get to (`field.ts`). What stands on a deck has none, since the lamps are the
 * playfield's.
 *
 * 1. A halo, a ring round every bumper and every post, lit by a hit on it.
 * 2. A channel is the gap beside a rail, measured square to the rail, from
 *    the rail's surface to the next part's, when the ball fits in it with
 *    no more than `CHANNEL_WIDEST` to spare. The rules sample each rail on
 *    both sides once for every whole `ARROW_SPACING` of its length, and at
 *    least once, spread evenly along it. A channel between two rails both
 *    shorter than `LANE_RAIL` is a top lane: a round rollover goes in its
 *    middle, and the rollovers are numbered across the table from the left.
 *    Any other channel gets an arrow in its middle, pointing along the rail
 *    down the slope.
 * 3. Three arrows up the plunger lane, pointing up.
 * 4. Down the table's middle line, the line between the flipper pivots: the
 *    letters of the theme's word in a row, as high as they fit under the
 *    lowest bumper; under them a star; and under that, three arrows pointing
 *    up, spread between the star and the flippers' swing. A machine without
 *    room for one of these goes without it.
 *
 * A machine that places lamps of its own (`Machine.inserts`) has those in place
 * of the posts' halos, rules 2 and 3, and the star and the arrows of rule 4.
 */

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

export function placeLamps(machine: Machine, field: Field, word: string): Lamp[] {
  const lamps: Lamp[] = [];
  const r = machine.ballRadius;

  // 1. Halos.
  machine.bumpers.forEach((bumper, index) => {
    if (onPlayfield(bumper)) {
      lamps.push({
        kind: "hit",
        part: "bumper",
        index,
        shape: "ring",
        at: bumper.at,
        size: bumper.radius + BUMPER_HALO,
        angle: 0,
        color: "coral",
      });
    }
  });
  if (machine.inserts.length > 0) {
    lamps.push(...machine.inserts.map(placed));
    placeLetters(machine, field, lamps, word);
    return lamps;
  }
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
    if (!onPlayfield(rail)) {
      return;
    }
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
  const middleX = middleLine(machine);
  const flippersTop = swingTop(machine);
  let below = placeLetters(machine, field, lamps, word);
  for (let y = below - STAR_SIZE - LAMP_GAP; y > flippersTop + 6; y -= SEARCH_STEP) {
    const at: Point = [middleX, y];
    if (fits(field, lamps, at, STAR_SIZE)) {
      lamps.push({ kind: "pass", shape: "star", at, size: STAR_SIZE, angle: 90, color: "white" });
      below = y - STAR_SIZE;
      break;
    }
  }
  const floor = flippersTop + LAMP_GAP;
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

/** Where the table's middle line is: halfway between the flipper pivots. */
function middleLine({ flippers: [left, right] }: Machine): number {
  return (left.pivot[0] + right.pivot[0]) / 2;
}

/**
 * Put the word's letters in a row, if there is room for one, and say how low
 * down the middle line is taken.
 */
function placeLetters(machine: Machine, field: Field, lamps: Lamp[], word: string): number {
  const middleX = middleLine(machine);
  const lowestBumper = Math.min(
    ...machine.bumpers
      .filter(onPlayfield)
      .map((bumper) => bumper.at[1] - bumper.radius - BUMPER_HALO),
  );
  const top = Number.isFinite(lowestBumper) ? lowestBumper : machine.length * 0.6;
  for (let y = top - LETTER_SIZE - LAMP_GAP; y > swingTop(machine) + 10; y -= SEARCH_STEP) {
    const spots = [...word].map((_, i): Point => [
      middleX + (i - (word.length - 1) / 2) * LETTER_PITCH,
      y,
    ]);
    if (spots.every((at) => fits(field, lamps, at, LETTER_SIZE))) {
      spots.forEach((at, index) =>
        lamps.push({
          kind: "letter",
          index,
          glyph: word[index],
          shape: "letter",
          at,
          size: LETTER_SIZE,
          angle: 0,
          color: "amber",
        }),
      );
      return y - LETTER_SIZE;
    }
  }
  return top;
}

/** A lamp the machine places, as the decor has it. */
function placed({ lights, ...look }: Insert): Lamp {
  return { ...look, ...lights };
}

function near(a: Point, b: Point): boolean {
  return Math.hypot(a[0] - b[0], a[1] - b[1]) < 2 * ROLLOVER_SIZE + LAMP_GAP;
}
