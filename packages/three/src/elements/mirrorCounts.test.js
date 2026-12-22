/**
 * The count gate: what `mirror.bench.js` measures at 100 rows, 100 cards and
 * on a full log of 40 rows, held to ceilings on every build.
 *
 * Reactive evaluations, layout reads, nodes marked stale and staleness checks
 * are exact for a given lockfile, so each case asserts all four against the
 * numbers in `CEILINGS`. A count over its
 * ceiling fails: either the change made a case dearer, which the pull request
 * explains as it raises the ceiling, or it is a bug. A count more than 5%
 * under its ceiling fails too, so an improvement lowers its ceiling in the
 * pull request that makes it and cannot be spent later without anyone
 * seeing. CONTRIBUTING.md says how to update a ceiling.
 *
 * A bump of jsdom, or of anything else the counts run through, can move a
 * count with no change to the package. The failure message is the same, and
 * so is the remedy.
 *
 * The cases run in one process, one after another, and each one mounts its
 * own portal and resets the counters (`sample` in `benchCases.js`), so no
 * count depends on what ran before it.
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { measureBoard, measureFullLog, measureList } from "../test/benchCases.js";

// The ceilings are the counts without frames; `BENCH_FRAMES=1`, left in the
// environment after a bench run, would put every case a little over them.
if (process.env.BENCH_FRAMES === "1") {
  throw new Error(
    "mirrorCounts.test.js holds the counts without frames: run it without BENCH_FRAMES.",
  );
}

/**
 * @typedef {object} Ceiling
 * @property {number} evaluations
 * @property {number} rectReads
 * @property {number} marked
 * @property {number} checks
 */

