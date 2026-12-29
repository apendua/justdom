import * as THREE from "three";
import { RAY_ONLY_LAYER } from "../../rayOnly.js";
import { watchStructure } from "../../structureChanges.js";
import { isDraw } from "../../drawOrder.js";
import { isBlocker } from "../blocker.js";
import { BentRay, isBent } from "../curve.js";

/**
 * @import { Object3D } from 'three';
 * @import { Curve, FlatRay } from "../curve.js";
 */

/**
 * A hit as the index hands it on. On a curved panel `point` is where the
 * ray meets the mesh in the room, and `flatPoint` where that is on the flat
 * panel, in world space too. A flat panel's hit, or one on a mesh the curve
 * does not bend, has only `point`.
 *
 * @typedef {THREE.Intersection & { flatPoint?: THREE.Vector3 }} PanelHit
 */

/**
 * A panel's record of what a ray can hit, kept by its paint batch, so that
 * a cast tests the panel without walking it (plan step 3.5).
 *
 * Two kinds of entry.
 *
 * A drawn entry is a box or a run the batch draws. The batch's rebuild
 * takes it in the walk that lays the instances (`take`), with the matrix
 * the walk met it at in the container's frame, and a move rewrites that
 * matrix where the batch rewrites the instance's (`move`). Its size is in
 * that matrix. A cast takes the ray into the container's frame once, and
 * into each entry's own with the inverse of that matrix, kept until the
 * entry moves: one plane, one rectangle. The few entries a ray meets are
 * then cast with their mesh's own `raycast`, which brings the side the
 * material faces and the trim `clipRaycast` put on it, and decides a ray on
 * an edge the way the walk did.
 *
 * A live entry is every other object under the container that a ray can
 * hit: a picture, a mesh that draws itself, a run the text batch declined,
 * a caret, a checkbox's tick, an overlay's blocker, an app's own mesh. They
 * are collected by a walk of the whole container, hidden subtrees included,
 * and each is cast as the manager's walk casts it, with its own `raycast`,
 * after a walk up to the container that reads its visibility then.
 *
 * The list is collected again at the first cast after either of two
 * events, and at no other time: the batch rebuilt, which can change which
 * meshes are drawn entries, or an object was mounted or unmounted under
 * the container through justdom's own mount, which the index hears of
 * through `watchStructure` (`structureChanges.js`). The element objects a
 * portal attaches itself come with a rebuild (`place` and the commit in
 * `portalNodes.js`). A mesh hidden or shown stays in the list, as its
 * visibility is read at the cast.
 *
 * Which hits count is decided at the cast, never stored: a hit counts when
 * everything from it up to the scene is visible and a registered object
 * sits at it or above it, which is what decided whether today's walk from
 * the registered objects reached it.
 *
 * On a curved panel the entries stay flat, and each is cast with the flat
 * ray for its own plane (`BentRay`): one for all the entries on a plane
 * parallel to the panel, and one for each place the ray crosses the plane
 * of an entry that is turned, the first that meets the entry being the hit,
 * front or back. The mesh's own `raycast` decides as it does on a flat
 * panel. Its point is then bent, and its distance is the one to the bent
 * point, with whatever the mesh put on top of the distance to its own
 * point, as a blocker does. Hits on one surface are at one point, so their
 * distances agree and the draw order decides between them, as it does on a
 * flat panel. A live entry the curve does not bend is cast with the ray as
 * it is.
 */
