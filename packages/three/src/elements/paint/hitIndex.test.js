/**
 * The hit index against the walk it replaces: for each paint order scene,
 * and for scenes of its own, a grid of rays, straight on, slanting and from
 * behind, each cast by the interaction manager with the panel's index and
 * again with the index taken away, which is the walk over the registered
 * objects. The two name the same object at the same distance.
 */

import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  addBox,
  BENCH_SCENES,
  HIDDEN_SCENES,
  LAYER_SCENES,
  mountScene,
  RULE_SCENES,
} from "../../test/paintOrderScenes.js";
import { stubCanvas } from "../../test/stubCanvas.js";
import { LEVEL } from "../../interactions.js";
import { batchedBoxMaterial, createRectUniforms, rectGeometry } from "./sdfRect.js";
import { placeAndScale } from "../place.js";
import { paintBatch } from "../../test/textRuns.js";
import { relayout } from "../../test/benchLayout.js";

/**
 * @import { Scene } from "../../test/paintOrderScenes.js";
 */

/** Rays across the scene, a side, for each slant. */
const GRID = 16;

/** Off the half and off any round fraction, as `hitTest.test.js` has it. */
const OFFSET = 0.381966;

/**
 * Where each ray starts, a metre off the panel: in front straight on, in
 * front at a slant, and behind.
 */
const FROM = [
  { slant: 0, depth: 1 },
  { slant: 0.5, depth: 1 },
  { slant: 0.3, depth: -1 },
];

/**
 * Cast a grid of rays over a scene with and without the panel's index, and
 * list where the two disagree.
 *
 * @param {Scene["build"]} build
 * @param {{ targets?: boolean, above?: boolean, then?: (root: HTMLElement) => void }} [options]
 *   `targets` makes every element a ray target; `above` registers the
 *   group the panel hangs in, as an app that made it draggable does;
 *   `then` changes the panel once it is up, and the rays are cast after
 *   the change has reached the scene.
 * @returns {Promise<{ compared: number, hits: number, odd: string[] }>}
 */
