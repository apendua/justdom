import * as THREE from "three";

/** @import {Polygon} from './layerTree.js'; */

/*
 * The half-plane test every material that draws panel content carries
 * (`docs/freedom-paint-order.md`, _The cut_). A layer that crosses another
 * layer's plane is drawn once a piece (`layerTree.js`), and a piece is its
 * layer's draws cut down by the planes that split it out of the layer: a
 * fragment is drawn only on the kept side of each. The planes are in world
 * space, written by the panel's walk through the container's world matrix, and
 * tested against the fragment's world position, which is one frame for every
 * material, a batch's draw under the container as much as a picture nested
 * under its element's content group.
 *
 * The test is a fixed array with a count, so a new split never changes a
 * define and never links a program. The paint batch's material has it
 * (`paintBatch.js`), a box's own does (`sdfRect.js`), and so does every
 * material a mark draws itself with (`applyClip` and `applyReveal` in
 * `clip.js`), on every panel, from its build, at a count of 0 where
 * nothing is cut.
 */

/**
 * The most half-planes a piece is drawn with, the length of the uniform
 * array. A piece cut more often is drawn with its first ones.
 */
export const MAX_HALF_PLANES = 8;

/** What the vertex shader declares, before `main`. */
export const HALF_PLANES_VERTEX_GLSL = /* glsl */ `
varying vec3 vHalfPlaneWorld;
`;

/**
 * What the vertex shader writes, in `main`: the world position the test
 * reads.
 *
 * @param {string} world A `vec4` expression for the vertex in world space.
 * @returns {string}
 */
export function passHalfPlaneWorld(world) {
  return `vHalfPlaneWorld = (${world}).xyz;`;
}

/**
 * What the fragment shader declares, before `main`, and the function it
 * calls first in `main`. A side of 1 keeps the points at or in front of a
 * plane and -1 those behind it, so the two pieces of one cut share no
 * point.
 */
export const HALF_PLANES_FRAGMENT_GLSL = /* glsl */ `
varying vec3 vHalfPlaneWorld;
uniform vec4 uHalfPlanes[${MAX_HALF_PLANES}];
uniform float uHalfPlaneSides[${MAX_HALF_PLANES}];
uniform int uHalfPlaneCount;
void clipHalfPlanes() {
  for (int i = 0; i < ${MAX_HALF_PLANES}; i++) {
    if (i >= uHalfPlaneCount) {
      break;
    }
    float d = dot(uHalfPlanes[i].xyz, vHalfPlaneWorld) + uHalfPlanes[i].w;
    if (uHalfPlaneSides[i] > 0.0 ? d < 0.0 : d >= 0.0) {
      discard;
    }
  }
}
`;

/**
 * @typedef {object} HalfPlaneUniforms
 * @property {{ value: THREE.Vector4[] }} uHalfPlanes
 * @property {{ value: number[] }} uHalfPlaneSides
 * @property {{ value: number }} uHalfPlaneCount
 */

/**
 * A material's own half-plane uniforms, none of them cutting.
 *
 * @returns {HalfPlaneUniforms}
 */
export function createHalfPlaneUniforms() {
  return {
    uHalfPlanes: {
      value: Array.from({ length: MAX_HALF_PLANES }, () => new THREE.Vector4()),
    },
    uHalfPlaneSides: { value: new Array(MAX_HALF_PLANES).fill(1) },
    uHalfPlaneCount: { value: 0 },
  };
}

/**
 * Where a patched material (`applyClip` in `clip.js`) keeps its half-plane
 * uniforms, which its `onBeforeCompile` hands its shader.
 *
 * @type {WeakMap<THREE.Material, HalfPlaneUniforms>}
 */
const patchedUniforms = new WeakMap();

/**
 * Give a patched material half-plane uniforms of its own, and say what they
 * are. Its `onBeforeCompile` reads them back with `halfPlanesOf`.
 *
 * @param {THREE.Material} material
 * @returns {HalfPlaneUniforms}
 */
export function carryHalfPlanes(material) {
  let uniforms = patchedUniforms.get(material);
  if (!uniforms) {
    uniforms = createHalfPlaneUniforms();
    patchedUniforms.set(material, uniforms);
  }
  return uniforms;
}

/**
 * A material's half-plane uniforms, or null for one that draws no panel
 * content: a `ShaderMaterial`'s are among its uniforms, a patched one's
 * where `carryHalfPlanes` put them.
 *
 * @param {THREE.Material} material
 * @returns {HalfPlaneUniforms | null}
 */
