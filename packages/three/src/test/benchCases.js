/**
 * The cases `mirror.bench.js` measures, built here so that the bench and the
 * count gate (`elements/mirrorCounts.test.js`) run the same code: a list of
 * rows and a board of positioned cards, each mounted on a fresh portal and
 * then changed one way at a time, with what each change cost.
 *
 * Importing this counts every reactive evaluation in the process from then
 * on, and installs `benchLayout.js`'s stand-ins, so it goes after
 * `setup-jsdom.js`. The counts it reports are exact on any machine for a
 * given lockfile; its milliseconds are jsdom's, and comparable only on one
 * machine.
 */

import * as THREE from "three";
import { InteractionContext, InteractionManager } from "../interactions.js";
import { createPortal } from "../elements/portal/portal.js";
import { LOADING_ATTRIBUTE } from "../elements/mirror/mutationRules.js";
import { PORTAL_ATTRIBUTE } from "../elements/portal/portalRoot.js";
import { countEvaluations, countMarking } from "./evaluations.js";
import {
  addStyleStandIn,
  forgetStyle,
  makeCard,
  makeRow,
  pxOf,
  reads,
  relayout,
} from "./benchLayout.js";

// Every reactive evaluation in the process, counted. The wall-clock below is
// jsdom's; this number is the library's own and is what scales.
const evaluations = countEvaluations();
// And every node marked stale and every staleness check, which reach nodes
// that are then found current and never evaluate.
const marking = countMarking();

// With BENCH_FRAMES=1, `portalHarness.js` is imported before any bench panel
// is built. It installs a `requestAnimationFrame`, so each panel has frames
// and an update channel, as it has in a page; without it a panel flushes
// with no channel. Each step is then driven frame by frame until no panel
// asks for another. A change to a mounted panel counts within a few percent
// either way; a mount does not, since with frames its slices land in
// separate frames and mark differently. The milliseconds do not compare:
// the loop that drives the frames is in them.
const harness = process.env.BENCH_FRAMES === "1" ? await import("./portalHarness.js") : null;

// --------------------------------------------------------------------------

/** @returns {Promise<void>} */
export function nextMacrotask() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** More frames than any wait takes: the most measured is 418, a mount. */
const MAX_QUIET_FRAMES = 5000;

/**
 * Wait until the panels are quiet: a macrotask, and with frames on, every
 * frame a panel asks for. A panel that is still asking after
 * `MAX_QUIET_FRAMES` throws, rather than skew the sample it is in.
 *
 * @returns {Promise<void>}
 */
async function quiet() {
  await nextMacrotask();
  if (!harness) {
    return;
  }
  for (let round = 0; harness.frameCallbacks.length > 0; round += 1) {
    if (round === MAX_QUIET_FRAMES) {
      throw new Error(`A bench panel still asks for frames after ${MAX_QUIET_FRAMES}.`);
    }
    harness.flushFrame();
    await nextMacrotask();
  }
}

/**
 * @typedef {object} Sample
 * @property {number} evaluations
 * @property {number} rectReads Element rects. Range reads are counted
 *   separately, since only the typing table in `mirror.bench.js` is about
 *   them.
 * @property {number} rangeReads
 * @property {number} marked Nodes that went from clean to stale.
 * @property {number} checks Staleness checks (`hasStaleDependencies`).
 * @property {number} ms
 */

/**
 * @param {() => void | Promise<void>} fn
 * @returns {Promise<Sample>}
 */
export async function sample(fn) {
  evaluations.count = 0;
  marking.marked = 0;
  marking.checks = 0;
  reads.rects = 0;
  reads.ranges = 0;
  const started = performance.now();
  await fn();
  await quiet();
  return {
    evaluations: evaluations.count,
    rectReads: reads.rects,
    rangeReads: reads.ranges,
    marked: marking.marked,
    checks: marking.checks,
    ms: performance.now() - started,
  };
}

