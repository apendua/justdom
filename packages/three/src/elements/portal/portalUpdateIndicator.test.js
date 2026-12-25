import { describe, test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { bindUpdateIndicator } from "./portalUpdateIndicator.js";

/**
 * A `press` indicator over a state that has only what the binding reads.
 */
function bindPress() {
  let draw = () => {};
  const state = {
    containerObject: new THREE.Group(),
    containerElement: document.createElement("div"),
    loading: { get: () => false },
    pump: { queuedNodes: () => 1 },
    channel: null,
    requestFrames: (/** @type {() => void} */ callback) => {
      draw = callback;
      return () => {};
    },
  };
  const bound = bindUpdateIndicator(
    /** @type {import("./portalState.js").PortalState} */ (/** @type {unknown} */ (state)),
    { look: "press", delay: 0 },
    "world",
  );
  const quad = /** @type {THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>} */ (
    state.containerObject.children[0]
  );
  return {
    bound,
    click: () => state.containerElement.dispatchEvent(new Event("click")),
    /** Whether the frame drawn now rings a press. */
    ringsPress: () => {
      draw();
      return quad.material.uniforms.uPress?.value.z === 1;
    },
  };
}

describe("bindUpdateIndicator", () => {
  test("rings the click that began the update", () => {
    const { bound, click, ringsPress } = bindPress();
    click();
    bound.afterTick(false);
    assert.ok(ringsPress());
    bound.dispose();
  });

  test("a click whose update landed in one tick is not rung for the next", () => {
    const { bound, click, ringsPress } = bindPress();
    click();
    bound.afterTick(true);
    bound.afterTick(false);
    assert.ok(!ringsPress());
    bound.dispose();
  });
});
