// Steady-state scenarios: a striped log (one in, one out) and a plain list
// that takes a row at the top, each measured after warm steps.
import * as THREE from "three";
import { InteractionContext, InteractionManager } from "../interactions.js";
import { createPortal } from "./portal/portal.js";
import { PORTAL_ATTRIBUTE } from "./portal/portalRoot.js";
import { addStyleStandIn, forgetStyle, makeRow, relayout } from "../test/benchLayout.js";
addStyleStandIn((element, style) => {
  const parent = element.parentElement;
  if (!parent || !element.classList.contains("row")) return;
  let place = 1;
  for (let s = element.previousElementSibling; s; s = s.previousElementSibling) place++;
  const on =
    parent.dataset.rule === "even"
      ? place % 2 === 0
      : parent.dataset.rule === "last"
        ? !element.nextElementSibling
        : false;
  style.backgroundColor = on ? "rgb(34, 42, 36)" : "rgba(0, 0, 0, 0)";
});
import { sample, nextMacrotask } from "../test/benchCases.js";
import { ledgerStats } from "./mirror.js";
const f = (n) =>
  `${String(n.evaluations).padStart(6)} ev ${String(n.marked).padStart(6)} mk ${String(n.checks).padStart(6)} ck ${String(n.rectReads).padStart(4)} rc ${n.ms.toFixed(1).padStart(6)} ms`;
async function panel() {
  const portal = createPortal(InteractionContext.set({}, new InteractionManager()));
  portal.addTo(new THREE.Group());
  const cs = document.querySelectorAll(`[${PORTAL_ATTRIBUTE}]`);
  return cs[cs.length - 1];
}
import { Derived } from "justdom-signal";
const NodeP = Object.getPrototypeOf(Derived.prototype);
const tc = NodeP.trackCall;
let sites = null;
const seen = new WeakSet();
NodeP.trackCall = function (...a) {
  const first = !seen.has(this);
  seen.add(this);
  if (sites) {
    const k =
      (first ? "new   " : "RERUN ") +
      this.constructor.name.padEnd(9) +
      String(this.__src ?? a[0])
        .replace(/\s+/g, " ")
        .slice(0, 110);
    sites.set(k, (sites.get(k) || 0) + 1);
  }
  return tc.apply(this, a);
};
const ROWS = +process.env.N || 40;
async function run(name, striped, step) {
  const el = await panel();
  const style = document.createElement("style");
  style.textContent = striped
    ? `.L${name} .row:nth-child(even) { background-color: rgb(34, 42, 36); }`
    : `.L${name} .row:last-child { background-color: rgb(34, 42, 36); }`;
  document.head.appendChild(style);
  const list = document.createElement("div");
  list.className = `L${name}`;
  list.dataset.rule = striped ? "even" : "last";
  el.appendChild(list);
  let n = 0;
  for (; n < ROWS; n++) list.appendChild(makeRow(n));
  relayout(el);
  await nextMacrotask();
  const one = () => {
    step(list, () => makeRow(n++));
    for (const r of list.children) forgetStyle(r);
    relayout(el);
  };
  ledgerStats.skipped = ledgerStats.bumped = 0;
  const r = await sample(one);
  if (sites) {
    for (const [k, v] of [...sites].sort((a, b) => b[1] - a[1]).slice(0, 45))
      console.log(String(v).padStart(5), k);
    sites = null;
  }
  console.log(
    `${name.padEnd(22)} ${f(r)}  ledger skipped ${ledgerStats.skipped} bumped ${ledgerStats.bumped}`,
  );
  globalThis.__after?.(name, list, el, one);
}
await run("stripedLog", true, (list, make) => {
  list.appendChild(make());
  list.firstElementChild.remove();
});
await run("lastChildInsertTop", false, (list, make) => {
  list.insertBefore(make(), list.firstChild);
});
await run("stripedInsertTop", true, (list, make) => {
  list.insertBefore(make(), list.firstChild);
});
await run("stripedAppend", true, (list, make) => {
  list.appendChild(make());
});
await run("lastChildAppend", false, (list, make) => {
  list.appendChild(make());
});
process.exit(0);
