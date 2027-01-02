import * as THREE from "three";
import { createProperty, withComputation } from "justdom-signal";

/**
 * @import {Material, Mesh, Object3D, Vector3, WebGLProgramParametersWithUniforms} from 'three';
 */

/*
 * A panel bent onto the inside of a vertical cylinder, or as a turning leaf
 * of a book.
 *
 * Everything a panel lays out, orders, clips and rasterizes stays flat. The
 * bend is the last thing that happens to a vertex before the container's own
 * matrix, and this module is the one place that knows its arithmetic: the
 * map in JS and in GLSL, the uniforms the panel's materials share, the strip
 * a box is drawn with, since a quad of four corners cannot bend, and the way
 * back for a ray from the room (`BentRay`).
 *
 * It works in the container's frame: px, x right, y down, and the viewer on
 * the negative z side.
 *
 * A cylinder's axis is vertical, R px in front of the panel's middle. The
 * rules:
 *
 * - The panel's middle does not move, and its edges come towards the viewer.
 * - A panel never covers more than half a turn, so the radius in use is the
 *   one asked for or the panel's width over pi, whichever is larger.
 * - A layer raised towards the viewer stays short of the axis: z is held
 *   above -0.9 R, on both sides of the map's two versions.
 * - The radius and the middle follow the panel's width and the radius asked
 *   for, and `placeContainer` alone writes them (`Curve.resize`). A radius
 *   given as a function is read there, so the effect that places the panel
 *   runs again when it changes, and the bend with the rest of that commit.
 * - Only the inside is drawn (`CURVE_FRAGMENT_GLSL`).
 *
 * A leaf is hinged at its left or right edge and has turned about it, towards
 * the viewer, by one angle at the hinge and another at the free edge. The
 * rules:
 *
 * - Between the two the panel runs in an even arc as long as the panel is
 *   wide. `leafPoint` is that arc, and the GLSL is written after it.
 * - The angles are read before each draw and by each new ray
 *   (`Curve.follow`), and no computation tracks them, so a turn costs no
 *   reactive work.
 * - Only the front is drawn, whichever way the arc curves. The shader hands
 *   the fragment the way the front faces, where a cylinder's hands it the
 *   way to the axis.
 * - It takes rays while it is at rest: where it says so itself, or else with
 *   both angles at 0. With those it is the flat panel, moved up by its lift,
 *   and takes rays as that. With others a ray is taken back through the arc.
 *
 * A radius of 0 stands for no bend, for a picture of the panel as it is laid
 * out (`Curve.flattened`): the same programs, and nothing moves.
 *
 * A panel with no curve has none of this. Its materials get no define, no
 * uniform and no patch, and its quads keep their four corners.
 */

/** How many columns a box, a run of text or a picture is bent in. */
export const CURVE_COLUMNS = 16;

/** How near the axis a raised layer may come, as a share of the radius. */
const HIGHEST_LIFT = 0.9;

/**
 * How a panel is bent: `PortalOptions.curve`.
 *
 * @typedef {CylinderOptions | LeafOptions} CurveOptions
 */

/**
 * @typedef {object} CylinderOptions
 * @property {"cylinder"} shape
 * @property {number | (() => number)} radius In the units of the panel's
 *   parent. Best close to the distance the panel is seen from. A function may
 *   read signals, and the panel is bent again when they change.
 */

/**
 * A page of a book: hinged at one edge and turned about it, towards the
 * viewer, in an even arc from the hinge to the free edge. The angles are in
 * radians, 0 where the panel lies flat and pi where it has turned all the way
 * over. They are read before each draw and are not tracked, so they may
 * change every frame.
 *
 * @typedef {object} LeafOptions
 * @property {"leaf"} shape
 * @property {"left" | "right"} hinge The edge that stays where it is.
 * @property {() => number} angle How far the panel has turned at the hinge.
 * @property {() => number} edgeAngle And at its free edge.
 * @property {number} [lift] How far in front of the surface that turns the
 *   panel is drawn, in the panel's px, 0 by default: for a page on a sheet
 *   that is drawn too, half the sheet's thickness and a little more.
 * @property {() => boolean} [isAtRest] Whether the panel lies still and takes
 *   rays, bent as it is. Read as the angles are. Without it, the panel takes
 *   rays while both angles are 0.
 */

/**
 * A point of a leaf, seen from the end of its hinge: `x` out from the hinge
 * along the flat panel, `z` up from it towards the viewer, and how far the
 * leaf has turned there, in radians.
 *
 * @typedef {{ x: number, z: number, angle: number }} LeafPoint
 */

/** Under this many radians, sin(a) / a is taken from its series. */
const SMALL_ANGLE = 1e-3;

/**
 * Where a point of a turning leaf is. The leaf is an arc as long as it is
 * wide, which turns evenly from `angle` at the hinge to `edgeAngle` at the
 * free edge, and goes on the same way past both.
 *
 * @param {number} along How far from the hinge the point is on the flat leaf.
 * @param {number} width The leaf's, in the same units.
 * @param {number} angle How far the leaf has turned at the hinge, in radians.
 * @param {number} edgeAngle And at its free edge.
 * @param {LeafPoint} target Written with the point.
 * @returns {LeafPoint} `target`.
 */
export function leafPoint(along, width, angle, edgeAngle, target) {
  // The chord from the hinge to the point leaves the hinge at the angle the
  // arc has halfway.
  const half = width > 0 ? (0.5 * (edgeAngle - angle) * along) / width : 0;
  const chord =
    along * (Math.abs(half) < SMALL_ANGLE ? 1 - (half * half) / 6 : Math.sin(half) / half);
  target.x = chord * Math.cos(angle + half);
  target.z = chord * Math.sin(angle + half);
  target.angle = angle + 2 * half;
  return target;
}

/** Scratch for a leaf's `Curve.bend` and `Curve.angleAt`. @type {LeafPoint} */
const onLeaf = { x: 0, z: 0, angle: 0 };

/** The curves by the container they bend. @type {WeakMap<Object3D, Curve>} */
const containers = new WeakMap();

