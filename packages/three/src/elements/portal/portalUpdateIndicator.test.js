import { describe, test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { InteractionContext, InteractionManager } from "../../interactions.js";
import {
  createPortal,
  drain,
  flushFrame,
  nextMacrotask,
  settle,
} from "../../test/portalHarness.js";
import { bindUpdateIndicator } from "./portalUpdateIndicator.js";

/**
 * An indicator over a state that has only what the binding reads.
 *
 * @param {import("./updateIndicator.js").UpdateIndicatorLook} [look]
 */
function bind(look = "border", delay = 0) {
  /** @type {Set<() => void>} */
  const callbacks = new Set();
  let read = 0;
  const draw = () => {
    for (const callback of [...callbacks]) {
      callback();
    }
  };
  const state = {
    containerObject: new THREE.Group(),
    containerElement: document.createElement("div"),
    loading: { get: () => false },
    pump: { progress: () => read },
    nodeToObject: new WeakMap(),
    requestFrames: (/** @type {() => void} */ callback) => {
      callbacks.add(callback);
      return () => callbacks.delete(callback);
    },
  };
  const bound = bindUpdateIndicator(
    /** @type {import("./portalState.js").PortalState} */ (/** @type {unknown} */ (state)),
    { look, delay },
    "world",
  );
  const quad = /** @type {THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>} */ (
    state.containerObject.children[0]
  );
  return {
    bound,
    frame: draw,
    fill: () => quad.material.uniforms.uProgress?.value,
    /** How far the pump says it has got. @param {number} progress */
    reads: (progress) => {
      read = progress;
    },
    click: () => state.containerElement.dispatchEvent(new Event("click")),
    /** Whether the indicator is up in the second of the next two frames. */
    comesUp: async () => {
      draw();
      await new Promise((resolve) => setTimeout(resolve, 5));
      draw();
      return quad.visible && quad.material.uniforms.uAlpha?.value > 0;
    },
    /** Whether the frame drawn now rings a press. */
    ringsPress: () => {
      draw();
      return quad.material.uniforms.uPress?.value.z === 1;
    },
  };
}

describe("bindUpdateIndicator", () => {
  test("shows an update a click began, and no other", async () => {
    const { bound, click, comesUp } = bind();
    bound.afterTick(false);
    assert.ok(!(await comesUp()), "no click");
    bound.afterTick(true);
    click();
    bound.afterTick(false);
    assert.ok(await comesUp(), "a click");
    bound.dispose();
  });

  test("a click whose update landed in one tick does not show the next", async () => {
    const { bound, click, comesUp } = bind();
    click();
    bound.afterTick(true);
    bound.afterTick(false);
    assert.ok(!(await comesUp()));
    bound.dispose();
  });

  test("a click while an update is being read shows it from there", async () => {
    const { bound, click, comesUp } = bind();
    bound.afterTick(false);
    click();
    bound.afterTick(false);
    assert.ok(await comesUp());
    bound.dispose();
  });

  test("a click in an update's fourth tick is judged by all four", (t) => {
    let now = 1000;
    t.mock.method(performance, "now", () => now);
    const { bound, click, frame, fill, reads } = bind("border", 150);
    const tick = (/** @type {number} */ progress) => {
      reads(progress);
      bound.afterTick(false);
      now += 60;
      frame();
    };
    // A click's update, shown.
    click();
    for (let i = 0; i < 10; i += 1) {
      tick(0.1);
    }
    const shown = fill();
    assert.ok(shown > 0.1);
    bound.afterTick(true);
    // A hover's, which a click finds with eight ticks of 60 ms to go.
    for (let i = 1; i <= 3; i += 1) {
      tick(i / 12);
    }
    assert.ok(fill() > shown, "closing");
    click();
    tick(4 / 12);
    assert.ok(fill() < shown, "started again");
    bound.dispose();
  });

  test("a click that began nothing is spent in the next frame", async () => {
    const { bound, click, comesUp } = bind();
    click();
    await nextMacrotask();
    await comesUp();
    bound.afterTick(false);
    assert.ok(!(await comesUp()));
    bound.dispose();
  });

  test("a click is not spent by the frame it was dispatched in", async () => {
    const { bound, click, comesUp, frame } = bind();
    click();
    // No microtask yet, so the observer has not been told of the change.
    frame();
    await nextMacrotask();
    bound.afterTick(false);
    assert.ok(await comesUp());
    bound.dispose();
  });

  test("rings the click that began the update", () => {
    const { bound, click, ringsPress } = bind("press");
    click();
    bound.afterTick(false);
    assert.ok(ringsPress());
    bound.dispose();
  });
});

/**
 * A page of a card in a panel, the card 20 px in and 10 down, with the rects
 * jsdom does not have.
 *
 * @param {(panel: {
 *   card: HTMLElement,
 *   root: HTMLElement,
 *   rects: Map<Element, number[]>,
 *   quad: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>,
 *   update: (change: () => void) => Promise<void>,
 *   land: () => Promise<void>,
 * }) => Promise<void>} run
 */
async function withPanel(run) {
  const originalRect = window.Element.prototype.getBoundingClientRect;
  /** @type {Map<Element, number[]>} */
  const rects = new Map();
  window.Element.prototype.getBoundingClientRect = function () {
    const [x, y, width, height] = rects.get(this) ?? [0, 0, 0, 0];
    return new window.DOMRect(x, y, width, height);
  };
  const root = document.createElement("div");
  root.innerHTML = "<div><p></p><p></p><p></p></div>";
  document.body.append(root);
  const card = /** @type {HTMLElement} */ (root.firstElementChild);
  rects.set(root, [0, 0, 400, 300]);
  rects.set(card, [20, 10, 200, 100]);
  const portal = createPortal(InteractionContext.set({}, new InteractionManager()), {
    root,
    budget: 0,
    updateIndicator: { delay: 0 },
  });
  const parent = new THREE.Group();
  portal.addTo(parent);
  try {
    const frame = async () => {
      flushFrame();
      await nextMacrotask();
    };
    await settle(portal);
    const quad = /** @type {THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>} */ (
      parent.getObjectByName("update-indicator")
    );
    await run({
      card,
      root,
      rects,
      quad,
      update: async (change) => {
        root.click();
        change();
        await nextMacrotask();
        await frame();
        await frame();
        assert.ok(root.hasAttribute("data-xr-busy"), "the update is still being read");
      },
      // To the last frame anything asks for, the indicator's fade included.
      land: drain,
    });
  } finally {
    portal.disconnect();
    root.remove();
    window.Element.prototype.getBoundingClientRect = originalRect;
  }
}

/** @param {THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>} quad */
const drawnBox = (quad) => {
  const margin = quad.material.uniforms.uMargin.value;
  const { elements } = quad.matrix;
  return [elements[12] + margin, elements[13] + margin, ...quad.material.uniforms.uSize.value];
};

describe("the click an update needs", () => {
  /** @param {HTMLElement} card */
  const changeUnasked = async (card) => {
    card.style.backgroundColor = "red";
    await nextMacrotask();
    for (let index = 0; index < 4; index++) {
      flushFrame();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  };

  test("is spent when it changed nothing, so a later change shows nothing", () =>
    withPanel(async ({ card, root, quad }) => {
      root.click();
      await nextMacrotask();
      flushFrame();
      await changeUnasked(card);
      assert.ok(root.hasAttribute("data-xr-busy"), "the update is still being read");
      assert.ok(!quad.visible);
    }));
});

describe("the surface the indicator is drawn round", () => {
  test("is the root, whole, when nothing is marked", () =>
    withPanel(async ({ card, quad, update }) => {
      await update(() => {
        card.style.backgroundColor = "red";
      });
      assert.deepStrictEqual(drawnBox(quad), [0, 0, 400, 300]);
      assert.deepStrictEqual(quad.material.uniforms.uRadii.value.toArray(), [12, 12, 12, 12]);
    }));

  test("a mark an update adds counts once that update has landed", () =>
    withPanel(async ({ card, quad, update, land }) => {
      await update(() => {
        card.toggleAttribute("data-xr-surface", true);
        card.style.borderTopLeftRadius = "7px";
      });
      assert.deepStrictEqual(drawnBox(quad), [0, 0, 400, 300]);
      await land();
      await update(() => {
        card.style.backgroundColor = "red";
      });
      assert.deepStrictEqual(drawnBox(quad), [20, 10, 200, 100]);
      assert.deepStrictEqual(quad.material.uniforms.uRadii.value.toArray(), [7, 0, 0, 0]);
    }));

  test("has the box on screen and the style of the page being read in", () =>
    withPanel(async ({ card, rects, quad, update, land }) => {
      await update(() => card.toggleAttribute("data-xr-surface", true));
      await land();
      await update(() => {
        rects.set(card, [20, 10, 200, 160]);
        card.style.height = "160px";
        card.style.setProperty("--xr-update-color", "#00ff00");
      });
      assert.deepStrictEqual(drawnBox(quad), [20, 10, 200, 100], "not the new height yet");
      assert.deepStrictEqual(quad.material.uniforms.uColor.value.toArray(), [0, 1, 0, 1]);
      await land();
      assert.deepStrictEqual(drawnBox(quad), [20, 10, 200, 160], "with the page it landed");
    }));

  test("is the root when what is marked is not drawn", () =>
    withPanel(async ({ card, rects, quad, update, land }) => {
      await update(() => {
        card.toggleAttribute("data-xr-surface", true);
        card.style.display = "none";
        rects.delete(card);
      });
      await land();
      await update(() => {
        card.after(document.createElement("p"), document.createElement("p"));
      });
      assert.deepStrictEqual(drawnBox(quad), [0, 0, 400, 300]);
      assert.deepStrictEqual(quad.material.uniforms.uRadii.value.toArray(), [12, 12, 12, 12]);
    }));

  test("one the update takes off the page is still framed, with the default look", () =>
    withPanel(async ({ card, root, quad, update, land }) => {
      await update(() => {
        card.toggleAttribute("data-xr-surface", true);
        card.style.setProperty("--xr-update-color", "#00ff00");
      });
      await land();
      await update(() => {
        root.append(document.createElement("p"), document.createElement("p"));
        card.remove();
      });
      assert.deepStrictEqual(drawnBox(quad), [20, 10, 200, 100]);
      const { uColor, uRadii } = quad.material.uniforms;
      assert.ok(uColor.value.x > 0.1 && uColor.value.z === 1, "light blue");
      assert.deepStrictEqual(uRadii.value.toArray(), [12, 12, 12, 12]);
    }));
});
