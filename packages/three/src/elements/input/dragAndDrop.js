import * as THREE from "three";
import { withComputation } from "justdom-signal";
import { getBoxDrawOrder, OVERLAY_RENDER_ORDER, toHitOrder } from "../../drawOrder.js";
import { InteractionContext, LEVEL } from "../../interactions.js";
import { initialDropEffect, PanelDataTransfer, resolveOperation } from "./dataTransfer.js";
import { createFrameRequester } from "../portal/frameRequester.js";
import { RendererContext } from "../../scene.js";
import { keyPanels } from "../../keys.js";
import {
  clipBoxContains,
  frameFor,
  getBorderBoxSize,
  getComputedStyleCached,
  getInteriorClipBox,
  getLayoutStyleCached,
  getLocalClipBox,
  getPanelFrame,
  getParentElement,
  getScrollOffset,
  hidesVisibility,
  isPortalRoot,
  isSvgRoot,
  isVisibilityHidden,
  measureClientRect,
  probePanelFrame,
} from "justdom-mirror";
import { placeAndScale } from "../place.js";
import { bendMaterial, curveAbove, flatPointOf, planeOf, stripGeometry } from "../curve.js";
import { controllerRay, DRAG_THRESHOLD, sampleRay } from "./scroll.js";
import { createRectMaterial, rectGeometry } from "../paint/sdfRect.js";
import { BOX_BUCKET_BIAS } from "../paint/boxBatch.js";
import { getBoxRenderOrder } from "../paint/paintLayers.js";
import { snapshotsFor } from "./ghostSnapshot.js";
import { getMountedGenerated } from "../pseudoElements.js";

/**
 * @import {DropEffect} from './dataTransfer.js';
 * @import {ClipBox, PanelFrame} from 'justdom-mirror';
 * @import {Curve} from '../curve.js';
 * @import {Generated} from '../pseudoElements.js';
 */

/**
 * HTML drag and drop, done with a controller ray.
 *
 * A page that lets its elements be dragged says so with `draggable="true"`
 * and listens for the events the browser sends while a mouse carries one:
 * `dragstart` on what is picked up, `dragenter`, `dragover` and `dragleave`
 * on whatever it is carried over, `drop` where it is let go and `dragend`
 * back on what was picked up. A panel mirroring that page sends the same
 * events, in the same order, with the same rules for which of them may be
 * cancelled and what cancelling one means. So a list the page sorts by
 * dragging is sorted by the same handlers in the scene, and nothing about
 * the page has to know it is being pointed at rather than moused.
 *
 * The gesture is the mouse's. The trigger closes on a draggable element,
 * and while the hand has moved less than the scroll gesture's threshold it
 * is still a press, which becomes a click if it is let go. Past the
 * threshold it is a drag: `dragstart`, and from then on, once a frame,
 * `drag` on the source and `dragover` on the element under the ray. The
 * trigger opening is the drop. A drag, like a mouse drag, sends no
 * `mouseup` and no `click`, and from the press on the elements the ray
 * crosses hear no `mousemove` and take no hover flag, as a page's `:hover`
 * holds still under a drag.
 *
 * What is under the ray is worked out by the panel the ray is on, in its
 * own px, and it can be any element at all: a column that takes drops is
 * not a ray target, and does not have to be one to hear `dragover`. The
 * panel the drag started on and the panel it ends on need not be the same.
 * The events carry `clientX` and `clientY`, the point under the ray mapped
 * back onto the page's own layout, which is what a list asks to decide
 * whether a row goes above or below the one it is over.
 */

/**
 * How far in front of the panel the ghost is drawn, in the panel's px.
 * Toward the viewer is negative z under the container's half turn. Close to
 * the panel, so that perspective does not move it off the row it outlines;
 * it is drawn over every layer the panel stacks by `depthTest` being off,
 * not by its distance.
 */
const GHOST_Z = -2;

/** How much of the scene a pictured ghost lets through, as a browser's does. */
const GHOST_OPACITY = 0.7;

/** Drawn after everything else in the scene, so the panel never covers it. */
const GHOST_RENDER_ORDER = OVERLAY_RENDER_ORDER;

/**
 * What a ray needs of a panel: its container object, its root element, its
 * own record of which object draws which element, which is also what says
 * what is under the ray (see `hitElement`), and where and at what scale the
 * page last laid the root element out (see `probePanel`).
 *
 * @typedef {object} Panel
 * @property {THREE.Object3D} object
 * @property {HTMLElement} element
 * @property {(node: Node) => THREE.Object3D | undefined} objectOf
 * @property {PanelFrame} frame The root element's frame, as last probed:
 *   its client corner and the scale the page draws it at; the corner is
 *   0,0 until one of the events `probePanel` names has read it.
 */

/**
 * The panels in the scene, by the object at the top of each, so that a ray
 * that lands anywhere in one can ask it what it landed on.
 *
 * @type {WeakMap<THREE.Object3D, Panel>}
 */
const panels = new WeakMap();

/**
 * Let a drag ask this panel what is under the ray and which object draws an
 * element, and a press where the ray is on the page. The portal registers
 * each panel it builds, and unregisters it when it goes.
 *
 * @param {THREE.Object3D} object The panel's container object.
 * @param {HTMLElement} element The panel's root element.
 * @param {(node: Node) => THREE.Object3D | undefined} objectOf
 * @returns {{ panel: Panel, unregister: () => void }} The record, as
 *   `getPanel` would find it, and what unregisters it.
 */
export function registerPanel(object, element, objectOf) {
  /** @type {Panel} */
  const panel = {
    object,
    element,
    objectOf,
    frame: getPanelFrame(element),
  };
  panels.set(object, panel);
  keyPanels.set(object, panel);
  return {
    panel,
    unregister: () => {
      panels.delete(object);
      keyPanels.delete(object);
    },
  };
}

/**
 * The container object of the panel an object is in, if it is in one.
 *
 * @param {THREE.Object3D | null} object
 * @returns {THREE.Object3D | null}
 */
function panelOf(object) {
  for (let node = object; node; node = node.parent) {
    if (panels.has(node)) {
      return node;
    }
  }
  return null;
}

/**
 * Whether the element asks to be dragged. Only `draggable="true"` counts.
 * Images and links are draggable on a page without saying so, but what a
 * browser drags out of them is a URL for another application, which a
 * headset has nowhere to put; counting them would only take scrolling away
 * from every list of links.
 *
 * `pointer-events: none` wins here as it does for `isClickable`: nothing
 * can pick up what cannot be pressed.
 *
 * @param {HTMLElement} element
 * @returns {boolean}
 */
