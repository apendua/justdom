import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Signal } from "justdom-signal";
import { leavesOf } from "./pages.js";
import { Turning } from "./turning.js";

/** @import { PageKey } from "./pages.js"; */

const FRAME = 1000 / 90;

/**
 * A book of `count` leaves whose pages are single sided, so that leaf `i`
 * carries page `i`, or double sided. The test moves its clock.
 *
 * @param {number} count
 * @param {{ opening?: number, sides?: "single" | "double", missing?: PageKey[], load?: boolean }} [options]
 *   With `load`, the default, an element has loaded as soon as it is mounted.
 */
function bookOf(count, { opening: at = 0, sides = "single", missing = [], load = true } = {}) {
  const pagesIn = (/** @type {number} */ leaves) => (leaves - 2) * (sides === "double" ? 2 : 1);
  /** @type {Map<PageKey, HTMLElement>} */
  const pages = new Map();
  const add = (/** @type {PageKey} */ page) => {
    const element = document.createElement("p");
    pages.set(page, element);
    return element;
  };
  const fill = (/** @type {number} */ leaves) => {
    for (let page = 1; page <= pagesIn(leaves); page += 1) {
      if (!pages.has(page) && !missing.includes(page)) add(page);
    }
  };
  for (const cover of /** @type {const} */ (["cover", "back-cover"])) {
    if (!missing.includes(cover)) add(cover);
  }
  fill(count);

  const opening = Signal.of(at);
  /** @type {string[]} */
  const events = [];
  /** @type {number[]} */
  const asked = [];
  /** What the test does when it is asked for a page. */
  const answer = { page: (/** @type {number} */ _page) => {} };
  let leaves = leavesOf(pagesIn(count), sides);
  const book = new Turning({
    leaves,
    pages: new Map(pages),
    opening,
    turnTime: 1,
    onStart: (from) => events.push(`start ${from}`),
    onEnd: (to) => events.push(`end ${to}`),
    onNeeded: (page) => {
      asked.push(page);
      answer.page(page);
    },
  });
  const loadAll = () => {
    for (let before = -1; before !== book.faces.peek().length;) {
      before = book.faces.peek().length;
      for (const { element } of book.faces.peek()) book.load(element);
    }
  };
  if (load) loadAll();
  let now = 5000;
  book.tick(now);

  const self = {
    book,
    opening,
    events,
    answer,
    pages,
    loadAll,
    /** The pages asked for since the last call. */
    asked: () => asked.splice(0),
    /** The mounted pages, in the order they are wanted. */
    mounted: () => book.faces.peek().map(({ page }) => page),
    /** Let `ms` pass, in frames of `frame`. */
    wait(/** @type {number} */ ms, frame = FRAME) {
      const end = now + ms;
      while (now < end - 1e-6) {
        now = Math.min(end, now + frame);
        book.tick(now);
      }
    },
    /** Tick once, so that a run asked for has started. */
    begin() {
      book.tick(now);
    },
    /** Run until the book rests. */
    finish() {
      for (let i = 0; book.phase !== "rest"; i += 1) {
        assert.ok(i < 1000, "the book never comes to rest");
        self.wait(FRAME);
      }
    },
    /** Write to `opening` as an app does. */
    write(/** @type {number} */ to) {
      opening.set(to);
      book.open(opening.peek());
    },
    tap(/** @type {1 | -1} */ way, hand = "tapping") {
      const from = way > 0 ? 0.05 : 0.95;
      book.press(hand, way, from);
      book.release(hand);
    },
    /** Pull a leaf to `at` and keep it there until it has caught up. */
    pull(/** @type {1 | -1} */ way, /** @type {number} */ at, hand = "pulling") {
      book.press(hand, way, way > 0 ? 0 : 1);
      book.move(hand, at);
      self.wait(3000);
    },
    /** Change the count of leaves. The pages added get elements. */
    resize(/** @type {number} */ next) {
      for (const page of [...pages.keys()]) {
        if (typeof page === "number" && page > pagesIn(next)) pages.delete(page);
      }
      fill(next);
      self.update(next);
    },
    update(next = leaves.length) {
      leaves = leavesOf(pagesIn(next), sides);
      book.update(leaves, new Map(pages));
    },
    is(/** @type {string} */ phase, /** @type {number} */ turned, /** @type {number} */ goal) {
      assert.equal(book.phase, phase);
      assert.ok(Math.abs(book.turned - turned) < 1e-6, `turned is ${book.turned}, not ${turned}`);
      assert.equal(book.goal, goal);
      assert.equal(opening.peek(), goal);
    },
  };
  return self;
}

