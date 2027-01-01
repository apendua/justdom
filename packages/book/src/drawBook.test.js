import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import * as THREE from "three";
import { Signal } from "justdom-signal";
import { leafPoint } from "justdom-three";
import { drawBook, GAP } from "./drawBook.js";
import { leavesOf, readPages } from "./pages.js";
import { hardcover } from "./presets.js";
import { leafAngles, slopesAt } from "./turn.js";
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

/** @param {number} actual @param {number} expected @param {string} what */
const near = (actual, expected, what) =>
  assert.ok(Math.abs(actual - expected) < 1e-7, `${what}: ${actual}, not ${expected}`);

const level = () => ({ right: { lift: 0, tilt: 0 }, left: { lift: 0, tilt: 0 } });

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
   * @property {number} front The height of the front board's hinge.
   * @property {number} back
   * @property {[number, number]} turned How far the two boards have turned.
   * @property {[number, number]} blocks How many leaves are in the right-hand
   *   block, and in the left-hand one.
   * @property {[number, number]} [lift] How far they are lifted at the spine.
   * @property {number | null} paper The height of the turning leaf's hinge.
   * @property {string} faces The visible faces, by leaf.
   */
  const half = BOARD / 2;

  /** @type {["single" | "double", number, number, Expected][]} */
  const cases = [
    // Four leaves: two covers, and two of paper.
    [
      ...["double", 4, 0],
      {
        front: BOARD + 2 * PAPER + half,
        back: half,
        turned: [0, 0],
        blocks: [2, 0],
        paper: null,
        faces: "0f",
      },
    ],
    [
      ...["double", 4, 0.5],
      {
        // Upright, a hinge is level with the higher of the two sides.
        front: BOARD + 2 * PAPER + half,
        back: half,
        turned: [Math.PI / 2, 0],
        blocks: [2, 0],
        paper: null,
        faces: "0f 1f",
      },
    ],
    [
      ...["double", 4, 1.5],
      {
        front: half,
        back: half,
        turned: [Math.PI, 0],
        blocks: [1, 0],
        // Not upright at the hinge yet, and the right side is the higher.
        paper: BOARD + PAPER + PAPER / 2,
        faces: "1f 1b 2f",
      },
    ],
    [
      ...["double", 4, 2],
      {
        front: half,
        back: half,
        turned: [Math.PI, 0],
        blocks: [1, 1],
        paper: null,
        faces: "1b 2f",
      },
    ],
    [
      ...["double", 4, 4],
      {
        front: half,
        back: BOARD + 2 * PAPER + half,
        turned: [Math.PI, Math.PI],
        blocks: [0, 2],
        paper: null,
        faces: "3b",
      },
    ],
    // Six leaves: two covers, and four of paper with blank backs.
    [
      ...["single", 4, 1.02],
      {
        front: half,
        back: half,
        turned: [Math.PI, 0],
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
        front: half,
        back: half,
        turned: [Math.PI, 0],
        blocks: [1, 2],
        // Two leaves under it on the left, and one on the right, which hangs
        // from the seam as high as they are.
        lift: [PAPER, 0],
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

      near(part("book-front-board").position.z, expected.front, "front board");
      near(part("book-back-board").position.z, expected.back, "back board");
      near(-part("book-front-board").rotation.y, expected.turned[0], "front board's turn");
      near(-part("book-back-board").rotation.y, expected.turned[1], "back board's turn");

      ["book-right-block", "book-left-block"].forEach((name, i) => {
        const block = part(name);
        assert.equal(block.visible, expected.blocks[i] > 0, name);
        if (!block.visible) return;
        const lift = expected.lift?.[i] ?? 0;
        const way = i === 0 ? 1 : -1;
        const top = BOARD + expected.blocks[i] * PAPER;
        near(topAt(block, 0), top + lift, `${name} at the spine`);
        near(topAt(block, 0, 0), BOARD + lift, `${name}'s foot there`);
        const edge = way * Math.sqrt(WIDTH ** 2 - lift ** 2);
        near(topAt(block, edge), top, `${name} at its free edge`);
      });
      const bound = Math.max(
        ...expected.blocks.map((n, i) => n * PAPER + (expected.lift?.[i] ?? 0)),
      );
      assert.equal(part("book-seam").visible, bound > 0);
      if (bound > 0) near(part("book-seam").scale.z, bound, "the seam");

      // The spine covers both boards, whichever is higher.
      const spine = part("book-spine");
      near(
        spine.position.z - spine.scale.z / 2,
        Math.min(expected.front, expected.back) - half,
        "the spine's foot",
      );
      near(
        spine.position.z + spine.scale.z / 2,
        Math.max(expected.front, expected.back) + half,
        "the spine's top",
      );

      for (const name of ["book-paper", "book-front-shade", "book-back-shade"]) {
        assert.equal(part(name).visible, expected.paper !== null, name);
        if (expected.paper !== null) near(part(name).position.z, expected.paper, name);
      }

      const visible = turning.faces
        .peek()
        .filter(({ page }) => book.root.getObjectByName(`book-page-${page}`)?.visible)
        .map(({ leaf, side }) => `${leaf}${side[0]}`);
      assert.deepEqual(visible.sort(), expected.faces.split(" ").sort());
    });
  }

  it("bends each page with its leaf, from its own hinge", async () => {
    // Something for the page's panel to draw.
    const box = `<div style="width: 10px; height: 10px; background: red"></div>`;
    const book = await drawn(4, "double", () => box);
    await book.hold(1.3);
    // A panel reads its angles when it is drawn, and when it is asked for a hit.
    book.aim(0, 0);
    const { spine, edge } = leafAngles(0.3, softness, { spine: 0, edge: 0 });
    const lift = (PAPER / 2 + GAP) / (WIDTH / hardcover.page.width);
    // The right side is the higher, so the leaf lands on a slope.
    const { left } = slopesAt(1.3, 4, hardcover, level());
    const share = 1 + left.tilt / Math.PI;
    for (const [page, expected] of /** @type {const} */ ([
      [1, [1, spine * share, edge * share, lift]],
      [2, [-1, (Math.PI - spine) * share, (Math.PI - edge) * share, lift]],
    ])) {
      /** @type {THREE.ShaderMaterial[]} */
      const materials = [];
      book.root.getObjectByName(`book-page-${page}`)?.traverse((object) => {
        const material = object instanceof THREE.Mesh ? object.material : null;
        if (material instanceof THREE.ShaderMaterial && "uLeaf" in material.uniforms) {
          materials.push(material);
        }
      });
      assert.ok(materials.length > 0);
      const leaf = materials[0].uniforms.uLeaf.value.toArray();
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
        const { lift, tilt } = slopesAt(turned, 4, hardcover, level())[side];
        // The covers lie level under the paper.
        const isPaper = top > BOARD && top < 2 * BOARD;
        const [rise, reach] = isPaper ? [lift, WIDTH * Math.cos(tilt)] : [0, WIDTH];
        near(bounds.min.x, way > 0 ? 0 : -reach, `${side} from`);
        near(bounds.max.x, way > 0 ? reach : 0, `${side} to`);
        near(bounds.max.y, height / 2, "top");
        near(topAt(guard, way * reach, 0), 0, "under the book");
        near(topAt(guard, way * reach), top + 2 * GAP, `the ${side} guard at ${turned}`);
        near(topAt(guard, 0), top + rise + 2 * GAP, `and at the spine`);
        const strip = book.part(`book-${side}-strip`);
        const edge = new THREE.Box3().setFromObject(strip);
        near(edge.min.x, way > 0 ? 0.76 * reach : -reach, "the strip from");
        near(edge.max.x, way > 0 ? reach : -0.76 * reach, "the strip to");
        near(edge.max.y, height / 2, "the strip's top");
        near(topAt(strip, way * reach, 0), top + 3 * GAP, `the ${side} strip at ${turned}`);
      }
    }
  });

  it("bends the paper as the leaf is bent, with a shadow over each side", async () => {
    const book = await drawn(4);
    await book.hold(1.3);
    const { spine, edge } = leafAngles(0.3, softness, { spine: 0, edge: 0 });
    const share = 1 + slopesAt(1.3, 4, hardcover, level()).left.tilt / Math.PI;
    const { x, z, angle } = leafPoint(WIDTH, WIDTH, spine * share, edge * share, {
      ...{ x: 0, z: 0, angle: 0 },
    });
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

  it("draws the paper from both sides, and each shadow over the page on its side", async () => {
    const book = await drawn(4);
    for (const [name, side] of /** @type {const} */ ([
      ["book-paper", THREE.DoubleSide],
      ["book-front-shade", THREE.FrontSide],
      ["book-back-shade", THREE.BackSide],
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
  /** The height of a page's spine side and of its free edge, in the scene. */
  const sides = (/** @type {THREE.Object3D} */ group) => {
    const half = (WIDTH / 2) * (1 / group.scale.x);
    const ends = [-half, half].map((x) => group.localToWorld(new THREE.Vector3(x, 0, 0)));
    return ends.sort((a, b) => Math.abs(a.x) - Math.abs(b.x));
  };

  it("meet at the spine, with the last one hanging from the pile beside it", async () => {
    const book = await drawn(200);
    await book.hold(100);
    for (const turned of [2, 30, 51, 100]) {
      await book.hold(turned);
      const [left, right] = [2 * turned - 2, 2 * turned - 1].map((page) => {
        const group = book.root.getObjectByName(`book-page-${page}`);
        assert.ok(group, `page ${page} at ${turned}`);
        return sides(group);
      });
      near(left[0].x, 0, "the left page at the spine");
      near(right[0].x, 0, "the right page at the spine");
      near(left[0].z, right[0].z, `the pages at the spine, at ${turned}`);
      near(right[1].z, BOARD + (101 - turned) * PAPER - PAPER / 2, "the right page's free edge");
      near(left[1].z, BOARD + (turned - 1) * PAPER - PAPER / 2, "the left page's free edge");
    }
  });

  it("take presses where they slope", async () => {
    const book = await drawn(200);
    await book.hold(100);
    const page = book.page(199);
    let presses = 0;
    page.addEventListener("click", () => {
      presses += 1;
    });
    book.aim(0.3 * WIDTH, 0);
    book.press();
    assert.equal(presses, 1);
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
