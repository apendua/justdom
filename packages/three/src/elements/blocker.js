import * as THREE from "three";
import { placeAndScale } from "./place.js";
import { keepProgram } from "./paint/programKeeper.js";
import { drawInputDepth } from "./inputDepth.js";
import { bendKeeper, bendMesh, CURVE_COLUMNS, curveVariant } from "./curve.js";

/**
 * @import {XREventMap} from '../core.js';
 * @import {ProgramKind} from './paint/programKeeper.js';
 * @import {PanelLayer} from '../drawOrder.js';
 * @import {Curve} from './curve.js';
 */

/**
 * Blockers differ from one another only by transform, and neither a unit plane
 * nor a material that writes nothing carries per-instance state — so both are
 * made once and shared, and there is nothing to dispose when a portal or an
 * overlay goes away. A depth quad (`createDepthQuad` below) shares the plane
 * but not the material: each has its own, which the portal disposes.
 */
const geometry = new THREE.PlaneGeometry(1, 1);

/** The same plane in columns, for the depth quad of a curved panel. */
const stripPlane = new THREE.PlaneGeometry(1, 1, CURVE_COLUMNS, 1);

const material = new THREE.MeshBasicMaterial({
  colorWrite: false,
  depthWrite: false,
  // Out of the draw altogether. A plane that writes neither colour nor depth
  // changes no pixel, so drawing it was a draw call per blocker per eye for
  // nothing. Three leaves a mesh out of its render list when its material is
  // not visible, and a ray still meets it, since the hit test reads the
  // mesh's own `visible` (`intersectVisible`); a batched box is kept out of
  // the draw the same way (`batchedBoxMaterial`).
  visible: false,
  // Two-sided, and not as a nicety. A portal flips its container half a turn
  // about x to put the CSS y axis the right way round, which turns every
  // plane in it away from the viewer — and a one-sided mesh is not raycast
  // from behind, so a blocker facing backwards stops nothing at all. The
  // boxes themselves are two-sided for the same reason.
  side: THREE.DoubleSide,
});

/**
 * A plane that draws nothing and stops rays.
 *
 * Only elements that ask to be clickable are ray targets, which leaves gaps —
 * the space between two buttons, the padding around a menu — that a ray would
 * otherwise pass straight through, landing on whatever sits behind. Behind a
 * panel that is the scene; behind a dropdown it is the panel's own buttons,
 * a couple of millimetres further away and perfectly clickable. A blocker
 * spanning the surface makes it opaque, and doubles as the single "background"
 * hit target instead of one per box.
 *
 * @returns {THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial, XREventMap>}
 */
export function createBlocker() {
  /** @type {THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial, XREventMap>} */
  const blocker = new THREE.Mesh(geometry, material);
  blocker.raycast = (raycaster, intersects) => meetAtBox(blocker, raycaster, intersects);
  return blocker;
}

/** Scratch for `meetAtBox`, so a cast allocates only the hit it finds. */
const toParent = new THREE.Matrix4();
const parentRay = new THREE.Ray();
const met = new THREE.Vector3();
const behind = new THREE.Vector3();

/**
 * Raycast a blocker as the box it covers. A blocker sits a little behind
 * the box (`coverBox`), so that what the box draws is met before it. Its
 * own quad is the wrong place to ask whether a ray meets it: a slanting
 * ray can pass the box's edge and land on the quad behind it, or cross the
 * box's plane inside the box and leave the quad's footprint before it
 * reaches the quad's plane. So the ray meets a blocker wherever it crosses
 * the box's own plane, its parent's z = 0, inside the box (the blocker's
 * position and scale, which `coverBox` sets), and the hit is at that
 * point. Its distance is to the blocker's plane, behind what the box draws.
 * A blocker with no parent is its own box, and raycast as a mesh.
 *
 * @param {THREE.Mesh} blocker
 * @param {THREE.Raycaster} raycaster
 * @param {THREE.Intersection[]} intersects
 * @returns {void}
 */