/**
 * The counts measured on develop at 291de63, and lowered since by the
 * change that says so. The list's are its table "in normal flow" at 100
 * rows; the board's, the piled board at 100 cards. "app attr", "transform"
 * and the board's three came down when an author's attribute stopped
 * restyling the siblings no rule could carry it to (`getSiblingReach`).
 * "mount", "+1 row" and "insert top" rose by one evaluation a box when a
 * box that paints nothing stopped taking an instance: the
 * `VisualProperties.paints` memo that decides it. Those three and "hover"
 * came down again when such a box, if it takes no ray either, stopped
 * mounting a quad at all, and with it the effects that write one. "mount"
 * and "+1 row" came down when an entry of a mounting that reads nothing
 * stopped being an `Effect` (`Mounting` in justdom-signal): its one run is
 * no longer an evaluation of a node. "mount" and "+1 row" came down again
 * when a selector proxy answered `has`, a descriptor and the kind of value
 * from one node a key, so a text run's spread of its style evaluates two
 * nodes a key rather than three. They came down again when a text node's
 * style for its run became one node in place of a selector proxy
 * (`renderStyleEqual`), and went up by four a row when a node's lines began
 * to be cut into bands (`cutIntoBands`): the cut, the list of the bands'
 * runs, and each run's own band.
 *
 * The marked and checks ceilings, and the full log's, are what develop
 * measured at 7993467, when they were first counted. Most of the marking
 * reaches nodes that are then found current and never evaluate: "+1 row"
 * marks about 66 nodes for every row already in the list, while its
 * evaluations stay flat. "text edit" came down from 6,747 marks and 53
 * evaluations when the portal root left the out-of-flow signal
 * (`getReflowContext`), and "app attr" and the full log came down a little
 * with it. Their layout reads stay where they were: a settle whose climb
 * stops below the root reads the root's border box once, to learn whether
 * the root changed size above where the climb stopped, in place of the read
 * the out-of-flow signal used to cause. The level a climb stops at reads
 * up to three more: its parent's rect, its own and the next element's,
 * to learn whether anything leaked out of it (`leaked`); the parent's is
 * the root's in these cases, and the root check reuses it. "app attr" and
 * "text edit" rose by one and the full log by three.
 * "text edit" came down again when a level's size was checked against what
 * its size signal last returned rather than a record of the climb's own
 * (`resized`): its one settle no longer reads the row as never seen.
 * "+1 row", "insert top" and the full log came down again when a row a
 * child-list change moved restyles alone where the document's rules can
 * reach nothing below it (`getStructuralReach`): the bench's lists have no
 * rule that could, and the full log's stripe paints only its row's
 * background.
 * "mount", "+1 row", "insert top" and the full log came down by 28
 * evaluations a text node, and every case that restyles a text's parent
 * marks 28 fewer nodes, when a text node's computed style became one node
 * of the keys it is drawn from (`readTextStyle`) in place of a selector
 * proxy that built two nodes a key.
 * The board's "+1 card" joined when a positioned box stopped re-measuring
 * on every settle in the panel and listened to the chain above it instead
 * (`getReflowContext`): it read 106 rects and marked 7,934 nodes before.
 * The full log came down a little with it, by its positioned badge.
 * Most cases came down again, in evaluations and in marking, when a text
 * node's layout stopped being read through a selector proxy, which built a
 * node for every line and every key of a line its readers took, and the
 * band a run draws passed on to the run's own reads. The layout is now a
 * plain value behind its own equality (`textLayoutEqual`). "+1 row" marks
 * about 33 nodes for every row already in the list, half what it did.
 * Every case came down again when one node per element began to say which
 * rare features its style asks for (`getStyleFeatures`): a list item, an
 * overlay, a box that clips, a `url()` background. A box with none no
 * longer runs the nodes built for them, nor, in the flow, the nodes for a
 * positioned box's place and the siblings it clears, and a restyle that
 * leaves the features alone stops at the one node. The scroll check and
 * whether a box shows a `url()` picture stay nodes of their own, read
 * behind the features, since what reads them rebuilds something.
 * The full log's ceiling fell from 1,694 evaluations to 1,238 when its
 * sample moved to the third step after the mount: the first step built 874
 * nodes a log that has been full for minutes already has, and the steady
 * step marks a little more (4,782 against 4,702).
 *
 * Every case rose by a node or two an element when the reads of an
 * element's layout style got a cache of their own (`getLayoutStyleCached`),
 * one that does not follow `paint`, so that an animation of its own paint
 * alone leaves them be. Mount rose by 201 evaluations at 100 rows, and the
 * full log's next row by 42. The bench has no clock, so what that saves
 * does not show here.
 * "insert top" and the full log came down when a row a child-list change
 * moved, where the document's position rules only paint it, began to bump
 * its `paint` in place of `own` (`#restyleMoved`), and the reads of what
 * a ray may target (`isClickable`, `isDragSource`, `isScrollable`) moved
 * to the layout style: its layout reads, the text layout under it and its
 * ray-target reads no longer run. "insert top" went from 2,058 to 1,151
 * evaluations, the full log's next row from 1,280 to 893 and from 4,824
 * nodes marked to 3,033. The `url()` background left
 * `getStyleFeatures` for a node of its own (`hasBackgroundUrl`), since the
 * features now read the layout style: mount rose by one evaluation a box,
 * and the cases that restyle a box by two.
 *
 * "+1 row" fell from 3,156 nodes marked to 24 when a box's children began
 * to follow its room (`getRoom`) in place of its size: a list that only
 * got taller marks nothing under its rows. Every case that tells children
 * they moved pays one `getRoom` a child: mount, "insert top" and "app
 * attr" rose by about 100 evaluations at 100 rows, and the full log's next
 * row by 41, with 80 more nodes marked. The room follows what the size
 * follows but `moved` (the epochs, the `reflow` chain, and an ancestor's
 * `moved` for a positioned box), which re-evaluates the room of a box
 * restyled or resized that way: "app attr" rose by 1, and
 * "transform", "move first" and the slides by 2.
 */
const CEILINGS = {
  list: {
    mount: { evaluations: 13026, rectReads: 204, marked: 39, checks: 36 },
    "+1 row": { evaluations: 145, rectReads: 6, marked: 24, checks: 21 },
    "insert top": { evaluations: 1251, rectReads: 107, marked: 4252, checks: 3947 },
    hover: { evaluations: 33, rectReads: 0, marked: 109, checks: 106 },
    "app attr": { evaluations: 447, rectReads: 107, marked: 3443, checks: 3233 },
    transform: { evaluations: 46, rectReads: 3, marked: 110, checks: 102 },
    "text edit": { evaluations: 23, rectReads: 6, marked: 27, checks: 23 },
  },
  board: {
    "+1 card": { evaluations: 244, rectReads: 6, marked: 811, checks: 809 },
    "move first": { evaluations: 152, rectReads: 3, marked: 913, checks: 905 },
    "slide off": { evaluations: 47, rectReads: 3, marked: 913, checks: 905 },
    "slide on": { evaluations: 47, rectReads: 3, marked: 913, checks: 905 },
  },
  fullLog: {
    "next row": { evaluations: 934, rectReads: 48, marked: 3113, checks: 2693 },
  },
};

