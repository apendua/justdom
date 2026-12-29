import * as THREE from "three";
import { useEffect, withComputation } from "justdom-signal";
import { carry } from "../carry.js";
import { interactions } from "../interactions.js";
import { $ } from "../operators.js";
import { keepProgram } from "./paint/programKeeper.js";
import { markLayer } from "../drawOrder.js";
import { CURVE_COLUMNS } from "./curve.js";

/**
 * @import {Unsubscribable} from 'justdom-signal';
 * @import {PointerCancelEvent, PointerEvent, XREventMap} from '../core.js';
 * @import {ProgramKind} from './paint/programKeeper.js';
 * @import {PanelLayer} from '../drawOrder.js';
 * @import {Curve} from './curve.js';
 */

/**
 * The handles a panel is moved by, when it says it can be.
 *
 * A panel is where the scene guessed the player would want it; it is the
 * player who knows. So a panel with `draggable` can be picked up by four
 * strips along its edges. It is never picked up by what is on it, since a
 * press there means something else. The strips are the portal's, drawn
 * beside the panel rather than in its DOM, so a panel an app wrote does not
 * have to know it can be moved. The keyboard a field brings up is a panel
 * too, and is moved by the same strips.
 *
 * They are not there until they are wanted. Until the owner says something
 * of the panel is drawn (`setShown`), they are out of the scene and out of
 * the raycast: a panel still loading draws nothing, or a loading frame only
 * once its delay has passed, and strips around nothing would be found by a
 * ray and carry an empty space. Once shown, with no ray on the panel they
 * are invisible, though a ray finds them all the same; with a ray anywhere
 * on it they show faintly, so there is something to find; the one a ray is
 * on, and all of them while the panel is being carried, show in full.
 *
 * The bars draw after every world panel (`HANDLE_RENDER_ORDER`), an
 * overlay's after every overlay (`OVERLAY_HANDLE_RENDER_ORDER`) and a HUD
 * panel's after every HUD panel (`HUD_HANDLE_RENDER_ORDER`). They are
 * translucent, and so is every box a panel draws, so all of them go in the
 * transparent pass, which three sorts by `renderOrder` before distance. At
 * the default of 0 a bar drew before any panel, and since it writes no
 * depth, a panel behind it drew over it. Drawn last and depth-tested, a bar
 * goes over what is behind it and under what is in front of it.
 *
 * The carry is `carry()`'s, so by default the panel turns only about the
 * vertical and keeps whatever tilt the scene gave it: a panel standing up
 * stays standing up, and one reclined stays reclined. `level: false` gives
 * it the hand's whole rotation instead.
 *
 * Two groups, one inside the other. The frame is what is carried, and what
 * moves with the panel goes in it: a keyboard hung below the panel. The
 * face, inside it, is the panel and its strips, and only a ray on the face
 * shows them, so typing on a board below the panel does not light up the
 * panel's strips.
 *
 * A curved panel's strips are where its edges are drawn. The two at the
 * sides stay flat, each beside its edge and turned as far as the edge is.
 * The two above and below follow the bend, and so do their bars. Their
 * vertices are put on the curve here and not in a shader, so that a ray
 * meets them there too.
 */

/**
 * How wide the strips are, in the panel's px: a fingertip, on a keyboard at
 * a millimetre a px.
 */
export const DEFAULT_HANDLE_WIDTH = 14;

/**
 * How much of each strip shows, by what the rays are doing. Taste rather
 * than measurement: enough to be found, and then enough to be sure of.
 */
export const HANDLE_OPACITY_IDLE = 0;
export const HANDLE_OPACITY_NEAR = 0.25;
export const HANDLE_OPACITY_ACTIVE = 0.9;

/**
 * Where a world panel's bars go in the draw: past the slots the
 * world panels draw in, each `PANEL_PIECES` bands of `PIECE_BAND`
 * (`drawOrder.js`), of which 95 fit below it, and short of the overlays at
 * `OVERLAY_PANEL_ORDER` and the cursor and a drag's ghost at
 * `OVERLAY_RENDER_ORDER`, which go over everything.
 */
export const HANDLE_RENDER_ORDER = 1e8;

/**
 * Where an overlay panel's bars go (`PortalOptions.layer`): past the
 * overlays' slots, which start at `OVERLAY_PANEL_ORDER` (2e8) and of which
 * 95 fit below it, and so after the depth clear the overlays start with. A
 * world panel's bars stay at `HANDLE_RENDER_ORDER`, before the clear,
 * depth-tested against the scene as they always were.
 */
