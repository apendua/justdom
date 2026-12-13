import { describe, test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { SVGLoader } from "three/examples/jsm/loaders/SVGLoader.js";
import {
  dashDistance,
  MAX_DASHES,
  normalizeDashArray,
  strokeCoordinates,
  strokerPoints,
} from "./dash.js";

/**
 * @param {number[][]} coordinates
 * @returns {THREE.Vector2[]}
 */
function polyline(coordinates) {
  return coordinates.map(([x, y]) => new THREE.Vector2(x, y));
}

/**
 * Whether a pattern draws at each distance along the centre line.
 *
 * @param {number[]} at
 * @param {number[]} pattern
 * @param {number} offset
 * @param {import("./dash.js").LineCap} [cap]
 * @param {number} [halfWidth]
 * @param {number} [length] The subpath's; long enough not to matter.
 * @returns {boolean[]}
 */
function drawn(at, pattern, offset, cap = "butt", halfWidth = 1, length = 100) {
  return at.map((s) => dashDistance(s, 0, pattern, offset, cap, halfWidth, length) <= 0);
}

/**
 * A polyline as `buildStrokeGeometry` strokes it, each vertex with where it
 * lies along the line and across it.
 *
 * @param {number[][]} coordinates
 * @param {object} [style]
 * @param {"butt" | "round" | "square"} [style.cap]
 * @param {"miter" | "round" | "bevel"} [style.join]
 * @returns {{ x: number, y: number, s: number, t: number }[]}
 */
function stroked(coordinates, { cap = "butt", join = "miter" } = {}) {
  const points = strokerPoints(polyline(coordinates), 1e-4);
  /** @type {number[]} */
  const vertices = [];
  /** @type {number[]} */
  const uvs = [];
  const style = SVGLoader.getStrokeStyle(2, "#000", join, cap, 4);
  SVGLoader.pointsToStrokeWithBuffers(points, style, 12, 1e-4, vertices, undefined, uvs);
  /** @type {number[]} */
  const out = [];
  strokeCoordinates(points, vertices, uvs, vertices.length / 3, out);
  return Array.from({ length: vertices.length / 3 }, (_, index) => ({
    x: round(vertices[index * 3]),
    y: round(vertices[index * 3 + 1]),
    s: round(out[index * 3]),
    t: round(out[index * 3 + 1]),
  }));
}

/**
 * @param {number} value
 */
function round(value) {
  return Math.round(value * 1e6) / 1e6 + 0;
}

describe("normalizeDashArray", () => {
  test("doubles an odd list, as the specification says", () => {
    assert.deepEqual(normalizeDashArray([5, 3, 2]), [5, 3, 2, 5, 3, 2]);
    assert.deepEqual(normalizeDashArray([4, 2]), [4, 2]);
  });

  test("a solid line for nothing, a negative, or all zeros", () => {
    assert.equal(normalizeDashArray([]), null);
    assert.equal(normalizeDashArray([4, -1]), null);
    assert.equal(normalizeDashArray([0, 0]), null);
    assert.equal(normalizeDashArray([Number.NaN, 2]), null);
  });

  test("keeps the entries the shader holds", () => {
    const long = Array.from({ length: MAX_DASHES + 1 }, (_, index) => index + 1);
    const pattern = normalizeDashArray(long);
    assert.equal(pattern?.length, MAX_DASHES);
    assert.deepEqual(pattern?.slice(0, 3), [1, 2, 3]);
  });
});

describe("dashDistance", () => {
  test("cuts a straight line into dashes and gaps", () => {
    assert.deepEqual(drawn([0.5, 1.5, 2.5, 3.5, 4.5], [2, 1], 0), [true, true, false, true, true]);
    // How far into the gap, along the line: halfway between dashes 2 and 3.
    assert.equal(dashDistance(2.5, 0, [2, 1], 0, "butt", 1, 100), 0.5);
  });

  test("a positive offset pulls the pattern back along the line", () => {
    // Starting one unit into a 2 on, 2 off pattern leaves one unit of the
    // first dash.
    assert.deepEqual(drawn([0.5, 1.5, 2.5, 3.5], [2, 2], 1), [true, false, false, true]);
  });

  test("an offset wraps in either direction", () => {
    const at = [0.25, 1.25, 2.25, 3.25, 4.25, 5.25];
    assert.deepEqual(drawn(at, [2, 2], 6), drawn(at, [2, 2], -2));
    assert.deepEqual(drawn(at, [2, 2], -2), [false, false, true, true, false, false]);
  });

  test("a cap grows each dash: square by half the width, round by a half disc", () => {
    // A dash from 0 to 2, a gap to 6, under a width of 2.
    assert.deepEqual(drawn([2.5, 3.5], [2, 4], 0, "butt"), [false, false]);
    assert.deepEqual(drawn([2.5, 3.5], [2, 4], 0, "square"), [true, false]);
    assert.deepEqual(drawn([2.5, 3.5], [2, 4], 0, "round"), [true, false]);
    // Across the line, the round cap's reach falls off as a circle's does
    // and the square's does not.
    assert.ok(dashDistance(2.5, 0.9, [2, 4], 0, "round", 1, 100) > 0);
    assert.ok(dashDistance(2.5, 0.9, [2, 4], 0, "square", 1, 100) <= 0);
  });

  test("zero-length dashes draw nothing under butt caps and dots otherwise", () => {
    assert.deepEqual(drawn([0.1, 3.9, 4.1], [0, 4], 0, "butt"), [false, false, false]);
    // Dots at 0, 4 and 8, a unit across.
    assert.deepEqual(drawn([0.9, 2, 3.1, 4.9], [0, 4], 0, "round"), [true, false, true, true]);
    assert.ok(dashDistance(0, 0.9, [0, 4], 0, "round", 1, 100) <= 0, "round across");
    assert.ok(dashDistance(0.7, 0.8, [0, 4], 0, "round", 1, 100) > 0, "not square");
  });

  test("a dash is cut to the subpath before its cap grows it", () => {
    // A line 7 long, `2 6`: the only dash on it is 0 to 2. The next one
    // starts at 8, past the end, and grows no cap back onto the line.
    assert.deepEqual(drawn([2.5, 6.5, 7.5], [2, 6], 0, "square", 1, 7), [true, false, false]);
    assert.deepEqual(drawn([6.5, 7.5], [2, 6], 0, "round", 1, 7), [false, false]);
    // An offset that ends a dash just before 0 leaves nothing at the start;
    // a dash that runs past the end is cut there and capped from there.
    assert.deepEqual(drawn([-0.5, 0.5], [2, 6], 3, "square", 1, 7), [false, false]);
    assert.deepEqual(drawn([7.5, 8.5], [4, 4], -4, "square", 1, 7), [true, false]);
    // A dot on the line is kept, one past it is not.
    assert.deepEqual(drawn([7.5], [0, 7], 0, "round", 1, 7), [true]);
    assert.deepEqual(drawn([6.5, 7.5], [0, 8], 0, "round", 1, 7), [false, false]);
  });

  test("a dotted line with an offset draws where the offset says", () => {
    // `0 6` from 3: the dots are at 3, 9 and on, and none at the start.
    assert.deepEqual(drawn([0, 3, 6, 9], [0, 6], 3, "round", 0.5), [false, true, false, true]);
  });
});

describe("strokeCoordinates", () => {
  test("measures a vertex along the line and across it", () => {
    const vertices = stroked([
      [0, 0],
      [10, 0],
    ]);
    assert.ok(vertices.length > 0);
    for (const { x, y, s, t } of vertices) {
      assert.equal(s, x, "along");
      assert.equal(Math.abs(t), 1, "half the width across");
    }
    assert.equal(new Set(vertices.map(({ y, t }) => Math.sign(y * t))).size, 1, "one sign a side");
  });

  test("follows arc length, not the sampling", () => {
    // A point a unit in, where the stroker's own `u` would put a tenth.
    const vertices = stroked([
      [0, 0],
      [1, 0],
      [2, 0],
      [10, 0],
    ]);
    for (const { x, s } of vertices) {
      assert.equal(s, x);
    }
  });

  test("carries the line on past its ends for a cap", () => {
    const vertices = stroked(
      [
        [0, 0],
        [10, 0],
      ],
      { cap: "square" },
    );
    const along = vertices.map(({ s }) => s);
    assert.equal(Math.min(...along), -1);
    assert.equal(Math.max(...along), 11);
  });

  test("measures each triangle along one leg, or at the corner for a join", () => {
    // Along the top to (5, 0), then down. The legs share the corner's
    // vertices, the miter's tip at (6, -1) among them, and each triangle
    // measures them along its own leg: along the top `s` is x, down the
    // side it is 5 + y, and a join's triangle is at the corner, 5.
    const vertices = stroked([
      [0, 0],
      [5, 0],
      [5, 5],
    ]);
    /** @type {Set<string>} */
    const rules = new Set();
    for (let first = 0; first < vertices.length; first += 3) {
      const triangle = vertices.slice(first, first + 3);
      const rule = [
        ["top", triangle.every(({ x, s }) => s === round(x))],
        ["side", triangle.every(({ y, s }) => s === round(5 + y))],
        ["corner", triangle.every(({ s }) => s === 5)],
      ].find(([, holds]) => holds);
      assert.ok(rule, `${JSON.stringify(triangle)} is measured by one rule`);
      rules.add(/** @type {string} */ (rule[0]));
    }
    assert.ok(rules.has("top") && rules.has("side"), [...rules].join());
  });

  test("measures a closed line's last join at its end, not back at 0", () => {
    // A square of side 4, perimeter 16, closed where it started.
    const vertices = stroked([
      [0, 0],
      [4, 0],
      [4, 4],
      [0, 4],
      [0, 0],
    ]);
    const atStart = vertices.filter(({ x, y }) => Math.abs(x) <= 1 && Math.abs(y) <= 1);
    assert.ok(atStart.length > 0);
    for (const { s } of atStart) {
      assert.ok(s <= 1 || s >= 15, `${s} near one end or the other`);
    }
  });

  test("skips the points the stroker merges", () => {
    const points = strokerPoints(
      polyline([
        [0, 0],
        [5, 0],
        [5, 0],
        [5, 0.00001],
        [10, 0],
      ]),
      1e-4,
    );
    assert.deepEqual(
      points.map(({ x, y }) => [x, y]),
      [
        [0, 0],
        [5, 0.00001],
        [10, 0],
      ],
    );
  });
});