/**
 * The curve an object is drawn on: the one of the container it is in, null
 * for an object in a flat panel or in none.
 *
 * @param {Object3D} object
 * @returns {Curve | null}
 */
export function curveAbove(object) {
  for (let node = /** @type {Object3D | null} */ (object); node; node = node.parent) {
    const curve = containers.get(node);
    if (curve) {
      return curve;
    }
  }
  return null;
}

/**
 * The curve of one panel, shared by every material the panel draws with.
 */
export class Curve {
  /** The panel's container, whose frame the map is in. @type {Object3D} */
  #container;
  /**
   * The radius asked for, in px. A leaf has none, and any that is not 0 says
   * that it is bent.
   *
   * @type {() => number}
   */
  #asked = () => 1;
  /** How a leaf turns, null for a cylinder. @type {LeafOptions | null} */
  #leaf = null;
  /** Whether a leaf says that it is at rest, as `follow` last asked. */
  #resting = false;
  /** The container's world matrix as last inverted. */
  #inverted = new THREE.Matrix4();

  /**
   * By reference in every material of the panel, so a write here is a write
   * to all of them. `uCurve` is the middle's x and the radius in use, which
   * for a leaf is 1 and says only that it is bent. `uLeaf` is a leaf's hinge,
   * 1 on the left and -1 on the right, its angles at the hinge and at the
   * free edge, and its lift, all 0 for a cylinder. The matrices are the
   * container's world matrix and its inverse, for a mesh whose own matrix is
   * not in the container's frame.
   */
  uniforms = {
    uCurve: { value: new THREE.Vector2(0, 1) },
    uLeaf: { value: new THREE.Vector4(0, 0, 0, 0) },
    uCurveToWorld: { value: new THREE.Matrix4() },
    uCurveFromWorld: { value: new THREE.Matrix4() },
  };

  /**
   * The ray last asked about, for the panel's hits and its gestures, which
   * each set it to their own before they ask.
   */
  ray = new BentRay(this);

  /**
   * How wide the panel is laid out, in px, for what is built to be bent
   * (`cellSize` in `svg/cut.js`): a tracked read, where the uniforms' are
   * not.
   *
   * @type {() => number}
   */
  panelWidth;

  /**
   * @param {Object3D} container
   * @param {number | (() => number) | LeafOptions} shape A cylinder's radius,
   *   in px, or how a leaf turns.
   * @param {() => number} [panelWidth]
   */
  constructor(container, shape, panelWidth = () => 0) {
    this.#container = container;
    if (typeof shape === "object") {
      this.#leaf = shape;
      this.uniforms.uLeaf.value.set(shape.hinge === "left" ? 1 : -1, 0, 0, shape.lift ?? 0);
    } else {
      this.#asked = typeof shape === "function" ? shape : () => shape;
    }
    this.panelWidth = panelWidth;
    containers.set(container, this);
    this.resize(0);
  }

  /**
   * Bend a panel of this width, to the radius asked for now. A tracked read
   * of it.
   *
   * @param {number} width In px.
   * @returns {void}
   */
  resize(width) {
    const asked = this.#asked();
    this.uniforms.uCurve.value.set(
      width / 2,
      this.#leaf ? asked : Math.max(asked, width / Math.PI),
    );
  }

  /** Whether the panel is a leaf. */
  get isLeaf() {
    return this.#leaf !== null;
  }

  /** Whether it is one that lies flat, as `follow` last read its angles. */
  get isFlatLeaf() {
    const { y: angle, z: edgeAngle } = this.uniforms.uLeaf.value;
    return this.isLeaf && angle === 0 && edgeAngle === 0;
  }

  /** Whether rays meet the panel, as `follow` last read it. */
  get takesRays() {
    return !this.#leaf || (this.#leaf.isAtRest ? this.#resting : this.isFlatLeaf);
  }

