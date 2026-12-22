import * as THREE from "three";
import { batch, Derived } from "justdom-signal";
import { InteractionContext, InteractionManager } from "../interactions.js";
import { createPortal } from "./portal/portal.js";
import { PORTAL_ATTRIBUTE } from "./portal/portalRoot.js";
import { makeRow, relayout } from "../test/benchLayout.js";
import { sample } from "../test/benchCases.js";
const Node = Object.getPrototypeOf(Derived.prototype);
let on = false;
let sites = new Map();
const tc = Node.trackCall;
Node.trackCall = function (...a) {
  if (on) {
    const k =
      this.constructor.name.padEnd(8) +
      String(this.__src ?? a[0])
        .replace(/\s+/g, " ")
        .slice(0, 110);
    sites.set(k, (sites.get(k) || 0) + 1);
  }
  return tc.apply(this, a);
};
const portal = createPortal(InteractionContext.set({}, new InteractionManager()));
portal.addTo(new THREE.Group());
const cs = document.querySelectorAll(`[${PORTAL_ATTRIBUTE}]`);
const el = cs[cs.length - 1];
const list = document.createElement("div");
el.appendChild(list);
for (let n = 0; n < 40; n++) list.appendChild(makeRow(n));
const lamp = document.createElement("div");
lamp.className = "lamp";
lamp.style.backgroundColor = "rgb(200, 30, 30)";
lamp.style.opacity = "1";
el.appendChild(lamp);
const bar = document.createElement("div");
bar.className = "bar";
bar.style.backgroundColor = "rgb(30, 200, 30)";
bar.style.transform = "scaleX(0.5)";
el.appendChild(bar);
const lamps = [lamp];
for (let i = 0; i < 7; i++) {
  const l = lamp.cloneNode();
  el.appendChild(l);
  lamps.push(l);
}
relayout(el);
await new Promise((r) => setTimeout(r, 0));
await new Promise((r) => setTimeout(r, 0));
const mirror = globalThis.__mirror;
const show = (name, r) => {
  console.log(
    `## ${name}: ev ${r.evaluations} marked ${r.marked} checks ${r.checks} rects ${r.rectReads} ms ${r.ms.toFixed(2)}`,
  );
  if (process.env.SITES)
    for (const [k, v] of [...sites].sort((a, b) => b[1] - a[1]).slice(0, 30))
      console.log(String(v).padStart(5), k);
};
const run = async (name, fn) => {
  await sample(fn);
  sites = new Map();
  on = true;
  const r = await sample(fn);
  on = false;
  show(name, r);
};
const setStyle = (e, k, v) =>
  Object.defineProperty(getComputedStyle(e), k, { value: v, configurable: true, writable: true });
let t = 0;
const NAMES = ["backgroundColor", "opacity"];
await run("own x1, value unchanged", () =>
  mirror.animatedStyles([lamp], { subtree: false, names: NAMES }),
);
await run("own x1, opacity moved", () => {
  setStyle(lamp, "opacity", String(0.5 + (t++ % 2) * 0.1));
  mirror.animatedStyles([lamp], { subtree: false, names: NAMES });
});
await run("own x1, background moved", () => {
  setStyle(lamp, "backgroundColor", `rgb(200, 30, ${30 + (t++ % 2)})`);
  mirror.animatedStyles([lamp], { subtree: false, names: NAMES });
});
await run("transformed x1, unchanged", () => mirror.transformed([bar]));
await run("transformed x1, moved", () => {
  setStyle(bar, "transform", `scaleX(${0.5 + (t++ % 2) * 0.1})`);
  mirror.transformed([bar]);
});
await run("idle frame: 8 own (bg moved) + 1 transformed (moved)", () =>
  batch(() => {
    for (const l of lamps) setStyle(l, "backgroundColor", `rgb(200, 30, ${30 + (t % 2)})`);
    t++;
    setStyle(bar, "transform", `scaleX(${0.5 + (t % 2) * 0.1})`);
    mirror.animatedStyles(lamps, { subtree: false, names: NAMES });
    mirror.transformed([bar]);
  }),
);
process.exit(0);
