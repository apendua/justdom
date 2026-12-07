import * as THREE from "three";

/**
 * `stroke-dasharray` in the fragment shader: the stroke is built once,
 * solid, and every vertex carries where it lies along the stroke's centre
 * line, how far across it and how long its subpath is
 * (`strokeCoordinates`). The fragment finds the
 * dash nearest that point and draws it with its caps (`DASH_GLSL`), so a
 * `stroke-dashoffset` animation is a uniform write a frame and builds no
 * geometry.
 *
 * Arc length is measured here rather than read from the stroker: three's
 * `SVGLoader` writes a `u` coordinate that advances by one over each point
 * of the polyline, not by distance, so a pattern laid on it would stretch
 * and squeeze with the sampling. That `u` does say which point a vertex
 * was written for, and so which leg or which corner the vertex's triangle
 * is drawn for, and the triangle is measured against that.
 *
 * A hit is tested by the same rule (`dashDistance`), so a ray through a gap
 * goes on to what is behind, as on a page.
 *
 * The rule: a point at distance `s` along its subpath, `t` across it, is in
 * the pattern at `s + offset`, wrapped into one repeat. Each dash is first
 * cut to the subpath, from 0 to its length: a dash that has nothing left
 * on it is dropped, and a dot is kept only where it lies on it. The point
 * is drawn when it lies within a dash so cut, grown by its cap: by nothing
 * under `butt`, by half the width under `square`, and under `round` by a
 * half disc whose reach along the line at `t` is `sqrt(r² - t²)`. A dash
 * of no length is a dot under the caps that have one. Each subpath starts
 * the pattern again, as the specification says.
 *
 * Where the browser differs: a cap grows along the line, so one within
 * half a width of a corner follows the line around it, where the browser
 * draws it straight on in the dash's direction. The solid stroke has no
 * geometry on the inside of a corner for a straight cap to be drawn on,
 * so the shader could not draw it there whatever the rule said. A join is
 * drawn whole when a dash covers its corner. Any dash end within half a
 * width of a corner is as near as that, a butt end too: the leg before a
 * miter runs on past the corner to the tip, and is drawn there when the
 * next leg's dash starts at the corner.
 */

/**
 * The most entries a pattern can have, after an odd list is doubled. The
 * shader holds the pattern in a uniform array of this size; the entries
 * past it are dropped (`normalizeDashArray`).
 */
export const MAX_DASHES = 64;

/**
 * A dash pattern as the shader wants it: an even number of non-negative
 * lengths, on and off alternating, summing to something positive — or null
 * for a solid line, which is what `none`, an empty list, a list with a
 * negative in it and a list of zeros all mean. A pattern longer than
 * `MAX_DASHES` keeps its first `MAX_DASHES` entries.
 *
 * @param {readonly number[]} values
 * @returns {number[] | null}
 */
export function normalizeDashArray(values) {
  if (!values.length || values.some((value) => !Number.isFinite(value) || value < 0)) {
    return null;
  }
  const pattern = (values.length % 2 === 1 ? [...values, ...values] : [...values]).slice(
    0,
    MAX_DASHES,
  );
  const total = pattern.reduce((sum, value) => sum + value, 0);
  return total > 0 ? pattern : null;
}

/** @typedef {"butt" | "round" | "square"} LineCap */

/**
 * How far a point of a dashed stroke lies outside what the pattern draws,
 * along the line: negative or zero inside a dash or its cap, positive in a
 * gap. The rule in the header; `DASH_GLSL`'s `dashDistance` is the same
 * function, for the fragment.
 *
 * @param {number} s Distance along the subpath's centre line.
 * @param {number} t Distance across it.
 * @param {readonly number[]} pattern As `normalizeDashArray` returns it.
 * @param {number} offset `stroke-dashoffset`.
 * @param {LineCap} cap
 * @param {number} halfWidth
 * @param {number} length The subpath's length.
 * @returns {number}
 */
export function dashDistance(s, t, pattern, offset, cap, halfWidth, length) {
  let total = 0;
  for (const value of pattern) {
    total += value;
  }
  // Where the repeat the point is in starts along the subpath. Worked out
  // from whole repeats rather than from `s`, so that a dash at 0 or at the
  // subpath's end lies there exactly.
  const repeat = Math.floor((s + offset) / total) * total - offset;
  let best = Number.POSITIVE_INFINITY;
  let start = 0;
  for (let index = 0; index < pattern.length; index += 2) {
    const end = start + pattern[index];
    // The dash, and its repeats a period either side, where they lie
    // along the subpath and cut to it.
    for (let shift = -total; shift <= total; shift += total) {
      const from = repeat + shift + start;
      const to = repeat + shift + end;
      const cutFrom = Math.max(from, 0);
      const cutTo = Math.min(to, length);
      if (cutTo < cutFrom || (cutTo === cutFrom && to > from)) {
        continue;
      }
      best = Math.min(best, Math.max(cutFrom - s, s - cutTo));
    }
    start = end + pattern[index + 1];
  }
  return best - capReach(cap, halfWidth, t);
}

