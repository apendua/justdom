import * as THREE from "three";
import { LayerTree } from "./layerTree.js";
const tie = (a, b) => a.index - b.index;
let seed = 1;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
function scene(n, kind) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const m = new THREE.Matrix4();
    const x = rnd() * 800,
      y = rnd() * 600;
    if (kind === "stack") m.makeTranslation(x, y, i * 2);
    else if (kind === "flat") m.makeTranslation(x, y, 0);
    else if (kind === "levels") m.makeTranslation(x, y, (i % 5) * 10);
    else
      m.makeTranslation(x, y, rnd() * 50).multiply(
        new THREE.Matrix4().makeRotationY(i % 10 === 0 ? rnd() - 0.5 : 0),
      );
    out.push({ m, depth: kind === "nested" ? i % 3 : 0 });
  }
  return out;
}
function run(tree, sc) {
  tree.begin();
  sc.forEach((s, i) => tree.add({ i }, s.depth, s.m, 100, 40));
  tree.build();
}
const view = new THREE.Vector3(400, 300, 1000);
const order = (tree) => {
  const o = [];
  tree.walk(view, (p) => o.push(p.layer.i + ":" + p.count));
  return o.join(",");
};
for (const kind of ["flat", "levels", "stack", "tilted"])
  for (const n of [50, 200, 800]) {
    seed = n;
    const sc = scene(n, kind);
    const res = {};
    for (const off of [true, false]) {
      globalThis.__NO_EARLY = off;
      const tree = new LayerTree({ tie });
      run(tree, sc);
      const reps = n >= 800 && off ? 1 : 5;
      const t = performance.now();
      for (let r = 0; r < reps; r++) run(tree, sc);
      res[off] = {
        ms: (performance.now() - t) / reps,
        o: order(tree),
        nodes: tree.nodes,
        pieces: tree.pieces.length,
      };
    }
    console.log(
      `${kind.padEnd(7)} n=${String(n).padStart(3)} nodes=${String(res[true].nodes).padStart(4)} pieces=${String(res[true].pieces).padStart(5)} before ${res[true].ms.toFixed(2).padStart(9)} ms  after ${res[false].ms.toFixed(2).padStart(8)} ms  same=${res[true].o === res[false].o && res[true].nodes === res[false].nodes}`,
    );
  }
