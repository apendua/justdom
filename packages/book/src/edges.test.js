import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import * as THREE from "three";
import { effects, Signal } from "justdom-signal";
import { mouse } from "justdom-three";
import { book } from "./book.js";
import { hardcover } from "./presets.js";
import { markup, testScene } from "./test/scene.js";

/** @import { Source } from "justdom-signal"; */
/** @import { Component } from "justdom-three"; */

/** Longer than any run takes. */
const A_LONG_TURN = 3500;
const WIDTH = hardcover.width;
/** A place on the right-hand strip. */
const EDGE = 0.94 * WIDTH;
/** The place where a leaf that has turned by `progress` is held. */
const over = (/** @type {number} */ progress) => WIDTH * Math.cos(Math.PI * progress);

/** @type {(() => void)[]} */
const cleanups = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

/**
 * @param {{ at?: number, count?: number, content?: string, placement?: (group: THREE.Group) => void, preset?: typeof hardcover }} [options]
 */
async function mounted({ at = 3, count = 12, content = "", placement, preset } = {}) {
  const { source, page } = markup(count, () => content);
  const scene = testScene();
  const opening = Signal.of(at);
  /** @type {string[]} */
  const events = [];
  for (const name of ["bookturnstart", "bookturnend"]) {
    source.addEventListener(name, (event) => {
      events.push(`${name.slice(8)} ${/** @type {CustomEvent} */ (event).detail.opening}`);
    });
  }
  const placed = placement ? [effects(placement)] : [];
  const unmount = scene.mount(book(scene.ctx, source, placed, { opening, preset }));
  cleanups.push(() => {
    unmount();
    source.remove();
  });
  await scene.settle();
  return {
    ...scene,
    page,
    opening,
    events,
    unmount,
    /** Press a strip and let go of it. @param {1 | -1} way */
    tap(way, by = scene.hand) {
      scene.aim(way * EDGE, 0, by);
      scene.trigger("selectstart", by);
      scene.trigger("selectend", by);
    },
    /** Press a strip and pull to where a leaf has turned by `to`. @param {1 | -1} way @param {number} to */
    pull(way, to, by = scene.hand) {
      scene.aim(way * EDGE, 0, by);
      scene.trigger("selectstart", by);
      scene.aim(over(to), 0, by);
      scene.run(400);
    },
  };
}

describe("an edge that is pressed and let go", () => {
  it("turns a leaf that way from rest", async () => {
    const { tap, opening, events, run } = await mounted();
    tap(1);
    assert.equal(opening.get(), 4);
    run(A_LONG_TURN);
    assert.deepEqual(events, ["start 3", "end 4"]);
    tap(-1);
    assert.equal(opening.get(), 3);
    run(A_LONG_TURN);
    assert.deepEqual(events, ["start 3", "end 4", "start 4", "end 3"]);
  });

  it("adds a leaf to a run, forward or back", async () => {
    const { tap, opening, events, run } = await mounted();
    tap(1);
    run(200);
    tap(1);
    run(200);
    assert.equal(opening.get(), 5);
    tap(-1);
    tap(-1);
    tap(-1);
    assert.equal(opening.get(), 2);
    run(A_LONG_TURN);
    assert.deepEqual(events, ["start 3", "end 2"]);
  });

  it("is ignored while the other hand holds a leaf", async () => {
    const { tap, pull, opening, addHand } = await mounted();
    pull(1, 0.3);
    tap(1, addHand());
    tap(-1, addHand());
    assert.equal(opening.get(), 3);
  });

  it("is let go wherever the hand is by then, if it did not pull", async () => {
    const { aim, trigger, opening } = await mounted();
    aim(EDGE, 0);
    trigger("selectstart");
    // Off the book, over its top.
    aim(EDGE, 1);
    trigger("selectend");
    assert.equal(opening.get(), 4);
  });

  it("is not pressed twice by what the book hangs in", async () => {
    /** @type {string[]} */
    const heard = [];
    const { tap } = await mounted({
      placement: (group) => {
        for (const type of ["selectstart", "selectend", "select", "selectmissed"]) {
          group.addEventListener(/** @type {never} */ (type), () => heard.push(type));
        }
      },
    });
    tap(1);
    assert.deepEqual(heard, []);
  });
});