/**
 * @param {object} options
 * @param {number} options.rows
 * @param {boolean} [options.clipped] Put the list inside a fixed-height
 *   `overflow: hidden` box — the wall the layout boundary is supposed to be.
 * @param {boolean} [options.perFlush] Append each row in a flush of its own,
 *   the way a list that streams in does.
 */
export async function measureList({ rows, clipped = false, perFlush = false }) {
  const manager = new InteractionManager();
  const ctx = InteractionContext.set({}, manager);
  const portal = createPortal(ctx);
  portal.addTo(new THREE.Group());
  const containers = document.querySelectorAll(`[${PORTAL_ATTRIBUTE}]`);
  const containerElement = /** @type {HTMLElement} */ (containers[containers.length - 1]);

  const list = document.createElement("div");
  if (clipped) {
    const scroller = document.createElement("div");
    scroller.style.overflow = "hidden";
    scroller.style.height = "200px";
    scroller.appendChild(list);
    containerElement.appendChild(scroller);
  } else {
    containerElement.appendChild(list);
  }
  relayout(containerElement);
  await quiet();

  /**
   * @param {number} index
   * @returns {void}
   */
  const appendRow = (index) => {
    list.appendChild(makeRow(index));
    // The browser would have re-laid-out before anyone could read a rect;
    // the fixture has to do the same, or the list never gets taller and the
    // measurement is of a layout that could not happen.
    relayout(containerElement);
  };

  const mount = await sample(async () => {
    for (let i = 0; i < rows; i++) {
      appendRow(i);
      if (perFlush) {
        await quiet();
      }
    }
  });

  // One more row, on a panel that already has `rows` of them.
  const one = await sample(() => {
    appendRow(rows);
  });

  // And one at the top, which moves every row after it: a row's place in the
  // walk is what its draw holds, so this re-packs the list where "+1 row"
  // re-packs nothing.
  const insert = await sample(() => {
    list.insertBefore(makeRow(-1), list.firstChild);
    relayout(containerElement);
  });

  // And one hover flag, which the portal declares presentational: no
  // re-measure is owed, so whatever this costs is the restyle fan-out alone.
  const hover = await sample(() => {
    /** @type {HTMLElement} */ (list.firstChild).dataset.xrHover = "true";
  });

  const appAttribute = await sample(() => {
    /** @type {HTMLElement} */ (list.firstChild).dataset.on = "true";
  });

  // As for the board's slides below: the snapshot is dropped for the row
  // whose style moves.
  const transform = await sample(() => {
    const first = /** @type {HTMLElement} */ (list.firstChild);
    forgetStyle(first);
    first.style.transform = "scaleX(0.5)";
  });

  // A text edit in the last row that changes no box's size, as a clock or
  // a counter ticks: the label reads its text again, and nothing moves.
  const textEdit = await sample(() => {
    const label = /** @type {Text} */ (
      /** @type {Element} */ (list.lastElementChild).firstElementChild?.firstChild
    );
    label.data = `${label.data}.`;
    relayout(containerElement);
  });

  const loadingFlag = await sample(async () => {
    containerElement.setAttribute(LOADING_ATTRIBUTE, "");
    await quiet();
    containerElement.removeAttribute(LOADING_ATTRIBUTE);
  });

  portal.disconnect();
  containerElement.remove();
  return { mount, one, insert, hover, appAttribute, transform, textEdit, loadingFlag };
}

/**
 * A board of absolutely positioned cards, the case a list in flow never
 * reaches. A page paints positioned siblings over each other in tree order,
 * and the scene has to step a later card in front of each earlier one it
 * overlaps, which is a scan of the earlier siblings per card. This table is
 * what that scan costs.
 *
 * Three boards of the same cards. "apart" lays them out on a grid with a gap
 * between neighbours, so no card covers another and the scan finds nothing.
 * "piled" puts every card within a few px of the first, so each covers all
 * the cards before it. That is the worst case, where every comparison finds
 * an overlap. Each card also draws after every card under it
 * (`getDrawLevel` in paintLayers.js), a level of its own per card.
 * "translucent" is the same pile with a half-transparent background on
 * every card, which draws in the same order.
 *
 * The columns are one more card appended on top; the first card moved by a
 * pixel, which every later card's scan has read; the first card slid off
 * every card it covers by a `transform: translate`, and back on, which
 * changes what it clears and so the order of the cards after it without
 * moving its box; the first card re-appended, which is how a page brings a
 * card to the front; a hover flag on the last
 * card, which by then is the raised one; and the press flag on the same card,
 * which a stylesheet fades to half opacity. The hover moves nothing, and nor
 * does the fade's draw level: no card on these boards is opaque, faded or
 * not, so the fade costs only its restyle. Read them against `cards`: a
 * column that grows with the board is the scan.
 *
 * @param {object} options
 * @param {number} options.cards
 * @param {boolean} options.piled
 * @param {boolean} [options.translucent]
 */
