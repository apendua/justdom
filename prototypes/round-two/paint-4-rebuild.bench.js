import * as THREE from "three";
import { mountScene } from "../../test/paintOrderScenes.js";
import { makeRow } from "../../test/benchLayout.js";
import { getPaintBatch } from "./paintBatch.js";
for (const n of (process.env.NS || "50,100,200,400,800").split(",").map(Number)) {
  const { root, panel, dispose } = await mountScene((root) => {
    const list = document.createElement("div");
    root.appendChild(list);
    for (let i = 0; i < n; i++) list.appendChild(makeRow(i));
  });
  await new Promise((r) => setTimeout(r, 0));
  panel.parent.updateMatrixWorld(true);
  let batch = null,
    objects = 0;
  panel.traverse((o) => {
    batch ??= getPaintBatch(o);
    objects++;
  });
  batch.flush();
  for (let i = 0; i < 30; i++) {
    batch.invalidate();
    batch.flush();
  }
  const R = +process.env.R || 100;
  const t = performance.now();
  for (let i = 0; i < R; i++) {
    batch.invalidate();
    batch.flush();
  }
  console.log(
    `rows ${String(n).padStart(4)}: objects ${objects} drawn entries ${batch.hits.drawnCount} draws ${batch.draws.length}: rebuild ${((performance.now() - t) / R).toFixed(3)} ms`,
  );
  dispose();
}
process.exit(0);
