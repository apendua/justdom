/**
 * Every cache this package keeps per node is a `nodeCache()`
 * (`elements/mirror/nodeCaches.js`), so that `forgetNode` empties it when a
 * node passes to another panel, and the second panel does not find the
 * first one's signals under it.
 *
 * The test reads the sources under `src/elements/`, and the folders under
 * it, and fails on each map `unmarkedNodeMaps` finds
 * (`testing/nodeMaps.js`, which says what it reads and how a map that is
 * right to be plain says so). `justdom-three` holds its own sources to the
 * same rule with the same scan.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { unmarkedNodeMaps } from "../testing/nodeMaps.js";

const SRC = fileURLToPath(new URL("..", import.meta.url));
const DIRECTORIES = ["elements"];

/**
 * The modules under `directory`, in the folders under it too.
 *
 * @param {string} directory A path under `src/`.
 * @returns {string[]}
 */
function modulesIn(directory) {
  return readdirSync(join(SRC, directory), { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      return modulesIn(path);
    }
    return entry.name.endsWith(".js") && !entry.name.endsWith(".test.js") ? [path] : [];
  });
}

/** @returns {string[]} */
function sources() {
  return DIRECTORIES.flatMap(modulesIn);
}

test("the scan finds an unmarked map keyed by a node, in each form the package writes", () => {
  const source = [
    "/** @type {WeakMap<Element | Text, Derived<boolean>>} */",
    "const union = new WeakMap();",
    "/** @type {WeakMap<SVGElement, Derived<boolean>>} */",
    "const svg = new WeakMap();",
    "/**",
    " * A map with a doc.",
    " *",
    " * @type {WeakMap<PaintNode, number>}",
    " */",
    "const documented = new WeakMap();",
    "/** @type {WeakMap<Element, number>} */",
    "// Not a nodeCache: a reason that runs on",
    "// to a second line.",
    "const marked = new WeakMap();",
    "/** @type {WeakMap<Element, number>} */",
    "// A comment that is not a marker.",
    "// Not a nodeCache: on the second line, which does not count.",
    "const misplaced = new WeakMap();",
    "/** @type {WeakMap<THREE.Object3D, number>} */",
    "const object = new WeakMap();",
  ].join("\n");
  assert.deepEqual(unmarkedNodeMaps(source), [2, 4, 10, 18]);
});

test("the scan reads the folders under elements/ too", () => {
  // The mirror's split puts its caches in `elements/mirror/`.
  assert.ok(sources().includes(join("elements", "mirror", "geometryReads.js")));
});

test("a cache kept per node is a nodeCache, or says why not", () => {
  const found = sources().flatMap((file) =>
    unmarkedNodeMaps(readFileSync(join(SRC, file), "utf8")).map((line) => `${file}:${line}`),
  );
  assert.deepEqual(found, [], "use nodeCache(), or say why not above the declaration");
});
