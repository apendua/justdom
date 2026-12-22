import * as THREE from "three";
import { mountScene, addBoard, addCard } from "../../test/paintOrderScenes.js";
import { getLayerOrder } from "./layerOrder.js";
const from = new THREE.Vector3(0.1, 0.2, 2);
for (const n of (process.env.NS || "1,10,50,200").split(",").map(Number)) {
  const { root, dispose, panel } = await mountScene((root) => {
    const board = addBoard(root);
    for (let i = 0; i < n; i++)
      addCard(
        board,
        (i % 20) * 45,
        Math.floor(i / 20) * 60,
        `matrix3d(1,0,0,0,0,1,0,0,0,0,1,0,0,0,${1 + (i % 7)},1)`,
      );
  });
  const order = getLayerOrder(root);
  panel.parent.updateMatrixWorld(true);
  panel.parent.updateMatrixWorld();
  globalThis.__NO_HOLDS = !!process.env.NOHOLDS;
  globalThis.__NO_GATE = !!process.env.NOGATE;
  globalThis.__gateStats = { skipped: 0, full: 0 };
  for (let i = 0; i < 200; i++) order.walk(from);
  const pieces = order.pieces().length;
  const R = +process.env.R || 5000;
  const t = performance.now();
  let r = 0;
  for (let i = 0; i < R; i++) r |= order.walk(from);
  const us = ((performance.now() - t) / R) * 1000;
  console.log(
    `layers ${String(n + 1).padStart(4)} pieces ${String(pieces).padStart(4)}: walk ${us.toFixed(1).padStart(7)} us/frame  answer=${r}${globalThis.__gateStats ? " " + JSON.stringify(globalThis.__gateStats) : ""}`,
  );
  dispose();
}
process.exit(0);
