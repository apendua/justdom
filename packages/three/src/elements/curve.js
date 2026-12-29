import * as THREE from "three";
import { createProperty } from "justdom-signal";

/**
 * @import {Material, Mesh, Object3D, Vector3, WebGLProgramParametersWithUniforms} from 'three';
 */

/*
 * A panel bent onto the inside of a vertical cylinder.
 *
 * Everything a panel lays out, orders, clips and rasterizes stays flat. The
 * bend is the last thing that happens to a vertex before the container's own
 * matrix, and this module is the one place that knows its arithmetic: the
 * map in JS and in GLSL, the uniforms the panel's materials share, the strip
 * a box is drawn with, since a quad of four corners cannot bend, and the way
 * back for a ray from the room (`BentRay`).
 *
 * It works in the container's frame: px, x right, y down, and the viewer on
 * the negative z side. The axis is vertical, R px in front of the panel's
 * middle. The rules:
 *
 * - The panel's middle does not move, and its edges come towards the viewer.
 * - A panel never covers more than half a turn, so the radius in use is the
 *   one asked for or the panel's width over pi, whichever is larger.
 * - A layer raised towards the viewer stays short of the axis: z is held
 *   above -0.9 R, on both sides of the map's two versions.
 * - The radius and the middle follow the panel's width, and `placeContainer`
 *   alone writes them (`Curve.resize`).
 * - Only the inside is drawn (`CURVE_FRAGMENT_GLSL`).
 *
 * A panel with no curve has none of this. Its materials get no define, no
 * uniform and no patch, and its quads keep their four corners.
 */

/** How many columns a box, a run of text or a picture is bent in. */
export const CURVE_COLUMNS = 16;

/** How near the axis a raised layer may come, as a share of the radius. */
const HIGHEST_LIFT = 0.9;

/**
 * How a panel is bent. `radius` is in the units of the panel's parent, and
 * looks best close to the distance the panel is seen from.
 *
 * @typedef {object} CurveOptions
 * @property {"cylinder"} shape
 * @property {number} radius
 */

/**
 * The curve of one panel, shared by every material the panel draws with.
 */
export class Curve {
  /** The panel's container, whose frame the map is in. @type {Object3D} */
  #container;
  /** The radius asked for, in px. */
  #asked;
  /** The container's world matrix as last inverted. */
  #inverted = new THREE.Matrix4();

  /**
   * By reference in every material of the panel, so a write here is a write
   * to all of them. `uCurve` is the middle's x and the radius in use, and
   * the matrices are the container's world matrix and its inverse, for a
   * mesh whose own matrix is not in the container's frame.
   */
  uniforms = {
    uCurve: { value: new THREE.Vector2(0, 1) },
    uCurveToWorld: { value: new THREE.Matrix4() },
    uCurveFromWorld: { value: new THREE.Matrix4() },
  };

  /**
   * @param {Object3D} container
   * @param {number} radius In px.
   */
  constructor(container, radius) {
    this.#container = container;
    this.#asked = radius;
    this.resize(0);
  }

