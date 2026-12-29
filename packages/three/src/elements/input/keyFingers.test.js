import { afterEach, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import "../../test/layoutOffsets.js";
import { clientRect } from "justdom-mirror/testing";
import { KEY_ATTRIBUTE } from "justdom-mirror/page";
import { InteractionContext } from "../../interactions.js";
import { mouse } from "../../mouse.js";
import { CameraContext, RendererContext } from "../../scene.js";
import { pagePanel } from "../../test/pagePanel.js";
import { rayHand } from "../../test/rayHand.js";
import { isHandOnKey } from "../../keys.js";

/**
 * Two keys and a control that is none, side by side, each 100 px wide, on
 * the root's 400 by 300, with a label in the first key.
 */
const PAGE = [
  {
    id: "left",
    style: "cursor: pointer; background: red",
    at: /** @type {const} */ ([0, 0, 100, 300]),
    children: [
      { id: "label", style: "background: white", at: /** @type {const} */ ([20, 20, 60, 260]) },
    ],
  },
  {
    id: "right",
    style: "cursor: pointer; background: blue",
    at: /** @type {const} */ ([100, 0, 100, 300]),
  },
  {
    id: "menu",
    style: "cursor: pointer; background: green",
    at: /** @type {const} */ ([200, 0, 100, 300]),
  },
];

describe("fingers on a panel's keys, through mouse(ctx)", () => {
  /** @type {Awaited<ReturnType<typeof pagePanel>>} */
  let page;
  /** @type {HTMLCanvasElement} */
  let canvas;
  /** @type {THREE.Scene} */
  let scene;
  /** @type {{ unsubscribe(): void }} */
  let mounted;
  /** @type {string[]} */
  let heard;

  beforeEach(async () => {
    page = await pagePanel(PAGE, {
      decorate: (element, { id }) => {
        if (id === "left" || id === "right") {
          element.setAttribute(KEY_ATTRIBUTE, "");
        }
      },
    });
    heard = [];
    /** @type {Map<number, number>} */
    const names = new Map();
    for (const id of ["left", "right", "menu"]) {
      for (const type of /** @type {const} */ (["pointerdown", "pointerup", "pointercancel"])) {
        page.get(id).addEventListener(type, (event) => {
          // The rays numbered in the order the page hears of them.
          const { pointerId } = event;
          names.set(pointerId, names.get(pointerId) ?? names.size + 1);
          heard.push(`${id} ${type} ${names.get(pointerId)}`);
        });
      }
    }
    // A camera that sees the root and no more, so that the canvas's px are
    // the page's.
    page.scene.updateMatrixWorld(true);
    const near = page.panel.localToWorld(new THREE.Vector3(0, 0, 0));
    const far = page.panel.localToWorld(new THREE.Vector3(400, 300, 0));
    const width = Math.abs(far.x - near.x);
    const height = Math.abs(far.y - near.y);
    const camera = new THREE.OrthographicCamera(
      -width / 2,
      width / 2,
      height / 2,
      -height / 2,
      0.01,
      10,
    );
    camera.position.set((near.x + far.x) / 2, (near.y + far.y) / 2, near.z + 1);
    camera.updateMatrixWorld(true);
    canvas = document.createElement("canvas");
    canvas.getBoundingClientRect = () => clientRect(0, 0, 400, 300);
    // The test's document captures only the mouse's pointer.
    canvas.setPointerCapture = () => {};
    document.body.append(canvas);
    const xr = Object.assign(document.createElement("div"), { getSession: () => null });
    const ctx = RendererContext.set(
      CameraContext.set(
        InteractionContext.set({}, page.manager),
        /** @type {THREE.PerspectiveCamera} */ (/** @type {unknown} */ (camera)),
      ),
      /** @type {THREE.WebGLRenderer} */ (/** @type {unknown} */ ({ domElement: canvas, xr })),
    );
    scene = new THREE.Scene();
    mounted = mouse(ctx).subscribe((component) => component.addTo(scene));
  });

  afterEach(() => {
    mounted.unsubscribe();
    page.portal.disconnect();
    page.root.remove();
    canvas.remove();
  });

  /**
   * @param {string} type
   * @param {number} clientX
   * @param {number} id
   * @param {number} [clientY]
   */
  const finger = (type, clientX, id, clientY = 150) =>
    canvas.dispatchEvent(
      Object.assign(new Event(type, { bubbles: true }), {
        clientX,
        clientY,
        button: 0,
        pointerType: "touch",
        pointerId: id,
        isPrimary: id === 1,
      }),
    );

  test("two keys are held at once, each until its own finger lifts", () => {
    finger("pointerdown", 50, 1);
    finger("pointerdown", 150, 2);
    assert.deepEqual(heard, ["left pointerdown 1", "right pointerdown 2"]);
    finger("pointerup", 50, 1);
    finger("pointerup", 150, 2);
    assert.deepEqual(heard.slice(2), ["left pointerup 1", "right pointerup 2"]);
  });

  test("a key is tapped again and again while another is held", () => {
    finger("pointerdown", 150, 1);
    for (const id of [2, 3]) {
      finger("pointerdown", 50, id);
      finger("pointerup", 50, id);
    }
    assert.deepEqual(heard, [
      "right pointerdown 1",
      "left pointerdown 2",
      "left pointerup 2",
      "left pointerdown 2",
      "left pointerup 2",
    ]);
  });

  test("a second finger off the keys presses nothing, though the first is on one", () => {
    finger("pointerdown", 50, 1);
    finger("pointerdown", 250, 2);
    finger("pointerup", 250, 2);
    assert.deepEqual(heard, ["left pointerdown 1"]);
  });

  test("an unmount takes the further fingers' groups off the scene", () => {
    finger("pointerdown", 50, 1);
    finger("pointerdown", 150, 2);
    assert.deepEqual(
      scene.children.map(({ name }) => name),
      ["mouse", "finger"],
    );
    mounted.unsubscribe();
    assert.ok(!scene.children.some(({ name }) => name === "finger"));
    assert.equal(heard.at(-1), "right pointercancel 2");
  });
});

test("isHandOnKey says which hand's ray is on a key, and forgets a panel that went", async () => {
  const page = await pagePanel(PAGE, {
    decorate: (element, { id }) => {
      if (id === "left" || id === "right") {
        element.setAttribute(KEY_ATTRIBUTE, "");
      }
    },
  });
  /** @param {XRHandedness} handedness */
  const hand = (handedness) =>
    rayHand(page.manager, /** @type {XRInputSource} */ ({ handedness, gamepad: undefined }));
  const right = hand("right");
  const left = hand("left");
  right.aim(page.panel, 50, 150);
  left.aim(page.panel, 250, 150);
  // On the menu, a control that is no key, beside the other hand's key.
  assert.deepEqual([isHandOnKey("right"), isHandOnKey("left")], [true, false]);
  left.aim(page.panel, 150, 150);
  right.turnAway();
  assert.deepEqual([isHandOnKey("right"), isHandOnKey("left")], [false, true]);
  page.portal.disconnect();
  page.root.remove();
  assert.equal(isHandOnKey("left"), false);
});
