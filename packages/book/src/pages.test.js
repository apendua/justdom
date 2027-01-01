import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { facesOf, leavesOf, pagesOf, readPages } from "./pages.js";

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

  const read = (/** @type {string} */ html) => {
    const { pages, count } = readPages(root(html));
    return { count, ids: Object.fromEntries([...pages].map(([page, { id }]) => [page, id])) };
  };

  it("says how many pages there are, and which one a page is", () => {
    assert.deepEqual(
      read(
        `<div data-book-pages="9">
          <p id="a"></p><p id="d" data-book-page="4"></p><p id="e"></p><p id="b" data-book-page="2"></p>
        </div>`,
      ),
      { count: 9, ids: { 1: "a", 2: "b", 4: "d", 5: "e" } },
    );
    assert.equal(read(`<div data-book-pages="0"></div>`).count, 0);
  });

  it("is as long as its highest number, whatever its count says", () => {
    assert.equal(read(`<div data-book-pages="3"><p data-book-page="7"></p><p></p></div>`).count, 8);
    assert.equal(read(`<div><p data-book-page="7"></p><p data-book-page="2"></p></div>`).count, 7);
  });
});

describe("a book's markup that is wrong", () => {
  const { NODE_ENV } = process.env;
  afterEach(() => {
    mock.restoreAll();
    if (NODE_ENV === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = NODE_ENV;
  });
  const listen = (mode = "development") => {
    process.env.NODE_ENV = mode;
    return mock.method(console, "warn", () => {}).mock;
  };

  for (const value of ["", "two", "2.5", "-1", "1e3", "0x10", "Infinity"]) {
    it(`has "${value}" ignored as a number and as a count, with a warning`, () => {
      const warned = listen();
      const book = root(
        `<div data-book-pages="${value}"><p></p><p data-book-page="${value}"></p></div>`,
      );
      const { pages, count } = readPages(book);
      assert.equal(count, 2);
      assert.equal(pages.get(2), book.children[1]);
      assert.deepEqual(
        warned.calls.map(({ arguments: [, element] }) => element),
        [book.children[1], book],
      );
      readPages(book);
      assert.equal(warned.callCount(), 2, "the same is not said again");
    });
  }

  it("has a page 0 ignored too", () => {
    const warned = listen();
    const { pages } = readPages(root(`<div><p data-book-page="0"></p></div>`));
    assert.deepEqual([...pages.keys()], [1]);
    assert.equal(warned.callCount(), 1);
  });

  it("has the later of two pages with one number, with a warning about the other", () => {
    const warned = listen();
    const book = root(
      `<div><p></p><p data-book-page="3"></p><p data-book-page="2"></p><p></p></div>`,
    );
    const { pages, count } = readPages(book);
    assert.equal(count, 3);
    assert.equal(pages.get(3), book.children[3]);
    assert.deepEqual(
      warned.calls.map(({ arguments: [, element] }) => element),
      [book.children[1]],
    );
  });

  it("has each of two warnings about one page said once", () => {
    const warned = listen();
    const book = root(`<div><p data-book-page="x"></p><p data-book-page="1"></p></div>`);
    readPages(book);
    readPages(book);
    assert.equal(warned.callCount(), 2);
  });

  it("is not warned about in production", () => {
    const warned = listen("production");
    readPages(root(`<div data-book-pages="x"><p></p><p data-book-page="1"></p></div>`));
    assert.equal(warned.callCount(), 0);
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

  it("show the pages of a spread, the left one first", () => {
    const leaves = leavesOf(3, "double");
    assert.deepEqual(
      [-1, 0, 1, 2, 3, 4, 5].map((spread) => pagesOf(leaves, spread)),
      [[], [], [1], [2, 3], [], [], []],
    );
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
