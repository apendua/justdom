import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { Signal } from "justdom-signal";
import { book } from "./book.js";
import { hardcover } from "./presets.js";
import { markup, testScene } from "./test/scene.js";

/** Longer than any run takes. */
const A_LONG_TURN = 3500;
const PAPER = hardcover.paperThickness;

/** @type {(() => void)[]} */
const cleanups = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

/** Mutation observers run as microtasks. */
const observed = () => Promise.resolve();

/**
 * A book of `count` numbered pages, of which `missing` are not in the
 * document.
 *
 * @param {number} count
 * @param {{ at?: number, missing?: number[], answer?: boolean }} [options] With
 *   `answer` a page is put in the document as soon as it is asked for.
 */
async function mounted(count, { at = 0, missing = [], answer = false } = {}) {
  const { source, children } = markup(count);
  source.dataset.bookPages = String(count);
  const pages = children.slice(1, -1);
  pages.forEach((page, i) => (page.dataset.bookPage = String(i + 1)));
  for (const page of missing) pages[page - 1].remove();
  /** @type {number[]} */
  const needed = [];
  source.addEventListener("bookpageneeded", (event) => {
    assert.equal(event.bubbles, false);
    const { page } = /** @type {CustomEvent<{ page: number }>} */ (event).detail;
    needed.push(page);
    if (answer) source.append(pages[page - 1]);
  });
  const scene = testScene();
  const opening = Signal.of(at);
  const unmount = scene.mount(book(scene.ctx, source, [], { opening }));
  cleanups.push(() => {
    unmount();
    source.remove();
  });
  await scene.settle();
  const panelOf = (/** @type {number | string} */ page) =>
    scene.root.getObjectByName(`book-page-${page}`);
  return {
    ...scene,
    source,
    opening,
    needed,
    unmount,
    panelOf,
    /** An element by the number it was made with. */
    page: (/** @type {number} */ number) => pages[number - 1],
    isMounted: (/** @type {number} */ number) => pages[number - 1].hasAttribute("data-xr-portal"),
  };
}

describe("a page that loads later", () => {
  it("is asked for as the book is mounted, and drawn when it arrives", async () => {
    const t = await mounted(12, { at: 2, missing: [3, 5] });
    assert.deepEqual(t.needed, [3, 5]);
    assert.equal(t.panelOf(3), undefined);
    t.source.append(t.page(3));
    await observed();
    assert.ok(t.isMounted(3));
    assert.ok(t.panelOf(3)?.visible);
    assert.deepEqual(t.needed, [3, 5]);
  });

  it("may be put in the document as it is asked for", async () => {
    const t = await mounted(12, { at: 2, missing: [3, 8, 9], answer: true });
    assert.deepEqual(t.needed, [3], "while the book is being mounted");
    assert.ok(t.isMounted(3));
    t.opening.set(5);
    assert.deepEqual(t.needed, [3, 8, 9]);
    await observed();
    t.run(A_LONG_TURN);
    await t.settle();
    assert.ok(t.isMounted(8) && t.isMounted(9));
  });

  it("is mounted while its leaf is in the air", async () => {
    const t = await mounted(12, { at: 2, missing: [4] });
    t.opening.set(3);
    t.run(300);
    t.source.append(t.page(4));
    await observed();
    assert.ok(t.isMounted(4));
    const panel = t.panelOf(4);
    assert.ok(panel?.visible);
    t.run(A_LONG_TURN);
    await t.settle();
    assert.equal(t.panelOf(4), panel);
  });

  it("is a blank one again when it is removed while open", async () => {
    const t = await mounted(12, { at: 2 });
    const style = t.page(3).getAttribute("style");
    assert.ok(style);
    t.page(3).remove();
    await observed();
    assert.equal(t.panelOf(3), undefined);
    assert.equal(t.page(3).getAttribute("style"), null);
    assert.deepEqual(t.needed, [3]);
    assert.equal(t.opening.get(), 2);
  });
});