export function isDragSource(element) {
  // The style is read first, and always, for its invalidation: it is what
  // tells a reactive reader that an attribute changed, `draggable` included.
  // The layout style tells it as well, and leaves out a change of the
  // element's own paint, which no answer here depends on.
  const style = getLayoutStyleCached(element);
  return (
    element.getAttribute("draggable") === "true" &&
    style.getPropertyValue("pointer-events") !== "none"
  );
}

/**
 * What a press on this element picks up: the element itself or its nearest
 * draggable ancestor within the panel, as on a page, where the label inside
 * a card drags the card.
 *
 * @param {HTMLElement} element
 * @returns {HTMLElement | null}
 */
export function findDragSource(element) {
  /** @type {HTMLElement | null} */
  let el = element;
  while (el) {
    if (isDragSource(el)) {
      return el;
    }
    if (isPortalRoot(el)) {
      return null;
    }
    el = getParentElement(el);
  }
  return null;
}

/** @type {THREE.Vector3} */
const scratch = new THREE.Vector3();

/** What the scan meets each element with, so a scan allocates nothing. */
const toLocal = new THREE.Matrix4();
const localRay = new THREE.Ray();
const met = new THREE.Vector3();
const inPanelMatrix = new THREE.Matrix4();
const boxPlane = new THREE.Plane();

/** The curve of the panel being scanned. @type {Curve | null} */
let scannedCurve = null;

/**
 * The scan's candidates, in the order it found them, as three parallel
 * lists kept between scans: an element, how far along the ray it was met,
 * and the order its box is drawn at. Emptied by length, so a scan that
 * finds no more candidates than one before it allocates nothing.
 *
 * @type {HTMLElement[]}
 */
const candidates = [];
/** @type {number[]} */
const distances = [];
/** @type {number[]} */
const orders = [];

/**
 * The order an element's box is drawn at, as the cast compares it for its
 * mesh (`getBoxDrawOrder`, then `toHitOrder`). An element whose box has
 * never drawn anything or been a ray target has no box mesh mounted; it
 * reads as a batched box would. One that has been keeps its mesh, hidden,
 * and is read from it.
 *
 * @param {HTMLElement} element
 * @returns {number}
 */
function boxOrder(element) {
  return toHitOrder(getBoxDrawOrder(element) ?? getBoxRenderOrder(element) + BOX_BUCKET_BIAS);
}

/**
 * Gather the candidates under a ray among `element` and what is inside it,
 * last child first and a child before its parent, the rules of _Two hit
 * tests, one order_ in `docs/freedom-paint-order.md`. An element is a
 * candidate where the ray meets its plane, in front of the ray's origin,
 * inside its border box and inside what its overflow-clipping ancestors
 * leave of it (`clipBoxContains`), unless `visibility` hides it or it says
 * `pointer-events: none`; its children are visited either way. An object
 * the mirror has culled, a row scrolled out of its list, is not visited and
 * nor is anything in it. What is inside an `<svg>` is shapes in the
 * picture's own coordinates, not boxes; the `<svg>` is the candidate, as
 * it is for a click.
 *
 * An element is a candidate too where the ray meets its `::before` or
 * `::after` (`gatherGenerated`), its `::after` found before its children
 * and its `::before` after them, as a page orders them among the children.
 *
 * @param {HTMLElement} element
 * @param {(node: Node) => THREE.Object3D | undefined} objectOf
 * @param {THREE.Ray} ray In world space.
 * @returns {void}
 */
function gather(element, objectOf, ray) {
  const object = objectOf(element);
  if (!object || !object.visible) {
    return;
  }
  const after = getMountedGenerated(element, "after");
  if (after) {
    gatherGenerated(after, object, ray);
  }
  if (!isSvgRoot(element)) {
    for (let child = element.lastElementChild; child; child = child.previousElementSibling) {
      gather(/** @type {HTMLElement} */ (child), objectOf, ray);
    }
  }
  const before = getMountedGenerated(element, "before");
  if (before) {
    gatherGenerated(before, object, ray);
  }
  if (
    isVisibilityHidden(element) ||
    getLayoutStyleCached(element).getPropertyValue("pointer-events") === "none"
  ) {
    return;
  }
  const size = getBorderBoxSize(element);
  const distance = meetBox(object, ray, 0, 0, size.width, size.height, getLocalClipBox(element));
  if (distance >= 0) {
    candidates.push(element);
    distances.push(distance);
    orders.push(boxOrder(element));
  }
}

/**
 * Gather an element's `::before` or `::after`, which a panel draws
 * (`getMountedGenerated`), as a candidate that names the element, as a
 * click on a page's `::before` icon is a click on the element. It is met
 * where its quad is drawn (`generatedContent.js`): in its element's frame,
 * scrolled, or, while it is an overlay, in its layer's object at the
 * quad's corner, and inside what clips the element's content
 * (`getInteriorClipBox`). Its own `visibility` and `pointer-events`
 * decide, which it inherits from the element unless a rule sets them, and
 * it is ordered by its quad as an element is by its box.
 *
 * @param {Generated} generated
 * @param {THREE.Object3D} object The element's.
 * @param {THREE.Ray} ray In world space.
 * @returns {void}
 */
function gatherGenerated(generated, object, ray) {
  const style = generated.style();
  if (hidesVisibility(style.visibility) || style.getPropertyValue("pointer-events") === "none") {
    return;
  }
  const { element, layerObject } = generated;
  const quad = generated.quad();
  const scroll = getScrollOffset(element);
  const x = quad.x - scroll.left;
  const y = quad.y - scroll.top;
  const clip = getInteriorClipBox(element);
  const distance = layerObject
    ? meetBox(layerObject, ray, 0, 0, quad.width, quad.height, clip, x, y)
    : meetBox(object, ray, x, y, quad.width, quad.height, clip);
  if (distance >= 0) {
    candidates.push(element);
    distances.push(distance);
    orders.push(
      toHitOrder(getBoxDrawOrder(generated) ?? getBoxRenderOrder(generated) + BOX_BUCKET_BIAS),
    );
  }
}

