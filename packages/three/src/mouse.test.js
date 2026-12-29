import { describe, test, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { InteractionContext, InteractionManager } from "./interactions.js";
import { HOLD_MS, MIN_FOVY, PITCH_LIMIT, SLOP_PX } from "./limits.js";
import { followMouse, MIN_REACH, mouse, renderPointer, WHEEL_METRES_PER_PIXEL } from "./mouse.js";
import { mountScene } from "./render.js";
import { CameraContext, RendererContext, runFrame } from "./scene.js";
import { addToParent } from "./operators.js";
import { clientRect } from "justdom-mirror/testing";
import { fakeFrameLoop } from "./test/frameLoop.js";

/**
 * @import { XREventMap } from './core.js';
 */

/**
 * The page's canvas, 100 px square at its corner. An element of the test's
 * document rather than a bare `EventTarget`, since Node's own refuses the
 * document's events.
 *
 * @returns {HTMLElement}
 */
function pageCanvas() {
  const canvas = document.createElement("canvas");
  canvas.getBoundingClientRect = () => clientRect(0, 0, 100, 100);
  return canvas;
}

/**
 * A box straight ahead of the camera, under the middle of the canvas,
 * registered with `manager`, and the events it hears.
 *
 * @param {InteractionManager} manager
 */
function modelAhead(manager) {
  const model = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
  model.position.set(0, 0, -5);
  model.updateMatrixWorld();
  const target = /** @type {THREE.Object3D<XREventMap>} */ (/** @type {unknown} */ (model));
  manager.add(target);
  /** @type {string[]} */
  const events = [];
  for (const type of /** @type {const} */ ([
    "pointerenter",
    "selectstart",
    "select",
    "selectmissed",
    "squeezestart",
    "squeeze",
    "squeezemissed",
  ])) {
    target.addEventListener(type, () => events.push(type));
  }
  return events;
}

/**
 * An event carrying what a `PointerEvent` would: where the mouse is and
 * which button.
 *
 * @param {string} type
 * @param {number} [clientX]
 * @param {number} [clientY]
 */
function pointer(type, clientX = 50, clientY = 50) {
  return Object.assign(new Event(type, { bubbles: true }), { clientX, clientY, button: 0 });
}

/**
 * The same with the right button.
 *
 * @param {string} type
 */
function rightButton(type) {
  return Object.assign(pointer(type), { button: 2 });
}

/**
 * A finger's event: a touch pointer, the first finger down unless `id` says
 * otherwise.
 *
 * @param {string} type
 * @param {number} [clientX]
 * @param {number} [clientY]
 * @param {number} [id]
 */
function finger(type, clientX = 50, clientY = 50, id = 1) {
  return Object.assign(pointer(type, clientX, clientY), {
    pointerType: "touch",
    pointerId: id,
    isPrimary: id === 1,
  });
}

/**
 * A group following `canvas`, registered with a manager that casts on
 * `loop`, and the events a box straight ahead of it hears.
 *
 * @param {HTMLElement} canvas
 * @param {HTMLElement} view
 * @param {import('./mouse.js').FollowOptions} [options]
 */
function pointedAt(canvas, view, options) {
  const group = /** @type {THREE.Group<XREventMap>} */ (new THREE.Group());
  const stop = followMouse(
    group,
    new THREE.PerspectiveCamera(),
    canvas,
    /** @type {Window} */ (/** @type {unknown} */ (view)),
    options,
  );
  const manager = new InteractionManager();
  const loop = fakeFrameLoop();
  manager
    .addController(
      /** @type {THREE.XRTargetRaySpace} */ (/** @type {unknown} */ (group)),
      loop.onAnimationFrame,
    )
    .subscribe();
  const events = modelAhead(manager);
  return { group, stop, loop, events };
}

describe("the mouse's stand-in controller", () => {
  /** @type {HTMLElement} */
  let canvas;
  /** @type {HTMLElement} */
  let view;
  /** @type {THREE.Group<XREventMap>} */
  let group;
  /** @type {() => void} */
  let stop;

  beforeEach(() => {
    canvas = pageCanvas();
    view = document.createElement("div");
    group = /** @type {THREE.Group<XREventMap>} */ (new THREE.Group());
    stop = followMouse(
      group,
      new THREE.PerspectiveCamera(),
      canvas,
      /** @type {Window} */ (/** @type {unknown} */ (view)),
    );
  });

  test("starts hidden, is shown by a move on the canvas and hidden when the mouse leaves it", () => {
    // A group is visible when it is made; following the mouse is what hides it.
    assert.equal(group.visible, false);
    canvas.dispatchEvent(pointer("pointermove"));
    assert.equal(group.visible, true);
    canvas.dispatchEvent(pointer("pointerleave"));
    assert.equal(group.visible, false);
  });

  test("aims from the camera through the point under the mouse", () => {
    // The middle of the canvas is straight down the camera's -Z.
    canvas.dispatchEvent(pointer("pointermove"));
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(group.quaternion);
    assert.ok(forward.distanceTo(new THREE.Vector3(0, 0, -1)) < 1e-9);
    // The right edge is off to the right.
    canvas.dispatchEvent(pointer("pointermove", 100, 50));
    forward.set(0, 0, -1).applyQuaternion(group.quaternion);
    assert.ok(forward.x > 0.1);
  });

  test("stays hidden for a release off the canvas, such as a click on the panel", () => {
    // The panel's own click: its press never reaches the canvas, and its
    // release reaches the window.
    canvas.dispatchEvent(pointer("pointermove"));
    canvas.dispatchEvent(pointer("pointerleave"));
    view.dispatchEvent(pointer("pointerup"));
    assert.equal(group.visible, false);
  });

  test("is hidden when it stops, so the next start points at nothing", () => {
    // A session starting with the mouse over the canvas: the listeners come
    // off, and whatever the mouse does meanwhile is not heard.
    canvas.dispatchEvent(pointer("pointermove"));
    stop();
    assert.equal(group.visible, false);
    canvas.dispatchEvent(pointer("pointermove"));
    assert.equal(group.visible, false);
  });

  test("misses when a press on a model is let go over the panel", () => {
    // Through the manager the pages use.
    const manager = new InteractionManager();
    const loop = fakeFrameLoop();
    manager
      .addController(
        /** @type {THREE.XRTargetRaySpace} */ (/** @type {unknown} */ (group)),
        loop.onAnimationFrame,
      )
      .subscribe();
    const events = modelAhead(manager);

    canvas.dispatchEvent(pointer("pointermove"));
    loop.run();
    canvas.dispatchEvent(pointer("pointerdown"));
    canvas.dispatchEvent(pointer("pointerleave"));
    view.dispatchEvent(pointer("pointerup"));

    assert.deepEqual(events, ["pointerenter", "selectstart", "selectmissed"]);
  });
});

describe("the mouse's right button", () => {
  test("is the grip: a press and release on a model squeeze it", () => {
    const canvas = pageCanvas();
    const view = document.createElement("div");
    view.append(canvas);
    const { loop, events } = pointedAt(canvas, view);
    canvas.dispatchEvent(pointer("pointermove"));
    loop.run();
    canvas.dispatchEvent(rightButton("pointerdown"));
    // Heard on the view, where it bubbles to.
    canvas.dispatchEvent(rightButton("pointerup"));
    assert.deepEqual(events, ["pointerenter", "squeezestart", "squeeze"]);
  });

  test("opens no context menu on the canvas while it follows, and does once it stops", () => {
    const canvas = pageCanvas();
    const view = document.createElement("div");
    const { stop } = pointedAt(canvas, view);
    const menu = new Event("contextmenu", { cancelable: true });
    canvas.dispatchEvent(menu);
    assert.equal(menu.defaultPrevented, true);
    stop();
    const after = new Event("contextmenu", { cancelable: true });
    canvas.dispatchEvent(after);
    assert.equal(after.defaultPrevented, false);
  });
});

describe("a finger on the canvas", () => {
  /** @type {HTMLElement} */
  let canvas;
  /** @type {HTMLElement} */
  let view;
  /** @type {ReturnType<typeof pointedAt>} */
  let at;

  beforeEach(() => {
    mock.timers.enable({ apis: ["setTimeout"] });
    canvas = pageCanvas();
    view = document.createElement("div");
    view.append(canvas);
    at = pointedAt(canvas, view);
  });

  afterEach(() => {
    at.stop();
    mock.timers.reset();
  });

  test("keeps the browser's pan and zoom off the canvas until it stops", () => {
    // A canvas of its own, which nothing else is following.
    const own = pageCanvas();
    own.style.touchAction = "pan-y";
    own.style.userSelect = "text";
    const group = /** @type {THREE.Group<XREventMap>} */ (new THREE.Group());
    const stop = followMouse(group, new THREE.PerspectiveCamera(), own);
    assert.equal(own.style.touchAction, "none");
    // Nothing to select on a canvas.
    assert.equal(own.style.userSelect, "none");
    stop();
    assert.equal(own.style.touchAction, "pan-y");
    assert.equal(own.style.userSelect, "text");
  });

  test("lets no selection start while it is down, so a long press does not select the page", () => {
    const before = new Event("selectstart", { bubbles: true, cancelable: true });
    canvas.dispatchEvent(before);
    assert.equal(before.defaultPrevented, false);
    canvas.dispatchEvent(finger("pointerdown"));
    mock.timers.tick(HOLD_MS);
    const held = new Event("selectstart", { bubbles: true, cancelable: true });
    canvas.dispatchEvent(held);
    assert.equal(held.defaultPrevented, true);
    canvas.dispatchEvent(finger("pointerup"));
    const after = new Event("selectstart", { bubbles: true, cancelable: true });
    canvas.dispatchEvent(after);
    assert.equal(after.defaultPrevented, false);
  });

  test("taps: lifted where it landed, before the hold, it selects", () => {
    canvas.dispatchEvent(finger("pointerdown"));
    assert.equal(at.group.visible, true);
    canvas.dispatchEvent(finger("pointerup"));
    assert.deepEqual(at.events, ["selectstart", "select"]);
    // No hover on a touch screen: the ray goes with the finger.
    assert.equal(at.group.visible, false);
  });

  test("taps when it wanders no further than the slop", () => {
    canvas.dispatchEvent(finger("pointerdown"));
    canvas.dispatchEvent(finger("pointermove", 50 + SLOP_PX, 50));
    canvas.dispatchEvent(finger("pointerup", 50 + SLOP_PX, 50));
    assert.deepEqual(at.events, ["selectstart", "select"]);
  });

  test("held still, grips what it landed on, and lets go when it lifts", () => {
    canvas.dispatchEvent(finger("pointerdown"));
    mock.timers.tick(HOLD_MS - 1);
    assert.deepEqual(at.events, []);
    mock.timers.tick(1);
    assert.deepEqual(at.events, ["squeezestart"]);
    canvas.dispatchEvent(finger("pointerup"));
    assert.deepEqual(at.events, ["squeezestart", "squeeze"]);
  });

  test("dragged, presses the trigger where it landed, not where the drag has got to", () => {
    // Lands on the model, then leaves it for the edge of the canvas: the
    // press is the model's, and the release off it is a miss.
    canvas.dispatchEvent(finger("pointerdown"));
    canvas.dispatchEvent(finger("pointermove", 100, 0));
    assert.deepEqual(at.events, ["selectstart"]);
    canvas.dispatchEvent(finger("pointerup", 100, 0));
    assert.deepEqual(at.events, ["selectstart", "selectmissed"]);
    // And no hold comes after a drag.
    mock.timers.tick(HOLD_MS);
    assert.deepEqual(at.events, ["selectstart", "selectmissed"]);
  });

  test("dragged from nothing onto the model, presses nothing", () => {
    canvas.dispatchEvent(finger("pointerdown", 0, 0));
    canvas.dispatchEvent(finger("pointermove", 50, 50));
    canvas.dispatchEvent(finger("pointerup", 50, 50));
    assert.deepEqual(at.events, []);
  });

  test("ignores a second finger while the first is down", () => {
    canvas.dispatchEvent(finger("pointerdown"));
    canvas.dispatchEvent(finger("pointerdown", 0, 0, 2));
    canvas.dispatchEvent(finger("pointermove", 0, 0, 2));
    canvas.dispatchEvent(finger("pointerup", 0, 0, 2));
    assert.deepEqual(at.events, []);
    canvas.dispatchEvent(finger("pointerup"));
    assert.deepEqual(at.events, ["selectstart", "select"]);
  });

  test("cancelled by the browser mid-grip, lets go as a hand that went", () => {
    canvas.dispatchEvent(finger("pointerdown"));
    mock.timers.tick(HOLD_MS);
    canvas.dispatchEvent(finger("pointercancel"));
    assert.deepEqual(at.events, ["squeezestart", "squeezemissed"]);
    assert.equal(at.group.visible, false);
  });

  test("cancelled before anything was decided, presses nothing, then or later", () => {
    canvas.dispatchEvent(finger("pointerdown"));
    canvas.dispatchEvent(finger("pointercancel"));
    mock.timers.tick(HOLD_MS);
    canvas.dispatchEvent(finger("pointerup"));
    assert.deepEqual(at.events, []);
    assert.equal(at.group.visible, false);
  });
});

/**
 * A camera following the mouse on `canvas` with `look: "orbit"`, told what
 * the pointer is on by a box straight ahead, the way `mouse(ctx)` tells it.
 *
 * @param {HTMLElement} canvas
 * @param {import("./mouse.js").PointerOptions} [options]
 */
function orbiting(canvas, options = { look: "orbit" }) {
  const camera = new THREE.PerspectiveCamera();
  const group = /** @type {THREE.Group<XREventMap>} */ (new THREE.Group());
  const manager = new InteractionManager();
  modelAhead(manager);
  const stop = followMouse(group, camera, canvas, window, {
    ...options,
    pointsAtNothing: () =>
      !manager.getIntersection(
        /** @type {THREE.XRTargetRaySpace} */ (/** @type {unknown} */ (group)),
      ),
  });
  return { camera, stop };
}

/** The angle one pixel of the 100 px canvas shows to a default camera. */
const PER_PIXEL = THREE.MathUtils.degToRad(50) / 100;

/** @param {THREE.Camera} camera */
function heading(camera) {
  return new THREE.Euler().setFromQuaternion(camera.quaternion, "YXZ");
}

describe("a finger on a key", () => {
  /** @type {HTMLElement} */
  let canvas;
  /** @type {HTMLElement} */
  let view;
  /** @type {ReturnType<typeof pointedAt>} */
  let at;
  /** What `pointsAtKey` says of a ray to the left of the middle, and right. */
  let onKey = { left: true, right: true };
  /**
   * The groups made for further fingers, and what each was sent.
   *
   * @type {{ group: THREE.Group<XREventMap>, sent: string[] }[]}
   */
  let others = [];

  beforeEach(() => {
    mock.timers.enable({ apis: ["setTimeout"] });
    onKey = { left: true, right: true };
    others = [];
    canvas = pageCanvas();
    // The test's document captures only the mouse's pointer.
    canvas.setPointerCapture = () => {};
    view = document.createElement("div");
    view.append(canvas);
    at = pointedAt(canvas, view, {
      pointsAtKey: (group) =>
        new THREE.Vector3(0, 0, -1).applyQuaternion(group.quaternion).x > 0
          ? onKey.right
          : onKey.left,
      anotherPointer: () => {
        const group = /** @type {THREE.Group<XREventMap>} */ (new THREE.Group());
        /** @type {string[]} */
        const sent = [];
        const listened = /** @type {THREE.Object3D<any>} */ (group);
        for (const type of ["selectstart", "selectend", "select", "squeezestart", "disconnected"]) {
          listened.addEventListener(type, () => sent.push(type));
        }
        others.push({ group, sent });
        return group;
      },
    });
  });

  afterEach(() => {
    at.stop();
    mock.timers.reset();
  });

  test("presses the trigger as it lands", () => {
    canvas.dispatchEvent(finger("pointerdown"));
    assert.deepEqual(at.events, ["selectstart"]);
  });

  test("holds it past the hold, which is no grip on a key, until the finger lifts", () => {
    canvas.dispatchEvent(finger("pointerdown"));
    mock.timers.tick(2 * HOLD_MS);
    assert.deepEqual(at.events, ["selectstart"]);
    canvas.dispatchEvent(finger("pointerup"));
    assert.deepEqual(at.events, ["selectstart", "select"]);
  });

  test("leaves a finger that is on no key to the tap, the drag and the hold", () => {
    onKey.left = false;
    canvas.dispatchEvent(finger("pointerdown"));
    assert.deepEqual(at.events, []);
    mock.timers.tick(HOLD_MS);
    assert.deepEqual(at.events, ["squeezestart"]);
    canvas.dispatchEvent(finger("pointerup"));
  });

  test("a second finger presses its own key while the first is held", () => {
    canvas.dispatchEvent(finger("pointerdown", 50, 50, 1));
    canvas.dispatchEvent(finger("pointerdown", 70, 50, 2));
    assert.equal(others.length, 1);
    const [{ group, sent }] = others;
    assert.equal(group.visible, true);
    assert.deepEqual(sent, ["selectstart"]);
    // The first is where it was, and holds on.
    assert.deepEqual(at.events, ["selectstart"]);
    canvas.dispatchEvent(finger("pointerup", 70, 50, 2));
    assert.deepEqual(sent, ["selectstart", "selectend", "select"]);
    assert.equal(group.visible, false);
    assert.equal(at.group.visible, true);
    canvas.dispatchEvent(finger("pointerup", 50, 50, 1));
    assert.deepEqual(at.events, ["selectstart", "select"]);
  });

  test("the first finger's key is pressed again while the second holds on", () => {
    canvas.dispatchEvent(finger("pointerdown", 50, 50, 1));
    canvas.dispatchEvent(finger("pointerdown", 70, 50, 2));
    canvas.dispatchEvent(finger("pointerup", 50, 50, 1));
    assert.deepEqual(others[0]?.sent, ["selectstart"]);
    // Not the primary touch, since the second finger is still down.
    canvas.dispatchEvent(finger("pointerdown", 40, 50, 3));
    assert.deepEqual(others[1]?.sent, ["selectstart"]);
    assert.deepEqual(others[0]?.sent, ["selectstart"]);
  });

  test("uses a group again once its finger has lifted", () => {
    canvas.dispatchEvent(finger("pointerdown", 50, 50, 1));
    for (const id of [2, 3, 4]) {
      canvas.dispatchEvent(finger("pointerdown", 70, 50, id));
      canvas.dispatchEvent(finger("pointerup", 70, 50, id));
    }
    assert.equal(others.length, 1);
    assert.equal(others[0]?.sent.length, 9);
  });

  test("a second finger's move aims its own ray and not the first's", () => {
    canvas.dispatchEvent(finger("pointerdown", 50, 50, 1));
    canvas.dispatchEvent(finger("pointerdown", 70, 50, 2));
    const first = at.group.quaternion.toArray();
    const second = others[0]?.group.quaternion.toArray();
    canvas.dispatchEvent(finger("pointermove", 90, 50, 2));
    assert.deepEqual(at.group.quaternion.toArray(), first);
    assert.notDeepEqual(others[0]?.group.quaternion.toArray(), second);
  });

  test("no selection starts while only the second finger is still down", () => {
    canvas.dispatchEvent(finger("pointerdown", 50, 50, 1));
    canvas.dispatchEvent(finger("pointerdown", 70, 50, 2));
    canvas.dispatchEvent(finger("pointerup", 50, 50, 1));
    const held = new Event("selectstart", { bubbles: true, cancelable: true });
    canvas.dispatchEvent(held);
    assert.equal(held.defaultPrevented, true);
    canvas.dispatchEvent(finger("pointerup", 70, 50, 2));
    const after = new Event("selectstart", { bubbles: true, cancelable: true });
    canvas.dispatchEvent(after);
    assert.equal(after.defaultPrevented, false);
  });

  test("a second finger the browser cancels loses its key and leaves the first's", () => {
    canvas.dispatchEvent(finger("pointerdown", 50, 50, 1));
    canvas.dispatchEvent(finger("pointerdown", 70, 50, 2));
    canvas.dispatchEvent(finger("pointercancel", 70, 50, 2));
    assert.deepEqual(others[0]?.sent, ["selectstart", "disconnected"]);
    assert.equal(others[0]?.group.visible, false);
    assert.deepEqual(at.events, ["selectstart"]);
  });

  test("stopping lets go of a key a second finger holds", () => {
    canvas.dispatchEvent(finger("pointerdown", 50, 50, 1));
    canvas.dispatchEvent(finger("pointerdown", 70, 50, 2));
    at.stop();
    assert.deepEqual(others[0]?.sent, ["selectstart", "disconnected"]);
    assert.equal(others[0]?.group.visible, false);
  });

  test("a second finger on no key presses nothing beside a held key", () => {
    onKey.right = false;
    canvas.dispatchEvent(finger("pointerdown", 50, 50, 1));
    canvas.dispatchEvent(finger("pointerdown", 70, 50, 2));
    canvas.dispatchEvent(finger("pointerup", 70, 50, 2));
    assert.deepEqual(others[0]?.sent, []);
    assert.equal(others[0]?.group.visible, false);
    assert.deepEqual(at.events, ["selectstart"]);
  });

  test("a finger resting on no key does not keep a second from a key", () => {
    onKey.left = false;
    canvas.dispatchEvent(finger("pointerdown", 40, 50, 1));
    canvas.dispatchEvent(finger("pointerdown", 70, 50, 2));
    assert.deepEqual(others[0]?.sent, ["selectstart"]);
  });

  test("while the first drags something, a second on a key moves it and presses nothing", () => {
    onKey.left = false;
    const held = new THREE.Object3D();
    held.position.z = -2;
    canvas.dispatchEvent(finger("pointerdown", 50, 50, 1));
    mock.timers.tick(HOLD_MS);
    at.group.add(held);
    canvas.dispatchEvent(finger("pointerdown", 60, 50, 2));
    canvas.dispatchEvent(finger("pointermove", 70, 50, 2));
    assert.deepEqual(others, []);
    assert.ok(Math.abs(held.position.z + 1) < 1e-9);
  });
});

describe("a finger, with touch: false", () => {
  /** @type {HTMLElement} */
  let canvas;
  /** @type {ReturnType<typeof pointedAt>} */
  let at;

  beforeEach(() => {
    mock.timers.enable({ apis: ["setTimeout"] });
    canvas = pageCanvas();
    canvas.style.touchAction = "pan-y";
    const view = document.createElement("div");
    view.append(canvas);
    at = pointedAt(canvas, view, { touch: false });
  });

  afterEach(() => {
    at.stop();
    mock.timers.reset();
  });

  test("leaves the canvas its own touch-action, so the page still scrolls under it", () => {
    assert.equal(canvas.style.touchAction, "pan-y");
  });

  test("still makes the canvas unselectable, so a long press on it selects nothing", () => {
    assert.equal(canvas.style.userSelect, "none");
    at.stop();
    assert.equal(canvas.style.userSelect, "");
  });

  test("taps, holds and drags nothing: the finger is the page's", () => {
    canvas.dispatchEvent(finger("pointerdown"));
    assert.equal(at.group.visible, false);
    canvas.dispatchEvent(finger("pointerup"));
    canvas.dispatchEvent(finger("pointerdown"));
    mock.timers.tick(HOLD_MS);
    canvas.dispatchEvent(finger("pointermove", 100, 0));
    canvas.dispatchEvent(finger("pointerup", 100, 0));
    assert.deepEqual(at.events, []);
  });

  test("lets a long press open its menu, and still keeps the mouse's off", () => {
    const fromFinger = Object.assign(new Event("contextmenu", { cancelable: true }), {
      pointerType: "touch",
    });
    canvas.dispatchEvent(fromFinger);
    assert.equal(fromFinger.defaultPrevented, false);
    const fromMouse = Object.assign(new Event("contextmenu", { cancelable: true }), {
      pointerType: "mouse",
    });
    canvas.dispatchEvent(fromMouse);
    assert.equal(fromMouse.defaultPrevented, true);
    // Safari's is a `MouseEvent`, which says nothing of the pointer.
    const unsaid = new Event("contextmenu", { cancelable: true });
    canvas.dispatchEvent(unsaid);
    assert.equal(unsaid.defaultPrevented, true);
  });

  test("ends a pen's press that the browser cancels for a scroll, as a hand that went", () => {
    const pen = (/** @type {string} */ type) =>
      Object.assign(pointer(type), { pointerType: "pen", pointerId: 7 });
    canvas.dispatchEvent(pen("pointermove"));
    at.loop.run();
    canvas.dispatchEvent(pen("pointerdown"));
    canvas.dispatchEvent(pen("pointercancel"));
    assert.deepEqual(at.events, ["pointerenter", "selectstart", "selectmissed"]);
    assert.equal(at.group.visible, false);
  });

  test("leaves the mouse working", () => {
    canvas.dispatchEvent(pointer("pointermove"));
    at.loop.run();
    canvas.dispatchEvent(pointer("pointerdown"));
    canvas.dispatchEvent(pointer("pointerup"));
    assert.deepEqual(at.events, ["pointerenter", "selectstart", "select"]);
  });
});

describe("a drag on nothing, with look: orbit", () => {
  /** @type {HTMLElement} */
  let canvas;
  /** @type {(() => void) | undefined} */
  let stop;

  beforeEach(() => {
    canvas = pageCanvas();
    document.body.append(canvas);
  });

  afterEach(() => {
    stop?.();
    canvas.remove();
  });

  test("turns the camera by the angle the screen shows over the drag", () => {
    const at = orbiting(canvas);
    stop = at.stop;
    // The corner is off the box.
    canvas.dispatchEvent(pointer("pointerdown", 0, 0));
    canvas.dispatchEvent(pointer("pointermove", 20, 10));
    const { x: pitch, y: yaw } = heading(at.camera);
    assert.ok(Math.abs(yaw - 20 * PER_PIXEL) < 1e-6);
    assert.ok(Math.abs(pitch - 10 * PER_PIXEL) < 1e-6);
  });

  test("stops turning it when the button comes up", () => {
    const at = orbiting(canvas);
    stop = at.stop;
    canvas.dispatchEvent(pointer("pointerdown", 0, 0));
    canvas.dispatchEvent(pointer("pointermove", 20, 0));
    canvas.dispatchEvent(pointer("pointerup", 20, 0));
    canvas.dispatchEvent(pointer("pointermove", 60, 0));
    assert.ok(Math.abs(heading(at.camera).y - 20 * PER_PIXEL) < 1e-6);
  });

  test("clamps the pitch short of straight up", () => {
    const at = orbiting(canvas);
    stop = at.stop;
    canvas.dispatchEvent(pointer("pointerdown", 0, 0));
    for (let y = 0; y <= 1000; y += 100) {
      canvas.dispatchEvent(pointer("pointermove", 0, y));
    }
    assert.ok(Math.abs(heading(at.camera).x - PITCH_LIMIT) < 1e-6);
  });

  test("leaves the camera alone when the press is on something", () => {
    const at = orbiting(canvas);
    stop = at.stop;
    canvas.dispatchEvent(pointer("pointerdown"));
    canvas.dispatchEvent(pointer("pointermove", 90, 90));
    assert.equal(at.camera.quaternion.angleTo(new THREE.Quaternion()), 0);
  });

  test("leaves it alone without look", () => {
    const at = orbiting(canvas, {});
    stop = at.stop;
    canvas.dispatchEvent(pointer("pointerdown", 0, 0));
    canvas.dispatchEvent(pointer("pointermove", 20, 10));
    assert.equal(at.camera.quaternion.angleTo(new THREE.Quaternion()), 0);
  });

  test("swings the camera about around, keeping its distance", () => {
    // Standing 3 m back from the point, as a camera orbiting a table would.
    const at = orbiting(canvas, { look: "orbit", around: { x: 0, y: 0, z: -3 } });
    stop = at.stop;
    canvas.dispatchEvent(pointer("pointerdown", 0, 0));
    canvas.dispatchEvent(pointer("pointermove", 40, 0));
    const point = new THREE.Vector3(0, 0, -3);
    assert.ok(Math.abs(at.camera.position.distanceTo(point) - 3) < 1e-6);
    // And still faces it.
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(at.camera.quaternion);
    const toPoint = point.clone().sub(at.camera.position).normalize();
    assert.ok(forward.distanceTo(toPoint) < 1e-6);
    // A drag right swings the camera to the left of the point, so what is
    // at the point moves right with the drag.
    assert.ok(at.camera.position.x < 0);
  });

  test("stops for a second finger, which zooms", () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    try {
      canvas.setPointerCapture = () => {};
      const at = orbiting(canvas);
      stop = at.stop;
      canvas.dispatchEvent(finger("pointerdown", 0, 0));
      canvas.dispatchEvent(finger("pointermove", 30, 0));
      canvas.dispatchEvent(finger("pointerdown", 60, 0, 2));
      canvas.dispatchEvent(finger("pointermove", 90, 0, 2));
      // The first finger moves too, and turns nothing.
      canvas.dispatchEvent(finger("pointermove", 30, 40));
      // Spread from 30 px to 60 by 40.
      assert.ok(Math.abs(at.camera.zoom - Math.hypot(60, 40) / 30) < 1e-9);
      assert.ok(Math.abs(heading(at.camera).y - 30 * PER_PIXEL) < 1e-6);
      assert.ok(Math.abs(heading(at.camera).x) < 1e-6);
      canvas.dispatchEvent(finger("pointerup", 30, 40));
    } finally {
      mock.timers.reset();
    }
  });

  test("is a finger's too, once it has moved past the slop", () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    try {
      const at = orbiting(canvas);
      stop = at.stop;
      canvas.dispatchEvent(finger("pointerdown", 0, 0));
      canvas.dispatchEvent(finger("pointermove", 5, 0));
      assert.equal(at.camera.quaternion.angleTo(new THREE.Quaternion()), 0);
      canvas.dispatchEvent(finger("pointermove", 30, 0));
      // From where it landed, not from where it crossed the slop.
      assert.ok(Math.abs(heading(at.camera).y - 30 * PER_PIXEL) < 1e-6);
      canvas.dispatchEvent(finger("pointerup", 30, 0));
    } finally {
      mock.timers.reset();
    }
  });
});