export async function measureBoard({ cards, piled, translucent = false }) {
  addFadeRule();
  const manager = new InteractionManager();
  const ctx = InteractionContext.set({}, manager);
  const portal = createPortal(ctx);
  portal.addTo(new THREE.Group());
  const containers = document.querySelectorAll(`[${PORTAL_ATTRIBUTE}]`);
  const containerElement = /** @type {HTMLElement} */ (containers[containers.length - 1]);

  const board = document.createElement("div");
  board.className = "board";
  board.style.position = "relative";
  board.style.width = "1000px";
  board.style.height = "1000px";
  containerElement.appendChild(board);
  relayout(containerElement);
  await quiet();

  const mount = await sample(() => {
    for (let i = 0; i < cards; i++) {
      board.appendChild(makeCard(i, { piled, translucent }));
    }
    relayout(containerElement);
  });

  const one = await sample(() => {
    board.appendChild(makeCard(cards, { piled, translucent }));
    relayout(containerElement);
  });

  const first = /** @type {HTMLElement} */ (board.firstElementChild);
  const move = await sample(() => {
    first.style.left = `${(pxOf(first.style.left) ?? 0) + 1}px`;
    relayout(containerElement);
  });

  // The declaration a browser hands back is live; the snapshot is not, so
  // it is dropped for the card whose style moves, as for the fade below.
  const slideOff = await sample(() => {
    forgetStyle(first);
    first.style.transform = "translate(2000px, 2000px)";
  });

  const slideOn = await sample(() => {
    forgetStyle(first);
    first.style.transform = "";
  });

  const raise = await sample(() => {
    board.appendChild(first);
    relayout(containerElement);
  });

  const hover = await sample(() => {
    first.dataset.xrHover = "true";
  });

  const fade = await sample(() => {
    // The declaration a browser hands back is live; the snapshot above is
    // not, so it is dropped for the one element whose style moves.
    forgetStyle(first);
    first.dataset.xrActive = "true";
  });

  portal.disconnect();
  containerElement.remove();
  return { mount, one, move, slideOff, slideOn, raise, hover, fade };
}

/** What a board's fade column toggles, on its cards and nowhere else. */
let fadeRule = false;

/** @returns {void} */
function addFadeRule() {
  if (fadeRule) {
    return;
  }
  fadeRule = true;
  const rule = document.createElement("style");
  rule.textContent = ".board > [data-xr-active] { opacity: 0.5; }";
  document.head.appendChild(rule);
}

/**
 * A log that is full, as the desk demo's is after its first minute: `rows`
 * rows of a timestamp and an event, striped by a `:nth-child(even)` rule, in
 * a panel with content outside the list, a positioned badge among it. Each
 * new row arrives with the oldest removed in the same flush, so every row
 * after the removed one changes parity and moves up by one, which is what
 * the stripe rule and the rows' places in the walk both hear.
 *
 * Desk's log also clips at a fixed height; this one does not, since the
 * bench's other cases already measure a clipped list and the counts here are
 * about what a row reaches, not about the clip.
 *
 * @param {object} options
 * @param {number} options.rows
 */
