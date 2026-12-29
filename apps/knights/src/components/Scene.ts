import * as THREE from "three";
import { createMusicControls, Music } from "@apendua/sound/xr";
import { $, children, cursors, dom, getCamera, getScene, getXRSession } from "justdom-three";
import { createDiagnostics, useDiagnostics } from "justdom-three-ui";
import { effects, effectsOnly, useEffects } from "justdom-signal";
import { enterSession } from "justdom-xr/session";
import { Backdrop, clientRect, whilePresenting } from "justdom-xr/scene";
import { GAME_AT, gameScale, SCREENS } from "../placement";
import { screen } from "../screen";
import stepsToTheThrone from "../assets/steps_to_the_throne.mp3";
import { MUSIC_VOLUME } from "./Music";

/**
 * What the session is set against unless the room is asked for: one dark
 * colour, all the way round, so that the battlefield is the brightest
 * thing in view.
 */
const BACKDROP = "#181410";

/**
 * The scene: the page's own game, mirrored whole into one panel in front
 * of the viewer, the battlefield over the toolbar as the page has them.
 *
 * Nothing here builds UI. The element handed in is the one the page mounted
 * the game into and is showing right now; `dom(ctx, element)` watches it
 * where it stands, so what the headset shows is what the page shows, the
 * same nodes. The board hears a ray moving over it as `mousemove` and a
 * trigger press as `click`, each at the place on the page the ray met, so
 * the handlers that already serve the mouse preview the route and send the
 * stack along it.
 *
 * The panel is not atomic. The sprites step through their frames ten times
 * a second, and the stack that is moving walks between fields every frame
 * it moves, so a panel that held each change back until a frame found
 * nothing left to resolve would rarely find one. A torn frame of a battle
 * in motion is the lesser harm, as it is for Euclid's drawing.
 *
 * The panel is bent round the player, by as much as the menu says
 * (`screen.ts`). The page knows nothing of the bend.
 *
 * The battle theme plays here, for the length of each session, and stops
 * when the session ends. The page plays it only until the first session
 * starts (see `headset.ts`), so a player back from a session gets a quiet
 * page.
 *
 * The panel exists only while a session is presenting. Between sessions
 * the page is all anyone sees, and a portal kept up behind it would go on
 * mirroring every hover on the page into a scene nobody is looking at.
 */
export const Scene = (root: HTMLElement) =>
  effectsOnly((ctx: WeakKey) => {
    // Kept across sessions, so a second session's chart starts from the
    // first one's scale rather than from nothing.
    const diagnostics = createDiagnostics();
    // The ears ride the camera, as in Castle.
    const listener = new THREE.AudioListener();
    const music = createMusicControls({ track: stepsToTheThrone, volume: MUSIC_VOLUME });

    useEffects(getScene(ctx), [
      effects((scene) => {
        // For a VR session, where three honours it; the backdrop is for AR,
        // where it does not.
        scene.background = new THREE.Color(BACKDROP);
      }),
      effects(() => {
        // Re-run as a session starts and as it ends, for the toolbar's ×
        // and passthrough switch, and for the backdrop. Before the panel
        // below is built, so that the toolbar it measures already shows
        // them.
        const session = getXRSession(ctx);
        enterSession(session);
        if (session) {
          useDiagnostics(ctx, diagnostics);
        }
      }),
      effects(() => {
        useEffects(getCamera(ctx), [children($(listener))]);
      }),
      children(
        Music(ctx, listener, music),
        Backdrop(BACKDROP),
        $(new THREE.PointLight(0xffffff, 100, 5), [
          effects((o) => {
            o.position.set(0, 1, 3);
          }),
        ]),
        $(new THREE.AmbientLight(0xffffff, 2)),
        whilePresenting(ctx, () =>
          dom(
            ctx,
            root,
            [
              effects((o) => {
                // Read again whenever the page is resized, as it is when
                // the window is, so the panel keeps its width.
                o.scale.setScalar(gameScale(clientRect(root).width));
                o.position.set(...GAME_AT);
              }),
            ],
            {
              draggable: true,
              atomic: false,
              curve: {
                shape: "cylinder",
                // In the units of the group above, which is scaled.
                radius: () => SCREENS[screen.get()] / gameScale(clientRect(root).width),
              },
            },
          ),
        ),
        cursors(ctx, { color: "#ff0000" }),
      ),
    ]);
  });

export default Scene;
