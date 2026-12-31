import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { Signal } from "justdom-signal";
import { book } from "./book.js";
import { markup, testScene } from "./test/scene.js";

const A_LONG_TURN = 3500;

/** @type {(() => void)[]} */
const cleanups = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

/**
 * A mounted book of eight pages with `link` on page 1, which is open.
 *
 * @param {string} link
 * @param {"single" | "double"} [sides]
 */
async function mounted(link, sides) {
  const { source, page, children } = markup(8, (number) => (number === 1 ? link : ""));
  // Before the book, as an app's own markup is.
  page(5).id = "five";
  page(6).innerHTML = `<h2 id="six"></h2><i id="a b"></i><i id="100%"></i>`;
  children[0].id = "front";
  children[9].id = "end";
  const outside = document.createElement("p");
  outside.id = "outside";
  document.body.append(outside);
  const scene = testScene();
  const opening = Signal.of(1);
  const unmount = scene.mount(book(scene.ctx, source, [], { opening, sides }));
  cleanups.push(() => {
    unmount();
    source.remove();
    outside.remove();
  });
  await scene.settle();
  return {
    ...scene,
    source,
    opening,
    unmount,
    /** Click the link, or what is in it. Whether the default was prevented. */
    click(selector = "a b, a", /** @type {MouseEventInit} */ init = {}) {
      const target = source.querySelector(selector);
      const event = new window.MouseEvent("click", { bubbles: true, cancelable: true, ...init });
      let prevented = false;
      // Last, and it keeps jsdom from following the link.
      const last = (/** @type {Event} */ heard) => {
        prevented = heard.defaultPrevented;
        heard.preventDefault();
      };
      window.addEventListener("click", last, { once: true });
      target?.dispatchEvent(event);
      window.removeEventListener("click", last);
      return prevented;
    },
  };
}

describe("a link to a page of the book", () => {
  for (const [href, sides, to] of /** @type {const} */ ([
    ["#five", "double", 3],
    ["#six", "double", 4],
    ["#six", "single", 6],
    ["#front", "double", 0],
    ["#end", "double", 6],
    ["#a%20b", "double", 4],
    ["#100%", "double", 4],
  ])) {
    it(`turns to ${href} with ${sides} sides, and nothing scrolls`, async () => {
      const { click, opening } = await mounted(`<a href="${href}"></a>`, sides);
      assert.equal(click(), true);
      assert.equal(opening.get(), to);
    });
  }

  it("turns the leaves there, from what is inside the link too", async () => {
    const { click, run, source, opening } = await mounted(`<a href="#five"><b></b></a>`);
    let ends = 0;
    source.addEventListener("bookturnend", () => (ends += 1));
    click();
    run(A_LONG_TURN);
    assert.deepEqual([opening.get(), ends], [3, 1]);
  });

  it("turns when it says that it opens in place", async () => {
    const { click, opening } = await mounted(`<a target="_self" href="#five"></a>`);
    assert.equal(click(), true);
    assert.equal(opening.get(), 3);
  });

  it("does not scroll when its page is open already", async () => {
    const { click, opening } = await mounted(`<a id="here" href="#here"></a>`);
    assert.equal(click(), true);
    assert.equal(opening.get(), 1);
  });

  it("is pressed in the scene as on the page", async () => {
    const { aim, press, opening } = await mounted(
      `<a href="#five" data-at="100,100" style="cursor: pointer; width: 200px; height: 40px"></a>`,
    );
    /** @type {boolean[]} */
    const prevented = [];
    const listen = (/** @type {Event} */ event) => {
      prevented.push(event.defaultPrevented);
      event.preventDefault();
    };
    window.addEventListener("click", listen);
    aim((0.2 / 480) * 200, (0.2 / 480) * (340 - 120));
    press();
    window.removeEventListener("click", listen);
    assert.deepEqual(prevented, [true]);
    assert.equal(opening.get(), 3);
  });
});

describe("a click that is left alone", () => {
  for (const [what, link] of [
    ["a link to an id that is not in the book", `<a href="#outside"></a>`],
    ["a link to an id that is nowhere", `<a href="#nowhere"></a>`],
    ["a link with an escape that is none", `<a href="#%zz"></a>`],
    ["a link to the top of the page", `<a href="#"></a>`],
    ["a link to another page", `<a href="/other#five"></a>`],
    ["a link to a query", `<a href="?five"></a>`],
    ["a link that opens in a tab", `<a target="_blank" href="#five"></a>`],
    ["a link that is saved", `<a download href="#five"></a>`],
    ["an anchor with no address", `<a></a>`],
  ]) {
    it(`is one on ${what}`, async () => {
      const { click, opening } = await mounted(link);
      assert.equal(click(), false);
      assert.equal(opening.get(), 1);
    });
  }

  it("is one on a link around the book", async () => {
    const { click, source, opening } = await mounted(`<b></b>`);
    const around = document.createElement("a");
    around.href = "#five";
    source.before(around);
    around.append(source);
    cleanups.push(() => around.remove());
    assert.equal(click("b"), false);
    assert.equal(opening.get(), 1);
  });

  it("is one whose default was prevented", async () => {
    const { click, source, opening } = await mounted(`<a href="#five"></a>`);
    source.querySelector("a")?.addEventListener("click", (event) => event.preventDefault());
    click();
    assert.equal(opening.get(), 1);
  });

  it("is one that opens the link somewhere else", async () => {
    const { click, opening } = await mounted(`<a href="#five"></a>`);
    for (const key of ["ctrlKey", "metaKey", "shiftKey", "altKey"]) {
      assert.equal(click(undefined, { [key]: true }), false, key);
    }
    assert.equal(opening.get(), 1);
  });

  it("is any click once the book is taken down", async () => {
    const { click, unmount, opening } = await mounted(`<a href="#five"></a>`);
    unmount();
    assert.equal(click(), false);
    assert.equal(opening.get(), 1);
  });
});
