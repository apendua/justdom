import { getPaintBatch } from "../elements/paint/paintBatch.js";

/**
 * @import {Object3D, Vector3, WebGLRenderer, Camera} from 'three';
 * @import {LayerOrder} from '../elements/paint/layerOrder.js';
 */

/**
 * Walk a panel's order from `from`, in world space, and hand its answer to
 * the panel's batch, as `flushBatches` does: the batch keeps ink or stops,
 * and rebuilds at its next flush when the walk moved a base or the cut.
 *
 * @param {LayerOrder} order
 * @param {Object3D} container The portal's container.
 * @param {Vector3} from
 */
export function walkPanel(order, container, from) {
  batchOf(container).followWalk(order.walk(from));
}

/**
 * One frame's walk of a panel's order, as `flushBatches` runs it.
 *
 * @param {LayerOrder} order
 * @param {Object3D} container The portal's container.
 * @param {number} time
 * @param {WebGLRenderer} renderer
 * @param {Camera} camera
 */
export function framePanel(order, container, time, renderer, camera) {
  batchOf(container).followWalk(order.frame(time, renderer, camera));
}

/** @param {Object3D} container */
function batchOf(container) {
  const batch = getPaintBatch(container);
  if (!batch) {
    throw new Error("No paint batch hangs its draws off this container.");
  }
  return batch;
}
