import * as THREE from "three";
import { $, children, cursors, dom, getScene, getXRSession } from "justdom-three";
import { effects, effectsOnly, useEffects } from "justdom-signal";
import { enterSession } from "justdom-xr/session";
import { Backdrop, whilePresenting } from "justdom-xr/scene";

/** The room the slide hangs in, a step lighter than the dark slides. */
const BACKDROP = "#1b2333";

/**
 * A panel is a centimetre a px, and this takes it to 0.8 mm. The 1920 px
 * slide comes out 1.54 m wide, and from 1.6 m away it spans about 51° of
 * the view: a large screen in a small room, read without turning the head.
 */
const SCALE = 0.08;

/** How far in front of where the head was when the session started. */
const DISTANCE = 1.6;

/**
 * The scene: the page's own deck, mirrored into one panel in front of the
 * viewer. The slide on show, the counter and the buttons are the page's
 * nodes, so a ray's click on a slide steps the page back or on, and the
 * panel with it.
 *
 * The panel exists only while a session presents. A session that starts
 * builds it from the page as it is then, and one that ends takes it down.
 */
export const Scene = (deck: HTMLElement) =>
  effectsOnly((ctx: WeakKey) => {
    useEffects(getScene(ctx), [
      effects((scene) => {
        // For a VR session; the backdrop below is for AR.
        scene.background = new THREE.Color(BACKDROP);
      }),
      effects(() => {
        // Re-run as a session starts and as it ends, so the cover's control
        // can say which way it leads.
        enterSession(getXRSession(ctx));
      }),
      children(
        Backdrop(BACKDROP),
        $(new THREE.Group(), [
          effects((o) => {
            o.scale.set(SCALE, SCALE, SCALE);
            // The XR button asks for a `local` reference space, with the
            // head at the origin, and a panel is centred on its own, so the
            // slide's middle is straight ahead.
            o.position.set(0, 0, -DISTANCE);
          }),
          children(whilePresenting(ctx, () => dom(ctx, deck))),
        ]),
        cursors(ctx, { color: "#F2A93B" }),
      ),
    ]);
  });

export default Scene;
