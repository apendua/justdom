/**
 * What the package's modules import, read from the source: every
 * `import … from`, `export … from`, `import "…"` and `import(…)` outside a
 * comment. A type named in a JSDoc comment is not an import at run time and
 * is not read.
 *
 * Two rules are held. A module imports no package but `justdom-signal`,
 * which is what lets a page with no scene, and no three.js, use the
 * package. And no import closes a cycle: a cycle runs only while every
 * module on it uses the others' exports at call time, and the next
 * top-level use reads an uninitialised binding.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, posix, relative } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Every module under `src/` that is not a test or test support. `testing/`
 * is read too: a package built on this one loads it.
 *
 * @returns {string[]} Paths under `src/`, with `/`.
 */
function modules() {
  /** @type {string[]} */
  const found = [];
  /** @param {string} dir */
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "test") {
          walk(path);
        }
      } else if (
        entry.name.endsWith(".js") &&
        !entry.name.endsWith(".test.js") &&
        !entry.name.endsWith(".bench.js")
      ) {
        found.push(relative(SRC, path).split("\\").join("/"));
      }
    }
  };
  walk(SRC);
  return found.sort();
}

/**
 * What `file` imports at run time, as written.
 *
 * @param {string} file A path under `src/`.
 * @returns {string[]}
 */
function specifiersOf(file) {
  const source = readFileSync(join(SRC, file), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
  const pattern = /(?:\bfrom|\bimport\s*\(?)\s*["'`]([^"'`\n]+)["'`]/g;
  return [...source.matchAll(pattern)].map((match) => match[1]);
}

const files = modules();
/** @type {Map<string, string[]>} Each module's imports of other modules here. */
const graph = new Map();
/** @type {string[]} As `module -> package`. */
const packages = [];
for (const file of files) {
  /** @type {Set<string>} */
  const targets = new Set();
  for (const specifier of specifiersOf(file)) {
    if (specifier.startsWith(".")) {
      targets.add(posix.normalize(posix.join(posix.dirname(file), specifier)));
    } else if (!specifier.startsWith("node:") || !file.startsWith("testing/")) {
      const [scope, name] = specifier.split("/");
      packages.push(`${file} -> ${scope.startsWith("@") ? `${scope}/${name}` : scope}`);
    }
  }
  graph.set(file, [...targets].sort());
}

test("every import of a module here resolves", () => {
  assert.ok(files.includes("elements/mirror.js"), "the walk found the package's modules");
  for (const [file, imports] of graph) {
    for (const target of imports) {
      assert.ok(graph.has(target), `${file} imports ${target}, which is not a module here`);
    }
  }
});

test("no module imports a package but justdom-signal", () => {
  // What stands a page up for a test (`testing/`) may use Node's own
  // modules besides; nothing a page loads may.
  assert.deepEqual(
    packages.filter((line) => !line.endsWith(" -> justdom-signal")),
    [],
  );
});

test("no import closes a cycle", () => {
  /** @type {string[]} */
  const cycles = [];
  /** @type {Set<string>} */
  const done = new Set();
  /** @type {string[]} */
  const path = [];
  /** @param {string} file */
  const visit = (file) => {
    const at = path.indexOf(file);
    if (at !== -1) {
      cycles.push([...path.slice(at), file].join(" -> "));
      return;
    }
    if (done.has(file)) {
      return;
    }
    path.push(file);
    for (const target of graph.get(file) ?? []) {
      visit(target);
    }
    path.pop();
    done.add(file);
  };
  files.forEach(visit);
  assert.deepEqual(cycles, []);
});