describe("writing the opening", () => {
  it("runs to it from rest", () => {
    const t = bookOf(10, { opening: 2 });
    t.write(3);
    t.is("running", 2, 3);
    t.begin();
    t.wait(500);
    t.is("running", 2.5, 3);
    t.wait(500);
    t.is("rest", 3, 3);
    assert.deepEqual(t.events, ["start 2", "end 3"]);
  });

  it("runs to a new goal from where the leaves are", () => {
    const t = bookOf(10, { opening: 2 });
    t.write(3);
    t.begin();
    t.wait(500);
    t.write(1);
    t.is("running", 2.5, 1);
    t.begin();
    // One and a half leaves take the square root of that.
    t.wait(1000 * Math.sqrt(1.5) - 1);
    assert.equal(t.book.phase, "running");
    t.wait(2);
    t.is("rest", 1, 1);
    assert.deepEqual(t.events, ["start 2", "end 1"]);
  });

  it("ends a hold, then runs", () => {
    const t = bookOf(10, { opening: 2 });
    t.pull(1, 0.6);
    t.write(5);
    t.is("running", 2.6, 5);
    t.book.move("pulling", 0.1);
    t.book.release("pulling");
    t.is("running", 2.6, 5);
    t.finish();
    t.is("rest", 5, 5);
    assert.deepEqual(t.events, ["start 2", "end 5"]);
  });

  it("is corrected when it is no opening of the book", () => {
    const t = bookOf(4, { opening: 2 });
    for (const [written, goal] of [
      [99, 4],
      [-1, 0],
      [Infinity, 4],
      [2.2, 2],
      [-0.2, 0],
      [NaN, 0],
    ]) {
      t.write(written);
      assert.ok(Object.is(t.opening.peek(), goal), `${written} became ${t.opening.peek()}`);
      t.finish();
      t.is("rest", goal, goal);
    }
  });

  it("is corrected at the start", () => {
    bookOf(4, { opening: 9 }).is("rest", 4, 4);
    bookOf(4, { opening: NaN }).is("rest", 0, 0);
  });

  it("leaves the book as it is when it is corrected to the goal", () => {
    const t = bookOf(4, { opening: 4 });
    t.write(9);
    t.is("rest", 4, 4);
    assert.deepEqual(t.events, []);
    t.write(3);
    t.begin();
    t.wait(500);
    t.write(3.1);
    t.is("running", 3.5, 3);
    t.wait(500);
    t.is("rest", 3, 3);
  });

  it("ends a hold also when it is corrected to the goal", () => {
    const t = bookOf(4, { opening: 4 });
    t.pull(-1, 0.4);
    t.write(9);
    t.is("running", 3.4, 4);
  });

  it("does not take the state's own write for an app's", () => {
    const t = bookOf(10, { opening: 2 });
    t.pull(1, 0.4);
    t.book.open(t.opening.peek());
    t.is("held", 2.4, 2);
  });
});

describe("a press let go in place", () => {
  it("turns one leaf that way from rest", () => {
    for (const way of /** @type {const} */ ([1, -1])) {
      const t = bookOf(10, { opening: 4 });
      t.tap(way);
      t.is("running", 4, 4 + way);
      t.finish();
      t.is("rest", 4 + way, 4 + way);
      assert.deepEqual(t.events, ["start 4", `end ${4 + way}`]);
    }
  });

  it("adds a leaf to a run, forward or back", () => {
    const t = bookOf(10, { opening: 4 });
    t.tap(1);
    t.tap(1);
    t.tap(1);
    t.is("running", 4, 7);
    t.begin();
    t.wait(300);
    const { turned } = t.book;
    t.tap(-1);
    t.is("running", turned, 6);
    t.finish();
    assert.deepEqual(t.events, ["start 4", "end 6"]);
  });

  it("is ignored while the other hand holds a leaf", () => {
    const t = bookOf(10, { opening: 4 });
    t.pull(1, 0.4);
    t.tap(1);
    t.tap(-1);
    t.is("held", 4.4, 4);
  });

  it("may move a little, or not be known to move at all", () => {
    const t = bookOf(10, { opening: 4 });
    t.book.press("hand", 1, 0.1);
    t.book.move("hand", 0.15);
    t.book.release("hand");
    t.is("running", 4, 5);
    t.book.press("hand", 1, null);
    t.book.move("hand", null);
    t.book.release("hand");
    t.is("running", 4, 6);
  });

  it("does nothing on a side with no leaf left", () => {
    const t = bookOf(4);
    t.tap(-1);
    t.is("rest", 0, 0);
    t.tap(1);
    t.tap(1);
    t.tap(1);
    t.tap(1);
    t.tap(1);
    t.is("running", 0, 4);
    assert.equal(t.book.canTurn(1), false);
    assert.equal(t.book.canTurn(-1), true);
  });

  it("does nothing when its side ran out of leaves before it was let go", () => {
    const t = bookOf(4, { opening: 3 });
    t.book.press("a", 1, 0.05);
    t.tap(1, "b");
    t.book.release("a");
    t.is("running", 3, 4);
  });

  it("does nothing when its side had no leaf as it was pressed", () => {
    const t = bookOf(4, { opening: 4 });
    t.book.press("a", 1, 0.05);
    t.write(3);
    t.finish();
    t.book.release("a");
    t.is("rest", 3, 3);
  });

  it("does nothing without a press", () => {
    const t = bookOf(4, { opening: 2 });
    t.book.move("hand", 0.7);
    t.book.release("hand");
    t.is("rest", 2, 2);
  });
});