export class HitIndex {
  /** @type {Object3D} */
  #container;
  /** The drawn entries' meshes. @type {THREE.Mesh[]} */
  #meshes = [];
  /** Their matrices in the container's frame. @type {THREE.Matrix4[]} */
  #matrices = [];
  /** And the inverses, made at the first cast after a move. @type {THREE.Matrix4[]} */
  #inverses = [];
  /** Whether an entry's inverse is out of date. @type {boolean[]} */
  #moved = [];
  /** Whether an entry's matrix has no inverse: a box of no size. @type {boolean[]} */
  #flat = [];
  /** The rectangle each entry's geometry covers, in its own frame. @type {number[]} */
  #bounds = [];
  /**
   * On a curved panel, the plane each entry lies in, in the container's
   * frame, and the z of its furthest corner from the viewer. Made with the
   * inverse.
   *
   * @type {THREE.Plane[]}
   */
  #planes = [];
  /** @type {number[]} */
  #deepest = [];
  #count = 0;
  /** The drawn entries' meshes, for the walk that collects the rest. */
  #drawn = new Set();
  /** @type {Object3D[]} */
  #live = [];
  /** Whether a rebuild, a mount or an unmount has come since the last collect. */
  #liveStale = true;
  /** The ray of the cast, on a curved panel. @type {BentRay | null} */
  #bent;
  /** @type {Curve | null} */
  #curve;
  /**
   * The entries of a cast that are turned, by their place among the drawn
   * ones, or among the live ones counted on from those.
   *
   * @type {number[]}
   */
  #turned = [];
  /** The live entries' planes, for the cast. @type {THREE.Plane[]} */
  #livePlanes = [];

  /**
   * @param {Object3D} container
   * @param {Curve | null} [curve]
   */
  constructor(container, curve = null) {
    this.#container = container;
    this.#curve = curve;
    this.#bent = curve && new BentRay(curve);
    watchStructure(container, () => {
      this.#liveStale = true;
    });
  }

  /** How many drawn entries the last rebuild took. For tests. */
  get drawnCount() {
    return this.#count;
  }

  /** How many live entries the last collect found. For tests. */
  get liveCount() {
    this.#refresh();
    return this.#live.length;
  }

  /**
   * The batch's rebuild starts: every drawn entry goes, and the live ones
   * are collected again at the next cast.
   *
   * @returns {void}
   */
  begin() {
    for (let i = 0; i < this.#count; i++) {
      this.#meshes[i] = /** @type {any} */ (null);
    }
    this.#count = 0;
    this.#drawn.clear();
    this.#liveStale = true;
  }