/** How far under its ceiling a count may fall before the ceiling must move. */
const SLACK = 0.05;

/**
 * What is wrong with one count, or `undefined` when it is within its slack.
 *
 * @param {string} name
 * @param {number} measured
 * @param {number} ceiling
 * @returns {string | undefined}
 */
function checkCeiling(name, measured, ceiling) {
  if (measured > ceiling) {
    return (
      `${name}: ${measured}, over its ceiling of ${ceiling}. If the rise is meant, ` +
      `explain it in the pull request and raise the ceiling to ${measured} in CEILINGS.`
    );
  }
  if (measured < ceiling * (1 - SLACK)) {
    return (
      `${name}: ${measured}, more than ${SLACK * 100}% under its ceiling of ${ceiling}. ` +
      `If this is an improvement, lower the ceiling to ${measured} in CEILINGS.`
    );
  }
  return undefined;
}

/**
 * Check each case's four counts and fail with every one that is off, so a
 * change that moves several shows them all in one run.
 *
 * @param {import('node:test').TestContext} t
 * @param {Record<string, Ceiling>} ceilings
 * @param {Record<string, Ceiling>} measured
 * @returns {Promise<void>}
 */
async function assertCases(t, ceilings, measured) {
  for (const [name, ceiling] of Object.entries(ceilings)) {
    await t.test(name, () => {
      const sample = measured[name];
      const failures = [
        checkCeiling(`${name}, evaluations`, sample.evaluations, ceiling.evaluations),
        checkCeiling(`${name}, layout reads`, sample.rectReads, ceiling.rectReads),
        checkCeiling(`${name}, nodes marked`, sample.marked, ceiling.marked),
        checkCeiling(`${name}, staleness checks`, sample.checks, ceiling.checks),
      ].filter((failure) => failure !== undefined);
      assert.deepEqual(failures, []);
    });
  }
}

describe("the bench's counts stay under their ceilings", () => {
  test("a list of 100 rows", async (t) => {
    const { mount, one, insert, hover, appAttribute, transform, textEdit } = await measureList({
      rows: 100,
    });
    await assertCases(t, CEILINGS.list, {
      mount,
      "+1 row": one,
      "insert top": insert,
      hover,
      "app attr": appAttribute,
      transform,
      "text edit": textEdit,
    });
  });

  test("a text edit that moves nothing marks as much at 200 rows as at 100", async () => {
    // The text edit's marks are the row's own. Before the portal root left
    // the out-of-flow signal, every settle marked the whole panel through
    // it: 6,747 nodes at 100 rows and 13,347 at 200.
    const { textEdit: at100 } = await measureList({ rows: 100 });
    const { textEdit: at200 } = await measureList({ rows: 200 });
    assert.equal(at200.marked, at100.marked);
  });

  test("a board of 100 piled cards", async (t) => {
    const { one, move, slideOff, slideOn } = await measureBoard({ cards: 100, piled: true });
    await assertCases(t, CEILINGS.board, {
      "+1 card": one,
      "move first": move,
      "slide off": slideOff,
      "slide on": slideOn,
    });
  });

  test("a card added to a board re-measures as much at 200 cards as at 100", async () => {
    // Its siblings are positioned, so nothing it does moves them. Before a
    // positioned box listened to the chain above it, every settle in the
    // panel re-measured every card: 106 rects at 100 cards, 206 at 200.
    const { one: at100 } = await measureBoard({ cards: 100, piled: false });
    const { one: at200 } = await measureBoard({ cards: 200, piled: false });
    assert.equal(at200.rectReads, at100.rectReads);
  });

  test("a full log of 40 rows", async (t) => {
    const { next } = await measureFullLog({ rows: 40 });
    await assertCases(t, CEILINGS.fullLog, { "next row": next });
  });
});
