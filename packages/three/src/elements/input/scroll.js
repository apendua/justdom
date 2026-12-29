import * as THREE from "three";
import { createProperty } from "justdom-signal";
import { InteractionContext } from "../../interactions.js";
import {
  clipsOverflow,
  getLayoutStyleCached,
  getParentElement,
  isPortalRoot,
  sampleRenderingUpdates,
  scrollElementByHand,
} from "justdom-mirror";
import { getParentObject } from "../contentGroup.js";
import { curveAbove } from "../curve.js";
import { createFrameRequester } from "../portal/frameRequester.js";

/**
 * Dragging a scrolling list with the controller ray.
 *
 * A headset has no wheel that scrolls a list (a panel that asks for one
 * hears the thumbstick as `wheel`, which scrolls nothing of itself) and
 * nothing worth aiming a scrollbar thumb at, so the gesture to mirror is
 * the one every touchscreen already teaches: take hold of the content and
 * pull. Hold the trigger over a list that has more in it than fits, move
 * your hand, and the list follows.
 *
 * Two things make it feel like holding something rather than nudging it.
 *
 * The drag is measured in the scroller's *own* px — the ray is projected
 * onto the plane the list lies in, and that point converted through the
 * scroller's object — so a panel mounted at an angle, scaled down, or held
 * in the other hand needs no special case: a hand movement is worth however
 * much of that panel it covers.
 *
 * And it follows the ray rather than the thing the ray is touching. Hit
 * events only reach whatever the ray currently meets, so a drag driven by
 * them would stall the moment the hand slid off the row it grabbed — which
 * is precisely when a list is being dragged hardest. Sampling the ray
 * against the plane each frame means the list keeps up with the hand even
 * when the hand has left the panel entirely, and stops where the browser
 * clamps it.
 */

/**
 * How far a drag has to travel before it counts as scrolling rather than as
 * a slightly unsteady press. In px of the panel's own scale: a few px is a
 * fraction of a row, well under the tremor of an outstretched arm, and far
 * below the size of anything worth pressing. A press on something draggable
 * becomes a drag at the same distance (see `dragAndDrop.js`).
 */
export const DRAG_THRESHOLD = 6;

/**
 * How much of its speed a flick keeps per frame once released. Settles in
 * well under a second at 60Hz while still reading as a glide.
 */
const INERTIA_DECAY = 0.92;

/** Below this, in px per frame, the glide has arrived. */
const INERTIA_CUTOFF = 0.05;

/**
 * Whether an element scrolls: it clips what overflows, and there is more
 * inside it than fits.
 *
 * Both halves matter. A list styled `overflow: hidden` whose content happens
 * to fit is not something to take hold of — grabbing it should still press
 * the row under the ray — and it becomes draggable by itself once enough
 * rows are added, with nothing to tell it so.
 *
 * @param {HTMLElement} element
 * @returns {boolean}
 */
export function isScrollable(element) {
  if (!clipsOverflow(getLayoutStyleCached(element))) {
    return false;
  }
  return element.scrollHeight > element.clientHeight || element.scrollWidth > element.clientWidth;
}

/**
 * The scroller a gesture starting on this element should drive: the nearest
 * ancestor-or-self that can scroll, stopping at the portal's own container.
 *
 * @param {HTMLElement} element
 * @returns {HTMLElement | null}
 */
export function findScroller(element) {
  /** @type {HTMLElement | null} */
  let el = element;
  while (el && !isPortalRoot(el)) {
    if (isScrollable(el)) {
      return el;
    }
    el = getParentElement(el);
  }
  return null;
}

const planeOrigin = new THREE.Vector3();
const planeNormal = new THREE.Vector3();

/**
 * The plane an object's content lies in, in world space, taken from the
 * object's own orientation, by its world matrix as it is. Written into
 * `target` and allocating nothing.
 *
 * @param {THREE.Object3D} space
 * @param {THREE.Plane} target
 * @returns {THREE.Plane}
 */
function worldPlaneOf(space, target) {
  planeOrigin.setFromMatrixPosition(space.matrixWorld);
  planeNormal.set(0, 0, 1).transformDirection(space.matrixWorld);
  return target.setFromNormalAndCoplanarPoint(planeNormal, planeOrigin);
}

