import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import * as THREE from "three";
import { Signal } from "justdom-signal";
import { leafPoint } from "justdom-three";
import { drawBook, GAP } from "./drawBook.js";
import { leavesOf, readPages } from "./pages.js";
import { hardcover } from "./presets.js";
import { createShape, hingeHeight, leafAngles, openAngles, shapeAt } from "./turn.js";
import { Turning } from "./turning.js";
import { markup, testScene } from "./test/scene.js";

const { paperThickness: PAPER, boardThickness: BOARD, width: WIDTH, softness } = hardcover;

/** @type {(() => void)[]} */
const cleanups = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

/**
 * A book drawn from a state that the test moves.
 *
 * @param {number} count How many pages.
 * @param {"single" | "double"} [sides]
 * @param {(page: number) => string} [content]
 */
async function drawn(count, sides = "double", content) {
  const { source, page, children } = markup(count, content);
  const scene = testScene();
  const read = readPages(source);
  const turning = new Turning({
    leaves: leavesOf(read.count, sides),
    pages: read.pages,
    opening: Signal.of(0),
    turnTime: 1,
  });
  const unmount = scene.mount(drawBook(scene.ctx, turning, [], hardcover));
  cleanups.push(() => {
    unmount();
    source.remove();
  });
  await scene.settle();
  return {
    ...scene,
    page,
    children,
    turning,
    unmount,
    /** Hold the leaves at a position. @param {number} turned */
    async hold(turned) {
      turning.open(Math.round(turned));
      turning.endSession();
      turning.turned = turned;
      await scene.settle();
    },
  };
}

/**
 * How high the top of a part of one side is over a place, in a plane that may
 * slope.
 *
 * @param {THREE.Mesh} mesh
 * @param {number} x
 * @param {number} [top] Where its top is in its own frame.
 */
const topAt = (mesh, x, top = 1) => {
  const [a, b] = [0, 1].map((at) => new THREE.Vector3(at, 0, top).applyMatrix4(mesh.matrix));
  return a.z + ((b.z - a.z) * (x - a.x)) / (b.x - a.x);
};

/** @param {number} actual @param {number} expected @param {string} what @param {number} [within] */
const near = (actual, expected, what, within = 1e-7) =>
  assert.ok(Math.abs(actual - expected) < within, `${what}: ${actual}, not ${expected}`);

/** How an open book of so many leaves lies. @param {number} turned @param {number} leaves */
const shapeOf = (turned, leaves) => shapeAt(turned, leaves, hardcover, createShape());
const { arch: FLAT } = createShape();

/** Something for a page's panel to draw. */
const BOX = `<div style="width: 10px; height: 10px; background: red"></div>`;

/** What a page's panel is bent by. @param {THREE.Object3D} group */
function uniformsOf(group) {
  /** @type {THREE.ShaderMaterial[]} */
  const materials = [];
  group.traverse((object) => {
    const material = object instanceof THREE.Mesh ? object.material : null;
    if (material instanceof THREE.ShaderMaterial && "uLeaf" in material.uniforms) {
      materials.push(material);
    }
  });
  assert.ok(materials.length > 0);
  return materials[0].uniforms;
}

describe("the gap between a page and its paper", () => {
  it("is more than a panel's straight strips dip towards the paper", () => {
    // A panel bends in this many columns (`CURVE_COLUMNS` in justdom-three).
    const strips = 16;
    const angles = { spine: 0, edge: 0 };
    const at = (/** @type {number} */ along) =>
      leafPoint(along, WIDTH, angles.spine, angles.edge, { x: 0, z: 0, angle: 0 });
    let closest = Infinity;
    for (let step = 0; step <= 200; step += 1) {
      leafAngles(step / 200, softness, angles);
      // From one slope to another, 13 degrees both, which bends it a little more.
      angles.spine = angles.spine * 1.15 - 0.23;
      angles.edge = angles.edge * 1.15 - 0.23;
      for (const side of [1, -1]) {
        const lift = side * (PAPER / 2 + GAP);
        const corner = (/** @type {number} */ i) => {
          const { x, z, angle } = at((i / strips) * WIDTH);
          return { x: x - lift * Math.sin(angle), z: z + lift * Math.cos(angle) };
        };
        for (let i = 0; i < strips; i += 1) {
          const from = corner(i);
          const to = corner(i + 1);
          for (let t = 0; t <= 1; t += 0.125) {
            const paper = at(((i + t) / strips) * WIDTH);
            const x = from.x + (to.x - from.x) * t - paper.x;
            const z = from.z + (to.z - from.z) * t - paper.z;
            const above = side * (z * Math.cos(paper.angle) - x * Math.sin(paper.angle));
            closest = Math.min(closest, above - PAPER / 2);
          }
        }
      }
    }
    assert.ok(closest > 0, `${closest}`);
    // The strips do dip, so the sweep measures something.
    assert.ok(closest < 0.9 * GAP, `${closest}`);
  });
});