/**
 * How far a cap reaches past a dash's end, at `t` across the line.
 *
 * @param {LineCap} cap
 * @param {number} halfWidth
 * @param {number} t
 * @returns {number}
 */
function capReach(cap, halfWidth, t) {
  if (cap === "square") {
    return halfWidth;
  }
  return cap === "round" ? Math.sqrt(Math.max(halfWidth * halfWidth - t * t, 0)) : 0;
}

/**
 * The polyline the stroker strokes: `points` with every point closer than
 * `minDistance` to the next dropped, as three's stroker drops them, until
 * none is left to drop. The stroker's own pass over the result then drops
 * nothing, so the `u` it writes counts these points.
 *
 * @param {THREE.Vector2[]} points
 * @param {number} minDistance
 * @returns {THREE.Vector2[]}
 */
export function strokerPoints(points, minDistance) {
  let current = points;
  for (;;) {
    /** @type {THREE.Vector2[]} */
    const kept = [current[0]];
    for (let i = 1; i < current.length - 1; i += 1) {
      if (current[i].distanceTo(current[i + 1]) >= minDistance) {
        kept.push(current[i]);
      }
    }
    if (current.length > 1) {
      kept.push(current[current.length - 1]);
    }
    if (kept.length === current.length) {
      return current;
    }
    current = kept;
  }
}

/**
 * Where each vertex of a stroked polyline lies: its distance along the
 * centre line and across it, and the line's length, three numbers a
 * vertex, pushed onto `out`.
 *
 * The stroker's triangles share positions where two legs meet, so a
 * vertex is measured for the triangle it is in, not for its position
 * alone: the stroker writes three vertices a triangle, and a triangle is
 * measured as a whole, by one rule, so that the distances across it
 * interpolate the way the fragment and a ray need them to.
 *
 * - A triangle that spans two points, the `u` the stroker gives each of
 *   its vertices says which, is part of the leg between them. Each vertex
 *   is projected onto that leg's line, unclamped, so the distances are
 *   exact across the whole triangle, the corner's shared vertices
 *   included.
 * - A triangle at one point is a join's or a cap's. At the line's first
 *   or last point of an open line it is the cap, projected onto the first
 *   or last leg carried on past the end. Anywhere else it is a join, and
 *   every vertex of it is at the corner's own distance along the line and
 *   its distance from the corner across, so that the join is drawn when a
 *   dash covers the corner.
 *
 * A closed line's last join is at the end of the line, so that none of
 * its triangles runs the whole pattern from the end back to 0.
 *
 * @param {THREE.Vector2[]} points As `strokerPoints` returns them.
 * @param {ArrayLike<number>} vertices The stroker's positions, three
 *   numbers a vertex, three vertices a triangle.
 * @param {ArrayLike<number>} uvs The stroker's uvs, two a vertex.
 * @param {number} count How many vertices.
 * @param {number[]} out
 * @returns {void}
 */
export function strokeCoordinates(points, vertices, uvs, count, out) {
  const last = points.length - 1;
  const closed = last > 0 && points[0].equals(points[last]);
  /** Where each point lies along the line. */
  const along = [0];
  for (let i = 1; i <= last; i += 1) {
    along.push(along[i - 1] + points[i].distanceTo(points[i - 1]));
  }
  /** @param {number} vertex */
  const pointOf = (vertex) => Math.min(last, Math.max(0, Math.round(uvs[vertex * 2] * last)));
  for (let first = 0; first < count; first += 3) {
    const a = pointOf(first);
    const b = pointOf(Math.min(first + 1, count - 1));
    const c = pointOf(Math.min(first + 2, count - 1));
    const low = Math.min(a, b, c);
    const high = Math.max(a, b, c);
    /** The leg the triangle is measured along, or -1 for a join. */
    let leg = -1;
    if (high > low) {
      leg = low;
    } else if (!closed && low === 0) {
      leg = 0;
    } else if (!closed && low === last) {
      leg = last - 1;
    }
    for (let vertex = first; vertex < Math.min(first + 3, count); vertex += 1) {
      const x = vertices[vertex * 3];
      const y = vertices[vertex * 3 + 1];
      if (leg < 0) {
        const corner = points[low];
        out.push(along[low], Math.hypot(x - corner.x, y - corner.y), along[last]);
        continue;
      }
      const from = points[leg];
      const to = points[leg + 1];
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const length = Math.hypot(dx, dy);
      out.push(
        along[leg] + ((x - from.x) * dx + (y - from.y) * dy) / length,
        ((x - from.x) * dy - (y - from.y) * dx) / length,
        along[last],
      );
    }
  }
}

/**
 * The uniforms of one stroke's dashes.
 *
 * @typedef {ReturnType<typeof createDashUniforms>} DashUniforms
 */

/** @returns {{
 *   dashPattern: { value: Float32Array },
 *   dashCount: { value: number },
 *   dashTotal: { value: number },
 *   dashOffset: { value: number },
 *   dashCap: { value: number },
 *   dashHalfWidth: { value: number },
 * }} */
