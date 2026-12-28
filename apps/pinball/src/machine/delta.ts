import { bumper, frame, guides, laneGate, post, topGate } from "./frame.ts";
import type { Machine, Point, Wall } from "./types.ts";

/**
 * The Delta table: four kites across the middle, which leave five channels
 * between them and the sides, and four bumpers behind.
 *
 * A launch is stopped at the top and falls among the bumpers, and comes back
 * down through the channels. A shot from a flipper goes up a channel or
 * meets the post on a kite's lower tip. The outer bumpers stand over the
 * channels the flippers reach most easily.
 */

/** A kite: its lowest corner, and where its upper corner leans to. */
interface Kite {
  foot: Point;
  tip: Point;
}

/** How far a kite reaches either side of its foot, and how high up it. */
const KITE_HALF = 2.7;
const KITE_SHOULDER = 7;
const KITE_HEIGHT = 21;

const kite = (x: number, y: number, lean: number): Kite => ({
  foot: [x, y],
  tip: [x + lean, y + KITE_HEIGHT],
});

/** The kites from the left, the outer two leaning out and standing lower. */
export const kites: readonly Kite[] = [
  kite(-16, 45, -1.5),
  kite(-5.4, 49, -0.6),
  kite(5.4, 49, 0.6),
  kite(16, 45, 1.5),
];

function kiteWalls({ foot, tip }: Kite): Wall[] {
  const left: Point = [foot[0] - KITE_HALF, foot[1] + KITE_SHOULDER];
  const right: Point = [foot[0] + KITE_HALF, foot[1] + KITE_SHOULDER];
  return [
    { from: foot, to: left },
    { from: left, to: tip },
    { from: tip, to: right },
    { from: right, to: foot },
  ];
}

export const deltaMachine: Machine = {
  ...frame,
  name: "Delta",
  gates: [laneGate, topGate(100, 5)],
  walls: [...frame.walls, ...kites.flatMap(kiteWalls)],
  bumpers: [
    bumper([-16.5, 78.5], 3.4),
    bumper([-1, 88], 3.4),
    bumper([17, 77.5], 3.4),
    bumper([0.6, 76], 2.8),
  ],
  posts: [
    ...kites.map(({ foot }) => post([foot[0], foot[1] - 0.4], 0.9)),
    // On the upper corners too, since a ball could balance on the bare end
    // of the two walls that meet there.
    ...kites.map(({ tip }) => post([tip[0], tip[1] + 0.2], 0.7)),
  ],
  rails: [...guides],
};
