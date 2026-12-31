import * as THREE from "three";
import { $, children, cursors, dom, getScene, getXRSession } from "justdom-three";
import { createDiagnostics, useDiagnostics } from "justdom-three-ui";
import { effects, effectsOnly, useEffects } from "justdom-signal";
import { enterSession } from "justdom-xr/session";
import { Backdrop, clientRect, whilePresenting } from "justdom-xr/scene";
import { NIGHT } from "./theme";
import {
  SESSION_LAYOUT_WIDTH,
  TABLE_AT,
  TABLE_RADIUS,
  tableHeight,
  tableScale,
} from "../placement";
import type { TableState } from "../store/TableState";
import { Atom } from "./Atom";

const LOOKS = ["border", "comet", "bar", "glow"] as const;

/**
 * The panel's update indicator: the border, filling. Its colour, width and
 * corners are the card's to say, from its stylesheet (`PeriodicTable`).
 *
 * The address changes it, for trying the looks and for recordings:
 * `?indicator=` and one of `LOOKS` picks another look, `?indicator=off` draws
 * none, and `&delay=` and `&dim=` take milliseconds: how long an update runs
 * before the indicator shows, and before the old page dims.
 */
function updateIndicator() {
  const params = new URLSearchParams(location.search);
  const asked = params.get("indicator");
  if (asked === "off") {
    return false as const;
  }
  const delay = parseFloat(params.get("delay") ?? "");
  const dim = Number(params.get("dim"));
  return {
    look: LOOKS.find((look) => look === asked) ?? "border",
    // Shows a press that takes 400 ms or more. In the emulator every view
    // switch does, and pinning an element only with the CPU at a quarter.
    delay: Number.isNaN(delay) ? 200 : delay,
    // A switch that lands soon after would only flash it.
    minimumTime: 1000,
    ...(dim > 0 ? { dimAfter: dim } : {}),
  };
}

/**
 * How the panel is bent (`TABLE_RADIUS`), in the units of the group it is
 * in, which is scaled for the width a session lays the table out at. The
 * address can have it flat, with `?curve=off`, to compare the two.
 */
function curve() {
  if (new URLSearchParams(location.search).get("curve") === "off") {
    return undefined;
  }
  const radius = TABLE_RADIUS / tableScale(SESSION_LAYOUT_WIDTH);
  return { shape: "cylinder", radius } as const;
}

/**
 * The scene: the page's own table, mirrored into one panel in front of the
 * viewer, and under it the atom of the element the table shows, which the
 * grip brings into the hand.
 *
 * Nothing here builds the table. The element handed in is the one the page
 * mounted it into and is showing right now; `dom(ctx, element)` watches it
 * where it stands, so a ray on a tile is the pointer on the real tile, and
 * the inspector the page fills for it is drawn in the panel. The panel is
 * bent round the viewer (`curve`), and the page knows nothing of that. The
 * popup is not mounted in a session (`PeriodicTable`).
 * The atom reads the same state the page writes, so it follows the ray to
 * the tile it rests on (`createPointer`).
 *
 * Both exist only while a session is presenting. Between sessions the page
 * is all anyone sees. The frame rate is shown only once the header's FPS
 * button asks for it.
 */
export const Scene = (table: HTMLElement, state: TableState) =>
  effectsOnly((ctx: WeakKey) => {
    // Built once, and mounted in each session.
    const atom = Atom(state);

    useEffects(getScene(ctx), [
      effects((scene) => {
        // For a VR session, where three honours it; the backdrop is for AR,
        // where it does not.
        scene.background = new THREE.Color(NIGHT);
      }),
      effects(() => {
        // Re-run as a session starts and as it ends, for the header's ×
        // and passthrough switch, and for the backdrop. Before the panel
        // below is built, so that the header it measures already shows them.
        const session = getXRSession(ctx);
        enterSession(session);
        // Laid out wide for the panel, whatever the window: the page is
        // under the session's canvas until it ends.
        table.style.width = session ? `${SESSION_LAYOUT_WIDTH}px` : "";
      }),
      effects(() => {
        // The frame rate, in the corner of the view, while the header's FPS
        // button has it on; it is off until then. Frames are counted only
        // while it is on, so each showing starts a new chart, and the
        // button is its one switch: the library's own `visible` stays true.
        if (getXRSession(ctx) && state.frameRate) {
          useDiagnostics(ctx, createDiagnostics());
        }
      }),
      children(
        Backdrop(NIGHT),
        $(new THREE.PointLight(0xffffff, 60, 6), [
          effects((o) => {
            o.position.set(-0.6, 1.2, 0.5);
          }),
        ]),
        $(new THREE.AmbientLight(0xffffff, 1.6)),
        whilePresenting(ctx, () =>
          dom(
            ctx,
            table,
            [
              effects((o) => {
                // Measured again whenever the card is resized, as it is when
                // the window is, so the table stays as wide.
                o.scale.setScalar(tableScale(clientRect(table).width));
                o.position.set(...TABLE_AT);
              }),
            ],
            { updateIndicator: updateIndicator(), curve: curve() },
          ),
        ),
        whilePresenting(ctx, () =>
          // Measured again as the card is resized, so the atom stays under
          // its lower edge.
          atom(ctx, () => tableHeight(clientRect(table))),
        ),
        cursors(ctx, { color: "#5cc8ff" }),
      ),
    ]);
  });

export default Scene;
