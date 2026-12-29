/**
 * The hit index on a curved panel, against the panel as it is drawn: each
 * box cut into small faces, every corner of them bent, and three's own
 * raycast on the result.
 */

import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { Signal } from "justdom-signal";
import { pagePanel } from "../../test/pagePanel.js";
import { pump } from "../../test/portalHarness.js";
import { stubCanvas } from "../../test/stubCanvas.js";
import { paintBatch } from "../../test/textRuns.js";
import { createBlocker, coverBox } from "../blocker.js";
import { bendMesh, Curve, curveAbove } from "../curve.js";
import { placeAndScale } from "../place.js";
import { batchedBoxMaterial, createRectUniforms, rectGeometry } from "./sdfRect.js";

/**
 * @import { PanelHit } from "../curve.js";
 */

// Mounted in one go, as in `paintOrder.test.js`.
globalThis.requestAnimationFrame = /** @type {never} */ (undefined);
globalThis.cancelAnimationFrame = /** @type {never} */ (undefined);

const { degToRad } = THREE.MathUtils;

/** The panel's width in px, and how much of a turn it covers. */
const WIDTH = 1240;
const HEIGHT = 800;

/**
 * A box of the panel: its size, where its middle is, and how it is turned
 * about it, in degrees.
 *
 * @typedef {{ size: [number, number], at: [number, number, number], turn?: [number, number] }} Box
 */

/**
 * A curved panel of batched boxes, hung in the room as a portal hangs one.
 *
 * @param {number} arc In degrees.
 * @param {Box[]} boxes
 */
function curvedPanel(arc, boxes) {
  const container = new THREE.Group();
  container.rotation.x = Math.PI;
  container.scale.setScalar(0.01);
  container.position.set(-WIDTH / 200, HEIGHT / 200, -3);
  const curve = new Curve(container, WIDTH / degToRad(arc));
  curve.resize(WIDTH);
  const draws = paintBatch(container, undefined, curve);
  const meshes = boxes.map(({ size: [width, height], at, turn: [x, y] = [0, 0] }) => {
    const turned = new THREE.Group();
    turned.position.fromArray(at);
    turned.rotation.set(degToRad(x), degToRad(y), 0);
    turned.updateMatrix();
    /** @type {THREE.Mesh} */
    const mesh = new THREE.Mesh(rectGeometry, batchedBoxMaterial());
    placeAndScale(mesh, -width / 2, -height / 2, 0, width, height, 1);
    container.add(turned.add(mesh));
    draws.boxes.add(mesh, createRectUniforms());
    return mesh;
  });
  draws.flush();
  container.updateMatrixWorld(true);

  /** @param {THREE.Vector3} point In the flat panel, in px. */
  const placed = (point) => container.localToWorld(curve.bend(point));

  return {
    container,
    curve,
    draws,
    meshes,
    placed,
    /**
     * The hits of a ray from one point of the room through another, nearest
     * first.
     *
     * @param {THREE.Vector3} from
     * @param {THREE.Vector3} through
     * @param {number} [near]
     * @param {number} [far]
     */
    cast(from, through, near, far) {
      container.updateMatrixWorld(true);
      const ray = new THREE.Raycaster(from, through.clone().sub(from).normalize(), near, far);
      /** @type {PanelHit[]} */
      const out = [];
      draws.hits.cast(ray, () => true, out);
      return out.sort((a, b) => a.distance - b.distance);
    },
    /**
     * The boxes as they are drawn, each side grown by `grow` px.
     *
     * @param {number} grow
     */
    drawn(grow) {
      return boxes.map(({ size: [width, height] }, i) => {
        const geometry = new THREE.PlaneGeometry(width + 2 * grow, height + 2 * grow, 48, 24);
        const position = geometry.getAttribute("position");
        const turned = /** @type {THREE.Object3D} */ (meshes[i].parent);
        const point = new THREE.Vector3();
        for (let vertex = 0; vertex < position.count; vertex += 1) {
          point.fromBufferAttribute(position, vertex).applyMatrix4(turned.matrix);
          placed(point);
          position.setXYZ(vertex, point.x, point.y, point.z);
        }
        return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
      });
    },
    /** Whether a point of the room is seen from the inside of the curve. */
    isInside(/** @type {THREE.Vector3} */ eye, /** @type {THREE.Vector3} */ point) {
      const axis = container.localToWorld(
        new THREE.Vector3(WIDTH / 2, 0, -curve.uniforms.uCurve.value.y),
      );
      const [toEye, toAxis] = [eye, axis].map((to) => to.clone().sub(point).setY(0));
      return toEye.dot(toAxis) > 0;
    },
  };
}