  /**
   * Take a box or a run the rebuild's walk met, at its matrix in the
   * container's frame; hand back its entry, or -1 for a mesh whose geometry
   * is not a flat rectangle, which is left to the live entries.
   *
   * @param {THREE.Mesh} mesh
   * @param {THREE.Matrix4} matrix
   * @returns {number}
   */
  take(mesh, matrix) {
    const box = boundsOf(mesh.geometry);
    if (box.min.z !== 0 || box.max.z !== 0 || box.isEmpty()) {
      return -1;
    }
    const i = this.#count++;
    this.#meshes[i] = mesh;
    (this.#matrices[i] ??= new THREE.Matrix4()).copy(matrix);
    this.#inverses[i] ??= new THREE.Matrix4();
    this.#moved[i] = true;
    const at = 4 * i;
    this.#bounds[at] = box.min.x;
    this.#bounds[at + 1] = box.max.x;
    this.#bounds[at + 2] = box.min.y;
    this.#bounds[at + 3] = box.max.y;
    this.#drawn.add(mesh);
    return i;
  }

  /**
   * A drawn entry's matrix in the container's frame changed, where the
   * batch rewrote its instance's.
   *
   * @param {number} entry As `take` handed it back.
   * @param {THREE.Matrix4} matrix
   * @returns {void}
   */
  move(entry, matrix) {
    this.#matrices[entry].copy(matrix);
    this.#moved[entry] = true;
  }

  /**
   * Put the hits of `raycaster`'s ray on the panel in `out`, those that
   * count by `isRegistered` (see the class), unsorted.
   *
   * @param {THREE.Raycaster} raycaster
   * @param {(object: Object3D) => boolean} isRegistered
   * @param {PanelHit[]} out
   * @returns {void}
   */
  cast(raycaster, isRegistered, out) {
    const container = this.#container;
    if (!container.visible) {
      return;
    }
    // The container's ancestors once: all of them visible, and whether one
    // is registered, which makes every hit under it count.
    let above = false;
    for (let node = container.parent; node; node = node.parent) {
      if (!node.visible) {
        return;
      }
      above ||= isRegistered(node);
    }
    above ||= isRegistered(container);
    this.#refresh();
    if (this.#bent) {
      this.#castBent(this.#bent, raycaster, isRegistered, above, out);
      return;
    }
    toPanel.copy(container.matrixWorld).invert();
    panelRay.copy(raycaster.ray).applyMatrix4(toPanel);
    for (let i = 0; i < this.#count; i++) {
      this.#settle(i);
      // One of the few the ray meets: the mesh's own raycast decides, with
      // the side its material faces and the trim `clipRaycast` put on it,
      // so that a ray on an edge comes out as the walk had it.
      const mesh = this.#meshes[i];
      if (this.#meets(i, panelRay) && this.#counts(mesh, isRegistered, above)) {
        mesh.raycast(raycaster, out);
      }
    }
    const live = this.#live;
    for (let i = 0; i < live.length; i++) {
      const object = live[i];
      if (this.#castable(object, raycaster, isRegistered, above)) {
        object.raycast(raycaster, out);
      }
    }
  }

  /**
   * `cast` on a curved panel (see the class).
   *
   * @param {BentRay} bent
   * @param {THREE.Raycaster} raycaster
   * @param {(object: Object3D) => boolean} isRegistered
   * @param {boolean} above
   * @param {PanelHit[]} out
   */
  #castBent(bent, raycaster, isRegistered, above, out) {
    const count = this.#count;
    const turned = this.#turned;
    turned.length = 0;
    let deepest = -Infinity;
    bent.set(raycaster.ray);
    for (let i = 0; i < count; i++) {
      this.#settle(i);
      if (this.#flat[i]) {
        continue;
      }
      const plane = this.#planes[i];
      if (!isLevel(plane)) {
        turned.push(i);
        deepest = Math.max(deepest, this.#deepest[i]);
        continue;
      }
      const flat = bent.level(levelOf(plane));
      const mesh = this.#meshes[i];
      if (flat && this.#meets(i, flat.local) && this.#counts(mesh, isRegistered, above)) {
        this.#castFlat(mesh, flat, raycaster, out);
      }
    }
    const live = this.#live;
    for (let i = 0; i < live.length; i++) {
      const object = live[i];
      // The batch's own draws are among the live ones. Their instances are
      // on many planes, and what they draw is in the drawn entries.
      if (isDraw(object) || !this.#castable(object, raycaster, isRegistered, above)) {
        continue;
      }
      if (!isBentMesh(object)) {
        object.raycast(raycaster, out);
        continue;
      }
      // A blocker is met in the plane of the box it covers (`meetAtBox`).
      const inPlane = isBlocker(object) && object.parent ? object.parent : object;
      const { value: toPanel } = /** @type {Curve} */ (this.#curve).uniforms.uCurveFromWorld;
      const plane = (this.#livePlanes[i] ??= new THREE.Plane());
      if (!planeOf(entryMatrix.multiplyMatrices(toPanel, inPlane.matrixWorld), plane)) {
        continue;
      }
      if (isLevel(plane)) {
        const flat = bent.level(levelOf(plane));
        if (flat) {
          this.#castFlat(object, flat, raycaster, out);
        }
        continue;
      }
      turned.push(count + i);
      entryMatrix.multiplyMatrices(toPanel, object.matrixWorld);
      deepest = Math.max(deepest, deepestOf(boundsOf(object.geometry), entryMatrix));
    }
    if (!turned.length || !bent.reach(deepest)) {
      return;
    }
    for (const i of turned) {
      const object = i < count ? this.#meshes[i] : live[i - count];
      const plane = i < count ? this.#planes[i] : this.#livePlanes[i - count];
      const before = out.length;
      for (
        let step = bent.crossing(plane, 0);
        step && out.length === before;
        step = bent.crossing(plane, step)
      ) {
        if (
          i >= count ||
          (this.#meets(i, bent.crossed.local) && this.#counts(object, isRegistered, above))
        ) {
          this.#castFlat(object, bent.crossed, raycaster, out);
        }
      }
    }
  }

  /**
   * Cast an entry with a flat ray, and put its hits where they are in the
   * room.
   *
   * @param {Object3D} object
   * @param {FlatRay} flat
   * @param {THREE.Raycaster} raycaster The cast's own.
   * @param {PanelHit[]} out
   */
  #castFlat(object, flat, raycaster, out) {
    const curve = /** @type {Curve} */ (this.#curve);
    const { uCurveFromWorld, uCurveToWorld } = curve.uniforms;
    const first = out.length;
    flatCaster.ray.copy(flat.world);
    object.raycast(flatCaster, out);
    let kept = first;
    for (let i = first; i < out.length; i++) {
      const hit = out[i];
      // What the mesh put on top of the distance to its point.
      const added = hit.distance - flat.world.origin.distanceTo(hit.point);
      hit.flatPoint = hit.point;
      hit.point = curve
        .bend(hit.point.clone().applyMatrix4(uCurveFromWorld.value))
        .applyMatrix4(uCurveToWorld.value);
      hit.distance = raycaster.ray.origin.distanceTo(hit.point) + added;
      if (hit.distance >= raycaster.near && hit.distance <= raycaster.far) {
        out[kept++] = hit;
      }
    }
    out.length = kept;
  }

  /**
   * Bring what is made from a drawn entry's matrix up to it.
   *
   * @param {number} i
   */
  #settle(i) {
    if (!this.#moved[i]) {
      return;
    }
    this.#moved[i] = false;
    const matrix = this.#matrices[i];
    this.#flat[i] = matrix.determinant() === 0;
    if (this.#flat[i]) {
      return;
    }
    this.#inverses[i].copy(matrix).invert();
    if (this.#bent) {
      planeOf(matrix, (this.#planes[i] ??= new THREE.Plane()));
      this.#deepest[i] = deepestOf(boundsOf(this.#meshes[i].geometry), matrix);
    }
  }

  /**
   * Whether a ray meets a drawn entry's rectangle, by its inverse.
   *
   * @param {number} i
   * @param {THREE.Ray} ray In the container's frame.
   * @returns {boolean}
   */
  #meets(i, { origin, direction }) {
    if (this.#flat[i]) {
      return false;
    }
    const { x: ox, y: oy, z: oz } = origin;
    const { x: dx, y: dy, z: dz } = direction;
    const e = this.#inverses[i].elements;
    // The ray in the entry's own frame, where its quad lies on z = 0.
    const lz = e[2] * dx + e[6] * dy + e[10] * dz;
    if (lz === 0) {
      return false;
    }
    const pz = e[2] * ox + e[6] * oy + e[10] * oz + e[14];
    const t = -pz / lz;
    if (t < 0) {
      return false;
    }
    const bounds = this.#bounds;
    const at = 4 * i;
    const x = e[0] * ox + e[4] * oy + e[8] * oz + e[12] + t * (e[0] * dx + e[4] * dy + e[8] * dz);
    if (x < bounds[at] - EDGE || x > bounds[at + 1] + EDGE) {
      return false;
    }
    const y = e[1] * ox + e[5] * oy + e[9] * oz + e[13] + t * (e[1] * dx + e[5] * dy + e[9] * dz);
    return y >= bounds[at + 2] - EDGE && y <= bounds[at + 3] + EDGE;
  }

  /**
   * Whether a live entry is to be cast.
   *
   * @param {Object3D} object
   * @param {THREE.Raycaster} raycaster
   * @param {(object: Object3D) => boolean} isRegistered
   * @param {boolean} above
   * @returns {boolean}
   */
  #castable(object, raycaster, isRegistered, above) {
    return (
      (object.layers.test(raycaster.layers) || object.layers.isEnabled(RAY_ONLY_LAYER)) &&
      this.#counts(object, isRegistered, above)
    );
  }

  /**
   * Whether a hit on `object` counts: it and everything up to the
   * container visible, still under it, and a registered object at it or
   * above it (`above` for one over the container).
   *
   * @param {Object3D} object
   * @param {(object: Object3D) => boolean} isRegistered
   * @param {boolean} above
   * @returns {boolean}
   */
  #counts(object, isRegistered, above) {
    let registered = above;
    const container = this.#container;
    let node = /** @type {Object3D | null} */ (object);
    for (; node && node !== container; node = node.parent) {
      if (!node.visible) {
        return false;
      }
      registered ||= isRegistered(node);
    }
    return node === container && registered;
  }

  /**
   * Collect the live entries again if the list may be stale, by the two
   * events the class names: every object under the container a ray can
   * hit, hidden or not, that is not a drawn entry.
   *
   * @returns {void}
   */
  #refresh() {
    if (this.#liveStale) {
      this.#liveStale = false;
      this.#live.length = 0;
      const children = this.#container.children;
      for (let i = 0; i < children.length; i++) {
        this.#collect(children[i]);
      }
    }
  }

  /** @param {Object3D} object */
  #collect(object) {
    if (!this.#drawn.has(object) && object.raycast !== THREE.Object3D.prototype.raycast) {
      this.#live.push(object);
    }
    const children = object.children;
    for (let i = 0; i < children.length; i++) {
      this.#collect(children[i]);
    }
  }
}

