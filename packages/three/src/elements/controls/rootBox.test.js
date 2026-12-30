/**
 * The box of a panel's root, drawn for a panel given `ownBox`
 * (`rootBox.js`), through a whole portal: that it is drawn under the content
 * and follows the element, that a ray goes past it to the panel's
 * background, that it bends with the panel, and that a root with nothing
 * in it is a panel.
 */

import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { clientRect } from "justdom-mirror/testing";
import { isDraw } from "../../drawOrder.js";
import { isBlocker } from "../blocker.js";
import { getPanel, hitElement } from "../input/dragAndDrop.js";
import { BOX_BUCKET_BIAS, UNBATCHED_BOX_BIAS } from "../paint/boxBatch.js";
import { isBent } from "../curve.js";
import { LIT_ATTRIBUTE } from "./div.js";
import { drawn, draws } from "../../test/batchBuffers.js";
import { pagePanel } from "../../test/pagePanel.js";
import {
  countingManager,
  createPortal,
  drain,
  nextMacrotask,
  settle,
} from "../../test/portalHarness.js";
import { stubCanvas } from "../../test/stubCanvas.js";

/**
 * @import { PortalOptions } from "../portal/portal.js";
 */

const CARD = "background-color: rgb(255, 0, 0)";
const CHILD = /** @type {const} */ ({
  id: "child",
  style: "position: absolute; background-color: rgb(0, 0, 255)",
  at: [40, 40, 90, 60],
});

/**
 * Every box the panel's batch draws, in the order it draws them.
 *
 * @param {THREE.Object3D} panel
 */
function boxes(panel) {
  return draws(panel).flatMap((draw) =>
    Array.from({ length: draw.count }, (_, i) => {
      const lanes = (/** @type {string} */ name) => {
        const { array } = draw.geometry.getAttribute(name);
        return Array.from(array.slice(i * 4, i * 4 + 4), (lane) => Math.round(lane * 100) / 100);
      };
      return {
        size: lanes("aSize").slice(0, 2),
        fill: lanes("aFillColor"),
        border: lanes("aBorder"),
        radii: lanes("aRadii"),
        // Negative for what is drawn round a box: 2 for an outer shadow.
        decoration: -lanes("aSize")[3],
        order: draw.renderOrder,
      };
    }),
  );
}

const RED = [1, 0, 0, 1];
const BLUE = [0, 0, 1, 1];
const GREEN = [0, 1, 0, 1];

/** @param {{ fill: number[] }} box */
const fillOf = ({ fill }) => fill;