  /**
   * Bring the matrices up to the container's, and a leaf's angles up to what
   * its functions say. Called before each draw of a bent mesh, so that a
   * carry, or anything above the panel that moves, is followed in the frame
   * it happens in. For a cylinder it costs a comparison when nothing moved.
   *
   * @returns {void}
   */
  follow() {
    if (this.#leaf) {
      const { value } = this.uniforms.uLeaf;
      value.y = withComputation(null, this.#leaf.angle);
      value.z = withComputation(null, this.#leaf.edgeAngle);
      if (this.#leaf.isAtRest) {
        this.#resting = withComputation(null, this.#leaf.isAtRest);
      }
    }
    const { matrixWorld } = this.#container;
    if (this.#inverted.equals(matrixWorld)) {
      return;
    }
    this.#inverted.copy(matrixWorld);
    this.uniforms.uCurveToWorld.value.copy(matrixWorld);
    this.uniforms.uCurveFromWorld.value.copy(matrixWorld).invert();
  }

  /**
   * Draw the panel's materials as if it were flat.
   *
   * @param {() => void} draw
   * @returns {void}
   */
  flattened(draw) {
    const { value } = this.uniforms.uCurve;
    const radius = value.y;
    value.y = 0;
    try {
      draw();
    } finally {
      value.y = radius;
    }
  }

  /**
   * How far the panel has turned at `x`, in radians: about the vertical,
   * positive where its right-hand side has come towards the viewer.
   *
   * @param {number} x In the container's frame.
   * @returns {number}
   */
  angleAt(x) {
    if (this.#leaf) {
      return this.uniforms.uLeaf.value.x * this.#leafAt(x).angle;
    }
    const { x: middle, y: radius } = this.uniforms.uCurve.value;
    return (x - middle) / radius;
  }

  /**
   * Where a leaf is at `x`, as `follow` last read its angles.
   *
   * @param {number} x In the container's frame.
   * @returns {LeafPoint} Good until the next call.
   */
  #leafAt(x) {
    const { x: middle } = this.uniforms.uCurve.value;
    const { x: hinge, y: angle, z: edgeAngle } = this.uniforms.uLeaf.value;
    return leafPoint(middle + hinge * (x - middle), 2 * middle, angle, edgeAngle, onLeaf);
  }

  /**
   * Take a point of the flat panel to where it is drawn, in place.
   *
   * @param {Vector3} point In the container's frame.
   * @returns {Vector3} The same point.
   */
  bend(point) {
    const { x: middle, y: radius } = this.uniforms.uCurve.value;
    if (this.#leaf) {
      const { x: hinge, w: lift } = this.uniforms.uLeaf.value;
      const { x: out, z: up, angle } = this.#leafAt(point.x);
      const behind = point.z - lift;
      return point.set(
        middle - hinge * middle + hinge * (out + behind * Math.sin(angle)),
        point.y,
        behind * Math.cos(angle) - up,
      );
    }
    const angle = this.angleAt(point.x);
    const reach = radius + Math.max(point.z, -HIGHEST_LIFT * radius);
    return point.set(middle + reach * Math.sin(angle), point.y, reach * Math.cos(angle) - radius);
  }

  /**
   * The inverse of a cylinder's `bend`, in place: where on the flat panel a
   * point of the room is. Not asked of a leaf, whose rays need none
   * (`BentRay`).
   *
   * @param {Vector3} point In the container's frame.
   * @returns {Vector3} The same point.
   */
  unbend(point) {
    const { x: middle, y: radius } = this.uniforms.uCurve.value;
    const across = point.x - middle;
    const out = point.z + radius;
    return point.set(
      middle + radius * Math.atan2(across, out),
      point.y,
      Math.hypot(across, out) - radius,
    );
  }
}

/**
 * A ray in the flat panel, in the container's frame and in the world's, and
 * the point it is for, in the container's.
 *
 * @typedef {{ point: Vector3, local: THREE.Ray, world: THREE.Ray }} FlatRay
 */

/** @returns {FlatRay} */
const createFlatRay = () => ({
  point: new THREE.Vector3(),
  local: new THREE.Ray(),
  world: new THREE.Ray(),
});

/**
 * A ray's hit on a panel. On a curved one `point` is where the ray meets
 * the mesh in the room, and `flatPoint` where that is on the flat panel, in
 * world space too. A flat panel's hit, or one on a mesh the curve does not
 * bend, has only `point`.
 *
 * @typedef {THREE.Intersection & { flatPoint?: Vector3 }} PanelHit
 */

/**
 * The point of a hit to take into a panel's px, or into the px of anything
 * in it: the one on the flat panel.
 *
 * @param {PanelHit} hit
 * @returns {Vector3} In world space.
 */
export function flatPointOf(hit) {
  return hit.flatPoint ?? hit.point;
}

/**
 * How far a plane's normal may lean and still count as parallel to the
 * panel: a transform that turns nothing leaves a rounding, and this much is
 * a millionth of a pixel across a panel 1,000 px wide.
 */
const LEAN = 1e-9;

/** Whether a plane is parallel to the panel. @param {THREE.Plane} plane */
export const isLevel = ({ normal }) => Math.abs(normal.x) < LEAN && Math.abs(normal.y) < LEAN;

/** The z of such a plane. @param {THREE.Plane} plane */
const levelOf = ({ normal, constant }) => -constant / normal.z;

/** Scratch for `planeOf`. */
const acrossPlane = new THREE.Vector3();
const downPlane = new THREE.Vector3();

/**
 * The plane z = 0 of a matrix's own frame.
 *
 * @param {THREE.Matrix4} matrix
 * @param {THREE.Plane} plane Where to put it.
 * @returns {boolean} False for a matrix that flattens the plane to a line.
 */
export function planeOf(matrix, plane) {
  acrossPlane.setFromMatrixColumn(matrix, 0);
  downPlane.setFromMatrixColumn(matrix, 1);
  plane.normal.crossVectors(acrossPlane, downPlane);
  if (plane.normal.lengthSq() === 0) {
    return false;
  }
  plane.setFromNormalAndCoplanarPoint(
    plane.normal.normalize(),
    acrossPlane.setFromMatrixPosition(matrix),
  );
  return true;
}

/** How far before the point it is for a flat ray starts, in px. */
const RUN_UP = 100;

/**
 * How near the axis's direction a ray may point and still turn across it:
 * the squared sine of the angle, a millionth of a radian.
 */
const ALONG_AXIS = 1e-12;

/** How many equal steps a ray is cut into to look for turned planes. */
const RAY_STEPS = 16;

/**
 * How far behind the panel to look for turned planes when nothing says how
 * deep they go, as a share of the radius.
 */
const DEEP_ENOUGH = 0.6;

/** How near a turned plane a crossing is brought, in px. */
const ON_PLANE = 1e-6;

/** And in how many tries, or there is none. */
const NARROWINGS = 40;

/**
 * One ray from the room, on a curved panel.
 *
 * The ray is straight in the room, and unbending each of its points gives a
 * path in the flat panel that is not. So there is a flat ray for each place
 * the path meets something: the path's tangent there, which goes through
 * the point the ray meets and is what everything that takes a ray can be
 * asked with.
 *
 * - The path is followed only where it moves away from the axis. Before
 *   that the ray sees the outside of the curve, which is not drawn.
 * - A plane parallel to the panel is a cylinder in the room, and where the
 *   ray leaves that is known exactly. Things on one such plane share the
 *   flat ray.
 * - The path can cross any other plane twice, so its crossings are searched
 *   for, on the part of it `reach` has worked out: from a tenth of the
 *   radius out, where no layer comes nearer the axis, to the deepest thing
 *   asked about, and within a quarter turn of the panel's middle, where the
 *   angle cannot wrap. A plane is tested against the ends of 16 equal steps
 *   along that part, and a step with an end on each side of it is narrowed
 *   to 1e-6 px. One that does not get there in 40 tries is no crossing. A
 *   plane crossed twice within one step is missed, which takes a card seen
 *   nearly edge on.
 *
 * A leaf that is bent is a cylinder too, whose axis may be on either side of
 * it and far away, so the sums are written with its curvature, which may be
 * 0, in place of a radius. The path is followed where it moves towards the
 * back, from the start of the ray, as only the front is drawn.
 *
 * On a leaf that lies flat the path is the ray itself, moved back by the
 * lift, and meets each plane once, when it comes from the front. On a leaf
 * off its rest no ray meets anything.
 */
export class BentRay {
  /** @type {Curve} */
  #curve;
  /** The ray in the container's frame. */
  #ray = new THREE.Ray();
  /** Where the ray starts, seen from the axis: across, and out from it. */
  #across = 0;
  #out = 0;
  /**
   * The squared distance from the axis, as a quadratic in the distance
   * along the ray: `#a t² + 2 #b t + #c`.
   */
  #a = 0;
  #b = 0;
  #c = 0;
  /**
   * For a leaf that is bent: its curvature, positive where it curves towards
   * the viewer, and the ray in the frame of its hinge, in which the leaf
   * leaves the hinge along x and the viewer is up the z axis.
   */
  #curvature = 0;
  #hingeX = 0;
  #hingeZ = 0;
  #hingeDx = 0;
  #hingeDz = 0;
  /**
   * What `#level` has answered for this ray, the first `#levelCount` of
   * them. The rest are left from other rays, to be written again: a cast
   * runs for each hand in each frame, and makes nothing here. Searched in
   * line, since a panel's raised layers are on a few planes.
   *
   * @type {{ z: number, met: boolean, flat: FlatRay }[]}
   */
  #levels = [];
  #levelCount = 0;
  /** Where along the ray the search starts, and how long a step is. */
  #from = 0;
  #step = 0;
  /** Whether there is a part to search, once `reach` has been asked. */
  #reaches = false;
  /** The path at the ends of the steps. */
  #path = Array.from({ length: RAY_STEPS + 1 }, () => new THREE.Vector3());
  /** The flat ray at the last crossing of a turned plane. */
  #found = createFlatRay();
  /** The flat ray at the last crossing `crossing` found, of any plane. */
  crossed = this.#found;