describe("an edge that is pulled", () => {
  it("holds the leaf on its side under the hand", async () => {
    for (const [way, to] of /** @type {const} */ ([
      [1, 0.3],
      [-1, 0.6],
    ])) {
      const { pull, opening, events, part, run, aim } = await mounted();
      pull(way, to);
      assert.deepEqual(events, ["start 3"]);
      assert.equal(opening.get(), 3);
      const paper = part("book-paper");
      assert.ok(paper.visible);
      const edgeX = () => paper.geometry.attributes.position.getX(64);
      const was = edgeX();
      run(400);
      assert.ok(Math.abs(edgeX() - was) < 1e-4, "a still hand holds it still");
      aim(over(to + 0.2), 0);
      run(400);
      assert.ok(edgeX() < was - 0.03, "it follows the hand to the left");
    }
  });

  it("holds the leaf in the air, and none with more than a leaf left to run", async () => {
    const one = await mounted();
    one.tap(1);
    one.run(400);
    one.pull(1, 0.2);
    one.trigger("selectend");
    // Caught, and put back where it came from.
    assert.equal(one.opening.get(), 3);

    const many = await mounted();
    many.opening.set(6);
    many.run(200);
    many.pull(1, 0.3);
    many.trigger("selectend");
    assert.equal(many.opening.get(), 6);
    many.run(A_LONG_TURN);
    assert.deepEqual(many.events, ["start 3", "end 6"]);
  });

  it("is ignored while the other hand holds a leaf", async () => {
    const { pull, trigger, opening, addHand, events, run } = await mounted();
    pull(1, 0.3);
    const other = addHand();
    pull(-1, 0.9, other);
    trigger("selectend", other);
    assert.equal(opening.get(), 3);
    trigger("selectend");
    run(A_LONG_TURN);
    assert.deepEqual(events, ["start 3", "end 3"]);
  });

  it("runs to the nearer side when it is let go", async () => {
    for (const [way, to, goal] of /** @type {const} */ ([
      [1, 0.4, 3],
      [1, 0.6, 4],
      [-1, 0.6, 3],
      [-1, 0.4, 2],
    ])) {
      const { pull, trigger, opening, events, run } = await mounted();
      pull(way, to);
      trigger("selectend");
      assert.equal(opening.get(), goal, `${way} to ${to}`);
      run(A_LONG_TURN);
      assert.deepEqual(events, ["start 3", `end ${goal}`]);
    }
  });

  it("stays where it is while the ray misses the plane, or the hand is not tracked", async () => {
    const { pull, hand, run, part } = await mounted();
    const paper = part("book-paper");
    const edgeX = () => paper.geometry.attributes.position.getX(64);
    pull(1, 0.3);
    const was = edgeX();
    // Up, away from the book, and far to the left.
    hand.position.x = -1;
    hand.rotation.x = Math.PI;
    run(400);
    assert.equal(edgeX(), was);
    hand.rotation.x = 0;
    hand.visible = false;
    run(400);
    assert.equal(edgeX(), was);
    hand.visible = true;
    run(400);
    assert.ok(edgeX() < -0.9 * WIDTH);
  });

  it("follows the hand in the book's own frame, over the book", async () => {
    // Turned a quarter about z, so that the book's x is the scene's y.
    const { aim, trigger, opening, run } = await mounted({
      placement: (group) => {
        group.position.set(0.3, 0, 0);
        group.rotation.z = Math.PI / 2;
      },
    });
    aim(0.3, EDGE);
    trigger("selectstart");
    aim(0.3, over(0.3));
    run(400);
    trigger("selectend");
    // It fell back, so this was a pull, and to less than half.
    assert.equal(opening.get(), 3);
  });

  it("is followed on a plane a quarter of a page above the book", async () => {
    const { aim, trigger, hand, run, part } = await mounted();
    aim(EDGE, 0);
    trigger("selectstart");
    // A slanted ray that crosses the plane over 0, and the paper far left.
    const { boardThickness, paperThickness } = hardcover;
    const plane = 2 * boardThickness + 6 * paperThickness + WIDTH / 4;
    hand.position.set(1 - plane, 0, 1);
    hand.rotation.y = Math.PI / 4;
    run(1000);
    const slanted = part("book-paper").geometry.attributes.position.getX(64);
    hand.position.set(0, 0, 1);
    hand.rotation.y = 0;
    run(1000);
    const straight = part("book-paper").geometry.attributes.position.getX(64);
    assert.ok(Math.abs(slanted - straight) < 1e-6, `${slanted}, not ${straight}`);
  });
});