describe("the box of a panel's root", () => {
  /** @type {() => void} */
  let restore;
  before(() => {
    ({ restore } = stubCanvas());
  });
  after(() => restore());

  /**
   * @param {Partial<PortalOptions>} portal
   * @param {string} [rootStyle]
   */
  const page = (portal, rootStyle = CARD) => pagePanel([{ ...CHILD }], { portal, rootStyle });

  test("is drawn under the content with the option, and not without it", async () => {
    const without = await page({});
    assert.deepEqual(boxes(without.panel).map(fillOf), [BLUE]);

    const { panel } = await page({ ownBox: true });
    assert.deepEqual(boxes(panel).map(fillOf), [RED, BLUE]);
    assert.deepEqual(boxes(panel)[0].size, [400, 300]);
  });

  test("has the element's border, corners and shadow", async () => {
    const { panel } = await page(
      { ownBox: true },
      `${CARD}; border: 3px solid black; border-top-left-radius: 12px; box-shadow: 0px 4px 8px 0px black`,
    );
    const [shadow, own, child] = boxes(panel);
    assert.equal(shadow.decoration, 2);
    assert.deepEqual(shadow.size, [400, 300]);
    assert.deepEqual(own.fill, RED);
    assert.deepEqual(own.border, [3, 3, 3, 3]);
    assert.deepEqual(own.radii, [12, 0, 0, 0]);
    assert.deepEqual(child.fill, BLUE);
  });

  test("follows a change of the element's style", async () => {
    const { panel, root } = await page({ ownBox: true });
    root.style.backgroundColor = "rgb(0, 255, 0)";
    await drain();
    assert.deepEqual(boxes(panel).map(fillOf), [GREEN, BLUE]);

    root.style.backgroundColor = "transparent";
    await drain();
    assert.deepEqual(boxes(panel).map(fillOf), [BLUE]);

    root.style.backgroundColor = "rgb(255, 0, 0)";
    root.style.visibility = "hidden";
    await drain();
    assert.ok(
      !boxes(panel)
        .map(fillOf)
        .some((fill) => fill[0] === 1),
    );
  });

  test("a press on it is a click on the panel's background", async () => {
    const press = async (/** @type {Partial<PortalOptions>} */ options) => {
      const { panel, scene, root, manager } = await page(options);
      scene.updateMatrixWorld(true);
      const controller = /** @type {THREE.XRTargetRaySpace} */ (
        /** @type {unknown} */ (new THREE.Object3D())
      );
      const at = panel.localToWorld(new THREE.Vector3(300, 200, 0));
      controller.position.copy(panel.localToWorld(new THREE.Vector3(300, 200, -200)));
      controller.lookAt(controller.position.clone().multiplyScalar(2).sub(at));
      controller.updateMatrixWorld(true);
      const raycaster = new THREE.Raycaster();
      raycaster.setFromXRController(controller);
      raycaster.layers.enableAll();
      const registered = /** @type {NonNullable<ReturnType<typeof getPanel>>} */ (getPanel(panel));
      /** @type {EventTarget[]} */
      const clicks = [];
      const heard = (/** @type {Event} */ event) => {
        clicks.push(/** @type {EventTarget} */ (event.target));
      };
      document.addEventListener("click", heard);
      const hit = manager.getIntersection(controller);
      hit?.object.dispatchEvent(/** @type {any} */ ({ type: "select", intersection: hit }));
      document.removeEventListener("click", heard);
      return {
        blocker: !!hit && isBlocker(hit.object),
        element: hitElement(registered, raycaster.ray) === root,
        clicked: clicks.length === 1 && clicks[0] === root,
        // Whatever an app registers above the panel, the box adds no hit.
        met: raycaster.intersectObject(panel, true).filter(({ object }) => !isDraw(object)).length,
      };
    };
    const without = await press({});
    assert.deepEqual(without, { blocker: true, element: true, clicked: true, met: without.met });
    assert.deepEqual(await press({ ownBox: true }), without);
  });

  test("a picture is drawn by the box itself, between its content and what is behind", async () => {
    const { panel } = await page({ ownBox: true }, `${CARD}; background-image: url("cover.png")`);
    assert.deepEqual(boxes(panel).map(fillOf), [BLUE]);
    const own = drawn(panel).filter(
      (mesh) => mesh.parent === panel && mesh.scale.x === 400 && mesh.renderOrder % 1 !== 0,
    );
    assert.equal(own.length, 1);
    assert.equal(own[0].renderOrder % 1, UNBATCHED_BOX_BIAS);
    assert.ok(own[0].renderOrder < boxes(panel)[0].order);
    assert.ok(UNBATCHED_BOX_BIAS < BOX_BUCKET_BIAS);
  });

  test("is lit by the scene's lights for an element marked so", async () => {
    const root = document.createElement("div");
    root.style.cssText = CARD;
    root.setAttribute(LIT_ATTRIBUTE, "");
    root.getBoundingClientRect = () => clientRect(0, 0, 400, 300);
    document.body.appendChild(root);
    const portal = createPortal(countingManager().ctx, { root, ownBox: true, budget: 0 });
    const scene = new THREE.Group();
    portal.addTo(scene);
    await settle(portal);
    const panel = scene.children[0];
    assert.deepEqual(boxes(panel), [], "not in the batch, whose program is unlit");
    const lit = drawn(panel).filter(
      ({ material }) => material instanceof THREE.ShaderMaterial && material.lights,
    );
    assert.equal(lit.length, 1);
    assert.equal(lit[0].scale.x, 400);
    portal.disconnect();
    root.remove();
  });

  test("bends with the panel, in the batch and with a picture", async () => {
    const angle = () => 1;
    const curve = /** @type {const} */ ({ shape: "leaf", hinge: "left", angle, edgeAngle: angle });
    const plain = await page({ ownBox: true, curve });
    const [draw] = draws(plain.panel);
    assert.deepEqual(boxes(plain.panel)[0].fill, RED);
    assert.ok(isBent(/** @type {THREE.Material} */ (draw.material)));

    const pictured = await page({ ownBox: true, curve }, `background-image: url("cover.png")`);
    const own = drawn(pictured.panel).find(
      (mesh) => mesh.scale.x === 400 && mesh.renderOrder % 1 === UNBATCHED_BOX_BIAS,
    );
    assert.ok(own);
    assert.ok(isBent(/** @type {THREE.Material} */ (own.material)));
    assert.ok(own.geometry.getAttribute("position").count > 4, "in columns");

    let disposed = 0;
    /** @type {THREE.Material} */ (own.material).addEventListener("dispose", () => {
      disposed += 1;
    });
    pictured.portal.disconnect();
    assert.equal(disposed, 1, "and what it drew with goes with the panel");
  });

  test("goes with the panel, and comes back with the next one on the element", async () => {
    const first = await page({ ownBox: true });
    first.portal.disconnect();
    const { ctx } = countingManager();
    const portal = createPortal(ctx, { root: first.root, ownBox: true, budget: 0 });
    const scene = new THREE.Group();
    portal.addTo(scene);
    await settle(portal);
    assert.deepEqual(boxes(scene.children[0]).map(fillOf), [RED, BLUE]);
    first.root.style.backgroundColor = "rgb(0, 255, 0)";
    await drain();
    assert.deepEqual(boxes(scene.children[0]).map(fillOf), [GREEN, BLUE]);
    portal.disconnect();
  });
});

