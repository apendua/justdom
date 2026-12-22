import * as THREE from "three";
import { mountScene } from "../../test/paintOrderScenes.js";
import { makeRow, relayout } from "../../test/benchLayout.js";
import { getPaintBatch } from "./paintBatch.js";
import { PROTO_PATCH } from "./textBatch.js";
const tick = () => new Promise((r) => setTimeout(r, 0));
for (const on of [false, true])
  for (const n of [50, 200, 600]) {
    PROTO_PATCH.on = on;
    const { root, panel, dispose } = await mountScene((root) => {
      const list = document.createElement("div");
      root.appendChild(list);
      for (let i = 0; i < n; i++) list.appendChild(makeRow(i));
    });
    await tick();
    let batch = null;
    panel.traverse((o) => {
      batch ??= getPaintBatch(o);
    });
    batch.flush();
    const text = root.querySelector("div > div:last-child span").firstChild;
    const stats = batch.hits.stats;
    const words = process.env.SAMEW ? ["12:01", "12:02", "12:03"] : ["a", "bb bb", "ccc ccc ccc"];
    // time the batch's own flush: wrap it
    let spent = 0,
      flushes = 0;
    const flush = batch.flush.bind(batch);
    const pending = () => batch.pending;
    batch.flush = () => {
      if (!pending()) return flush();
      const t = performance.now();
      flush();
      spent += performance.now() - t;
      flushes++;
    };
    for (let i = 0; i < 20; i++) {
      text.data = words[i % 3] + " w";
      relayout(root);
      await tick();
      await tick();
    }
    PROTO_PATCH.patched = PROTO_PATCH.rebuilt = 0;
    spent = 0;
    flushes = 0;
    stats.inversions = 0;
    const R = 150;
    const rc = new THREE.Raycaster();
    rc.set(new THREE.Vector3(0, 0, 5), new THREE.Vector3(0, 0, -1));
    const out = [];
    for (let i = 0; i < R; i++) {
      text.data = words[i % 3];
      relayout(root);
      await tick();
      await tick();
      batch.hits.cast(rc, () => true, out);
      out.length = 0;
    }
    // the microtask flush goes through the bound original; count by the counters instead
    console.log(
      `${on ? "patch " : "today "} rows ${String(n).padStart(3)}: per edit rebuilds ${(PROTO_PATCH.rebuilt / R).toFixed(2)} patches ${(PROTO_PATCH.patched / R).toFixed(2)}  batch flush ${((spent / R) * 1000).toFixed(0)} us/edit (${flushes} flushes) inversions/edit ${(stats.inversions / R).toFixed(0)}`,
    );
    // direct cost of each path at this size
    let t = performance.now();
    for (let i = 0; i < 200; i++) {
      batch.invalidate();
      flush();
    }
    const rb = (performance.now() - t) / 200;
    console.log(`        a rebuild here costs ${rb.toFixed(3)} ms`);
    dispose();
  }
process.exit(0);