describe("a press whose hand went away", () => {
  it("turns nothing at rest", async () => {
    const { aim, trigger, events, opening, run } = await mounted();
    aim(EDGE, 0);
    trigger("selectstart");
    trigger("disconnected");
    run(A_LONG_TURN);
    assert.equal(opening.get(), 3);
    assert.deepEqual(events, []);
  });

  it("changes nothing in a run", async () => {
    const { aim, tap, trigger, events, run } = await mounted();
    tap(1);
    run(200);
    aim(EDGE, 0);
    trigger("selectstart");
    trigger("disconnected");
    run(A_LONG_TURN);
    assert.deepEqual(events, ["start 3", "end 4"]);
  });

  it("lets go of the leaf it holds", async () => {
    const { pull, trigger, events, run, aim } = await mounted();
    pull(1, 0.6);
    trigger("disconnected");
    // No longer followed.
    aim(EDGE, 0);
    run(A_LONG_TURN);
    assert.deepEqual(events, ["start 3", "end 4"]);
  });

  it("puts the leaf down at once when the session ends", async () => {
    const { pull, trigger, events, xr } = await mounted();
    pull(1, 0.6);
    trigger("disconnected");
    xr.dispatchEvent(/** @type {never} */ ({ type: "sessionend" }));
    assert.deepEqual(events, ["start 3", "end 4"]);
  });
});