export const OVERLAY_HANDLE_RENDER_ORDER = 3e8;

/**
 * Where a HUD panel's bars go: past the HUD panels' slots, which start at
 * `HUD_PANEL_ORDER` (4e8) and of which 94 fit below it, after the depth
 * clear the HUD starts with.
 */
export const HUD_HANDLE_RENDER_ORDER = 5e8;

/**
 * Where each layer's bars go.
 *
 * @type {Readonly<Record<PanelLayer, number>>}
 */
const HANDLE_ORDERS = {
  world: HANDLE_RENDER_ORDER,
  overlay: OVERLAY_HANDLE_RENDER_ORDER,
  hud: HUD_HANDLE_RENDER_ORDER,
};

const BAR_COLOR = 0xe8ecf2;
/** The drawn bar's thickness, in px, and its length as a share of its side. */
const BAR_THICKNESS = 4;
const BAR_LENGTH = 0.4;

/**
 * What a bar is drawn with. One per bar, since each fades on its own. Its
 * program stays linked after the last panel's bars go (`programKeeper.js`).
 * A bar is first drawn when a hand comes near, and a link in that frame is a
 * hitch the player sees while reaching for the panel.
 *
 * @returns {THREE.MeshBasicMaterial}
 */
function barMaterial() {
  return new THREE.MeshBasicMaterial({
    color: BAR_COLOR,
    transparent: true,
    opacity: HANDLE_OPACITY_IDLE,
    depthWrite: false,
  });
}

/** @type {ProgramKind<THREE.MeshBasicMaterial>} */
const BAR_PROGRAM = { name: "freedom-handle-bar", create: barMaterial };

/** @typedef {"top" | "bottom" | "left" | "right"} Side */

/** @type {readonly Side[]} */
const SIDES = ["top", "bottom", "left", "right"];

/** Whether a side runs across the panel. @param {Side} side */
const isAcross = (side) => side === "top" || side === "bottom";

/**
 * A plane in columns, for `writeBent`.
 *
 * @returns {THREE.PlaneGeometry}
 */
const createColumns = () => new THREE.PlaneGeometry(1, 1, CURVE_COLUMNS, 1);

const onCurve = new THREE.Vector3();

/**
 * Lay a plane in columns along a curved panel, centred on its middle.
 *
 * @param {THREE.PlaneGeometry} geometry
 * @param {Curve} curve
 * @param {number} panelWidth In px.
 * @param {number} width In px, along the curve.
 * @param {number} height In px.
 * @param {number} units A px, in the geometry's units.
 * @returns {void}
 */
function writeBent(geometry, curve, panelWidth, width, height, units) {
  const position = geometry.getAttribute("position");
  for (let vertex = 0; vertex < position.count; vertex += 1) {
    const along = (vertex % (CURVE_COLUMNS + 1)) / CURVE_COLUMNS - 0.5;
    const up = vertex > CURVE_COLUMNS ? -0.5 : 0.5;
    curve.bend(onCurve.set(panelWidth / 2 + along * width, 0, 0));
    // From the container's frame to the face's: half a turn about x.
    position.setXYZ(
      vertex,
      (onCurve.x - panelWidth / 2) * units,
      up * height * units,
      -onCurve.z * units,
    );
  }
  position.needsUpdate = true;
  // For the raycast, and for the cull.
  geometry.computeBoundingSphere();
}

/**
 * @typedef {object} PanelHandles
 * @property {THREE.Group} frame What is carried, unless `carried` says
 *   otherwise, and what goes with the panel without being part of it.
 * @property {THREE.Group} face In the frame, where the panel goes, centred
 *   on its origin: the strips are laid out around it, and a ray on anything
 *   in it shows them.
 * @property {(width: number, height: number, units: number) => void} layout
 *   Fit the strips to a panel this many px across and down, at `units` per
 *   px.
 * @property {(shown: boolean) => void} setShown Say whether anything of the
 *   panel is drawn: the panel, or a frame standing in for it. The strips are
 *   in the scene and the raycast only while it is and they are laid out.
 * @property {() => void} dispose Take the strips down, and the frame out of
 *   its parent.
 */