describe("where the parts of a book lie", () => {
  /**
   * @typedef {object} Expected
   * @property {[number, number]} boards How far the two boards have turned,
   *   from 0 to 1.
   * @property {[number, number]} blocks How many leaves are in the right-hand
   *   block, and in the left-hand one.
   * @property {number | null} paper The height of the turning leaf's hinge, the
   *   dip of the gutter left out.
   * @property {string} faces The visible faces, by leaf.
   */
  const half = BOARD / 2;

  /** @type {["single" | "double", number, number, Expected][]} */
  const cases = [
    // Four leaves: two covers, and two of paper.
    [
      ...["double", 4, 0],
      {
        boards: [0, 0],
        blocks: [2, 0],
        paper: null,
        faces: "0f",
      },
    ],
    [
      ...["double", 4, 0.5],
      {
        boards: [0.5, 0],
        blocks: [2, 0],
        paper: null,
        faces: "0f 1f",
      },
    ],
    [
      ...["double", 4, 1.5],
      {
        boards: [1, 0],
        blocks: [1, 0],
        // Not upright at the hinge yet, and the right side is the higher.
        paper: BOARD + PAPER + PAPER / 2,
        faces: "1f 1b 2f",
      },
    ],
    [
      ...["double", 4, 2],
      {
        boards: [1, 0],
        blocks: [1, 1],
        paper: null,
        faces: "1b 2f",
      },
    ],
    [
      ...["double", 4, 4],
      {
        boards: [1, 1],
        blocks: [0, 2],
        paper: null,
        faces: "3b",
      },
    ],
    // Six leaves: two covers, and four of paper with blank backs.
    [
      ...["single", 4, 1.02],
      {
        boards: [1, 0],
        blocks: [3, 0],
        // Barely off the right side, and on its way up to the seam, which the
        // two leaves it will lie beside reach.
        paper: BOARD + (3 + 0.96 * 2 * 0.02 ** (1 + softness)) * PAPER + PAPER / 2,
        faces: "1f 2f",
      },
    ],
    [
      ...["single", 4, 3.5],
      {
        boards: [1, 0],
        blocks: [1, 2],
        // Two leaves under it on the left, and one on the right, which hangs
        // from the seam as high as they are.
        paper: BOARD + 2 * PAPER + PAPER / 2,
        faces: "3f 4f",
      },
    ],
  ].map((row) => /** @type {any} */ (row));

  for (const [sides, count, turned, expected] of cases) {
    it(`at ${turned} with ${sides} sides`, async () => {
      const book = await drawn(count, sides);
      await book.hold(turned);
      const { part, turning } = book;

      const { leafCount } = turning;
      const shape = shapeOf(turned, leafCount);
      const { right, left, arch } = shape;

      // Each cover is hinged at the seam, and slopes from it with its side.
      const closed = BOARD + (leafCount - 2) * PAPER;
      const hinges = expected.boards.map((share, i) => {
        const name = i === 0 ? "book-front-board" : "book-back-board";
        const { spine } = openAngles(share, 0, shape, FLAT, { spine: 0, edge: 0 });
        const [under, over] = i === 0 ? [closed, 0] : [0, closed];
        const hinge = hingeHeight(share * Math.PI, under + right.lift, over + left.lift) + half;
        near(part(name).position.z, hinge, name);
        near(-part(name).rotation.y, spine, `${name}'s turn`);
        return hinge;
      });
      if (turned === 1.02) {
        near(hinges[0] + half, BOARD + 4 * PAPER, "the cover reaches the top of the pile", PAPER);
      }

      const heights = ["book-right-block", "book-left-block"].map((name, i) => {
        const block = part(name);
        assert.equal(block.visible, expected.blocks[i] > 0, name);
        if (!block.visible) return 0;
        const { lift, tilt } = i === 0 ? right : left;
        const { position } = block.geometry.attributes;
        const top = BOARD + expected.blocks[i] * PAPER;
        const last = position.count - 6;
        near(position.getX(0), 0, `${name} from`);
        near(position.getZ(0), top + lift - arch.dip, `${name} at the spine`);
        near(position.getZ(2), BOARD + lift, `${name}'s foot there`);
        const reach = (i === 0 ? 1 : -1) * WIDTH;
        near(position.getX(last), reach, `${name} to`, 0.002 * WIDTH);
        near(position.getZ(last), top, `${name} at its free edge`, 0.1 * PAPER);
        // The cover under it, which slopes by its own tilt.
        const cover = BOARD + lift - Math.abs(position.getX(last)) * Math.tan(tilt);
        near(position.getZ(last + 2), cover, `${name}'s foot there`);
        return position.getZ(0);
      });
      // The seam shows between two pages, a little over the paper of both.
      const isBetween = expected.blocks.every((count) => count > 0);
      assert.equal(part("book-seam").visible, isBetween);
      if (isBetween) near(part("book-seam").position.z, Math.min(...heights) + GAP / 2, "the seam");

      // The spine covers both boards, whichever is higher.
      const spine = part("book-spine");
      near(spine.position.z - spine.scale.z / 2, Math.min(...hinges) - half, "the spine's foot");
      near(spine.position.z + spine.scale.z / 2, Math.max(...hinges) + half, "the spine's top");

      for (const name of ["book-paper", "book-front-shade", "book-back-shade"]) {
        assert.equal(part(name).visible, expected.paper !== null, name);
        if (expected.paper !== null)
          near(part(name).position.z, expected.paper - arch.dip, name, 0.02 * PAPER);
      }

      const visible = turning.faces
        .peek()
        .filter(({ page }) => book.root.getObjectByName(`book-page-${page}`)?.visible)
        .map(({ leaf, side }) => `${leaf}${side[0]}`);
      assert.deepEqual(visible.sort(), expected.faces.split(" ").sort());
    });
  }

  it("lifts the paper of a leaf with a blank side up to where its page would be", async () => {
    // Four leaves, of which the third has page 3 on its front and nothing behind.
    const book = await drawn(3);
    for (const [turned, under, lifted] of /** @type {const} */ ([
      // Both begin to turn with a page up, and the first lands with one up too.
      [1.001, 1, 0],
      [1.999, 0, 0],
      [2.001, 0, 0],
      // The blank one covers page 2, which is drawn over its own paper.
      [2.999, 1, PAPER / 2 + GAP],
    ])) {
      await book.hold(turned);
      const { left, right, arch } = shapeOf(turned, 4);
      const { lift } = turned % 1 < 0.5 ? right : left;
      const rest = BOARD + under * PAPER + PAPER / 2 + lift - arch.dip;
      near(book.part("book-paper").position.z, rest + lifted, `at ${turned}`, 0.1 * PAPER);
    }
  });

  it("bends each page with its leaf, from its own hinge", async () => {
    const book = await drawn(4, "double", () => BOX);
    await book.hold(1.3);
    // A panel reads its angles when it is drawn, and when it is asked for a hit.
    book.aim(0, 0);
    const lift = (PAPER / 2 + GAP) / (WIDTH / hardcover.page.width);
    const shape = shapeOf(1.3, 4);
    const { spine, edge } = openAngles(0.3, softness, shape, shape.arch, { spine: 0, edge: 0 });
    // The right side is the higher, so the leaf lands on a slope.
    const landed = Math.PI + shape.left.tilt;
    for (const [page, expected] of /** @type {const} */ ([
      [1, [1, spine, edge, lift]],
      [2, [-1, landed - spine, landed - edge, lift]],
    ])) {
      const group = book.root.getObjectByName(`book-page-${page}`);
      assert.ok(group);
      const leaf = uniformsOf(group).uLeaf.value.toArray();
      expected.forEach((value, i) => near(leaf[i], value, `page ${page}, ${i}`));
    }
  });

  it("stands a guard on each side as thick as the side, with the strip close over it", async () => {
    const book = await drawn(4);
    const height = (hardcover.page.height / hardcover.page.width) * WIDTH;
    const lone = 2 * PAPER;
    for (const [turned, right, left] of [
      [0, 2 * BOARD + lone, 0],
      [0.5, BOARD + lone, 0],
      [1, BOARD + lone, BOARD],
      [2.5, BOARD, BOARD + PAPER],
      [4, 0, 2 * BOARD + lone],
    ]) {
      await book.hold(turned);
      for (const [side, way, top] of /** @type {const} */ ([
        ["right", 1, right],
        ["left", -1, left],
      ])) {
        const guard = book.part(`book-${side}-guard`);
        const bounds = new THREE.Box3().setFromObject(guard);
        const shape = shapeOf(turned, 4);
        const { lift, tilt } = top > 0 ? shape[side] : { lift: 0, tilt: 0 };
        const isPaper = top > BOARD && top < 2 * BOARD;
        const { dip, spine, edge } = isPaper ? shape.arch : FLAT;
        const fall = tilt - (spine + edge) / 2;
        const reach = WIDTH * Math.cos(fall);
        const [from, to] = [bounds.min.x, bounds.max.x];
        near(from, way > 0 ? 0 : -reach, `${side} from`);
        near(to, way > 0 ? reach : 0, `${side} to`);
        near(bounds.max.y, height / 2, "top");
        const round = 0.02 * PAPER;
        near(topAt(guard, way * reach, 0), 0, "under the book", round);
        near(topAt(guard, way * reach), top + 2 * GAP, `the ${side} guard at ${turned}`, round);
        near(topAt(guard, 0), top + lift - dip + 2 * GAP, `and at the spine`);
        const strip = book.part(`book-${side}-strip`);
        const area = new THREE.Box3().setFromObject(strip);
        near(area.min.x, way > 0 ? 0.76 * WIDTH : -WIDTH, "the strip from", 0.005 * WIDTH);
        near(area.max.x, way > 0 ? WIDTH : -0.76 * WIDTH, "the strip to", 0.005 * WIDTH);
        near(area.max.y, height / 2, "the strip's top");
        // Close over the page where the strip ends, and over the guard all along.
        for (const along of [0.76, 1]) {
          const at = { x: 0, z: 0, angle: 0 };
          const { x, z } = leafPoint(along * WIDTH, WIDTH, spine - tilt, edge - tilt, at);
          const page = top + lift - dip + z;
          const over = topAt(strip, way * x, 0) - page;
          assert.ok(over > 2.9 * GAP && over < 4 * GAP, `the ${side} strip at ${turned}: ${over}`);
          assert.ok(topAt(strip, way * x, 0) > topAt(guard, way * x) + GAP / 2, "over the guard");
        }
      }
    }
  });

  it("bends the paper as the leaf is bent, with a shadow over each side", async () => {
    const book = await drawn(4);
    await book.hold(1.3);
    const shape = shapeOf(1.3, 4);
    const { spine, edge } = openAngles(0.3, softness, shape, shape.arch, { spine: 0, edge: 0 });
    const { x, z, angle } = leafPoint(WIDTH, WIDTH, spine, edge, { x: 0, z: 0, angle: 0 });
    for (const [name, lift] of /** @type {const} */ ([
      ["book-paper", 0],
      ["book-front-shade", PAPER / 2 + 3 * GAP],
      ["book-back-shade", -PAPER / 2 - 3 * GAP],
    ])) {
      const { position, color } = book.part(name).geometry.attributes;
      const last = 64;
      assert.ok(Math.abs(position.getX(last) - (x - lift * Math.sin(angle))) < 1e-7, name);
      assert.ok(Math.abs(position.getZ(last) - (z + lift * Math.cos(angle))) < 1e-7, name);
      if (lift) assert.ok(Math.abs(color.getW(last) - 0.32 * Math.sin(angle)) < 1e-7, name);
    }
  });

  it("has a shadow over each open page where it rises, and none over a bare cover", async () => {
    const book = await drawn(20);
    assert.equal(book.turning.leafCount, 12);
    for (const [turned, right, left] of /** @type {const} */ ([
      [1, true, false],
      [5, true, true],
      [11, false, true],
    ])) {
      await book.hold(turned);
      const shades = [book.part("book-right-shade"), book.part("book-left-shade")];
      assert.deepEqual(
        shades.map(({ visible }) => visible),
        [right, left],
      );
      if (turned !== 5) continue;
      for (const { geometry } of shades) {
        const { color } = geometry.attributes;
        // Dark by the spine and clear at the free edge, which comes down.
        assert.ok(color.getW(0) > 0.01 && color.getW(16) === 0);
      }
      // Over the page, and under that of a thin leaf that only begins to turn.
      for (const [i, name] of ["book-right-block", "book-left-block"].entries()) {
        const paper = book.part(name).geometry.attributes.position.getZ(0);
        const shade = shades[i].position.z + shades[i].geometry.attributes.position.getZ(0);
        assert.ok(shade - paper > 1.2 * GAP && shade - paper < GAP + 0.0002, name);
      }
    }
  });

  it("draws the paper from both sides, and each shadow over the page on its side", async () => {
    const book = await drawn(4);
    for (const [name, side] of /** @type {const} */ ([
      ["book-paper", THREE.DoubleSide],
      ["book-front-shade", THREE.FrontSide],
      ["book-back-shade", THREE.BackSide],
      ["book-right-shade", THREE.FrontSide],
      ["book-left-shade", THREE.BackSide],
    ])) {
      const mesh = book.part(name);
      const material = /** @type {THREE.Material} */ (mesh.material);
      assert.equal(material.side, side, name);
      // Its geometry's bounds are those of a flat sheet.
      assert.equal(mesh.frustumCulled, false, name);
      if (name !== "book-paper") {
        // Past the slots of the world's panels, and short of a draggable panel's strips.
        assert.ok(mesh.renderOrder > 5e7 && mesh.renderOrder < 1e8, name);
        assert.ok(material.transparent, name);
        assert.equal(material.depthWrite, false, name);
      }
    }
  });
});

