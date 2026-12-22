import * as THREE from "three";
import { RAY_ONLY_LAYER } from "../../rayOnly.js";
import { watchStructure } from "../../structureChanges.js";

/**
 * @import { Object3D } from 'three';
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
  #count = 0;
  /** The drawn entries' meshes, for the walk that collects the rest. */
  #drawn = new Set();
  /** @type {Object3D[]} */
  #live = [];
  /** Whether a rebuild, a mount or an unmount has come since the last collect. */
  #liveStale = true;

  /** @param {Object3D} container */
  constructor(container) {
    this.#container = container;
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
    const i = this.#count;
    if (!this.#bound(i, mesh.geometry)) {
      return -1;
    }
    this.#count += 1;
    this.#meshes[i] = mesh;
    (this.#matrices[i] ??= new THREE.Matrix4()).copy(matrix);
    this.#inverses[i] ??= new THREE.Matrix4();
    this.#moved[i] = true;
    this.#drawn.add(mesh);
    return i;
  }

  /**
   * Write the rectangle `geometry` covers as entry `i`'s, or say it is not
   * a flat rectangle, and write nothing.
   *
   * @param {number} i
   * @param {THREE.BufferGeometry} geometry
   * @returns {boolean}
   */
  #bound(i, geometry) {
    if (!geometry.boundingBox) {
      geometry.computeBoundingBox();
    }
    const box = /** @type {THREE.Box3} */ (geometry.boundingBox);
    if (box.min.z !== 0 || box.max.z !== 0 || box.isEmpty()) {
      return false;
    }
    const at = 4 * i;
    this.#bounds[at] = box.min.x;
    this.#bounds[at + 1] = box.max.x;
    this.#bounds[at + 2] = box.min.y;
    this.#bounds[at + 3] = box.max.y;
    return true;
  }

  /**
   * A drawn entry's geometry changed, where the batch rewrote its instance
   * without a rebuild: a run that shows a raster of another size. False
   * when the geometry is no longer a flat rectangle, which only a rebuild
   * can leave to the live entries.
   *
   * @param {number} entry As `take` handed it back.
   * @returns {boolean}
   */
  resize(entry) {
    return this.#bound(entry, this.#meshes[entry].geometry);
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
   * @param {THREE.Intersection[]} out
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
    toPanel.copy(container.matrixWorld).invert();
    origin.copy(raycaster.ray.origin).applyMatrix4(toPanel);
    direction.copy(raycaster.ray.direction).transformDirection(toPanel);
    this.#castDrawn(raycaster, isRegistered, above, out);
    this.#castLive(raycaster, isRegistered, above, out);
  }

  /**
   * @param {THREE.Raycaster} raycaster
   * @param {(object: Object3D) => boolean} isRegistered
   * @param {boolean} above
   * @param {THREE.Intersection[]} out
   */
  #castDrawn(raycaster, isRegistered, above, out) {
    const ox = origin.x;
    const oy = origin.y;
    const oz = origin.z;
    const dx = direction.x;
    const dy = direction.y;
    const dz = direction.z;
    const bounds = this.#bounds;
    for (let i = 0; i < this.#count; i++) {
      if (this.#moved[i]) {
        this.#moved[i] = false;
        const matrix = this.#matrices[i];
        this.#flat[i] = matrix.determinant() === 0;
        if (!this.#flat[i]) {
          this.#inverses[i].copy(matrix).invert();
        }
      }
      if (this.#flat[i]) {
        continue;
      }
      const e = this.#inverses[i].elements;
      // The ray in the entry's own frame, where its quad lies on z = 0.
      const lz = e[2] * dx + e[6] * dy + e[10] * dz;
      if (lz === 0) {
        continue;
      }
      const pz = e[2] * ox + e[6] * oy + e[10] * oz + e[14];
      const t = -pz / lz;
      if (t < 0) {
        continue;
      }
      const x = e[0] * ox + e[4] * oy + e[8] * oz + e[12] + t * (e[0] * dx + e[4] * dy + e[8] * dz);
      const at = 4 * i;
      if (x < bounds[at] - EDGE || x > bounds[at + 1] + EDGE) {
        continue;
      }
      const y = e[1] * ox + e[5] * oy + e[9] * oz + e[13] + t * (e[1] * dx + e[5] * dy + e[9] * dz);
      if (y < bounds[at + 2] - EDGE || y > bounds[at + 3] + EDGE) {
        continue;
      }
      // One of the few the ray meets: the mesh's own raycast decides, with
      // the side its material faces and the trim `clipRaycast` put on it,
      // so that a ray on an edge comes out as the walk had it.
      const mesh = this.#meshes[i];
      if (this.#counts(mesh, isRegistered, above)) {
        mesh.raycast(raycaster, out);
      }
    }
  }

  /**
   * @param {THREE.Raycaster} raycaster
   * @param {(object: Object3D) => boolean} isRegistered
   * @param {boolean} above
   * @param {THREE.Intersection[]} out
   */
  #castLive(raycaster, isRegistered, above, out) {
    const live = this.#live;
    for (let i = 0; i < live.length; i++) {
      const object = live[i];
      if (
        !(object.layers.test(raycaster.layers) || object.layers.isEnabled(RAY_ONLY_LAYER)) ||
        !this.#counts(object, isRegistered, above)
      ) {
        continue;
      }
      object.raycast(raycaster, out);
    }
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

/** Scratch for `cast`. */
/**
 * How far outside its rectangle, in the entry's own frame, a ray may land
 * and still be handed to the mesh's raycast. A ray on a box's edge can land
 * a rounding off it here, after the inverse matrix, and on it in three's
 * triangle test. A quad is a unit square in its own frame, so this is far
 * below a pixel.
 */
const EDGE = 1e-6;

const toPanel = new THREE.Matrix4();
const origin = new THREE.Vector3();
const direction = new THREE.Vector3();
