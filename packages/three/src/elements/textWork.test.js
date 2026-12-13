import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { testScene } from "../test/sceneHost.js";
import { textWork } from "./textWork.js";

/** @param {import('./textWork.js').TextWork} work */
function figures(work) {
  return [work.drawMs, work.uploadMs, work.longestDrawMs, work.longestUploadMs];
}

describe("the text work account", () => {
  test("is kept only while somebody holds it, until the last lets go", () => {
    // Goes red with the account always on, which is what a pump paid for
    // in every scene before the readout held it.
    const { ctx, driver } = testScene();
    const work = /** @type {import('./textWork.js').TextWork} */ (textWork(ctx));
    assert.equal(work.measuring, false);
    const first = work.measure();
    const second = work.measure();
    assert.equal(work.measuring, true);
    first();
    first();
    assert.equal(work.measuring, true, "one holder is left");
    second();
    assert.equal(work.measuring, false);
    driver.dispose();
  });

  test("starts at zero for its first holder", () => {
    // What a pump added before the last holder let go, unread, is from a
    // stretch the next holder did not see. Goes red with the figures kept,
    // which showed a piece from before a hide as the last minute's.
    const { ctx, driver } = testScene();
    const work = /** @type {import('./textWork.js').TextWork} */ (textWork(ctx));
    const stop = work.measure();
    work.drawMs = 4;
    work.uploadMs = 2;
    work.longestDrawMs = 9;
    work.longestUploadMs = 1;
    stop();
    const again = work.measure();
    assert.deepEqual(figures(work), [0, 0, 0, 0]);
    work.longestDrawMs = 3;
    const another = work.measure();
    assert.equal(work.longestDrawMs, 3, "a second holder clears nothing");
    another();
    again();
    driver.dispose();
  });
});
