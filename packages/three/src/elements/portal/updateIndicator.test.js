import { describe, test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createUpdateIndicator, resolveUpdateStyle } from "./updateIndicator.js";

/**
 * Tick the indicator every 10 ms from `from` to `to`, and say at each tick
 * whether it was drawn.
 *
 * @param {ReturnType<typeof createUpdateIndicator>} indicator
 * @param {number} from
 * @param {number} to
 * @returns {boolean[]}
 */
function run(indicator, from, to) {
  /** @type {boolean[]} */
  const drawn = [];
  for (let now = from; now <= to; now += 10) {
    indicator.tick(now);
    drawn.push(indicator.object.visible);
  }
  return drawn;
}

/**
 * An indicator laid out over a 300 by 200 panel, whose surface has the style
 * `css`, set again at will.
 *
 * @param {import("./updateIndicator.js").UpdateIndicatorOptions} options
 */
function create(options, css = "") {
  const element = document.createElement("div");
  element.style.cssText = css;
  document.body.append(element);
  let reads = 0;
  const indicator = createUpdateIndicator(options, () => {
    reads += 1;
    return { style: window.getComputedStyle(element), marked: true, width: 300 };
  });
  indicator.layout(300, 200, new THREE.Matrix4());
  return Object.assign(indicator, { element, reads: () => reads });
}

/** @param {ReturnType<typeof createUpdateIndicator>} indicator */
const uniforms = (indicator) =>
  /** @type {import("three").ShaderMaterial} */ (indicator.object.material).uniforms;