/**
 * How far along a ray it meets a box in an object's plane, or -1 where it
 * misses. On a curved panel, where it meets the box as it is bent, by the
 * hit index's rules (`BentRay`): the first crossing of the plane that is
 * inside the box. The object's frame is a border box's: top-left origin, y
 * down, met at z = 0. The box is `width` by `height` at `left`, `top`, and a
 * point counts only inside `clip`, which is in a frame `clipX`, `clipY`
 * up and to the left of the object's.
 *
 * @param {THREE.Object3D} object
 * @param {THREE.Ray} ray In world space.
 * @param {number} left
 * @param {number} top
 * @param {number} width
 * @param {number} height
 * @param {ClipBox} clip
 * @param {number} [clipX]
 * @param {number} [clipY]
 * @returns {number}
 */
function meetBox(object, ray, left, top, width, height, clip, clipX = 0, clipY = 0) {
  toLocal.copy(object.matrixWorld).invert();
  if (!scannedCurve) {
    return meetFlatBox(ray, left, top, width, height, clip, clipX, clipY)
      ? met.applyMatrix4(object.matrixWorld).distanceTo(ray.origin)
      : -1;
  }
  const { ray: bent, uniforms } = scannedCurve;
  const { value: toPanel } = uniforms.uCurveFromWorld;
  if (!planeOf(inPanelMatrix.multiplyMatrices(toPanel, object.matrixWorld), boxPlane)) {
    return -1;
  }
  for (let at = bent.crossing(boxPlane, 0); at; at = bent.crossing(boxPlane, at)) {
    if (meetFlatBox(bent.crossed.world, left, top, width, height, clip, clipX, clipY)) {
      scannedCurve.bend(met.applyMatrix4(inPanelMatrix));
      return met.applyMatrix4(uniforms.uCurveToWorld.value).distanceTo(ray.origin);
    }
  }
  return -1;
}

/**
 * Whether a ray meets a box in the plane of the frame `toLocal` leads to,
 * and where, into `met`, in that frame. The rest is as `meetBox` has it.
 *
 * @param {THREE.Ray} ray In world space.
 * @param {number} left
 * @param {number} top
 * @param {number} width
 * @param {number} height
 * @param {ClipBox} clip
 * @param {number} clipX
 * @param {number} clipY
 * @returns {boolean}
 */
function meetFlatBox(ray, left, top, width, height, clip, clipX, clipY) {
  localRay.copy(ray).applyMatrix4(toLocal);
  const along = -localRay.origin.z / localRay.direction.z;
  // Parallel to the plane, or meeting it behind the origin.
  if (!(along >= 0) || !Number.isFinite(along)) {
    return false;
  }
  localRay.at(along, met);
  if (
    met.x < left ||
    met.y < top ||
    met.x > left + width ||
    met.y > top + height ||
    !clipBoxContains(clip, met.x + clipX, met.y + clipY)
  ) {
    return false;
  }
  met.z = 0;
  return true;
}

/**
 * The element of a panel under a ray, the panel's own among them: the
 * cast's rule (`onTop` in `interactions.js`) read per element. The nearest
 * candidate wins, unless candidates within `LEVEL` of it are drawn after
 * it, and then the last drawn of those; of two at one order, the first
 * found, which is the later in tree order, as on a page.
 *
 * The scan visits every element in the panel, since a child can overflow
 * its parent. So it is asked once a frame only while a drag is under way,
 * or while a thumbstick turns the wheel with the ray on a panel's
 * background or a list's gaps, where no control names the element; and
 * once for a press, in development.
 *
 * @param {Panel} panel
 * @param {THREE.Ray} ray In world space.
 * @returns {HTMLElement | null}
 */
export function hitElement({ object, element, objectOf }, ray) {
  candidates.length = 0;
  distances.length = 0;
  orders.length = 0;
  scannedCurve = curveAbove(object);
  scannedCurve?.ray.set(ray).reach();
  gather(element, objectOf, ray);
  scannedCurve = null;
  let nearest = Infinity;
  for (let i = 0; i < distances.length; i++) {
    nearest = Math.min(nearest, distances[i]);
  }
  /** @type {HTMLElement | null} */
  let hit = null;
  let order = -Infinity;
  for (let i = 0; i < candidates.length; i++) {
    if (distances[i] - nearest <= LEVEL && (hit === null || orders[i] > order)) {
      hit = candidates[i];
      order = orders[i];
    }
  }
  candidates.length = 0;
  return hit;
}

/**
 * Where a point on a panel is on the page, in client coordinates: the point
 * taken into the frame of the element at the panel's top, its border box
 * with the origin at the top left and y down, scaled as the page scales
 * that element, and moved by where the page lays it out. The panel draws
 * what is inside the element where the page lays it out, scrolls included
 * and the transforms of what is inside, so the point is where a mouse over
 * the same spot on the page would be. A scale on the root element or above
 * it is in the mapping, as it is divided out of every rect the panel is
 * measured from (see justdom-mirror's `panelFrame.js`); a rotation, a skew,
 * a flip or a perspective is not, and the root warns about it, so on a root
 * the page turns the point is where the page would have it with the root
 * unturned.
 *
 * It is what the mouse events a ray sends carry as `clientX` and `clientY`
 * (see `pressInit` and the others below), so that a page which works out
 * what was pressed from where it was pressed, a board drawn as one `<svg>`
 * path or a canvas, reads the place the ray met; and what a drag's events
 * carry. One matrix, a corner of the root element's client rect and a
 * scale, whatever the panel holds. The corner and the scale are the ones
 * last read by `probePanel`, so a caller asking for a point that has to be
 * exact probes first.
 *
 * The point is in the page's layout, so it is right for arithmetic against
 * the page's own rects, which is what a page that hit-tests by position
 * does. It is on screen only where the page shows the panel's element. A
 * panel built from a tree lives in a container the portal parks off
 * screen, so its points are off the viewport, and `elementFromPoint` finds
 * nothing at them.
 *
 * @param {Panel} panel As `getPanel` finds it.
 * @param {THREE.Vector3} point In world space, on the flat panel
 *   (`flatPointOf`).
 * @param {THREE.Vector2} client Written with the point.
 * @returns {void}
 */
function clientPointOf(panel, point, client) {
  panel.object.worldToLocal(scratch.copy(point));
  clientPointAt(panel, scratch.x, scratch.y, client);
}

/**
 * Read where the page lays the panel's root element out, and at what scale,
 * for the points taken from then on. A client rect is a layout read, and a
 * forced one whenever the page has touched the DOM since the last, so it is
 * not taken for every point: a ray moving over a panel sends a point every
 * frame, and reads the corner it was last given. The events that are one
 * each probe first, and are exact however the page has moved since: a
 * press, its release and its click, a press on a scrolling list, the ray's
 * arrival on a control by the rule the hover pulse follows (see `arrived`
 * in `createPanelForwarder`), a drag's start, its arrival on another panel,
 * and its drop. A move, and a drag's other frames, are as exact as the
 * last of them, so a hover starts exact and drifts only by what the page
 * moves while the ray stays.
 *
 * @param {Panel} panel
 * @returns {void}
 */
