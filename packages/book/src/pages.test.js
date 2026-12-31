import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { facesOf, leavesOf, readPages } from "./pages.js";

const root = (/** @type {string} */ html) => {
  const element = document.createElement("div");
  element.innerHTML = html;
  return /** @type {HTMLElement} */ (element.firstElementChild);
};

const sidesOf = (/** @type {ReturnType<typeof leavesOf>} */ leaves) =>
  leaves.map(({ front, back }) => [front, back]);

describe("a book's markup", () => {
  it("numbers its children by their place, covers apart", () => {
    const { pages, count } = readPages(
      root(
        `<div>
          <p data-book="cover"></p><p id="a"></p>
          <p data-book="back-cover"></p><p id="b"></p>
        </div>`,
      ),
    );
    assert.equal(count, 2);
    assert.deepEqual([...pages.keys()], ["cover", 1, "back-cover", 2]);
    assert.equal(pages.get(2)?.id, "b");
  });

  it("may have no covers and no pages", () => {
    const { pages, count } = readPages(root("<div></div>"));
    assert.equal(count, 0);
    assert.equal(pages.size, 0);
  });
});

describe("a book's leaves", () => {
  it("carry two pages each, the last maybe one", () => {
    assert.deepEqual(sidesOf(leavesOf(3, "double")), [
      ["cover", null],
      [1, 2],
      [3, null],
      [null, "back-cover"],
    ]);
  });

  it("carry one page each and a blank back with single sides", () => {
    assert.deepEqual(sidesOf(leavesOf(2, "single")), [
      ["cover", null],
      [1, null],
      [2, null],
      [null, "back-cover"],
    ]);
  });

  it("are stiff at both ends", () => {
    assert.deepEqual(
      leavesOf(2, "double").map(({ board }) => board),
      [true, false, true],
    );
    assert.equal(leavesOf(0, "double").length, 2);
  });

  it("have a face for each side with an element, in reading order", () => {
    const { pages } = readPages(
      root(`<div><p data-book="back-cover"></p><p></p><p></p><p></p></div>`),
    );
    pages.delete(2);
    assert.deepEqual(
      facesOf(leavesOf(3, "double"), pages).map(({ leaf, side, page }) => [leaf, side, page]),
      [
        [1, "front", 1],
        [2, "front", 3],
        [3, "back", "back-cover"],
      ],
    );
  });
});
