import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { leafPoint } from "justdom-three";
import { leavesOf } from "./pages.js";
import { hardcover } from "./presets.js";
import {
  createShape,
  hingeHeight,
  leafAngles,
  openAngles,
  progressAt,
  shapeAt,
  stackHeight,
} from "./turn.js";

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

describe("the shape of an open book", () => {
  const LEAVES = 102;
  const { width, softness, paperThickness, boardThickness } = hardcover;
  const at = (/** @type {number} */ turned, count = LEAVES) =>
    shapeAt(turned, count, hardcover, createShape());

  it("is level in the middle, and elsewhere on the higher side", () => {
    const level = { lift: 0, tilt: 0 };
    assert.deepEqual([at(LEAVES / 2).right, at(LEAVES / 2).left], [level, level]);
    assert.equal(at(20).right.lift, 0);
    assert.ok(at(20).left.tilt > 0);
    assert.equal(at(80).left.lift, 0);
    assert.ok(at(80).right.tilt > 0);
  });

  it("brings both sides to one height at the spine, and each down to its own", () => {
    for (let turned = 1; turned < LEAVES; turned += 1) {
      const { right, left } = at(turned);
      const heights = [LEAVES - turned, turned].map((count) => stackHeight(count, hardcover));
      assert.ok(Math.abs(heights[0] + right.lift - heights[1] - left.lift) < 1e-12);
      for (const { lift, tilt } of [right, left]) {
        assert.ok(Math.abs(Math.sin(tilt) * width - lift) < 1e-12);
      }
    }
  });

  it("arches an open page out of the gutter, and a closed book not at all", () => {
    for (const turned of [0, LEAVES]) {
      assert.deepEqual(at(turned).arch, { dip: 0, spine: 0, edge: 0 });
    }
    for (let turned = 1; turned < LEAVES; turned += 1) {
      const { dip, spine, edge } = at(turned).arch;
      assert.ok(Math.abs(spine - edge - hardcover.arch) < 1e-12);
      assert.ok(spine > 0 && edge <= 1e-12, `up at the spine and not at the edge, at ${turned}`);
      const end = leafPoint(width, width, spine, edge, { x: 0, z: 0, angle: 0 });
      assert.ok(Math.abs(end.z - dip) < 1e-12, "it comes up by as much as it dips");
      const thinner = (Math.min(turned, LEAVES - turned) - 1) * paperThickness;
      assert.ok(dip >= 0 && dip <= thinner, "the gutter stays over the covers");
    }
    assert.ok(at(LEAVES / 2).arch.dip > at(5).arch.dip);
  });

  it("is flat for a preset without an arch", () => {
    const flat = { ...hardcover, arch: 0 };
    const { arch } = shapeAt(LEAVES / 2, LEAVES, flat, createShape());
    assert.deepEqual(arch, { dip: 0, spine: 0, edge: 0 });
  });

  it("has a leaf lie as its side does at both ends of a turn", () => {
    const shape = at(20);
    const { arch, right, left } = shape;
    assert.deepEqual({ ...openAngles(0, softness, shape, arch, angles) }, {
      spine: arch.spine - right.tilt,
      edge: arch.edge - right.tilt,
    }); // prettier-ignore
    assert.deepEqual({ ...openAngles(1, softness, shape, arch, angles) }, {
      spine: Math.PI + left.tilt - arch.spine,
      edge: Math.PI + left.tilt - arch.edge,
    }); // prettier-ignore
  });

  for (const count of [6, LEAVES]) {
    it(`keeps a turning leaf over the open pages, of ${count} leaves`, () => {
      const point = { x: 0, z: 0, angle: 0 };
      /** The height of an open page over places along it, as a function of x. */
      const surface = (
        /** @type {number} */ top,
        /** @type {number} */ spine,
        /** @type {number} */ edge,
      ) => {
        const places = steps.map((along) => {
          const { x, z } = leafPoint(along * width, width, spine, edge, point);
          return [x, top + z];
        });
        return (/** @type {number} */ x) => {
          const next = Math.max(
            1,
            places.findIndex(([at]) => at >= x),
          );
          const [[x0, z0], [x1, z1]] = [places[next - 1], places[next]];
          return x > places[places.length - 1][0]
            ? -Infinity
            : z0 + ((z1 - z0) * (x - x0)) / (x1 - x0);
        };
      };
      for (const leaf of new Set([1, 2, count >> 1, count - 3, count - 2])) {
        for (const p of steps) {
          const shape = at(leaf + p, count);
          const { arch, right, left } = shape;
          const piles = [count - 1 - leaf, leaf].map((under) => stackHeight(under, hardcover));
          // Where there is no paper left on a side, its cover is bare and flat.
          const [onRight, onLeft] = [
            [piles[0], right],
            [piles[1], left],
          ].map(([pile, slope]) => {
            const { lift, tilt } = /** @type {{ lift: number, tilt: number }} */ (slope);
            const bare = pile === boardThickness;
            const { dip, spine, edge } = bare ? createShape().arch : arch;
            return surface(Number(pile) + lift - dip, spine - tilt, edge - tilt);
          });
          const { spine, edge } = openAngles(p, softness, shape, arch, angles);
          const hinge =
            hingeHeight(
              leafAngles(p, softness, { spine: 0, edge: 0 }).spine,
              piles[0] + right.lift,
              piles[1] + left.lift,
            ) - arch.dip;
          for (const along of steps.slice(1)) {
            const { x, z } = leafPoint(along * width, width, spine, edge, point);
            // At the spine a leaf is beside the top one of the other side, not on it.
            const under = x > 0 ? onRight(x) : onLeft(-x);
            assert.ok(
              hinge + z >= under - paperThickness / 2,
              `leaf ${leaf} at ${p}, ${along}: ${hinge + z} under ${under}`,
            );
          }
        }
      }
    });
  }
});