describe("a page that is moved", () => {
  it("takes its panel to the new leaf on the same side", async () => {
    const t = await mounted(12, { at: 2 });
    const panel = t.panelOf(3);
    const { z } = /** @type {import("three").Object3D} */ (panel).position;
    t.page(5).remove();
    t.page(3).dataset.bookPage = "5";
    await observed();
    assert.equal(t.panelOf(5), panel);
    assert.equal(t.panelOf(3), undefined);
    // One leaf further down, and under the leaf that lies on it.
    assert.ok(Math.abs(/** @type {number} */ (panel?.position.z) - (z - PAPER)) < 1e-9);
    assert.equal(panel?.visible, false);
    t.opening.set(3);
    t.run(A_LONG_TURN);
    await t.settle();
    assert.equal(t.panelOf(5), panel);
    assert.equal(panel?.visible, true);
  });

  it("is not under a still hand any more when its leaf is another", async () => {
    const t = await mounted(12, { at: 2, missing: [5] });
    t.page(3).innerHTML =
      `<button data-at="100,100" style="cursor: pointer; width: 200px; height: 40px"></button>`;
    let pressed = 0;
    t.page(3).addEventListener("click", () => (pressed += 1));
    await t.settle();
    const unit = hardcover.width / hardcover.page.width;
    t.aim(200 * unit, (hardcover.page.height / 2 - 120) * unit);
    t.press();
    assert.equal(pressed, 1);
    // No panel comes or goes, which would have the ray cast again too.
    t.page(3).dataset.bookPage = "5";
    await observed();
    t.frame();
    t.press();
    assert.equal(pressed, 1);
  });

  it("is built again as a cover when it is made one", async () => {
    const t = await mounted(12, { at: 1 });
    t.source.children[0].remove();
    await observed();
    const panel = t.panelOf(1);
    t.page(1).dataset.book = "cover";
    await observed();
    assert.equal(t.panelOf(1), undefined);
    t.opening.set(0);
    t.run(A_LONG_TURN);
    await t.settle();
    assert.ok(t.panelOf("cover")?.visible);
    assert.notEqual(t.panelOf("cover"), panel);
  });

  it("is built again on the other side, with its own styles kept", async () => {
    const t = await mounted(12, { at: 2 });
    const panel = t.panelOf(3);
    t.page(2).remove();
    t.page(3).dataset.bookPage = "2";
    await observed();
    const other = t.panelOf(2);
    assert.ok(other && other !== panel);
    assert.equal(panel?.parent, null);
    assert.ok(other.position.x < 0);
    assert.ok(t.isMounted(3));
    await t.settle();
    t.unmount();
    assert.equal(t.page(3).getAttribute("style"), null);
  });

  it("keeps its panel when only its place in the document changes", async () => {
    const t = await mounted(12, { at: 2 });
    const panel = t.panelOf(3);
    t.source.prepend(t.page(3));
    await observed();
    assert.equal(t.panelOf(3), panel);
    assert.ok(t.isMounted(3));
    assert.deepEqual(t.needed, []);
  });

  it("is numbered by its new place when it has no number", async () => {
    const { source, page } = markup(6);
    const scene = testScene();
    const unmount = scene.mount(book(scene.ctx, source, [], { opening: Signal.of(1) }));
    cleanups.push(() => {
      unmount();
      source.remove();
    });
    await scene.settle();
    const third = page(3);
    page(1).before(third);
    await observed();
    assert.equal(scene.root.getObjectByName("book-page-1")?.visible, true);
    assert.ok(third.hasAttribute("data-xr-portal"));
    assert.equal(third.style.width, `${hardcover.page.width}px`);
  });
});