export function probePanel(panel) {
  probePanelFrame(panel.element);
}

/**
 * `clientPointOf` for a point already in the panel's own px.
 *
 * @param {Panel} panel
 * @param {number} x
 * @param {number} y
 * @param {THREE.Vector2} client
 * @returns {void}
 */
export function clientPointAt(panel, x, y, client) {
  const { frame } = panel;
  client.set(frame.left + x * frame.sx, frame.top + y * frame.sy);
}

/**
 * The panel an object is in, if it is in one.
 *
 * @param {THREE.Object3D | null} object
 * @returns {Panel | null}
 */
export function getPanel(object) {
  const panel = panelOf(object);
  return panel ? (panels.get(panel) ?? null) : null;
}

/**
 * `getPanel` for an object whose panel is asked for on every event: the
 * panel an object is in does not change over its life, so it is found
 * once, on the first ask rather than up front, since the portal registers
 * the panel after the object is built.
 *
 * @param {THREE.Object3D} object
 * @returns {() => Panel | null}
 */
export function lazyPanel(object) {
  /** @type {Panel | null} */
  let panel = null;
  return () => (panel ??= getPanel(object));
}

/** Scratch for where a ray event is on the page. */
const client = new THREE.Vector2();

/**
 * The init every mouse event a ray sends is made from, written in place for
 * each, and the pointer event a browser sends ahead of it. `MouseEvent` and
 * `PointerEvent` copy what they are given, so one object serves them all,
 * and a ray resting on a button, sending `pointermove` and `mousemove`
 * every frame, allocates nothing for it.
 *
 * A ray's pointer events say it is a mouse, which is what the mouse events
 * after them say too, and each hand is a pointer of its own, its
 * `pointerId` and the `buttons` it holds written in for each event by the
 * panel's forwarder (see `sendPointerAndMouse` in `pointerHands.js`);
 * each init below says none, for an event sent on no hand's behalf.
 *
 * @type {PointerEventInit}
 */
const init = {
  bubbles: false,
  cancelable: false,
  button: 0,
  buttons: 0,
  relatedTarget: null,
  clientX: 0,
  clientY: 0,
  screenX: 0,
  screenY: 0,
  pointerId: 0,
  pointerType: "mouse",
  isPrimary: true,
};

/**
 * Write where on the page a ray event happened into `init`: the point the
 * ray met, in client coordinates, as `clientX` and `clientY`, and as
 * `screenX` and `screenY` too, since a panel has no screen of its own. A
 * page that finds what was pressed from where it was pressed, rather than
 * from the event's target, reads them.
 *
 * Only a point on the element's own panel is anywhere on its page. An
 * event whose ray is off it, onto nothing, onto another panel or onto the
 * scene, leaves them at 0, as they are on any event a script dispatches,
 * for its sender to place. An uncaptured release off its panel stays
 * there, nowhere. The crossings that take a pointer out of a panel its
 * ray has left say where the page last heard the pointer was instead
 * (`Hand.x` in `pointerHands.js`), and so do the crossings that take
 * it onto nothing on a panel another panel brings up to date (its
 * `bringUp`), as a browser's mouse leaving the window says where it left.
 * Not where the ray crosses the panel's plane, as a captured move is
 * placed: a ray that has left a panel may cross its plane nowhere, turned
 * away from it, or so far off it that the point is metres past the page's
 * edge, while the last point heard is always on the page and is the one
 * every other event that no ray places already says.
 *
 * The point is in the page's layout, which is on screen only for a panel
 * mirroring an element the page shows; `clientPointOf` says what that
 * means for a panel built from a tree.
 *
 * @param {Panel | null} panel The panel the element is in, if it is in
 *   one; an object mounted under a test without a portal is in none.
 * @param {{ intersection?: THREE.Intersection }} e
 * @param {boolean} on Whether the ray is on the panel, which the events
 *   sent from what the ray met say by construction, and a release has to
 *   be asked.
 * @returns {void}
 */
function writePoint(panel, e, on) {
  if (e.intersection && panel && on) {
    clientPointOf(panel, flatPointOf(e.intersection), client);
    writeClient(init, client.x, client.y);
  } else {
    writeClient(init, 0, 0);
  }
}

/**
 * Write a point on the page into an event's init, as `clientX` and
 * `clientY`, and as `screenX` and `screenY` too, since a panel has no
 * screen of its own.
 *
 * @param {MouseEventInit} target
 * @param {number} x
 * @param {number} y
 * @returns {void}
 */
export function writeClient(target, x, y) {
  target.clientX = x;
  target.clientY = y;
  target.screenX = x;
  target.screenY = y;
}

/**
 * Write the fields of a move into `init`, every one but its point.
 *
 * @returns {void}
 */
function writeMove() {
  init.bubbles = true;
  init.cancelable = false;
  init.button = 0;
  init.buttons = 0;
  init.relatedTarget = null;
}

/**
 * The init for the `mousedown` or `click` sent for a press on an element,
 * for the `contextmenu` the grip sends, or for the `click` a press on a
 * background sends, the panel's, an overlay's or a scrolling list's own.
 * One event each, so the panel is probed first and the point is taken
 * against where the page lays it out now. Valid until the next call: the
 * event is to be made from it at once.
 *
 * @param {Panel | null} panel The panel the element is in, as `getPanel`
 *   finds it.
 * @param {{ intersection?: THREE.Intersection }} e The `selectstart`,
 *   `select` or `squeeze`, whose intersection is on the element.
 * @param {boolean} cancelable
 * @param {number} [button] The mouse button the event says was pressed: the
 *   main one unless said otherwise, the secondary one (2) for the grip.
 * @returns {PointerEventInit}
 */
export function pressInit(panel, e, cancelable, button = 0) {
  init.bubbles = true;
  init.cancelable = cancelable;
  init.button = button;
  init.buttons = 0;
  init.relatedTarget = null;
  if (panel) {
    probePanel(panel);
  }
  writePoint(panel, e, true);
  return init;
}

/**
 * Whether a ray event's ray is on a panel: what a release, which may come
 * with the ray anywhere, has to be asked before it has a point on the page
 * (see `releaseInit`).
 *
 * @param {Panel | null} panel
 * @param {{ intersection?: THREE.Intersection }} e
 * @returns {boolean}
 */