describe("updateIndicator", () => {
  test("shows nothing for an update that lands within the delay", () => {
    const indicator = create({ delay: 150 });
    indicator.begin(0, null);
    run(indicator, 0, 100);
    indicator.end(110);
    assert.ok(!run(indicator, 110, 600).some(Boolean));
  });

  test("an update begun during the fade lets the fade go on, without a blink", () => {
    const indicator = create({ delay: 150 });
    indicator.begin(0, null);
    run(indicator, 0, 500);
    indicator.end(510);
    run(indicator, 510, 550);
    assert.ok(indicator.object.visible, "fading");
    indicator.begin(560, null);
    // The new update's delay runs to 710, before the fade from 510 would
    // have reached nothing, and from there it is taken back up.
    assert.ok(run(indicator, 560, 900).every(Boolean), "no gap");
  });

  test("the dim goes in the frame the update lands", () => {
    const indicator = create({ delay: 0, dimAfter: 100 });
    indicator.begin(0, null);
    run(indicator, 0, 600);
    assert.ok(uniforms(indicator).uDim.value > 0);
    indicator.end(610);
    indicator.tick(610);
    assert.strictEqual(uniforms(indicator).uDim.value, 0);
    assert.ok(indicator.object.visible, "while the rest still fades");
  });

  test("the fill never goes back, and closes as the update lands", () => {
    const indicator = create({ delay: 0 });
    indicator.begin(0, null);
    indicator.progress(0.6);
    indicator.progress(0.4);
    run(indicator, 0, 50);
    assert.strictEqual(uniforms(indicator).uProgress.value, 0.6);
    indicator.end(60);
    indicator.tick(60);
    assert.strictEqual(uniforms(indicator).uProgress.value, 1);
  });

  test("minimumTime keeps the indicator up, filling, past an update that lands", () => {
    const indicator = create({ delay: 0, minimumTime: 1000 });
    indicator.begin(0, null);
    run(indicator, 0, 20);
    indicator.end(30);
    indicator.tick(30);
    assert.ok(uniforms(indicator).uProgress.value < 0.1, "the fill does not jump");
    run(indicator, 40, 600);
    assert.strictEqual(uniforms(indicator).uProgress.value, 1);
    run(indicator, 610, 990);
    assert.strictEqual(uniforms(indicator).uAlpha.value, 1);
    run(indicator, 1000, 1300);
    assert.ok(!indicator.object.visible, "and gone after it");
  });

  test("the frame that commits does not use the minimum time up", () => {
    const indicator = create({ delay: 0, minimumTime: 500 });
    indicator.begin(0, null);
    run(indicator, 0, 20);
    indicator.end(1020);
    // The thread was held for longer than the whole minimum time.
    indicator.tick(1020);
    run(indicator, 1030, 1400);
    assert.strictEqual(uniforms(indicator).uAlpha.value, 1);
  });

  test("an update that lands within the delay shows nothing whatever minimumTime is", () => {
    const indicator = create({ delay: 150, minimumTime: 1000 });
    indicator.begin(0, null);
    run(indicator, 0, 100);
    indicator.end(110);
    assert.ok(!run(indicator, 110, 600).some(Boolean));
  });

  for (const ticks of [0, 1, 2]) {
    test(`minimumTime holds for an update that lands after ${ticks} frames`, () => {
      const indicator = create({ delay: 0, minimumTime: 1000 });
      indicator.begin(0, null);
      for (let i = 1; i <= ticks; i += 1) {
        assert.ok(indicator.tick(i * 10));
      }
      const landedAt = ticks * 10 + 5;
      indicator.end(landedAt);
      let up = 0;
      let now = landedAt;
      while (indicator.tick((now += 10))) {
        up += indicator.object.visible ? 10 : 0;
      }
      assert.ok(up >= 1000 && up <= 1300, `up for ${up} ms`);
    });
  }

  test("minimumTime is the clock's time on slow frames", () => {
    const indicator = create({ delay: 0, minimumTime: 1000 });
    indicator.begin(0, null);
    run(indicator, 0, 100);
    indicator.end(150);
    let now = 100;
    while (indicator.tick((now += 100))) {
      assert.ok(now < 1700, "still up");
    }
  });

  test("reads the page once each time it comes up, and not for a short update", () => {
    const indicator = create({ delay: 100 }, "--xr-update-color: #ff0000");
    indicator.begin(0, null);
    run(indicator, 0, 50);
    indicator.end(60);
    run(indicator, 60, 500);
    assert.strictEqual(indicator.reads(), 0, "an update within the delay");

    indicator.begin(1000, null);
    run(indicator, 1000, 1500);
    assert.strictEqual(indicator.reads(), 1);
    indicator.end(1510);
    run(indicator, 1510, 1530);
    indicator.element.style.setProperty("--xr-update-color", "#00ff00");
    indicator.begin(1540, null);
    run(indicator, 1540, 1900);
    assert.strictEqual(indicator.reads(), 1, "taken back up during the fade");
    assert.deepStrictEqual(uniforms(indicator).uColor.value.toArray(), [1, 0, 0, 1]);
    indicator.end(1910);
    run(indicator, 1910, 2500);

    indicator.begin(3000, null);
    run(indicator, 3000, 3300);
    assert.strictEqual(indicator.reads(), 2);
    assert.deepStrictEqual(uniforms(indicator).uColor.value.toArray(), [0, 1, 0, 1]);
  });

  test("none draws nothing, asks for no frames, and is read again for the next update", () => {
    const indicator = create(
      { delay: 0, minimumTime: 1000, dimAfter: 0 },
      "--xr-update-look: none",
    );
    indicator.begin(0, null);
    assert.ok(!indicator.tick(0), "no more frames");
    assert.ok(!indicator.tick(400));
    assert.ok(!indicator.object.visible);
    assert.strictEqual(uniforms(indicator).uDim.value, 0);
    indicator.end(500);
    indicator.element.style.setProperty("--xr-update-look", "bar");
    indicator.begin(600, null);
    assert.ok(run(indicator, 600, 700).some(Boolean));
    assert.strictEqual(uniforms(indicator).uLook.value, 2);
  });

  test("the ring sits by the press in the box's own px, and is left out past the quad", () => {
    const indicator = create({ look: "press", delay: 0 });
    // The surface is scaled to half and stands at (100, 50) in the panel.
    const matrix = new THREE.Matrix4().makeScale(0.5, 0.5, 1).setPosition(100, 50, 0);
    indicator.layout(300, 200, matrix);
    indicator.begin(0, { x: 150, y: 100 });
    indicator.tick(0);
    assert.deepStrictEqual(uniforms(indicator).uPress.value.toArray(), [100, 116, 1]);
    indicator.end(10);
    run(indicator, 10, 600);
    indicator.begin(1000, { x: 20, y: 100 });
    indicator.tick(1000);
    assert.strictEqual(uniforms(indicator).uPress.value.z, 0);
  });

  test("the quad follows the box it is laid over", () => {
    const indicator = create({});
    const matrix = new THREE.Matrix4().makeScale(2, 2, 1).setPosition(10, 20, 0);
    indicator.layout(100, 50, matrix);
    const corner = new THREE.Vector3(0, 0, 0).applyMatrix4(indicator.object.matrix);
    assert.deepStrictEqual(corner.toArray(), [10 - 72, 20 - 72, -2]);
    const far = new THREE.Vector3(1, 1, 0).applyMatrix4(indicator.object.matrix);
    assert.deepStrictEqual(far.toArray(), [210 + 72, 120 + 72, -2]);
  });
});