function meetAtBox(blocker, raycaster, intersects) {
  const { parent, position, scale } = blocker;
  if (!parent) {
    THREE.Mesh.prototype.raycast.call(blocker, raycaster, intersects);
    return;
  }
  toParent.copy(parent.matrixWorld).invert();
  parentRay.copy(raycaster.ray).applyMatrix4(toParent);
  const along = -parentRay.origin.z / parentRay.direction.z;
  // Parallel to the plane, or crossing it behind the ray's origin.
  if (!(along >= 0) || !Number.isFinite(along)) {
    return;
  }
  parentRay.at(along, met);
  if (Math.abs(met.x - position.x) > scale.x / 2 || Math.abs(met.y - position.y) > scale.y / 2) {
    return;
  }
  parentRay.at((position.z - parentRay.origin.z) / parentRay.direction.z, behind);
  behind.applyMatrix4(parent.matrixWorld);
  const distance = behind.distanceTo(raycaster.ray.origin);
  if (distance < raycaster.near || distance > raycaster.far) {
    return;
  }
  intersects.push({
    distance,
    point: met.clone().applyMatrix4(parent.matrixWorld),
    object: blocker,
  });
}

/** @returns {THREE.MeshBasicMaterial} */
function depthQuadMaterial() {
  return new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: true,
    // In the transparent list, which three draws after the opaque one, so
    // that `renderOrder` can put it after the panel's content: every panel
    // material is transparent.
    transparent: true,
    side: THREE.DoubleSide,
    forceSinglePass: true,
  });
}

/** @type {ProgramKind<THREE.MeshBasicMaterial>} */
const DEPTH_QUAD_PROGRAM = {
  name: "freedom-depth-quad",
  variant: curveVariant,
  create: (material) => bendKeeper(depthQuadMaterial(), material),
};

/**
 * A plane that draws no colour and writes depth: what a panel hides what is
 * drawn after it with, since nothing else in it writes depth. Stretched over
 * the root by `coverBox`, and no ray target.
 *
 * Each panel's quad has a material of its own, which the panel disposes. A
 * shared one is one that code changing a material it finds under its own
 * panel changes for every panel: the frame meter's readout turning its
 * depth test off turned off every panel's, and the panels stopped hiding
 * what passes behind them. Its program outlives it (`programKeeper.js`), as
 * a box's does.
 *
 * On a curved panel it is bent with the rest, so what passes in front of an
 * edge that comes towards the viewer is not hidden by a flat plane, and what
 * is behind the edge is.
 *
 * @param {Curve | null} [curve]
 * @returns {THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>}
 */
export function createDepthQuad(curve = null) {
  const quad = new THREE.Mesh(
    curve ? stripPlane : geometry,
    keepProgram(depthQuadMaterial(), DEPTH_QUAD_PROGRAM),
  );
  bendMesh(quad, quad.material, curve);
  return quad;
}

/**
 * Whether an object is a blocker, a panel's background or an overlay's.
 *
 * @param {THREE.Object3D} object
 * @returns {boolean}
 */
export function isBlocker(object) {
  return object instanceof THREE.Mesh && object.material === material;
}

/**
 * Stretch a blocker over a box given in the CSS convention its parent object
 * uses: origin at the top left corner, y running down, sizes in local px.
 *
 * @param {THREE.Object3D} blocker
 * @param {number} width
 * @param {number} height
 * @param {number} z How far behind the box's own content to sit. A ray
 *   still meets the blocker in the box's plane (`meetAtBox`).
 * @returns {void}
 */
export function coverBox(blocker, width, height, z) {
  // A plane scaled to nothing has no surface to hit, and a zero scale is not
  // invertible; either way an empty box is better described as very small.
  placeAndScale(
    blocker,
    width / 2,
    height / 2,
    z,
    Math.max(width, 1e-6),
    Math.max(height, 1e-6),
    1,
  );
}

