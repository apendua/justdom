import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, realpathSync } from "node:fs";
import { findPackageJSON } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

/** The widgets a page may show with no scene anywhere near it. */
const WIDGETS = ["dropdown", "scrollable", "keyboard"];

/**
 * The module a bare specifier names for the file that imports it, as a
 * bundler resolves it: the package is looked up from that file, not from
 * this one, so a package only a dependency depends on is found, and the
 * path inside it is taken from the `import` entry of its `exports`.
 *
 * @param {string} specifier A package's name, with or without a path.
 * @param {string} importer The importing file's URL.
 * @returns {string} A URL.
 */
function resolveBare(specifier, importer) {
  if (specifier.startsWith("node:")) {
    return specifier;
  }
  const manifest = findPackageJSON(specifier, importer);
  assert.ok(manifest, `${specifier} is not installed for ${importer}`);
  const name = specifier
    .split("/")
    .slice(0, specifier.startsWith("@") ? 2 : 1)
    .join("/");
  const subpath = `.${specifier.slice(name.length)}`;
  let target = JSON.parse(readFileSync(manifest, "utf8")).exports?.[subpath];
  while (target && typeof target === "object") {
    target = target.import ?? target.default;
  }
  assert.equal(typeof target, "string", `${name} exports no ${subpath} to import`);
  return new URL(target, pathToFileURL(realpathSync(manifest))).href;
}

/**
 * Every module `entry` loads, followed through relative imports and through
 * the packages it names, as specifiers: the relative ones resolved against
 * the importing file, the bare ones from the importing file too, as a
 * bundler resolves them. A
 * side-effect import, with no `from`, is followed too, since a bundler
 * keeps it. Read from source rather than imported, so that what is checked
 * is what a bundler would put in the page's chunk, not what happens to be
 * loaded.
 *
 * @param {string} entry A file URL.
 * @returns {Set<string>} The URLs of the modules: the `.js` files the walk
 *   read, and the ones it does not read, `node:` builtins and files that
 *   are not `.js`. A bare specifier that cannot be resolved throws.
 */
function importGraph(entry) {
  /** @type {Set<string>} */
  const seen = new Set();
  /** @param {string} url */
  const visit = (url) => {
    if (seen.has(url)) {
      return;
    }
    seen.add(url);
    if (!url.startsWith("file:") || !url.endsWith(".js")) {
      return;
    }
    const source = readFileSync(fileURLToPath(url), "utf8");
    for (const [, specifier] of source.matchAll(
      /^(?:import|export)\s(?:[^;"']*?\sfrom\s*)?["']([^"']+)["']/gm,
    )) {
      visit(specifier.startsWith(".") ? new URL(specifier, url).href : resolveBare(specifier, url));
    }
  };
  visit(entry);
  return seen;
}

test("the widgets a page shows load no three.js and no scene", () => {
  // A dropdown, a scrolling list or a keyboard on a page that may never
  // open a session asks justdom-three at most which panel it is in and how to
  // scroll, which is the page's side of justdom-three, not the renderer's.
  for (const widget of WIDGETS) {
    const graph = [...importGraph(new URL(`./${widget}.js`, import.meta.url).href)];
    const three = graph.filter((url) => /\/node_modules\/three\/(src|build)\//.test(url));
    assert.deepEqual(three, [], `${widget}.js reaches three.js`);
    const scene = graph.filter((url) => url === import.meta.resolve("justdom-three"));
    assert.deepEqual(scene, [], `${widget}.js reaches justdom-three's scene`);
  }
});

test("a page that imports them from the package bundles no three.js", async () => {
  // The package's entry also exports the diagnostics, which do import three.js
  // and justdom-three's scene. A bundler leaves them out of a page that does
  // not use them only because the package says it has no side effects.
  const result = await build({
    stdin: {
      contents: `import { ${WIDGETS.join(", ")} } from "./src/index.js";
        console.log(${WIDGETS.join(", ")});`,
      resolveDir: fileURLToPath(new URL("..", import.meta.url)),
    },
    bundle: true,
    format: "esm",
    write: false,
    logLevel: "silent",
  });
  const bundle = result.outputFiles[0].text;
  assert.ok(bundle.includes("aria-expanded"), "the bundle is the widgets'");
  assert.ok(!bundle.includes("WebGLRenderer"), "the bundle carries three.js's renderer");
});