async function disagreements(build, { targets = true, above = false, then } = {}) {
  const { root, manager, panel, dispose } = await mountScene((root) => {
    build(root);
    if (targets) {
      for (const element of root.querySelectorAll("*")) {
        if (element instanceof window.HTMLElement || element instanceof window.SVGElement) {
          element.style.cursor = "pointer";
        }
      }
    }
  });
  if (above && panel.parent) {
    manager.add(/** @type {THREE.Object3D<any>} */ (panel.parent));
  }
  const controller = /** @type {THREE.XRTargetRaySpace} */ (
    /** @type {unknown} */ (new THREE.Object3D())
  );
  if (then) {
    // A cast before the change, so that what the index lists is what it
    // collected before it, as in a page.
    controller.updateMatrixWorld(true);
    manager.getIntersection(controller);
    then(root);
    // The tasks the change is taken in at, and the flush it asked for.
    for (let task = 0; task < 4; task += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
  let width = 0;
  let height = 0;
  for (const element of [root, ...root.querySelectorAll("*")]) {
    const rect = element.getBoundingClientRect();
    width = Math.max(width, rect.right);
    height = Math.max(height, rect.bottom);
  }
  /** @type {string[]} */
  const odd = [];
  let compared = 0;
  let hits = 0;
  panel.updateWorldMatrix(true, true);
  for (const { slant, depth } of FROM) {
    for (let i = 0; i < GRID; i += 1) {
      for (let j = 0; j < GRID; j += 1) {
        const x = ((i + OFFSET) * width) / GRID;
        const y = ((j + OFFSET) * height) / GRID;
        const target = panel.localToWorld(new THREE.Vector3(x, y, 0));
        controller.position.copy(target).add(new THREE.Vector3(-slant, 0, depth));
        controller.lookAt(controller.position.clone().multiplyScalar(2).sub(target));
        controller.updateMatrixWorld(true);
        const indexed = manager.getIntersection(controller);
        const index = manager.removeIndex(panel);
        assert.ok(index, "the panel keeps an index");
        const walked = manager.getIntersection(controller);
        manager.addIndex(panel, index);
        compared += 1;
        hits += walked ? 1 : 0;
        if (
          indexed?.object !== walked?.object ||
          (indexed && walked && Math.abs(indexed.distance - walked.distance) > LEVEL)
        ) {
          odd.push(
            `${Math.round(x)},${Math.round(y)} slant ${slant} depth ${depth}: ` +
              `${indexed?.object.type ?? "none"} vs ${walked?.object.type ?? "none"}`,
          );
        }
      }
    }
  }
  dispose();
  return { compared, hits, odd };
}

/**
 * What a panel mounts beside its boxes and runs: a field, whose surface and
 * caret are meshes of their own, and a checkbox, whose tick is.
 *
 * @type {Scene[]}
 */
const CONTROL_SCENES = [
  {
    name: "a text field and a checkbox",
    build(root) {
      const board = addBox(root, { width: 200, height: 80 });
      const field = document.createElement("input");
      field.value = "typed";
      field.style.width = "160px";
      field.style.height = "24px";
      board.appendChild(field);
      const box = document.createElement("input");
      box.type = "checkbox";
      box.checked = true;
      box.style.width = "20px";
      box.style.height = "20px";
      board.appendChild(box);
    },
  },
];

describe("the hit index", () => {
  /** @type {() => void} */
  let restore;
  before(() => {
    ({ restore } = stubCanvas());
  });
  after(() => restore());

  for (const scene of [
    ...BENCH_SCENES,
    ...LAYER_SCENES,
    ...HIDDEN_SCENES,
    ...RULE_SCENES,
    ...CONTROL_SCENES,
  ]) {
    test(`hits what the walk hits on ${scene.name}`, async () => {
      const { hits, odd } = await disagreements(scene.build);
      assert.deepEqual(odd, []);
      assert.ok(hits > 0, "some ray hits something");
    });
  }

  test("hits what the walk hits once a field is focused and a box ticked", async () => {
    // The caret and the tick are mounted after the panel is up.
    const { odd } = await disagreements(
      (root) => {
        const field = document.createElement("input");
        field.value = "typed";
        field.style.width = "160px";
        field.style.height = "24px";
        root.appendChild(field);
        const box = document.createElement("input");
        box.type = "checkbox";
        box.style.width = "20px";
        box.style.height = "20px";
        root.appendChild(box);
      },
      {
        then(root) {
          const [field, box] = /** @type {HTMLInputElement[]} */ ([
            ...root.querySelectorAll("input"),
          ]);
          field.focus();
          box.checked = true;
          box.dispatchEvent(new window.Event("change", { bubbles: true }));
        },
      },
    );
    assert.deepEqual(odd, []);
  });

  for (const [change, edit] of /** @type {const} */ ([
    // A resize rebuilds the batch, which takes the quad again.
    ["resized", (/** @type {HTMLElement} */ blank) => (blank.style.width = "150px")],
    // A move alone is placed without a rebuild, and moves the entry.
    ["moved", (/** @type {HTMLElement} */ blank) => (blank.style.left = "90px")],
  ])) {
    test(`hits what the walk hits on a box that paints nothing, ${change}`, async () => {
      // A box with no background is drawn by nothing and stops rays: the
      // index takes its quad in the batch's walk, and has to follow it.
      const { odd } = await disagreements(
        (root) => {
          const board = addBox(root, { width: 200, height: 120 });
          board.style.position = "relative";
          for (let row = 0; row < 3; row += 1) {
            const blank = addBox(board, { width: 60, height: 20, left: 10, top: 10 + 30 * row });
            blank.style.background = "none";
          }
        },
        {
          then(root) {
            const board = /** @type {HTMLElement} */ (root.firstElementChild);
            edit(/** @type {HTMLElement} */ (board.children[1]));
            relayout(root);
          },
        },
      );
      assert.deepEqual(odd, []);
    });
  }

  for (const scene of [BENCH_SCENES[1], ...RULE_SCENES]) {
    test(`hits what the walk hits on ${scene.name}, nothing in it a ray target`, async () => {
      // Only the panel's own registrations, the blocker's among them: a
      // box no registered object is at or above blocks nothing.
      const { odd } = await disagreements(scene.build, { targets: false });
      assert.deepEqual(odd, []);
    });

    test(`hits what the walk hits on ${scene.name}, in a group an app registered`, async () => {
      // Every mesh under the group counts, the batch's draws included.
      const { hits, odd } = await disagreements(scene.build, { targets: false, above: true });
      assert.deepEqual(odd, []);
      assert.ok(hits > 0, "some ray hits something");
    });
  }
});

/**
 * A panel of one batched box, 10 px square, in a group the test can move,
 * and a ray down -z from in front of the panel at a point.
 */
function oneBox() {
  const container = new THREE.Group();
  const group = new THREE.Group();
  container.add(group);
  /** @type {THREE.Mesh} */
  const box = new THREE.Mesh(rectGeometry, batchedBoxMaterial());
  placeAndScale(box, 0, 0, 0, 10, 10, 1);
  group.add(box);
  const draws = paintBatch(container);
  draws.boxes.add(box, createRectUniforms());
  draws.flush();
  /** @type {Set<THREE.Object3D>} */
  const registered = new Set([box]);
  return {
    container,
    group,
    box,
    draws,
    registered,
    /**
     * What a ray down -z at (x, y), from z = `from`, hits. The tests aim
     * off the box's diagonal, where each of its two triangles is a hit.
     *
     * @param {number} x
     * @param {number} y
     * @param {number} [from]
     */
    cast(x, y, from = 5) {
      container.updateMatrixWorld(true);
      const raycaster = new THREE.Raycaster(
        new THREE.Vector3(x, y, from),
        new THREE.Vector3(0, 0, from > 0 ? -1 : 1),
      );
      /** @type {THREE.Intersection[]} */
      const out = [];
      draws.hits.cast(raycaster, (object) => registered.has(object), out);
      return out.map((hit) => hit.object);
    },
  };
}

describe("a panel's hit index, rule by rule", () => {
  test("a rebuild takes what the batch draws, and nothing it does not", () => {
    const panel = oneBox();
    assert.equal(panel.draws.hits.drawnCount, 1);
    assert.deepEqual(panel.cast(3, 6), [panel.box]);
    assert.deepEqual(panel.cast(15, 5), []);
    panel.box.visible = false;
    panel.draws.invalidate();
    panel.draws.flush();
    assert.equal(panel.draws.hits.drawnCount, 0);
    assert.deepEqual(panel.cast(3, 6), []);
  });

  test("a move rewrites the entries under what moved, without a rebuild", () => {
    // Goes red without `move`: the entry stays where the rebuild took it.
    const panel = oneBox();
    placeAndScale(panel.group, 20, 0, 0, 1, 1, 1);
    panel.draws.moved(panel.group);
    panel.draws.flush();
    assert.deepEqual(panel.cast(3, 6), [], "not where it was");
    assert.deepEqual(panel.cast(23, 6), [panel.box], "where it went");
  });

  test("a hit counts only under a registered object, with all of it shown", () => {
    const panel = oneBox();
    panel.registered.clear();
    assert.deepEqual(panel.cast(3, 6), []);
    panel.registered.add(panel.group);
    assert.deepEqual(panel.cast(3, 6), [panel.box], "a registered object above it");
    panel.group.visible = false;
    assert.deepEqual(panel.cast(3, 6), [], "and nothing hidden between");
  });

  test("a box's material decides which side a ray hits it from, as three's raycast", () => {
    const panel = oneBox();
    assert.deepEqual(panel.cast(3, 6, -5), [panel.box], "a double-sided box from behind");
    panel.box.material = new THREE.MeshBasicMaterial({ side: THREE.FrontSide });
    assert.deepEqual(panel.cast(3, 6), [panel.box]);
    assert.deepEqual(panel.cast(3, 6, -5), []);
    panel.box.material = new THREE.MeshBasicMaterial({ side: THREE.BackSide });
    assert.deepEqual(panel.cast(3, 6), []);
    assert.deepEqual(panel.cast(3, 6, -5), [panel.box]);
  });

  test("a mesh the batch does not draw is cast as itself, shown or hidden at the walk", () => {
    const panel = oneBox();
    // The batch's own draw is one: it is hit under a registered group.
    const before = panel.draws.hits.liveCount;
    const picture = new THREE.Mesh(rectGeometry, new THREE.MeshBasicMaterial());
    placeAndScale(picture, 30, 0, 0, 10, 10, 1);
    picture.visible = false;
    panel.group.add(picture);
    panel.registered.add(picture);
    panel.draws.invalidate();
    panel.draws.flush();
    assert.equal(panel.draws.hits.liveCount, before + 1);
    assert.deepEqual(panel.cast(33, 4), []);
    // Shown with no rebuild, as a blocker or a tick is.
    picture.visible = true;
    assert.deepEqual(panel.cast(33, 4), [picture]);
  });
});
