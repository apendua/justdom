import * as THREE from "three";
import { effects, onCleanup } from "justdom-signal";
import { $, interactions } from "justdom-three";
import { progressAt } from "./turn.js";

/**
 * @import { EntityEffect, Source } from "justdom-signal";
 * @import { Component, XREventMap } from "justdom-three";
 * @import { BookPreset } from "./presets.js";
 * @import { Turning } from "./turning.js";
 */

/**
 * What takes the press and the pull: not drawn, and named by its side.
 *
 * @typedef {THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial, XREventMap>} Strip
 */

/**
 * How far above a book's thickness the plane lies in which a hand is
 * followed, in widths of a page. Over the book, so that a hand which points
 * at the far side from low down still crosses it.
 */
const PLANE_HEIGHT = 0.25;

/** Scratch for `Hands.at`. */
const _ray = new THREE.Ray();
const _plane = new THREE.Plane(new THREE.Vector3(0, 0, 1));
const _point = new THREE.Vector3();
const _intoBook = new THREE.Matrix4();

/**
 * The hands that press an edge of a book, from the press to its end, and what
 * they do to the state of the book.
 */
export class Hands {
  #turning;
  #book;
  #width;
  /** @type {THREE.XRTargetRaySpace[]} */
  #pressing = [];
  /** How high the plane lies in the book's own frame, in metres. */
  #height = 0;

  /**
   * @param {Turning} turning
   * @param {THREE.Object3D} book
   * @param {number} width A page's, in metres.
   */
  constructor(turning, book, width) {
    this.#turning = turning;
    this.#book = book;
    this.#width = width;
  }

  /** @param {number} thickness The book's, in metres. */
  setThickness(thickness) {
    this.#height = thickness + PLANE_HEIGHT * this.#width;
  }

  /**
   * How far a leaf under the hand would have turned, or null when its ray does
   * not cross the plane, or it is not tracked, whose ray is an old one.
   *
   * @param {THREE.XRTargetRaySpace} hand
   * @returns {number | null}
   */
  #at(hand) {
    if (!hand.visible) {
      return null;
    }
    hand.updateWorldMatrix(true, false);
    _ray.origin.setFromMatrixPosition(hand.matrixWorld);
    _ray.direction.set(0, 0, -1).transformDirection(hand.matrixWorld);
    _ray.applyMatrix4(_intoBook.copy(this.#book.matrixWorld).invert());
    _plane.constant = -this.#height;
    return _ray.intersectPlane(_plane, _point) ? progressAt(_point.x, this.#width) : null;
  }

  /**
   * @param {THREE.XRTargetRaySpace} hand
   * @param {1 | -1} way 1 on the right side, -1 on the left.
   * @returns {void}
   */
  press(hand, way) {
    if (!this.#pressing.includes(hand)) {
      this.#pressing.push(hand);
    }
    this.#turning.press(hand, way, this.#at(hand));
  }

  /**
   * @param {THREE.XRTargetRaySpace} hand
   * @param {boolean} lost Whether the hand went away, rather than let go.
   * @returns {void}
   */
  end(hand, lost) {
    this.#pressing = this.#pressing.filter((other) => other !== hand);
    if (lost) {
      this.#turning.lose(hand);
    } else {
      this.#turning.release(hand);
    }
  }

  /**
   * Tell the book where the hands are. Runs every frame.
   *
   * @returns {void}
   */
  follow() {
    for (let i = 0; i < this.#pressing.length; i += 1) {
      const hand = this.#pressing[i];
      this.#turning.move(hand, this.#at(hand));
    }
  }
}

/**
 * The strip along the outer edge of one side that takes the press and the
 * pull. It is not drawn, and a ray still meets it, from the front only. While
 * it is not `visible`, a ray goes past it.
 *
 * @param {1 | -1} way 1 for the right side, -1 for the left.
 * @param {BookPreset} preset
 * @returns {Strip}
 */
export function createStrip(way, { page, width, edgeShare }) {
  /** @type {Strip} */
  const strip = new THREE.Mesh(
    new THREE.PlaneGeometry(width * edgeShare, (page.height * width) / page.width),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  strip.name = way > 0 ? "book-right-strip" : "book-left-strip";
  strip.position.x = way * width * (1 - edgeShare / 2);
  return strip;
}

/**
 * Put a strip in the scene and hand its presses on.
 *
 * @param {WeakKey} ctx
 * @param {Strip} strip
 * @param {1 | -1} way
 * @param {Hands} hands
 * @returns {Source<Component>}
 */
export function edge(ctx, strip, way, hands) {
  const { makeInteractive, stopPropagation } = interactions(ctx);
  /** @type {EntityEffect<Strip>} */
  const listen = effects(() => {
    // Stopped here, so that nothing the book hangs in takes the press too.
    // The end of a press goes no further than its start did.
    const start = (/** @type {XREventMap["selectstart"]} */ event) => {
      stopPropagation(event);
      hands.press(event.controller, way);
    };
    const end = (/** @type {XREventMap["selectend"]} */ event) => {
      hands.end(event.controller, event.lost === true);
    };
    strip.addEventListener("selectstart", start);
    strip.addEventListener("selectend", end);
    onCleanup(() => {
      strip.removeEventListener("selectstart", start);
      strip.removeEventListener("selectend", end);
    });
  });
  return $(strip, [makeInteractive(), listen]);
}