export function halfPlanesOf(material) {
  const shader = /** @type {THREE.ShaderMaterial} */ (material);
  if (shader.isShaderMaterial && shader.uniforms.uHalfPlaneCount) {
    return /** @type {HalfPlaneUniforms} */ (/** @type {unknown} */ (shader.uniforms));
  }
  return patchedUniforms.get(material) ?? null;
}

/** Scratch for a plane on its way into world space. */
const plane = new THREE.Plane();

/**
 * Write a piece's half-planes into a material's uniforms, in world space:
 * the ones given in the panel's frame through `panelToWorld`, then the ones
 * already in world space, which cut the piece of a panel crossed by
 * another out of the panel (`sortPanels` in `panelOrder.js`). Past
 * `MAX_HALF_PLANES`, the rest are left out.
 *
 * @param {HalfPlaneUniforms} uniforms
 * @param {readonly THREE.Plane[]} planes
 * @param {readonly number[]} sides
 * @param {THREE.Matrix4} panelToWorld
 * @param {readonly THREE.Plane[]} worldPlanes
 * @param {readonly number[]} worldSides
 */
export function writeHalfPlanes(uniforms, planes, sides, panelToWorld, worldPlanes, worldSides) {
  let count = 0;
  for (let i = 0; i < planes.length && count < MAX_HALF_PLANES; i += 1) {
    plane.copy(planes[i]).applyMatrix4(panelToWorld);
    writeOne(uniforms, count, plane, sides[i]);
    count += 1;
  }
  for (let i = 0; i < worldPlanes.length && count < MAX_HALF_PLANES; i += 1) {
    writeOne(uniforms, count, worldPlanes[i], worldSides[i]);
    count += 1;
  }
  uniforms.uHalfPlaneCount.value = count;
}

/**
 * @param {HalfPlaneUniforms} uniforms
 * @param {number} i
 * @param {THREE.Plane} world
 * @param {number} side
 */
function writeOne(uniforms, i, world, side) {
  uniforms.uHalfPlanes.value[i].set(world.normal.x, world.normal.y, world.normal.z, world.constant);
  uniforms.uHalfPlaneSides.value[i] = side;
}

/**
 * Stop a material cutting anything.
 *
 * @param {HalfPlaneUniforms} uniforms
 */
export function clearHalfPlanes(uniforms) {
  uniforms.uHalfPlaneCount.value = 0;
}

/**
 * What a crossing panel's piece does to a layer of the panel it cuts, by
 * the layer's ink (`Ink.inkOf`) against the piece's half-planes, with the
 * shader's sides (above): every corner of the ink dropped by one of them,
 * skipped in the piece's slot; every corner kept by all, drawn whole there;
 * anything else, cut there.
 */
export const SKIP = 0;
export const WHOLE = 1;
export const CUT = 2;

/** Scratch for the corners of a layer's ink, in world space. */
const inkCorners = Array.from({ length: 8 }, () => new THREE.Vector3());

/**
 * What a crossing panel's piece does to a layer's ink, a box in the panel's
 * frame (`Ink.inkOf`): `SKIP`, `WHOLE` or `CUT`, by the sides the
 * shader keeps, at or in front of a plane for a side of 1 and behind it for
 * -1, with no tolerance. So an ink lying in the piece's plane is whole on
 * the side that keeps it and skipped on the other.
 *
 * @param {THREE.Box3} ink
 * @param {THREE.Matrix4} panelToWorld
 * @param {Pick<Polygon, "halfPlanes" | "sides">} piece
 * @returns {number}
 */
export function inkOutcome(ink, panelToWorld, piece) {
  const { min, max } = ink;
  for (let corner = 0; corner < 8; corner += 1) {
    inkCorners[corner]
      .set(corner & 1 ? max.x : min.x, corner & 2 ? max.y : min.y, corner & 4 ? max.z : min.z)
      .applyMatrix4(panelToWorld);
  }
  const { halfPlanes, sides } = piece;
  let whole = true;
  for (let index = 0; index < halfPlanes.length; index += 1) {
    const plane = halfPlanes[index];
    const front = sides[index] > 0;
    let kept = 0;
    for (let corner = 0; corner < 8; corner += 1) {
      const distance = plane.distanceToPoint(inkCorners[corner]);
      if (front ? distance >= 0 : distance < 0) {
        kept += 1;
      }
    }
    if (kept === 0) {
      return SKIP;
    }
    whole &&= kept === 8;
  }
  return whole ? WHOLE : CUT;
}
