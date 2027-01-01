import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import * as THREE from "three";
import { effects, onCleanup, Signal } from "justdom-signal";
import { book } from "./book.js";
import { hardcover } from "./presets.js";
import { markup, testScene } from "./test/scene.js";

/** @import { PanelOptions } from "justdom-three"; */

/** Longer than any run takes. */
const A_LONG_TURN = 3500;
/** A metre in the scene, in px of a page. */
const UNIT = hardcover.width / hardcover.page.width;

/** @type {(() => void)[]} */
const cleanups = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  mock.restoreAll();
});

/**
 * @param {number} count How many pages.
 * @param {{ at?: number, sides?: "single" | "double", content?: (page: number) => string, panelOptions?: PanelOptions }} [options]
 */
async function mounted(count, { at = 0, sides, content, panelOptions } = {}) {
  const { source, page, children } = markup(count, content);
  const scene = testScene(panelOptions);
  const opening = Signal.of(at);
  /** @type {string[]} */
  const events = [];
  for (const name of ["bookturnstart", "bookturnend"]) {
    source.addEventListener(name, (event) => {
      events.push(`${name.slice(8)} ${/** @type {CustomEvent} */ (event).detail.opening}`);
    });
  }
  const unmount = scene.mount(book(scene.ctx, source, [], { opening, sides }));
  cleanups.push(() => {
    unmount();
    source.remove();
  });
  await scene.settle();
  return {
    ...scene,
    source,
    page,
    children,
    opening,
    events,
    unmount,
    /** The mounted pages, by their place in the markup. */
    faces: () => children.flatMap((child, i) => (child.hasAttribute("data-xr-portal") ? [i] : [])),
    /** Aim at the middle of a 200 by 40 control put at 100,100 on a page. */
    aimAtControl(/** @type {"left" | "right"} */ side) {
      const across = 200 * UNIT - (side === "left" ? hardcover.width : 0);
      scene.aim(across, (hardcover.page.height / 2 - 120) * UNIT);
    },
  };
}

const CONTROL = `data-at="100,100" style="cursor: pointer; width: 200px; height: 40px"`;

describe("turning a book from code", () => {
  it("runs to an opening that is written, with an event at each end", async () => {
    const { opening, events, run } = await mounted(8);
    opening.set(3);
    run(100);
    assert.deepEqual(events, ["start 0"]);
    run(A_LONG_TURN);
    assert.deepEqual(events, ["start 0", "end 3"]);
    assert.equal(opening.get(), 3);
  });

  it("corrects an opening that the book does not have", async () => {
    const { opening, run } = await mounted(8);
    opening.set(99);
    assert.equal(opening.get(), 6);
    run(A_LONG_TURN);
    opening.set(-2);
    assert.equal(opening.get(), 0);
  });

  it("opens where `opening` says, and has a cover's leaf a page with single sides", async () => {
    const { faces, opening } = await mounted(8, { at: 4, sides: "single" });
    assert.deepEqual(faces(), [3, 4, 5]);
    opening.set(99);
    assert.equal(opening.get(), 10);
  });

  it("is at its goal at once when the session ends", async () => {
    const { opening, events, run, xr, frame, part } = await mounted(8);
    opening.set(6);
    run(200);
    xr.dispatchEvent(/** @type {never} */ ({ type: "sessionend" }));
    assert.deepEqual(events, ["start 0", "end 6"]);
    frame();
    assert.equal(part("book-front-board").rotation.y, -Math.PI);
  });
});

describe("the placement", () => {
  it("is applied to the book's group, and undone with the book", async () => {
    const { source } = markup(4);
    cleanups.push(() => source.remove());
    const scene = testScene();
    /** @type {string[]} */
    const undone = [];
    const unmount = scene.mount(
      book(scene.ctx, source, [
        effects((group) => {
          group.position.set(1, 2, 3);
          onCleanup(() => undone.push(group.name));
        }),
      ]),
    );
    const { x, y, z } = /** @type {THREE.Object3D} */ (scene.root.getObjectByName("book")).position;
    assert.deepEqual([x, y, z], [1, 2, 3]);
    assert.deepEqual(undone, []);
    unmount();
    assert.deepEqual(undone, ["book"]);
  });
});

