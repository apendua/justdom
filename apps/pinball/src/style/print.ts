import { DEGREES, flipperTip, onPlayfield, slab } from "../machine/geometry.ts";
import type { Machine, Point } from "../machine/types.ts";
import { cellMiddle, type Field, FIELD_STEP } from "./field.ts";
import { lampHole, lampOutline } from "./shapes.ts";
import type { Faces, Lamp, LampColors, Painting, Theme, Turning } from "./types.ts";

/**
 * The printed playfield, as an SVG document over the machine's slab.
 *
 * A theme paints the field (`Theme.paint`). Everything over that is the same
 * in every theme but for its colours: the shade where the ball cannot go,
 * the theme's word and the machine's numbers beside the drain, and every
 * lamp unlit.
 */

/** A length or a place, to a tenth of a millimetre. */
export const n = (v: number) => v.toFixed(2);
/** A drawing point in the SVG's frame, where `y` runs down the page. */
export const svgPoint = ([x, y]: Point) => `${n(x)} ${n(-y)}`;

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

/** Which of a theme's faces a bumper has, by its place in the machine. */
export function bumperFace({ caps }: Faces, bumper: number): number {
  return bumper % caps.length;
}

/** The colours a theme gives a lamp: its own, but for a bumper with a face. */
export function lampColors({ lit, unlit, faces }: Theme, lamp: Lamp): LampColors {
  if (faces && lamp.kind === "hit" && lamp.part === "bumper") {
    return faces.caps[bumperFace(faces, lamp.index)];
  }
  return { lit: lit[lamp.color], unlit: unlit[lamp.color] };
}