describe("a pull", () => {
  it("holds the leaf on its side from rest, once past the threshold", () => {
    for (const [way, from, near, far, turned] of /** @type {const} */ ([
      [1, 0.1, 0.15, 0.3, 4.3],
      [-1, 0.9, 0.85, 0.7, 3.7],
    ])) {
      const t = bookOf(10, { opening: 4 });
      t.book.press("hand", way, from);
      t.book.move("hand", near);
      t.wait(100);
      t.is("rest", 4, 4);
      assert.deepEqual(t.events, []);
      t.book.move("hand", far);
      t.wait(3000);
      t.is("held", turned, 4);
      assert.deepEqual(t.events, ["start 4"]);
    }
  });

  it("is measured from where the hand is first known to be", () => {
    const t = bookOf(10, { opening: 4 });
    t.book.press("hand", 1, null);
    t.book.move("hand", 0.3);
    t.is("rest", 4, 4);
    t.book.move("hand", 0.4);
    t.is("held", 4, 4);
  });

  it("closes the distance to the hand by a half every 18 ms at any frame rate", () => {
    for (const rate of [60, 120]) {
      const t = bookOf(10, { opening: 4 });
      t.book.press("hand", 1, 0);
      t.book.move("hand", 0.8);
      t.wait(18, 1000 / rate);
      t.is("held", 4.4, 4);
      t.wait(36, 1000 / rate);
      t.is("held", 4.7, 4);
    }
  });

  it("leaves the leaf where it is while the hand is not known", () => {
    const t = bookOf(10, { opening: 4 });
    t.pull(1, 0.4);
    t.book.move("pulling", null);
    t.wait(500);
    t.is("held", 4.4, 4);
    t.book.move("pulling", 0.6);
    t.wait(3000);
    t.is("held", 4.6, 4);
  });

  it("never takes the leaf past either side", () => {
    const t = bookOf(10, { opening: 4 });
    t.pull(1, 1.4);
    t.is("held", 5, 4);
    t.book.move("pulling", -0.4);
    t.wait(3000);
    t.is("held", 4, 4);
  });

  it("takes the leaf in the air when at most one is left to run", () => {
    for (const way of /** @type {const} */ ([1, -1])) {
      const t = bookOf(10, { opening: 4 });
      t.write(7);
      t.begin();
      while (t.book.turned < 6.2) t.wait(FRAME);
      t.pull(way, 0.5);
      t.is("held", 6.5, 7);
      assert.deepEqual(t.events, ["start 4"]);
    }
  });

  it("takes the leaf in the air on the way back too", () => {
    const t = bookOf(10, { opening: 4 });
    t.write(3);
    t.begin();
    t.wait(300);
    t.pull(1, 0.2);
    t.is("held", 3.2, 3);
  });

  it("takes the leaf of a run of one that no frame has moved yet", () => {
    for (const way of /** @type {const} */ ([1, -1])) {
      const t = bookOf(10, { opening: 4 });
      t.tap(way);
      t.pull(way, 0.5);
      t.is("held", way > 0 ? 4.5 : 3.5, 4 + way);
    }
  });

  it("takes the leaf that a run has just put down", () => {
    const t = bookOf(10, { opening: 1 });
    t.tap(-1);
    t.begin();
    t.wait(990);
    // The last frames of a run can round to its goal.
    t.book.turned = 0;
    t.pull(1, 0.5);
    t.is("held", 0.5, 0);
  });

  it("is ignored with more left to run, for the rest of its life", () => {
    const t = bookOf(10, { opening: 4 });
    t.write(7);
    t.begin();
    t.wait(100);
    const { turned } = t.book;
    t.book.press("hand", 1, 0);
    t.book.move("hand", 0.5);
    t.is("running", turned, 7);
    while (t.book.turned < 6.5) t.wait(FRAME);
    t.book.move("hand", 0.7);
    assert.equal(t.book.phase, "running");
    t.book.release("hand");
    assert.equal(t.book.goal, 7);
    t.finish();
    t.is("rest", 7, 7);
  });

  it("is ignored while the other hand holds a leaf", () => {
    const t = bookOf(10, { opening: 4 });
    t.pull(1, 0.4);
    t.pull(-1, 0.2, "other");
    t.is("held", 4.4, 4);
    t.book.release("other");
    t.is("held", 4.4, 4);
  });

  it("does nothing on a side with no leaf left", () => {
    const t = bookOf(4, { opening: 4 });
    t.pull(1, 0.5);
    t.is("rest", 4, 4);
    t.write(3);
    t.finish();
    t.tap(1);
    t.begin();
    t.wait(300);
    const { turned } = t.book;
    t.book.press("hand", 1, 0);
    t.book.move("hand", 0.5);
    t.is("running", turned, 4);
  });
});

describe("a pull on a side that ran out of leaves", () => {
  it("does nothing", () => {
    const t = bookOf(4, { opening: 3 });
    t.book.press("a", 1, 0);
    t.tap(1, "b");
    t.finish();
    t.book.move("a", 0.5);
    t.is("rest", 4, 4);
  });
});

describe("letting go of a held leaf", () => {
  /** @type {[1 | -1, number, number][]} */
  const cases = [
    [1, 0.6, 5],
    [1, 0.4, 4],
    [1, 0.5, 5],
    [-1, 0.4, 3],
    [-1, 0.6, 4],
    [-1, 0.5, 3],
  ];
  for (const [way, at, goal] of cases) {
    it(`goes to ${goal} from 4 when pulled ${way > 0 ? "forward" : "back"} to ${at}`, () => {
      const t = bookOf(10, { opening: 4 });
      t.pull(way, at);
      const turned = (way > 0 ? 4 : 3) + at;
      // Exactly half, however close the leaf had come.
      if (at === 0.5) t.book.turned = turned;
      t.book.release("pulling");
      t.is("running", turned, goal);
      t.finish();
      t.is("rest", goal, goal);
      assert.deepEqual(t.events, ["start 4", `end ${goal}`]);
    });
  }

  it("ends the turn at once when the leaf never left its side", () => {
    const t = bookOf(10, { opening: 4 });
    t.book.press("hand", 1, 0);
    t.book.move("hand", 0.3);
    t.book.release("hand");
    t.is("rest", 4, 4);
    assert.deepEqual(t.events, ["start 4", "end 4"]);
  });
});

