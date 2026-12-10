import * as THREE from "three";
import { $, children, cursors, dom, getScene, getXRSession } from "justdom-three";
import { effects, effectsOnly, onCleanup, useEffects } from "justdom-signal";
import { createDiagnostics, useDiagnostics } from "justdom-three-ui";
import { enterSession } from "justdom-xr/session";
import { Backdrop, whilePresenting } from "justdom-xr/scene";
import { SLIDE_HEIGHT, SLIDE_WIDTH } from "./deck";
import { fpsShown } from "./NavTools";
import { projectorRoom } from "./screen";

/** The room the slide hangs in: dim, as a room with a projector on is. */
const BACKDROP = "#0b0f17";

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
 * viewer, on a projector screen with the projector's beam reaching it. The
 * slide on show, the counter and the buttons are the page's nodes, so a
 * ray's click on a slide steps the page back or on, and the panel with it.
 * The counter's FPS button puts up justdom-three-ui's frame rate panel.
 *
 * The panel exists only while a session presents. A session that starts
 * builds it from the page as it is then, and one that ends takes it down.
 * The room round it is built once, as the scene mounts, and kept between
 * sessions; nothing draws it outside one.
 */
export const Scene = (deck: HTMLElement) =>
  effectsOnly((ctx: WeakKey) => {
    // Kept across sessions, so a panel shown again starts from the chart's
    // last scale rather than from nothing.
    const diagnostics = createDiagnostics();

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
      effects(() => {
        // The frame rate panel, in the corner of the view, while the
        // counter's FPS button has it up. Frames are counted only then.
        if (getXRSession(ctx) && fpsShown.get()) {
          useDiagnostics(ctx, diagnostics);
        }
      }),
      children(
        Backdrop(BACKDROP),
        $(new THREE.Group(), [
          effects((o) => {
            // The XR button asks for a `local` reference space, with the
            // head at the origin, and a panel is centred on its own, so the
            // slide's middle is straight ahead.
            o.position.set(0, 0, -DISTANCE);
            const { room, dispose } = projectorRoom({
              halfWidth: (SLIDE_WIDTH * SCALE) / 200,
              halfHeight: (SLIDE_HEIGHT * SCALE) / 200,
            });
            o.add(room);
            onCleanup(() => {
              o.remove(room);
              dispose();
            });
          }),
          children(
            $(new THREE.Group(), [
              effects((o) => o.scale.set(SCALE, SCALE, SCALE)),
              children(whilePresenting(ctx, () => dom(ctx, deck))),
            ]),
          ),
        ]),
        cursors(ctx, { color: "#F2A93B" }),
      ),
    ]);
  });

export default Scene;
