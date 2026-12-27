import { describe, test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createLoadingFrame } from "./loadingFrame.js";

/**
 * @param {THREE.Object3D} object
 * @returns {THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>}
 */
function asMesh(object) {
  return /** @type {THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>} */ (object);
}

/** What a panel whose page says nothing is read as. */
const UNSTYLED = { style: null, marked: false, width: 300 };

/**
 * A surface with the style `css`, 400 px wide.
 *
 * @param {string} css
 */
function surfaceOf(css, marked = true) {
  const element = document.createElement("div");
  element.style.cssText = css;
  document.body.append(element);
  return { style: window.getComputedStyle(element), marked, width: 400 };
}

/**
 * What a frame shown over `source` is drawn with.
 *
 * @param {import("./loadingFrame.js").LoadingFrameOptions} options
 * @param {import("./surfaceStyle.js").SurfaceSource} source
 */
function drawnWith(options, source) {
  const frame = createLoadingFrame(options);
  frame.show(0, source);
  const { uRadii, uBorder, uFillColor, uBorderColor } = asMesh(frame.object.children[0]).material
    .uniforms;
  return {
    color: uBorderColor.value.toArray(),
    fill: uFillColor.value.toArray(),
    width: uBorder.value.x,
    radii: uRadii.value.toArray(),
  };
}

