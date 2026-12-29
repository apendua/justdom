import { slab } from "../machine/geometry.ts";
import type { Machine, Point } from "../machine/types.ts";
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

/** A point of the drawing in the art's frame, where y runs down. */
const at = ([x, y]: Point): string => `${x} ${-y}`;

export function tablePreview(
  machine: Machine,
  { art, turning, theme: { parts: colors } }: Decor,
): string {
  const { min, max } = slab(machine);
  const width = max[0] - min[0];
  const line = (points: readonly Point[], color: string, thickness: number) =>
    `<polyline points="${points.map(at).join(" ")}" fill="none" stroke="${color}" ` +
    `stroke-width="${thickness}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const disc = (centre: Point, radius: number, color: string) =>
    `<circle cx="${centre[0]}" cy="${-centre[1]}" r="${radius}" fill="${color}"/>`;
  const parts = [
    ...(turning
      ? [
          `<path d="${turning.path}" fill="${turning.color}" fill-opacity="${turning.opacity}" ` +
            `transform="translate(${at(turning.at)}) rotate(${turning.from})"/>`,
        ]
      : []),
    ...machine.walls.map(({ from, to }) => line([from, to], colors.wall, 1.4)),
    ...machine.gates.map(({ from, to }) => line([from, to], colors.gate, 0.6)),
    ...machine.rails.map(({ points }) => line(points, colors.rail, 0.8)),
    ...machine.slingshots.map(
      ({ from, to, back }) =>
        `<polygon points="${[from, to, back].map(at).join(" ")}" fill="${colors.slingshot}"/>`,
    ),
    ...machine.posts.map((post) => disc(post.at, post.radius, colors.post)),
    ...machine.bumpers.map((bumper) => disc(bumper.at, bumper.radius, colors.cap)),
  ];
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width * RESOLUTION}" ` +
    `height="${SHOWN * RESOLUTION}" viewBox="${min[0]} ${-max[1]} ${width} ${SHOWN}">` +
    // The art is a document of its own, in the same centimetres.
    `<svg x="${min[0]}" y="${-max[1]}"${art.slice("<svg".length)}` +
    `${parts.join("")}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
