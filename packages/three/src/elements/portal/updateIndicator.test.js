import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { createUpdateIndicator } from "./updateIndicator.js";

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

/** @param {ReturnType<typeof createUpdateIndicator>} indicator */
const uniforms = (indicator) =>
  /** @type {import("three").ShaderMaterial} */ (indicator.object.material).uniforms;

describe("updateIndicator", () => {
  test("shows nothing for an update that lands within the delay", () => {
    const indicator = createUpdateIndicator({ delay: 150 });
    indicator.begin(0, null);
    run(indicator, 0, 100);
    indicator.end();
    assert.ok(!run(indicator, 110, 600).some(Boolean));
  });

  test("an update begun during the fade lets the fade go on, without a blink", () => {
    const indicator = createUpdateIndicator({ delay: 150 });
    indicator.begin(0, null);
    run(indicator, 0, 500);
    indicator.end();
    run(indicator, 510, 550);
    assert.ok(indicator.object.visible, "fading");
    indicator.begin(560, null);
    // The new update's delay runs to 710, before the fade from 510 would
    // have reached nothing, and from there it is taken back up.
    assert.ok(run(indicator, 560, 900).every(Boolean), "no gap");
  });

  test("the dim goes in the frame the update lands", () => {
    const indicator = createUpdateIndicator({ delay: 0, dimAfter: 100 });
    indicator.begin(0, null);
    run(indicator, 0, 600);
    assert.ok(uniforms(indicator).uDim.value > 0);
    indicator.end();
    indicator.tick(610);
    assert.strictEqual(uniforms(indicator).uDim.value, 0);
    assert.ok(indicator.object.visible, "while the rest still fades");
  });

  test("the fill never goes back, and closes as the update lands", () => {
    const indicator = createUpdateIndicator({ delay: 0 });
    indicator.begin(0, null);
    indicator.progress(0.6);
    indicator.progress(0.4);
    run(indicator, 0, 50);
    assert.strictEqual(uniforms(indicator).uProgress.value, 0.6);
    indicator.end();
    indicator.tick(60);
    assert.strictEqual(uniforms(indicator).uProgress.value, 1);
  });

  test("minimumTime keeps the indicator up, filling, past an update that lands", () => {
    const indicator = createUpdateIndicator({ delay: 0, minimumTime: 1000 });
    indicator.begin(0, null);
    run(indicator, 0, 20);
    indicator.end();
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
    const indicator = createUpdateIndicator({ delay: 0, minimumTime: 500 });
    indicator.begin(0, null);
    run(indicator, 0, 20);
    indicator.end();
    // The thread was held for longer than the whole minimum time.
    indicator.tick(1020);
    run(indicator, 1030, 1400);
    assert.strictEqual(uniforms(indicator).uAlpha.value, 1);
  });

  test("an update that lands within the delay shows nothing whatever minimumTime is", () => {
    const indicator = createUpdateIndicator({ delay: 150, minimumTime: 1000 });
    indicator.begin(0, null);
    run(indicator, 0, 100);
    indicator.end();
    assert.ok(!run(indicator, 110, 600).some(Boolean));
  });
});
