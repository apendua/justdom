/**
 * PROTOTYPE, not for merge. What one mutation costs in nodes marked stale and
 * staleness checks, which `mirror.bench.js` does not count, with the reach of
 * each signal write named by the call site that made it.
 *
 *   node --import ./src/test/setup-jsdom.js src/elements/mirrorReach.bench.js
 *
 * `ROWS=400` sets the list's size, `BOARD=1` measures a board of cards,
 * `ROOTFIX=1` and `JUSTDOM_GATES=1` turn the two experiments on.
 */
import * as THREE from "three";
import { Derived, Signal } from "justdom-signal";
import { InteractionContext, InteractionManager } from "../interactions.js";
import { createPortal } from "./portal/portal.js";
import { PORTAL_ATTRIBUTE } from "./portal/portalRoot.js";
import { forgetStyle, makeCard, makeRow, reads, relayout } from "../test/benchLayout.js";

const Node = Object.getPrototypeOf(Derived.prototype);
const c = { marks: 0, checks: 0, evals: 0, roots: new Map() };
let depth = 0,
  current = null;
const inv = Node.invalidateDependents,
  mark = Node.markStale,
  has = Node.hasStaleDependencies,
  tc = Node.trackCall;
const site = () =>
  new Error().stack
    .split("\n")
    .slice(3, 9)
    .map((l) =>
      l
        .trim()
        .replace(/^at /, "")
        .replace(/\(?file:.*\/src\//, "(")
        .replace(/:\d+\)?$/, ")"),
    )
    .filter((l) => !/signal\/src|_reach/.test(l))
    .slice(0, 3)
    .join(" < ");
Node.invalidateDependents = function (s) {
  if (depth === 0) {
    const k = writers.get(this) ?? site();
    current = c.roots.get(k) ?? { n: 0, reach: 0 };
    c.roots.set(k, current);
    current.n++;
  }
  depth++;
  try {
    return inv.call(this, s);
  } finally {
    depth--;
  }
};
let counting = null;
const counted = (/** @type {Function} */ fn) =>
  function (s) {
    // One count per node, whichever of the two `markStale`s is entered first.
    if (counting === this) return fn.call(this, s);
    const outer = counting;
    counting = this;
    const before = this.state;
    try {
      return fn.call(this, s);
    } finally {
      counting = outer;
      if (before === 0 && this.state !== 0) {
        c.marks++;
        if (current && depth > 0) current.reach++;
      }
    }
  };
Node.markStale = counted(mark);
if (Object.hasOwn(Derived.prototype, "markStale")) {
  // The gates prototype gives `Derived` a `markStale` of its own.
  Derived.prototype.markStale = counted(Derived.prototype.markStale);
}
Node.hasStaleDependencies = function () {
  c.checks++;
  return has.call(this);
};
Node.trackCall = function (...a) {
  c.evals++;
  return tc.apply(this, a);
};
const writers = new WeakMap();
const wsite = () =>
  new Error().stack
    .split("\n")
    .slice(3, 12)
    .map((l) =>
      l
        .trim()
        .replace(/^at /, "")
        .replace(/\(?file:.*\/src\//, "(")
        .replace(/:\d+:\d+\)?$/, (m) => m.replace(/:\d+\)?$/, ")")),
    )
    .filter((l) => !/signal\/src|_reach|node:internal/.test(l))
    .slice(0, 4)
    .join(" < ");
for (const m of ["set", "bump", "update", "mutate"]) {
  const d = Object.getOwnPropertyDescriptor(Signal.prototype, m);
  if (d && typeof d.value === "function") {
    const o = d.value;
    Signal.prototype[m] = function (...a) {
      writers.set(this, wsite());
      return o.apply(this, a);
    };
    console.log("patched", m);
  }
}
const vd = Object.getOwnPropertyDescriptor(Signal.prototype, "value");
if (vd?.set) {
  Object.defineProperty(Signal.prototype, "value", {
    ...vd,
    set(v) {
      writers.set(this, wsite());
      vd.set.call(this, v);
    },
  });
  console.log("patched value");
}
const tick = () => new Promise((r) => setTimeout(r, 0));
async function sample(name, fn) {
  c.marks = c.checks = c.evals = 0;
  c.roots.clear();
  reads.rects = 0;
  const t = performance.now();
  await fn();
  await tick();
  console.log(
    `\n## ${name}: marked=${c.marks} checks=${c.checks} evals=${c.evals} rects=${reads.rects} ms=${(performance.now() - t).toFixed(1)}`,
  );
  for (const [k, v] of [...c.roots].sort((a, b) => b[1].reach - a[1].reach).slice(0, 8))
    console.log(
      `   reach ${String(v.reach).padStart(6)} in ${String(v.n).padStart(4)} writes  ${k}`,
    );
}
const ROWS = +process.env.ROWS || 200;
const manager = new InteractionManager();
const ctx = InteractionContext.set({}, manager);
const portal = createPortal(ctx);
portal.addTo(new THREE.Group());
const cs = document.querySelectorAll(`[${PORTAL_ATTRIBUTE}]`);
const el = cs[cs.length - 1];
if (process.env.BOARD) {
  const board = document.createElement("div");
  board.className = "board";
  board.style.position = "relative";
  board.style.width = "1000px";
  board.style.height = "1000px";
  el.appendChild(board);
  relayout(el);
  await tick();
  const add = (i) => {
    board.appendChild(makeCard(i, true));
    relayout(el);
  };
  await sample(`board mount ${ROWS}`, () => {
    for (let i = 0; i < ROWS; i++) add(i);
  });
  await sample("+1 card", () => add(ROWS));
  await sample("move first 1px", () => {
    const f = board.firstChild;
    forgetStyle(f);
    f.style.left = "7px";
    relayout(el);
  });
  await sample("hover last", () => {
    board.lastChild.dataset.xrHover = "true";
  });
} else {
  const list = document.createElement("div");
  el.appendChild(list);
  relayout(el);
  await tick();
  const add = (i) => {
    list.appendChild(makeRow(i));
    relayout(el);
  };
  await sample(`mount ${ROWS}`, () => {
    for (let i = 0; i < ROWS; i++) add(i);
  });
  await sample("+1 row", () => add(ROWS));
  await sample("+1 row again", () => add(ROWS + 1));
  await sample("text change in last row", () => {
    const t = document.createTreeWalker(list.lastChild, 4).nextNode();
    t.data = t.data + "x";
    relayout(el);
  });
  await sample("hover first", () => {
    list.firstChild.dataset.xrHover = "true";
  });
  await sample("app attr first", () => {
    list.firstChild.dataset.on = "true";
  });
  await sample("transform first", () => {
    const f = list.firstChild;
    forgetStyle(f);
    f.style.transform = "scaleX(0.5)";
  });
  await sample("idle frame (no mutation)", () => {});
}
console.log(
  "\nrow html:",
  (process.env.BOARD ? makeCard(0, true) : makeRow(0)).outerHTML.slice(0, 400),
);
process.exit(0);
