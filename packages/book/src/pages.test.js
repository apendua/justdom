import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { leavesOf, readPages, wantedFaces } from "./pages.js";

const root = (/** @type {string} */ html) => {
  const element = document.createElement("div");
  element.innerHTML = html;
  return /** @type {HTMLElement} */ (element.firstElementChild);
};

describe("a book's markup", () => {
  it("numbers its children, covers apart", () => {
    const { pages, count } = readPages(
      root(
        `<div><p data-book="cover"></p><p id="a"></p><p id="b"></p><p data-book="back-cover"></p></div>`,
      ),
    );
    assert.equal(count, 2);
    assert.deepEqual([...pages.keys()], ["cover", 1, 2, "back-cover"]);
  });

  it("takes a count and numbers for pages that are not there yet", () => {
    const { pages, count } = readPages(
      root(`<div data-book-pages="40"><p></p><p data-book-page="12"></p><p></p></div>`),
    );
    assert.equal(count, 40);
    assert.deepEqual([...pages.keys()], [1, 12, 13]);
  });
});

describe("a book's leaves", () => {
  it("carry two pages, or one with a blank back", () => {
    assert.deepEqual(
      leavesOf(3, "double").map(({ front, back }) => [front, back]),
      [
        ["cover", null],
        [1, 2],
        [3, null],
        [null, "back-cover"],
      ],
    );
    assert.deepEqual(
      leavesOf(2, "single").map(({ front, back }) => [front, back]),
      [
        ["cover", null],
        [1, null],
        [2, null],
        [null, "back-cover"],
      ],
    );
  });

  it("are wanted the open spread first, then the way the reader goes", () => {
    const pages = (/** @type {1 | -1} */ way) =>
      wantedFaces(leavesOf(8, "double"), 2, way).map(({ page }) => page);
    assert.deepEqual(pages(1), [2, 3, 4, 5, 1]);
    assert.deepEqual(pages(-1), [2, 3, 1, 4, 5]);
  });
});
