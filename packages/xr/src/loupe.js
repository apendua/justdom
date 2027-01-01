// What an app tells the touch layer's magnifying glass: the point it shows
// and how it looks. In a module of its own so that an app can import
// `focusLoupe` and `configureLoupe` at its top level without pulling the
// touch layer, which `offerHeadset` loads as a chunk of its own for
// `?touch`, into its main chunk.

import {
  LOUPE_RIM,
  LOUPE_SHADOW,
  LOUPE_ZOOM,
  loupeFocus,
  loupeHook,
  loupeLook,
  loupeShown,
} from "./loupeState.js";

export { LOUPE_RIM, LOUPE_SHADOW, LOUPE_ZOOM, loupeShown };

/**
 * Make the `?touch` finger's hold a drag where it is, as moving it past
 * `SLOP_PX` would: the trigger goes down where the ray rests, at the
 * controller's next step, and whatever `drag()` is on there starts. For an
 * app control pressed during a still hold, such as a button that turns the
 * thing under the finger, which then acts on it once its drag starts. A
 * finger that is not a hold, a hold that has no controller, or no finger,
 * is left as it is.
 *
 * @returns {boolean} Whether the hold is a drag now, and so whether a
 *   trigger is going down.
 */
export function carryHold() {
  return loupeHook.carry();
}

/**
 * How an app wants the magnifying glass to look and when it shows, for
 * `configureLoupe`. Every field left out takes its default.
 *
 * @typedef {object} LoupeOptions
 * @property {number} [zoom] How much larger it shows things; `LOUPE_ZOOM`
 *   by default.
 * @property {string | { hold: string, drag: string }} [rim] The colour of
 *   its rim, one for both states, or one while the finger holds and one once
 *   the hold drags; `LOUPE_RIM` by default.
 * @property {string | null} [background] What it shows where the scene
 *   draws nothing, as in AR; by default, null, the page's `body` colour.
 * @property {boolean} [crosshair] Whether a crosshair marks its middle;
 *   true by default.
 * @property {string} [shadow] Its CSS `box-shadow`; `LOUPE_SHADOW` by
 *   default.
 * @property {boolean} [grow] Whether it grows into place as it shows; true
 *   by default.
 * @property {boolean | "draggable"} [auto] Whether every hold shows it, true
 *   by default. An app that wants it only while it moves something says
 *   false, and the glass then shows while a held or dragging finger is down
 *   and the app has given it a point with `focusLoupe`, and hides once the
 *   app gives null. With `"draggable"`, a hold whose ray rests, as the finger
 *   becomes a hold, on something `drag()` would pick up with the trigger
 *   (`isHandOnDraggable` in `justdom-three`) shows it as with true, until the
 *   finger lifts, and any other hold as with false.
 */

/**
 * Point the magnifying glass of a `?touch` hold at another point than where
 * the ray rests, for an app whose finger moves something that is not under
 * it, such as a thing carried above the finger. The point is one of the page
 * (`{ x, y }`, in CSS pixels), or, given the `camera` the session's scene is
 * drawn with (`renderer.xr.getCamera()`), one of the world (`{ x, y, z }`),
 * which the glass projects through that camera at every frame it copies, so
 * it follows the head's turns with no further call. The glass still stands
 * beside the finger. It shows the point until it hides, at the finger's
 * lift, the browser's cancel or the session's end, and the next hold shows
 * the ray again; `null` goes back to the ray sooner, and so does a world
 * point behind the camera, while it is there. A point given before the
 * finger holds is dropped as the hold starts. With `auto: false`
 * (`configureLoupe`), or `"draggable"` on a hold that did not start on a
 * draggable, the point is what shows the glass, and `null` hides it. Call
 * it as the thing moves, from the app's own frame callback: the glass
 * copies each frame's picture after that callback, so it shows where the
 * thing is in that frame. It allocates nothing.
 *
 * @overload
 * @param {{ x: number, y: number } | null} point A point of the page.
 * @returns {void}
 */
/**
 * @overload
 * @param {{ x: number, y: number, z: number }} point A point of the world.
 * @param {import("three").Camera} camera The camera the scene is drawn with.
 * @returns {void}
 */
/**
 * @param {{ x: number, y: number, z?: number } | null} point
 * @param {import("three").Camera} [camera]
 */
export function focusLoupe(point, camera) {
  if (point) {
    loupeFocus.x = point.x;
    loupeFocus.y = point.y;
    loupeFocus.z = point.z ?? 0;
    loupeFocus.camera = camera ?? null;
    loupeFocus.set = true;
  } else {
    loupeFocus.camera = null;
    loupeFocus.set = false;
  }
  loupeHook.changed(false);
}

/**
 * Set how the `?touch` hold's magnifying glass looks and when it shows
 * (`LoupeOptions`). Each call states the whole look: a field left out goes
 * back to its default, and `configureLoupe()` restores them all. It applies
 * at once, to a glass that shows too, so an app that follows a light and a
 * dark theme calls it again as the theme flips. The glass's size and where
 * it stands beside the finger stay as they are.
 *
 * @param {LoupeOptions} [options]
 */
export function configureLoupe(options = {}) {
  const { rim = LOUPE_RIM } = options;
  loupeLook.zoom = options.zoom ?? LOUPE_ZOOM;
  loupeLook.rimHold = typeof rim === "string" ? rim : rim.hold;
  loupeLook.rimDrag = typeof rim === "string" ? rim : rim.drag;
  loupeLook.background = options.background ?? null;
  loupeLook.crosshair = options.crosshair ?? true;
  loupeLook.shadow = options.shadow ?? LOUPE_SHADOW;
  loupeLook.grow = options.grow ?? true;
  loupeLook.auto = options.auto ?? true;
  loupeHook.changed(true);
}