/** What `sampleRay` casts with and into, shared by every caller. */
const sampler = new THREE.Raycaster();
const sampledPlane = new THREE.Plane();
const sampledLocal = new THREE.Vector3();

/**
 * A hand's ray, in world space, as it stands now: the sampler's own, so it
 * holds until the next call asks for another hand's. Allocates nothing.
 *
 * @param {THREE.XRTargetRaySpace} controller
 * @returns {THREE.Ray}
 */
export function controllerRay(controller) {
  sampler.setFromXRController(controller);
  return sampler.ray;
}

/**
 * Where a hand's ray crosses the plane an object lies in, as the object
 * stands now: in world space, and in the object's own px. The one sampler
 * for every gesture that follows the ray rather than what it hits, so that
 * it keeps up with a hand that has left the panel: a list being scrolled,
 * a press that may become a drag and drop and the ghost of one under way,
 * and a captured pointer's moves (see `pointerForwarding.js`). An object
 * that moves while it is held, a panel the scene lets a hand carry, is
 * sampled where it is that frame. Allocates nothing, since each of those
 * asks every frame.
 *
 * In a curved panel the plane is bent with the panel, and the point is the
 * flat one: where it would be in the room if the panel were not bent. So a
 * caller takes it into an object's px as it does a flat panel's. The bent
 * plane goes on past the panel's edges as a flat one does, up to a quarter
 * turn from the panel's middle.
 *
 * @param {THREE.XRTargetRaySpace} controller
 * @param {THREE.Object3D} space
 * @param {THREE.Vector3} world Written with the point in world space, on
 *   the flat panel.
 * @param {THREE.Vector2} [local] Written with the point in `space`'s px.
 * @returns {boolean} False, with nothing written, where the ray is
 *   parallel to the plane or points away from it, or meets the bent one
 *   nowhere within that quarter turn.
 */
export function sampleRay(controller, space, world, local) {
  const ray = controllerRay(controller);
  const curve = curveAbove(space);
  space.updateWorldMatrix(true, false);
  const met = curve
    ? curve.ray.set(ray).sample(space.matrixWorld, world)
    : ray.intersectPlane(worldPlaneOf(space, sampledPlane), world);
  if (!met) {
    return false;
  }
  if (local) {
    space.worldToLocal(sampledLocal.copy(world));
    local.set(sampledLocal.x, sampledLocal.y);
  }
  return true;
}

/**
 * One hand's hold on one list.
 *
 * @typedef {object} Drag
 * @property {HTMLElement} scroller
 * @property {THREE.Object3D} space The scroller's object, whose local space
 *   is the scroller's px.
 * @property {THREE.XRTargetRaySpace} controller
 * @property {THREE.Vector2} last Where the ray last crossed the list's
 *   plane, once `sampled`.
 * @property {boolean} sampled Whether the ray has crossed it since the
 *   press.
 * @property {number} travelled Distance since taking hold, which is what
 *   separates a drag from a press.
 * @property {THREE.Vector2} velocity Local px per frame, for the glide.
 * @property {boolean} released Whether this is now a glide rather than a hold.
 * @property {() => void} unlisten Stop hearing the controller (see `begin`).
 * @property {((controller: THREE.XRTargetRaySpace) => void) | undefined} onTaken
 *   See `ScrollDrags.begin`.
 */

/**
 * @typedef {object} ScrollDrags
 * @property {(controller: THREE.XRTargetRaySpace, element: HTMLElement, object: THREE.Object3D, onTaken?: (controller: THREE.XRTargetRaySpace) => void) => void} begin
 *   Take hold of the list under a press. `onTaken` is told once, on the
 *   frame the press travels past `DRAG_THRESHOLD` and becomes a scroll,
 *   which is when a browser cancels the pointer that pressed.
 * @property {(controller: THREE.XRTargetRaySpace) => void} forget A new
 *   press of the hand: let go of the list it holds or glides, and forget
 *   that its last press scrolled, so that `didScroll` speaks of this press
 *   alone. Every press of the trigger on the panel starts here, whatever it
 *   presses, a list or something draggable or nothing; `begin` does too.
 * @property {(controller: THREE.XRTargetRaySpace) => void} end The hand
 *   let go: a glide, if the list was moving fast enough, or nothing. Called
 *   from the controller's own release, which every drag hears (see
 *   `begin`).
 * @property {(controller: THREE.XRTargetRaySpace) => boolean} didScroll
 * @property {(controller: THREE.XRTargetRaySpace) => boolean} scrolling Whether
 *   the hand has hold of a list on this panel right now: pressing it, even
 *   before it has moved, or gliding it after letting go, until the glide
 *   retires.
 * @property {(controller: THREE.XRTargetRaySpace) => boolean} moves Whether
 *   the hand is moving a list on this panel right now: one it holds and has
 *   dragged past `DRAG_THRESHOLD`, or one still gliding after it let go.
 * @property {() => void} dispose Let go of every hand, for a panel taken
 *   down.
 */