/**
 * The draw a depth clear stands in for: none. A position to keep three's
 * bounds happy and a draw range of nothing, so three calls the mesh's
 * `onBeforeRender` in its place in the order and then draws no triangle.
 */
const nothing = new THREE.BufferGeometry();
nothing.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0], 3));
nothing.setDrawRange(0, 0);

const clearMaterial = new THREE.MeshBasicMaterial({
  colorWrite: false,
  depthWrite: false,
  depthTest: false,
  // In the transparent list with every panel, so that `renderOrder` places
  // the clear between the draws it comes after and those it comes before.
  transparent: true,
});

/**
 * The render a renderer last cleared depth in for a layer, and for which
 * camera: an eye, without multiview. Written in place, so a frame makes
 * nothing.
 *
 * @typedef {{ frame: number, camera: THREE.Camera | null }} LastClear
 */

/**
 * Clear the depth buffer, once for each render, camera and layer: every
 * overlay and HUD panel has a clear, at one order before the first slot of
 * its layer, and only the first of a layer's drawn clears. The rest would
 * wipe the depth quads of the panels of that layer drawn before them, and
 * a panel would no longer be hidden by a nearer one in its layer, as panels
 * are.
 *
 * @param {WeakMap<THREE.WebGLRenderer, LastClear>} lastClears The layer's.
 * @param {THREE.WebGLRenderer} renderer
 * @param {THREE.Camera} camera
 * @returns {boolean} Whether it cleared.
 */
function clearDepth(lastClears, renderer, camera) {
  const frame = renderer.info.render.frame;
  let last = lastClears.get(renderer);
  if (!last) {
    last = { frame: -1, camera: null };
    lastClears.set(renderer, last);
  }
  if (last.frame === frame && last.camera === camera) {
    return false;
  }
  last.frame = frame;
  last.camera = camera;
  renderer.clearDepth();
  return true;
}

/**
 * The hook each layer's clears call before they draw, each with its own
 * record of the layer's last clears (`clearDepth`).
 *
 * @type {Map<PanelLayer, THREE.Object3D["onBeforeRender"]>}
 */
const clearHooks = new Map();

/**
 * The hook a layer's clears call before they draw, one for the layer.
 *
 * @param {PanelLayer} layer
 * @returns {THREE.Object3D["onBeforeRender"]}
 */
function clearHook(layer) {
  let hook = clearHooks.get(layer);
  if (!hook) {
    /** @type {WeakMap<THREE.WebGLRenderer, LastClear>} */
    const lastClears = new WeakMap();
    // The overlays' clear puts the hands back into the depth it took, so no
    // overlay behind a hand draws over it (`inputDepth.js`). The HUD's does
    // not: a HUD panel draws over everything.
    hook =
      layer === "overlay"
        ? (renderer, scene, camera) => {
            if (clearDepth(lastClears, renderer, camera)) {
              drawInputDepth(renderer, /** @type {THREE.Scene} */ (scene), camera);
            }
          }
        : (renderer, _scene, camera) => {
            clearDepth(lastClears, renderer, camera);
          };
    clearHooks.set(layer, hook);
  }
  return hook;
}

/**
 * A mesh that draws nothing and clears the depth buffer where it falls in
 * the draw order, once for each render, camera and layer (`clearDepth`):
 * what the panels of `layer` start with, so that what was drawn before
 * them, the scene and the panels of lower layers, hides none of them
 * (`PanelSlots`). In a session with no multiview three draws the eyes one
 * after the other, and the clear takes both eyes' depth; the eye drawn
 * first has drawn everything by then, so only its depth goes, which no
 * later draw reads. Shared, as a blocker's is: nothing in it is a panel's.
 * Never culled, since it has no bounds to cull by, and no ray target.
 *
 * @param {Exclude<PanelLayer, "world">} layer
 * @returns {THREE.Mesh}
 */
export function createDepthClear(layer) {
  const mesh = new THREE.Mesh(nothing, clearMaterial);
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  mesh.onBeforeRender = clearHook(layer);
  return mesh;
}
