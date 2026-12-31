import { describe, test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createDepthClear } from "./blocker.js";

/**
 * A renderer as far as a layer's clear reads one: its frame count, its
 * depth clear, the two hands' spaces and the draw call, each of which keeps
 * a record.
 */
function stubRenderer() {
  const grips = [new THREE.Group(), new THREE.Group()];
  const hands = [new THREE.Group(), new THREE.Group()];
  // The scene they hang in, as `render.js` adds them.
  const scene = new THREE.Scene();
  scene.add(...grips, ...hands);
  /** @type {{ object: THREE.Object3D, material: THREE.Material, camera: THREE.Camera }[]} */
  const draws = [];
  let clears = 0;
  const renderer = {
    info: { render: { frame: 1 } },
    clearDepth: () => {
      clears += 1;
    },
    xr: {
      getControllerGrip: (/** @type {number} */ index) => grips[index],
      getHand: (/** @type {number} */ index) => hands[index],
    },
    renderBufferDirect: (
      /** @type {THREE.Camera} */ camera,
      /** @type {THREE.Scene} */ _scene,
      /** @type {THREE.BufferGeometry} */ _geometry,
      /** @type {THREE.Material} */ material,
      /** @type {THREE.Object3D} */ object,
    ) => {
      draws.push({ object, material, camera });
    },
  };
  return { renderer, scene, grips, hands, draws, clears: () => clears };
}

/**
 * Run a clear of `layer` as three would, in its place in the draw order.
 *
 * @param {ReturnType<typeof stubRenderer>} stub
 * @param {"overlay" | "hud"} layer
 * @param {THREE.Camera} camera
 * @param {THREE.Scene} [scene] The scene being drawn, the hands' own unless
 *   given.
 */
function runClear(stub, layer, camera, scene = stub.scene) {
  const clear = createDepthClear(layer);
  clear.onBeforeRender(
    /** @type {any} */ (stub.renderer),
    scene,
    camera,
    clear.geometry,
    /** @type {THREE.Material} */ (clear.material),
    // Three passes null for a whole mesh; the typings call it a `Group`.
    /** @type {THREE.Group} */ (/** @type {unknown} */ (null)),
  );
}

const opaque = () => new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());

describe("the hands in front of the overlays", () => {
  test("the overlays' clear draws every shown opaque mesh of the hands into depth alone", () => {
    const stub = stubRenderer();
    const controller = opaque();
    const inside = opaque();
    controller.add(inside);
    stub.grips[0].add(controller);
    const finger = opaque();
    stub.hands[1].add(finger);
    // Left out: a translucent part, which writes no depth of its own, and a
    // part that is not shown, or whose parent is not.
    stub.grips[1].add(
      new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ transparent: true })),
    );
    const hidden = opaque();
    hidden.visible = false;
    stub.grips[1].add(hidden);
    stub.hands[0].visible = false;
    stub.hands[0].add(opaque());

    const eye = new THREE.PerspectiveCamera();
    runClear(stub, "overlay", eye);

    assert.equal(stub.clears(), 1, "cleared");
    assert.deepEqual(
      stub.draws.map((draw) => draw.object),
      [controller, inside, finger],
    );
    for (const draw of stub.draws) {
      assert.equal(draw.material.colorWrite, false, "no colour");
      assert.equal(draw.material.depthWrite, true, "depth");
      assert.equal(draw.camera, eye);
    }
    // Placed for the eye it is drawn for, as three places what it draws.
    const expected = new THREE.Matrix4().multiplyMatrices(
      eye.matrixWorldInverse,
      controller.matrixWorld,
    );
    assert.ok(controller.modelViewMatrix.equals(expected));
  });

  test("draws with a material whose program neither fog nor tone mapping changes", () => {
    // Three gives a material a new program when the scene's fog or the
    // renderer's tone mapping changes, unless `fog` and `toneMapped` are
    // off; the depth-only draw is outside the scene, so nothing compiles
    // it ahead, and each change linked a program inside a frame.
    const stub = stubRenderer();
    stub.hands[0].add(opaque());
    runClear(stub, "overlay", new THREE.PerspectiveCamera());
    assert.equal(stub.draws.length, 1);
    const material = /** @type {THREE.MeshBasicMaterial} */ (stub.draws[0].material);
    assert.equal(material.fog, false);
    assert.equal(material.toneMapped, false);
  });

  test("once for each eye of a frame, with the clear", () => {
    // A second overlay's clear in the same eye clears nothing, and draws no
    // hand again either.
    const stub = stubRenderer();
    stub.grips[0].add(opaque());
    const left = new THREE.PerspectiveCamera();
    const right = new THREE.PerspectiveCamera();
    runClear(stub, "overlay", left);
    runClear(stub, "overlay", left);
    runClear(stub, "overlay", right);
    assert.equal(stub.clears(), 2);
    assert.deepEqual(
      stub.draws.map((draw) => draw.camera),
      [left, right],
    );
  });

  test("a clear drawn in another scene, such as a drag's ghost, draws no hand", () => {
    const stub = stubRenderer();
    stub.grips[0].add(opaque());
    stub.hands[1].add(opaque());
    runClear(stub, "overlay", new THREE.OrthographicCamera(), new THREE.Scene());
    assert.equal(stub.clears(), 1, "cleared");
    assert.equal(stub.draws.length, 0);
  });

  test("the HUD's clear draws no hand: a HUD panel draws over everything", () => {
    const stub = stubRenderer();
    stub.grips[0].add(opaque());
    runClear(stub, "hud", new THREE.PerspectiveCamera());
    assert.equal(stub.clears(), 1, "cleared");
    assert.equal(stub.draws.length, 0);
  });
});
