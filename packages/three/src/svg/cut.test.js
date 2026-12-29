import { describe, test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { cellSize, cutIntoCells } from "./cut.js";
import { rotation, scaling, multiply } from "./geometry.js";

/** @typedef {{ x: number, y: number, s: number }} Vertex */

/**
 * @param {number[]} corners `x y` pairs, three a triangle.
 * @returns {THREE.BufferGeometry} With `s`, a number that runs with x and y,
 *   beside each vertex's position.
 */
function triangles(corners) {
  const geometry = new THREE.BufferGeometry();
  const position = [];
  const s = [];
  for (let i = 0; i < corners.length; i += 2) {
    position.push(corners[i], corners[i + 1], 0);
    s.push(2 * corners[i] + 3 * corners[i + 1]);
  }
  // Before the position, which is found by its name and not its place.
  geometry.setAttribute("s", new THREE.Float32BufferAttribute(s, 1));
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  return geometry;
}

/** @param {THREE.BufferGeometry} geometry @returns {Vertex[][]} */
function read(geometry) {
  const position = geometry.getAttribute("position");
  const s = geometry.getAttribute("s");
  const found = [];
  for (let first = 0; first < position.count; first += 3) {
    found.push(
      [first, first + 1, first + 2].map((at) => ({
        x: position.getX(at),
        y: position.getY(at),
        s: s?.getX(at),
      })),
    );
  }
  return found;
}

/** Twice the signed area. @param {Vertex[]} triangle */
const area = ([a, b, c]) => (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);

/** @param {number[]} values */
const spread = (values) => Math.max(...values) - Math.min(...values);

// Two triangles that share a slanted edge, as a stroke's do.
const LEANING = [3, 1, 103, 21, 13, 61, 103, 21, 113, 81, 13, 61];

describe("cutIntoCells", () => {
  test("leaves a shape that fits in a cell as it is", () => {
    const geometry = triangles([5, 5, 14, 5, 5, 15]);
    assert.equal(cutIntoCells(geometry, 10), geometry);
  });

  test("covers the same area in pieces no larger than a cell", () => {
    const whole = read(triangles(LEANING));
    const pieces = read(cutIntoCells(triangles(LEANING), 10));
    const total = (/** @type {Vertex[][]} */ all) => all.reduce((sum, t) => sum + area(t), 0);
    assert.ok(Math.abs(total(pieces) - total(whole)) < 0.01);
    for (const piece of pieces) {
      assert.ok(area(piece) >= 0, "facing the way the shape did");
      assert.ok(spread(piece.map(({ x }) => x)) <= 10.0001);
      assert.ok(spread(piece.map(({ y }) => y)) <= 10.0001);
    }
  });

  test("carries what else a vertex has along the cuts", () => {
    for (const { x, y, s } of read(cutIntoCells(triangles(LEANING), 10)).flat()) {
      assert.ok(Math.abs(s - (2 * x + 3 * y)) < 1e-3, `${s} at ${x}, ${y}`);
    }
  });

  test("cuts a shared edge at the same points on both sides", () => {
    // Every edge inside the shape is some other triangle's, the other way.
    const edges = new Map();
    for (const piece of read(cutIntoCells(triangles(LEANING), 10))) {
      piece.forEach((from, i) => {
        const to = piece[(i + 1) % 3];
        const key = [`${from.x},${from.y}`, `${to.x},${to.y}`].sort().join(" ");
        edges.set(key, (edges.get(key) ?? 0) + 1);
      });
    }
    // The point where the shared edge is, by its line.
    const onShared = (/** @type {string} */ key) =>
      key.split(" ").every((point) => {
        const [x, y] = point.split(",").map(Number);
        return Math.abs((x - 103) * (61 - 21) - (y - 21) * (13 - 103)) < 0.01;
      });
    const shared = [...edges].filter(([key]) => onShared(key));
    assert.ok(shared.length > 9);
    for (const [key, count] of shared) {
      assert.equal(count, 2, key);
    }
  });

  test("reads an indexed geometry", () => {
    const plane = new THREE.PlaneGeometry(100, 20);
    const pieces = cutIntoCells(plane, 25);
    // Each half is a triangle and three slices of two triangles.
    assert.equal(read(pieces).length, 14);
    assert.deepEqual(Object.keys(pieces.attributes), ["position", "normal", "uv"]);
  });

  test("leaves a shape with no size to go by as it is", { timeout: 1000 }, () => {
    for (const x of [NaN, Infinity]) {
      const geometry = triangles([0, 0, x, 0, 0, 50]);
      // Three says so on the console.
      geometry.computeBoundingBox = () => {
        geometry.boundingBox = new THREE.Box3(
          new THREE.Vector3(x === x ? 0 : x, 0, 0),
          new THREE.Vector3(x, 50, 0),
        );
      };
      assert.equal(cutIntoCells(geometry, 10), geometry);
    }
  });

  test("lets a shape far larger than its cells have larger ones", () => {
    const pieces = read(cutIntoCells(triangles([0, 0, 1e6, 0, 0, 1e6]), 1));
    assert.ok(pieces.length <= 64 * 64 * 2, `${pieces.length}`);
  });
});

describe("cellSize", () => {
  test("is a sixteenth of the panel in user space, or the rung below", () => {
    for (const scale of [0.3, 1, 1.3, 5]) {
      const size = /** @type {number} */ (cellSize([scale, 0, 0, scale, 9, 9], 1240));
      const exact = 1240 / 16 / scale;
      assert.ok(size <= exact + 1e-9 && size > exact / 1.42, `${size} of ${exact}`);
    }
  });

  test("goes by the axis drawn larger, and not by a turn", () => {
    assert.equal(cellSize(scaling(0.5, 4), 1600), cellSize(scaling(4, 4), 1600));
    assert.equal(
      cellSize(multiply(rotation(1), scaling(3, 3)), 1600),
      cellSize(scaling(3, 3), 1600),
    );
  });

  test("is nothing while there is no width", () => {
    assert.equal(cellSize([1, 0, 0, 1, 0, 0], 0), null);
  });
});