  /**
   * Bend a panel of this width.
   *
   * @param {number} width In px.
   * @returns {void}
   */
  resize(width) {
    this.uniforms.uCurve.value.set(width / 2, Math.max(this.#asked, width / Math.PI));
  }

  /**
   * Bring the matrices up to the container's. Called before each draw of a
   * bent mesh, so that a carry, or anything above the panel that moves, is
   * followed in the frame it happens in. Costs a comparison when nothing
   * moved.
   *
   * @returns {void}
   */
  follow() {
    const { matrixWorld } = this.#container;
    if (this.#inverted.equals(matrixWorld)) {
      return;
    }
    this.#inverted.copy(matrixWorld);
    this.uniforms.uCurveToWorld.value.copy(matrixWorld);
    this.uniforms.uCurveFromWorld.value.copy(matrixWorld).invert();
  }

  /**
   * Take a point of the flat panel to where it is drawn, in place.
   *
   * @param {Vector3} point In the container's frame.
   * @returns {Vector3} The same point.
   */
  bend(point) {
    const { x: middle, y: radius } = this.uniforms.uCurve.value;
    const angle = (point.x - middle) / radius;
    const reach = radius + Math.max(point.z, -HIGHEST_LIFT * radius);
    return point.set(middle + reach * Math.sin(angle), point.y, reach * Math.cos(angle) - radius);
  }

  /**
   * The inverse of `bend`, in place: where on the flat panel a point of the
   * room is.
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
 * A ray in the flat panel, in the container's frame and in the world's.
 *
 * @typedef {{ local: THREE.Ray, world: THREE.Ray }} FlatRay
 */

/** How far before the point it is for a flat ray starts, in px. */
const RUN_UP = 100;

/** How many equal steps a ray is cut into to look for turned planes. */
const RAY_STEPS = 16;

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
 *   ray leaves that is known exactly (`level`). Things on one such plane
 *   share the flat ray.
 * - The path can cross any other plane twice, so its crossings are searched
 *   for (`reach`, then `crossing`), from a tenth of the radius out, where
 *   no layer comes nearer the axis, to the deepest thing asked about, and
 *   within a quarter turn of the panel's middle, where the angle cannot
 *   wrap. A plane is tested against the ends of 16 equal steps along that
 *   part, and a step with an end on each side of it is narrowed to 1e-6 px.
 *   One that does not get there in 40 tries is no crossing. A plane crossed
 *   twice within one step is missed, which takes a card seen nearly edge on.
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
   * What `level` has answered for this ray, the first `#levelCount` of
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
  /** The path at the ends of the steps. */
  #path = Array.from({ length: RAY_STEPS + 1 }, () => new THREE.Vector3());
  /** The flat ray at the last crossing found. @type {FlatRay} */
  crossed = { local: new THREE.Ray(), world: new THREE.Ray() };

  /** @param {Curve} curve */
  constructor(curve) {
    this.#curve = curve;
  }

  /**
   * Take a new ray.
   *
   * @param {THREE.Ray} ray In world space.
   * @returns {void}
   */
  set(ray) {
    this.#curve.follow();
    const { uCurve, uCurveFromWorld } = this.#curve.uniforms;
    const { origin, direction } = this.#ray.copy(ray).applyMatrix4(uCurveFromWorld.value);
    this.#across = origin.x - uCurve.value.x;
    this.#out = origin.z + uCurve.value.y;
    this.#a = direction.x ** 2 + direction.z ** 2;
    this.#b = this.#across * direction.x + this.#out * direction.z;
    this.#c = this.#across ** 2 + this.#out ** 2;
    this.#levelCount = 0;
  }

  /**
   * The flat ray for the plane parallel to the panel at `z`, or null where
   * the ray does not meet the inside of it.
   *
   * @param {number} z In the container's frame.
   * @returns {FlatRay | null}
   */
  level(z) {
    for (let i = 0; i < this.#levelCount; i += 1) {
      const level = this.#levels[i];
      if (level.z === z) {
        return level.met ? level.flat : null;
      }
    }
    const level = (this.#levels[this.#levelCount++] ??= {
      z,
      met: false,
      flat: { local: new THREE.Ray(), world: new THREE.Ray() },
    });
    const radius = this.#curve.uniforms.uCurve.value.y;
    const at = this.#leaves(radius + Math.max(z, -HIGHEST_LIFT * radius));
    level.z = z;
    level.met = at > 0;
    if (!level.met) {
      return null;
    }
    this.#unbendAt(at, point, tangent);
    // A layer held short of the axis is drawn nearer than it is.
    point.z = z;
    this.#aim(level.flat);
    return level.flat;
  }

  /**
   * Get ready to look for crossings (`crossing`).
   *
   * @param {number} deepest The z of the furthest point from the viewer of
   *   anything that will be asked about, in the container's frame.
   * @returns {boolean} Whether the ray has a part to look on.
   */
  reach(deepest) {
    const radius = this.#curve.uniforms.uCurve.value.y;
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
      return false;
    }
    if (!(to > from)) {
      return false;
    }
    this.#from = from;
    this.#step = (to - from) / RAY_STEPS;
    for (let i = 0; i <= RAY_STEPS; i += 1) {
      this.#unbendAt(from + i * this.#step, this.#path[i], tangent);
    }
    return true;
  }

  /**
   * Find where the path next crosses a plane, and put the flat ray there in
   * `crossed`.
   *
   * @param {THREE.Plane} plane In the container's frame.
   * @param {number} after The step the last crossing was in, 0 to start.
   * @returns {number} The step it is in, or 0 when there is none.
   */
  crossing(plane, after) {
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
   * Bring `point` and `tangent` to where the path crosses a plane within one
   * step: Newton's method, and halving where it would leave the step.
   *
   * @param {THREE.Plane} plane
   * @param {number} start Where the step starts.
   * @param {number} behind How far from the plane the path is there.
   * @param {number} ahead And at the step's end.
   * @returns {boolean} Whether it got there.
   */
  #narrow(plane, start, behind, ahead) {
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
   * The path at a distance along the ray, and its rate of change there.
   *
   * @param {number} at
   * @param {Vector3} point
   * @param {Vector3} tangent
   * @returns {void}
   */
  #unbendAt(at, point, tangent) {
    const { direction } = this.#ray;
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
   * Aim a flat ray along `tangent` at `point`.
   *
   * @param {FlatRay} flat
   * @returns {void}
   */
  #aim({ local, world }) {
    local.direction.copy(tangent).normalize();
    local.origin.copy(point).addScaledVector(local.direction, -RUN_UP);
    world.copy(local).applyMatrix4(this.#curve.uniforms.uCurveToWorld.value);
  }
}

/** Scratch for `BentRay`: a point of a path and its rate of change there. */
const point = new THREE.Vector3();
const tangent = new THREE.Vector3();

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
 * the way to the eye and the way to the axis, both seen from above.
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
uniform mat4 uCurveToWorld;
uniform mat4 uCurveFromWorld;
varying vec4 vCurveSides;
vec4 curveBend(vec4 point) {
  float angle = (point.x - uCurve.x) / uCurve.y;
  float reach = uCurve.y + max(point.z, -${HIGHEST_LIFT} * uCurve.y);
  vec3 bent = vec3(uCurve.x + reach * sin(angle), point.y, reach * cos(angle) - uCurve.y);
  vec2 eye = (uCurveFromWorld * vec4(cameraPosition, 1.0)).xz;
  vCurveSides = vec4(eye - bent.xz, vec2(uCurve.x, -uCurve.y) - bent.xz);
  return vec4(bent, 1.0);
}
vec4 curveView(vec4 world) {
  return viewMatrix * uCurveToWorld * curveBend(uCurveFromWorld * world);
}
mat2 curveTurn(float x) {
  float angle = (x - uCurve.x) / uCurve.y;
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
 * calls first in it: only the inside of the curve is drawn. A fragment is on
 * the inside when the eye and the axis are on one side of it. Asked of each
 * fragment, and not of the triangle's winding, which a mirrored box
 * reverses.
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
      // is not the curve the patch was made for.
      patchCurve(shader, /** @type {Curve} */ (curves.get(this)), strip);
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
 * outlives them all and draws nothing.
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
