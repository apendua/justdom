import { describe, test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { bindUpdateIndicator } from "./portalUpdateIndicator.js";

/**
 * A panel's indicator over a state that has only what the binding reads,
 * with the update's figures in the test's hands.
 *
 * @param {import("./updateIndicator.js").UpdateIndicatorOptions} options
 */
function bind(options) {
  const work = { nodes: 0, pendingCount: 0, coldCount: 0 };
  let drawing = false;
  const state = {
    containerObject: new THREE.Group(),
    containerElement: document.createElement("div"),
    loading: { get: () => false },
    pump: { queuedNodes: () => work.nodes },
    channel: work,
    requestFrames: () => {
      drawing = true;
      return () => {
        drawing = false;
      };
    },
  };
  const bound = bindUpdateIndicator(
    /** @type {import("./portalState.js").PortalState} */ (/** @type {unknown} */ (state)),
    options,
    "world",
  );
  const click = () => state.containerElement.dispatchEvent(new Event("click"));
  return { work, bound, click, isDrawing: () => drawing };
}

describe("bindUpdateIndicator", () => {
  test("an update with less than minimumWork to read is not shown", () => {
    const { work, bound, isDrawing } = bind({ delay: 0, minimumWork: 100 });
    work.nodes = 9;
    work.pendingCount = 90;
    bound.afterTick(false);
    bound.afterTick(false);
    assert.ok(!isDrawing(), "99 of 100");
    work.pendingCount = 91;
    bound.afterTick(false);
    assert.ok(isDrawing(), "nodes and effects count together, as they are queued");
    bound.dispose();
  });

  test("onlyAfterPress shows an update a click began, and no other", () => {
    const { work, bound, click, isDrawing } = bind({ delay: 0, onlyAfterPress: true });
    work.pendingCount = 100;
    bound.afterTick(false);
    assert.ok(!isDrawing(), "nothing was pressed");
    bound.afterTick(true);
    click();
    bound.afterTick(false);
    assert.ok(isDrawing());
    bound.dispose();
  });

  test("a click is spent by its own update, though that is not shown", () => {
    const { work, bound, click, isDrawing } = bind({
      delay: 0,
      onlyAfterPress: true,
      minimumWork: 100,
    });
    click();
    work.pendingCount = 50;
    bound.afterTick(false);
    bound.afterTick(true);
    work.pendingCount = 200;
    bound.afterTick(false);
    assert.ok(!isDrawing(), "after an update under minimumWork");
    bound.afterTick(true);

    click();
    bound.afterTick(true);
    bound.afterTick(false);
    assert.ok(!isDrawing(), "after an update that landed in one tick");
    bound.dispose();
  });

  test("an update keeps its press however long it takes to reach minimumWork", (t) => {
    let now = 1000;
    t.mock.method(performance, "now", () => now);
    const { work, bound, click, isDrawing } = bind({
      delay: 0,
      onlyAfterPress: true,
      minimumWork: 100,
    });
    click();
    work.pendingCount = 50;
    bound.afterTick(false);
    now += 2000;
    work.pendingCount = 200;
    bound.afterTick(false);
    assert.ok(isDrawing());
    bound.dispose();
  });

  test("without either option any unfinished update is shown", () => {
    const { work, bound, isDrawing } = bind({ delay: 0 });
    work.pendingCount = 1;
    bound.afterTick(false);
    assert.ok(isDrawing());
    bound.dispose();
  });
});
