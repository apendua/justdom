import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { gateStats, Signal } from "justdom-signal";
import { nodeDerived, probedRead } from "./records.js";

describe("node read labels", () => {
  test("while the gate stats count, a node read is labelled by the read that built it", () => {
    const node = document.createElement("div");
    const source = new Signal({ value: 1 });
    gateStats.counting = true;
    try {
      const getSample = () => nodeDerived(node, () => source.get());
      const getProbed = () => probedRead(node, () => source.get());
      assert.equal(/** @type {any} */ (getSample()).gateLabel, "getSample");
      assert.equal(/** @type {any} */ (getProbed()).gateLabel, "getProbed");
    } finally {
      gateStats.counting = false;
    }
  });

  test("and otherwise is not", () => {
    const node = document.createElement("div");
    const read = nodeDerived(node, () => 1);
    assert.equal(Object.hasOwn(read, "gateLabel"), false);
  });
});