describe("the wheel", () => {
  /** @type {HTMLElement} */
  let canvas;
  /** @type {THREE.Group<XREventMap>} */
  let group;
  /** @type {() => void} */
  let stop;

  beforeEach(() => {
    canvas = pageCanvas();
    group = /** @type {THREE.Group<XREventMap>} */ (new THREE.Group());
    stop = followMouse(group, new THREE.PerspectiveCamera(), canvas);
  });

  afterEach(() => {
    stop();
  });

  /**
   * @param {number} deltaY
   * @param {number} [deltaMode]
   */
  function wheel(deltaY, deltaMode = 0) {
    // What a `WheelEvent` carries, on an event the test's document takes.
    const event = Object.assign(new Event("wheel", { cancelable: true }), { deltaY, deltaMode });
    canvas.dispatchEvent(event);
    return event;
  }

  /**
   * Something held 2 m out along the ray, a little off it, as `drag` leaves
   * it: keeping its own matrix, as what a portal draws does.
   */
  function held() {
    const thing = new THREE.Object3D();
    thing.matrixAutoUpdate = false;
    thing.position.set(0.1, 0, -2);
    thing.updateMatrix();
    group.add(thing);
    group.updateMatrixWorld(true);
    return thing;
  }

  /**
   * Where the scene draws it, along the ray.
   *
   * @param {THREE.Object3D} thing
   */
  function drawnZ(thing) {
    return thing.matrixWorld.elements[14];
  }

  test("rolled back, towards you, pushes what the group holds further along the ray", () => {
    const thing = held();
    const event = wheel(-100);
    assert.ok(Math.abs(drawnZ(thing) - (-2 - 100 * WHEEL_METRES_PER_PIXEL)) < 1e-9);
    // Along the ray: the offset from it stays.
    assert.equal(thing.matrixWorld.elements[12], 0.1);
    // And the page does not scroll as well.
    assert.equal(event.defaultPrevented, true);
  });

  test("rolled forward, towards the screen, brings it nearer, never nearer than the floor", () => {
    const thing = held();
    wheel(100);
    assert.ok(Math.abs(drawnZ(thing) - (-2 + 100 * WHEEL_METRES_PER_PIXEL)) < 1e-9);
    wheel(100_000);
    assert.equal(drawnZ(thing), -MIN_REACH);
  });

  test("counts a wheel that scrolls by lines in lines", () => {
    const thing = held();
    // DOM_DELTA_LINE.
    wheel(-1, 1);
    assert.ok(Math.abs(drawnZ(thing) - (-2 - 16 * WHEEL_METRES_PER_PIXEL)) < 1e-9);
  });

  test("is the page's while the group holds nothing", () => {
    assert.equal(wheel(-100).defaultPrevented, false);
  });

  test("is the page's again once it stops", () => {
    const thing = held();
    stop();
    assert.equal(wheel(-100).defaultPrevented, false);
    assert.equal(drawnZ(thing), -2);
  });
});

