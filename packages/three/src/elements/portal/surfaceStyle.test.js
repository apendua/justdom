import { afterEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { findMarkedSurface, registerSurfaceProperties } from "./surfaceStyle.js";

describe("findMarkedSurface", () => {
  test("the first marked element in tree order, the root included", () => {
    const root = document.createElement("div");
    root.innerHTML = `<p></p><div id="a" data-xr-surface><i data-xr-surface></i></div>`;
    assert.strictEqual(findMarkedSurface(root), root.querySelector("#a"));
    root.setAttribute("data-xr-surface", "");
    assert.strictEqual(findMarkedSurface(root), root);
    assert.strictEqual(findMarkedSurface(document.createElement("div")), null);
  });
});

describe("registerSurfaceProperties", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "CSS");
  afterEach(() => {
    if (original) {
      Object.defineProperty(globalThis, "CSS", original);
    } else {
      Reflect.deleteProperty(globalThis, "CSS");
    }
  });
  /** @param {unknown} value */
  const stubCss = (value) =>
    Object.defineProperty(globalThis, "CSS", { configurable: true, value });

  test("registers each property once, as inherited and none until set", () => {
    /** @type {unknown[]} */
    const seen = [];
    stubCss({ registerProperty: (/** @type {unknown} */ definition) => seen.push(definition) });
    registerSurfaceProperties({ "--test-once": "length" });
    registerSurfaceProperties({ "--test-once": "length" });
    assert.deepStrictEqual(seen, [
      { name: "--test-once", syntax: "<length> | none", inherits: true, initialValue: "none" },
    ]);
  });

  test("goes on where registering throws, or is not there", () => {
    stubCss({
      registerProperty: () => {
        throw new Error("already registered");
      },
    });
    registerSurfaceProperties({ "--test-throws": "color" });
    stubCss(undefined);
    registerSurfaceProperties({ "--test-missing": "color" });
  });
});
