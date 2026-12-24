/**
 * The scan behind the rule that a cache kept per node is a `nodeCache()`
 * (`elements/mirror/nodeCaches.js`): `forgetNode` empties every one of
 * those when a node passes to another panel, and a plain `WeakMap` keyed by
 * the node would hand the second panel the first one's signals.
 *
 * It reads a module's source for a `new WeakMap` whose type, in the comment
 * block straight above it, has a key that names a node (`Node`, `Text`, any
 * `…Node` or `…Element`, alone or in a union). A type written as a cast on
 * the initialiser is not read. A map that is right to be plain says why in
 * the run of `//` lines just above its declaration, whose first line starts
 * `// Not a nodeCache:`, such as a map that lives inside one call, or one
 * its owner empties itself.
 */

const NODE_KEYS = /@type \{WeakMap<[^,]*\b(\w*Node|\w*Element|Text)\b/;
const MARKER = /^\s*\/\/ Not a nodeCache: \S/;

/**
 * The lines, counted from 1, of each map in `source` that is keyed by a node
 * and neither a `nodeCache()` nor marked.
 *
 * @param {string} source
 * @returns {number[]}
 */
export function unmarkedNodeMaps(source) {
  const lines = source.split("\n");
  /** @type {number[]} */
  const found = [];
  lines.forEach((line, i) => {
    if (!line.includes("new WeakMap(")) {
      return;
    }
    // The run of `//` lines just above the declaration, where a marker is.
    let reason = i;
    while (reason > 0 && /^\s*\/\//.test(lines[reason - 1])) {
      reason -= 1;
    }
    // The comment block above that, which is where the type is written.
    let start = reason;
    while (start > 0 && /^\s*(\/\*\*|\*)/.test(lines[start - 1])) {
      start -= 1;
    }
    const block = lines.slice(start, i);
    if (block.some((text) => NODE_KEYS.test(text)) && !MARKER.test(lines[reason] ?? "")) {
      found.push(i + 1);
    }
  });
  return found;
}