/**
 * How far outside its rectangle, in the entry's own frame, a ray may land
 * and still be handed to the mesh's raycast. A ray on a box's edge can land
 * a rounding off it here, after the inverse matrix, and on it in three's
 * triangle test. A quad is a unit square in its own frame, so this is far
 * below a pixel.
 */
const EDGE = 1e-6;

/**
 * How far a plane's normal may lean and still count as parallel to the
 * panel: a transform that turns nothing leaves a rounding, and this much is
 * a millionth of a pixel across a panel 1,000 px wide.
 */
const LEAN = 1e-9;

const toPanel = new THREE.Matrix4();
const panelRay = new THREE.Ray();
/** What a curved panel's entries are cast with. */
const flatCaster = new THREE.Raycaster();
const entryMatrix = new THREE.Matrix4();
const across = new THREE.Vector3();
const down = new THREE.Vector3();
const corner = new THREE.Vector3();

/**
 * Whether the curve bends a live entry: a mesh whose material takes it, or
 * a blocker, which draws nothing and covers a box that is bent.
 *
 * @param {Object3D} object
 * @returns {object is THREE.Mesh}
 */
function isBentMesh(object) {
  return (
    object instanceof THREE.Mesh &&
    (isBlocker(object) || (!Array.isArray(object.material) && isBent(object.material)))
  );
}