describe("the count of a book", () => {
  it("follows `data-book-pages`", async () => {
    const t = await mounted(4);
    t.source.dataset.bookPages = "10";
    await observed();
    t.opening.set(99);
    assert.equal(t.opening.get(), 7);
    t.source.dataset.bookPages = "4";
    await observed();
    assert.equal(t.opening.get(), 4);
  });

  it("takes the back cover's panel along when the book is closed there", async () => {
    const t = await mounted(4, { at: 4 });
    const panel = t.panelOf("back-cover");
    assert.ok(panel);
    t.source.dataset.bookPages = "10";
    await observed();
    t.frame();
    assert.equal(t.opening.get(), 7);
    assert.equal(t.panelOf("back-cover"), panel);
    // On top of six leaves and a cover now, and drawn.
    const height = hardcover.boardThickness * 1.5 + 5 * PAPER;
    assert.ok(Math.abs(panel.position.z - height) < 1e-9);
    assert.equal(panel.visible, true);
  });

  it("is not followed once the book is taken down", async () => {
    const t = await mounted(4);
    t.unmount();
    t.source.dataset.bookPages = "10";
    t.page(1).remove();
    await observed();
    t.opening.set(1);
    assert.deepEqual(t.needed, []);
  });
});

describe("a book given as a string", () => {
  const html = `<section data-book="cover"></section>
    <section><a href="#two"></a></section><section id="two"></section>`;

  it("stands in the document, out of sight, for as long as it is mounted", async () => {
    const before = document.body.childElementCount;
    const scene = testScene();
    const opening = Signal.of(1);
    const component = book(scene.ctx, html, [], { opening });
    assert.equal(document.body.childElementCount, before);
    const unmount = scene.mount(component);
    await scene.settle();
    const two = /** @type {HTMLElement} */ (document.getElementById("two"));
    const source = /** @type {HTMLElement} */ (two.parentElement);
    assert.equal(source.parentElement, document.body);
    assert.ok(source.hasAttribute("inert"));
    assert.equal(source.style.transform, "translate(-100%, -100%)");
    assert.ok(scene.root.getObjectByName("book-page-2"));

    two.previousElementSibling?.querySelector("a")?.click();
    assert.equal(opening.get(), 2);

    unmount();
    assert.equal(document.body.childElementCount, before);
    assert.equal(two.isConnected, false);
    scene.mount(component)();
    assert.equal(document.body.childElementCount, before);
  });
});

describe("a lazy image", () => {
  const loading = (/** @type {HTMLElement} */ page) =>
    [...page.querySelectorAll("img")].map((image) => image.getAttribute("loading"));

  it("is loaded while its page is mounted, and lazy again after", async () => {
    const t = await mounted(12, { missing: [3] });
    const late = t.page(3);
    late.innerHTML = `<img loading="lazy"><img>`;
    t.source.append(late);
    await observed();
    assert.deepEqual(loading(late), ["lazy", null], "not before");
    t.opening.set(2);
    t.run(A_LONG_TURN);
    await t.settle();
    assert.deepEqual(loading(late), ["eager", null]);
    late.insertAdjacentHTML("beforeend", `<p><img loading="LAZY"></p>`);
    await observed();
    assert.deepEqual(loading(late), ["eager", null, "eager"]);
    // Deep in the page, where none of the page's own children change.
    late.querySelector("p")?.insertAdjacentHTML("beforeend", `<img loading="lazy">`);
    await observed();
    assert.deepEqual(loading(late), ["eager", null, "eager", "eager"]);
    late.querySelector("p img:last-child")?.remove();
    t.unmount();
    assert.deepEqual(loading(late), ["lazy", null, "lazy"]);
    late.insertAdjacentHTML("beforeend", `<img loading="lazy">`);
    await observed();
    assert.deepEqual(loading(late), ["lazy", null, "lazy", "lazy"]);
  });

  it("is left as the app has it when the app has changed it since", async () => {
    const t = await mounted(12, { at: 2 });
    const page = t.page(3);
    page.innerHTML = `<img loading="lazy"><img loading="lazy"><img loading="eager">`;
    await observed();
    const [removed, stripped] = page.querySelectorAll("img");
    assert.deepEqual(loading(page), ["eager", "eager", "eager"]);
    removed.remove();
    stripped.removeAttribute("loading");
    t.unmount();
    assert.equal(removed.getAttribute("loading"), "eager");
    assert.deepEqual(loading(page), [null, "eager"]);
  });
});
