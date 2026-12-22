import { describe, test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  countEveryCandidateForTests,
  LayerTree,
  paintOrderTie,
  sameHalfPlanes,
} from "./layerTree.js";
import { comparePaintOrder } from "../mirror/paintLayers.js";

/** A panel's own tie, as its layer order makes it. */
const byPaintOrder = paintOrderTie(comparePaintOrder);

/**
 * Elements to stand for layers, under one parent, with the styles given.
 *
 * @param {...string} styles
 * @returns {HTMLElement[]}
 */
function siblings(...styles) {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  return styles.map((style) => {
    const element = document.createElement("div");
    element.style.cssText = style;
    parent.appendChild(element);
    return element;
  });
}

/**
 * A 100 by 100 layer's matrix into the panel's frame: at `z`, and turned
 * `angle` about the vertical line through its middle.
 *
 * @param {number} z
 * @param {number} [angle]
 * @returns {THREE.Matrix4}
 */
function placed(z, angle = 0) {
  return new THREE.Matrix4()
    .makeTranslation(50, 0, z)
    .multiply(new THREE.Matrix4().makeRotationY(angle))
    .multiply(new THREE.Matrix4().makeTranslation(-50, 0, 0));
}

/**
 * The layers a walk visits, in order.
 *
 * @param {LayerTree} tree
 * @param {THREE.Vector3} viewpoint
 * @returns {import("./layerReads.js").PaintNode[]}
 */
function walked(tree, viewpoint) {
  /** @type {import("./layerReads.js").PaintNode[]} */
  const order = [];
  tree.walk(viewpoint, (piece) => order.push(piece.layer));
  return order;
}

const IN_FRONT = new THREE.Vector3(50, 50, 1000);
const BEHIND = new THREE.Vector3(50, 50, -1000);