  /** @param {Curve} curve */
  constructor(curve) {
    this.#curve = curve;
  }

  /**
   * Take a new ray.
   *
   * @param {THREE.Ray} ray In world space.
   * @returns {this}
   */
  set(ray) {
    this.#curve.follow();
    const { uCurve, uCurveFromWorld } = this.#curve.uniforms;
    const { origin, direction } = this.#ray.copy(ray).applyMatrix4(uCurveFromWorld.value);
    this.#levelCount = 0;
    this.#reaches = false;
    if (this.#curve.isLeaf) {
      this.#setLeaf();
      return this;
    }
    this.#across = origin.x - uCurve.value.x;
    this.#out = origin.z + uCurve.value.y;
    this.#a = direction.x ** 2 + direction.z ** 2;
    this.#b = this.#across * direction.x + this.#out * direction.z;
    this.#c = this.#across ** 2 + this.#out ** 2;
    if (this.#a < ALONG_AXIS) {
      // Nought over nought from here on: it meets no cylinder.
      this.#a = 0;
      this.#b = 0;
    }
    return this;
  }

  /** What `set` does for a leaf. The squared distance is from its hinge. */
  #setLeaf() {
    const { origin, direction } = this.#ray;
    const { uCurve, uLeaf } = this.#curve.uniforms;
    const { x: middle } = uCurve.value;
    const { x: hinge, y: angle, z: edgeAngle, w: lift } = uLeaf.value;
    if (this.#curve.isFlatLeaf) {
      origin.z += lift;
      return;
    }
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    const out = middle + hinge * (origin.x - middle);
    this.#curvature = middle > 0 ? (edgeAngle - angle) / (2 * middle) : 0;
    this.#hingeX = out * cos - origin.z * sin;
    this.#hingeZ = -out * sin - origin.z * cos;
    this.#hingeDx = hinge * direction.x * cos - direction.z * sin;
    this.#hingeDz = -hinge * direction.x * sin - direction.z * cos;
    this.#a = this.#hingeDx ** 2 + this.#hingeDz ** 2;
    this.#b = this.#hingeX * this.#hingeDx + this.#hingeZ * this.#hingeDz;
    this.#c = this.#hingeX ** 2 + this.#hingeZ ** 2;
  }

