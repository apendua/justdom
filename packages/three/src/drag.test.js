import { describe, test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { Derived } from "justdom-signal";
import { InteractionContext, InteractionManager } from "./interactions.js";
import { RendererContext, runFrame } from "./scene.js";
import { $ } from "./operators.js";
import { drag } from "./drag.js";
import { isHandOnDraggable, isOnDraggable } from "./draggables.js";
import { rayHand } from "./test/rayHand.js";

/**
 * @import { XREventMap, DragEvent, DragEndEvent } from "./core.js";
 * @import { DragOptions } from "./drag.js";
 */

/**
 * A hand at the origin, looking down -Z, which is all
 * `Raycaster.setFromXRController` reads off it.
 *
 * @returns {THREE.XRTargetRaySpace}
 */
function hand() {
  const controller = new THREE.Object3D();
  controller.updateMatrixWorld();
  return /** @type {THREE.XRTargetRaySpace} */ (/** @type {unknown} */ (controller));
}

/**
 * @param {THREE.Object3D} controller
 * @param {"selectstart" | "selectend" | "squeezestart" | "squeezeend"} type
 */
function press(controller, type) {
  controller.dispatchEvent(/** @type {any} */ ({ type, data: {} }));
}

/**
 * A unit box straight ahead of the hands, mounted under a board through `$`
 * the way a scene mounts it, with the drag on it and two hands wired to the
 * manager. The board listens for the presses too, to say which of them got
 * past the box.
 *
 * @param {DragOptions} [options]
 */
function setup(options) {
  const manager = new InteractionManager();
  const left = hand();
  const right = hand();
  const subscriptions = [
    manager.addController(left, () => () => {}).subscribe(),
    manager.addController(right, () => () => {}).subscribe(),
  ];
  // Frames are asked for while the box is held; nobody has to emit them.
  const renderer = /** @type {any} */ ({});
  const ctx = RendererContext.set(InteractionContext.set({}, manager), renderer);
  const { draggable, held } = drag(ctx, options);

  const board = /** @type {THREE.Object3D<XREventMap>} */ (
    /** @type {unknown} */ (new THREE.Group())
  );
  const box = /** @type {THREE.Object3D<XREventMap>} */ (
    /** @type {unknown} */ (
      new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial())
    )
  );
  box.position.set(0, 0, -5);
  manager.add(box);

  /** @type {string[]} */
  const events = [];
  /** @type {(DragEvent | DragEndEvent)[]} */
  const details = [];
  for (const type of /** @type {const} */ (["dragstart", "dragend"])) {
    box.addEventListener(type, (event) => {
      events.push(type);
      details.push(event);
    });
  }
  for (const type of /** @type {const} */ (["selectstart", "selectend"])) {
    board.addEventListener(type, () => events.push(`board:${type}`));
  }

  // Mounted on its own, so a test can take it out of the scene while the
  // board and the hands stay.
  const boxSubscription = $(box, [draggable()]).subscribe((component) => {
    component.addTo(board);
    board.updateMatrixWorld(true);
  });

  return {
    manager,
    left,
    right,
    board,
    box,
    events,
    details,
    held,
    /** One frame of the loop, which is when a held object says where it is. */
    frame: () => runFrame(renderer, 0, /** @type {any} */ ({})),
    unmount: () => boxSubscription.unsubscribe(),
    dispose: () => {
      boxSubscription.unsubscribe();
      for (const subscription of subscriptions) {
        subscription.unsubscribe();
      }
    },
  };
}

