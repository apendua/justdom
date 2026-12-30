import type { Point } from "../machine/types.ts";
import { cellMiddle, FIELD_STEP } from "./field.ts";
import { n, seeded, svgPoint } from "./print.ts";
import type { Painting, Theme } from "./types.ts";

/**
 * Comet: a night-blue playfield, lighter towards the far end, with rings
 * round the bumpers, a scatter of stars, a strip behind the top lanes and a
 * comet whose head is the star lamp and whose tail points at the bumpers.
 * The cabinet is dark wood, the rubber red and the slingshots white plastic.
 */

const c = {
  fieldNear: "#0d1030",
  fieldMid: "#151a46",
  fieldFar: "#1e2560",
  ring: "#3a4596",
  cluster: "#3b3f9c",
  star: "#c9d2ff",
  tail: "#9fe6ff",
  laneStrip: "#232a6a",
  shade: "#0a0812",
  amber: "#ffd27a",
  coral: "#ff6a3d",
  cyan: "#4bd3ff",
};

export const comet: Theme = {
  name: "Comet",
  word: "COMET",
  letters: { font: "Impact, 'Arial Black', sans-serif" },
  swatch: [c.ring, c.coral, c.amber],
  room: "#0c0a12",
  light: 1,
  occlusion: 2.5,
  parts: {
    cabinet: "#1a1420",
    wall: "#3a2d4a",
    flipper: "#d93a44",
    skirt: "#2a2234",
    cap: c.coral,
    post: "#b8323a",
    slingshot: "#e8e2ee",
    rail: "#c4c8d0",
    gate: c.cyan,
    deck: c.cyan,
  },
  glow: c.amber,
  lit: { amber: c.amber, coral: c.coral, cyan: c.cyan, white: "#f4f2ff" },
  unlit: { amber: "#4a3a22", coral: "#4a2420", cyan: "#173a4c", white: "#3a3a52" },
  shade: { color: c.shade, opacity: 0.92, soft: 1.2 },
  print: { wordmark: c.amber, note: "#a99fc2", drainLine: c.coral, glyph: "#8a7350" },
  tail: { color: c.tail, length: 16, width: 0.9, blend: "light" },
  paint,
};

function paint({ field, machine, lamps, box, bumpers: { centre, spread } }: Painting): string {
  const width = box.max[0] - box.min[0];
  const height = box.max[1] - box.min[1];
  const out: string[] = [];
  const add = (s: string) => out.push(s);

  add(
    `<defs><linearGradient id="field" x1="0" y1="1" x2="0" y2="0">` +
      `<stop offset="0" stop-color="${c.fieldNear}"/><stop offset="0.55" stop-color="${c.fieldMid}"/>` +
      `<stop offset="1" stop-color="${c.fieldFar}"/></linearGradient>` +
      `<radialGradient id="cluster"><stop offset="0" stop-color="${c.cluster}" stop-opacity="0.55"/>` +
      `<stop offset="1" stop-color="${c.cluster}" stop-opacity="0"/></radialGradient></defs>`,
  );
  add(
    `<rect x="${n(box.min[0])}" y="${n(-box.max[1])}" width="${n(width)}" height="${n(height)}" fill="url(#field)"/>`,
  );

  // Rings round the middle of the bumpers, and a glow under them.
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

  // The comet: three strands from the star, the longest towards the bumpers.
  const star = lamps.find((lamp) => lamp.shape === "star");
  if (star) {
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
  return out.join("");
}
