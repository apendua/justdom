import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hingeHeight, leafAngles, leafPoint, progressAt } from "./turn.js";

const steps = Array.from({ length: 101 }, (_, i) => i / 100);

describe("a turning leaf", () => {
  it("lies flat on the right, then flat on the left", () => {
    assert.deepEqual(leafAngles(0, 0.6), { spine: 0, edge: 0 });
    assert.deepEqual(leafAngles(1, 0.6), { spine: Math.PI, edge: Math.PI });
  });

  it("never dips below its hinge", () => {
    for (const p of steps) {
      for (const along of steps) {
        assert.ok(leafPoint(along, 1, leafAngles(p, 0.6)).z >= -1e-9);
      }
    }
  });

  it("keeps its hinge above the pages it leans over", () => {
    for (const [right, left] of [
      [10, 1],
      [1, 10],
      [5, 5],
    ]) {
      for (const p of steps) {
        const { spine } = leafAngles(p, 0.6);
        const height = hingeHeight(spine, right, left);
        assert.ok(height >= (spine < Math.PI / 2 ? right : left) - 1e-9);
      }
      assert.equal(hingeHeight(0, right, left), right);
      assert.equal(hingeHeight(Math.PI, right, left), left);
    }
  });

  it("follows a hand from one edge to the other", () => {
    assert.equal(progressAt(1, 1), 0);
    assert.equal(progressAt(-1, 1), 1);
    assert.ok(Math.abs(progressAt(0, 1) - 0.5) < 1e-12);
  });
});