describe("a pinch", () => {
  /** @type {HTMLElement} */
  let canvas;
  /** @type {THREE.Group<XREventMap>} */
  let group;
  /** @type {THREE.PerspectiveCamera} */
  let camera;
  /** @type {() => void} */
  let stop;
  /** @type {string[]} What the group has sent. */
  let sent;
  /** Whether the pointer is on nothing, as `pointsAtNothing` says. */
  let nothing = false;

  beforeEach(() => {
    mock.timers.enable({ apis: ["setTimeout"] });
    canvas = pageCanvas();
    // The test's document knows one pointer, the mouse's, and refuses to
    // capture any other; a browser captures each finger that is down.
    canvas.setPointerCapture = () => {};
    document.body.append(canvas);
    group = /** @type {THREE.Group<XREventMap>} */ (new THREE.Group());
    sent = [];
    for (const type of /** @type {const} */ ([
      "selectstart",
      "select",
      "squeezestart",
      "squeeze",
    ])) {
      group.addEventListener(type, () => sent.push(type));
    }
    camera = new THREE.PerspectiveCamera();
    nothing = false;
    stop = followMouse(group, camera, canvas, window, { pointsAtNothing: () => nothing });
  });

  afterEach(() => {
    stop();
    canvas.remove();
    mock.timers.reset();
  });

  /**
   * Something 2 m out along the ray, as `drag` leaves what the first finger
   * picked up, keeping its own matrix.
   */
  function held() {
    const thing = new THREE.Object3D();
    thing.matrixAutoUpdate = false;
    thing.position.set(0, 0, -2);
    thing.updateMatrix();
    group.add(thing);
    group.updateMatrixWorld(true);
    return thing;
  }

  /**
   * How far out along the ray it is drawn: its own matrix, since the ray
   * turns as the first finger moves.
   *
   * @param {THREE.Object3D} thing
   */
  function reach(thing) {
    return -thing.matrix.elements[14];
  }

  /** The first finger down and holding the grip, where the test puts it. */
  function grip() {
    canvas.dispatchEvent(finger("pointerdown", 50, 50));
    mock.timers.tick(HOLD_MS);
  }

  test("spread twice as far, brings what is held to half the distance", () => {
    grip();
    const thing = held();
    canvas.dispatchEvent(finger("pointerdown", 60, 50, 2));
    canvas.dispatchEvent(finger("pointermove", 70, 50, 2));
    assert.ok(Math.abs(reach(thing) - 1) < 1e-9);
  });

  test("closed, pushes it further off, and the first finger's move counts too", () => {
    grip();
    const thing = held();
    canvas.dispatchEvent(finger("pointerdown", 70, 50, 2));
    // The first finger slides towards the second: 20 px apart becomes 10.
    canvas.dispatchEvent(finger("pointermove", 60, 50));
    assert.ok(Math.abs(reach(thing) - 4) < 1e-9);
  });

  test("never brings it nearer than the floor", () => {
    grip();
    const thing = held();
    canvas.dispatchEvent(finger("pointerdown", 51, 50, 2));
    canvas.dispatchEvent(finger("pointermove", 100, 50, 2));
    assert.equal(reach(thing), MIN_REACH);
  });

  test("ends with the second finger's lift, and the first keeps its press", () => {
    grip();
    const thing = held();
    canvas.dispatchEvent(finger("pointerdown", 60, 50, 2));
    canvas.dispatchEvent(finger("pointerup", 60, 50, 2));
    canvas.dispatchEvent(finger("pointermove", 90, 50, 2));
    assert.equal(reach(thing), 2);
    assert.equal(group.visible, true);
  });

  test("does not start on a grip that holds nothing, even a grip on nothing", () => {
    nothing = true;
    grip();
    canvas.dispatchEvent(finger("pointerdown", 60, 50, 2));
    const thing = held();
    canvas.dispatchEvent(finger("pointermove", 70, 50, 2));
    assert.equal(reach(thing), 2);
    assert.equal(camera.zoom, 1);
  });

  test("does not start before the first finger has pressed on what is held", () => {
    const thing = held();
    canvas.dispatchEvent(finger("pointerdown", 50, 50));
    canvas.dispatchEvent(finger("pointerdown", 60, 50, 2));
    canvas.dispatchEvent(finger("pointermove", 70, 50, 2));
    assert.equal(reach(thing), 2);
    assert.equal(camera.zoom, 1);
  });

  test("holding nothing, spread twice as far, draws the scene twice as large", () => {
    canvas.dispatchEvent(finger("pointerdown", 50, 50));
    canvas.dispatchEvent(finger("pointerdown", 60, 50, 2));
    canvas.dispatchEvent(finger("pointermove", 70, 50, 2));
    assert.ok(Math.abs(camera.zoom - 2) < 1e-9);
    // The projection follows, which is what the ray and the turn read.
    assert.ok(
      Math.abs(camera.projectionMatrix.elements[5] - 2 / Math.tan((25 * Math.PI) / 180)) < 1e-9,
    );
  });

  test("zooming, the first finger's move counts too", () => {
    canvas.dispatchEvent(finger("pointerdown", 50, 50));
    canvas.dispatchEvent(finger("pointerdown", 60, 50, 2));
    canvas.dispatchEvent(finger("pointermove", 40, 50));
    assert.ok(Math.abs(camera.zoom - 2) < 1e-9);
  });

  test("never zooms out past the camera's own view", () => {
    canvas.dispatchEvent(finger("pointerdown", 50, 50));
    canvas.dispatchEvent(finger("pointerdown", 70, 50, 2));
    canvas.dispatchEvent(finger("pointermove", 60, 50, 2));
    assert.equal(camera.zoom, 1);
  });

  test("never zooms in past MIN_FOVY", () => {
    canvas.dispatchEvent(finger("pointerdown", 50, 50));
    canvas.dispatchEvent(finger("pointerdown", 51, 50, 2));
    canvas.dispatchEvent(finger("pointermove", 100, 50, 2));
    const fovy = 2 * Math.atan(1 / camera.projectionMatrix.elements[5]);
    assert.ok(Math.abs(fovy - MIN_FOVY) < 1e-9);
  });

  test("zooming cancels the first finger's tap and grip, and hides the group", () => {
    canvas.dispatchEvent(finger("pointerdown", 50, 50));
    canvas.dispatchEvent(finger("pointerdown", 60, 50, 2));
    assert.equal(group.visible, false);
    mock.timers.tick(HOLD_MS);
    canvas.dispatchEvent(finger("pointerup", 60, 50, 2));
    canvas.dispatchEvent(finger("pointerup", 50, 50));
    assert.deepEqual(sent, []);
  });

  test("after a zoom, the finger left drives nothing until it lifts", () => {
    canvas.dispatchEvent(finger("pointerdown", 50, 50));
    canvas.dispatchEvent(finger("pointerdown", 60, 50, 2));
    canvas.dispatchEvent(finger("pointermove", 70, 50, 2));
    canvas.dispatchEvent(finger("pointerup", 70, 50, 2));
    canvas.dispatchEvent(finger("pointermove", 90, 90));
    assert.equal(group.visible, false);
    assert.ok(Math.abs(camera.zoom - 2) < 1e-9);
    canvas.dispatchEvent(finger("pointerup", 90, 90));
    assert.deepEqual(sent, []);
    // The next finger is a finger again.
    canvas.dispatchEvent(finger("pointerdown", 50, 50));
    canvas.dispatchEvent(finger("pointerup", 50, 50));
    assert.deepEqual(sent, ["selectstart", "select"]);
  });

  test("zooms out of a press on nothing, without look: orbit", () => {
    nothing = true;
    canvas.dispatchEvent(finger("pointerdown", 50, 50));
    canvas.dispatchEvent(finger("pointermove", 30, 50));
    canvas.dispatchEvent(finger("pointerdown", 50, 50, 2));
    canvas.dispatchEvent(finger("pointermove", 70, 50, 2));
    assert.ok(Math.abs(camera.zoom - 2) < 1e-9);
    assert.equal(group.visible, false);
  });

  test("does not zoom out of a press on something", () => {
    canvas.dispatchEvent(finger("pointerdown", 50, 50));
    canvas.dispatchEvent(finger("pointermove", 30, 50));
    canvas.dispatchEvent(finger("pointerdown", 50, 50, 2));
    canvas.dispatchEvent(finger("pointermove", 60, 50, 2));
    assert.equal(camera.zoom, 1);
    assert.equal(group.visible, true);
  });

  for (const [how, first] of /** @type {const} */ ([
    ["an undecided finger", () => {}],
    [
      "a press on nothing",
      () => {
        nothing = true;
        canvas.dispatchEvent(finger("pointermove", 30, 50));
      },
    ],
  ])) {
    test(`after a zoom out of ${how}, a new second finger starts nothing`, () => {
      canvas.dispatchEvent(finger("pointerdown", 50, 50));
      first();
      canvas.dispatchEvent(finger("pointerdown", 60, 50, 2));
      canvas.dispatchEvent(finger("pointerup", 60, 50, 2));
      canvas.dispatchEvent(finger("pointerdown", 60, 50, 3));
      canvas.dispatchEvent(finger("pointermove", 90, 50, 3));
      assert.equal(camera.zoom, 1);
    });
  }

  test("the zoom stays until the pointer stops, which puts it back", () => {
    canvas.dispatchEvent(finger("pointerdown", 50, 50));
    canvas.dispatchEvent(finger("pointerdown", 60, 50, 2));
    canvas.dispatchEvent(finger("pointermove", 70, 50, 2));
    canvas.dispatchEvent(finger("pointerup", 70, 50, 2));
    canvas.dispatchEvent(finger("pointerup", 50, 50));
    assert.ok(Math.abs(camera.zoom - 2) < 1e-9);
    stop();
    assert.equal(camera.zoom, 1);
  });
});

