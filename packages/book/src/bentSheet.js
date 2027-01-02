import * as THREE from "three";
import { leafPoint } from "justdom-three";

/** @import { LeafAngles } from "./turn.js"; */

/** How many flat columns a turning sheet is bent in. */
export const COLUMNS = 64;
/**
 * And an open page, which bends far less: as many as its panel, so that the two
 * keep their distance.
 */
export const OPEN_COLUMNS = 16;

/** Scratch for `LeafArc.bend`. */
const point = { x: 0, z: 0, angle: 0 };

/**
 * The arc of a turning leaf at the edges of its columns, worked out once a
 * frame for all the sheets that follow it. In typed arrays, since a number
 * handed from one function to another can cost an allocation.
 */
export class LeafArc {
  #width;

  /**
   * @param {number} width The leaf's.
   * @param {number} [columns]
   */
  constructor(width, columns = COLUMNS) {
    this.#width = width;
    this.columns = columns;
    /** Where each edge is, out from the hinge and up from it. */
    this.x = new Float64Array(columns + 1);
    this.z = new Float64Array(columns + 1);
    /** The sine and the cosine of how far the leaf has turned there. */
    this.sin = new Float64Array(columns + 1);
    this.cos = new Float64Array(columns + 1);
  }

  /**
   * @param {LeafAngles} angles
   * @returns {void}
   */
  bend({ spine, edge }) {
    for (let i = 0; i <= this.columns; i += 1) {
      leafPoint((i / this.columns) * this.#width, this.#width, spine, edge, point);
      this.x[i] = point.x;
      this.z[i] = point.z;
      this.sin[i] = Math.sin(point.angle);
      this.cos[i] = Math.cos(point.angle);
    }
  }
}

/**
 * What a sheet's material colour is multiplied by, as red, green, blue and
 * opacity: where the sheet lies flat, and where it stands upright.
 *
 * @typedef {object} Tint
 * @property {readonly [number, number, number, number]} flat
 * @property {readonly [number, number, number, number]} upright
 */

/**
 * A sheet as large as a page, bent as a leaf is, for what a page lies on or
 * under. Its hinge is at x = 0 and it lies along +x when flat, with its
 * front up the z axis.
 */
export class BentSheet {
  /** @type {THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>} */
  mesh;
  #lift;
  #tint;
  #position;
  #color;