/**
 * The plane z = 0 of a matrix's own frame.
 *
 * @param {THREE.Matrix4} matrix
 * @param {THREE.Plane} plane Where to put it.
 * @returns {boolean} False for a matrix that flattens the plane to a line.
 */
function planeOf(matrix, plane) {
  across.setFromMatrixColumn(matrix, 0);
  down.setFromMatrixColumn(matrix, 1);
  plane.normal.crossVectors(across, down);
  if (plane.normal.lengthSq() === 0) {
    return false;
  }
  plane.setFromNormalAndCoplanarPoint(
    plane.normal.normalize(),
    corner.setFromMatrixPosition(matrix),
  );
  return true;
}

/** @param {THREE.Plane} plane */
const isLevel = ({ normal }) => Math.abs(normal.x) < LEAN && Math.abs(normal.y) < LEAN;

/** The z of a plane parallel to the panel. @param {THREE.Plane} plane */
const levelOf = ({ normal, constant }) => -constant / normal.z;

/**
 * @param {THREE.BufferGeometry} geometry
 * @returns {THREE.Box3}
 */
function boundsOf(geometry) {
  if (!geometry.boundingBox) {
    geometry.computeBoundingBox();
  }
  return /** @type {THREE.Box3} */ (geometry.boundingBox);
}

/**
 * The z of the corner of a flat rectangle that is furthest from the viewer.
 *
 * @param {THREE.Box3} box
 * @param {THREE.Matrix4} matrix
 * @returns {number}
 */
function deepestOf({ min, max }, { elements: e }) {
  return e[14] + Math.max(e[2] * min.x, e[2] * max.x) + Math.max(e[6] * min.y, e[6] * max.y);
}