export function isOnPanel(panel, e) {
  return panel !== null && !!e.intersection && getPanel(e.intersection.object) === panel;
}

/**
 * The init for the `mouseup` sent for a press's release. One event, probed
 * like a press; but the ray may have wandered since the press, and only a
 * release on the element's own panel has a point on its page. A captured
 * hand's release takes its point from `placeCapturedRelease` in
 * `pointerHands.js` instead: the captor's panel, as its moves do, or
 * where the pointer last was.
 *
 * @param {Panel | null} panel
 * @param {{ intersection?: THREE.Intersection }} e The `selectend`.
 * @returns {PointerEventInit}
 */
export function releaseInit(panel, e) {
  init.bubbles = true;
  init.cancelable = false;
  init.button = 0;
  init.buttons = 0;
  init.relatedTarget = null;
  const on = isOnPanel(panel, e);
  if (panel && on) {
    probePanel(panel);
  }
  writePoint(panel, e, on);
  return init;
}

/**
 * The init for the `mousemove` sent for a ray moving over an element: one
 * a frame, so the point is taken against where the panel was last probed,
 * and reads no layout. Sent once per move, from the innermost element the
 * ray is over, and it bubbles from there, as a mouse's does. Valid until
 * the next call.
 *
 * @param {Panel | null} panel
 * @param {{ intersection?: THREE.Intersection }} e The `pointermove`.
 * @returns {PointerEventInit}
 */
export function moveInit(panel, e) {
  writeMove();
  writePoint(panel, e, true);
  return init;
}

/**
 * The init for the `pointermove` and `mousemove` a captured pointer sends
 * from where the ray crosses its captor's panel's plane, wherever the ray
 * is (see `sampleRay` in `scroll.js`): at a point in the panel's own px,
 * mapped onto the page as any point on the panel is. One a frame, so
 * against the corner last probed, as `moveInit` is. Valid until the next
 * call.
 *
 * @param {Panel} panel
 * @param {number} x
 * @param {number} y
 * @returns {PointerEventInit}
 */
export function planeInit(panel, x, y) {
  writeMove();
  clientPointAt(panel, x, y, client);
  writeClient(init, client.x, client.y);
  return init;
}

/**
 * The translucent card that follows the ray while a drag is under way, the
 * size of the element it shows, the source or its drag image, drawn in the
 * plane of the panel the ray is on (see `placeGhost`). With a snapshot it is
 * a picture of the element, as a browser's drag image is (see
 * `ghostSnapshot.js`); without one, where there is no renderer to take it
 * with or the panel does not draw the element, it is the element's outline,
 * one quad in the material every box already uses.
 *
 * It is on one panel after another, and is bent by the curve of the one it
 * is on, so it has a material for each curve. They are kept until the drag
 * ends, since a program whose last material is disposed is linked again
 * when the ghost comes back.
 *
 * @typedef {object} Ghost
 * @property {THREE.Mesh} mesh A unit quad, or a strip on a curved panel.
 * @property {(curve: Curve | null) => void} bend Draw it bent, or flat.
 * @property {() => void} dispose Take it down.
 */

/**
 * @param {Element} shown
 * @param {number} width
 * @param {number} height
 * @param {THREE.WebGLRenderTarget | null} snapshot
 * @returns {Ghost} Flat, until it is told otherwise.
 */
export function createGhost(shown, width, height, snapshot) {
  /** @type {Map<Curve | null, THREE.Material>} */
  const materials = new Map();
  /** @param {Curve | null} curve */
  const materialFor = (curve) => {
    let material = materials.get(curve);
    if (!material) {
      material = snapshot ? picturedGhost(snapshot) : outlineGhost(shown, width, height);
      if (curve) {
        bendMaterial(material, curve);
      }
      materials.set(curve, material);
    }
    return material;
  };
  const mesh = new THREE.Mesh(rectGeometry, materialFor(null));
  mesh.name = "drag-ghost";
  mesh.renderOrder = GHOST_RENDER_ORDER;
  // Never a ray target: it sits on the ray by construction, and would
  // otherwise be what every drag is over.
  mesh.raycast = () => {};
  return {
    mesh,
    bend(curve) {
      mesh.material = materialFor(curve);
      mesh.geometry = curve ? stripGeometry : rectGeometry;
      // A curved panel's meshes have the bounds of the flat one.
      mesh.frustumCulled = !curve;
    },
    dispose() {
      mesh.removeFromParent();
      for (const material of materials.values()) {
        material.dispose();
      }
    },
  };
}

/**
 * @param {THREE.WebGLRenderTarget} snapshot
 * @returns {THREE.Material}
 */