/** A small seeded generator, so the same machine prints the same stars. */
export function seeded(seed: number): () => number {
  let state = seed;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

/** How far the shade goes on past the slab's edge, in centimetres. */
const SHADE_PAST_EDGE = 5;

/** How far each row of the shade goes on under the next, in centimetres. */
const SHADE_OVERLAP = 0.1;

/** How far past the ends of its swing a flipper's sweep is left unshaded. */
const SWING_MARGIN = 10;

/**
 * Whether a flipper's blade passes over `p`. The field counts the blade at
 * both ends of its swing as a part, and its shadow there would be a smudge
 * on the field once the blade moves away.
 */
function inSwing(machine: Machine, p: Point): boolean {
  return machine.flippers.some(({ pivot, length, tipRadius, rest, raised }) => {
    const dx = p[0] - pivot[0];
    const dy = p[1] - pivot[1];
    const angle = Math.atan2(dy, dx) / DEGREES;
    // The right flipper's angles go past 180, where atan2's turn over.
    const turned = angle < Math.min(rest, raised) - SWING_MARGIN ? angle + 360 : angle;
    return (
      Math.hypot(dx, dy) < length + tipRadius &&
      turned > Math.min(rest, raised) - SWING_MARGIN &&
      turned < Math.max(rest, raised) + SWING_MARGIN
    );
  });
}

/** A word or a letter in the theme's lettering, its middle at `[x, y]`. */
function lettering(theme: Theme, word: string, [x, y]: Point, size: number, fill: string): string {
  const { letters } = theme;
  if ("font" in letters) {
    return `<text x="${n(x)}" y="${n(-y)}" font-family="${letters.font}" font-size="${n(size)}" fill="${fill}" text-anchor="middle">${word}</text>`;
  }
  const glyphs = [...word].map((letter) => letters.outlines[letter]);
  let along = -glyphs.reduce((sum, { width }) => sum + width, 0) / 2;
  const paths = glyphs.map(({ path, width }) => {
    const placed = `<path transform="translate(${n(along)} 0)" d="${path}"/>`;
    along += width;
    return placed;
  });
  return `<g class="lettering" transform="translate(${n(x)} ${n(-y)}) scale(${n(size)})" fill="${fill}">${paths.join("")}</g>`;
}

/** What a theme goes by to paint this machine. */
export function paintingOf(machine: Machine, field: Field, lamps: readonly Lamp[]): Painting {
  const bumpers = machine.bumpers.filter(onPlayfield);
  const centre: Point =
    bumpers.length > 0
      ? [
          bumpers.reduce((sum, b) => sum + b.at[0], 0) / bumpers.length,
          bumpers.reduce((sum, b) => sum + b.at[1], 0) / bumpers.length,
        ]
      : [0, machine.length * 0.7];
  const spread = Math.max(
    0,
    ...bumpers.map((b) => Math.hypot(b.at[0] - centre[0], b.at[1] - centre[1]) + b.radius),
  );
  return { machine, field, lamps, box: slab(machine), bumpers: { centre, spread } };
}

/** A run of the shade, as a rectangle on the drawing. */
export interface ShadeRun {
  min: Point;
  max: Point;
}

/**
 * Where the ball cannot go, one run of cells at a time. A run that reaches
 * the slab's edge goes on past it, so that softening the shade does not fade
 * it there, and each run overlaps the row under it, so that no line of the
 * art shows between them.
 */
export function shadeRuns(machine: Machine, field: Field): ShadeRun[] {
  const runs: ShadeRun[] = [];
  const past = (atEdge: boolean) => (atEdge ? SHADE_PAST_EDGE : 0);
  for (let row = 0; row < field.rows; row++) {
    let start = -1;
    for (let column = 0; column <= field.columns; column++) {
      const cell = row * field.columns + column;
      const open =
        column < field.columns && !field.cover[cell] && !inSwing(machine, cellMiddle(field, cell));
      if (open && start < 0) {
        start = column;
      } else if (!open && start >= 0) {
        runs.push({
          min: [
            field.origin[0] + (start - 0.5) * FIELD_STEP - past(start === 0),
            field.origin[1] + (row - 0.5) * FIELD_STEP - SHADE_OVERLAP - past(row === 0),
          ],
          max: [
            field.origin[0] + (column - 0.5) * FIELD_STEP + past(column === field.columns),
            field.origin[1] + (row + 0.5) * FIELD_STEP + past(row === field.rows - 1),
          ],
        });
        start = -1;
      }
    }
  }
  return runs;
}

/** The print, with `turning` standing still in its place on the field if it is given. */
export function printArt(painting: Painting, theme: Theme, turning?: Turning): string {
  const { shade, print } = theme;
  const { machine, field, lamps, box } = painting;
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
    `<defs><filter id="soft" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="${shade.soft}"/></filter></defs>`,
  );
  add(theme.paint(painting));
  if (turning) {
    add(
      `<path d="${turning.path}" fill="${turning.color}" fill-opacity="${turning.opacity}" transform="translate(${svgPoint(turning.at)}) rotate(${turning.from})"/>`,
    );
  }

  // Shade where the ball cannot go, softened.
  const runs = shadeRuns(machine, field).map(
    ({ min, max }) =>
      `<rect x="${n(min[0])}" y="${n(-max[1])}" width="${n(max[0] - min[0])}" height="${n(max[1] - min[1])}"/>`,
  );
  add(
    `<g fill="${shade.color}" opacity="${shade.opacity}" filter="url(#soft)">${runs.join("")}</g>`,
  );

  // Beside the drain: its line, the theme's word and the machine's numbers.
  const [left, right] = machine.flippers;
  const leftTip = flipperTip(left, left.rest);
  const rightTip = flipperTip(right, right.rest);
  const lineY = Math.min(leftTip[1], rightTip[1]) - 2.2;
  add(
    `<line x1="${n(leftTip[0])}" y1="${n(-lineY)}" x2="${n(rightTip[0])}" y2="${n(-lineY)}" stroke="${print.drainLine}" stroke-width="0.15" stroke-dasharray="0.5 0.5" opacity="0.5"/>`,
  );
  const apronY = (machine.drain + Math.min(left.pivot[1], right.pivot[1])) / 2 - 2.2;
  const wordX = (-machine.width / 2 + leftTip[0]) / 2;
  const noteX = (machine.width / 2 + rightTip[0]) / 2;
  add(lettering(theme, theme.word, [wordX, apronY], 3.1, print.wordmark));
  add(
    `<text x="${n(noteX)}" y="${n(-apronY)}" font-family="monospace" font-size="1.3" fill="${print.note}" text-anchor="middle">${machine.balls} BALLS · ${machine.tilt}°</text>`,
  );

  // Every lamp, unlit.
  for (const lamp of lamps) {
    add(
      `<path d="${lampPath(lamp)}" fill="${lampColors(theme, lamp).unlit}" fill-rule="evenodd" stroke="#000" stroke-opacity="0.5" stroke-width="0.08"/>`,
    );
    if (lamp.kind === "letter") {
      const at: Point = [lamp.at[0], lamp.at[1] - lamp.size * 0.38];
      add(lettering(theme, lamp.glyph, at, lamp.size * 1.07, print.glyph));
    }
  }
  add("</svg>");
  return out.join("");
}