describe("LayerTree", () => {
  test("walks parallel layers back to front from either side", () => {
    const [near, far] = siblings("", "");
    const tree = new LayerTree({ tie: byPaintOrder });
    tree.begin();
    tree.add(near, 1, placed(10), 100, 100);
    tree.add(far, 1, placed(-10), 100, 100);
    tree.build();
    assert.deepEqual(walked(tree, IN_FRONT), [far, near]);
    assert.deepEqual(walked(tree, BEHIND), [near, far]);
  });

  test("puts layers in one plane in one node, in paint order", () => {
    const [root] = siblings("");
    const a = document.createElement("div");
    const b = document.createElement("div");
    root.append(a, b);
    const tree = new LayerTree({ tie: byPaintOrder });
    tree.begin();
    // Added out of paint order, and a hair apart, within `COPLANAR`.
    tree.add(b, 1, placed(0.001), 100, 100);
    tree.add(root, 0, placed(0), 100, 100);
    tree.add(a, 1, placed(-0.001), 100, 100);
    tree.build();
    assert.equal(tree.nodes, 1);
    assert.deepEqual(walked(tree, IN_FRONT), [root, a, b]);
    assert.deepEqual(walked(tree, BEHIND), [root, a, b]);
  });

  test("cuts a layer that crosses another's plane into two pieces with opposite sides", () => {
    const [root] = siblings("");
    const door = document.createElement("div");
    root.appendChild(door);
    const tree = new LayerTree({ tie: byPaintOrder });
    tree.begin();
    tree.add(root, 0, placed(0), 100, 100);
    tree.add(door, 1, placed(0, Math.PI / 3), 100, 100);
    tree.build();

    const pieces = tree.pieces.filter((piece) => piece.layer === door);
    assert.equal(pieces.length, 2);
    const [one, other] = pieces;
    assert.equal(one.halfPlanes.length, 1);
    assert.equal(one.halfPlanes[0], other.halfPlanes[0], "the splitter's own plane");
    assert.deepEqual([one.sides[0], other.sides[0]].sort(), [-1, 1]);
    assert.equal(sameHalfPlanes(one, other), false);
    assert.equal(sameHalfPlanes(one, one), true);
    // Each piece keeps every corner it has on its own side of the cut.
    for (const piece of pieces) {
      for (let i = 0; i < piece.count; i += 1) {
        const d = piece.halfPlanes[0].distanceToPoint(piece.points[i]);
        assert.ok(piece.sides[0] > 0 ? d >= -1e-9 : d <= 1e-9);
      }
    }
    // From in front, the piece behind the root's plane draws before the
    // root, and the one in front after it.
    assert.deepEqual(walked(tree, IN_FRONT), [door, root, door]);
  });

  test("takes the distance two planes share a node within, and their order there, as it is made", () => {
    // As the renderer's tree of panels is made: a hair apart in its units
    // is apart, and two in one plane draw by the tie, not paint order.
    const [first, second] = siblings("", "");
    /** @param {import("./layerTree.js").Polygon} polygon */
    const rank = (polygon) => (polygon.layer === second ? 0 : 1);
    const tree = new LayerTree({ coplanar: 1e-6, tie: (a, b) => rank(a) - rank(b) });
    tree.begin();
    tree.add(first, 0, placed(0), 100, 100);
    tree.add(second, 0, placed(0), 100, 100);
    tree.build();
    assert.equal(tree.nodes, 1);
    assert.deepEqual(walked(tree, IN_FRONT), [second, first]);

    tree.begin();
    tree.add(first, 0, placed(0), 100, 100);
    tree.add(second, 0, placed(0.001), 100, 100);
    tree.build();
    assert.equal(tree.nodes, 2, "within `COPLANAR` px, but not within its own distance");
  });

  test("cuts a polygon sent clear of a splitter where it passes through one across its plane", () => {
    // Three panels, as the renderer's tree sees them. `r` in z = 0; `s` in
    // x = 0.5, through `r`, so `r` cuts it at z = 0; `p` in y = 2, above
    // `r`, straddling `r`'s plane clear of it and passing through `s` on
    // both sides of z = 0. Goes red with `p` sent whole to the front: its
    // strip at z < 0, left of `s`, is behind `s`'s back piece but drawn
    // after it.
    const [r, s, p] = siblings("", "", "");
    /**
     * @param {number[]} origin
     * @param {number[]} u
     * @param {number[]} v
     */
    const rect = (origin, u, v) => {
      const e1 = new THREE.Vector3(...u);
      const e2 = new THREE.Vector3(...v);
      return new THREE.Matrix4()
        .makeBasis(e1, e2, new THREE.Vector3().crossVectors(e1, e2))
        .setPosition(new THREE.Vector3(...origin));
    };
    const tree = new LayerTree({
      coplanar: 1e-6,
      tie: (a, b) => a.index - b.index,
      onlyWhereMet: true,
    });
    tree.begin();
    tree.add(r, 0, rect([0, 0, 0], [1, 0, 0], [0, 1, 0]), 1, 1);
    tree.add(s, 0, rect([0.5, 0, -1], [0, 0, 2], [0, 3, 0]), 1, 1);
    tree.add(p, 0, rect([0, 2, -0.2], [1, 0, 0], [0, 0, 1.2]), 1, 1);
    tree.build();
    /** @type {import("./layerTree.js").Polygon[]} */
    const order = [];
    tree.walk(new THREE.Vector3(3, 2.5, 0.5), (piece) => order.push(piece));
    const left = (/** @type {import("./layerTree.js").Polygon} */ piece) =>
      piece.points.slice(0, piece.count).every((point) => point.x <= 0.5 + 1e-9);
    // Behind `r`'s plane, from where the viewer stands, `p`'s strip left
    // of `s` is behind `s`'s back piece, so it draws first.
    const behindR = (/** @type {import("./layerTree.js").Polygon} */ piece) =>
      piece.points.slice(0, piece.count).some((point) => point.z < -1e-9);
    const names = order.map((piece) => (piece.layer === p ? "p" : piece.layer === s ? "s" : "r"));
    const strip = order.findIndex((piece) => piece.layer === p && left(piece) && behindR(piece));
    const sBack = order.findIndex((piece) => piece.layer === s && behindR(piece));
    assert.ok(strip >= 0 && sBack >= 0, `${names}`);
    assert.ok(strip < sBack, `p's strip draws before s's back piece: ${names}`);
  });

  test("still sends a polygon whole when it passes through nothing across the plane", () => {
    // Two panels that straddle each other's planes apart.
    const [a, b] = siblings("", "");
    const tree = new LayerTree({ coplanar: 1e-6, tie: byPaintOrder, onlyWhereMet: true });
    tree.begin();
    tree.add(a, 0, placed(0), 100, 100);
    // Turned a third of a turn and lifted clear of `a`.
    tree.add(
      b,
      0,
      new THREE.Matrix4().makeTranslation(0, 300, 0).multiply(placed(0, Math.PI / 3)),
      100,
      100,
    );
    tree.build();
    assert.equal(tree.pieces.length, 2, "nothing cut");
  });

  test("stops weighing a splitter once it cannot win, and builds the same tree", () => {
    // Thirty parallel layers: the first cuts nothing, so no later one can
    // take its place, and none is weighed against the others. Counting
    // every candidate in full made about 37,000 plane measures in all.
    const layers = siblings(...Array.from({ length: 30 }, () => ""));
    const tree = new LayerTree({ tie: byPaintOrder });
    tree.begin();
    layers.forEach((layer, i) => tree.add(layer, 1, placed(i), 100, 100));
    const distanceToPoint = THREE.Plane.prototype.distanceToPoint;
    let measured = 0;
    THREE.Plane.prototype.distanceToPoint = function (point) {
      measured += 1;
      return distanceToPoint.call(this, point);
    };
    try {
      tree.build();
    } finally {
      THREE.Plane.prototype.distanceToPoint = distanceToPoint;
    }
    assert.ok(measured < 8000, `measured ${measured} times`);
    assert.deepEqual(walked(tree, IN_FRONT), layers);
    assert.deepEqual(walked(tree, BEHIND), [...layers].reverse());
  });

  test("chooses the splitter a full count chooses, in random scenes", () => {
    // Seeded scenes of up to fourteen layers, some tilted, at mixed depths,
    // in both kinds of tree, built once with the early exit and once with
    // every candidate counted in full. The walk from four viewpoints, the
    // node count and the pieces have to agree.
    let seed = 12345;
    const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
    /**
     * The layers here are their indices.
     *
     * @param {import("./layerTree.js").Polygon} a
     * @param {import("./layerTree.js").Polygon} b
     */
    const tie = (a, b) =>
      /** @type {number} */ (/** @type {unknown} */ (a.layer)) -
        /** @type {number} */ (/** @type {unknown} */ (b.layer)) || a.index - b.index;
    /**
     * @param {LayerTree} tree
     * @param {THREE.Vector3} viewpoint
     */
    const order = (tree, viewpoint) => {
      /** @type {string[]} */
      const out = [];
      tree.walk(viewpoint, (piece) => {
        const points = piece.points.slice(0, piece.count);
        out.push(
          `${piece.layer}:${piece.node}:${piece.sides.join(",")}:` +
            points.map((point) => point.toArray().map((x) => x.toFixed(6))).join(";"),
        );
      });
      return `${out.join("|")}#${tree.nodes}#${tree.pieces.length}`;
    };
    let differ = 0;
    for (let scene = 0; scene < 1000; scene++) {
      const count = 1 + Math.floor(random() * 14);
      const onlyWhereMet = random() < 0.5;
      const tilted = random();
      const depths = random() < 0.5;
      /** @type {[number, number, THREE.Matrix4, number, number][]} */
      const layers = [];
      for (let i = 0; i < count; i++) {
        const matrix = new THREE.Matrix4().makeTranslation(
          (random() - 0.5) * 150,
          (random() - 0.5) * 150,
          Math.round((random() - 0.5) * 6) * 20,
        );
        if (random() < tilted) {
          const turn = new THREE.Euler(
            (random() - 0.5) * 3,
            (random() - 0.5) * 3,
            (random() - 0.5) * 3,
          );
          matrix.multiply(new THREE.Matrix4().makeRotationFromEuler(turn));
        }
        layers.push([
          i,
          depths ? Math.floor(random() * 3) : 1,
          matrix,
          20 + random() * 150,
          20 + random() * 150,
        ]);
      }
      const [exiting, full] = [false, true].map((every) => {
        const tree = new LayerTree({ tie, onlyWhereMet });
        countEveryCandidateForTests(every);
        try {
          tree.begin();
          for (const layer of layers) {
            tree.add(.../** @type {[any, number, THREE.Matrix4, number, number]} */ (layer));
          }
          tree.build();
        } finally {
          countEveryCandidateForTests(false);
        }
        return tree;
      });
      for (let v = 0; v < 4; v++) {
        const viewpoint = new THREE.Vector3(
          (random() - 0.5) * 2000,
          (random() - 0.5) * 2000,
          (random() - 0.5) * 2000,
        );
        if (order(exiting, viewpoint) !== order(full, viewpoint)) {
          differ += 1;
          break;
        }
      }
    }
    assert.equal(differ, 0, `${differ} of 1,000 scenes built another tree`);
  });

  test("lets go of the layers its pools hold when released", () => {
    // The renderer's tree of panels outlives its panels. Goes red with a
    // pooled polygon still holding a gone panel's root.
    const [root] = siblings("");
    const tree = new LayerTree({ tie: byPaintOrder });
    tree.begin();
    tree.add(root, 0, placed(0), 100, 100);
    tree.build();
    const [polygon] = tree.pieces;
    tree.release();
    assert.equal(tree.root, null);
    assert.equal(polygon.layer, null);
  });

  test("splits by the shallowest layer first", () => {
    const [root] = siblings("");
    const door = document.createElement("div");
    root.appendChild(door);
    const tree = new LayerTree({ tie: byPaintOrder });
    tree.begin();
    // The door is added first, but the root is nested in fewer layers.
    tree.add(door, 1, placed(0, Math.PI / 3), 100, 100);
    tree.add(root, 0, placed(0), 100, 100);
    tree.build();
    assert.equal(tree.root?.pieces[0].layer, root);
    assert.equal(tree.pieces.filter((piece) => piece.layer === door).length, 2);
  });

  test("leaves out a layer with no area, and one a perspective takes behind the eye", () => {
    const [flat, gone] = siblings("", "");
    const behindEye = new THREE.Matrix4().set(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1);
    const tree = new LayerTree({ tie: byPaintOrder });
    tree.begin();
    assert.equal(tree.add(flat, 0, placed(0), 0, 100), false);
    assert.equal(tree.add(gone, 0, behindEye, 100, 100), false);
    tree.build();
    assert.equal(tree.root, null);
    assert.deepEqual(walked(tree, IN_FRONT), []);
  });

  test("rebuilds from its pools, making nothing new for a panel it has seen", () => {
    const [root] = siblings("");
    const door = document.createElement("div");
    root.appendChild(door);
    const tree = new LayerTree({ tie: byPaintOrder });
    const build = () => {
      tree.begin();
      tree.add(root, 0, placed(0), 100, 100);
      tree.add(door, 1, placed(0, Math.PI / 3), 100, 100);
      tree.build();
      return new Set(tree.pieces);
    };
    const first = build();
    const second = build();
    assert.deepEqual(second, first, "the same pieces, taken from the pool again");
    for (const piece of second) {
      assert.ok(piece.halfPlanes.length <= 1, "and each starts with no half-planes");
    }
  });
});