  /**
   * The flat ray for the plane parallel to the panel at `z`, or null where
   * the ray does not meet the inside of it.
   *
   * @param {number} z In the container's frame.
   * @returns {FlatRay | null}
   */
  #level(z) {
    for (let i = 0; i < this.#levelCount; i += 1) {
      const level = this.#levels[i];
      if (level.z === z) {
        return level.met ? level.flat : null;
      }
    }
    const level = (this.#levels[this.#levelCount++] ??= {
      z,
      met: false,
      flat: createFlatRay(),
    });
    const { uCurve, uLeaf } = this.#curve.uniforms;
    const radius = uCurve.value.y;
    const at = this.#curve.isLeaf
      ? this.#lands(uLeaf.value.w - z)
      : this.#leaves(radius + Math.max(z, -HIGHEST_LIFT * radius));
    level.z = z;
    level.met = at > 0;
    if (!level.met) {
      return null;
    }
    this.#unbendAt(at, level.flat.point, tangent);
    // A layer held short of the axis is drawn nearer than it is.
    level.flat.point.z = z;
    this.#aim(level.flat);
    return level.flat;
  }

  /**
   * Get ready to look for crossings of turned planes (`crossing`). Without
   * it none is found.
   *
   * @param {number} [deepest] The z of the furthest point from the viewer
   *   of anything that will be asked about, in the container's frame.
   * @returns {void}
   */
  reach(deepest) {
    if (this.#curve.isLeaf) {
      if (!this.#curve.isFlatLeaf) {
        this.#reachLeaf(deepest);
      }
      return;
    }
    const radius = this.#curve.uniforms.uCurve.value.y;
    deepest ??= DEEP_ENOUGH * radius;
    const slope = this.#ray.direction.z;
    // Where the ray leaves the core, or passes nearest the axis.
    let from = this.#leaves((1 - HIGHEST_LIFT) * radius);
    if (Number.isNaN(from)) {
      from = -this.#b / this.#a;
    }
    from = Math.max(from, 0);
    // A pixel more, so that a crossing at the deepest point is inside.
    let to = this.#leaves(Math.max(radius + deepest + 1, 0));
    // Within a quarter turn is in front of the axis.
    const abreast = -this.#out / slope;
    if (slope > 0) {
      from = Math.max(from, abreast);
    } else if (slope < 0) {
      to = Math.min(to, abreast);
    } else if (this.#out <= 0) {
      return;
    }
    this.#cut(from, to);
  }

  /**
   * `reach` on a leaf that is bent.
   *
   * @param {number} [deepest]
   * @returns {void}
   */
  #reachLeaf(deepest) {
    const { uCurve, uLeaf } = this.#curve.uniforms;
    deepest ??= 2 * uCurve.value.x;
    // No deeper than the axis, where that is behind the leaf.
    const behind = this.#curvature < 0 ? 1 / this.#curvature : -Infinity;
    let to = this.#lands(Math.max(uLeaf.value.w - deepest - 1, behind));
    // Where the ray is nearest the axis, and turns from or to the front.
    const turns = (this.#hingeDz / this.#curvature - this.#b) / this.#a;
    let from = 0;
    if (this.#curvature > 0) {
      from = Math.max(0, turns);
    } else if (this.#curvature < 0 && Number.isNaN(to)) {
      to = turns;
    }
    this.#cut(from, to);
  }

  /**
   * Cut the part of the ray that is searched into its steps.
   *
   * @param {number} from
   * @param {number} to
   * @returns {void}
   */
  #cut(from, to) {
    if (!(to > from && to < Infinity)) {
      return;
    }
    this.#from = from;
    this.#step = (to - from) / RAY_STEPS;
    for (let i = 0; i <= RAY_STEPS; i += 1) {
      this.#unbendAt(from + i * this.#step, this.#path[i], tangent);
    }
    this.#reaches = true;
  }

  /**
   * Find where the path next crosses a plane, and put the flat ray there in
   * `crossed`, which holds until the next one is asked for.
   *
   * @param {THREE.Plane} plane In the container's frame.
   * @param {number} after What the last crossing of this plane came back
   *   with, 0 to start.
   * @returns {number} What to ask for the next one with, or 0 when there is
   *   no crossing.
   */
  crossing(plane, after) {
    if (!this.#curve.takesRays) {
      return 0;
    }
    if (this.#curve.isFlatLeaf) {
      this.crossed = this.#found;
      return !after && this.#crossesFlat(plane) ? 1 : 0;
    }
    if (isLevel(plane)) {
      const flat = after ? null : this.#level(levelOf(plane));
      this.crossed = flat ?? this.#found;
      return flat ? 1 : 0;
    }
    if (!this.#reaches) {
      return 0;
    }
    this.crossed = this.#found;
    let behind = plane.distanceToPoint(this.#path[after]);
    for (let i = after + 1; i <= RAY_STEPS; i += 1) {
      const ahead = plane.distanceToPoint(this.#path[i]);
      if (behind * ahead <= 0 && behind !== ahead) {
        const start = this.#from + (i - 1) * this.#step;
        if (this.#narrow(plane, start, behind, ahead)) {
          this.#aim(this.crossed);
          return i;
        }
      }
      behind = ahead;
    }
    return 0;
  }

  /**
   * `crossing` on a leaf that lies flat.
   *
   * @param {THREE.Plane} plane In the container's frame.
   * @returns {boolean} Whether there is one, in `#found`.
   */
  #crossesFlat(plane) {
    const { direction } = this.#ray;
    if (direction.z <= 0 || !this.#ray.intersectPlane(plane, this.#found.point)) {
      return false;
    }
    tangent.copy(direction);
    this.#aim(this.#found);
    return true;
  }

  /**
   * Where the ray first crosses the plane of an object's own frame, for a
   * gesture, which goes on past the panel's edges as the cylinder does: up
   * to a quarter turn from the panel's middle, on any plane. A leaf that lies
   * flat goes on as a flat panel does.
   *
   * @param {THREE.Matrix4} matrixWorld The object's.
   * @param {Vector3} target Written with the point on the flat panel, in
   *   world space.
   * @returns {boolean} False, with nothing written, where there is none.
   */
  sample(matrixWorld, target) {
    const { uCurve, uCurveFromWorld, uCurveToWorld } = this.#curve.uniforms;
    if (!planeOf(sampledMatrix.multiplyMatrices(uCurveFromWorld.value, matrixWorld), sampled)) {
      return false;
    }
    if (!isLevel(sampled)) {
      this.reach();
    }
    if (!this.crossing(sampled, 0)) {
      return false;
    }
    const { point } = this.crossed;
    const { x: middle, y: radius } = uCurve.value;
    const curvature = this.#curve.isLeaf ? this.#curvature : 1 / radius;
    if (!this.#curve.isFlatLeaf && Math.abs((point.x - middle) * curvature) > Math.PI / 2) {
      return false;
    }
    target.copy(point).applyMatrix4(uCurveToWorld.value);
    return true;
  }

  /**
   * Bring `#found` and `tangent` to where the path crosses a plane within one
   * step: Newton's method, and halving where it would leave the step.
   *
   * @param {THREE.Plane} plane
   * @param {number} start Where the step starts.
   * @param {number} behind How far from the plane the path is there.
   * @param {number} ahead And at the step's end.
   * @returns {boolean} Whether it got there.
   */
  #narrow(plane, start, behind, ahead) {
    const { point } = this.#found;
    let low = start;
    let high = start + this.#step;
    let at = low - (behind * this.#step) / (ahead - behind);
    for (let i = 0; i < NARROWINGS; i += 1) {
      this.#unbendAt(at, point, tangent);
      const off = plane.distanceToPoint(point);
      if (Math.abs(off) < ON_PLANE) {
        return true;
      }
      if (behind * off < 0) {
        high = at;
      } else {
        low = at;
      }
      const next = at - off / plane.normal.dot(tangent);
      at = next > low && next < high ? next : (low + high) / 2;
    }
    return false;
  }

  /**
   * How far along the ray it leaves the cylinder of a radius around the
   * axis, NaN when it does not meet it or runs along the axis.
   *
   * @param {number} radius
   * @returns {number}
   */
  #leaves(radius) {
    return (-this.#b + Math.sqrt(this.#b ** 2 - this.#a * (this.#c - radius ** 2))) / this.#a;
  }

  /**
   * How far along the ray it comes down through a height over a leaf that is
   * bent, NaN or not positive when it does not.
   *
   * The height h of a point is where h (2 - curvature h) is twice its z less
   * the curvature times its squared distance, all from the hinge. That is a
   * quadratic in the distance along the ray, falling at one of its roots, and
   * no worse for a curvature near 0.
   *
   * @param {number} height
   * @returns {number}
   */
  #lands(height) {
    const k = this.#curvature;
    const a = -k * this.#a;
    const b = this.#hingeDz - k * this.#b;
    const c = 2 * this.#hingeZ - k * this.#c - height * (2 - k * height);
    const root = Math.sqrt(b ** 2 - a * c);
    return b > 0 ? (-b - root) / a : c / (root - b);
  }

  /**
   * The path at a distance along the ray, and its rate of change there.
   *
   * @param {number} at
   * @param {Vector3} point
   * @param {Vector3} tangent
   * @returns {void}
   */
  #unbendAt(at, point, tangent) {
    const { direction } = this.#ray;
    if (this.#curve.isLeaf) {
      const { uCurve, uLeaf } = this.#curve.uniforms;
      const { x: middle } = uCurve.value;
      const { x: hinge, w: lift } = uLeaf.value;
      const k = this.#curvature;
      const x = this.#hingeX + at * this.#hingeDx;
      const z = this.#hingeZ + at * this.#hingeDz;
      // From the axis, in radiuses.
      const sin = k * x;
      const cos = 1 - k * z;
      const reach = Math.hypot(sin, cos);
      const along = k === 0 ? x : Math.atan2(sin, cos) / k;
      const height = (2 * z - k * (x * x + z * z)) / (1 + reach);
      this.#ray.at(at, point);
      point.x = middle + hinge * (along - middle);
      point.z = lift - height;
      tangent.set(
        (hinge * (this.#hingeDx * cos + this.#hingeDz * sin)) / reach ** 2,
        direction.y,
        (this.#hingeDx * sin - this.#hingeDz * cos) / reach,
      );
      return;
    }
    const across = this.#across + at * direction.x;
    const out = this.#out + at * direction.z;
    const reach = Math.hypot(across, out);
    const { y: radius } = this.#curve.uniforms.uCurve.value;
    this.#curve.unbend(this.#ray.at(at, point));
    tangent.set(
      (radius * (out * direction.x - across * direction.z)) / reach ** 2,
      direction.y,
      (across * direction.x + out * direction.z) / reach,
    );
  }

  /**
   * Aim a flat ray along `tangent` at its point.
   *
   * @param {FlatRay} flat
   * @returns {void}
   */
  #aim({ point, local, world }) {
    local.direction.copy(tangent).normalize();
    local.origin.copy(point).addScaledVector(local.direction, -RUN_UP);
    world.copy(local).applyMatrix4(this.#curve.uniforms.uCurveToWorld.value);
  }
}

/** Scratch for `BentRay`: the rate of change at a point of a path. */
const tangent = new THREE.Vector3();
/** And the plane a gesture is sampled on. */
const sampledMatrix = new THREE.Matrix4();
const sampled = new THREE.Plane();

/** The curve of the panel a node is built in, null on a flat one. */
export const CurveContext = createProperty(
  /**
   * @returns {Curve | null}
   */
  () => null,
);

/**
 * What a bent vertex shader declares before `main`.
 *
 * `curveBend` is `Curve.bend`. It takes a point in the container's frame and
 * leaves the fragment what the test of its side needs: from the bent point,
 * the way to the eye and the way the drawn side faces, both seen from above:
 * to the axis of a cylinder, and square to a leaf. A leaf's part of it is
 * `leafPoint`, by the same names.
 * `curveView` is for a mesh whose matrix is not in that frame: from the flat
 * point in world space to the bent one in view space.
 *
 * `curveTurn` turns a direction's x and z by the angle the panel has turned
 * by at `x`.
 *
 * `curveTurned` says which way a strip's columns run. They belong along the
 * side of the box that reaches further across the panel, and `toPanel` says
 * which that is, with the box's size where the matrix does not hold it. The
 * shader swaps the strip's two coordinates when it is the height. Read from
 * the matrix, so a box that a transform is turning swaps as it turns.
 */
export const CURVE_VERTEX_GLSL = /* glsl */ `
uniform vec2 uCurve;
uniform vec4 uLeaf;
uniform mat4 uCurveToWorld;
uniform mat4 uCurveFromWorld;
varying vec4 vCurveSides;
float leafAlong(float x) {
  return uCurve.x + uLeaf.x * (x - uCurve.x);
}
float leafHalf(float along) {
  return uCurve.x > 0.0 ? 0.25 * (uLeaf.z - uLeaf.y) * along / uCurve.x : 0.0;
}
vec4 curveBend(vec4 point) {
  if (uCurve.y == 0.0) {
    vCurveSides = vec4(1.0);
    return point;
  }
  vec2 eye = (uCurveFromWorld * vec4(cameraPosition, 1.0)).xz;
  if (uLeaf.x != 0.0) {
    float along = leafAlong(point.x);
    float halfway = leafHalf(along);
    float chord = along *
      (abs(halfway) < ${SMALL_ANGLE} ? 1.0 - halfway * halfway / 6.0 : sin(halfway) / halfway);
    float middle = uLeaf.y + halfway;
    float turned = middle + halfway;
    vec2 back = vec2(uLeaf.x * sin(turned), cos(turned));
    vec2 at = vec2(uCurve.x - uLeaf.x * uCurve.x, 0.0) +
      chord * vec2(uLeaf.x * cos(middle), -sin(middle)) + (point.z - uLeaf.w) * back;
    vCurveSides = vec4(eye - at, -back);
    return vec4(at.x, point.y, at.y, 1.0);
  }
  float angle = (point.x - uCurve.x) / uCurve.y;
  float reach = uCurve.y + max(point.z, -${HIGHEST_LIFT} * uCurve.y);
  vec3 bent = vec3(uCurve.x + reach * sin(angle), point.y, reach * cos(angle) - uCurve.y);
  vCurveSides = vec4(eye - bent.xz, vec2(uCurve.x, -uCurve.y) - bent.xz);
  return vec4(bent, 1.0);
}
vec4 curveView(vec4 world) {
  return viewMatrix * uCurveToWorld * curveBend(uCurveFromWorld * world);
}
mat2 curveTurn(float x) {
  if (uCurve.y == 0.0) {
    return mat2(1.0);
  }
  float angle = uLeaf.x != 0.0
    ? uLeaf.x * (uLeaf.y + 2.0 * leafHalf(leafAlong(x)))
    : (x - uCurve.x) / uCurve.y;
  return mat2(cos(angle), -sin(angle), sin(angle), cos(angle));
}
bool curveTurned(mat4 toPanel, vec2 size) {
  return abs(toPanel[1].x) * size.y > abs(toPanel[0].x) * size.x;
}
`;

/**
 * What the vertex shader of a unit quad drawn by its own mesh starts `main`
 * with, on a flat panel too, where it is nothing: `corner` stands for
 * `position` in the rest of it, swapped where the strip is turned
 * (`curveTurned`).
 */
export const CURVE_CORNER_GLSL = /* glsl */ `
#ifdef CURVED
  mat4 toPanel = uCurveFromWorld * modelMatrix;
  vec3 corner = curveTurned(toPanel, vec2(1.0)) ? position.yxz : position;
  #define position corner
#endif
`;

/**
 * What a bent fragment shader declares before `main`, and the function it
 * calls first in it: only the inside of the curve is drawn, or the front of a
 * leaf. A fragment is seen from there when the eye is on the side of it that
 * `curveBend` says is drawn. Asked of each fragment, and not of the
 * triangle's winding, which a mirrored box reverses.
 */
export const CURVE_FRAGMENT_GLSL = /* glsl */ `
varying vec4 vCurveSides;
void curveInside() {
  if (dot(vCurveSides.xy, vCurveSides.zw) <= 0.0) {
    discard;
  }
}
`;

/**
 * The attribute a strip of its own size carries (`writeStrip`) for the swap:
 * the vertex with its two coordinates swapped, and the strip's size.
 */
const TURNED = "curveTurnedPosition";
/** And its texture coordinate there. */
const TURNED_UV = "curveTurnedUv";

/**
 * The strip's faces: one row of columns, the top edge's vertices first.
 *
 * @type {number[]}
 */
const STRIP_INDEX = [];
for (let column = 0; column < CURVE_COLUMNS; column += 1) {
  const below = column + CURVE_COLUMNS + 1;
  STRIP_INDEX.push(column, column + 1, below, below, column + 1, below + 1);
}

/** The vertices of a strip. */
const STRIP_VERTICES = 2 * (CURVE_COLUMNS + 1);

/**
 * A strip in place of a quad, for `writeStrip` to give its corners.
 *
 * @returns {THREE.BufferGeometry}
 */
export function createStrip() {
  const geometry = new THREE.BufferGeometry();
  for (const [name, size] of /** @type {const} */ ([
    ["position", 3],
    ["uv", 2],
    [TURNED, 4],
    [TURNED_UV, 2],
  ])) {
    const array = new Float32Array(STRIP_VERTICES * size);
    geometry.setAttribute(name, new THREE.BufferAttribute(array, size));
  }
  geometry.setIndex(STRIP_INDEX);
  return geometry;
}

/**
 * Whether `createStrip` made a geometry.
 *
 * @param {THREE.BufferGeometry} geometry
 * @returns {boolean}
 */
export function isStrip(geometry) {
  return geometry.hasAttribute(TURNED);
}

/**
 * Stretch a strip over a rectangle, with these texture coordinates at its
 * edges.
 *
 * @param {THREE.BufferGeometry} strip
 * @param {number} left
 * @param {number} top
 * @param {number} right
 * @param {number} bottom
 * @param {number} uLeft
 * @param {number} vTop
 * @param {number} uRight
 * @param {number} vBottom
 * @returns {void}
 */
export function writeStrip(strip, left, top, right, bottom, uLeft, vTop, uRight, vBottom) {
  const position = strip.getAttribute("position");
  const uv = strip.getAttribute("uv");
  const turned = strip.getAttribute(TURNED);
  const turnedUv = strip.getAttribute(TURNED_UV);
  const width = right - left;
  const height = bottom - top;
  for (let vertex = 0; vertex < STRIP_VERTICES; vertex += 1) {
    const down = vertex > CURVE_COLUMNS ? 1 : 0;
    const along = (vertex - down * (CURVE_COLUMNS + 1)) / CURVE_COLUMNS;
    position.setXYZ(vertex, left + along * width, top + down * height, 0);
    uv.setXY(vertex, uLeft + along * (uRight - uLeft), vTop + down * (vBottom - vTop));
    turned.setXYZW(vertex, left + down * width, top + along * height, width, height);
    turnedUv.setXY(vertex, uLeft + down * (uRight - uLeft), vTop + along * (vBottom - vTop));
  }
  position.needsUpdate = true;
  uv.needsUpdate = true;
  turned.needsUpdate = true;
  turnedUv.needsUpdate = true;
}

/**
 * The unit quad (`rectGeometry`) as a strip, for every box of every curved
 * panel. Shared and never disposed, as that is.
 */
export const stripGeometry = createStrip();
writeStrip(stripGeometry, 0, 0, 1, 1, 0, 1, 1, 0);

/** @type {WeakMap<Material, Curve>} */
const curves = new WeakMap();

/**
 * Draw `material` bent by `curve`.
 *
 * A `ShaderMaterial` of the panel's carries the bend already, behind the
 * define `CURVED`, and takes it from here with the uniforms. Any other
 * material is one of three's, whose shader is patched. Its patch goes on
 * after the material's others (`applyClip` and what `svg/` adds), which
 * read the flat position under three's own names, and its cache key says
 * so.
 *
 * @template {Material} M
 * @param {M} material
 * @param {Curve} curve
 * @param {{ strip?: boolean }} [options] `strip` for one of three's materials
 *   on a mesh with a strip of its own size (`writeStrip`), which has the
 *   attributes the swap needs.
 * @returns {M}
 */
export function bendMaterial(material, curve, { strip = false } = {}) {
  curves.set(material, curve);
  if (material instanceof THREE.ShaderMaterial) {
    material.defines.CURVED = "";
    Object.assign(material.uniforms, curve.uniforms);
  } else {
    const before = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    /**
     * @this {Material}
     * @param {WebGLProgramParametersWithUniforms} shader
     * @param {THREE.WebGLRenderer} renderer
     */
    material.onBeforeCompile = function (shader, renderer) {
      before.call(this, shader, renderer);
      // This material's own curve, which on a copy that took the patch over
      // is not the curve the patch was made for. A copy made outside the
      // panel, which took the hook over and nothing else (a renderer's
      // warm-up compiling the scene's recipes ahead of time, say), has no
      // curve of its own: it takes the keepers', which compiles the program
      // the panel draws with. Such a copy is only fit to compile: drawn, it
      // would be bent round the keepers' curve and land in the wrong place.
      // A copy that draws takes its material's curve with `bendCopy`.
      patchCurve(shader, curves.get(this) ?? KEEPERS_CURVE, strip);
    };
    material.customProgramCacheKey = () => `${key}+curve${strip ? "-strip" : ""}`;
  }
  followBefore(material, curve);
  return material;
}

/**
 * Bend a mesh of the panel's own: its material (`bendMaterial`), and no
 * culling, since its bounds are the flat panel's. Leaves the mesh as it is
 * on a panel with no curve.
 *
 * @param {Mesh} mesh
 * @param {Material} material The one the mesh is to draw with.
 * @param {Curve | null} curve
 * @param {{ strip?: boolean }} [options] As `bendMaterial` takes them.
 * @returns {void}
 */
export function bendMesh(mesh, material, curve, options) {
  if (curve) {
    bendMaterial(material, curve, options);
    mesh.frustumCulled = false;
  }
}

/**
 * Bend a copy as the material it was made from is. The copy has the define
 * and the uniforms, or the patch, already. What it lacks is the curve its
 * patch reads when it compiles, and the hook, since it can draw before the
 * material does.
 *
 * @param {Material} copy
 * @param {Material} material
 * @returns {void}
 */
export function bendCopy(copy, material) {
  const curve = curves.get(material);
  if (curve) {
    curves.set(copy, curve);
    followBefore(copy, curve);
  }
}

/**
 * Bring the curve's matrices up to date before each draw with `material`,
 * and then do what the material did there already.
 *
 * @param {Material} material
 * @param {Curve} curve
 * @returns {void}
 */
function followBefore(material, curve) {
  const before = material.onBeforeRender;
  material.onBeforeRender = (renderer, scene, camera, geometry, object, group) => {
    curve.follow();
    before.call(material, renderer, scene, camera, geometry, object, group);
  };
}

/**
 * Whether what a material draws is bent.
 *
 * @param {Material} material
 * @returns {boolean}
 */
export function isBent(material) {
  return curves.has(material);
}

/**
 * What a keeper (`programKeeper.js`) is bent by: no panel's curve, since it
 * outlives them all and draws nothing. A copy made outside the panel that
 * took a bent material's hook over compiles with it too (`bendMaterial`).
 */
const KEEPERS_CURVE = new Curve(new THREE.Object3D(), 1);

/**
 * For a `ProgramKind`: a keeper bent when the material it stands behind is.
 *
 * @template {Material} M
 * @param {M} keeper
 * @param {Material} material
 * @returns {M}
 */
export function bendKeeper(keeper, material) {
  return isBent(material) ? bendMaterial(keeper, KEEPERS_CURVE) : keeper;
}

/**
 * As `bendKeeper`, for a keeper that took the material's own patch over,
 * the bend included, and lacks only a curve for it to read.
 *
 * @template {Material} M
 * @param {M} keeper
 * @param {Material} material
 * @returns {M}
 */
export function bendPatchedKeeper(keeper, material) {
  if (isBent(material)) {
    curves.set(keeper, KEEPERS_CURVE);
  }
  return keeper;
}

/**
 * For a `ProgramKind`: which of its two programs a material draws with.
 *
 * @param {Material} material
 * @returns {string}
 */
export function curveVariant(material) {
  return isBent(material) ? "curved" : "flat";
}

/**
 * The bend, on one of three's own materials. The two swapped names stand
 * for the attributes in everything after them, three's chunks and the other
 * patches alike, so a clip or a paint is measured where the vertex went.
 *
 * @param {WebGLProgramParametersWithUniforms} shader
 * @param {Curve} curve
 * @param {boolean} strip
 * @returns {void}
 */
function patchCurve(shader, curve, strip) {
  Object.assign(shader.uniforms, curve.uniforms);
  const swap = `
attribute vec4 ${TURNED};
attribute vec2 ${TURNED_UV};
void main() {
  vec3 curvePosition = position;
  vec2 curveUv = uv;
  if (curveTurned(uCurveFromWorld * modelMatrix, ${TURNED}.zw)) {
    curvePosition.xy = ${TURNED}.xy;
    curveUv = ${TURNED_UV};
  }
  #define position curvePosition
  #define uv curveUv`;
  shader.vertexShader = shader.vertexShader
    .replace("void main() {", `${CURVE_VERTEX_GLSL}${strip ? swap : "void main() {"}`)
    .replace(
      "#include <project_vertex>",
      "#include <project_vertex>\n" +
        "\tmvPosition = curveView(modelMatrix * vec4(transformed, 1.0));\n" +
        "\tgl_Position = projectionMatrix * mvPosition;",
    );
  shader.fragmentShader = shader.fragmentShader.replace(
    "void main() {",
    `${CURVE_FRAGMENT_GLSL}void main() {\n\tcurveInside();`,
  );
}