test("around is refused without look: orbit", () => {
  // @ts-expect-error -- nothing orbits without look: "orbit".
  mouse({}, { around: { x: 0, y: 0, z: 0 } });
});

/**
 * A context with what `mouse(ctx)` reads off one: a renderer with no session
 * drawing to `canvas`, a camera and an interaction manager.
 *
 * @param {HTMLElement} canvas
 */
function pageContext(canvas) {
  const manager = new InteractionManager();
  const xr = Object.assign(document.createElement("div"), { getSession: () => null });
  const renderer = /** @type {THREE.WebGLRenderer} */ (
    /** @type {unknown} */ ({ domElement: canvas, xr })
  );
  const ctx = RendererContext.set(
    CameraContext.set(InteractionContext.set({}, manager), new THREE.PerspectiveCamera()),
    renderer,
  );
  return { ctx, manager, renderer };
}

/**
 * How many `pointerdown` listeners `canvas` has, counted from here on.
 *
 * @param {HTMLElement} canvas
 */
function countPointerDown(canvas) {
  const count = { listeners: 0 };
  const add = canvas.addEventListener.bind(canvas);
  const remove = canvas.removeEventListener.bind(canvas);
  canvas.addEventListener = (/** @type {Parameters<typeof add>} */ ...args) => {
    count.listeners += args[0] === "pointerdown" ? 1 : 0;
    add(...args);
  };
  canvas.removeEventListener = (/** @type {Parameters<typeof remove>} */ ...args) => {
    count.listeners -= args[0] === "pointerdown" ? 1 : 0;
    remove(...args);
  };
  return count;
}