/**
 * How a panel is moved, for one that can be: `PortalOptions.draggable`.
 *
 * @typedef {object} PanelDragOptions
 * @property {number} [handleWidth] The strips' width, in the panel's px. 14
 *   by default.
 * @property {boolean} [level] Whether the hand's tilt is kept from the
 *   panel while carried: it turns only about the vertical and keeps the
 *   tilt it had, so a panel standing up stays standing up. True by
 *   default; false gives it the hand's whole rotation, tilt included (see
 *   `CarryOptions.level`).
 * @property {THREE.Object3D} [carried] What a hand on the strips moves. The
 *   panel by default, or an ancestor of it to move the panel together with
 *   what it hangs from. The keyboard carries the anchor it hangs from,
 *   whose pose is where the next board opens.
 * @property {() => void} [onPutDown] Told when a carry ends, with the panel
 *   where the player left it.
 */

/**
 * @param {WeakKey} ctx A context with interactions and a renderer: the
 *   carry follows the hand once a frame.
 * @param {PanelDragOptions} [options]
 * @param {PanelLayer} [layer] The layer of the panel the strips are
 *   for: drawn after that layer's panels (`HANDLE_ORDERS`), and for an
 *   overlay or HUD panel the frame marked as in its layer, so that a ray on
 *   a strip, or on what hangs in the frame, is on it whatever it met nearer
 *   in a lower layer (`getLayerRank`).
 * @param {Curve | null} [curve] How the panel is bent. Resized before each
 *   `layout`.
 * @returns {PanelHandles}
 */