describe("createLoadingFrame", () => {
  test("a quad the panel's size, rounded and bordered, with three dots in the middle", () => {
    const frame = createLoadingFrame({ radius: 10, borderWidth: 3 });
    const [quad, ...dots] = frame.object.children.map(asMesh);
    assert.equal(dots.length, 3);
    frame.show(0, UNSTYLED);

    frame.layout(0, 0, 300, 120);
    assert.deepEqual(
      [quad.material.uniforms.uSize.value.x, quad.material.uniforms.uSize.value.y],
      [300, 120],
    );
    assert.deepEqual([quad.scale.x, quad.scale.y], [300, 120]);
    assert.deepEqual([quad.position.x, quad.position.y], [0, 0], "top-left origin, like a box");
    assert.deepEqual(quad.material.uniforms.uRadii.value.toArray(), [10, 10, 10, 10]);
    assert.deepEqual(quad.material.uniforms.uBorder.value.toArray(), [3, 3, 3, 3]);

    // Centred on the panel: the middle dot's centre is the panel's centre,
    // and the other two sit either side of it at one spacing each.
    const centres = dots.map((dot) => [
      dot.position.x + dot.scale.x / 2,
      dot.position.y + dot.scale.y / 2,
    ]);
    assert.deepEqual(centres[1], [150, 60]);
    assert.equal(centres[0][1], 60);
    assert.equal(centres[2][1], 60);
    assert.equal(centres[1][0] - centres[0][0], centres[2][0] - centres[1][0]);
    for (const dot of dots) {
      assert.ok(dot.position.z < 0, "a step toward the viewer, in front of the quad");
      assert.equal(dot.material.uniforms.uRadii.value.x, dot.scale.x / 2, "a circle");
    }
  });

  test("the fill is see-through and the border is not", () => {
    const frame = createLoadingFrame({ fill: "white", fillOpacity: 0.3, color: "black" });
    frame.show(0, UNSTYLED);
    const quad = asMesh(frame.object.children[0]);
    assert.equal(quad.material.uniforms.uFillColor.value.w, 0.3);
    assert.equal(quad.material.uniforms.uBorderColor.value.w, 1);
    assert.deepEqual(
      quad.material.uniforms.uBorderColor.value.toArray().slice(0, 3),
      [0, 0, 0],
      "black, in any colour space",
    );
  });

  test("the dots fade in, then breathe in turn", () => {
    const frame = createLoadingFrame();
    const dots = frame.object.children.slice(1).map(asMesh);
    const alpha = () => dots.map((dot) => dot.material.uniforms.uFillColor.value.w);

    frame.tick(500);
    assert.deepEqual(alpha(), [0, 0, 0], "nothing drawn before the frame is shown");
    assert.equal(frame.isShown(), false);
    frame.show(1000, UNSTYLED);
    frame.tick(1000);
    assert.deepEqual(alpha(), [0, 0, 0], "and nothing at the showing, which starts the clock");
    assert.equal(frame.isShown(), true);

    frame.tick(1100);
    const early = alpha();
    frame.tick(1500);
    const later = alpha();
    for (let index = 0; index < 3; index += 1) {
      assert.ok(early[index] > 0, "fading in");
      assert.ok(early[index] < 1);
      assert.ok(later[index] <= 0.85, "and never opaque once in");
      assert.ok(later[index] >= 0.2, "nor gone");
    }
    assert.ok(new Set(later).size === 3, "at different points of the same breath");

    // One period later the wave is back where it was.
    frame.tick(2700);
    const round = alpha();
    for (let index = 0; index < 3; index += 1) {
      assert.ok(Math.abs(round[index] - later[index]) < 1e-9);
    }
  });

  test("it is due once it has been up for its minimum time, on the clock it ticks by", () => {
    const frame = createLoadingFrame({ minimumTime: 500 });
    assert.equal(frame.isDue(0), true, "never shown: nobody saw it, so nothing to hold for");
    frame.show(1000, UNSTYLED);
    assert.equal(frame.isDue(1000), false);
    assert.equal(frame.isDue(1499), false);
    assert.equal(frame.isDue(1500), true);
    frame.show(5000, UNSTYLED);
    assert.equal(frame.isDue(1500), true, "shown once; a second showing changes nothing");

    const byDefault = createLoadingFrame();
    byDefault.show(0, UNSTYLED);
    assert.equal(byDefault.isDue(499), false, "half a second by default");
    assert.equal(byDefault.isDue(500), true);

    const none = createLoadingFrame({ minimumTime: 0 });
    none.show(0, UNSTYLED);
    assert.equal(none.isDue(0), true, "nothing to wait for");
  });

  test("it is overdue once the wait has outlasted its delay, counted from the start", () => {
    const frame = createLoadingFrame({ delay: 250 });
    assert.equal(frame.isOverdue(10_000), false, "a wait that never began is not overdue");
    frame.begin(1000);
    assert.equal(frame.isOverdue(1249), false);
    assert.equal(frame.isOverdue(1250), true);
    frame.begin(5000);
    assert.equal(frame.isOverdue(1250), true, "only the first begin counts");

    const eager = createLoadingFrame({ delay: 0 });
    eager.begin(0);
    assert.equal(eager.isOverdue(0), true, "no delay: overdue from the start");

    const byDefault = createLoadingFrame();
    byDefault.begin(0);
    assert.equal(byDefault.isOverdue(249), false, "a quarter of a second by default");
    assert.equal(byDefault.isOverdue(250), true);
  });

  test("laying out the same size again writes nothing", () => {
    const frame = createLoadingFrame();
    const quad = asMesh(frame.object.children[0]);
    frame.layout(0, 0, 50, 50);
    const matrix = quad.matrix.clone();
    quad.matrix.identity();
    frame.layout(0, 0, 50, 50);
    assert.ok(quad.matrix.equals(new THREE.Matrix4()), "left alone");
    frame.layout(0, 0, 51, 50);
    assert.ok(!quad.matrix.equals(matrix), "and recomposed for a new size");
  });

  test("dispose takes it out of the scene and lets go of its materials", () => {
    const frame = createLoadingFrame();
    const parent = new THREE.Group();
    parent.add(frame.object);
    let disposed = 0;
    for (const child of frame.object.children) {
      asMesh(child).material.addEventListener("dispose", () => {
        disposed += 1;
      });
    }
    frame.dispose();
    assert.equal(frame.object.parent, null);
    assert.equal(disposed, 4, "the quad's and the three dots'");
  });

  test("each field: the option, then its property, then the surface, then the default", () => {
    const css = `border: 5px solid lime; border-top-left-radius: 7px; background: red;
      --xr-loader-color: #00ff00; --xr-loader-fill: #0000ff;
      --xr-loader-fill-opacity: 0.5; --xr-loader-border-width: 1px`;
    assert.deepEqual(
      drawnWith(
        { color: "#ff0000", fill: "#ff0000", fillOpacity: 0.4, borderWidth: 9, radius: 3 },
        surfaceOf(css),
      ),
      { color: [1, 0, 0, 1], fill: [1, 0, 0, 0.4], width: 9, radii: [3, 3, 3, 3] },
    );
    assert.deepEqual(drawnWith({}, surfaceOf(css)), {
      color: [0, 1, 0, 1],
      fill: [0, 0, 1, 0.5],
      width: 1,
      radii: [7, 0, 0, 0],
    });
    const own = "border: 5px solid lime; border-top-left-radius: 7px; background: red";
    assert.deepEqual(drawnWith({}, surfaceOf(own)), {
      color: [0, 0, 0, 1],
      fill: [1, 1, 1, 0.2],
      width: 5,
      radii: [7, 0, 0, 0],
    });
    assert.deepEqual(drawnWith({}, surfaceOf("", false)), {
      color: [0, 0, 0, 1],
      fill: [1, 1, 1, 0.2],
      width: 2,
      radii: [12, 12, 12, 12],
    });
    assert.deepEqual(drawnWith({}, surfaceOf("")).radii, [0, 0, 0, 0], "marked and square");
    const update = "--xr-update-color: red; --xr-update-width: 9px";
    assert.deepEqual(drawnWith({}, surfaceOf(update)).color, [0, 0, 0, 1], "not the indicator's");
  });

  test("a colour's alpha multiplies the fill's opacity, the border's and the dots'", () => {
    const css = "--xr-loader-color: rgb(0 0 0 / 0.5); --xr-loader-fill: rgb(0 0 0 / 0.5)";
    const drawn = drawnWith({ fillOpacity: 0.4 }, surfaceOf(css));
    assert.equal(drawn.color[3], 0.5);
    assert.equal(drawn.fill[3], 0.2);
    const [faint, full] = [surfaceOf(css), UNSTYLED].map((source) => {
      const frame = createLoadingFrame();
      frame.show(0, source);
      frame.tick(400);
      return asMesh(frame.object.children[1]).material.uniforms.uFillColor.value.w;
    });
    assert.equal(faint, full / 2);
  });

  test("it stands at the box it is laid round, dots and all", () => {
    const frame = createLoadingFrame();
    frame.layout(20, 10, 200, 100);
    const [quad, , middle] = frame.object.children.map(asMesh);
    assert.deepEqual(quad.position.toArray(), [20, 10, 0]);
    assert.deepEqual(
      [middle.position.x + middle.scale.x / 2, middle.position.y + middle.scale.y / 2],
      [120, 60],
    );
  });
});
