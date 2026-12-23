import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  clipBoxContains,
  clipBoxEqual,
  clipBoxShows,
  intersectClipBoxes,
  isEmptyClipBox,
  toLocalClipBox,
  UNCLIPPED,
} from "./clipBox.js";

/**
 * @param {number} left
 * @param {number} top
 * @param {number} right
 * @param {number} bottom
 * @param {number} [radius] The same radius on all four corners.
 * @returns {import('./clipBox.js').ClipBox}
 */
function box(left, top, right, bottom, radius = 0) {
  return {
    left,
    top,
    right,
    bottom,
    topLeft: radius,
    topRight: radius,
    bottomRight: radius,
    bottomLeft: radius,
  };
}
describe("clip boxes", () => {
  test("intersecting edges is what makes nesting free", () => {
    // A scroller inside a clipped panel: two windows, one box by the time it
    // reaches the shader.
    const panel = box(0, 0, 200, 100);
    const scroller = box(20, 40, 300, 300);
    const clip = intersectClipBoxes(panel, scroller);
    assert.equal(clip.left, 20);
    assert.equal(clip.top, 40);
    assert.equal(clip.right, 200);
    assert.equal(clip.bottom, 100);
  });

  test("an unclipped box leaves the other one alone", () => {
    const window = box(10, 20, 30, 40, 6);
    assert.deepEqual(intersectClipBoxes(UNCLIPPED, window), window);
  });

  test("boxes that miss each other come back empty rather than inside out", () => {
    assert.ok(isEmptyClipBox(intersectClipBoxes(box(0, 0, 10, 10), box(50, 50, 60, 60))));
    assert.ok(!isEmptyClipBox(box(0, 0, 1, 1)));
    // Zero height is empty too: a scroller collapsed to nothing shows nothing.
    assert.ok(isEmptyClipBox(box(0, 10, 100, 10)));
  });

  test("a corner stays round only where one box binds both of its edges", () => {
    const rounded = box(0, 0, 100, 100, 8);
    // Cutting the bottom off: the two top corners are still the rounded box's
    // own, the two bottom ones are now square edges of the cut.
    const cut = intersectClipBoxes(rounded, box(-50, -50, 150, 60));
    assert.equal(cut.topLeft, 8);
    assert.equal(cut.topRight, 8);
    assert.equal(cut.bottomLeft, 0);
    assert.equal(cut.bottomRight, 0);

    // Crossing boxes: the top-left corner is where one box's left meets the
    // other's top, which is a right angle whatever either of them rounds.
    const crossed = intersectClipBoxes(box(0, -50, 100, 50, 8), box(-50, 0, 50, 100, 8));
    assert.equal(crossed.topLeft, 0, "left from the first box, top from the second");
    // The bottom-left of that same intersection is not a crossing: the first
    // box binds the left edge and the bottom edge both, so the corner between
    // them is its own, and stays rounded.
    assert.equal(crossed.bottomLeft, 8);
  });

  test("a box nested well inside another keeps all of its corners", () => {
    const inner = intersectClipBoxes(box(0, 0, 200, 200), box(20, 20, 80, 80, 5));
    assert.equal(inner.topLeft, 5);
    assert.equal(inner.bottomRight, 5);
  });

  test("moving into an element's own coordinates is a translation", () => {
    // The scroller's window in client space, read by a row 60px down the list.
    const local = toLocalClipBox(box(100, 200, 300, 400, 4), 100, 260);
    assert.deepEqual(local, box(0, -60, 200, 140, 4));
  });

  test("a box is shown when any of it survives, and only then", () => {
    assert.ok(clipBoxShows(box(0, -60, 200, 140), 200, 30), "a row inside the window");
    assert.ok(clipBoxShows(box(0, -20, 200, 5), 200, 30), "a row straddling the top edge");
    assert.ok(!clipBoxShows(box(0, -90, 200, -60), 200, 30), "a row scrolled past the top");
    assert.ok(!clipBoxShows(box(0, 140, 200, 200), 200, 30), "a row below the window");
  });

  test("equality is by value, corners included, so a still clip does not propagate", () => {
    assert.ok(clipBoxEqual(box(1, 2, 3, 4, 5), box(1, 2, 3, 4, 5)));
    assert.ok(!clipBoxEqual(box(1, 2, 3, 4, 5), box(1, 2, 3, 5, 5)));
    assert.ok(!clipBoxEqual(box(1, 2, 3, 4, 5), box(1, 2, 3, 4, 6)));
  });
});

describe("clipBoxContains", () => {
  test("a square box holds its edges and nothing past them", () => {
    const square = box(10, 20, 110, 70);
    assert.ok(clipBoxContains(square, 10, 20));
    assert.ok(clipBoxContains(square, 110, 70));
    assert.ok(!clipBoxContains(square, 9.9, 40));
    assert.ok(!clipBoxContains(square, 60, 70.1));
  });

  test("each corner is cut by its own radius, as the clip patch cuts it", () => {
    const rounded = { ...box(0, 0, 100, 100), topLeft: 30, bottomRight: 10 };
    // The top left arc is centred at (30, 30).
    assert.ok(!clipBoxContains(rounded, 5, 5));
    assert.ok(clipBoxContains(rounded, 12, 12));
    // The top right corner is square.
    assert.ok(clipBoxContains(rounded, 99, 1));
    // The bottom right arc is centred at (90, 90).
    assert.ok(!clipBoxContains(rounded, 98, 98));
    assert.ok(clipBoxContains(rounded, 95, 95));
  });

  test("a radius past half the box is held to it", () => {
    // A 40px tall box rounded by 100 is a pill: its ends are half circles.
    const pill = box(0, 0, 200, 40, 100);
    assert.ok(clipBoxContains(pill, 20, 20));
    assert.ok(!clipBoxContains(pill, 3, 3));
    assert.ok(clipBoxContains(pill, 100, 0));
  });

  test("an empty box holds nothing", () => {
    assert.ok(!clipBoxContains(box(50, 50, 40, 40), 45, 45));
    assert.ok(!clipBoxContains(box(50, 50, 40, 40, 5), 45, 45));
  });

  test("the unclipped box holds everything a panel lays out", () => {
    assert.ok(clipBoxContains(UNCLIPPED, -5000, 5000));
  });
});
