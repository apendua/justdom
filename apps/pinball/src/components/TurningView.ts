import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { $$, attr, children } from "justdom-core";
import { $, children as objects, dom } from "justdom-three";
import { component, effects, onCleanup } from "justdom-signal";
import { DEGREES, slab } from "../machine/geometry.ts";
import type { Machine } from "../machine/types.ts";
import { shadeRuns } from "../style/print.ts";
import type { Decor, Turning } from "../style/types.ts";
import { lampGeometry } from "./LampsView.ts";
import { SHADE_LIFT } from "./shade.ts";
import { turning as turningClass } from "./styles.ts";

/**
 * What a theme has turning on its playfield, in `TableView`'s frame: a live
 * `<svg>` lying on the print, mirrored into the scene as any panel is and
 * turned by a CSS animation.
 *
 * The lamps and the shade are printed under it, in one texture with the rest
 * of the art, and have to show over it. So a mesh a little higher, in the
 * shape of all of them, writes depth and no colour. It is opaque to three and
 * so drawn before any panel, and what turns is hidden wherever it passes
 * under it. Everything see-through on the table but its glass is drawn before
 * the panels too and writes no depth, so what turns shows over it, higher up
 * or not: a lamp's glow, the ball's tail, a deck's tint and a drone's rotors.
 * The glass is drawn after them (`GLASS_ORDER`), and reflects over what turns.
 * The parts' shade does not darken what turns either: it is in the print under
 * it, and the ball's own is one more see-through thing drawn before it.
 */

/** The panel's px to a centimetre. */
const RESOLUTION = 10;

/** How many px a panel at scale one draws to one of its parent's units. */
const PANEL_PX = 100;

/** How far over the playfield it turns, in centimetres. */
const TURNING_LIFT = 0.01;

/**
 * How far over the playfield the mask lies: over what turns, and under the
 * shade that the ball and the flippers carry, which it would hide.
 */
const MASK_LIFT = (TURNING_LIFT + SHADE_LIFT) / 2;

/**
 * Every lamp's print and the shade, as one mesh's shape on the playfield.
 * The shade's runs go on past the slab for the print's sake, and are cut off
 * at its edge here: past it the mask would hide what is drawn after it, such
 * as a controller's beam beside the cabinet.
 */
export function maskGeometry(machine: Machine, { field, lamps }: Decor): THREE.BufferGeometry {
  const place = new THREE.Object3D();
  const parts = lamps.map((lamp) => {
    place.position.set(lamp.at[0], 0, -lamp.at[1]);
    place.rotation.set(0, lamp.angle * DEGREES, 0);
    place.scale.setScalar(lamp.size);
    place.updateMatrix();
    return lampGeometry(lamp.shape).applyMatrix4(place.matrix);
  });
  const box = slab(machine);
  for (const run of shadeRuns(machine, field)) {
    const min = [Math.max(run.min[0], box.min[0]), Math.max(run.min[1], box.min[1])];
    const max = [Math.min(run.max[0], box.max[0]), Math.min(run.max[1], box.max[1])];
    parts.push(
      new THREE.PlaneGeometry(max[0] - min[0], max[1] - min[1])
        .rotateX(-Math.PI / 2)
        .translate((min[0] + max[0]) / 2, 0, -(min[1] + max[1]) / 2),
    );
  }
  const merged = mergeGeometries(parts);
  for (const part of parts) {
    part.dispose();
  }
  return merged;
}

/**
 * The `<svg>` that turns. Its view box starts at 0 and a transform moves the
 * middle to the centre, rather than the view box starting at `-reach`:
 * `justdom-three/svg` turns an element about its view box's corner, where a
 * browser turns it about user space's origin, and the two agree only while
 * that corner is the origin.
 */
export function turningPicture(
  { reach, path, color, opacity, from, seconds }: Turning,
  paused: () => boolean,
) {
  const size = 2 * reach * RESOLUTION;
  return $$("svg", [
    attr({ width: size, height: size, viewBox: `0 0 ${2 * reach} ${2 * reach}` }),
    // A box of its own rather than a letter on a line, which would leave
    // room under it for the line's descenders.
    attr({ style: "display: block" }),
    children(
      $$("g", [
        attr({ transform: `translate(${reach} ${reach}) rotate(${from})` }),
        children(
          $$("path", [
            attr({ d: path, fill: color, "fill-opacity": opacity }),
            attr("class", turningClass),
            attr({ style: `--turn: ${seconds}s` }),
            attr("data-paused", () => (paused() ? "" : undefined)),
          ]),
        ),
      ]),
    ),
  ]);
}

const TurningView = component(
  (ctx: WeakKey, machine: Machine, decor: Decor, turning: Turning, paused: () => boolean) => {
    const { at } = turning;
    const geometry = maskGeometry(machine, decor);
    const material = new THREE.MeshBasicMaterial({ colorWrite: false });
    onCleanup(() => {
      geometry.dispose();
      material.dispose();
    });

    return $(new THREE.Group(), [
      objects(
        $(new THREE.Mesh(geometry, material), [
          effects((o) => {
            o.position.y = MASK_LIFT;
          }),
        ]),
        dom(
          ctx,
          turningPicture(turning, paused),
          [
            effects((o) => {
              o.position.set(at[0], TURNING_LIFT, -at[1]);
              o.rotation.x = -Math.PI / 2;
              o.scale.setScalar(PANEL_PX / RESOLUTION);
            }),
          ],
          // Part of the table rather than a panel: a ray goes through it, and
          // nothing stands in for it while it loads.
          { opaqueToRays: false, loadingFrame: false },
        ),
      ),
    ]);
  },
);

export default TurningView;
