import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { leafPoint } from "justdom-three";
import { leavesOf } from "./pages.js";
import { hardcover } from "./presets.js";
import { hingeHeight, leafAngles, progressAt, slopesAt, stackHeight } from "./turn.js";

const steps = Array.from({ length: 101 }, (_, i) => i / 100);
const angles = { spine: 0, edge: 0 };

describe("a turning leaf", () => {
  it("lies flat on the right, then flat on the left", () => {
    assert.deepEqual({ ...leafAngles(0, 0.6, angles) }, { spine: 0, edge: 0 });
    assert.deepEqual({ ...leafAngles(1, 0.6, angles) }, { spine: Math.PI, edge: Math.PI });
  });

  it("has turned all the way or not at all past either end", () => {
    assert.deepEqual({ ...leafAngles(-3, 0.6, angles) }, { spine: 0, edge: 0 });
    assert.deepEqual({ ...leafAngles(4, 0.6, angles) }, { spine: Math.PI, edge: Math.PI });
  });

  it("writes into the object it is given", () => {
    assert.equal(leafAngles(0.5, 0.6, angles), angles);
  });

  it("leads with its free edge, and a board does not bend", () => {
    for (const p of steps.slice(1, -1)) {
      leafAngles(p, 0.7, angles);
      assert.ok(angles.edge > angles.spine);
      leafAngles(p, 0, angles);
      assert.ok(Math.abs(angles.edge - angles.spine) < 1e-12);
    }
  });

  it("never dips below its hinge", () => {
    const point = { x: 0, z: 0, angle: 0 };
    for (const softness of [0, hardcover.softness, 1]) {
      for (const p of steps) {
        const { spine, edge } = leafAngles(p, softness, angles);
        for (const along of steps) {
          assert.ok(leafPoint(along, 1, spine, edge, point).z >= -1e-9);
        }
      }
    }
  });

  for (const sides of /** @type {const} */ (["single", "double"])) {
    it(`keeps its hinge above the side it leans over, ${sides} sided`, () => {
      const leaves = leavesOf(12, sides);
      const thickness = leaves.map(({ board }) =>
        board ? hardcover.boardThickness : hardcover.paperThickness,
      );
      const sum = (/** @type {number[]} */ list) => list.reduce((a, b) => a + b, 0);
      for (let i = 0; i < leaves.length; i += 1) {
        const left = sum(thickness.slice(0, i));
        const right = sum(thickness.slice(i + 1));
        for (const p of steps) {
          const { spine } = leafAngles(p, leaves[i].board ? 0 : hardcover.softness, angles);
          const height = hingeHeight(spine, right, left);
          assert.ok(
            height >= (spine < Math.PI / 2 ? right : left) - 1e-12,
            `leaf ${i} at ${i + p} is at ${height}, between ${right} and ${left}`,
          );
        }
        assert.equal(hingeHeight(0, right, left), right);
        assert.equal(hingeHeight(Math.PI, right, left), left);
      }
    });
  }

  it("follows a hand from one edge to the other", () => {
    assert.equal(progressAt(1, 1), 0);
    assert.equal(progressAt(-1, 1), 1);
    assert.equal(progressAt(2, 1), 0);
    assert.ok(Math.abs(progressAt(0, 1) - 0.5) < 1e-12);
  });
});

describe("the slopes of a book's two sides", () => {
  const LEAVES = 102;
  const level = () => ({ right: { lift: 0, tilt: 0 }, left: { lift: 0, tilt: 0 } });
  const at = (/** @type {number} */ turned) => slopesAt(turned, LEAVES, hardcover, level());

  it("are level in the middle, and elsewhere on the higher side", () => {
    assert.deepEqual(at(LEAVES / 2), level());
    assert.equal(at(20).right.lift, 0);
    assert.ok(at(20).left.tilt > 0);
    assert.equal(at(80).left.lift, 0);
    assert.ok(at(80).right.tilt > 0);
  });

  it("bring both sides to one height at the spine, and each down to its own", () => {
    for (let turned = 1; turned < LEAVES; turned += 1) {
      const { right, left } = at(turned);
      const heights = [LEAVES - turned, turned].map((count) => stackHeight(count, hardcover));
      assert.ok(Math.abs(heights[0] + right.lift - heights[1] - left.lift) < 1e-12);
      for (const { lift, tilt } of [right, left]) {
        assert.ok(Math.abs(Math.sin(tilt) * hardcover.width - lift) < 1e-12);
      }
    }
  });

  it("keep a turning leaf over the leaves under it", () => {
    const point = { x: 0, z: 0, angle: 0 };
    const { width, softness } = hardcover;
    for (const leaf of [1, 2, 20, 50, 51, 99, 100]) {
      for (const p of steps) {
        const { right, left } = at(leaf + p);
        const { spine, edge } = leafAngles(p, softness, angles);
        const piles = [LEAVES - 1 - leaf, leaf].map((count) => stackHeight(count, hardcover));
        const hinge = hingeHeight(spine, piles[0] + right.lift, piles[1] + left.lift);
        const share = (Math.PI + right.tilt + left.tilt) / Math.PI;
        for (const along of steps.slice(1)) {
          leafPoint(along, 1, spine * share - right.tilt, edge * share - right.tilt, point);
          const x = point.x * width;
          const [pile, { lift, tilt }] = x > 0 ? [piles[0], right] : [piles[1], left];
          // At the spine a leaf is beside the top one of the other side, not on it.
          const under = pile + lift - Math.abs(x) * Math.tan(tilt);
          assert.ok(
            hinge + point.z * width >= under - hardcover.paperThickness / 4,
            `leaf ${leaf} at ${p}, ${along}: ${hinge + point.z * width} under ${under}`,
          );
        }
      }
    }
  });
});