/**
 * @param {(tick: () => void) => () => void} requestFrames
 * @param {Set<ScrollDrags>} [scene] The gestures of the scene this one is
 *   a panel of, which it joins, and leaves when disposed, so that
 *   `movesList` can ask all of them.
 * @returns {ScrollDrags}
 */
export function createScrollDrags(requestFrames, scene) {
  /** @type {Map<THREE.XRTargetRaySpace, Drag>} */
  const drags = new Map();

  /**
   * Let go of a hand's drag, and of the controller it was listening on.
   *
   * @param {THREE.XRTargetRaySpace} controller
   * @returns {void}
   */
  function drop(controller) {
    const drag = drags.get(controller);
    if (drag) {
      drags.delete(controller);
      drag.unlisten();
    }
  }

  /** @type {WeakSet<THREE.XRTargetRaySpace>} */
  const scrolled = new WeakSet();

  /** @type {(() => void) | null} */
  let stopFrames = null;

  const hit = new THREE.Vector3();
  const now = new THREE.Vector2();

  function tick() {
    // This loop is frame-driven, so it is in a position to notice whether the
    // document is keeping up with it — which decides whether the scrolls
    // below have to announce themselves.
    sampleRenderingUpdates();
    for (const [controller, drag] of drags) {
      if (!drag.scroller.isConnected) {
        // The page took the list down, held or gliding. Its listeners went
        // with it, so no release of the press will come by them: the hand
        // is let go of here, as drag and drop lets go of a session whose
        // panel has gone.
        drop(controller);
        continue;
      }
      if (drag.released) {
        drag.velocity.multiplyScalar(INERTIA_DECAY);
        if (drag.velocity.length() < INERTIA_CUTOFF) {
          drop(controller);
          continue;
        }
        scrollElementByHand(drag.scroller, drag.velocity.x, drag.velocity.y);
        continue;
      }
      if (!sampleRay(controller, drag.space, hit, now)) {
        continue;
      }
      if (!drag.sampled) {
        drag.last.copy(now);
        drag.sampled = true;
        continue;
      }
      const dx = now.x - drag.last.x;
      const dy = now.y - drag.last.y;
      drag.last.copy(now);
      drag.travelled += Math.hypot(dx, dy);
      if (drag.travelled < DRAG_THRESHOLD) {
        // Still inside the wobble of holding a controller still, so the press
        // is allowed to become a click.
        continue;
      }
      if (!scrolled.has(controller)) {
        scrolled.add(controller);
        drag.onTaken?.(controller);
      }
      // The content follows the hand, so the viewport goes the other way.
      drag.velocity.set(-dx, -dy);
      scrollElementByHand(drag.scroller, -dx, -dy);
    }
    if (drags.size === 0 && stopFrames) {
      stopFrames();
      stopFrames = null;
    }
  }

  function ensureFrames() {
    if (!stopFrames) {
      stopFrames = requestFrames(tick);
    }
  }

  /** @type {ScrollDrags} */
  const gesture = {
    forget(controller) {
      drop(controller);
      scrolled.delete(controller);
    },
    begin(controller, element, object, onTaken) {
      gesture.forget(controller);
      const scroller = findScroller(element);
      if (!scroller) {
        return;
      }
      // The gesture is measured in the scroller's space, so walk up one
      // parent object per element between the two. Under a box that step is
      // two objects. The first is the box's content group, which a scroll
      // translates. The second is the box's own object, whose frame is its
      // border box and does not move while its content slides. Under an SVG
      // `<g>`, which has no content group, the step is one object.
      /** @type {THREE.Object3D | null} */
      let space = object;
      for (
        let el = /** @type {HTMLElement | null} */ (element);
        el && el !== scroller;
        el = getParentElement(el)
      ) {
        space = space && getParentObject(space);
      }
      if (!space) {
        return;
      }
      // The release is the controller's own, heard here as drag and drop
      // hears it, and not through the pressed element: the page may take
      // the element down mid-drag, and its listeners with it, and a portal
      // taken down takes all of them. A controller lost, at the end of a
      // session, ends the drag without a glide, as drag and drop cancels.
      const onSelectEnd = () => gesture.end(controller);
      const onDisconnected = () => drop(controller);
      controller.addEventListener("selectend", onSelectEnd);
      controller.addEventListener("disconnected", onDisconnected);
      /** @type {Drag} */
      const drag = {
        scroller,
        space,
        controller,
        last: new THREE.Vector2(),
        sampled: false,
        travelled: 0,
        velocity: new THREE.Vector2(0, 0),
        released: false,
        onTaken,
        unlisten: () => {
          controller.removeEventListener("selectend", onSelectEnd);
          controller.removeEventListener("disconnected", onDisconnected);
        },
      };
      drag.sampled = sampleRay(controller, space, hit, drag.last);
      drags.set(controller, drag);
      ensureFrames();
    },
    end(controller) {
      const drag = drags.get(controller);
      if (!drag) {
        return;
      }
      if (!scrolled.has(controller) || drag.velocity.length() < INERTIA_CUTOFF) {
        drop(controller);
        return;
      }
      // Hand the speed it was let go at to the glide, which the same loop
      // carries and retires.
      drag.released = true;
    },
    didScroll(controller) {
      return scrolled.has(controller);
    },
    scrolling(controller) {
      return drags.has(controller);
    },
    moves(controller) {
      return drags.has(controller) && scrolled.has(controller);
    },
    dispose() {
      for (const controller of [...drags.keys()]) {
        drop(controller);
      }
      if (stopFrames) {
        stopFrames();
        stopFrames = null;
      }
      scene?.delete(gesture);
    },
  };
  scene?.add(gesture);
  return gesture;
}