describe("a lost press", () => {
  it("turns nothing at rest", () => {
    const t = bookOf(10, { opening: 4 });
    t.book.press("hand", 1, 0);
    t.book.lose("hand");
    t.book.release("hand");
    t.is("rest", 4, 4);
  });

  it("changes nothing in a run", () => {
    const t = bookOf(10, { opening: 4 });
    t.write(5);
    t.begin();
    t.wait(500);
    t.book.press("hand", 1, 0);
    t.book.lose("hand");
    t.is("running", 4.5, 5);
    t.wait(500);
    t.is("rest", 5, 5);
  });

  it("lets go of the leaf it holds", () => {
    const t = bookOf(10, { opening: 4 });
    t.pull(1, 0.7);
    t.book.lose("pulling");
    t.is("running", 4.7, 5);
  });

  it("is what a second press of the same hand makes of the first", () => {
    const t = bookOf(10, { opening: 4 });
    t.pull(1, 0.7);
    t.book.press("pulling", 1, 0);
    t.is("running", 4.7, 5);
    t.book.release("pulling");
    t.is("running", 4.7, 6);
  });
});

describe("the end of a session", () => {
  it("does nothing at rest, but a press is gone", () => {
    const t = bookOf(10, { opening: 4 });
    t.book.press("hand", 1, 0);
    t.book.endSession();
    t.book.release("hand");
    t.is("rest", 4, 4);
    assert.deepEqual(t.events, []);
  });

  it("puts a run at its goal", () => {
    const t = bookOf(10, { opening: 4 });
    t.write(8);
    t.begin();
    t.wait(300);
    t.book.endSession();
    t.is("rest", 8, 8);
    assert.deepEqual(t.events, ["start 4", "end 8"]);
  });

  it("lets go of a held leaf and puts it down", () => {
    const t = bookOf(10, { opening: 4 });
    t.pull(1, 0.7);
    t.book.endSession();
    t.is("rest", 5, 5);
    assert.deepEqual(t.events, ["start 4", "end 5"]);
  });
});

describe("removing leaves", () => {
  it("cuts a book at rest, and turns nothing", () => {
    const t = bookOf(10, { opening: 8 });
    t.resize(9);
    t.is("rest", 8, 8);
    t.resize(5);
    t.is("rest", 5, 5);
    assert.deepEqual(t.events, []);
  });

  it("runs afresh to the goal it cut, from where the leaves are", () => {
    const t = bookOf(20, { opening: 4 });
    t.write(12);
    t.begin();
    while (t.book.turned < 7) t.wait(FRAME);
    const { turned } = t.book;
    t.resize(9);
    t.is("running", turned, 9);
    t.begin();
    t.wait(1000 * Math.sqrt(9 - turned) - 1);
    assert.equal(t.book.phase, "running");
    t.wait(2);
    t.is("rest", 9, 9);
    assert.deepEqual(t.events, ["start 4", "end 9"]);
  });

  it("rests when it cuts a run to where the leaves are", () => {
    const t = bookOf(20, { opening: 4 });
    t.write(12);
    t.begin();
    while (t.book.turned < 7) t.wait(FRAME);
    t.resize(6);
    t.is("rest", 6, 6);
    assert.deepEqual(t.events, ["start 4", "end 6"]);
  });

  it("does not touch a run whose goal stays", () => {
    const t = bookOf(20, { opening: 4 });
    const same = bookOf(20, { opening: 4 });
    for (const each of [t, same]) {
      each.write(6);
      each.begin();
      each.wait(300);
    }
    t.resize(9);
    t.wait(200);
    same.wait(200);
    t.is("running", same.book.turned, 6);
  });

  it("keeps a run back over removed leaves at the end of the book", () => {
    const t = bookOf(20, { opening: 15 });
    t.write(3);
    t.begin();
    t.wait(300);
    t.resize(8);
    t.is("running", 8, 3);
    t.wait(100);
    t.is("running", 8, 3);
    t.finish();
    t.is("rest", 3, 3);
    assert.deepEqual(t.events, ["start 15", "end 3"]);
  });

  it("ends the hold of a leaf that is gone", () => {
    const t = bookOf(10, { opening: 8 });
    t.pull(1, 0.4);
    t.resize(6);
    t.is("rest", 6, 6);
    assert.deepEqual(t.events, ["start 8", "end 6"]);
    t.book.release("pulling");
    t.is("rest", 6, 6);
  });

  it("ends the hold of a leaf whose number is the new count", () => {
    const t = bookOf(10, { opening: 8 });
    t.pull(1, 0.4);
    t.resize(8);
    t.is("rest", 8, 8);
    assert.deepEqual(t.events, ["start 8", "end 8"]);
  });

  it("does not move a held leaf that stays", () => {
    const t = bookOf(10, { opening: 4 });
    t.pull(1, 0.4);
    t.resize(5);
    t.is("held", 4.4, 4);
  });
});