describe("mouse(ctx)", () => {
  test("casts in the cast phase, after what moves the scene in useFrame", () => {
    const canvas = pageCanvas();
    const { ctx, manager, renderer } = pageContext(canvas);
    const events = modelAhead(manager);
    const scene = new THREE.Scene();
    const subscription = mouse(ctx).subscribe((component) => {
      component.addTo(scene);
    });

    canvas.dispatchEvent(pointer("pointermove"));
    // Mounted, and following the mouse.
    assert.equal(scene.children[0]?.visible, true);
    // The early phase only: what `useFrame` callbacks are run in. A cast
    // here would read the matrices before this frame's moves.
    runFrame(renderer, 0, /** @type {XRFrame} */ (/** @type {unknown} */ ({})));
    assert.deepEqual(events, []);
    subscription.unsubscribe();
  });

  test("the mouse mounted last drives the canvas, and the one before takes over when it goes", () => {
    const canvas = pageCanvas();
    canvas.style.touchAction = "pan-y";
    const count = countPointerDown(canvas);
    const { ctx } = pageContext(canvas);
    const scene = new THREE.Scene();
    const first = mouse(ctx).subscribe((component) => component.addTo(scene));
    // Another context on the same canvas, as a child scene would have.
    const second = mouse(InteractionContext.set(ctx, InteractionContext.get(ctx))).subscribe(
      (component) => component.addTo(scene),
    );
    const [older, newer] = scene.children;
    assert.equal(count.listeners, 1);

    canvas.dispatchEvent(pointer("pointermove", 10, 10));
    assert.notDeepEqual(newer?.quaternion.toArray(), [0, 0, 0, 1]);
    assert.deepEqual(older?.quaternion.toArray(), [0, 0, 0, 1]);

    second.unsubscribe();
    // The older one took over, and took the canvas's touch with it.
    assert.equal(count.listeners, 1);
    assert.equal(canvas.style.touchAction, "none");
    canvas.dispatchEvent(pointer("pointermove", 90, 90));
    assert.notDeepEqual(older?.quaternion.toArray(), [0, 0, 0, 1]);

    first.unsubscribe();
    assert.equal(count.listeners, 0);
    // The page's own, through every handover.
    assert.equal(canvas.style.touchAction, "pan-y");
  });

  test("a mouse that stands by and unmounts leaves the one driving alone", () => {
    const canvas = pageCanvas();
    const count = countPointerDown(canvas);
    const { ctx } = pageContext(canvas);
    const scene = new THREE.Scene();
    const first = mouse(ctx).subscribe((component) => component.addTo(scene));
    const second = mouse(ctx).subscribe((component) => component.addTo(scene));
    const newer = scene.children[1];
    canvas.dispatchEvent(pointer("pointermove", 10, 10));
    assert.equal(newer?.visible, true);
    first.unsubscribe();
    // Not stopped and started again, which would hide it until the next move.
    assert.equal(newer?.visible, true);
    assert.equal(count.listeners, 1);
    second.unsubscribe();
    assert.equal(count.listeners, 0);
  });

  test("each canvas has a mouse of its own", () => {
    const one = pageCanvas();
    const other = pageCanvas();
    const counts = [countPointerDown(one), countPointerDown(other)];
    const scene = new THREE.Scene();
    const subscriptions = [one, other].map((canvas) =>
      mouse(pageContext(canvas).ctx).subscribe((component) => component.addTo(scene)),
    );
    assert.deepEqual(
      counts.map((count) => count.listeners),
      [1, 1],
    );
    for (const subscription of subscriptions) {
      subscription.unsubscribe();
    }
  });
});

