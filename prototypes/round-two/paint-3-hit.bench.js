import * as THREE from "three";
import { mountScene } from "../../test/paintOrderScenes.js";
import { makeRow, relayout } from "../../test/benchLayout.js";
import { getPaintBatch } from "./paintBatch.js";
import { PROTO } from "./hitIndex.js";
const registered = () => true;
for (const n of [20, 100, 400]) {
  const { root, panel, dispose } = await mountScene((root) => {
    const list = document.createElement("div");
    root.appendChild(list);
    for (let i = 0; i < n; i++) list.appendChild(makeRow(i));
  });
  await new Promise((r) => setTimeout(r, 0));
  panel.parent.updateMatrixWorld(true);
  const container = panel.children.find((c) => getPaintBatch(c)) ?? panel;
  let c = container,
    batch = getPaintBatch(panel);
  if (!batch)
    panel.traverse((o) => {
      batch ??= getPaintBatch(o);
      if (getPaintBatch(o)) c = o;
    });
  batch.flush();
  const hits = batch.hits;
  // a point on the panel, in world space, from an entry's box
  const box = new THREE.Box3().setFromObject(c);
  const mid = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const ray = (x, y) => {
    const rc = new THREE.Raycaster();
    rc.set(new THREE.Vector3(x, y, mid.z + 1), new THREE.Vector3(0, 0, -1));
    return rc;
  };
  const hitRay = ray(mid.x, mid.y),
    missRay = ray(mid.x + size.x * 3, mid.y);
  const out = [];
  const time = (rc, R = 20000) => {
    for (let i = 0; i < 2000; i++) {
      out.length = 0;
      hits.cast(rc, registered, out);
    }
    const t = performance.now();
    for (let i = 0; i < R; i++) {
      out.length = 0;
      hits.cast(rc, registered, out);
    }
    return ((performance.now() - t) / R) * 1000;
  };
  const line = [];
  for (let w = 0; w < 60; w++) {
    batch.invalidate();
    batch.flush();
    hits.cast(hitRay, registered, out);
  }
  for (const on of [true, false, true, false]) {
    PROTO.reject = on;
    PROTO.keepInverse = on;
    out.length = 0;
    hits.cast(hitRay, registered, out);
    const found = out.length;
    const hit = time(hitRay),
      miss = time(missRay);
    // a rebuild with nothing moved, then one cast
    hits.stats.inversions = 0;
    const t = performance.now();
    const RB = 200;
    for (let i = 0; i < RB; i++) {
      batch.invalidate();
      batch.flush();
      out.length = 0;
      hits.cast(hitRay, registered, out);
    }
    const rebuild = (performance.now() - t) / RB;
    line.push(
      `${on ? "after " : "before"} hit ${hit.toFixed(2)} us (${found} found)  miss ${miss.toFixed(2)} us  rebuild+cast ${rebuild.toFixed(3)} ms, inversions/rebuild ${hits.stats.inversions / RB}`,
    );
  }
  console.log(`rows ${n}: drawn ${hits.drawnCount} live ${hits.liveCount}\n  ${line.join("\n  ")}`);
  dispose();
}
process.exit(0);