describe("adding leaves", () => {
  it("moves nothing at rest", () => {
    const t = bookOf(10, { opening: 4 });
    t.resize(14);
    t.is("rest", 4, 4);
  });

  it("keeps a book that is closed at the back closed", () => {
    const t = bookOf(10, { opening: 10 });
    t.resize(14);
    t.is("rest", 14, 14);
    assert.deepEqual(t.events, []);
  });

  it("does not touch a run to another goal", () => {
    const t = bookOf(10, { opening: 4 });
    t.write(5);
    t.begin();
    t.wait(500);
    t.resize(14);
    t.is("running", 4.5, 5);
    t.wait(500);
    t.is("rest", 5, 5);
  });

  it("moves the goal of a run to the back, and no leaf", () => {
    const t = bookOf(10, { opening: 4 });
    t.write(10);
    t.begin();
    t.wait(500);
    const { turned } = t.book;
    assert.ok(turned < 9);
    t.resize(14);
    t.is("running", turned, 14);
    t.finish();
    t.is("rest", 14, 14);
    assert.deepEqual(t.events, ["start 4", "end 14"]);
  });

  it("keeps the back cover in the air, and its time", () => {
    const t = bookOf(10, { opening: 9 });
    t.write(10);
    t.begin();
    t.wait(500);
    t.is("running", 9.5, 10);
    t.resize(14);
    t.is("running", 13.5, 14);
    t.wait(250);
    t.is("running", 13.875, 14);
    t.wait(250);
    t.is("rest", 14, 14);
  });

  it("does not move a back cover that is about to fall shut", () => {
    const t = bookOf(10, { opening: 9 });
    t.tap(1);
    t.resize(14);
    t.is("running", 9, 14);
  });

  it("does not move a back cover that lies flat as the leaf before it falls back", () => {
    const t = bookOf(10, { opening: 9 });
    t.tap(-1);
    t.resize(14);
    t.is("running", 9, 8);
    t.finish();
    t.is("rest", 8, 8);
  });

  it("keeps a back cover on top that is about to fall open", () => {
    const t = bookOf(20, { opening: 15 });
    t.write(3);
    t.begin();
    t.wait(300);
    t.resize(8);
    t.is("running", 8, 3);
    t.resize(20);
    t.is("running", 20, 3);
    t.begin();
    t.is("running", 20, 3);
    let { turned } = t.book;
    while (t.book.phase !== "rest") {
      t.wait(FRAME);
      assert.ok(t.book.turned <= turned && turned - t.book.turned < 0.5);
      ({ turned } = t.book);
    }
    t.is("rest", 3, 3);
  });

  it("keeps the back cover in the air as it falls open, and runs afresh", () => {
    const t = bookOf(10, { opening: 10 });
    t.write(9);
    t.begin();
    t.wait(500);
    t.is("running", 9.5, 9);
    t.resize(14);
    t.is("running", 13.5, 9);
    t.begin();
    t.wait(1000 * Math.sqrt(4.5) - 1);
    assert.equal(t.book.phase, "running");
    t.wait(2);
    t.is("rest", 9, 9);
    assert.deepEqual(t.events, ["start 10", "end 9"]);
  });

  it("does not move a held leaf", () => {
    const t = bookOf(10, { opening: 4 });
    t.pull(1, 0.4);
    t.resize(14);
    t.is("held", 4.4, 4);
  });

  it("keeps hold of the back cover, whichever side it came from", () => {
    for (const [way, opening, goal] of /** @type {const} */ ([
      [1, 9, 13],
      [-1, 10, 14],
    ])) {
      const t = bookOf(10, { opening });
      t.pull(way, 0.4);
      t.resize(14);
      t.is("held", 13.4, goal);
      t.book.move("pulling", 0.6);
      t.wait(3000);
      t.is("held", 13.6, goal);
      t.book.release("pulling");
      t.finish();
      t.is("rest", 14, 14);
    }
  });
});

describe("a run", () => {
  const timeOf = (/** @type {number} */ leaves) => Math.min(3, Math.sqrt(leaves)) * 1000;

  it("takes the square root of its leaves, and at most three turns", () => {
    for (const rate of [60, 120]) {
      for (const leaves of [1, 4, 9, 16]) {
        const t = bookOf(20);
        t.write(leaves);
        t.begin();
        t.wait(timeOf(leaves) - 1, 1000 / rate);
        assert.equal(t.book.phase, "running");
        t.wait(2, 1000 / rate);
        t.is("rest", leaves, leaves);
      }
    }
  });

  it("takes at least 0.35 of a turn", () => {
    const t = bookOf(10, { opening: 4 });
    t.pull(1, 0.98);
    t.book.release("pulling");
    t.begin();
    t.wait(349);
    assert.equal(t.book.phase, "running");
    t.wait(2);
    t.is("rest", 5, 5);
  });

  it("is where the clock says, however late the frame", () => {
    const smooth = bookOf(10, { opening: 4 });
    const late = bookOf(10, { opening: 4 });
    for (const t of [smooth, late]) {
      t.write(5);
      t.begin();
    }
    smooth.wait(700, 1000 / 120);
    late.wait(700, 700);
    late.is("running", smooth.book.turned, 5);
    late.wait(5000, 5000);
    late.is("rest", 5, 5);
  });

  it("starts with the first frame after it was asked for", () => {
    const t = bookOf(10, { opening: 4 });
    t.write(5);
    t.wait(5000, 5000);
    t.is("running", 4, 5);
  });
});