describe("the mounted pages", () => {
  it("are the open spread, then its neighbours, and the goal's during a run", async () => {
    const { source, children } = markup(12);
    const scene = testScene();
    const opening = Signal.of(2);
    const unmount = scene.mount(book(scene.ctx, source, [], { opening }));
    cleanups.push(() => {
      unmount();
      source.remove();
    });
    const faces = () =>
      children.flatMap((child, i) => (child.hasAttribute("data-xr-portal") ? [i] : []));
    assert.deepEqual(faces(), [2, 3], "before anything has loaded");
    // An empty page loads because its own box is drawn.
    await scene.settle();
    assert.deepEqual(faces(), [1, 2, 3, 4, 5]);

    opening.set(6);
    scene.run(200);
    assert.deepEqual(faces(), [1, 2, 3, 4, 5, 10, 11]);
    scene.run(A_LONG_TURN);
    await scene.settle();
    assert.deepEqual(faces(), [8, 9, 10, 11, 12]);
  });

  it("show their paper and no loading frame until they are built", async () => {
    const { source } = markup(4, () => `<button ${CONTROL}></button>`.repeat(4));
    // With no budget a page takes several frames to build.
    const scene = testScene({ budget: 0, loadingFrame: { delay: 0, minimumTime: 0 } });
    const unmount = scene.mount(book(scene.ctx, source, [], { opening: Signal.of(1) }));
    cleanups.push(() => {
      unmount();
      source.remove();
    });
    const added = mock.method(THREE.Object3D.prototype, "add");
    await scene.settle();
    const names = added.mock.calls.flatMap(({ arguments: objects }) =>
      objects.map(({ name }) => name),
    );
    assert.ok(names.length > 0, "the pages were built meanwhile");
    assert.ok(!names.includes("loading-frame"));
  });

  it("have the preset's size, and their own styles back after", async () => {
    const { page, children, opening, run, settle, unmount } = await mounted(12, { at: 2 });
    const { width, height } = hardcover.page;
    const { style } = page(2);
    for (const [name, value] of [
      ["box-sizing", "border-box"],
      ...["width", "min-width", "max-width"].map((name) => [name, `${width}px`]),
      ...["height", "min-height", "max-height"].map((name) => [name, `${height}px`]),
    ]) {
      assert.equal(style.getPropertyValue(name), value, name);
      // Over an important rule of the author's stylesheet.
      assert.equal(style.getPropertyPriority(name), "important", name);
    }

    const styled = page(12);
    const own = "color: red; width: 50% !important;";
    styled.setAttribute("style", own);
    opening.set(6);
    run(A_LONG_TURN);
    await settle();
    assert.equal(page(2).getAttribute("style"), null, "a page that is no longer a face");
    opening.set(7);
    run(A_LONG_TURN);
    await settle();
    assert.equal(styled.style.width, `${width}px`);
    unmount();
    assert.equal(styled.style.width, "50%");
    assert.equal(styled.style.getPropertyPriority("width"), "important");
    assert.equal(styled.style.color, "red");
    assert.equal(styled.style.height, "");
    for (const child of children) {
      if (child !== styled) assert.equal(child.getAttribute("style"), null);
    }
  });
});

