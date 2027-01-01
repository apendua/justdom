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
import { getPanel, hitElement } from "../input/dragAndDrop.js";
import { sampleRay } from "../input/scroll.js";
import { placeAndScale } from "../place.js";
import { batchedBoxMaterial, createRectUniforms, rectGeometry } from "./sdfRect.js";

/**
 * @import { LeafOptions, PanelHit } from "../curve.js";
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
 * @param {number | LeafOptions} shape How much of a turn a cylinder covers, in
 *   degrees, or how a leaf is bent.
 * @param {Box[]} boxes
 */
function curvedPanel(shape, boxes) {
  const container = new THREE.Group();
  container.rotation.x = Math.PI;
  container.scale.setScalar(0.01);
  container.position.set(-WIDTH / 200, HEIGHT / 200, -3);
  const curve = new Curve(container, typeof shape === "number" ? WIDTH / degToRad(shape) : shape);
  curve.resize(WIDTH);
  curve.follow();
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
    /**
     * Whether a hit on one of the `drawn` boxes is seen from the side of the
     * curve that is drawn.
     *
     * @param {THREE.Vector3} eye
     * @param {THREE.Intersection} hit
     * @param {number} i The box's.
     * @param {number} grow
     */
    isInside(eye, { point, uv }, i, grow) {
      const { x, y } = /** @type {THREE.Vector2} */ (uv);
      const [width, height] = boxes[i].size;
      const flat = new THREE.Vector3(
        (x - 0.5) * (width + 2 * grow),
        (y - 0.5) * (height + 2 * grow),
        0,
      ).applyMatrix4(/** @type {THREE.Object3D} */ (meshes[i].parent).matrix);
      const over = placed(flat.clone().setZ(flat.z - 1)).sub(placed(flat));
      return eye.clone().sub(point).dot(over) > 0;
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

/**
 * Cast rays from all over the room at a panel, and at its boxes as they are
 * drawn, and find that they meet the same.
 *
 * @param {ReturnType<typeof curvedPanel>} panel
 */
function compareWithDrawn(panel) {
  const sides = [3, -3].map((grow) => ({ grow, drawn: panel.drawn(grow) }));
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
    const [outer, inner] = sides.map(({ grow, drawn }) => {
      const [seen] = caster
        .intersectObjects(drawn)
        .map((hit) => ({ box: drawn.indexOf(/** @type {never} */ (hit.object)), ...hit }))
        .filter((hit) => panel.isInside(from, hit, hit.box, grow));
      return seen;
    });
    // Within 3 px of an edge the small faces say nothing.
    if (outer?.box !== inner?.box) {
      continue;
    }
    compared += 1;
    hits += inner ? 1 : 0;
    const [hit] = panel.cast(from, through);
    const box = hit ? panel.meshes.indexOf(/** @type {THREE.Mesh} */ (hit.object)) : undefined;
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
}

describe("the hit index of a curved panel", () => {
  for (const [name, boxes] of Object.entries(SCENES)) {
    for (const arc of [90, 180]) {
      test(`hits ${name} where they are drawn, on ${arc} degrees`, () => {
        compareWithDrawn(curvedPanel(arc, boxes));
      });
    }

    // At the hinge and at the free edge: an open page's arch, a hollow, one
    // that is all but straight, and a straight slope.
    for (const [angle, edgeAngle] of [
      [0.3, -0.2],
      [-0.5, 0.6],
      [0.1, 0.1 + 1e-9],
      [0.2, 0.2],
    ]) {
      for (const hinge of /** @type {const} */ (["left", "right"])) {
        test(`hits ${name} on a leaf from ${angle} to ${edgeAngle}, hinged ${hinge}`, () => {
          compareWithDrawn(
            curvedPanel(
              {
                shape: "leaf",
                hinge,
                angle: () => angle,
                edgeAngle: () => edgeAngle,
                lift: 4,
                isAtRest: () => true,
              },
              boxes,
            ),
          );
        });
      }
    }
  }

  test("samples a turned card on a leaf that is rolled up away from the viewer", () => {
    const panel = curvedPanel(
      {
        shape: "leaf",
        hinge: "left",
        angle: () => 1.5,
        edgeAngle: () => -1.5,
        isAtRest: () => true,
      },
      [{ size: [300, 300], at: [620, 400, 0], turn: [0, 30] }],
    );
    const [mesh] = panel.meshes;
    const card = /** @type {THREE.Object3D} */ (mesh.parent);
    const target = new THREE.Vector3();
    for (let x = -140; x <= 140; x += 20) {
      const flat = new THREE.Vector3(x, 30, 0).applyMatrix4(card.matrix);
      const from = panel.placed(flat.clone().add(new THREE.Vector3(5, -8, -60)));
      const at = panel.placed(flat.clone());
      const ray = new THREE.Ray(from, at.sub(from).normalize());
      assert.ok(panel.curve.ray.set(ray).sample(card.matrixWorld, target), `${x}`);
      assert.ok(panel.container.worldToLocal(target).distanceTo(flat) < 1e-5, `${x}`);
    }
  });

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

describe("a leaf's elements", () => {
  /** @type {() => void} */
  let restore;
  before(() => {
    ({ restore } = stubCanvas());
  });
  after(() => restore());

  /** A box on the panel, one raised over it, and one turned out of its plane. */
  const BOXES = /** @type {const} */ ([
    { id: "box", style: "position: absolute; background: white; cursor: pointer", at: [40, 40, 90, 60] }, // prettier-ignore
    { id: "raised", style: "position: absolute; background: white; cursor: pointer; transform: translateZ(30px)", at: [160, 100, 90, 60] }, // prettier-ignore
    { id: "turned", style: "position: absolute; background: white; cursor: pointer; transform: rotateY(40deg)", at: [280, 180, 90, 60] }, // prettier-ignore
  ]);

  /**
   * What rays from in front of the panel, from beside it and from behind it
   * meet, over a grid of the flat panel.
   *
   * @param {Awaited<ReturnType<typeof pagePanel>>} page
   * @param {number} [lift] How far in front of the grid the rays are aimed,
   *   and start.
   */
  function castGrid({ panel, manager }, lift = 0) {
    panel.updateWorldMatrix(true, true);
    const controller = /** @type {THREE.XRTargetRaySpace} */ (
      /** @type {unknown} */ (new THREE.Object3D())
    );
    const registered = /** @type {NonNullable<ReturnType<typeof getPanel>>} */ (getPanel(panel));
    const ray = new THREE.Ray();
    const met = [];
    for (const from of [
      [200, 150, -300],
      [-250, 60, -150],
      [200, 150, 300],
    ]) {
      for (let x = 7; x < 400; x += 29) {
        for (let y = 7; y < 300; y += 29) {
          const at = panel.localToWorld(new THREE.Vector3(x, y, -lift));
          controller.position.copy(
            panel.localToWorld(new THREE.Vector3(from[0], from[1], from[2] - lift)),
          );
          controller.lookAt(controller.position.clone().multiplyScalar(2).sub(at));
          controller.updateMatrixWorld(true);
          ray.origin.copy(controller.position);
          ray.direction.copy(at).sub(ray.origin).normalize();
          const hit = manager.getIntersection(controller);
          const world = new THREE.Vector3();
          met.push({
            behind: from[2] > 0,
            object: hit?.object ?? null,
            point: hit && panel.worldToLocal(hit.point.clone()),
            distance: hit?.distance ?? null,
            element: hitElement(registered, ray)?.id ?? null,
            sampled: sampleRay(controller, panel, world) ? panel.worldToLocal(world) : null,
          });
        }
      }
    }
    return met;
  }

  /** @param {THREE.Vector3 | null | undefined} a @param {THREE.Vector3 | null | undefined} b */
  const apart = (a, b) => (a && b ? a.distanceTo(b) : a === b || (!a && !b) ? 0 : Infinity);

  /** @param {Partial<Pick<LeafOptions, "angle" | "edgeAngle" | "lift" | "isAtRest">>} [turn] */
  const leafPage = ({ angle = () => 0, edgeAngle = angle, lift, isAtRest } = {}) =>
    pagePanel([...BOXES], {
      portal: { curve: { shape: "leaf", hinge: "left", angle, edgeAngle, lift, isAtRest } },
    });

  for (const lift of [0, 5]) {
    test(`are hit at rest as a flat panel's are, ${lift} px over it`, async () => {
      const flat = await pagePanel([...BOXES]);
      const leaf = await leafPage({ lift });
      const expected = castGrid(flat);
      const actual = castGrid(leaf, lift);
      const { x: scale } = leaf.panel.getWorldScale(new THREE.Vector3());
      const names = new Set();
      for (const [i, one] of expected.entries()) {
        const other = actual[i];
        if (one.behind) {
          // Nothing of a leaf is drawn on that side.
          assert.deepEqual([other.object, other.element, other.sampled], [null, null, null]);
          continue;
        }
        names.add(other.element);
        assert.equal(other.element, one.element);
        assert.equal(other.object?.name, one.object?.name);
        // As they are drawn: the leaf's are the lift nearer the viewer.
        const drawn = one.point && one.point.clone().setZ(one.point.z - lift);
        assert.ok(apart(other.point, drawn) < 1e-6, `${other.point?.toArray()}`);
        assert.ok(Math.abs((other.distance ?? 0) - (one.distance ?? 0)) < 1e-6 * scale);
        assert.ok(apart(other.sampled, one.sampled) < 1e-6);
      }
      assert.deepEqual(names, new Set(["root", "box", "raised", "turned"]));
    });
  }

  test("are met by no ray while it turns, and again once it is back", async () => {
    let turn = [0, 0];
    const leaf = await leafPage({ angle: () => turn[0], edgeAngle: () => turn[1] });
    // A mesh of an app's own, which stays flat, is not met either.
    const own = new THREE.Mesh(
      rectGeometry,
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
    );
    // Over the first box, whose object is what registers it with the manager.
    placeAndScale(own, 0, 0, -5, 90, 60, 1);
    getPanel(leaf.panel)?.objectOf(leaf.get("box"))?.add(own);
    const rest = castGrid(leaf);
    assert.ok(rest.some(({ object }) => object?.uuid === own.uuid));
    const atRest = rest.filter(({ object }) => object).length;
    assert.ok(atRest > 200, `${atRest} hits`);
    for (const next of [
      [0, 0.01],
      [0.01, 0],
      [0.5, 1.5],
      [Math.PI, Math.PI],
    ]) {
      turn = next;
      for (const { object, element, sampled } of castGrid(leaf)) {
        assert.deepEqual([object, element, sampled], [null, null, null], `turned by ${next}`);
      }
    }
    turn = [0, 0];
    assert.equal(castGrid(leaf).filter(({ object }) => object).length, atRest);
  });

  test("are hit as they are bent while the leaf says it is at rest, and then not", async () => {
    let isAtRest = true;
    const leaf = await leafPage({
      angle: () => 0.3,
      edgeAngle: () => -0.2,
      isAtRest: () => isAtRest,
    });
    const curve = /** @type {Curve} */ (curveAbove(leaf.panel));
    const controller = /** @type {THREE.XRTargetRaySpace} */ (
      /** @type {unknown} */ (new THREE.Object3D())
    );
    const registered = /** @type {NonNullable<ReturnType<typeof getPanel>>} */ (
      getPanel(leaf.panel)
    );
    /** What a ray that meets the flat panel at a point meets on the leaf. */
    const aimAt = (/** @type {THREE.Vector3} */ flat) => {
      leaf.panel.updateWorldMatrix(true, true);
      curve.follow();
      const at = leaf.panel.localToWorld(curve.bend(flat.clone()));
      controller.position.copy(leaf.panel.localToWorld(new THREE.Vector3(200, 150, -300)));
      controller.lookAt(controller.position.clone().multiplyScalar(2).sub(at));
      controller.updateMatrixWorld(true);
      const ray = new THREE.Ray(
        controller.position.clone(),
        at.clone().sub(controller.position).normalize(),
      );
      const sampled = new THREE.Vector3();
      return {
        off: leaf.manager.getIntersection(controller)?.point.distanceTo(at),
        element: hitElement(registered, ray)?.id,
        sampled: sampleRay(controller, leaf.panel, sampled) && leaf.panel.worldToLocal(sampled),
      };
    };
    const onBox = new THREE.Vector3(80, 70, 0);
    const beside = new THREE.Vector3(150, 250, 0);
    for (const [flat, id] of /** @type {const} */ ([
      [onBox, "box"],
      [new THREE.Vector3(200, 130, 0), "raised"],
      [beside, "root"],
    ])) {
      const { off = Infinity, element, sampled } = aimAt(flat);
      assert.ok(off < 1e-6, `${id}: ${off} m off`);
      assert.equal(element, id);
      assert.ok(sampled && sampled.distanceTo(flat) < 1e-6, `${id}: sampled`);
    }
    isAtRest = false;
    assert.deepEqual(aimAt(onBox), { off: undefined, element: undefined, sampled: false });
  });
});