describe("the pages of a thick book", () => {
  /** Where a page is drawn at its spine side and at its free edge, in the scene. */
  const sides = (/** @type {THREE.Object3D} */ group, /** @type {1 | -1} */ way) => {
    const { uLeaf } = uniformsOf(group);
    const [, spine, edge] = uLeaf.value.toArray();
    return [0, WIDTH].map((along) => {
      const { x, z } = leafPoint(along, WIDTH, spine, edge, { x: 0, z: 0, angle: 0 });
      const at = new THREE.Vector3(way * (x - WIDTH / 2), 0, z).divideScalar(group.scale.x);
      return group.localToWorld(at);
    });
  };

  it("meet at the spine, with the last one hanging from the pile beside it", async () => {
    const book = await drawn(200, "double", () => BOX);
    await book.hold(100);
    for (const turned of [2, 30, 51, 100]) {
      await book.hold(turned);
      book.aim(0, 0);
      const [left, right] = [2 * turned - 2, 2 * turned - 1].map((page, i) => {
        const group = book.root.getObjectByName(`book-page-${page}`);
        assert.ok(group, `page ${page} at ${turned}`);
        return sides(group, i === 0 ? -1 : 1);
      });
      near(left[0].x, 0, "the left page at the spine");
      near(right[0].x, 0, "the right page at the spine");
      near(left[0].z, right[0].z, `the pages at the spine, at ${turned}`);
      near(
        right[1].z,
        BOARD + (101 - turned) * PAPER - PAPER / 2,
        "the right page's free edge",
        0.1 * PAPER,
      );
      near(
        left[1].z,
        BOARD + (turned - 1) * PAPER - PAPER / 2,
        "the left page's free edge",
        0.1 * PAPER,
      );
    }
  });

  it("take presses where they slope and are bent, and none while a leaf turns", async () => {
    const book = await drawn(200);
    for (const [turned, page, x] of [
      [100, 199, 0.3],
      [51, 100, -0.1],
      [51, 101, 0.6],
    ]) {
      await book.hold(turned);
      let presses = 0;
      const count = () => {
        presses += 1;
      };
      book.page(page).addEventListener("click", count);
      book.aim(x * WIDTH, 0);
      book.press();
      assert.equal(presses, 1, `page ${page}`);
      await book.hold(turned - 0.01);
      book.aim(x * WIDTH, 0);
      book.press();
      assert.equal(presses, 1, `page ${page} while a leaf turns`);
      book.page(page).removeEventListener("click", count);
    }
  });
});