describe("the mounted faces at rest", () => {
  it("are the open spread first, and its neighbours once it has loaded", () => {
    const t = bookOf(10, { opening: 4, sides: "double", load: false });
    assert.deepEqual(t.mounted(), [6, 7]);
    t.book.load(/** @type {HTMLElement} */ (t.pages.get(6)));
    assert.deepEqual(t.mounted(), [6, 7]);
    t.book.load(/** @type {HTMLElement} */ (t.pages.get(7)));
    assert.deepEqual(t.mounted(), [6, 7, 8, 9, 4, 5]);
  });

  it("start with the neighbour in the direction of the last turn", () => {
    const t = bookOf(10, { opening: 4, sides: "double" });
    t.tap(-1);
    t.finish();
    t.loadAll();
    assert.deepEqual(t.mounted(), [4, 5, 2, 3, 6, 7]);
  });

  it("start with the same neighbour after a pull that fell back", () => {
    for (const way of /** @type {const} */ ([1, -1])) {
      const t = bookOf(10, { opening: 4, sides: "double" });
      t.tap(way);
      t.finish();
      t.loadAll();
      const before = t.mounted();
      t.pull(way, way > 0 ? 0.3 : 0.7);
      t.book.release("pulling");
      t.finish();
      assert.deepEqual(t.mounted(), before);
    }
  });

  it("start with the way of a pull that took its leaf all the way", () => {
    const t = bookOf(10, { opening: 4, sides: "double" });
    t.pull(-1, 0);
    // The leaf only ever comes closer to the hand.
    t.book.turned = 3;
    t.book.release("pulling");
    t.is("rest", 3, 3);
    t.loadAll();
    assert.deepEqual(t.mounted(), [4, 5, 2, 3, 6, 7]);
  });

  it("are the cover, and the first spread behind it", () => {
    assert.deepEqual(bookOf(10, { sides: "double" }).mounted(), ["cover", 1]);
  });

  it("do not wait for a page that is not there", () => {
    const t = bookOf(10, { opening: 4, sides: "double", missing: [7], load: false });
    assert.deepEqual(t.mounted(), [6]);
    t.book.load(/** @type {HTMLElement} */ (t.pages.get(6)));
    assert.deepEqual(t.mounted(), [6, 8, 9, 4, 5]);
    const none = bookOf(10, { opening: 4, sides: "double", missing: [6, 7], load: false });
    assert.deepEqual(none.mounted(), [8, 9, 4, 5]);
  });

  it("wait for a page that is there and empty", () => {
    const t = bookOf(10, { opening: 4, sides: "double", load: false });
    const empty = /** @type {HTMLElement} */ (t.pages.get(7));
    assert.equal(empty.childNodes.length, 0);
    t.book.load(/** @type {HTMLElement} */ (t.pages.get(6)));
    assert.equal(t.mounted().length, 2);
    t.book.load(empty);
    assert.equal(t.mounted().length, 6);
  });

  it("take in a page that arrives, and keep the neighbours they have", () => {
    const t = bookOf(10, { opening: 4, sides: "double", missing: [7, 9] });
    t.pages.set(7, document.createElement("p"));
    t.pages.set(9, document.createElement("p"));
    t.update();
    assert.deepEqual(t.mounted(), [6, 7, 8, 4, 5]);
    t.loadAll();
    assert.deepEqual(t.mounted(), [6, 7, 8, 9, 4, 5]);
  });

  it("wait again for a page that was unmounted since it loaded", () => {
    const t = bookOf(20, { opening: 4, sides: "double" });
    t.write(12);
    t.finish();
    t.loadAll();
    t.write(4);
    t.finish();
    assert.deepEqual(t.mounted(), [6, 7]);
  });

  it("ignore the loading of an element that is not mounted", () => {
    const t = bookOf(10, { opening: 4, sides: "double", load: false });
    const element = /** @type {HTMLElement} */ (t.pages.get(1));
    t.book.load(element);
    t.write(1);
    t.finish();
    t.book.load(/** @type {HTMLElement} */ (t.pages.get("cover")));
    assert.deepEqual(t.mounted(), [1]);
  });

  it("are the same objects while nothing about them changes", () => {
    const t = bookOf(10, { opening: 4, sides: "double" });
    const before = t.book.faces.peek();
    t.update();
    assert.equal(t.book.faces.peek(), before);
    t.tap(1);
    t.finish();
    const [six] = before;
    assert.ok(t.book.faces.peek().includes(six));
  });

  it("follow the back cover to its new number", () => {
    const t = bookOf(10, { opening: 10, sides: "double" });
    t.resize(14);
    const [cover] = t.book.faces.peek();
    assert.equal(cover.page, "back-cover");
    assert.equal(cover.leaf, 13);
  });
});

describe("pages with other numbers", () => {
  /** Give the element of one page the number of another. */
  const renumber = (
    /** @type {ReturnType<typeof bookOf>} */ t,
    /** @type {number} */ from,
    /** @type {number} */ to,
  ) => {
    const element = /** @type {HTMLElement} */ (t.pages.get(from));
    t.pages.delete(from);
    t.pages.set(to, element);
    t.update();
    return element;
  };

  it("stay loaded on the same side of another leaf", () => {
    const t = bookOf(10, { opening: 4, sides: "double" });
    /** @type {number[]} */
    const lengths = [];
    t.book.faces.subscribe({ next: () => lengths.push(t.book.faces.peek().length) });
    lengths.length = 0;
    const element = renumber(t, 7, 9);
    assert.deepEqual(t.mounted(), [6, 8, 9, 4, 5]);
    assert.equal(t.book.faces.peek()[2].element, element);
    assert.deepEqual(lengths, [5], "it never left the list");
  });

  it("leave the list before they are back on the other side", () => {
    const t = bookOf(10, { opening: 4, sides: "double" });
    /** @type {HTMLElement[][]} */
    const lists = [];
    t.book.faces.subscribe({
      next: () => lists.push(t.book.faces.peek().map(({ element }) => element)),
    });
    lists.length = 0;
    const element = renumber(t, 8, 7);
    // Page 9, a neighbour, is mounted and stays. Page 3 would be new.
    assert.deepEqual(t.mounted(), [6, 7, 9, 4, 5]);
    assert.deepEqual(
      lists.map((elements) => elements.includes(element)),
      [false, true],
    );
  });

  it("have their neighbours wait when the open page changes side", () => {
    const t = bookOf(10, { opening: 4, sides: "double", missing: [9] });
    renumber(t, 6, 7);
    t.pages.set(9, document.createElement("p"));
    t.update();
    assert.deepEqual(t.mounted(), [7, 8, 4, 5]);
    t.loadAll();
    assert.deepEqual(t.mounted(), [7, 8, 9, 4, 5]);
  });

  it("leave the list when a page becomes a cover", () => {
    const t = bookOf(10, { opening: 1, sides: "double" });
    let least = Infinity;
    t.book.faces.subscribe({ next: () => (least = Math.min(least, t.book.faces.peek().length)) });
    const element = /** @type {HTMLElement} */ (t.pages.get(1));
    t.pages.delete(1);
    t.pages.set("cover", element);
    t.update();
    assert.deepEqual(t.mounted(), [2, 3, "cover"]);
    assert.equal(least, 2);
  });
});

