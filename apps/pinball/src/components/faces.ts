import * as THREE from "three";
import type { Slingshot } from "../machine/types.ts";

/**
 * The parts a theme's pictures go on, as geometry with places in the pictures'
 * file (`Faces` in `style/types.ts`): the top of a bumper's cap and the top of a
 * slingshot.
 */

/** A cell of the file is this share of it, across and down. */
const CELL_U = 1 / 3;
const CELL_V = 1 / 2;

/** How far from the middle of its cell a cap's face reaches, as a share. */
const CAP_REACH = 0.47;

/**
 * The corners of the slingshot's face in its two cells, as shares of them
 * across and down, in the order of a slingshot's `from`, `to` and `back`.
 */
const SLINGSHOT_CORNERS = [
  [38 / 256, 12 / 512],
  [236 / 256, 500 / 512],
  [12 / 256, 358 / 512],
] as const;

/** Lay the face in cell `face` over a cap's top, upright up the table. */
export function layCapFace(cap: THREE.CylinderGeometry, radius: number, face: number): void {
  const column = face % 2;
  const row = face >> 1;
  const { position, normal, uv } = cap.attributes;
  for (let i = 0; i < position.count; i++) {
    if (normal.getY(i) > 0.5) {
      const across = 0.5 + (CAP_REACH * position.getX(i)) / radius;
      const down = 0.5 + (CAP_REACH * position.getZ(i)) / radius;
      uv.setXY(i, (column + across) * CELL_U, 1 - (row + down) * CELL_V);
    }
  }
}

/** A slingshot's top, `height` over the playfield, with its face on it. */
export function slingshotTop({ from, to, back }: Slingshot, height: number): THREE.BufferGeometry {
  const corners = [from, to, back];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      corners.flatMap(([x, y]) => [x, height, -y]),
      3,
    ),
  );
  geometry.setAttribute(
    "normal",
    new THREE.Float32BufferAttribute(
      corners.flatMap(() => [0, 1, 0]),
      3,
    ),
  );
  geometry.setAttribute(
    "uv",
    new THREE.Float32BufferAttribute(
      SLINGSHOT_CORNERS.flatMap(([u, v]) => [(2 + u) * CELL_U, 1 - v]),
      2,
    ),
  );
  // Whichever way round the corners run, the side drawn is the upper one.
  const turn = (to[0] - from[0]) * (back[1] - from[1]) - (to[1] - from[1]) * (back[0] - from[0]);
  geometry.setIndex(turn > 0 ? [0, 1, 2] : [0, 2, 1]);
  return geometry;
}
