import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { openShowcase } from "./harness.js";

/** @typedef {typeof import("./curveAlone.js")} CurveAlone */

/** @type {Awaited<ReturnType<typeof openShowcase>>} */
let showcase;
before(async () => {
  showcase = await openShowcase();
});
after(() => showcase.close());

/**
 * Call one of `curveAlone.js`'s functions in the page.
 *
 * @template {keyof CurveAlone} K
 * @param {K} name
 * @param {Parameters<CurveAlone[K]>} args
 * @returns {Promise<Awaited<ReturnType<CurveAlone[K]>>>}
 */
function call(name, ...args) {
  return showcase.page.evaluate(async ([name, args]) => {
    const module = await import(new URL("tests/curveAlone.js", document.baseURI).href);
    return module[name](...args);
  }, /** @type {const} */ ([name, args]));
}

test("the shader bends a point to where the script does", async () => {
  /** @type {number[]} */
  const points = [];
  for (const x of [0, 1, 200, 617, 900, 1240]) {
    for (const z of [0, -60, 45, -700, -5000]) {
      points.push(x, x / 3, z);
    }
  }
  // An arc of 90 degrees, and a radius too small, held to half a turn.
  for (const radius of [1240 / (Math.PI / 2), 100]) {
    const { shader, script } = await call("bendBoth", 1240, radius, points);
    const worst = Math.max(...script.map((value, i) => Math.abs(value - (shader[i] ?? NaN))));
    // SwiftShader's sine is good to about 1e-4, which is 0.08 px here.
    assert.ok(worst < 0.15, `${worst} px apart at a radius of ${radius}`);
  }
});

test("the shader turns a leaf to where the script does", async () => {
  /** @type {number[]} */
  const points = [];
  for (const x of [0, 1, 200, 617, 900, 1240]) {
    for (const z of [0, -60, 45]) {
      points.push(x, x / 3, z);
    }
  }
  for (const hinge of /** @type {const} */ (["left", "right"])) {
    for (const [angle, edgeAngle] of [
      [0, 0],
      [0.7, 0.7],
      [0.7, 0.7004],
      [0.4, 1.9],
      [2.6, 1.1],
      [Math.PI, Math.PI],
    ]) {
      const turn = { hinge, angle, edgeAngle, lift: 3 };
      const { shader, script, shaderTurns, scriptTurns } = await call(
        "bendBoth",
        1240,
        turn,
        points,
      );
      /** @param {number[]} one @param {number[]} other */
      const apart = (one, other) =>
        Math.max(...one.map((value, i) => Math.abs(value - (other[i] ?? NaN))));
      // As above: a sine good to 1e-4 is off by 0.12 px over the width.
      assert.ok(apart(script, shader) < 0.25, `${apart(script, shader)} px, ${hinge} ${angle}`);
      assert.ok(apart(scriptTurns, shaderTurns) < 1e-3, `turned, ${hinge} ${angle}`);
    }
  }
});

test("everything on a leaf is drawn where it has turned to", async () => {
  // Curved towards the viewer, and away.
  const turns = /** @type {const} */ ([
    { hinge: "left", angle: 0.05, edgeAngle: 0.35 },
    { hinge: "right", angle: 0.35, edgeAngle: 0.05 },
  ]);
  for (const turn of turns) {
    assert.deepEqual(await call("misplaced", turn), []);
  }
});

test("the root's own box is drawn under everything on it, and bent with it", async () => {
  // A colour, which the batch draws, and a picture, which the box draws itself.
  const pixel =
    "data:image/svg+xml," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><path fill="#f08" d="M0 0h8v8H0z"/></svg>`,
    );
  for (const [background, color] of /** @type {const} */ ([
    ["rgb(255,255,255)", [255, 255, 255]],
    [`url("${pixel}")`, [255, 0, 62]],
  ])) {
    for (const curved of /** @type {const} */ ([
      false,
      true,
      { hinge: "left", angle: 0.05, edgeAngle: 0.35 },
      { hinge: "right", angle: 0.35, edgeAngle: 0.05 },
    ])) {
      assert.deepEqual(await call("ownBoxMisplaced", curved, background, [...color]), []);
    }
  }
});

test("a leaf shows its front and never its back", async () => {
  // Hollow towards its front, hollow towards its back, and landed.
  const turns = /** @type {const} */ ([
    { hinge: "left", angle: 0.4, edgeAngle: 1.2 },
    { hinge: "right", angle: 1.2, edgeAngle: 0.4 },
    { hinge: "left", angle: Math.PI, edgeAngle: Math.PI },
  ]);
  for (const turn of turns) {
    const { front, back } = await call("seenOnLeaf", turn);
    assert.equal(front.length, 12);
    assert.deepEqual(back, []);
  }
});

test("everything on a curved panel is drawn on the curve", async () => {
  // The flat panel first: the pieces are where the check looks for them.
  assert.deepEqual(await call("misplaced", false), []);
  assert.deepEqual(await call("misplaced", true), []);
});

test("a curved panel that moves is drawn bent where it went", async () => {
  assert.deepEqual(await call("misplaced", true, [0.4, -0.2, -0.3]), []);
});

test("a curved panel is not drawn from outside the curve", async () => {
  assert.equal((await call("seenFromBehind", false)).length, 12);
  assert.deepEqual(await call("seenFromBehind", true), []);
});

test("a curved panel hides what is behind its bent edge", async () => {
  assert.equal(await call("showsThrough", false), true);
  assert.equal(await call("showsThrough", true), false);
});

test("a drag's ghost is a flat picture of a curved panel, drawn bent", async () => {
  assert.deepEqual(await call("ghostMisplaced"), { pictured: [], drawn: [], after: [] });
});

test("a curved panel's handles are drawn at its bent edges", async () => {
  assert.deepEqual(await call("barsMisplaced"), []);
});

test("a curved panel's loading frame and update indicator are bent with it", async () => {
  assert.deepEqual(await call("framesMisplaced"), []);
});
