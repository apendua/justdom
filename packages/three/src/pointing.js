import { Signal } from "justdom-signal";

/**
 * Whether a session's scene draws where the hands point: each controller's
 * beam and the cursor `cursors(ctx)` puts at its hit. True unless an emulator
 * says otherwise.
 *
 * On a headset the beam and the cursor are how the player sees what a hand
 * is aimed at. The touch layer in `justdom-xr` aims a controller from just
 * behind the eye through the pixel a finger is on, so the finger is the
 * pointer: the beam runs straight away from the eye and the cursor sits
 * under the fingertip, where it says nothing the finger does not, and shows
 * up in whatever the layer draws of the scene around the finger. The layer
 * sets this to false. Only the drawing goes: the controllers still point,
 * hover, press and drag. The beams are hidden through their material, so a
 * beam's own `visible` stays the app's.
 *
 * Outside a session there is nothing to set: what points there is the mouse
 * or a finger on the page (`mouse(ctx)`), which `cursors(ctx)` never draws.
 *
 * Set once, when the emulator is installed, which is before the page asks for
 * a session; a signal so that a scene built before that still follows.
 */
export const showPointing = Signal.of(true);
