/**
 * Every cache the package keeps per node is a `nodeCache()` of
 * `justdom-mirror`, so that `forgetNode` empties it when a node passes to
 * another panel, and the second panel does not find the first one's
 * signals under it.
 *
 * The test reads the sources under `src/elements/` and `src/svg/`, and the
 * folders under them, and fails on each map `unmarkedNodeMaps` of
 * `justdom-mirror/testing` finds: a `new WeakMap` typed with a key that
 * names a node, and not marked `// Not a nodeCache:` with its reason. The
 * mirror holds its own sources to the same rule, and tests the scan.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { unmarkedNodeMaps } from "justdom-mirror/testing";

const SRC = fileURLToPath(new URL("..", import.meta.url));
const DIRECTORIES = ["elements", "svg"];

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

test("the scan reads the folders under elements/ too", () => {
  assert.ok(sources().includes(join("elements", "paint", "paintLayers.js")));
});

test("a cache kept per node is a nodeCache, or says why not", () => {
  const found = sources().flatMap((file) =>
    unmarkedNodeMaps(readFileSync(join(SRC, file), "utf8")).map((line) => `${file}:${line}`),
  );
  assert.deepEqual(found, [], "use nodeCache(), or say why not above the declaration");
});
