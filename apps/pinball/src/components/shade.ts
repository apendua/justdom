import * as THREE from "three";
import { type Occlusion, shadePixels } from "../style/occlusion.ts";
import { overlay } from "./LampsView.ts";

/**
 * The shade of `style/occlusion.ts`, as three draws it: a map laid over a
 * canvas or a level, and the standing parts darkened at their feet.
 */

/** How far over its level a moving part's shade lies, under the lamps. */
export const SHADE_LIFT = 0.03;

/** Lay a playfield's shade over the art on a canvas that covers its slab. */
export function drawShade(
  context: CanvasRenderingContext2D,
  map: Occlusion,
  occlusion: number,
): void {
  const { width, height } = context.canvas;
  const small = document.createElement("canvas");
  small.width = map.columns;
  small.height = map.rows;
  small
    .getContext("2d")
    ?.putImageData(new ImageData(shadePixels(map, occlusion), map.columns, map.rows), 0, 0);
  context.save();
  context.imageSmoothingQuality = "high";
  // The map's rows run up the table and the canvas's down it.
  context.scale(1, -1);
  context.drawImage(small, 0, -height, width, height);
  context.restore();
}

/**
 * A map as a flat mesh over the box it covers, in the physics' frame, for a
 * part that moves to carry. It is clear until it is drawn. Whoever makes it
 * disposes it.
 */
export class MovingShade {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly texture: THREE.DataTexture;
  private readonly pixels: Uint8Array;

  constructor(private readonly map: Occlusion) {
    const { min, max, columns, rows } = map;
    this.pixels = new Uint8Array(columns * rows * 4);
    this.texture = new THREE.DataTexture(this.pixels, columns, rows);
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.needsUpdate = true;
    // The drawing's (x, y) is the physics' (x, -z).
    const geometry = new THREE.PlaneGeometry(max[0] - min[0], max[1] - min[1])
      .rotateX(-Math.PI / 2)
      .translate((min[0] + max[0]) / 2, 0, -(min[1] + max[1]) / 2);
    this.mesh = new THREE.Mesh(geometry, overlay({ map: this.texture }));
  }

  /** Draw it as dark as `occlusion` says, over what it was. */
  draw(occlusion: number): void {
    this.pixels.set(shadePixels(this.map, occlusion));
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.texture.dispose();
  }
}

/**
 * Darken a standing part from its foot, where the playfield hides half of what
 * is round it, up to its top, by the colour at each vertex. Its material needs
 * `vertexColors`. A part darkened before is darkened afresh.
 */
export function shadeFoot(geometry: THREE.BufferGeometry, occlusion: number): void {
  const position = geometry.getAttribute("position");
  if (!geometry.boundingBox) {
    geometry.computeBoundingBox();
  }
  const { min, max } = geometry.boundingBox ?? new THREE.Box3();
  if (!geometry.hasAttribute("color")) {
    geometry.setAttribute(
      "color",
      new THREE.BufferAttribute(new Float32Array(position.count * 3), 3),
    );
  }
  const colour = geometry.getAttribute("color");
  const foot = 0.5 ** occlusion;
  for (let i = 0; i < position.count; i++) {
    const up = (position.getY(i) - min.y) / (max.y - min.y);
    const seen = foot + (1 - foot) * up;
    colour.setXYZ(i, seen, seen, seen);
  }
  colour.needsUpdate = true;
}
