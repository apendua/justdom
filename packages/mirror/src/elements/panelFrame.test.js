import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

// What a frame measures is tested with a panel drawn from it, in
// `justdom-three`. What is held here is who may measure.
describe("client rects", () => {
  test("are read by panelFrame.js and by no other module", () => {
    // Every rect a panel is measured from has to be divided by the scale
    // the page draws the panel at. A read anywhere else skips that, the
    // way sixteen reads did before the frame existed.
    const allowed = new Set(["panelFrame.js"]);
    const src = new URL("../", import.meta.url);
    /** @type {string[]} */
    const readers = [];
    /** @param {URL} dir */
    function walk(dir) {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const url = new URL(entry.name + (entry.isDirectory() ? "/" : ""), dir);
        if (entry.isDirectory()) {
          if (entry.name !== "test" && entry.name !== "testing") {
            walk(url);
          }
        } else if (
          entry.name.endsWith(".js") &&
          !entry.name.endsWith(".test.js") &&
          !entry.name.endsWith(".bench.js") &&
          !allowed.has(entry.name) &&
          /\.(getBoundingClientRect|getClientRects)\b/.test(readFileSync(url, "utf8"))
        ) {
          readers.push(url.pathname.slice(src.pathname.length));
        }
      }
    }
    walk(src);
    assert.ok(
      /\.getBoundingClientRect\b/.test(
        readFileSync(new URL("./panelFrame.js", import.meta.url), "utf8"),
      ),
      "the scan would find a read",
    );
    assert.deepEqual(readers, []);
  });
});