describe("drag", () => {
  test("a press picks the object up and the same hand's release puts it back", () => {
    const { left, board, box, events, details, held, dispose } = setup();

    press(left, "selectstart");
    assert.strictEqual(box.parent, left);
    assert.deepEqual(events, ["dragstart"]);
    assert.strictEqual(held()?.controller, left);
    assert.equal(held()?.button, "select");

    // Carried somewhere else before it is let go.
    left.position.set(1, 2, 3);
    left.updateMatrixWorld(true);

    press(left, "selectend");
    assert.strictEqual(box.parent, board);
    assert.deepEqual(events, ["dragstart", "dragend"]);
    assert.equal(held(), null);

    // Put back where it is in the room, not where it was — and the release
    // says where that is.
    assert.deepEqual(box.position, new THREE.Vector3(1, 2, -2));
    assert.ok(details[1].matrixWorld.equals(box.matrixWorld));
    assert.strictEqual(details[1].controller, left);

    // Unless the scene asks for it back where it was.
    /** @type {DragEndEvent} */ (details[1]).reset();
    assert.deepEqual(box.position, new THREE.Vector3(0, 0, -5));
    dispose();
  });

  test("the presses it takes never reach what is behind", () => {
    const { left, events, dispose } = setup();
    press(left, "selectstart");
    press(left, "selectend");
    assert.deepEqual(events, ["dragstart", "dragend"]);
    dispose();
  });

  test("the other hand can take it over, and only that hand's release ends the drag", () => {
    const { left, right, board, box, events, held, dispose } = setup();

    press(left, "selectstart");
    press(right, "selectstart");
    assert.strictEqual(box.parent, right);
    assert.strictEqual(held()?.controller, right);
    // One drag, not two.
    assert.deepEqual(events, ["dragstart"]);

    // The first hand letting go changes nothing, and nothing behind hears of it.
    press(left, "selectend");
    assert.strictEqual(box.parent, right);
    assert.deepEqual(events, ["dragstart"]);

    press(right, "selectend");
    assert.strictEqual(box.parent, board);
    assert.deepEqual(events, ["dragstart", "dragend"]);
    dispose();
  });

  test("it goes back where it came from, not to the hand it was taken over from", () => {
    const { left, right, board, box, dispose } = setup();
    press(left, "selectstart");
    press(right, "selectstart");
    press(left, "selectend");
    press(right, "selectend");
    assert.strictEqual(box.parent, board);
    assert.deepEqual(box.position, new THREE.Vector3(0, 0, -5));
    dispose();
  });

  test("the same hand's other button changes nothing", () => {
    const { left, board, box, events, held, dispose } = setup({
      buttons: ["select", "squeeze"],
    });

    press(left, "squeezestart");
    assert.equal(held()?.button, "squeeze");

    press(left, "selectstart");
    press(left, "selectend");
    assert.strictEqual(box.parent, left);
    assert.equal(held()?.button, "squeeze");
    assert.deepEqual(events, ["dragstart"]);

    press(left, "squeezeend");
    assert.strictEqual(box.parent, board);
    assert.deepEqual(events, ["dragstart", "dragend"]);
    dispose();
  });

  test("a handover keeps the drag whichever button the new hand used", () => {
    const { left, right, board, box, details, held, dispose } = setup({
      buttons: ["select", "squeeze"],
    });

    press(left, "squeezestart");
    press(right, "selectstart");
    assert.strictEqual(box.parent, right);
    assert.equal(held()?.button, "select");

    press(right, "selectend");
    assert.strictEqual(box.parent, board);
    // The release reports the hand and button that actually let go.
    assert.strictEqual(details[1].controller, right);
    assert.equal(details[1].button, "select");
    dispose();
  });

  test("a button it is not taken with is left alone", () => {
    const { left, box, events, dispose } = setup();
    press(left, "squeezestart");
    press(left, "squeezeend");
    assert.strictEqual(box.parent?.type, "Group");
    assert.deepEqual(events, []);
    dispose();
  });

  test("disabled, a press passes through to what is behind", () => {
    const { left, board, box, events, dispose } = setup({ enabled: false });
    press(left, "selectstart");
    press(left, "selectend");
    assert.strictEqual(box.parent, board);
    assert.deepEqual(events, ["board:selectstart", "board:selectend"]);
    dispose();
  });

  test("being disabled mid-drag does not strand the object on the hand", () => {
    let enabled = true;
    const { left, board, box, events, dispose } = setup({ enabled: () => enabled });
    press(left, "selectstart");
    enabled = false;
    press(left, "selectend");
    assert.strictEqual(box.parent, board);
    assert.deepEqual(events, ["dragstart", "dragend"]);
    dispose();
  });

  test("a press it refused is not followed by a release it takes", () => {
    let enabled = false;
    const { left, board, box, events, dispose } = setup({ enabled: () => enabled });
    press(left, "selectstart");
    // Enabled again while the trigger is down: the release belongs to the
    // press that went through to the board, and goes there too.
    enabled = true;
    press(left, "selectend");
    assert.strictEqual(box.parent, board);
    assert.deepEqual(events, ["board:selectstart", "board:selectend"]);
    dispose();
  });

  test("a press it refused mid-drag goes through with its release", () => {
    let enabled = true;
    const { manager, left, right, board, box, events, held, dispose } = setup({
      enabled: () => enabled,
    });
    press(left, "selectstart");
    // Held, the box hangs from the hand, and nothing is behind it to hear
    // what goes through; the manager says whether anything stopped it.
    /** @type {Record<string, any>} */
    const heard = {};
    for (const type of /** @type {const} */ (["selectstart", "selectend"])) {
      box.addEventListener(type, (event) => {
        heard[type] = event;
      });
    }
    enabled = false;
    // The other hand cannot take it over now, so its press goes on, and so
    // does the release that ends that press.
    press(right, "selectstart");
    press(right, "selectend");
    assert.strictEqual(held()?.controller, left);
    assert.equal(manager.isStopped(heard.selectstart), false, "the press went on");
    assert.equal(manager.isStopped(heard.selectend), false, "and so did its release");
    press(left, "selectend");
    assert.strictEqual(box.parent, board);
    assert.deepEqual(events, ["dragstart", "dragend"]);
    dispose();
  });

  test("held() is reactive", () => {
    const { left, held, dispose } = setup();
    const holder = new Derived(() => held()?.controller ?? null);
    assert.equal(holder.get(), null);
    press(left, "selectstart");
    assert.strictEqual(holder.get(), left);
    press(left, "selectend");
    assert.equal(holder.get(), null);
    dispose();
  });

  test("a hand that disconnects while holding it lets it go where it is", () => {
    // At the end of a session three disconnects every hand and sends no
    // release; an object still on the hand would stay on a hidden
    // controller into the next session.
    const { left, board, box, events, held, dispose } = setup();
    press(left, "selectstart");
    left.position.set(1, 2, 3);
    left.updateMatrixWorld(true);

    left.dispatchEvent(/** @type {any} */ ({ type: "disconnected", data: {} }));
    assert.strictEqual(box.parent, board);
    assert.deepEqual(box.position, new THREE.Vector3(1, 2, -2));
    assert.deepEqual(events, ["dragstart", "dragend"]);
    assert.equal(held(), null);
    dispose();
  });

  test("says where it is once a frame while held, with one event for the hold", () => {
    const { left, box, frame, dispose } = setup();
    /** @type {DragEvent[]} */
    const moves = [];
    box.addEventListener("dragmove", (event) => moves.push(event));
    press(left, "selectstart");
    frame();
    frame();
    assert.equal(moves.length, 2);
    assert.strictEqual(moves[0], moves[1], "nothing made per frame");
    assert.strictEqual(moves[0].matrixWorld, box.matrixWorld, "and the matrix is the live one");
    assert.strictEqual(moves[0].controller, left);
    press(left, "selectend");
    frame();
    assert.equal(moves.length, 2);
    dispose();
  });

  test("taken out of the scene while held, its release does not reach the board", () => {
    // The press stopped at the box, so the board never heard it, and the
    // box's listeners went with it: the release still stops where the
    // press did.
    const { left, box, events, unmount, dispose } = setup();
    press(left, "selectstart");
    unmount();
    assert.equal(box.parent, null);
    press(left, "selectend");
    assert.deepEqual(events, ["dragstart"]);
    dispose();
  });

  test("taken out of the scene while held, it leaves the hand too", () => {
    const { left, box, held, dispose } = setup();
    press(left, "selectstart");
    assert.strictEqual(box.parent, left);
    dispose();
    assert.equal(box.parent, null);
    assert.equal(held(), null);
  });

  test("isHandOnDraggable says whether a hand's ray is on what the trigger would pick up", () => {
    const manager = new InteractionManager();
    const renderer = /** @type {any} */ ({});
    const ctx = RendererContext.set(InteractionContext.set({}, manager), renderer);
    let movable = true;
    const { draggable } = drag(ctx, { enabled: () => movable });
    const { draggable: squeezable } = drag(ctx, { buttons: ["squeeze"] });

    /** A unit box 5 ahead of a hand at the origin, `x` to its right. */
    const box = (/** @type {number} */ x) => {
      const mesh = /** @type {THREE.Object3D<XREventMap>} */ (
        /** @type {unknown} */ (
          new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial())
        )
      );
      mesh.position.set(x, 0, -5);
      mesh.updateMatrixWorld();
      manager.add(mesh);
      return mesh;
    };
    // The trigger's drag ahead of the hands, and one only the grip starts
    // beside it, under a group the ray meets through its child.
    const ahead = box(0);
    const group = /** @type {THREE.Object3D<XREventMap>} */ (
      /** @type {unknown} */ (new THREE.Group())
    );
    const beside = box(3);
    group.add(beside);
    const mounted = [$(ahead, [draggable()]).subscribe(), $(group, [squeezable()]).subscribe()];

    const right = rayHand(manager, /** @type {XRInputSource} */ ({ handedness: "right" }));
    const left = rayHand(manager, /** @type {XRInputSource} */ ({ handedness: "left" }));
    right.frame();
    left.turnAway();
    assert.deepEqual([isHandOnDraggable("right"), isHandOnDraggable("left")], [true, false]);

    // Not while its drag would refuse the press.
    movable = false;
    assert.equal(isHandOnDraggable("right"), false);
    movable = true;

    // Nor on a drag the grip starts, which no trigger picks up.
    right.controller.position.set(3, 0, 0);
    right.controller.updateMatrixWorld();
    right.controller.dispatchEvent(/** @type {never} */ ({ type: "move" }));
    right.frame();
    assert.equal(isHandOnDraggable("right"), false);

    // Nor once the drag is taken out of the scene, nor once the hand goes.
    right.controller.position.set(0, 0, 0);
    right.controller.updateMatrixWorld();
    right.controller.dispatchEvent(/** @type {never} */ ({ type: "move" }));
    right.frame();
    assert.equal(isHandOnDraggable("right"), true);
    mounted[0].unsubscribe();
    assert.equal(isHandOnDraggable("right"), false);
    mounted[0] = $(ahead, [draggable()]).subscribe();
    assert.equal(isHandOnDraggable("right"), true);
    right.remove();
    assert.equal(isHandOnDraggable("right"), false);

    left.remove();
    for (const subscription of mounted) {
      subscription.unsubscribe();
    }
  });

  test("a press passes a drag that is not enabled, to an enabled one above it", () => {
    const renderer = /** @type {any} */ ({});
    const ctx = RendererContext.set(InteractionContext.set({}, new InteractionManager()), renderer);
    let outerEnabled = true;
    const inner = drag(ctx, { enabled: false });
    const outer = drag(ctx, { enabled: () => outerEnabled });
    const group = /** @type {THREE.Object3D<XREventMap>} */ (
      /** @type {unknown} */ (new THREE.Group())
    );
    const mesh = /** @type {THREE.Object3D<XREventMap>} */ (
      /** @type {unknown} */ (new THREE.Object3D())
    );
    group.add(mesh);
    const mounted = [
      $(group, [outer.draggable()]).subscribe(),
      $(mesh, [inner.draggable()]).subscribe(),
    ];
    assert.equal(isOnDraggable(mesh), true);
    outerEnabled = false;
    assert.equal(isOnDraggable(mesh), false);
    for (const subscription of mounted) {
      subscription.unsubscribe();
    }
  });
});