/**
 * The panels' gestures of each scene, by the scene's interaction manager,
 * as drag and drop keeps its gesture.
 *
 * @type {WeakMap<object, Set<ScrollDrags>>}
 */
const perScene = new WeakMap();

/**
 * @param {WeakKey} ctx
 * @returns {Set<ScrollDrags>}
 */
function sceneOf(ctx) {
  const manager = InteractionContext.get(ctx);
  let scene = perScene.get(manager);
  if (!scene) {
    scene = new Set();
    perScene.set(manager, scene);
  }
  return scene;
}

/**
 * The scroll gesture a panel's elements share, so that a hand carries its
 * gesture state between them: a drag begins on a row and goes on being
 * that hand's drag wherever the ray travels next on the panel. The portal
 * makes one (`createPanelScrollDrags`) and sets it as it sets its batches
 * and its haptics, so there is one per panel by construction, and disposes
 * it as the panel is taken down. Only the panel's forwarder reads it (see
 * `createPanelForwarder`), so it has no default. One per panel, not per
 * scene, so that a list scrolled on one panel does not silence the arrival
 * pulses on another (drag and drop keeps its gesture per scene for that
 * reason; see `dragAndDrop`); `movesList` is what asks about the scene.
 */
export const ScrollDragsContext = createProperty(
  /**
   * @returns {ScrollDrags}
   */
  () => {
    throw new Error("ScrollDragsContext not set");
  },
);

/**
 * A panel's scroll gesture, in its scene, for `ScrollDragsContext`.
 *
 * @param {WeakKey} ctx
 * @returns {ScrollDrags}
 */
export function createPanelScrollDrags(ctx) {
  return createScrollDrags(createFrameRequester(ctx), sceneOf(ctx));
}

/**
 * Whether the hand is moving a list right now, on any panel of the scene:
 * holding one it has dragged past `DRAG_THRESHOLD`, or one still gliding
 * after it let go. Not a press resting on a list that has not moved yet,
 * which may still become a click. Where `scrolling` asks about one panel
 * and counts that pending press, this asks about the hand, of every
 * panel's gesture.
 *
 * @param {WeakKey} ctx
 * @param {THREE.XRTargetRaySpace} controller
 * @returns {boolean}
 */
export function movesList(ctx, controller) {
  for (const drags of sceneOf(ctx)) {
    if (drags.moves(controller)) {
      return true;
    }
  }
  return false;
}