describe("the strip", () => {
  /** A control that covers the whole page. */
  const { width, height } = hardcover.page;
  const content = `<button style="cursor: pointer; width: ${width}px; height: ${height}px"></button>`;

  it("takes the outer 24% of the page, and what is beside it is the page's", async () => {
    for (const way of /** @type {const} */ ([1, -1])) {
      const { page, aim, press, opening } = await mounted({ content });
      let pressed = 0;
      page(way > 0 ? 5 : 4).addEventListener("click", () => (pressed += 1));
      // An arched page is a little narrower, seen from above.
      aim(way * 0.757 * WIDTH, 0);
      press();
      assert.deepEqual([pressed, opening.get()], [1, 3], "just outside it");
      aim(way * 0.761 * WIDTH, 0);
      press();
      assert.deepEqual([pressed, opening.get()], [1, 3 + way], "just inside it");
    }
  });

  it("is as wide as the preset says", async () => {
    const { aim, press, opening } = await mounted({ preset: { ...hardcover, edgeShare: 0.5 } });
    aim(0.51 * WIDTH, 0);
    press();
    assert.equal(opening.get(), 4);
  });

  it("is over the whole arched page when it is as wide as that", async () => {
    for (const edgeShare of [0.6, 1]) {
      for (const way of /** @type {const} */ ([1, -1])) {
        for (const share of [0.05, 0.3, 0.5, 0.7, 0.95]) {
          const { page, aim, press, opening } = await mounted({
            content,
            preset: { ...hardcover, edgeShare },
          });
          let pressed = 0;
          page(way > 0 ? 5 : 4).addEventListener("click", () => (pressed += 1));
          aim(way * (1 - edgeShare * share) * WIDTH, 0);
          press();
          assert.deepEqual([pressed, opening.get()], [0, 3 + way], `${share} of ${edgeShare}`);
        }
      }
    }
  });

  it("is not there on a side with no leaf, and the page has its place", async () => {
    // Open at the front cover, and closed at the back.
    for (const [at, way, number] of /** @type {const} */ ([
      [0, 1, 0],
      [8, -1, 13],
    ])) {
      const { page, aim, press, opening, part, run, settle, tap } = await mounted({ at });
      assert.equal(part(way > 0 ? "book-left-strip" : "book-right-strip").visible, false);
      assert.equal(part(way > 0 ? "book-right-strip" : "book-left-strip").visible, true);
      let pressed = 0;
      page(number).addEventListener("click", () => (pressed += 1));
      aim(-way * EDGE, 0);
      press();
      assert.equal(opening.get(), at);
      // Off the front cover there is a side to turn back from.
      tap(way);
      run(A_LONG_TURN);
      await settle();
      tap(/** @type {1 | -1} */ (-way));
      assert.equal(opening.get(), at);
    }
  });

  it("follows a leaf that was pulled all the way and let go where it lands", async () => {
    for (const [at, way, goal] of /** @type {const} */ ([
      [0, 1, 1],
      [1, -1, 0],
      [7, 1, 8],
      [8, -1, 7],
    ])) {
      const { aim, trigger, run, frame, part, opening } = await mounted({ at });
      aim(way * EDGE, 0);
      trigger("selectstart");
      aim(-way * 1.05 * WIDTH, 0);
      run(3000);
      // Late frames, which leave the leaf no rounding step short of the side.
      frame(40);
      frame(40);
      trigger("selectend");
      frame();
      assert.equal(opening.get(), goal);
      assert.equal(part("book-left-strip").visible, goal > 0, `left at ${goal}`);
      assert.equal(part("book-right-strip").visible, goal < 8, `right at ${goal}`);
    }
  });

  it("is over the guard while a leaf turns, also for a slanted ray to the lower side", async () => {
    // One leaf on the right, and a high pile on the left.
    const { opening, run, hand, trigger } = await mounted({ at: 28, count: 60 });
    opening.set(30);
    run(100);
    // From over the left, at 45 degrees down to a place on the strip.
    const height = 0.004;
    hand.position.set(EDGE - 1 + height, 0, 1);
    hand.rotation.y = -Math.PI / 4;
    hand.updateMatrixWorld(true);
    trigger("selectstart");
    trigger("selectend");
    assert.equal(opening.get(), 31);
  });

  it("takes no press from behind the book", async () => {
    const { hand, trigger, opening } = await mounted();
    hand.position.set(EDGE, 0, -1);
    hand.rotation.x = Math.PI;
    hand.updateMatrixWorld(true);
    trigger("selectstart");
    trigger("selectend");
    assert.equal(opening.get(), 3);
  });

  it("lets go of a still hand when its side runs out of leaves", async () => {
    const { tap, run, root, frame, opening, trigger } = await mounted({ at: 6 });
    tap(1);
    run(200);
    tap(1);
    assert.equal(opening.get(), 8);
    let left = 0;
    root
      .getObjectByName("book-right-strip")
      ?.addEventListener(/** @type {never} */ ("pointerleave"), () => (left += 1));
    frame();
    frame();
    assert.equal(left, 1);
    run(100);
    trigger("selectstart");
    trigger("selectend");
    assert.equal(opening.get(), 8);
  });
});

describe("the mouse", () => {
  it("presses an edge and pulls it, outside a session", async () => {
    const { ctx, canvas, mount, opening, run, events } = await mounted();
    cleanups.unshift(mount(/** @type {Source<Component>} */ (/** @type {unknown} */ (mouse(ctx)))));
    /** @param {string} type @param {number} x Where on the plane of the page. */
    const send = (type, x) => {
      const init = { bubbles: true, clientX: 50 + 100 * x, clientY: 50, button: 0 };
      const target = type === "pointerup" ? window : canvas;
      target.dispatchEvent(new window.MouseEvent(type, init));
      run(20);
    };
    send("pointermove", EDGE);
    send("pointerdown", EDGE);
    send("pointerup", EDGE);
    assert.equal(opening.get(), 4);
    run(A_LONG_TURN);
    send("pointerdown", EDGE);
    send("pointermove", over(0.8));
    run(400);
    send("pointerup", over(0.8));
    run(A_LONG_TURN);
    assert.deepEqual(events, ["start 3", "end 4", "start 4", "end 5"]);
  });
});

describe("a book that is taken down", () => {
  it("no longer hears a hand that still presses", async () => {
    const { pull, trigger, unmount, opening, run } = await mounted();
    pull(1, 0.7);
    unmount();
    trigger("selectend");
    run(100);
    assert.equal(opening.get(), 3);
  });
});
