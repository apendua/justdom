import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { textLayoutEqual } from "./textLayout.js";

/**
 * @import {TextLayout} from './textLayout.js';
 */

describe("textLayoutEqual", () => {
  /** @returns {TextLayout} */
  const layout = () => ({
    bounds: { width: 40, height: 16 },
    left: 4,
    top: 2,
    lines: [{ text: "hello", left: 0, top: 0, width: 40, height: 16 }],
    reveal: null,
  });

  test("two measures of the same layout are equal", () => {
    assert.equal(textLayoutEqual(layout(), layout()), true);
  });

  /** @type {Array<[string, (layout: TextLayout) => void]>} */
  const changes = [
    ["left", (l) => (l.left = 5)],
    ["top", (l) => (l.top = 3)],
    ["bounds.width", (l) => (l.bounds.width = 41)],
    ["bounds.height", (l) => (l.bounds.height = 17)],
    ["a line", (l) => (l.lines[0].text = "hullo")],
    // A node that asks for its character edges after its first measure:
    // the same lines, and a cut that has to arrive.
    [
      "reveal",
      (l) =>
        (l.reveal = {
          length: 5,
          lines: [{ start: 0, length: 5, top: 0, bottom: 16, edges: null }],
        }),
    ],
  ];
  for (const [field, change] of changes) {
    test(`a layout with another ${field} is not equal`, () => {
      const other = layout();
      change(other);
      assert.equal(textLayoutEqual(layout(), other), false);
    });
  }
});