/**
 * @param {import("./updateIndicator.js").UpdateIndicatorOptions} options
 * @param {string} css
 */
function resolve(options, css, marked = true) {
  const element = document.createElement("div");
  element.style.cssText = css;
  document.body.append(element);
  return resolveUpdateStyle(options, {
    style: window.getComputedStyle(element),
    marked,
    width: 400,
  });
}

describe("resolveUpdateStyle", () => {
  test("look: the option, then the property, then border", () => {
    assert.strictEqual(resolve({ look: "comet" }, "--xr-update-look: bar").look, "comet");
    assert.strictEqual(resolve({}, "--xr-update-look: bar").look, "bar");
    assert.strictEqual(resolve({}, "--xr-update-look: none").look, "none");
    assert.strictEqual(resolve({}, "").look, "border");
    assert.strictEqual(resolve({}, "--xr-update-look: press").look, "border", "option only");
  });

  test("color: the option, then the property, then light blue, never the border's", () => {
    const css = "--xr-update-color: #00ff00; border: 3px solid #ff00ff";
    assert.deepStrictEqual(resolve({ color: "#ff0000" }, css).color, [1, 0, 0, 1]);
    assert.deepStrictEqual(resolve({}, css).color, [0, 1, 0, 1]);
    const fallback = [0x5c / 255, 0xc8 / 255, 1, 1];
    assert.deepStrictEqual(resolve({}, "border: 3px solid #ff00ff").color, fallback);
    assert.deepStrictEqual(resolve({}, "--xr-update-color: banana").color, fallback);
    assert.deepStrictEqual(resolve({ color: "banana" }, css).color, [0, 1, 0, 1]);
  });

  test("color: one string gives one colour by either route", () => {
    for (const color of ["oklch(0.7 0.1 200 / 0.5)", "rgb(10 20 30 / 50%)", "tomato"]) {
      assert.deepStrictEqual(
        resolve({ color }, "").color,
        resolve({}, `--xr-update-color: ${color}`).color,
      );
    }
    const css = "color: rgb(255, 0, 0); --xr-update-color: currentcolor";
    assert.deepStrictEqual(resolve({}, css).color, [1, 0, 0, 1]);
    assert.deepStrictEqual(resolve({ color: "currentcolor" }, css).color, [1, 0, 0, 1]);
  });

  test("width: the option, the property, the border from 2 px for the looks on it, then 4", () => {
    const css = "--xr-update-width: 1px; border-top: 1px solid red";
    assert.strictEqual(resolve({ width: 7 }, css).width, 7);
    assert.strictEqual(resolve({}, css).width, 1);
    for (const look of /** @type {const} */ (["border", "comet", "glow"])) {
      assert.strictEqual(resolve({ look }, "border-top: 1px solid red").width, 2);
      assert.strictEqual(resolve({ look }, "border-top: 6px solid red").width, 6);
      assert.strictEqual(resolve({ look }, "").width, 4);
    }
    assert.strictEqual(resolve({ look: "bar" }, "border-top: 6px solid red").width, 4);
    assert.strictEqual(resolve({}, "--xr-update-width: 10%").width, 4);
    assert.strictEqual(resolve({}, "--xr-update-width: 0").width, 0);
  });

  test("corners: the option, then the surface's own, then 12", () => {
    const css = `border-top-left-radius: 1px; border-top-right-radius: 2px;
      border-bottom-right-radius: 10%; border-bottom-left-radius: 4px`;
    assert.deepStrictEqual(resolve({ radius: 5 }, css).radii, [5, 5, 5, 5]);
    assert.deepStrictEqual(resolve({ radius: [4, 3, 2, 1] }, css).radii, [4, 3, 2, 1]);
    assert.deepStrictEqual(resolve({}, css).radii, [1, 2, 40, 4]);
    assert.deepStrictEqual(resolve({}, css, false).radii, [1, 2, 40, 4], "a root with a radius");
    assert.deepStrictEqual(resolve({}, "").radii, [0, 0, 0, 0], "a square one that is marked");
    assert.deepStrictEqual(resolve({}, "", false).radii, [12, 12, 12, 12], "an unstyled root");
  });

  test("a surface that has left the page leaves the options and the defaults", () => {
    const source = { style: null, marked: true, width: 400 };
    assert.deepStrictEqual(resolveUpdateStyle({ color: "#ff0000" }, source), {
      look: "border",
      color: [1, 0, 0, 1],
      width: 4,
      radii: [12, 12, 12, 12],
    });
  });
});
