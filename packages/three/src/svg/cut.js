import * as THREE from "three";
import { CURVE_COLUMNS } from "../elements/curve.js";
import { samplingScale } from "./geometry.js";

/**
 * @import {Matrix2D} from './geometry.js';
 */

/*
 * A shape's triangles cut small enough to bend with a curved panel.
 *
 * A box bends since it is a strip of columns. A shape's triangles are as
 * long as its outline lets them be, and the shader moves only their corners,
 * so a wide one would be drawn as the chord. So a shape on a curved panel is
 * cut into square cells of its own user space, no wider than a sixteenth of
 * the panel, as it is built.
 *
 * - Cells and not columns: a turn above the shape, one that is animated
 *   among them, changes which way is across the panel, and must not build
 *   the shape again.
 * - The size takes the rungs of `samplingScale`, down to the next one, so a
 *   zoom or a resize builds again only where it crosses one.
 * - The size counts the scales between the shape and its `<svg>` root. One
 *   on the root's box or above it is not known here, and leaves the cells
 *   that much larger.
 * - Every triangle is cut along the same lines, and an edge two of them
 *   share is cut at the same points, so no gap opens between them.
 * - The lines start at the shape's own corner. One that fits in a cell is
 *   not cut at all, as an icon is not.
 * - At most `MOST_CELLS` across and down. That is for a shape many times
 *   larger than the panel, which a clip leaves a little of.
 *
 * The cost is vertices, and garbage for each of them, in every build. On a
 * panel 1240 px wide a circle of radius 580 goes from about 100 to 4,000 and
 * takes 1.6 ms in Node, and a dashed stroke of 200 segments from 1,800 to
 * 13,000 and takes 6 ms. A shape whose outline or stroke width is animated
 * pays that in every frame. One that only moves or turns does not.
 */

const MOST_CELLS = 64;

/**
 * How large the cells of a shape are, in its user space.
 *
 * @param {Matrix2D} ctm From there to the `<svg>` root's px.
 * @param {number} panelWidth In px.
 * @returns {number | null} Null while the panel has no width.
 */
export function cellSize([a, b, c, d], panelWidth) {
  const scale = Math.max(Math.hypot(a, b), Math.hypot(c, d));
  if (!(panelWidth > 0) || !(scale > 0)) {
    return null;
  }
  return 1 / samplingScale((scale * CURVE_COLUMNS) / panelWidth);
}

/**
 * @param {THREE.BufferGeometry} geometry Triangles, with attributes that
 *   are to be interpolated along them. Disposed when it is cut.
 * @param {number} size The cells'.
 * @returns {THREE.BufferGeometry} The same one where all of it is in one
 *   cell.
 */
export function cutIntoCells(geometry, size) {
  geometry.computeBoundingBox();
  const { min, max } = /** @type {THREE.Box3} */ (geometry.boundingBox);
  const extent = Math.max(max.x - min.x, max.y - min.y);
  // Not a number, or no end, for an outline a page wrote wrong.
  if (!(extent > size && extent < Infinity)) {
    return geometry;
  }
  const cell = Math.max(size, extent / MOST_CELLS);
  const names = Object.keys(geometry.attributes);
  const attributes = names.map((name) => geometry.getAttribute(name));
  /** @param {number} at @returns {number[]} All of a vertex's numbers. */
  const read = (at) => {
    /** @type {number[]} */
    const vertex = [];
    for (const attribute of attributes) {
      for (let i = 0; i < attribute.itemSize; i += 1) {
        vertex.push(attribute.getComponent(at, i));
      }
    }
    return vertex;
  };
  // The position's x and y are the numbers the cut is along.
  const x = attributes
    .slice(0, names.indexOf("position"))
    .reduce((sum, { itemSize }) => sum + itemSize, 0);
  const { index } = geometry;
  const count = index ? index.count : attributes[0].count;
  /** @type {number[][]} */
  const cut = [];
  for (let first = 0; first + 2 < count; first += 3) {
    const triangle = [0, 1, 2].map((i) => read(index ? index.getX(first + i) : first + i));
    for (const column of slices(triangle, x, min.x, cell)) {
      for (const piece of slices(column, x + 1, min.y, cell)) {
        for (let i = 1; i + 1 < piece.length; i += 1) {
          cut.push(piece[0], piece[i], piece[i + 1]);
        }
      }
    }
  }
  const pieces = new THREE.BufferGeometry();
  let offset = 0;
  attributes.forEach(({ itemSize }, i) => {
    const from = offset;
    offset += itemSize;
    const array = new Float32Array(cut.flatMap((vertex) => vertex.slice(from, offset)));
    pieces.setAttribute(names[i], new THREE.BufferAttribute(array, itemSize));
  });
  geometry.dispose();
  return pieces;
}

/**
 * Cut a convex polygon along lines a cell apart.
 *
 * @param {number[][]} polygon
 * @param {number} axis Which of a vertex's numbers the lines are across.
 * @param {number} start Where the first line is.
 * @param {number} cell
 * @returns {number[][][]}
 */
function slices(polygon, axis, start, cell) {
  const values = polygon.map((vertex) => vertex[axis]);
  const high = Math.max(...values);
  /** @type {number[][][]} */
  const found = [];
  let rest = polygon;
  for (let i = Math.floor((Math.min(...values) - start) / cell) + 1; ; i += 1) {
    const line = start + i * cell;
    if (line >= high) {
      break;
    }
    found.push(side(rest, axis, line, -1));
    rest = side(rest, axis, line, 1);
  }
  found.push(rest);
  return found.filter((piece) => piece.length > 2);
}

/**
 * The part of a convex polygon on one side of a line.
 *
 * @param {number[][]} polygon
 * @param {number} axis
 * @param {number} line
 * @param {1 | -1} sign 1 for the part past the line.
 * @returns {number[][]}
 */
function side(polygon, axis, line, sign) {
  /** @type {number[][]} */
  const kept = [];
  polygon.forEach((from, i) => {
    const to = polygon[(i + 1) % polygon.length];
    const before = (from[axis] - line) * sign;
    const after = (to[axis] - line) * sign;
    if (before >= 0) {
      kept.push(from);
    }
    if (before * after < 0) {
      const share = before / (before - after);
      kept.push(from.map((value, n) => value + share * (to[n] - value)));
    }
  });
  return kept;
}