/** A repeatable stand-in for `Math.random`. */
function dice(seed = 1) {
  return () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
}

/** @type {Record<string, Box[]>} */
const SCENES = {
  "boxes on the surface": [
    { size: [300, 700], at: [160, 400, 0] },
    { size: [500, 300], at: [620, 300, 0] },
    { size: [200, 700], at: [1130, 400, 0] },
  ],
  "boxes in front of it and behind it": [
    { size: [300, 300], at: [160, 200, -60] },
    { size: [500, 300], at: [620, 300, -140] },
    { size: [300, 300], at: [1080, 400, 40] },
    { size: [900, 100], at: [620, 700, -20] },
    { size: [300, 200], at: [200, 550, 160], turn: [0, 30] },
  ],
  "turned cards over a board": [
    { size: [1200, 760], at: [620, 400, 0] },
    { size: [260, 200], at: [200, 200, -140], turn: [0, 40] },
    { size: [260, 200], at: [620, 250, -160], turn: [-45, 0] },
    { size: [260, 200], at: [1040, 500, -140], turn: [20, -55] },
    { size: [500, 200], at: [500, 600, -180], turn: [0, -30] },
  ],
};

describe("the hit index of a curved panel", () => {
  for (const arc of [90, 180]) {
    for (const [name, boxes] of Object.entries(SCENES)) {
      test(`hits ${name} where they are drawn, on ${arc} degrees`, () => {
        const panel = curvedPanel(arc, boxes);
        const [grown, shrunk] = [panel.drawn(3), panel.drawn(-3)];
        const roll = dice();
        let compared = 0;
        let hits = 0;
        /** @type {string[]} */
        const odd = [];
        for (let ray = 0; ray < 400; ray += 1) {
          const from = new THREE.Vector3(roll() * 6 - 3, roll() * 4 - 2, 1 + roll() * 3);
          const at = new THREE.Vector3(roll() * WIDTH, roll() * HEIGHT, -roll() * 150);
          const through = panel.placed(at.clone());
          const caster = new THREE.Raycaster(from, through.clone().sub(from).normalize());
          const [outer, inner] = [grown, shrunk].map((drawn) => {
            const [seen] = caster
              .intersectObjects(drawn)
              .filter((hit) => panel.isInside(from, hit.point));
            return seen && { box: drawn.indexOf(/** @type {never} */ (seen.object)), ...seen };
          });
          // Within 3 px of an edge the small faces say nothing.
          if (outer?.box !== inner?.box) {
            continue;
          }
          compared += 1;
          hits += inner ? 1 : 0;
          const [hit] = panel.cast(from, through);
          const box = hit
            ? panel.meshes.indexOf(/** @type {THREE.Mesh} */ (hit.object))
            : undefined;
          const apart = hit && inner ? hit.point.distanceTo(inner.point) : 0;
          if (box !== inner?.box || apart > 0.02) {
            odd.push(`ray ${ray}: box ${box} against ${inner?.box}, ${apart} m apart`);
          }
          if (hit) {
            const { flatPoint = new THREE.Vector3() } = hit;
            const bent = panel.placed(panel.container.worldToLocal(flatPoint.clone()));
            assert.ok(bent.distanceTo(hit.point) < 1e-9, "its flat point is the same place");
            assert.ok(Math.abs(hit.distance - from.distanceTo(hit.point)) < 1e-9);
          }
        }
        assert.deepEqual(odd, []);
        assert.ok(compared > 250 && hits > 100, `${hits} hits of ${compared}`);
      });
    }
  }

  /** In front of the panel, near the axis of a quarter turn. */
  const EYE = new THREE.Vector3(0, 0, 4);
  /** Two boxes one on the other, at the panel's left edge. */
  const EDGE_BOXES = /** @type {Box[]} */ ([
    { size: [200, 200], at: [100, 400, 0] },
    { size: [100, 100], at: [80, 400, 0] },
  ]);

  test("hits things on one surface at one distance", () => {
    const panel = curvedPanel(90, EDGE_BOXES);
    const hits = panel.cast(EYE, panel.placed(new THREE.Vector3(61, 393, 0)));
    assert.deepEqual(new Set(hits.map((hit) => hit.object)), new Set(panel.meshes));
    assert.ok(hits.every((hit) => Math.abs(hit.distance - hits[0].distance) < 1e-9));
  });

  test("hits nothing from outside the curve", () => {
    const panel = curvedPanel(90, EDGE_BOXES);
    const at = panel.placed(new THREE.Vector3(61, 393, 0));
    const outside = at.clone().add(new THREE.Vector3(-2, 0, 0));
    assert.deepEqual(panel.cast(outside, at), []);
    assert.equal(panel.cast(at.clone().lerp(EYE, 0.1), at).length, 2, "the other way it does");
  });

  test("keeps to the ray's reach", () => {
    const panel = curvedPanel(90, EDGE_BOXES);
    const at = panel.placed(new THREE.Vector3(61, 393, 0));
    const distance = at.distanceTo(EYE);
    assert.equal(panel.cast(EYE, at, 0, distance + 0.01).length, 2);
    assert.equal(panel.cast(EYE, at, 0, distance - 0.01).length, 0);
    assert.equal(panel.cast(EYE, at, distance + 0.01).length, 0);
  });

  test("hits a box raised past the axis where it is held short of it", () => {
    // The radius is 395 px, and nothing is drawn nearer the axis than 39.
    const panel = curvedPanel(180, [{ size: [1000, 200], at: [620, 400, -390] }]);
    const at = new THREE.Vector3(500, 393, -390);
    const [hit] = panel.cast(EYE, panel.placed(at.clone()));
    assert.equal(hit.object, panel.meshes[0]);
    assert.ok(hit.point.distanceTo(panel.placed(at)) < 1e-9);
  });

  test("hits a turned card up to a quarter turn from the middle, and no further", () => {
    // At the right edge of half a turn, and over it by 60 px and more.
    const panel = curvedPanel(180, [{ size: [200, 200], at: [1220, 400, 0], turn: [0, 20] }]);
    const card = /** @type {THREE.Object3D} */ (panel.meshes[0].parent);
    /** @param {number} x On the card, from its middle. */
    const onCard = (x) => panel.placed(new THREE.Vector3(x, -7, 0).applyMatrix4(card.matrix));
    const { y: radius } = panel.curve.uniforms.uCurve.value;
    /** @param {number} z How far beyond the axis, in px. */
    const eye = (z) => panel.container.localToWorld(new THREE.Vector3(700, 393, z - radius));
    assert.equal(panel.cast(eye(20), onCard(-20)).length, 1);
    assert.equal(panel.cast(eye(20), onCard(70)).length, 0, "turning away from the panel");
    assert.equal(panel.cast(eye(-300), onCard(70)).length, 0, "and towards it");
  });

  test("follows a panel that is carried", () => {
    const panel = curvedPanel(90, EDGE_BOXES);
    panel.container.position.x += 3;
    panel.container.updateMatrixWorld(true);
    panel.curve.follow();
    const at = panel.placed(new THREE.Vector3(61, 393, 0));
    panel.container.position.x -= 3;
    assert.equal(panel.cast(EYE, at).length, 0);
    panel.container.position.x += 3;
    assert.equal(panel.cast(EYE, at).length, 2);
  });

  test("meets a blocker behind what its box draws, and at the box", () => {
    const panel = curvedPanel(90, [{ size: [200, 200], at: [100, 400, 0] }]);
    const box = /** @type {THREE.Object3D} */ (panel.meshes[0].parent);
    const blocker = createBlocker();
    coverBox(blocker, 200, 200, 2);
    blocker.position.set(0, 0, 2);
    box.add(blocker);
    panel.draws.invalidate();
    panel.draws.flush();
    const hits = panel.cast(EYE, panel.placed(new THREE.Vector3(61, 393, 0)));
    assert.deepEqual(
      hits.map((hit) => hit.object),
      [panel.meshes[0], blocker],
    );
    assert.ok(hits[0].point.distanceTo(hits[1].point) < 1e-6);
    assert.ok(hits[1].distance - hits[0].distance > 0.01, "2 px, on a slant");
  });

  test("hits a mesh the curve does not bend where it is drawn, flat", () => {
    const panel = curvedPanel(90, []);
    const { container } = panel;
    const [plain, bent] = [0, 1].map(
      () => new THREE.Mesh(rectGeometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })),
    );
    bendMesh(bent, bent.material, panel.curve);
    // Any app's instanced mesh is one too, and not a draw of the batch's.
    const instanced = new THREE.InstancedMesh(rectGeometry, plain.material, 1);
    instanced.setMatrixAt(0, new THREE.Matrix4());
    placeAndScale(instanced, 0, 300, 0, 100, 100, 1);
    placeAndScale(plain, 0, 300, 0, 100, 100, 1);
    placeAndScale(bent, 0, 300, 0, 100, 100, 1);
    container.add(plain, instanced, bent);
    panel.draws.invalidate();
    panel.draws.flush();
    container.updateMatrixWorld(true);
    const flat = container.localToWorld(new THREE.Vector3(61, 343, 0));
    const hits = panel.cast(EYE, flat);
    assert.deepEqual(new Set(hits.map((hit) => hit.object)), new Set([plain, instanced]));
    for (const { point, flatPoint } of hits) {
      assert.equal(flatPoint, undefined);
      assert.ok(point.distanceTo(flat) < 1e-9);
    }
    const [other] = panel.cast(EYE, panel.placed(new THREE.Vector3(61, 343, 0)));
    assert.equal(other.object, bent);
  });
});