describe("a page's own content", () => {
  it("is pressed at rest, and not while a leaf turns", async () => {
    const { page, opening, run, settle, aimAtControl, press, trigger } = await mounted(12, {
      at: 2,
      content: () => `<button ${CONTROL}></button>`,
    });
    /** @type {number[]} */
    const pressed = [];
    for (let i = 1; i <= 12; i += 1) {
      page(i).addEventListener("click", () => pressed.push(i));
    }
    aimAtControl("right");
    press();
    aimAtControl("left");
    press();
    assert.deepEqual(pressed, [3, 2]);

    opening.set(3);
    run(400);
    // The leaf is in the air, and page 5 lies open under it.
    aimAtControl("right");
    press();
    aimAtControl("left");
    press();
    assert.deepEqual(pressed, [3, 2]);

    run(A_LONG_TURN);
    await settle();
    aimAtControl("right");
    press();
    assert.deepEqual(pressed, [3, 2, 5]);
    // A press that starts on a page and ends after a turn has begun.
    trigger("selectstart");
    opening.set(4);
    run(100);
    trigger("selectend");
    assert.deepEqual(pressed, [3, 2, 5]);
  });

  it("lets go of a still hand as the turn starts", async () => {
    const { opening, run, settle, aimAtControl, press, page } = await mounted(12, {
      at: 2,
      content: () => `<button ${CONTROL}></button>`,
    });
    let pressed = 0;
    page(3).addEventListener("click", () => (pressed += 1));
    aimAtControl("right");
    // The hover is drawn, and the pages of the turn are mounted already, so
    // nothing else has the ray cast again.
    await settle();
    const button = page(3).querySelector("button");
    assert.ok(button?.hasAttribute("data-xr-hover"));
    opening.set(3);
    run(50);
    assert.ok(!button?.hasAttribute("data-xr-hover"));
    press();
    assert.equal(pressed, 0);
  });

  it("feels a still hand again as soon as the book rests", async () => {
    const { opening, run, settle, aimAtControl, press, page } = await mounted(12, {
      at: 2,
      content: () => `<button ${CONTROL}></button>`,
    });
    let pressed = 0;
    page(5).addEventListener("click", () => (pressed += 1));
    aimAtControl("right");
    opening.set(3);
    run(A_LONG_TURN);
    await settle();
    press();
    assert.equal(pressed, 1);
  });

  for (const [side, number] of /** @type {const} */ ([
    ["left", 2],
    ["right", 3],
  ])) {
    it(`loses the focus and the keyboard on the ${side} when a leaf turns`, async () => {
      let boards = 0;
      const { page, source, opening, run, aimAtControl, press } = await mounted(12, {
        at: 2,
        content: () => `<input type="text" ${CONTROL}>`,
        panelOptions: {
          keyboard: {
            create: () => ({
              subscribe() {
                boards += 1;
                return { unsubscribe: () => (boards -= 1) };
              },
            }),
          },
        },
      });
      const field = /** @type {HTMLInputElement} */ (page(number).querySelector("input"));
      aimAtControl(side);
      press();
      field.focus();
      assert.equal(boards, 1);
      assert.ok(field.hasAttribute("data-xr-focus"));

      let clicks = 0;
      source.addEventListener("click", () => (clicks += 1));
      opening.set(3);
      run(50);
      assert.equal(boards, 0);
      assert.ok(!field.hasAttribute("data-xr-focus"));
      assert.notEqual(document.activeElement, field);
      assert.equal(clicks, 0, "nothing around the page hears a click");
    });
  }

  it("is warned about once in development when it is too long", async () => {
    const warn = mock.method(console, "warn", () => {});
    const { NODE_ENV } = process.env;
    const tooLong = (/** @type {HTMLElement} */ page) =>
      Object.defineProperty(page, "scrollHeight", { value: 900 });
    try {
      for (const [mode, warnings] of /** @type {const} */ ([
        ["production", 0],
        ["development", 1],
      ])) {
        process.env.NODE_ENV = mode;
        const { source, page } = markup(4);
        tooLong(page(1));
        for (let time = 0; time < 2; time += 1) {
          const scene = testScene();
          const unmount = scene.mount(book(scene.ctx, source, [], { opening: Signal.of(1) }));
          await scene.settle();
          unmount();
        }
        source.remove();
        const said = warn.mock.calls.filter(({ arguments: [text] }) => /does not fit/.test(text));
        assert.equal(said.length, warnings, mode);
        if (warnings) assert.equal(said[0].arguments[1], page(1));
      }
    } finally {
      if (NODE_ENV === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = NODE_ENV;
    }
  });
});

describe("a book that is taken down", () => {
  it("disposes of what it made, and lets go of the scene and the pages", async () => {
    const { root, xr, opening, events, run, unmount, children } = await mounted(8, { at: 2 });
    opening.set(3);
    run(200);
    /** @type {Set<THREE.EventDispatcher<any>>} */
    const made = new Set();
    root.traverse((object) => {
      if (object instanceof THREE.Mesh && object.name.startsWith("book-")) {
        made.add(object.geometry);
        for (const material of [object.material].flat()) made.add(material);
      }
    });
    // Two boards, two blocks, a seam, a spine, a sheet, four shadows, two guards and
    // two strips.
    assert.equal(made.size, 24);
    /** @type {Set<unknown>} */
    const disposed = new Set();
    for (const one of made) one.addEventListener("dispose", () => disposed.add(one));
    const removed = mock.method(xr, "removeEventListener");

    unmount();
    assert.equal(disposed.size, made.size);
    assert.equal(root.children.length, 0);
    assert.deepEqual(
      removed.mock.calls.map(({ arguments: [name] }) => name),
      ["sessionend"],
    );
    for (const child of children) {
      assert.deepEqual(
        child.getAttributeNames().filter((name) => name !== "data-book"),
        [],
      );
    }
    opening.set(5);
    run(A_LONG_TURN);
    assert.deepEqual(events, ["start 2"]);
  });

  it("can be mounted again from the same component", async () => {
    const { source, children } = markup(4);
    cleanups.push(() => source.remove());
    const scene = testScene();
    const opening = Signal.of(0);
    const component = book(scene.ctx, source, [], { opening });
    scene.mount(component)();
    opening.set(2);
    const unmount = scene.mount(component);
    await scene.settle();
    assert.ok(children[2].hasAttribute("data-xr-portal"));
    assert.equal(scene.part("book-front-board").rotation.y, -Math.PI);
    unmount();
  });
});
