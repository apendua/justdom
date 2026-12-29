import { describe, test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { OVERLAY_RENDER_ORDER, PANEL_PIECES, PIECE_BAND } from "../drawOrder.js";
import { RendererContext } from "../scene.js";
import { countingManager } from "../test/portalHarness.js";
import { withStart } from "../test/rays.js";
import { Curve } from "./curve.js";
import { createPanelHandles, DEFAULT_HANDLE_WIDTH } from "./panelHandles.js";

/**
 * @import {PanelDragOptions} from './panelHandles.js';
 */

const SIDES = ["top", "bottom", "left", "right"];

/**
 * Handles in a context with interactions and a renderer that never draws: a
 * carry needs the one to be pressed and the other to follow the hand.
 *
 * @param {PanelDragOptions} [options]
 * @param {Curve} [curve]
 */
function setup(options, curve) {
  const { manager, ctx: interactive, targets } = countingManager();
  const ctx = RendererContext.set(interactive, /** @type {any} */ ({}));
  const room = new THREE.Group();
  const handles = createPanelHandles(ctx, options, "world", curve);
  room.add(handles.frame);
  const strip = (/** @type {string} */ side) =>
    /** @type {THREE.Object3D} */ (handles.frame.getObjectByName(`panel-handle-${side}`));
  const controller = new THREE.Group();
  /**
   * A press or a release on a strip, by the one hand, as the manager
   * dispatches it: the release carries the start of its press.
   *
   * @param {"selectstart" | "selectend"} type
   * @param {THREE.Object3D} object
   */
  const press = (type, object) => {
    const event = {
      type,
      target: object,
      originalTarget: object,
      controller,
      inputSource: {},
      intersection: { object, point: object.getWorldPosition(new THREE.Vector3()) },
    };
    manager.dispatch(/** @type {any} */ (object), /** @type {any} */ (withStart(event)));
  };
  return { targets, room, handles, strip, press };
}

describe("createPanelHandles", () => {
  test("are out of the raycast until they are laid out", () => {
    const { handles, strip } = setup();
    const group = /** @type {THREE.Object3D} */ (strip("top").parent);
    handles.setShown(true);
    assert.equal(group.visible, false, "a strip is a metre wide until then");
    handles.layout(200, 100, 0.01);
    assert.equal(group.visible, true);
    handles.dispose();
  });

  test("are out of the raycast while nothing of the panel is drawn", () => {
    const { handles, strip } = setup();
    const group = /** @type {THREE.Object3D} */ (strip("top").parent);
    handles.layout(200, 100, 0.01);
    assert.equal(group.visible, false, "laid out, but around nothing");
    handles.setShown(true);
    assert.equal(group.visible, true, "the panel is drawn");
    handles.setShown(false);
    assert.equal(group.visible, false, "and gone again");
    handles.dispose();
  });

  test("draw after every panel and depth-tested, so a panel behind never covers them", () => {
    const { handles } = setup();
    for (const side of SIDES) {
      const bar = /** @type {THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>} */ (
        handles.frame.getObjectByName(`panel-handle-${side}-bar`)
      );
      // Three sorts the transparent pass by `renderOrder` first, and a
      // panel's meshes are in it in the panel's slot.
      assert.ok(
        bar.renderOrder > 95 * PANEL_PIECES * PIECE_BAND,
        `the ${side} bar after 95 panels' slots`,
      );
      assert.ok(bar.renderOrder < OVERLAY_RENDER_ORDER, `and before the cursor`);
      assert.equal(bar.material.depthTest, true, "under what is in front of it");
    }
    handles.dispose();
  });

  test("go along the four edges of a panel centred on the frame", () => {
    const { handles, strip } = setup();
    handles.layout(200, 100, 0.01);
    const half = DEFAULT_HANDLE_WIDTH / 2;
    const at = (/** @type {string} */ side) => strip(side).position.toArray();
    const close = (/** @type {number[]} */ actual, /** @type {number[]} */ expected) =>
      actual.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) < 1e-9, `${actual}`));
    close(at("top"), [0, (50 + half) * 0.01, 0]);
    close(at("bottom"), [0, -(50 + half) * 0.01, 0]);
    close(at("left"), [-(100 + half) * 0.01, 0, 0]);
    close(at("right"), [(100 + half) * 0.01, 0, 0]);
    assert.ok(Math.abs(strip("top").scale.x - 2) < 1e-9, "as long as the panel is wide");
    assert.ok(Math.abs(strip("left").scale.y - 1) < 1e-9, "as long as the panel is tall");
    handles.dispose();
  });

  test("take `handleWidth` for the strips' width", () => {
    const { handles, strip } = setup({ handleWidth: 30 });
    handles.layout(200, 100, 0.01);
    assert.ok(Math.abs(strip("top").scale.y - 0.3) < 1e-9);
    handles.dispose();
  });

  test("show in full while the panel is held, and go when it is put down", () => {
    const { handles, strip, press } = setup();
    handles.layout(200, 100, 0.01);
    const bar = /** @type {THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>} */ (
      handles.frame.getObjectByName("panel-handle-left-bar")
    );
    press("selectstart", strip("left"));
    assert.ok(bar.visible, "held, the strips show");
    press("selectend", strip("left"));
    assert.equal(bar.visible, false, "put down, and no ray on it");
    handles.dispose();
  });

  test("say when the panel is put down", () => {
    let putDown = 0;
    const { handles, strip, press } = setup({ onPutDown: () => putDown++ });
    handles.layout(200, 100, 0.01);
    press("selectstart", strip("top"));
    assert.equal(putDown, 0, "not while it is held");
    press("selectend", strip("top"));
    assert.equal(putDown, 1);
    handles.dispose();
  });

  test("take themselves and their frame down", () => {
    const { targets, room, handles, strip } = setup();
    handles.layout(200, 100, 0.01);
    const top = strip("top");
    assert.ok(targets.has(top), "a ray target while up");
    handles.dispose();
    assert.equal(targets.has(top), false);
    assert.equal(room.children.length, 0, "the frame has left the room");
  });

  describe("on a curved panel", () => {
    /** The panel's sides in px, and where the strips' middles are across it. */
    const [WIDTH, HEIGHT] = [400, 200];
    const HALF = DEFAULT_HANDLE_WIDTH / 2;

    /** @param {number} arc In radians. */
    function setupBent(arc) {
      let radius = WIDTH / arc;
      const curve = new Curve(new THREE.Object3D(), () => radius);
      const bent = setup({}, curve);
      const layout = (/** @type {number} */ width) => {
        curve.resize(width);
        bent.handles.layout(width, HEIGHT, 0.01);
        bent.handles.setShown(true);
        bent.room.updateMatrixWorld(true);
      };
      layout(WIDTH);
      /**
       * A point of the panel's surface in the room.
       *
       * @param {number} x
       * @param {number} y
       */
      const drawn = (x, y) => {
        const at = curve.bend(new THREE.Vector3(x, y, 0));
        return new THREE.Vector3(at.x - WIDTH / 2, HEIGHT / 2 - at.y, -at.z).multiplyScalar(0.01);
      };
      const eye = new THREE.Vector3(0.1, 0.2, (0.9 * WIDTH) / arc / 100);
      /** What a ray from inside the curve meets. @param {THREE.Vector3} at */
      const cast = (at) => {
        const ray = new THREE.Raycaster(eye, at.clone().sub(eye).normalize());
        // The manager casts at the strips alone, and the bars are not shown.
        return ray.intersectObject(bent.room).filter(({ object }) => object.visible);
      };
      const setRadius = (/** @type {number} */ next) => {
        radius = next;
      };
      return { ...bent, layout, drawn, cast, setRadius };
    }

    for (const arc of [Math.PI / 2, Math.PI]) {
      test(`the strips above and below follow a bend of ${arc.toFixed(2)}`, () => {
        const { handles, drawn, cast } = setupBent(arc);
        for (const [side, y] of /** @type {const} */ ([
          ["top", -HALF],
          ["bottom", HEIGHT + HALF],
        ])) {
          for (const x of [3, 100, 200, 300, 397]) {
            const at = drawn(x, y);
            const [hit] = cast(at);
            assert.equal(hit?.object.name, `panel-handle-${side}`, `at ${x}`);
            // Within the chord of a column, 0.6 px at half a turn.
            assert.ok(hit.point.distanceTo(at) < 0.012, `${hit.point.distanceTo(at)} at ${x}`);
          }
        }
        handles.dispose();
      });

      test(`the strips at the sides go on from the edges of a bend of ${arc.toFixed(2)}`, () => {
        const { handles, strip, drawn, cast } = setupBent(arc);
        for (const [side, edge, inside] of /** @type {const} */ ([
          ["left", 0, 0.01],
          ["right", WIDTH, WIDTH - 0.01],
        ])) {
          const at = drawn(edge, HEIGHT / 2);
          const along = at
            .clone()
            .sub(drawn(inside, HEIGHT / 2))
            .normalize();
          const middle = at.addScaledVector(along, HALF * 0.01);
          assert.ok(strip(side).position.distanceTo(middle) < 1e-5);
          assert.equal(cast(middle)[0]?.object.name, `panel-handle-${side}`);
          const bar = handles.frame.getObjectByName(`panel-handle-${side}-bar`);
          assert.deepEqual(bar?.position, strip(side).position);
          assert.equal(bar?.rotation.y, strip(side).rotation.y);
        }
        handles.dispose();
      });
    }

    test("the bars above and below are bent with their strips", () => {
      const { handles, drawn } = setupBent(Math.PI / 2);
      const bar = /** @type {THREE.Mesh} */ (handles.frame.getObjectByName("panel-handle-top-bar"));
      const position = bar.geometry.getAttribute("position");
      // Its first corner, 0.4 of the panel long and 4 px thick.
      const corner = new THREE.Vector3().fromBufferAttribute(position, 0);
      const expected = drawn(0.3 * WIDTH, -HALF - 2);
      assert.ok(bar.localToWorld(corner).distanceTo(expected) < 1e-6);
      handles.dispose();
    });

    test("the strips follow the panel's width", () => {
      const { handles, layout, strip } = setupBent(Math.PI / 2);
      const { geometry } = /** @type {THREE.Mesh} */ (strip("top"));
      geometry.computeBoundingBox();
      const wide = /** @type {THREE.Box3} */ (geometry.boundingBox).max.x;
      layout(WIDTH / 2);
      geometry.computeBoundingBox();
      assert.ok(/** @type {THREE.Box3} */ (geometry.boundingBox).max.x < 0.6 * wide);
      handles.dispose();
    });

    test("the strips follow the radius at the same width", () => {
      const { handles, layout, drawn, setRadius } = setupBent(Math.PI / 4);
      setRadius(WIDTH / (Math.PI / 2));
      layout(WIDTH);
      const strip = /** @type {THREE.Mesh} */ (handles.frame.getObjectByName("panel-handle-top"));
      const corner = new THREE.Vector3().fromBufferAttribute(
        strip.geometry.getAttribute("position"),
        0,
      );
      assert.ok(strip.localToWorld(corner).distanceTo(drawn(0, -2 * HALF)) < 1e-6);
      handles.dispose();
    });

    for (const side of SIDES) {
      test(`the ${side} strip carries the panel`, () => {
        let putDown = 0;
        const curve = new Curve(new THREE.Object3D(), 300);
        curve.resize(WIDTH);
        const { handles, strip, press } = setup({ onPutDown: () => putDown++ }, curve);
        handles.layout(WIDTH, HEIGHT, 0.01);
        press("selectstart", strip(side));
        const bar = handles.frame.getObjectByName(`panel-handle-${side}-bar`);
        assert.equal(bar?.visible, true);
        press("selectend", strip(side));
        assert.equal(putDown, 1);
        handles.dispose();
      });
    }
  });

  for (const side of SIDES) {
    test(`name the ${side} strip and its bar`, () => {
      const { handles, strip } = setup();
      assert.ok(strip(side));
      assert.ok(handles.frame.getObjectByName(`panel-handle-${side}-bar`));
      handles.dispose();
    });
  }
});