describe("a root with nothing in it, drawn with its own box", () => {
  test("is a panel: it is drawn, stops rays and says once that it has loaded", async () => {
    /** @type {boolean[]} */
    const told = [];
    const { manager, targets } = countingManager();
    const { panel, portal, root } = await pagePanel([], {
      rootStyle: CARD,
      manager,
      portal: { ownBox: true, onLoadingChanged: (loading) => told.push(loading) },
    });
    assert.deepEqual(boxes(panel).map(fillOf), [RED]);
    assert.deepEqual(told, [false]);
    assert.equal(portal.isLoading(), false);
    assert.equal(root.hasAttribute("data-xr-loading"), false);
    assert.ok([...targets].some((object) => isBlocker(object)));

    // What arrives later is content like any other.
    const child = document.createElement("div");
    child.style.cssText = CHILD.style;
    child.getBoundingClientRect = root.getBoundingClientRect;
    root.appendChild(child);
    await drain();
    assert.deepEqual(boxes(panel).map(fillOf), [RED, BLUE]);
    child.remove();
    await drain();
    assert.deepEqual(boxes(panel).map(fillOf), [RED]);
    assert.deepEqual(told, [false]);
  });

  test("is drawn and loaded by the next task where there are no frames", async () => {
    const { requestAnimationFrame } = globalThis;
    // @ts-expect-error a page's global that a test takes away
    delete globalThis.requestAnimationFrame;
    try {
      /** @type {boolean[]} */
      const told = [];
      const root = document.createElement("div");
      root.style.cssText = CARD;
      document.body.appendChild(root);
      const portal = createPortal(countingManager().ctx, {
        root,
        ownBox: true,
        onLoadingChanged: (loading) => told.push(loading),
      });
      const scene = new THREE.Group();
      portal.addTo(scene);
      assert.deepEqual(told, [], "not before the caller has the portal");
      await nextMacrotask();
      assert.deepEqual(told, [false]);
      assert.deepEqual(boxes(scene.children[0]).map(fillOf), [RED]);
      portal.disconnect();
      root.remove();
    } finally {
      globalThis.requestAnimationFrame = requestAnimationFrame;
    }
  });

  test("is not drawn before the panel is loaded", async () => {
    const { ctx } = countingManager();
    const root = document.createElement("div");
    root.style.cssText = CARD;
    document.body.appendChild(root);
    const portal = createPortal(ctx, { root, ownBox: true, budget: 0 });
    const scene = new THREE.Group();
    portal.addTo(scene);
    // Built by now, and no frame has run to commit it.
    await nextMacrotask();
    assert.equal(portal.isLoading(), true);
    assert.deepEqual(boxes(scene.children[0]), []);
    await settle(portal);
    assert.deepEqual(boxes(scene.children[0]).map(fillOf), [RED]);
    portal.disconnect();
    root.remove();
  });

  test("is still waiting for content without the option", async () => {
    /** @type {boolean[]} */
    const told = [];
    const { ctx, targets } = countingManager();
    const root = document.createElement("div");
    root.style.cssText = CARD;
    document.body.appendChild(root);
    const portal = createPortal(ctx, { root, onLoadingChanged: (loading) => told.push(loading) });
    portal.addTo(new THREE.Group());
    await settle(portal);
    assert.deepEqual(told, []);
    assert.equal(portal.isLoading(), true);
    assert.equal(targets.size, 0);
    portal.disconnect();
    root.remove();
  });
});