export function createPanelHandles(ctx, options = {}, layer = "world", curve = null) {
  const frame = new THREE.Group();
  /** @type {THREE.Group<XREventMap>} */
  const face = new THREE.Group();
  frame.add(face);
  const {
    handleWidth = DEFAULT_HANDLE_WIDTH,
    level,
    carried: carriedObject = frame,
    onPutDown,
  } = options;
  const { makeInteractive } = interactions(ctx);
  const carried = carry(ctx, { level });

  const group = new THREE.Group();
  group.name = "panel-handles";
  // Out of the raycast until it is laid out, since a strip is a metre-wide
  // plane until then, and while nothing of the panel is drawn.
  group.visible = false;
  face.add(group);
  let laidOut = false;
  /** What the bent strips were last written for. */
  const written = { w: NaN, radius: NaN, units: NaN };
  let shown = false;
  const updateVisible = () => {
    group.visible = laidOut && shown;
  };
  const plane = new THREE.PlaneGeometry(1, 1);
  /** What the strips above and below and their bars are, on a curved panel. */
  const bent = curve && { curve, strip: createColumns(), bar: createColumns() };
  // Never drawn, always hit: the manager leaves out what is not `visible`,
  // and three's raycast does not ask the material.
  const hitMaterial = new THREE.MeshBasicMaterial({ visible: false });

  const removeLayer = layer === "world" ? null : markLayer(frame, layer);

  const strips = SIDES.map((side) => {
    const hit = /** @type {THREE.Mesh<THREE.PlaneGeometry, THREE.Material, XREventMap>} */ (
      new THREE.Mesh(bent && isAcross(side) ? bent.strip : plane, hitMaterial)
    );
    hit.name = `panel-handle-${side}`;
    const bar = new THREE.Mesh(
      bent && isAcross(side) ? bent.bar : plane,
      keepProgram(barMaterial(), BAR_PROGRAM),
    );
    bar.name = `panel-handle-${side}-bar`;
    bar.visible = false;
    bar.renderOrder = HANDLE_ORDERS[layer];
    // Beside the strip rather than under it, so the ray tests the strip
    // alone.
    group.add(hit, bar);
    return { side, hit, bar };
  });

  /**
   * What each ray is on, among the panel's things: its controls, its
   * background, the strips. A pointer event bubbles from what the ray met up
   * to the face, and `originalTarget` is what it met.
   *
   * @type {Map<unknown, THREE.Object3D>}
   */
  const pointing = new Map();
  let carrying = false;

  function refresh() {
    const pointedAt = new Set(pointing.values());
    for (const { hit, bar } of strips) {
      const opacity =
        carrying || pointedAt.has(hit)
          ? HANDLE_OPACITY_ACTIVE
          : pointing.size > 0
            ? HANDLE_OPACITY_NEAR
            : HANDLE_OPACITY_IDLE;
      bar.material.opacity = opacity;
      bar.visible = opacity > 0;
    }
  }

  /** @param {PointerEvent} event */
  const onEnter = (event) => {
    pointing.set(event.controller, /** @type {THREE.Object3D} */ (event.originalTarget));
    refresh();
  };
  /**
   * A hand's leave always clears it: the manager sends one leave per hand
   * before that hand's next enter, and what it names as left is whichever
   * mesh the ray was on last, which after a drift from a button's label
   * onto its background is not the mesh the enter named.
   *
   * @param {PointerCancelEvent} event
   */
  const onLeave = (event) => {
    if (pointing.delete(event.controller)) {
      refresh();
    }
  };
  face.addEventListener("pointerenter", onEnter);
  face.addEventListener("pointerleave", onLeave);

  /** @type {Unsubscribable[]} */
  const subscriptions = [
    $(/** @type {THREE.Object3D<XREventMap>} */ (carriedObject), [
      carried.carriable(),
      () => {
        useEffect(
          () => {
            const held = carried.held() !== null;
            withComputation(null, () => {
              if (carrying && !held) {
                onPutDown?.();
              }
              carrying = held;
              refresh();
            });
          },
          { name: "panel-handles:held" },
        );
      },
    ]).subscribe({}),
    ...strips.map(({ hit }) => $(hit, [makeInteractive(), carried.handle()]).subscribe({})),
  ];

  return {
    frame,
    face,
    layout(panelWidth, panelHeight, units) {
      const w = panelWidth;
      const h = panelHeight;
      const hw = handleWidth;
      laidOut = true;
      updateVisible();
      /** @type {Record<Side, [number, number, number, number]>} */
      const boxes = {
        top: [0, (h + hw) / 2, w, hw],
        bottom: [0, -(h + hw) / 2, w, hw],
        left: [-(w + hw) / 2, 0, hw, h],
        right: [(w + hw) / 2, 0, hw, h],
      };
      for (const { side, hit, bar } of strips) {
        const [x, y, sx, sy] = boxes[side];
        // Not placed: the strips hang beside the panel, not under it, and
        // three composes their matrices as it does any object's.
        hit.position.set(x * units, y * units, 0);
        const across = isAcross(side);
        if (bent && !across) {
          const edge = side === "left" ? 0 : w;
          const out = side === "left" ? -hw / 2 : hw / 2;
          const turn = bent.curve.angleAt(edge);
          bent.curve.bend(onCurve.set(edge, 0, 0));
          // Not placed: as above. On from the edge, the way it points.
          hit.position.set(
            (onCurve.x - w / 2 + out * Math.cos(turn)) * units,
            0,
            (out * Math.sin(turn) - onCurve.z) * units,
          );
          hit.rotation.y = -turn;
          bar.rotation.y = -turn;
        }
        bar.position.copy(hit.position);
        if (bent && across) {
          // Their sizes are in their vertices (`writeBent`).
          continue;
        }
        // Not placed: as above.
        hit.scale.set(Math.max(sx, 1e-3) * units, Math.max(sy, 1e-3) * units, 1);
        bar.scale.set(
          (across ? sx * BAR_LENGTH : BAR_THICKNESS) * units || 1e-6,
          (across ? BAR_THICKNESS : sy * BAR_LENGTH) * units || 1e-6,
          1,
        );
      }
      const radius = bent ? bent.curve.uniforms.uCurve.value.y : NaN;
      if (bent && !(w === written.w && radius === written.radius && units === written.units)) {
        written.w = w;
        written.radius = radius;
        written.units = units;
        writeBent(bent.strip, bent.curve, w, Math.max(w, 1e-3), Math.max(hw, 1e-3), units);
        writeBent(bent.bar, bent.curve, w, Math.max(w * BAR_LENGTH, 1e-6), BAR_THICKNESS, units);
      }
    },
    setShown(next) {
      shown = next;
      updateVisible();
    },
    dispose() {
      removeLayer?.();
      for (const subscription of subscriptions) {
        subscription.unsubscribe();
      }
      face.removeEventListener("pointerenter", onEnter);
      face.removeEventListener("pointerleave", onLeave);
      group.removeFromParent();
      frame.removeFromParent();
      plane.dispose();
      bent?.strip.dispose();
      bent?.bar.dispose();
      hitMaterial.dispose();
      for (const { bar } of strips) {
        bar.material.dispose();
      }
    },
  };
}