export function createDashUniforms() {
  return {
    dashPattern: { value: new Float32Array(MAX_DASHES) },
    // No entries: a solid line, which the fragment leaves alone.
    dashCount: { value: 0 },
    dashTotal: { value: 1 },
    dashOffset: { value: 0 },
    dashCap: { value: 0 },
    dashHalfWidth: { value: 0 },
  };
}

/** The shader's number for each cap. */
const CAPS = /** @type {const} */ ({ butt: 0, round: 1, square: 2 });

/**
 * Write a stroke's dashes into its uniforms, or none for a solid line.
 *
 * @param {DashUniforms} uniforms
 * @param {readonly number[] | null} pattern As `normalizeDashArray`
 *   returns it.
 * @param {number} offset
 * @param {LineCap} cap
 * @param {number} width
 * @returns {void}
 */
export function writeDash(uniforms, pattern, offset, cap, width) {
  uniforms.dashCount.value = pattern ? pattern.length : 0;
  if (!pattern) {
    return;
  }
  let total = 0;
  for (let index = 0; index < pattern.length; index += 1) {
    uniforms.dashPattern.value[index] = pattern[index];
    total += pattern[index];
  }
  uniforms.dashTotal.value = total;
  uniforms.dashOffset.value = offset;
  uniforms.dashCap.value = CAPS[cap];
  uniforms.dashHalfWidth.value = width / 2;
}

/** The program cache key a patched material adds to its own. */
const CACHE_KEY = "svg-dash";

/** The vertex attribute `strokeCoordinates` fills. */
export const DASH_ATTRIBUTE = "dashCoord";

/**
 * Install the dash patch on a stroke's material, after its clip patch and
 * any paint patch, so all of them run.
 *
 * @param {THREE.Material} material
 * @param {DashUniforms} uniforms
 * @returns {void}
 */
export function applyDash(material, uniforms) {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  /**
   * @this {THREE.Material}
   * @param {import('three').WebGLProgramParametersWithUniforms} shader
   * @param {THREE.WebGLRenderer} renderer
   */
  material.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer);
    patchDash(shader, uniforms);
  };
  material.customProgramCacheKey = () => `${key}+${CACHE_KEY}`;
}

/**
 * @param {import('three').WebGLProgramParametersWithUniforms} shader
 * @param {DashUniforms} uniforms
 * @returns {void}
 */
function patchDash(shader, uniforms) {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = shader.vertexShader.replace(
    "void main() {",
    `attribute vec3 ${DASH_ATTRIBUTE};\nvarying vec3 vDash;\nvoid main() {\n\tvDash = ${DASH_ATTRIBUTE};`,
  );
  shader.fragmentShader = shader.fragmentShader
    .replace("void main() {", `${DASH_GLSL}\nvoid main() {`)
    // Before the clip's own coverage, which discards what is left at none.
    .replace(
      "#include <alphatest_fragment>",
      "if (dashCount > 0.5) {\n" +
        "\t\tfloat dashD = dashDistance(vDash);\n" +
        "\t\tdiffuseColor.a *= clamp(0.5 - dashD / max(fwidth(vDash.x), 1e-6), 0.0, 1.0);\n" +
        "\t}\n" +
        "\t#include <alphatest_fragment>",
    );
}

/**
 * `dashDistance` for the fragment, the rule in the header.
 */
const DASH_GLSL = /* glsl */ `
uniform float dashPattern[${MAX_DASHES}];
uniform float dashCount;
uniform float dashTotal;
uniform float dashOffset;
uniform float dashCap;
uniform float dashHalfWidth;
varying vec3 vDash;
float dashCut(float s, float from, float to, float pathLength) {
  float cutFrom = max(from, 0.0);
  float cutTo = min(to, pathLength);
  if (cutTo < cutFrom || (cutTo == cutFrom && to > from)) {
    return 1e9;
  }
  return max(cutFrom - s, s - cutTo);
}
float dashDistance(vec3 st) {
  float repeat = floor((st.x + dashOffset) / dashTotal) * dashTotal - dashOffset;
  float best = 1e9;
  float start = 0.0;
  for (int index = 0; index < ${MAX_DASHES}; index += 2) {
    if (float(index) >= dashCount) {
      break;
    }
    float end = start + dashPattern[index];
    float from = repeat + start;
    float to = repeat + end;
    best = min(best, dashCut(st.x, from, to, st.z));
    best = min(best, dashCut(st.x, from - dashTotal, to - dashTotal, st.z));
    best = min(best, dashCut(st.x, from + dashTotal, to + dashTotal, st.z));
    start = end + dashPattern[index + 1];
  }
  float r = dashHalfWidth;
  float reach = dashCap > 1.5 ? r : (dashCap > 0.5 ? sqrt(max(r * r - st.y * st.y, 0.0)) : 0.0);
  return best - reach;
}
`;