function picturedGhost(snapshot) {
  return new THREE.MeshBasicMaterial({
    map: snapshot.texture,
    // What the panel blends into a transparent target is premultiplied, so
    // it is composited once, as it is, with the opacity scaling colour and
    // alpha alike: the colour is the opacity as a grey.
    color: new THREE.Color(GHOST_OPACITY, GHOST_OPACITY, GHOST_OPACITY),
    opacity: GHOST_OPACITY,
    transparent: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    // The panel's shaders are not tone-mapped, so its picture must not be.
    toneMapped: false,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/**
 * @param {Element} shown
 * @param {number} width
 * @param {number} height
 * @returns {THREE.Material}
 */
function outlineGhost(shown, width, height) {
  const material = createRectMaterial();
  material.depthTest = false;
  material.depthWrite = false;
  const radius = Number.parseFloat(getComputedStyleCached(shown).borderTopLeftRadius) || 0;
  const { uSize, uRadii, uBorder, uFillColor, uBorderColor } = material.uniforms;
  uSize.value.set(width, height);
  uRadii.value.set(radius, radius, radius, radius);
  uBorder.value.set(2, 2, 2, 2);
  uFillColor.value.set(1, 1, 1, 0.35);
  uBorderColor.value.set(0, 0, 0, 0.6);
  return material;
}

/**
 * One hand's hold on one draggable element, from the press to the drop.
 *
 * @typedef {object} Session
 * @property {THREE.XRTargetRaySpace} controller
 * @property {HTMLElement} source
 * @property {THREE.Object3D} panel The container object of the source's
 *   panel, whose plane a press is measured in until it becomes a drag.
 * @property {THREE.Object3D} ghostPanel The panel the ghost is drawn in:
 *   the last one the ray was on, and the source's until it has been on
 *   another or when that one is taken down.
 * @property {THREE.Vector2} start Where the press was, in the panel's px.
 * @property {THREE.Vector2} grab Where the press was, in the source's px.
 * @property {THREE.Vector2} client The last point under the ray, in the
 *   page's client coordinates: `lastPoint` as last mapped.
 * @property {THREE.Object3D} lastPanel The panel the ray was last on, the
 *   source's until it has been on another: where `lastPoint` is.
 * @property {THREE.Vector2} lastPoint The last point under the ray, in
 *   `lastPanel`'s px, which the drop maps again once the page has been
 *   asked where that panel is.
 * @property {PanelDataTransfer | null} dataTransfer Null until the press
 *   has become a drag.
 * @property {Ghost | null} ghost
 * @property {THREE.WebGLRenderTarget | null} snapshot The picture the ghost
 *   carries, until the drag ends.
 * @property {THREE.Vector2} hold Where the ghost is held, in its own px.
 * @property {Element | null} immediate The element under the ray.
 * @property {Element | null} current The element the drag is over, which
 *   hears `dragover` and `drop`.
 * @property {DropEffect} operation
 * @property {() => void} unlisten
 * @property {((controller: THREE.XRTargetRaySpace) => void) | undefined} onTaken
 *   See `DragAndDrop.begin`.
 * @property {((controller: THREE.XRTargetRaySpace, x: number, y: number) => void) | undefined} onPoint
 *   See `DragAndDrop.begin`.
 */

/**
 * @typedef {object} DragAndDrop
 * @property {(controller: THREE.XRTargetRaySpace) => void} forget A new
 *   press of the hand: finish whatever its last press still holds, and
 *   forget that it dragged, so that `didDrag` speaks of this press alone.
 *   Every press of the trigger on a panel starts here, whatever it presses,
 *   something draggable or a list or nothing; `begin` does too.
 * @property {(controller: THREE.XRTargetRaySpace, element: HTMLElement, object: THREE.Object3D, allowed: boolean, onTaken?: (controller: THREE.XRTargetRaySpace) => void, onPoint?: (controller: THREE.XRTargetRaySpace, x: number, y: number) => void) => boolean} begin
 *   Take a press that may become a drag and drop. Taken, and true, when
 *   the page allowed it, which is `false` when it cancelled the press's
 *   `mousedown`, and there is something draggable at or above the element;
 *   the press then belongs to it until the controller's own `selectend`.
 *   `onTaken` is told once, right after a `dragstart` the page let through,
 *   which is when a browser cancels the pointer that pressed. `onPoint` is
 *   told the point of every drag event the press sends, `dragstart` to
 *   `dragend`, in client coordinates, as it goes out, since the page hears
 *   the pointer go on from the press through them (see `Hand.x` in
 *   `pointerHands.js`).
 * @property {(controller: THREE.XRTargetRaySpace) => boolean} holding
 *   Whether the hand is holding something draggable: carrying it, or
 *   pressing it and not yet far enough from where it started for that to
 *   be a drag. The elements a ray crosses meanwhile are not hovered; the
 *   frame the press becomes a drag is one the ray has already moved in.
 * @property {(controller: THREE.XRTargetRaySpace) => boolean} didDrag
 *   Whether the hand's last press became a drag, which is what keeps the
 *   release from being a `mouseup` and a `click` as well.
 * @property {(controller: THREE.XRTargetRaySpace) => boolean} carrying
 *   Whether the hand is carrying something right now: its press became a
 *   drag, with a `dragstart` the page let through, and has not dropped.
 *   Not a press still short of being a drag, which `holding` counts.
 */

/**
 * @param {(tick: () => void) => () => void} requestFrames
 * @param {(controller: THREE.XRTargetRaySpace) => THREE.Intersection | undefined} readHit
 *   Where the controller's ray lands this frame.
 * @param {import('./ghostSnapshot.js').Snapshots} snapshots Pictures of
 *   what is dragged, for the ghost.
 * @returns {DragAndDrop}
 */
export function createDragAndDrop(requestFrames, readHit, snapshots) {
  /** @type {Map<THREE.XRTargetRaySpace, Session>} */
  const sessions = new Map();

  /** @type {WeakSet<THREE.XRTargetRaySpace>} */
  const dragged = new WeakSet();

  /** @type {(() => void) | null} */
  let stopFrames = null;

  const onPlane = new THREE.Vector3();
  const inPanel = new THREE.Vector2();

  /**
   * Where the hand's ray crosses the source panel's plane, in world space in
   * `onPlane` and in the panel's px in `inPanel`; false when it points away
   * from it. Where the panel is now, not where it was at the press: a panel
   * the scene lets a hand carry can move while it is pressed.
   *
   * @param {Session} session
   * @returns {boolean}
   */
  function sample(session) {
    return sampleRay(session.controller, session.panel, onPlane, inPanel);
  }

  /**
   * Send a drag event, with the drag's data store in the mode the event
   * allows and its `dropEffect` as the event starts with it.
   *
   * @param {Session} session
   * @param {string} type
   * @param {Element} target
   * @param {object} init
   * @param {boolean} init.cancelable
   * @param {"readwrite" | "protected" | "readonly"} [init.mode]
   * @param {DropEffect} [init.dropEffect]
   * @param {Element | null} [init.relatedTarget]
   * @returns {boolean} Whether a listener cancelled it.
   */
  function fire(
    session,
    type,
    target,
    { cancelable, mode = "protected", dropEffect = "none", relatedTarget = null },
  ) {
    const dataTransfer = /** @type {PanelDataTransfer} */ (session.dataTransfer);
    dataTransfer.setMode(mode);
    dataTransfer.dropEffect = dropEffect;
    const event = new DragEvent(type, {
      bubbles: true,
      cancelable,
      composed: true,
      clientX: session.client.x,
      clientY: session.client.y,
      screenX: session.client.x,
      screenY: session.client.y,
      relatedTarget,
    });
    // A browser's own `dataTransfer` cannot carry an effect; see
    // `PanelDataTransfer`. The event is the browser's, the store is ours.
    Object.defineProperty(event, "dataTransfer", { value: dataTransfer });
    session.onPoint?.(session.controller, session.client.x, session.client.y);
    const proceed = target.dispatchEvent(event);
    dataTransfer.setMode("protected");
    return !proceed;
  }

  /**
   * The press has travelled far enough to be a drag: ask the page whether
   * it is one, and put the ghost up if it is.
   *
   * @param {Session} session
   * @returns {boolean} Whether the drag is on.
   */
  function start(session) {
    const { source, grab } = session;
    // Still up: `tick` finishes a session whose panel has gone before it
    // gets here.
    const panel = /** @type {Panel} */ (panels.get(session.panel));
    probePanel(panel);
    session.lastPoint.copy(session.start);
    clientPointAt(panel, session.start.x, session.start.y, session.client);
    const dataTransfer = new PanelDataTransfer();
    session.dataTransfer = dataTransfer;
    if (fire(session, "dragstart", source, { cancelable: true, mode: "readwrite" })) {
      // The page said no. What follows is an ordinary press, as it is under
      // a mouse whose `dragstart` was cancelled.
      return false;
    }
    dragged.add(session.controller);
    // What the ghost shows: what `setDragImage` named, at its size, or the
    // source. An image with no size, a detached `<img>`, is no image.
    const image = dataTransfer.getDragImage();
    const imageRect = image && measureClientRect(image.element, frameFor(image.element));
    /** @type {Element} */
    let shown = source;
    let width = 0;
    let height = 0;
    if (image && imageRect && imageRect.width > 0 && imageRect.height > 0) {
      shown = image.element;
      width = imageRect.width;
      height = imageRect.height;
      session.hold.set(image.x, image.y);
    } else {
      ({ width, height } = getBorderBoxSize(source));
      session.hold.copy(grab);
    }
    // A picture of it as the panel draws it now, through the object the
    // panel has for it now: the page may have re-rendered it since the
    // press, and the mirror taken down the object it had then. Only of an
    // element the panel draws; one in another panel, culled or hidden would
    // be a picture of nothing, and is the outline instead.
    const object = panel.objectOf(shown);
    session.snapshot =
      object?.visible && !isVisibilityHidden(/** @type {HTMLElement} */ (shown))
        ? snapshots.take(session.panel, object, { x: 0, y: 0, width, height })
        : null;
    const ghost = createGhost(shown, width, height, session.snapshot);
    placeAndScale(ghost.mesh, 0, 0, GHOST_Z, Math.max(width, 1e-6), Math.max(height, 1e-6), 1);
    session.panel.add(ghost.mesh);
    ghost.bend(curveAbove(session.panel));
    session.ghost = ghost;
    return true;
  }

  /**
   * One frame of a drag. It sends `drag` to the source and moves the target
   * to whatever is under the ray, in the order of the specification's
   * processing model: `dragenter` on the new target, `dragleave` on the old
   * one, `dragover` on the new one. The target is the element under the ray
   * whether or not it cancelled its `dragenter`, as in browsers. Cancelling
   * `dragover` is what says it takes the drop.
   *
   * @param {Session} session
   * @param {THREE.Intersection | undefined} hit Where the ray lands this
   *   frame.
   * @param {THREE.Object3D | null} panel The panel `hit` is in, if any.
   * @returns {void}
   */
  function step(session, hit, panel) {
    const dataTransfer = /** @type {PanelDataTransfer} */ (session.dataTransfer);
    /** @type {HTMLElement | null} */
    let under = null;
    if (hit && panel) {
      const registered = /** @type {Panel} */ (panels.get(panel));
      under = hitElement(registered, controllerRay(session.controller));
      if (panel !== session.lastPanel) {
        // Arriving on a panel probes it, as a ray arriving on an element
        // does (see `pointerForwarding.js`): this panel's own ray targets
        // may have had no arrival, since a column that takes drops is
        // rarely one, and the first frame on it would otherwise take a
        // corner nothing has read.
        probePanel(registered);
        session.lastPanel = panel;
      }
      panel.worldToLocal(scratch.copy(flatPointOf(hit)));
      session.lastPoint.set(scratch.x, scratch.y);
      // Once a frame, as a move is, so against the corner last probed.
      clientPointAt(registered, scratch.x, scratch.y, session.client);
    }
    if (fire(session, "drag", session.source, { cancelable: true })) {
      session.operation = "none";
      return;
    }
    if (under !== session.immediate) {
      session.immediate = under;
      const previous = session.current;
      if (under) {
        fire(session, "dragenter", under, {
          cancelable: true,
          dropEffect: initialDropEffect(dataTransfer.effectAllowed),
          relatedTarget: previous,
        });
      }
      session.current = under;
      if (previous && previous !== under) {
        fire(session, "dragleave", previous, { cancelable: false, relatedTarget: under });
      }
    }
    const current = session.current;
    if (!current) {
      session.operation = "none";
      return;
    }
    const accepted = fire(session, "dragover", current, {
      cancelable: true,
      dropEffect: initialDropEffect(dataTransfer.effectAllowed),
    });
    session.operation = accepted
      ? resolveOperation(dataTransfer.effectAllowed, dataTransfer.dropEffect)
      : "none";
  }

  /**
   * Let go: `drop` where the drag is over if the last `dragover` there took
   * it, `dragleave` there if not, and `dragend` on the source either way.
   *
   * @param {Session} session
   * @returns {void}
   */
  function finish(session) {
    sessions.delete(session.controller);
    if (!panels.has(session.panel)) {
      // The panel it came from was taken down, a portal disconnected or a
      // session ended, and the release it is waiting for may never come. A
      // browser cancels a drag it can no longer finish, and so does this.
      session.operation = "none";
    }
    session.unlisten();
    const { dataTransfer, current, ghost } = session;
    ghost?.dispose();
    session.snapshot?.dispose();
    session.snapshot = null;
    if (!dataTransfer) {
      return;
    }
    // The release is one event, as the start was: the panel the ray was
    // last on is asked where the page lays it out now, so that `drop` and
    // `dragend` carry an exact point, whatever the page has moved since the
    // last frame. Not when that panel has been taken down since; the last
    // frame's point then stands.
    const last = panels.get(session.lastPanel);
    if (last) {
      probePanel(last);
      clientPointAt(last, session.lastPoint.x, session.lastPoint.y, session.client);
    }
    if (current && session.operation !== "none") {
      const taken = fire(session, "drop", current, {
        cancelable: true,
        mode: "readonly",
        dropEffect: session.operation,
      });
      session.operation = taken
        ? resolveOperation(dataTransfer.effectAllowed, dataTransfer.dropEffect)
        : "none";
    } else {
      session.operation = "none";
      if (current) {
        fire(session, "dragleave", current, { cancelable: false });
      }
    }
    fire(session, "dragend", session.source, {
      cancelable: false,
      dropEffect: session.operation,
    });
  }

  /**
   * Put the ghost under the ray, in the panel the ray is on, so that it is
   * under the ray on whatever panel the drag is over, however that one is
   * turned. There it is where the ray landed, the point the drag's target
   * is found at too. Where the ray is on no panel, between the controls of
   * a panel that stops no rays or past a panel's edge, the ghost stays in
   * the last panel the ray was on, the source's until it has been on
   * another or once that one is taken down, where the ray crosses that
   * panel's plane. Hidden when the ray
   * points away from it.
   *
   * @param {Session} session
   * @param {THREE.Intersection | undefined} hit
   * @param {THREE.Object3D | null} panel The panel `hit` is in, if any.
   * @returns {void}
   */
  function placeGhost(session, hit, panel) {
    const { mesh: ghost, bend } = /** @type {Ghost} */ (session.ghost);
    if (panel) {
      session.ghostPanel = panel;
    } else if (!panels.has(session.ghostPanel)) {
      // That panel was taken down, and nothing draws it any more.
      session.ghostPanel = session.panel;
    }
    const target = session.ghostPanel;
    if (ghost.parent !== target) {
      target.add(ghost);
      bend(curveAbove(target));
    }
    if (hit && panel) {
      scratch.copy(flatPointOf(hit));
    } else {
      if (!sampleRay(session.controller, target, onPlane)) {
        ghost.visible = false;
        return;
      }
      scratch.copy(onPlane);
    }
    target.worldToLocal(scratch);
    ghost.visible = true;
    placeAndScale(
      ghost,
      scratch.x - session.hold.x,
      scratch.y - session.hold.y,
      GHOST_Z,
      ghost.scale.x,
      ghost.scale.y,
      1,
    );
  }

  function tick() {
    for (const session of sessions.values()) {
      if (!panels.has(session.panel)) {
        finish(session);
        continue;
      }
      if (!session.dataTransfer) {
        // Still a press, measured in the plane of the panel it is on.
        if (!sample(session) || inPanel.distanceTo(session.start) < DRAG_THRESHOLD) {
          continue;
        }
        if (!start(session)) {
          // Refused: the press carries on as a press, and the gesture lets
          // go of it.
          session.unlisten();
          sessions.delete(session.controller);
          continue;
        }
        session.onTaken?.(session.controller);
      }
      const hit = readHit(session.controller);
      const panel = hit ? panelOf(hit.object) : null;
      placeGhost(session, hit, panel);
      step(session, hit, panel);
    }
    if (sessions.size === 0 && stopFrames) {
      stopFrames();
      stopFrames = null;
    }
  }

  /** @type {DragAndDrop} */
  const gesture = {
    forget(controller) {
      dragged.delete(controller);
      const previous = sessions.get(controller);
      if (previous) {
        finish(previous);
      }
    },
    begin(controller, element, object, allowed, onTaken, onPoint) {
      gesture.forget(controller);
      if (!allowed) {
        return false;
      }
      const source = findDragSource(element);
      const panel = panelOf(object);
      if (!source || !panel) {
        return false;
      }
      const sourceObject = /** @type {Panel} */ (panels.get(panel)).objectOf(source);
      if (!sourceObject) {
        return false;
      }
      /** @type {Session} */
      const session = {
        controller,
        source,
        panel,
        ghostPanel: panel,
        start: new THREE.Vector2(),
        grab: new THREE.Vector2(),
        client: new THREE.Vector2(),
        lastPanel: panel,
        lastPoint: new THREE.Vector2(),
        dataTransfer: null,
        ghost: null,
        snapshot: null,
        hold: new THREE.Vector2(),
        immediate: null,
        current: null,
        operation: "none",
        unlisten: () => {},
        onTaken,
        onPoint,
      };
      if (!sample(session)) {
        return false;
      }
      session.start.copy(inPanel);
      sourceObject.worldToLocal(scratch.copy(onPlane));
      session.grab.set(scratch.x, scratch.y);
      // The release is the controller's own, heard here rather than through
      // the source's object: a page that moves the source while it is
      // dragged, which is how a list shows where the row will land, may
      // take its object down and the listeners on it with it. A controller
      // lost, at the end of a session, sends no release: the drag is
      // cancelled, as a browser cancels one it can no longer finish.
      const onSelectEnd = () => finish(session);
      const onDisconnected = () => {
        session.operation = "none";
        finish(session);
      };
      controller.addEventListener("selectend", onSelectEnd);
      controller.addEventListener("disconnected", onDisconnected);
      session.unlisten = () => {
        controller.removeEventListener("selectend", onSelectEnd);
        controller.removeEventListener("disconnected", onDisconnected);
      };
      sessions.set(controller, session);
      snapshots.prepare(panel);
      if (!stopFrames) {
        stopFrames = requestFrames(tick);
      }
      return true;
    },
    holding(controller) {
      return sessions.has(controller);
    },
    didDrag(controller) {
      return dragged.has(controller);
    },
    carrying(controller) {
      return sessions.has(controller) && dragged.has(controller);
    },
  };
  return gesture;
}

/**
 * One drag-and-drop gesture per scene, shared by every panel in it, so a
 * drag that starts in one panel can end in another and every panel knows a
 * hand is carrying something. Keyed by the scene's interaction manager,
 * not by the context: each portal derives a context of its own, and a
 * gesture per context was a gesture per panel, whose controls went on
 * being hovered under a drag from any other.
 *
 * @type {WeakMap<object, DragAndDrop>}
 */
const perScene = new WeakMap();

/**
 * The scene's renderer, or null where there is none, as under a test runner.
 *
 * @param {WeakKey} ctx
 * @returns {THREE.WebGLRenderer | null}
 */
function rendererOf(ctx) {
  try {
    return RendererContext.get(ctx);
  } catch {
    return null;
  }
}

/**
 * @param {WeakKey} ctx
 * @returns {DragAndDrop}
 */
export function dragAndDrop(ctx) {
  const manager = InteractionContext.get(ctx);
  let gesture = perScene.get(manager);
  if (!gesture) {
    // The gesture lives as long as the scene, and `ctx` is the context of
    // whichever portal asked first, with its batches, haptics and the rest
    // on it; held for the scene's life, they would outlive the portal. What
    // the gesture keeps is the renderer alone: frames are asked with a
    // context that carries it and nothing else, and without one fall back to
    // the browser's.
    const renderer = rendererOf(ctx);
    gesture = createDragAndDrop(
      createFrameRequester(renderer ? RendererContext.set({}, renderer) : {}),
      (controller) =>
        // Read from a frame, which may be inside somebody else's computation;
        // the hit is a fact about this frame, not a dependency.
        withComputation(null, () => manager.pointers.get(controller)?.get()),
      snapshotsFor(renderer),
    );
    perScene.set(manager, gesture);
  }
  return gesture;
}
