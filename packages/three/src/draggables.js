import { withComputation } from "justdom-signal";

/**
 * @import {Object3D} from 'three';
 */

/**
 * The objects `drag()` picks up with the trigger, each with whether it
 * would pick one up now (its `enabled`). Kept here, outside the drag, so a
 * hand's ray can be asked about them without knowing how a drag is made:
 * each `draggable()` puts its object in while it is mounted.
 *
 * @type {WeakMap<Object3D, () => boolean>}
 */
export const draggables = new WeakMap();

/**
 * Whether a trigger pressed where a ray met `object` would pick something
 * up: whether the mesh, or an object above it, is a `drag()`'s that is
 * enabled. A press goes up from the mesh, and a drag that is not enabled
 * lets it pass, so the first enabled one on the way up is the one that
 * would take it. A handler below it that stops the press is not seen.
 *
 * @param {Object3D | undefined} object The mesh the ray met, if it met one.
 * @returns {boolean}
 */
export function isOnDraggable(object) {
  for (let node = object ?? null; node; node = node.parent) {
    const enabled = draggables.get(node);
    // Read outside whatever computation asks, so that asking subscribes
    // nobody to the drag's `enabled`.
    if (enabled && withComputation(null, enabled)) {
      return true;
    }
  }
  return false;
}

/**
 * The hands of every scene, each able to say whether its ray is on a
 * draggable object: each controller the interaction manager follows puts
 * its answer in while it is followed.
 *
 * @type {Set<(handedness: XRHandedness) => boolean>}
 */
export const draggableHands = new Set();

/**
 * Whether the ray of the session's `handedness` hand is on something
 * `drag()` would pick up with the trigger, as of the last frame it was cast
 * on. For what plays the hands from outside the scene and has no hit to ask
 * `isOnDraggable` about, as the touch layer of `justdom-xr` does, the way
 * `isHandOnKey` answers for keys.
 *
 * @param {XRHandedness} handedness
 * @returns {boolean}
 */
export function isHandOnDraggable(handedness) {
  for (const has of draggableHands) {
    if (has(handedness)) {
      return true;
    }
  }
  return false;
}