describe("a missing page", () => {
  const all = Array.from({ length: 40 }, (_, i) => i + 1);

  it("is asked for once, the open spread's before the neighbours'", () => {
    const t = bookOf(12, { opening: 4, sides: "double", missing: all });
    assert.deepEqual(t.asked(), [6, 7, 8, 9, 4, 5]);
    t.update();
    t.wait(200);
    assert.deepEqual(t.asked(), []);
  });

  it("is asked for first on the way of the last turn", () => {
    const t = bookOf(12, { opening: 6, sides: "double", missing: all });
    t.asked();
    t.write(4);
    assert.deepEqual(t.asked(), [6, 7], "the goal's, as the run starts");
    t.finish();
    assert.deepEqual(t.asked(), [4, 5], "not 8 and 9, which stayed wanted");
  });

  it("is not asked for when a long jump passes it", () => {
    const t = bookOf(20, { opening: 2, sides: "double", missing: all });
    t.asked();
    t.write(12);
    t.finish();
    assert.deepEqual(t.asked(), [22, 23, 24, 25, 20, 21]);
  });

  it("is asked for again once it was not wanted for a time", () => {
    const t = bookOf(20, { opening: 2, sides: "double", missing: all });
    t.asked();
    t.write(12);
    t.finish();
    t.asked();
    t.write(2);
    assert.deepEqual(t.asked(), [2, 3]);
    t.finish();
    assert.deepEqual(t.asked(), [1, 4, 5]);
  });

  it("is not asked for again when it comes, and is when it is taken out", () => {
    const t = bookOf(12, { opening: 4, sides: "double", missing: [7] });
    assert.deepEqual(t.asked(), [7]);
    t.pages.set(7, document.createElement("p"));
    t.update();
    assert.deepEqual(t.asked(), []);
    t.pages.delete(7);
    t.update();
    assert.deepEqual(t.asked(), [7]);
  });

  it("is asked for again when it comes and goes in one run", () => {
    const t = bookOf(20, { opening: 2, sides: "double", missing: [22] });
    t.write(12);
    t.begin();
    t.pages.set(22, document.createElement("p"));
    t.update();
    t.pages.delete(22);
    t.update();
    assert.deepEqual(t.asked(), [22, 22]);
  });

  it("is asked for beside a held leaf that a long jump left blank", () => {
    const t = bookOf(12, { opening: 4, sides: "double", missing: all });
    t.asked();
    t.write(7);
    assert.deepEqual(t.asked(), [12, 13]);
    t.begin();
    while (t.book.turned < 6.2) t.wait(FRAME);
    t.pull(1, 0.5);
    assert.deepEqual(t.asked(), [10, 11]);
  });

  it("is asked for when a run is ended with the session", () => {
    const t = bookOf(20, { opening: 2, sides: "double", missing: all });
    t.asked();
    t.write(12);
    t.book.endSession();
    assert.deepEqual(t.asked(), [22, 23, 24, 25, 20, 21]);
  });

  it("is asked for when the book grows to have it, and again after a cut", () => {
    const t = bookOf(5, { opening: 3, sides: "double", missing: all });
    assert.deepEqual(t.asked(), [4, 5, 6, 2, 3]);
    t.update(6);
    assert.deepEqual(t.asked(), [7]);
    t.write(4);
    t.begin();
    t.update(5);
    t.update(6);
    assert.deepEqual(t.asked(), [7], "in a run too");
  });

  it("is not a cover, nor a side with no page", () => {
    const t = bookOf(3, { opening: 1, missing: ["cover", "back-cover"] });
    t.write(3);
    t.finish();
    assert.deepEqual(t.asked(), []);
  });

  it("may turn the book when it is asked for", () => {
    const t = bookOf(20, { opening: 2, sides: "double", missing: all });
    t.asked();
    t.answer.page = (page) => {
      if (page === 22) t.write(5);
    };
    t.write(12);
    // Page 23 is of no use any more.
    assert.deepEqual(t.asked(), [22, 8, 9]);
    t.finish();
    t.is("rest", 5, 5);
    assert.deepEqual(t.asked(), [10, 11, 6, 7]);
  });
});

