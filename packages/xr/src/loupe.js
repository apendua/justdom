// The point an app gives the touch layer's magnifying glass, in a module of
// its own so that an app can import `focusLoupe` at its top level without
// pulling the touch layer, which `offerHeadset` loads as a chunk of its own
// for `?touch`, into its main chunk.

/**
 * The point the magnifying glass shows in place of the ray's, while `set`:
 * `focusLoupe` writes it, and the touch layer's glass clears it as it shows
 * and as it hides. With a `camera` it is a point of the world, which the
 * glass projects through that camera at every copy; without one, `x` and `y`
 * are a point of the page. For `touch.js`, not for apps.
 *
 * @type {{ x: number, y: number, z: number, camera: import("three").Camera | null, set: boolean }}
 */
export const loupeFocus = { x: 0, y: 0, z: 0, camera: null, set: false };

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
 * point behind the camera, while it is there. A point given while no glass
 * shows is dropped as the next one shows. Call it as the thing moves, in a
 * frame of the session before the glass copies that frame's picture, which
 * is after the app's own frame callback. It allocates nothing.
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
}