export async function measureFullLog({ rows }) {
  addStripeRule();
  const manager = new InteractionManager();
  const ctx = InteractionContext.set({}, manager);
  const portal = createPortal(ctx);
  portal.addTo(new THREE.Group());
  const containers = document.querySelectorAll(`[${PORTAL_ATTRIBUTE}]`);
  const containerElement = /** @type {HTMLElement} */ (containers[containers.length - 1]);

  const frame = document.createElement("div");
  frame.style.position = "relative";
  const heading = document.createElement("h2");
  heading.textContent = "Signals";
  frame.appendChild(heading);
  const badge = document.createElement("span");
  badge.style.position = "absolute";
  badge.style.left = "160px";
  badge.style.top = "0px";
  badge.textContent = "live";
  frame.appendChild(badge);
  for (let i = 0; i < 3; i++) {
    const gauge = document.createElement("div");
    gauge.className = "gauge";
    gauge.textContent = `gauge ${i}`;
    frame.appendChild(gauge);
  }
  const log = document.createElement("div");
  log.className = "full-log";
  frame.appendChild(log);
  const footer = document.createElement("p");
  footer.textContent = "footer";
  frame.appendChild(footer);
  containerElement.appendChild(frame);

  let logged = 0;
  for (; logged < rows; logged++) {
    log.appendChild(makeLogRow(logged));
  }
  relayout(containerElement);
  await quiet();

  const step = () => {
    log.appendChild(makeLogRow(logged++));
    /** @type {Element} */ (log.firstElementChild).remove();
    // A browser's computed style is live, and the rows after the removed
    // one have changed parity: their cached declarations go, as for any
    // element whose style moves.
    for (const row of log.children) {
      forgetStyle(row);
    }
    relayout(containerElement);
  };
  // The first steps after the mount build nodes the log never built before:
  // the first new row, and the first quad of a row whose stripe turns on.
  // The desk's log has been full for minutes when a row comes in, so the
  // sampled step comes after two that pay for those.
  for (let warm = 0; warm < 2; warm++) {
    step();
    await quiet();
  }

  const next = await sample(step);

  portal.disconnect();
  containerElement.remove();
  return { next };
}

/**
 * A row of the full log: a timestamp and an event, as desk's `logRow` writes.
 *
 * @param {number} index
 * @returns {HTMLElement}
 */
function makeLogRow(index) {
  const row = document.createElement("div");
  row.className = "log-row";
  const time = document.createElement("span");
  time.className = "ts";
  time.textContent = `12:00:${String(index % 60).padStart(2, "0")}`;
  const event = document.createElement("span");
  event.className = "ev";
  event.textContent = `event ${index}`;
  row.append(time, event);
  return row;
}

/** The full log's stripe colour, as the rule below writes it and as computed. */
const STRIPE = "rgb(34, 42, 36)";

/** The full log's stripes, added once. */
let stripeRule = false;

/**
 * Add the full log's stripe rule, and a stand-in that computes it.
 *
 * The rule is in the document so that the mirror reads it as it reads a
 * page's, to decide how far a change to the list restyles
 * (`getSiblingReach` in `documentStyles.js`). But jsdom does not compute it
 * once a row is removed: its selector engine (nwsapi) keeps a parent's
 * children in the order it first matched them for `:nth-child`, and its
 * computed style never empties that, so every row keeps the parity it had.
 * The stand-in gives each row the background the rule gives it at its
 * place now. Without it no stripe flips, and the case costs about a fifth
 * fewer evaluations than a browser's would.
 *
 * @returns {void}
 */
function addStripeRule() {
  if (stripeRule) {
    return;
  }
  stripeRule = true;
  const rule = document.createElement("style");
  rule.textContent = `.full-log > .log-row:nth-child(even) { background-color: ${STRIPE}; }`;
  document.head.appendChild(rule);
  addStyleStandIn((element, style) => {
    const parent = element.parentElement;
    if (!parent?.classList.contains("full-log") || !element.classList.contains("log-row")) {
      return;
    }
    let place = 1;
    for (let sibling = element.previousElementSibling; sibling; ) {
      place += 1;
      sibling = sibling.previousElementSibling;
    }
    style.backgroundColor = place % 2 === 0 ? STRIPE : "rgba(0, 0, 0, 0)";
  });
}
