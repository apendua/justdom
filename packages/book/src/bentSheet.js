import * as THREE from "three";
import { leafPoint } from "justdom-three";

/** @import { LeafAngles } from "./turn.js"; */

/** How many flat columns a sheet is bent in. */
const COLUMNS = 64;

/** Scratch for `LeafArc.bend`. */
const point = { x: 0, z: 0, angle: 0 };

/**
 * The arc of a turning leaf at the edges of its columns, worked out once a
 * frame for all the sheets that follow it. In typed arrays, since a number
 * handed from one function to another can cost an allocation.
 */
export class LeafArc {
  /** Where each edge is, out from the hinge and up from it. */
  x = new Float64Array(COLUMNS + 1);
  z = new Float64Array(COLUMNS + 1);
  /** The sine and the cosine of how far the leaf has turned there. */
  sin = new Float64Array(COLUMNS + 1);
  cos = new Float64Array(COLUMNS + 1);
  #width;

  /** @param {number} width The leaf's. */
  constructor(width) {
    this.#width = width;
  }

  /**
   * @param {LeafAngles} angles
   * @returns {void}
   */
  bend({ spine, edge }) {
    for (let i = 0; i <= COLUMNS; i += 1) {
      leafPoint((i / COLUMNS) * this.#width, this.#width, spine, edge, point);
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
   */
  constructor({ width, height, lift = 0, material, tint }) {
    const geometry = new THREE.PlaneGeometry(width, height, COLUMNS, 1);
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
    for (let vertex = 0; vertex < 2 * (COLUMNS + 1); vertex += 1) {
      // The plane's two rows, whose heights never change.
      const i = vertex % (COLUMNS + 1);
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
