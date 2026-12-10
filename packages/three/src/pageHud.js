import { Signal } from "justdom-signal";

/**
 * The element on the page where an emulated session shows its HUD, or null
 * where there is none.
 *
 * A headset has nowhere to show anything but the scene, so a readout meant
 * to be seen whatever the player looks at hangs off the camera. An emulator
 * draws the session into a browser tab, where that same panel is a few
 * pixels across, sits wherever the camera's corner lands and ignores a pinch.
 * The tab does have a page in front of the scene, and the emulator's own
 * controls are already on it, so the emulator offers a place there:
 * `justdom-xr`'s touch layer in its top bar, and its desktop emulator in the
 * top left corner of the window. A HUD that finds a place here while a
 * session runs mounts its page into it as ordinary DOM, and into the scene
 * otherwise.
 *
 * The place lets touches and clicks through where it is empty
 * (`pointer-events: none`), since its sides are the scene's, so what is
 * mounted in it sets `pointer-events: auto` on itself. It lays out what it
 * holds as a column, the first child at the top.
 *
 * Set once, when the emulator is installed, which is before the page asks for
 * a session; a signal so that a scene built before that still follows.
 */
export const pageHud = Signal.of(/** @type {HTMLElement | null} */ (null));