describe("render()'s pointer option", () => {
  test("left out, mounts the mouse and leaves fingers to the page", () => {
    assert.deepEqual(renderPointer(undefined), { touch: false });
  });

  test("true takes fingers too, an object is as it says, and false is no mouse", () => {
    assert.deepEqual(renderPointer(true), {});
    const orbit = /** @type {const} */ ({ look: "orbit" });
    assert.equal(renderPointer(orbit), orbit);
    assert.equal(renderPointer(false), null);
  });

  test("a mouse the app mounts drives over render()'s, with its own options", () => {
    const canvas = pageCanvas();
    canvas.style.touchAction = "pan-y";
    const count = countPointerDown(canvas);
    const { ctx } = pageContext(canvas);
    const scene = new THREE.Scene();
    // The app's tree: its own mouse, which takes fingers where render()'s
    // default leaves them, so the canvas's touch-action says which drives.
    const app = (/** @type {WeakKey} */ ctx) => addToParent(scene, mouse(ctx, { look: "orbit" }));
    const mounted = mountScene(scene, ctx, app, undefined);
    assert.equal(scene.children.length, 2);
    assert.equal(count.listeners, 1);
    assert.equal(canvas.style.touchAction, "none");
    for (const subscription of mounted) {
      subscription.unsubscribe();
    }
    assert.equal(count.listeners, 0);
    assert.equal(canvas.style.touchAction, "pan-y");
  });
});