describe("a frame of a turn", () => {
  it("writes into the objects it has", async () => {
    const book = await drawn(8);
    await book.hold(1);
    book.turning.open(3);
    book.run(300);
    const parts = ["book-paper", "book-front-shade", "book-back-shade"].map(book.part);
    const kept = () =>
      parts.flatMap(({ geometry, material }) => [
        geometry,
        material,
        geometry.attributes.position,
        geometry.attributes.position.array,
        geometry.attributes.color,
        geometry.attributes.color.array,
      ]);
    const before = kept();
    const versions = parts.map(({ geometry }) => geometry.attributes.position);
    const was = versions.map((attribute) => /** @type {any} */ (attribute).version);
    const children = [...(book.root.getObjectByName("book")?.children ?? [])];
    book.run(100);
    kept().forEach((object, i) => assert.equal(object, before[i]));
    assert.deepEqual(book.root.getObjectByName("book")?.children, children);
    versions.forEach((attribute, i) =>
      assert.ok(/** @type {any} */ (attribute).version > was[i], "it was drawn anew"),
    );
  });

  it("is written only while something moves", async () => {
    const book = await drawn(8);
    await book.hold(2);
    const board = book.part("book-front-board");
    board.position.z = 7;
    book.run(200);
    assert.equal(board.position.z, 7);
    book.turning.open(3);
    book.run(200);
    assert.notEqual(board.position.z, 7);
  });
});
