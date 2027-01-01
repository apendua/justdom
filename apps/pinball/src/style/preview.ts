import { onPlayfield, slab, trackSides } from "../machine/geometry.ts";
import type { Machine, OnLevel, Point } from "../machine/types.ts";
import { bumperFace } from "./print.ts";
import type { Decor } from "./types.ts";

/**
 * A picture of a table's upper half for the menu's cards: the theme's own
 * art, with the parts that stand on it drawn over it in plan, in the colours
 * the scene gives them. It is a `data:` URL for an `<img>`, built from the same
 * machine and decor as the table, so a table added to `machine/tables.ts` has
 * a card with nothing drawn for it by hand.
 */

/** How much of the table the picture shows, down from its far end, in cm. */
const SHOWN = 66;

/** The picture's px to a centimetre. */
const RESOLUTION = 8;

/** How much of what is under it a deck's tint hides. */
export const DECK_OPACITY = 0.28;

/** A point of the drawing in the art's frame, where y runs down. */
const at = ([x, y]: Point): string => `${x} ${-y}`;

export function tablePreview(
  machine: Machine,
  { still, theme: { parts: colors, picture, faces } }: Decor,
): string {
  const { min, max } = slab(machine);
  const width = max[0] - min[0];
  const line = (points: readonly Point[], color: string, thickness: number) =>
    `<polyline points="${points.map(at).join(" ")}" fill="none" stroke="${color}" ` +
    `stroke-width="${thickness}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const disc = (centre: Point, radius: number, color: string) =>
    `<circle cx="${centre[0]}" cy="${-centre[1]}" r="${radius}" fill="${color}"/>`;
  // The playfield's parts first, then the deck over them and what is on it.
  const levels = [onPlayfield, (part: OnLevel) => !onPlayfield(part)];
  const [low, high] = levels.map((on) => [
    ...machine.gates.filter(on).map(({ from, to }) => line([from, to], colors.gate, 0.6)),
    ...machine.rails.filter(on).map(({ points }) => line(points, colors.rail, 0.8)),
    ...machine.bumpers.flatMap((bumper, i) =>
      on(bumper)
        ? [
            disc(
              bumper.at,
              bumper.radius,
              faces ? faces.caps[bumperFace(faces, i)].lit : colors.cap,
            ),
          ]
        : [],
    ),
  ]);
  const parts = [
    // A theme's picture runs on over the plastics.
    ...(picture ? [] : machine.plastics).map(
      (corners) => `<polygon points="${corners.map(at).join(" ")}" fill="${colors.wall}"/>`,
    ),
    ...machine.walls.map(({ from, to }) => line([from, to], colors.wall, 1.4)),
    ...machine.slingshots.map(
      ({ from, to, back }) =>
        `<polygon points="${[from, to, back].map(at).join(" ")}" fill="${colors.slingshot}"/>`,
    ),
    ...machine.standUps.map(({ from, to }) => line([from, to], colors.slingshot, 0.7)),
    ...machine.posts.map((post) => disc(post.at, post.radius, colors.post)),
    ...low,
    ...machine.decks.map(
      ({ corners }) =>
        `<polygon points="${corners.map(at).join(" ")}" fill="${colors.deck}" fill-opacity="${DECK_OPACITY}"/>`,
    ),
    ...high,
    ...machine.tracks.flatMap((track) =>
      trackSides(machine, track).map((rod) =>
        line(
          rod.map(([x, y]) => [x, y]),
          colors.rail,
          0.8,
        ),
      ),
    ),
  ];
  const under = picture
    ? `<image href="${picture.card}" x="${min[0]}" y="${-max[1]}" width="${width}" ` +
      `height="${max[1] - min[1]}" preserveAspectRatio="xMidYMax slice"/>`
    : "";
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width * RESOLUTION}" ` +
    `height="${SHOWN * RESOLUTION}" viewBox="${min[0]} ${-max[1]} ${width} ${SHOWN}">` +
    // The art is a document of its own, in the same centimetres.
    `${under}<svg x="${min[0]}" y="${-max[1]}"${still.slice("<svg".length)}` +
    `${parts.join("")}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
