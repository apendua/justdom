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
 * holds as a column, the first child at the top, and may be narrower than
 * a card hung in it, which then overflows it evenly on both sides or, where
 * the place keeps to the left, to the right.
 *
 * Set once, when the emulator is installed, which is before the page asks for
 * a session; a signal so that a scene built before that still follows.
 */
export const pageHud = Signal.of(/** @type {HTMLElement | null} */ (null));

/**
 * A custom property the place sets to the scale a card hung in it should be
 * drawn at, where the place knows the screen is too small for it at full
 * size. Unset means full size.
 */
export const PAGE_HUD_SCALE = "--page-hud-scale";

/**
 * The dress of a button in the touch layer's top row, as declarations for an
 * inline style or a stylesheet's rule, so that a HUD's own control in the
 * row next to them looks like one of them.
 */
export const PAGE_HUD_BUTTON =
  "box-sizing:border-box;min-height:44px;border-radius:12px;border:1px solid #fff8;" +
  "background:#0008;color:#fff";
