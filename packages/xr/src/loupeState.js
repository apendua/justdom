// What `loupe.js` and the touch layer's glass share: the defaults, the look,
// the point an app last gave and whether the glass shows. A module with no
// entry of its own, so that apps reach these only through what `loupe.js`
// exports.

import { Signal } from "justdom-signal";

/**
 * The rim of the magnifying glass by default, while the finger holds, and
 * once the hold is a drag, whose trigger is down.
 */
export const LOUPE_RIM = { hold: "rgba(255, 255, 255, 0.9)", drag: "rgb(59, 130, 246)" };

/** How much larger the magnifying glass shows things, by default. */
export const LOUPE_ZOOM = 1.5;

/** The magnifying glass's shadow by default: a dark edge, and depth below. */
export const LOUPE_SHADOW = "0 0 0 1px rgba(0,0,0,0.35),0 4px 16px rgba(0,0,0,0.4)";

/**
 * The look `configureLoupe` last set.
 */
export const loupeLook = {
  zoom: LOUPE_ZOOM,
  rimHold: LOUPE_RIM.hold,
  rimDrag: LOUPE_RIM.drag,
  /** @type {string | null} */
  background: null,
  crosshair: true,
  shadow: LOUPE_SHADOW,
  grow: true,
  /** @type {boolean | "draggable"} */
  auto: true,
};

/**
 * What the touch layer's glass does when an app calls `focusLoupe` or
 * `configureLoupe`, so that it shows, hides or restyles at once.
 */
export const loupeHook = {
  /** @param {boolean} restyle Whether the look changed, not only the point. */
  changed: (restyle) => {},
  /**
   * Make the finger's hold a drag, as a move past `SLOP_PX` would, for
   * `carryHold`. False while there is no touch layer, or no hold.
   *
   * @returns {boolean}
   */
  carry: () => false,
};

/**
 * Whether the `?touch` hold's magnifying glass shows: true from the moment
 * the finger's hold brings it up (`auto` in `LoupeOptions`, or
 * `focusLoupe`) until it hides. It turns true a frame before the glass is
 * in sight, since the glass waits for its first copy. An app that puts controls of its own on the page beside a carry,
 * such as buttons for the other thumb, shows them while this is true, so
 * they come up with the glass on a still hold, before the finger has moved
 * and the trigger has gone down. The touch layer sets it; an app only reads
 * it.
 */
export const loupeShown = Signal.of(false);

/**
 * The point the magnifying glass shows in place of the ray's, while `set`:
 * `focusLoupe` writes it, and the touch layer's glass clears it as it shows
 * and as it hides. With a `camera` it is a point of the world, which the
 * glass projects through that camera at every copy; without one, `x` and `y`
 * are a point of the page.
 *
 * @type {{ x: number, y: number, z: number, camera: import("three").Camera | null, set: boolean }}
 */
export const loupeFocus = { x: 0, y: 0, z: 0, camera: null, set: false };
