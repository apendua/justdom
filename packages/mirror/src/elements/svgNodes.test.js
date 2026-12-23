import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { findSvgElement, isSvgElement, isSvgRoot, SVG_NAMESPACE as SVG_NS } from "./svgNodes.js";

describe("SVG nodes", () => {
  test("isSvgRoot tells the outermost <svg> from a nested one", () => {
    const outer = document.createElementNS(SVG_NS, "svg");
    const inner = document.createElementNS(SVG_NS, "svg");
    const rect = document.createElementNS(SVG_NS, "rect");
    const div = document.createElement("div");
    div.appendChild(outer);
    outer.appendChild(inner);
    inner.appendChild(rect);
    assert.equal(isSvgRoot(outer), true);
    assert.equal(isSvgRoot(inner), false);
    assert.equal(isSvgRoot(rect), false);
    assert.equal(isSvgRoot(div), false);
    assert.equal(isSvgElement(rect), true);
    assert.equal(isSvgElement(div), false);
  });

  test("findSvgElement finds an SVG element by its id, of the kind asked for", () => {
    const root = document.createElementNS(SVG_NS, "svg");
    const marker = document.createElementNS(SVG_NS, "marker");
    marker.id = "found-marker";
    const g = document.createElementNS(SVG_NS, "g");
    g.id = "not-a-marker";
    const div = document.createElement("div");
    div.id = "not-svg";
    root.append(marker, g);
    document.body.append(root, div);
    assert.equal(findSvgElement(root, "found-marker", "marker"), marker);
    assert.equal(findSvgElement(root, "not-a-marker", "marker"), null);
    assert.equal(findSvgElement(root, "not-a-marker"), g, "any kind");
    assert.equal(findSvgElement(root, "not-svg"), null);
    assert.equal(findSvgElement(root, "missing"), null);
    assert.equal(findSvgElement(root, null), null);
    root.remove();
    div.remove();
  });
});