describe("the mounted faces during a turn", () => {
  const sorted = (/** @type {PageKey[]} */ pages) => pages.map(Number).sort((a, b) => a - b);

  it("are those that were there, for one turn", () => {
    const t = bookOf(10, { opening: 4, sides: "double" });
    const before = sorted(t.mounted());
    t.tap(1);
    assert.deepEqual(sorted(t.mounted()), before);
    t.begin();
    t.wait(500);
    assert.deepEqual(sorted(t.mounted()), before);
    t.finish();
    assert.deepEqual(t.mounted(), [8, 9, 10, 11, 6, 7]);
  });

  it("add both sides of a leaf that is pulled before the neighbours have loaded", () => {
    const t = bookOf(10, { opening: 4, sides: "double", load: false });
    assert.deepEqual(t.mounted(), [6, 7]);
    t.pull(1, 0.4);
    assert.deepEqual(sorted(t.mounted()), [6, 7, 8, 9]);
    const back = bookOf(10, { opening: 4, sides: "double", load: false });
    back.pull(-1, 0.6);
    assert.deepEqual(sorted(back.mounted()), [4, 5, 6, 7]);
  });

  it("add the spread a caught leaf leaves, which a long jump passed blank", () => {
    const t = bookOf(10, { opening: 4, sides: "double" });
    t.write(7);
    assert.deepEqual(sorted(t.mounted()), [4, 5, 6, 7, 8, 9, 12, 13]);
    t.begin();
    while (t.book.turned < 6.2) t.wait(FRAME);
    t.pull(1, 0.5);
    assert.deepEqual(sorted(t.mounted()), [4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
  });

  it("are those of rest again when the session ends", () => {
    const t = bookOf(20, { opening: 4, sides: "double" });
    t.write(12);
    t.begin();
    t.wait(300);
    assert.equal(t.mounted().length, 8);
    t.book.endSession();
    assert.deepEqual(t.mounted(), [22, 23]);
  });

  it("add a page of the goal that arrives, and no other", () => {
    const t = bookOf(20, { opening: 4, sides: "double", missing: [14, 15, 20] });
    t.write(8);
    t.begin();
    t.wait(300);
    const before = sorted(t.mounted());
    t.pages.set(20, document.createElement("p"));
    t.update();
    assert.deepEqual(sorted(t.mounted()), before);
    t.pages.set(15, document.createElement("p"));
    t.update();
    assert.deepEqual(sorted(t.mounted()), [...before, 15]);
  });

  it("add a page beside a held leaf that arrives, also once it is let go", () => {
    const t = bookOf(10, { opening: 4, sides: "double", missing: [6, 9] });
    t.pull(1, 0.6);
    t.pages.set(9, document.createElement("p"));
    t.update();
    assert.ok(t.mounted().includes(9));
    t.book.release("pulling");
    t.pages.set(6, document.createElement("p"));
    t.update();
    assert.ok(t.mounted().includes(6));
  });

  it("add a back cover that arrives while it is held under a new number", () => {
    const t = bookOf(10, { opening: 9, sides: "double", missing: ["back-cover"] });
    t.pull(1, 0.6);
    t.resize(14);
    t.pages.set("back-cover", document.createElement("p"));
    t.update();
    assert.ok(t.mounted().includes("back-cover"));
  });

  it("add the goal that a change of the count makes", () => {
    const t = bookOf(20, { opening: 4, sides: "double" });
    t.write(12);
    t.begin();
    t.resize(9);
    assert.ok(t.mounted().includes("back-cover"));
    const longer = bookOf(20, { opening: 4, sides: "double", missing: ["back-cover"] });
    longer.write(20);
    longer.begin();
    longer.resize(24);
    longer.pages.set("back-cover", document.createElement("p"));
    longer.update();
    assert.ok(longer.mounted().includes("back-cover"));
  });

  it("drop a page that is taken out of the document", () => {
    const t = bookOf(10, { opening: 4, sides: "double" });
    t.tap(1);
    t.pages.delete(7);
    t.update();
    assert.ok(!t.mounted().includes(7));
  });

  it("add the goal of each quick press", () => {
    const t = bookOf(10, { opening: 4, sides: "double" });
    t.tap(1);
    t.tap(1);
    assert.deepEqual(sorted(t.mounted()), [4, 5, 6, 7, 8, 9, 10, 11]);
  });

  it("add a new goal in the middle of a run", () => {
    const t = bookOf(20, { opening: 4, sides: "double" });
    t.write(5);
    t.begin();
    t.wait(500);
    t.write(12);
    assert.deepEqual(sorted(t.mounted()), [4, 5, 6, 7, 8, 9, 22, 23]);
  });

  it("are blank for the leaves that a long jump passes", () => {
    const t = bookOf(20, { opening: 4, sides: "double" });
    t.write(14);
    const pages = sorted(t.mounted());
    assert.deepEqual(pages, [4, 5, 6, 7, 8, 9, 26, 27]);
    t.begin();
    while (t.book.phase !== "rest") {
      assert.deepEqual(sorted(t.mounted()), pages);
      t.wait(FRAME);
    }
    assert.deepEqual(t.mounted(), [26, 27]);
  });

  it("are never more than ten, and those of no more use to the turn go first", () => {
    const t = bookOf(20, { opening: 8, sides: "double" });
    for (let i = 0; i < 5; i += 1) t.tap(1);
    // From 8 to 13. The spread behind goes first, as nothing more is seen of
    // it, and then the furthest ahead that is not the goal.
    assert.deepEqual(sorted(t.mounted()), [14, 15, 16, 17, 18, 19, 20, 21, 24, 25]);
  });

  it("stay within ten and keep what is in view, whatever is pressed", () => {
    let seed = 7;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let round = 0; round < 60; round += 1) {
      const t = bookOf(30, { opening: Math.floor(random() * 31), sides: "double" });
      for (let step = 0; step < 40; step += 1) {
        const before = new Set(t.mounted());
        const act = random();
        if (act < 0.4) t.tap(random() < 0.5 ? 1 : -1);
        else if (act < 0.5) t.write(Math.floor(random() * 31));
        else if (act < 0.6) t.pull(random() < 0.5 ? 1 : -1, random());
        else if (act < 0.7) t.book.release("pulling");
        else t.wait(random() * 600);

        const faces = t.book.faces.peek();
        assert.ok(faces.length <= (t.book.phase === "rest" ? 6 : 10));
        const spreads = new Map(
          faces.map(({ page, leaf, side }) => [page, side === "front" ? leaf : leaf + 1]),
        );
        const inView = [Math.floor(t.book.turned), Math.ceil(t.book.turned)];
        for (let page = 1; page <= 56; page += 1) {
          const spread = Math.ceil((page + 1) / 2);
          const needed = spread === t.book.goal || (inView.includes(spread) && before.has(page));
          if (needed) assert.equal(spreads.get(page), spread, `page ${page} is not mounted`);
        }
        t.loadAll();
      }
    }
  });
});