describe("a curved panel's elements", () => {
  /** @type {() => void} */
  let restore;
  before(() => {
    ({ restore } = stubCanvas());
  });
  after(() => restore());

  test("are what a hand points at, where they are drawn", async () => {
    const radius = 400 / (Math.PI / 2);
    const box = (/** @type {string} */ id, /** @type {number} */ left) =>
      /** @type {const} */ ({
        id,
        style: "position: absolute; background: white; cursor: pointer",
        at: [left, 100, 60, 60],
      });
    const { panel, manager } = await pagePanel([box("left", 0), box("right", 340)], {
      portal: /** @type {{}} */ ({ curve: { shape: "cylinder", radius: radius / 100 } }),
    });
    panel.updateWorldMatrix(true, true);
    const curve = new Curve(panel, radius);
    curve.resize(400);
    const controller = /** @type {THREE.XRTargetRaySpace} */ (
      /** @type {unknown} */ (new THREE.Object3D())
    );
    /** @param {number} x */
    const pointAt = (x) => {
      const at = panel.localToWorld(curve.bend(new THREE.Vector3(x, 133, 0)));
      controller.position.copy(panel.localToWorld(new THREE.Vector3(200, 150, -200)));
      controller.lookAt(controller.position.clone().multiplyScalar(2).sub(at));
      controller.updateMatrixWorld(true);
      return manager.getIntersection(controller)?.object;
    };
    const [left, right, between] = [pointAt(5), pointAt(395), pointAt(200)];
    assert.ok(left && right && between);
    assert.equal(new Set([left, right, between]).size, 3);
    assert.equal(pointAt(55), left);
    assert.equal(pointAt(345), right);
    assert.equal(pointAt(65), between);
  });

  test("are bent again when the radius is a function and changes", async () => {
    // About a quarter turn, and then an eighth.
    const radius = Signal.of(2.55);
    const { panel, manager } = await pagePanel(
      [{ id: "left", style: "position: absolute; background: white", at: [0, 100, 60, 60] }],
      { portal: { curve: { shape: "cylinder", radius: () => radius.get() } } },
    );
    const { uniforms } = /** @type {Curve} */ (curveAbove(panel));
    assert.ok(Math.abs(uniforms.uCurve.value.y - 255) < 1e-9);
    radius.set(5.1);
    await pump();
    assert.ok(Math.abs(uniforms.uCurve.value.y - 510) < 1e-9);

    // Where the box is on the new curve, 39 px from the old one.
    const expected = new Curve(new THREE.Object3D(), 510);
    expected.resize(400);
    panel.updateWorldMatrix(true, true);
    const at = panel.localToWorld(expected.bend(new THREE.Vector3(3, 133, 0)));
    const controller = /** @type {THREE.XRTargetRaySpace} */ (
      /** @type {unknown} */ (new THREE.Object3D())
    );
    controller.position.copy(panel.localToWorld(new THREE.Vector3(200, 150, -200)));
    controller.lookAt(controller.position.clone().multiplyScalar(2).sub(at));
    controller.updateMatrixWorld(true);
    const point = manager.getIntersection(controller)?.point;
    assert.ok(point && point.distanceTo(at) < 1e-6);
  });
});
