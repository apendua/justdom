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
 * part that moves to carry. Whoever makes it disposes it (`disposeShade`).
 */
export function shadeMesh(
  map: Occlusion,
  occlusion: number,
): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> {
  const { min, max, columns, rows } = map;
  const pixels = shadePixels(map, occlusion);
  const texture = new THREE.DataTexture(new Uint8Array(pixels.buffer), columns, rows);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  // The drawing's (x, y) is the physics' (x, -z).
  const geometry = new THREE.PlaneGeometry(max[0] - min[0], max[1] - min[1])
    .rotateX(-Math.PI / 2)
    .translate((min[0] + max[0]) / 2, 0, -(min[1] + max[1]) / 2);
  return new THREE.Mesh(geometry, overlay({ map: texture }));
}

export function disposeShade({
  geometry,
  material,
}: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>): void {
  geometry.dispose();
  material.map?.dispose();
  material.dispose();
}

/**
 * Darken a standing part from its foot, where the playfield hides half of what
 * is round it, up to its top, by the colour at each vertex. Its material needs
 * `vertexColors`.
 */
export function shadeFoot<T extends THREE.BufferGeometry>(geometry: T, occlusion: number): T {
  const position = geometry.getAttribute("position");
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox ?? new THREE.Box3();
  const foot = 0.5 ** occlusion;
  const colours = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const up = (position.getY(i) - min.y) / (max.y - min.y);
    colours.fill(foot + (1 - foot) * up, 3 * i, 3 * i + 3);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  return geometry;
}
