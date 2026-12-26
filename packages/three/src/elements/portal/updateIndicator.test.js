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
    drawn.push(isUp(indicator));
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

/**
 * Whether there is anything of the indicator to see. An update pending has
 * it in the draw before that.
 *
 * @param {ReturnType<typeof createUpdateIndicator>} indicator
 */
const isUp = (indicator) => indicator.object.visible && uniforms(indicator).uAlpha?.value > 0;

describe("updateIndicator", () => {
  test("shows nothing for an update that lands within the delay", () => {
    const indicator = create({ delay: 150 });
    indicator.begin(0, null, 0, 1);
    run(indicator, 0, 100);
    indicator.end();
    assert.ok(!run(indicator, 110, 600).some(Boolean));
  });

  /** The fill and the alpha last drawn. @param {ReturnType<typeof create>} indicator */
  const drawn = (indicator) => {
    const { uProgress, uAlpha } = uniforms(indicator);
    return [uProgress?.value, uAlpha?.value];
  };

  /**
   * An indicator with a delay of 150 and a minimum time of 600, up for an
   * update that began at 0 and landed at 300, at `to`.
   *
   * @param {number} to
   */
  const upUntil = (to) => {
    const indicator = create({ delay: 150, minimumTime: 600 });
    indicator.begin(0, null, 0, 1);
    run(indicator, 10, 300);
    indicator.end();
    run(indicator, 310, to);
    return indicator;
  };

  for (const [when, at] of /** @type {const} */ ([
    ["holds", 700],
    ["fades", 900],
  ])) {
    test(`an update begun while the indicator ${when} takes it over at once`, () => {
      const indicator = upUntil(at);
      assert.ok(drawn(indicator)[0] > 0.8, "closing, for the update before");
      const alpha = drawn(indicator)[1] ?? 0;
      assert.ok(when === "holds" ? alpha === 1 : alpha > 0 && alpha < 1, `${alpha}`);
      indicator.begin(at + 5, null, 0, 1);
      indicator.tick(at + 10);
      assert.ok(drawn(indicator)[0] < 0.1, "empty, in the first frame");
      assert.ok(drawn(indicator)[1] >= alpha, "and not fading");
      let filled = 0;
      for (let now = at + 20; now <= at + 400; now += 10) {
        indicator.progress((now - at) / 800);
        indicator.tick(now);
        const [fill, shown] = drawn(indicator);
        assert.ok(fill >= filled, "filling, once");
        assert.ok(shown >= alpha, "without a dip");
        filled = fill;
      }
    });
  }

  test("an update that takes the indicator over has the minimum time of its own", () => {
    const indicator = upUntil(850);
    indicator.begin(860, null, 0, 1);
    run(indicator, 860, 880);
    // Well within the delay.
    indicator.end();
    assert.ok(run(indicator, 890, 1450).every(Boolean));
    assert.equal(drawn(indicator)[1], 1, "not fading yet");
    run(indicator, 1460, 1900);
    assert.ok(!isUp(indicator));
  });

  test("a run of short updates does not keep the indicator up", () => {
    const indicator = upUntil(700);
    // Five frames of 10 ms each.
    for (const at of [710, 1000, 1200]) {
      indicator.begin(at, null, 0.2, 1);
      run(indicator, at, at + 40);
      assert.ok(drawn(indicator)[0] > 0.8 || !isUp(indicator), "left to finish");
      indicator.end();
      run(indicator, at + 50, at + 190);
    }
    assert.ok(!isUp(indicator), "gone with the update it was up for");
  });

  test("each of three presses in a row starts it at once, though the second lands soon", () => {
    const indicator = upUntil(700);
    for (const at of [710, 1210]) {
      // Fifty frames of 10 ms, by its first.
      indicator.begin(at, null, 0.02, 1);
      indicator.tick(at + 10);
      assert.ok(drawn(indicator)[0] < 0.1, `started at ${at}`);
      run(indicator, at + 20, at + 50);
      indicator.end();
      run(indicator, at + 60, at + 490);
      assert.ok(isUp(indicator));
    }
  });

  /**
   * Whether an update takes over an indicator that is up for one drawn in
   * `frames`, each a time in ms, and then in frames of the last length.
   *
   * @param {number[]} frames
   * @param {number} progress
   * @param {number} [ticks]
   */
  const takesOver = (frames, progress, ticks = 1) => {
    const indicator = create({ delay: 150, minimumTime: 600 });
    indicator.begin(0, null, 0, 1);
    let now = 0;
    for (let i = 0; now < 500; i += 1) {
      indicator.tick((now += frames[Math.min(i, frames.length - 1)] ?? 0));
    }
    indicator.end();
    run(indicator, now + 10, now + 300);
    const [fill] = drawn(indicator);
    indicator.begin(now + 305, null, progress, ticks);
    indicator.tick(now + 310);
    return drawn(indicator)[0] < fill;
  };

  test("an update takes the indicator over if it would be shown by itself", () => {
    // Twice the delay, in frames of the last update's: 5 of 60, or 30 of 10.
    assert.ok(!takesOver([60], 1 / 5.9));
    assert.ok(takesOver([60], 1 / 6.1));
    assert.ok(!takesOver([10], 1 / 30.9));
    assert.ok(takesOver([10], 1 / 31.1));
  });

  test("a frame that stalled does not make the next update look long", () => {
    assert.ok(!takesOver([60, 170, 60], 1 / 5.9));
  });

  test("nor does one begun late in a frame make the next look short", () => {
    const indicator = upUntil(700);
    // Shown, in frames of 60, the first of which it began 2 before.
    indicator.begin(758, null, 0.001, 1);
    for (let now = 760; now <= 1400; now += 60) {
      indicator.tick(now);
    }
    indicator.end();
    run(indicator, 1410, 1500);
    const [fill] = drawn(indicator);
    indicator.begin(1505, null, 1 / 6.1, 1);
    indicator.tick(1510);
    assert.ok(drawn(indicator)[0] < fill, "started again");
  });

  test("an update pressed for in its fourth tick is judged by the four", () => {
    // Four of twelve ticks: eight of 60 ms to go.
    assert.ok(takesOver([60], 1 / 3, 4));
    assert.ok(!takesOver([60], 1 / 2, 4));
  });

  test("the fill of an update that took the indicator over is timed again after the delay", () => {
    const indicator = upUntil(700);
    // Ten seconds by its first tick, and one by the rate it goes at.
    indicator.begin(700, null, 0.001, 1);
    for (let now = 710; now <= 1700; now += 10) {
      indicator.progress((now - 700) / 1000);
      indicator.tick(now);
    }
    assert.ok(drawn(indicator)[0] > 0.6, `${drawn(indicator)[0]}`);
  });

  test("an update that looked small and proves long goes on with the indicator up", () => {
    for (const at of [700, 900]) {
      const indicator = upUntil(at);
      const before = drawn(indicator);
      indicator.begin(at + 5, { x: 250, y: 150 }, 0.2, 1);
      /** @type {number[]} */
      const fills = [];
      for (let now = at + 10; now <= at + 900; now += 10) {
        indicator.tick(now);
        const [fill, alpha] = drawn(indicator);
        assert.ok(fill > 0.79, "never from empty again");
        assert.ok(alpha >= (before[1] ?? 0), "nor going first");
        fills.push(fill);
      }
      const late = fills.slice(-60);
      assert.ok(
        stepsOf(late).every((step) => step > 0),
        "and still moving",
      );
      assert.ok((late.at(-1) ?? 1) < 0.99, "with a gap to close");
      assert.deepStrictEqual(uniforms(indicator).uPress.value.toArray().slice(0, 1), [250]);
      assert.equal(drawn(indicator)[1], 1);
      indicator.end();
      run(indicator, at + 910, at + 1500);
      assert.ok(!isUp(indicator));
    }
  });

  test("an update begun once the indicator is gone waits for its delay", () => {
    const indicator = upUntil(1200);
    assert.ok(!isUp(indicator));
    indicator.begin(1210, null, 0, 1);
    assert.ok(!run(indicator, 1210, 1350).some(Boolean));
  });

  /**
   * Whether an update of `total` ms, read at an even rate, brings up an
   * indicator with a delay of 150, in frames `step` ms apart.
   *
   * @param {number} total
   */
  const comesUp = (total, step = 10, start = 0) => {
    const indicator = create({ delay: 150 });
    indicator.begin(0, null, start, 1);
    for (let now = 0; now < total; now += step) {
      indicator.progress(start + ((1 - start) * now) / total);
      indicator.tick(now);
      if (isUp(indicator)) {
        return true;
      }
    }
    return false;
  };

  test("an update about to land as its delay runs out is let land", () => {
    assert.ok(!comesUp(290));
    assert.ok(comesUp(320));
  });

  test("what was read before the update was found unfinished is no part of its rate", () => {
    assert.ok(!comesUp(290, 10, 0.5));
    assert.ok(comesUp(320, 10, 0.5));
  });

  test("one held up frame does not make a small update a long one", () => {
    const indicator = create({ delay: 150 });
    indicator.begin(0, null, 0, 1);
    indicator.progress(0);
    indicator.tick(0);
    // A quarter read in every frame, the first of which took 400 ms.
    for (const [now, read] of [
      [400, 0.25],
      [430, 0.5],
      [460, 0.75],
      [490, 0.9],
      [520, 0.95],
    ]) {
      indicator.progress(read);
      indicator.tick(now);
      assert.ok(!isUp(indicator), `at ${now}`);
    }
  });

  test("an update that stops short of landing is shown after all", () => {
    const indicator = create({ delay: 150 });
    indicator.begin(0, null, 0, 1);
    indicator.progress(0);
    run(indicator, 0, 100);
    indicator.progress(0.8);
    run(indicator, 110, 500);
    assert.ok(!isUp(indicator));
    run(indicator, 510, 900);
    assert.ok(isUp(indicator));
  });

  test("the dim goes in the frame the update lands", () => {
    const indicator = create({ delay: 0, dimAfter: 100 });
    indicator.begin(0, null, 0, 1);
    run(indicator, 0, 600);
    assert.ok(uniforms(indicator).uDim.value > 0);
    indicator.end();
    indicator.tick(610);
    assert.strictEqual(uniforms(indicator).uDim.value, 0);
    assert.ok(isUp(indicator), "while the rest still fades");
  });

  /**
   * The fill of each frame of an indicator with a delay of 150, over an
   * update that is read at an even rate up to `delay` and looks to need 1000
   * more, and then as `read` says, for `length` ms from its beginning.
   *
   * @param {(now: number) => number} read
   * @param {number} length
   * @param {number} [step]
   */
  const fillsOf = (read, length, step = 10) => {
    const indicator = create({ delay: 150 });
    indicator.begin(0, null, 0, 1);
    /** @type {number[]} */
    const fills = [];
    for (let now = 0; now <= length; now += step) {
      indicator.progress(now <= 150 ? now / 1150 : read(now));
      indicator.tick(now);
      if (isUp(indicator)) {
        fills.push(drawn(indicator)[0]);
      }
    }
    return { indicator, fills };
  };

  /** How far the fill moves in each frame. @param {number[]} fills */
  const stepsOf = (fills) => fills.slice(1).map((fill, i) => fill - (fills[i] ?? 0));

  test("the fill moves by the clock, whatever is read when", () => {
    // Nothing is read for a while, then everything at once.
    const { fills } = fillsOf((now) => (now < 900 ? 0.2 : 0.99), 1140);
    assert.ok(fills.length > 50);
    for (const step of stepsOf(fills)) {
      assert.ok(Math.abs(step - 0.8 / 100) < 1e-9, `${step}`);
    }
    assert.ok(Math.abs((fills.at(-1) ?? 0) - 0.8) < 0.02, "most of the way when it is due");
  });

  test("an update that takes longer than it looked slows the fill and does not stop it", () => {
    // Three times the 1000 ms it looked to need.
    const { fills } = fillsOf(() => 0.9, 3150);
    const steps = stepsOf(fills);
    assert.ok(steps.every((step, i) => step > 0 && step <= (steps[i - 1] ?? 1) + 1e-9));
    const gap = 1 - (fills.at(-1) ?? 1);
    assert.ok(gap > 0.02 && gap < 0.03, `${gap} to go`);
    assert.ok((steps.at(-1) ?? 0) * 100 > 0.005, "and still seen to move");
  });

  test("a late frame does not make the fill leap", () => {
    const { indicator, fills } = fillsOf(() => 0.5, 400);
    indicator.tick(1400);
    const step = 0.8 / 100;
    assert.ok(Math.abs(drawn(indicator)[0] - (fills.at(-1) ?? 0) - 2 * step) < 1e-9, "two frames'");
  });

  test("where every frame is slow the fill keeps to the clock", () => {
    const { fills } = fillsOf((now) => now / 1150, 1000, 100);
    // Up at 200, so 800 of the 950 ms it looked to need are gone.
    assert.ok(Math.abs((fills.at(-1) ?? 0) - (0.8 * 800) / 950) < 0.01, `${fills.at(-1)}`);
  });

  test("the fill closes over a quarter of a second once the update lands, and then goes", () => {
    const { indicator, fills } = fillsOf(() => 0.5, 400);
    indicator.end();
    let last = fills.at(-1) ?? 0;
    const closing = (1 - last) / 25;
    for (let now = 410; now <= 650; now += 10) {
      indicator.tick(now);
      const [fill, alpha] = drawn(indicator);
      assert.ok(Math.abs(fill - last - closing) < 1e-9, "at an even speed");
      assert.equal(alpha, 1);
      last = fill;
    }
    assert.ok(Math.abs(last - 1) < 1e-9);
    run(indicator, 660, 950);
    assert.ok(!indicator.object.visible);
  });

  test("is in the draw with nothing to see from the update's first frame", () => {
    const indicator = create({ delay: 150 });
    indicator.begin(0, null, 0, 1);
    indicator.tick(0);
    assert.ok(indicator.object.visible);
    assert.equal(drawn(indicator)[1], 0);
    indicator.end();
    indicator.tick(10);
    assert.ok(!indicator.object.visible, "and out of it once that lands unshown");
  });

  test("minimumTime keeps the indicator up, filling, past an update that lands", () => {
    const indicator = create({ delay: 0, minimumTime: 1000 });
    indicator.begin(0, null, 0, 1);
    run(indicator, 0, 20);
    indicator.end();
    indicator.tick(30);
    assert.ok(drawn(indicator)[0] < 0.1, "the fill does not jump");
    run(indicator, 40, 500);
    assert.ok(Math.abs(drawn(indicator)[0] - 0.5) < 0.05, "and takes all of it to close");
    run(indicator, 510, 990);
    assert.strictEqual(uniforms(indicator).uAlpha.value, 1);
    run(indicator, 1000, 1300);
    assert.ok(!isUp(indicator), "and gone after it");
  });

  test("the frame that commits does not use the minimum time up", () => {
    const indicator = create({ delay: 0, minimumTime: 500 });
    indicator.begin(0, null, 0, 1);
    run(indicator, 0, 20);
    indicator.end();
    // The thread was held for longer than the whole minimum time.
    indicator.tick(1020);
    run(indicator, 1030, 1400);
    assert.strictEqual(uniforms(indicator).uAlpha.value, 1);
  });

  test("nor does the frame that first draws the new page", () => {
    const indicator = create({ delay: 0, minimumTime: 500 });
    indicator.begin(0, null, 0, 1);
    run(indicator, 0, 20);
    indicator.end();
    indicator.tick(30);
    // The frame above uploaded and drew the page, and held the thread.
    indicator.tick(1030);
    assert.ok(uniforms(indicator).uProgress.value < 1, "the fill is seen to close");
    run(indicator, 1040, 1300);
    assert.strictEqual(uniforms(indicator).uAlpha.value, 1);
  });

  test("an update that lands within the delay shows nothing whatever minimumTime is", () => {
    const indicator = create({ delay: 150, minimumTime: 1000 });
    indicator.begin(0, null, 0, 1);
    run(indicator, 0, 100);
    indicator.end();
    assert.ok(!run(indicator, 110, 600).some(Boolean));
  });

  for (const ticks of [1, 2]) {
    test(`minimumTime holds for an update that lands after ${ticks} frames`, () => {
      const indicator = create({ delay: 0, minimumTime: 1000 });
      indicator.begin(0, null, 0, 1);
      for (let i = 1; i <= ticks; i += 1) {
        assert.ok(indicator.tick(i * 10));
      }
      const landedAt = ticks * 10 + 5;
      indicator.end();
      let up = 0;
      let now = landedAt;
      while (indicator.tick((now += 10))) {
        up += isUp(indicator) ? 10 : 0;
      }
      assert.ok(up >= 1000 && up <= 1300, `up for ${up} ms`);
    });
  }

  test("minimumTime is the clock's time on slow frames", () => {
    const indicator = create({ delay: 0, minimumTime: 1000 });
    indicator.begin(0, null, 0, 1);
    run(indicator, 0, 100);
    indicator.end();
    let now = 100;
    while (indicator.tick((now += 100))) {
      assert.ok(now < 1700, "still up");
    }
  });

  test("reads the page once each time it comes up, and not for a short update", () => {
    const indicator = create({ delay: 100 }, "--xr-update-color: #ff0000");
    indicator.begin(0, null, 0, 1);
    run(indicator, 0, 50);
    indicator.end();
    run(indicator, 60, 500);
    assert.strictEqual(indicator.reads(), 0, "an update within the delay");

    indicator.begin(1000, null, 0, 1);
    run(indicator, 1000, 1500);
    assert.strictEqual(indicator.reads(), 1);
    indicator.end();
    run(indicator, 1510, 1530);
    indicator.element.style.setProperty("--xr-update-color", "#00ff00");
    indicator.begin(1540, null, 0, 1);
    run(indicator, 1540, 1900);
    assert.strictEqual(indicator.reads(), 1, "taken back up during the fade");
    assert.deepStrictEqual(uniforms(indicator).uColor.value.toArray(), [1, 0, 0, 1]);
    indicator.end();
    run(indicator, 1910, 2500);

    indicator.begin(3000, null, 0, 1);
    run(indicator, 3000, 3300);
    assert.strictEqual(indicator.reads(), 2);
    assert.deepStrictEqual(uniforms(indicator).uColor.value.toArray(), [0, 1, 0, 1]);
  });

  test("none draws nothing, asks for no frames, and is read again for the next update", () => {
    const indicator = create(
      { delay: 0, minimumTime: 1000, dimAfter: 0 },
      "--xr-update-look: none",
    );
    indicator.begin(0, null, 0, 1);
    assert.ok(!indicator.tick(0), "no more frames");
    assert.ok(!indicator.tick(400));
    assert.ok(!isUp(indicator));
    assert.strictEqual(uniforms(indicator).uDim.value, 0);
    indicator.end();
    indicator.element.style.setProperty("--xr-update-look", "bar");
    indicator.begin(600, null, 0, 1);
    assert.ok(run(indicator, 600, 700).some(Boolean));
    assert.strictEqual(uniforms(indicator).uLook.value, 2);
  });

  test("an update that lands under none leaves nothing for the next one", () => {
    const indicator = create({ delay: 150 }, "--xr-update-look: none");
    indicator.begin(0, null, 0, 1);
    run(indicator, 0, 400);
    indicator.end();
    indicator.element.style.setProperty("--xr-update-look", "border");
    indicator.begin(5000, null, 0, 1);
    const up = run(indicator, 5000, 5040);
    indicator.end();
    up.push(...run(indicator, 5050, 5600));
    assert.ok(!up.some(Boolean), "well within the delay");
  });

  test("the ring sits by the press in the box's own px, and is left out past the quad", () => {
    const indicator = create({ look: "press", delay: 0 });
    // The surface is scaled to half and stands at (100, 50) in the panel.
    const matrix = new THREE.Matrix4().makeScale(0.5, 0.5, 1).setPosition(100, 50, 0);
    indicator.layout(300, 200, matrix);
    indicator.begin(0, { x: 150, y: 100 }, 0, 1);
    indicator.tick(0);
    assert.deepStrictEqual(uniforms(indicator).uPress.value.toArray(), [100, 116, 1]);
    indicator.end();
    run(indicator, 10, 600);
    indicator.begin(1000, { x: 20, y: 100 }, 0, 1);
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