  /**
   * @param {object} options
   * @param {number} options.width
   * @param {number} options.height
   * @param {number} [options.lift] How far in front of the leaf's middle it
   *   lies, behind it when negative.
   * @param {THREE.MeshBasicMaterial} options.material With `vertexColors`.
   * @param {Tint} options.tint
   * @param {number} [options.columns] As many as the arcs it follows have.
   */
  constructor({ width, height, lift = 0, material, tint, columns = COLUMNS }) {
    const geometry = new THREE.PlaneGeometry(width, height, columns, 1);
    this.#lift = lift;
    this.#tint = tint;
    this.#position = /** @type {THREE.BufferAttribute} */ (geometry.getAttribute("position"));
    this.#color = new THREE.BufferAttribute(new Float32Array(this.#position.count * 4), 4);
    geometry.setAttribute("color", this.#color);
    this.mesh = new THREE.Mesh(geometry, material);
    // Its bounds are those of the flat plane.
    this.mesh.frustumCulled = false;
  }

  /**
   * Bend it. Runs every frame of a turn, and allocates nothing.
   *
   * @param {LeafArc} arc
   * @returns {void}
   */
  follow(arc) {
    const position = this.#position.array;
    const color = this.#color.array;
    const { flat, upright } = this.#tint;
    const edges = arc.columns + 1;
    for (let vertex = 0; vertex < 2 * edges; vertex += 1) {
      // The plane's two rows, whose heights never change.
      const i = vertex % edges;
      const sin = arc.sin[i];
      // A leaf that slopes down from the seam is as bright as a flat one.
      const rise = Math.max(0, sin);
      position[3 * vertex] = arc.x[i] - this.#lift * sin;
      position[3 * vertex + 2] = arc.z[i] + this.#lift * arc.cos[i];
      for (let channel = 0; channel < 4; channel += 1) {
        color[4 * vertex + channel] = flat[channel] + (upright[channel] - flat[channel]) * rise;
      }
    }
    this.#position.needsUpdate = true;
    this.#color.needsUpdate = true;
  }

  /** @returns {void} */
  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

/** How much darker the sides of a block are than its top. */
const SIDE = 0.7;
/** And its top where it stands upright, as the paper of a turning leaf is. */
export const UPRIGHT = 0.7;
/**
 * How far the leaves of a block part from each other at the most, where the top
 * one arches away from the cover, as a share of the block's thickness. Past it
 * they all leave the cover.
 */
const LOOSENESS = 0.5;

/**
 * The leaves that lie on one side, as one body: its top is bent as the open
 * page on it, and its foot lies on the cover. Its back and the side at the
 * spine are left out, since the covers and the book's spine hide them.
 */
export class PaperBlock {
  /** @type {THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>} */
  mesh;
  #position;
  #color;

  /**
   * @param {1 | -1} way 1 for the right side, -1 for the left.
   * @param {number} height A page's.
   * @param {THREE.MeshBasicMaterial} material With `vertexColors`.
   */
  constructor(way, height, material) {
    // At each edge of a column, first at the head and then at the foot of the
    // page: on the top, and then the upper and the lower end of the side.
    const count = 6 * (OPEN_COLUMNS + 1);
    const geometry = new THREE.BufferGeometry();
    this.#position = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    this.#color = new THREE.BufferAttribute(new Float32Array(count * 3).fill(SIDE), 3);
    for (let vertex = 0; vertex < count; vertex += 1) {
      this.#position.setY(vertex, vertex % 6 < 3 ? height / 2 : -height / 2);
    }
    /** @type {number[]} */
    const index = [];
    /** @type {(a: number, b: number, step: number) => void} */
    const quad = (a, b, step) => {
      // The left side is the right one mirrored, which turns its faces round.
      const [first, second] = way > 0 ? [a, b] : [b, a];
      index.push(first, second, first + step, first + step, second, second + step);
    };
    for (let at = 0; at < 6 * OPEN_COLUMNS; at += 6) {
      quad(at, at + 3, 6);
      quad(at + 2, at + 1, 6);
      quad(at + 4, at + 5, 6);
    }
    // The free edge.
    const last = 6 * OPEN_COLUMNS;
    quad(last + 2, last + 1, 3);
    geometry.setAttribute("position", this.#position);
    geometry.setAttribute("color", this.#color);
    geometry.setIndex(index);
    this.mesh = new THREE.Mesh(geometry, material);
    // Its bounds change with its shape.
    this.mesh.frustumCulled = false;
  }

  /**
   * Shape it. Runs every frame of a turn, and allocates nothing.
   *
   * @param {LeafArc} arc The open page's, of `OPEN_COLUMNS`.
   * @param {number} top How high the top is at the spine.
   * @param {number} thickness
   * @param {number} cover How high the cover's upper side is at the spine.
   * @param {number} slope How far that comes down for each metre out.
   * @returns {void}
   */
  follow(arc, top, thickness, cover, slope) {
    const position = this.#position.array;
    const color = this.#color.array;
    for (let i = 0; i <= OPEN_COLUMNS; i += 1) {
      const x = arc.x[i];
      const high = top + arc.z[i];
      const low = cover - slope * Math.abs(x);
      const gap = high - thickness - low;
      const foot = low + Math.max(0, gap - LOOSENESS * thickness);
      const shade = 1 - (1 - UPRIGHT) * Math.max(0, arc.sin[i]);
      for (let end = 6 * i; end < 6 * i + 6; end += 3) {
        for (let vertex = end; vertex < end + 3; vertex += 1) {
          position[3 * vertex] = x;
          position[3 * vertex + 2] = vertex === end + 2 ? foot : high;
        }
        color.fill(shade, 3 * end, 3 * end + 3);
      }
    }
    this.#position.needsUpdate = true;
    this.#color.needsUpdate = true;
  }
}
