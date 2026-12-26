import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { Object3D } from "three";
import { Derived, Effect, Signal, UpdateChannel, withChannel } from "justdom-signal";
import { createPortalPump, MAX_BUILD_WAIT, MAX_COMMIT_WAIT } from "./portalPump.js";
import { countNodesLeft } from "./portalNodes.js";
import { fakeClock } from "justdom-mirror/testing";

/** A stand-in for a DOM node: the pump only keeps and hands them back. */
const fakeNode = () => /** @type {Node} */ (/** @type {unknown} */ ({}));

/**
 * A mount of a thousand nodes, each queuing the next as it is built: a node
 * a frame at a zero budget, so sixteen seconds of building fed by nothing
 * from the page. It takes `performance.now` with `fakeClock`, and gives it
 * back in `dispose`.
 *
 * @param {(node: Node) => void} [onBuild] Called with each node before it is
 *   built, while `built` still counts the ones before it.
 */
function chainedMount(onBuild = () => {}) {
  const channel = new UpdateChannel({
    name: "pump-test",
    manual: true,
    atomic: true,
    maxStalePasses: Infinity,
  });
  let built = 0;
  let queued = fakeNode();
  /** @type {{ tick: (deadline: number) => boolean } | undefined} */
  let ticker;
  const pump = createPortalPump({
    channel,
    // A scheduler that keeps the pump it is handed, so the test can tick it.
    scheduler: {
      schedule: (handed) => {
        ticker = handed;
      },
      remove: () => {},
    },
    priority: 0,
    buildNode: (node) => {
      onBuild(node);
      built += 1;
      if (built < 1000) {
        queued = fakeNode();
        pump.enqueue(queued);
      }
      return true;
    },
    onCommit: () => true,
    onSettled: () => {},
    afterTick: () => {},
  });
  // Taken last, once nothing left here can throw and strand it.
  const clock = fakeClock();
  pump.enqueue(queued);
  pump.schedule();
  return {
    pump,
    /** How many of the chain's nodes have been built. */
    get built() {
      return built;
    },
    /** The chain's node waiting in the queue. */
    get queued() {
      return queued;
    },
    /** One frame: the clock moves on 16 ms and the pump ticks. */
    frame() {
      clock.advance(16);
      /** @type {{ tick: (deadline: number) => boolean }} */ (ticker).tick(clock.now());
    },
    dispose() {
      pump.dispose();
      clock.restore();
    },
  };
}

describe("portal pump", () => {
  test("a node from the page right after a build threw still counts as an arrival", () => {
    // What the pump queues while it builds is the build's own, and only what
    // arrives from the page counts towards `MAX_BUILD_WAIT`. A build that
    // throws must not leave the pump believing it is still building, or a
    // node the page adds before the next build would be taken for the
    // build's own, and the bound would not land the panel for it. Past the
    // bound the mount queues one node whose build throws.
    const THROWS_AT = Math.ceil(MAX_BUILD_WAIT / 16) + 5;
    const bad = fakeNode();
    const chain = chainedMount((node) => {
      if (node === bad) {
        throw new Error("a component whose setup throws");
      }
      if (chain.built === THROWS_AT - 1) {
        chain.pump.enqueue(bad);
      }
    });
    try {
      let threw = false;
      for (let frame = 0; frame < 1100 && chain.built < 1000; frame++) {
        try {
          chain.frame();
        } catch {
          threw = true;
          // The page adds one node before the next frame.
          chain.pump.enqueue(fakeNode());
          const before = chain.built;
          chain.frame();
          chain.frame();
          assert.ok(
            chain.built - before > 2,
            `the bound built what was queued at once, built ${chain.built - before} in two frames`,
          );
          break;
        }
      }
      assert.ok(threw, "the build threw past the bound");
    } finally {
      chain.dispose();
    }
  });

  test("a node the page adds again while it is queued is not an arrival", () => {
    // A list re-sorted on a timer moves a row still queued: the observer
    // reports it added again, and the pump already holds it. Nothing new
    // joins the queue, so the mount is still fed only by its own content and
    // keeps its budget past `MAX_BUILD_WAIT`.
    const chain = chainedMount();
    try {
      let most = 0;
      for (let frame = 0; frame < 1100 && chain.built < 1000; frame++) {
        chain.pump.enqueue(chain.queued);
        const before = chain.built;
        chain.frame();
        most = Math.max(most, chain.built - before);
      }
      assert.equal(chain.built, 1000, "the mount finished");
      assert.equal(most, 1, `one node a frame throughout, at most ${most}`);
    } finally {
      chain.dispose();
    }
  });

  test("a commit the bound forces is reported, and one that lands on its own is not", () => {
    // Outlines mode flashes a panel whose commit had to be forced, so the
    // pump says when it forces one. Two effects on an atomic channel with no
    // budget: a frame reads one of them, and a signal both read, written
    // before every frame, undoes that reading. The channel empties only when
    // `MAX_COMMIT_WAIT` runs out.
    const channel = new UpdateChannel({
      name: "pump-test",
      manual: true,
      atomic: true,
      maxStalePasses: Infinity,
    });
    const source = Signal.of(0);
    const effects = withChannel(channel, () => [
      new Effect(() => source.get()),
      new Effect(() => source.get()),
    ]);
    /** @type {{ tick: (deadline: number) => boolean } | undefined} */
    let ticker;
    let forced = 0;
    const pump = createPortalPump({
      channel,
      scheduler: {
        schedule: (handed) => {
          ticker = handed;
        },
        remove: () => {},
      },
      priority: 0,
      buildNode: () => true,
      onCommit: () => true,
      onForced: () => {
        forced += 1;
      },
      onSettled: () => {},
      afterTick: () => {},
    });
    const clock = fakeClock();
    try {
      const frame = () => {
        clock.advance(16);
        /** @type {{ tick: (deadline: number) => boolean }} */ (ticker).tick(clock.now());
      };
      source.set(1);
      pump.schedule();
      let frames = 0;
      while (frames < 200 && forced === 0) {
        frame();
        source.set(source.get() + 1);
        frames += 1;
      }
      assert.equal(forced, 1, "the bound forced a commit");
      assert.ok(
        frames * 16 >= MAX_COMMIT_WAIT - 2 * 16,
        `and only once the wait ran out, after ${frames} frames`,
      );
      // Left alone, the channel empties within a frame or two, unforced.
      for (let i = 0; i < 4; i++) {
        frame();
      }
      assert.equal(forced, 1, "a commit that lands on its own is not reported");
    } finally {
      for (const effect of effects) {
        effect.dispose();
      }
      pump.dispose();
      clock.restore();
    }
  });
});

/**
 * A pump over a page in `root`, whose nodes and effects take what `costs`
 * says, in ms, by a clock of its own. The first effect read after a node
 * takes `layout` more, as the page lays the new node out for it. A tick past
 * its deadline still builds one node and reads one effect, so `frame(0)` is
 * one step.
 */
function costedPump() {
  const clock = fakeClock();
  const channel = new UpdateChannel({
    name: "pump-test",
    manual: true,
    atomic: true,
    maxStalePasses: Infinity,
  });
  const source = Signal.of(0);
  const costs = { node: 0, effect: 0, layout: 0 };
  let laidOut = true;
  /** @type {Effect[]} */
  const effects = [];
  const root = document.createElement("div");
  const state = /** @type {import("./portalState.js").PortalState} */ (
    /** @type {unknown} */ ({ containerElement: root, nodeToObject: new WeakMap([[root, {}]]) })
  );
  /** @type {{ tick: (deadline: number) => boolean } | undefined} */
  let ticker;
  const pump = createPortalPump({
    channel,
    scheduler: {
      schedule: (handed) => {
        ticker = handed;
      },
      remove: () => {},
    },
    priority: 0,
    buildNode: (node) => {
      clock.advance(costs.node);
      laidOut = false;
      state.nodeToObject.set(node, new Object3D());
      node.childNodes.forEach((child) => pump.enqueue(child));
      return true;
    },
    nodesLeft: (node) => countNodesLeft(state, node),
    onCommit: () => true,
    onSettled: () => {},
    afterTick: () => {},
  });
  return {
    pump,
    root,
    costs,
    clock,
    channel,
    /**
     * Effects on what `change` changes. Answers what changes them alone.
     *
     * @param {number} count
     */
    addEffects(count) {
      const own = Signal.of(0);
      withChannel(channel, () => {
        for (let index = 0; index < count; index++) {
          const read = new Derived(() => {
            clock.advance(costs.effect + (laidOut ? 0 : costs.layout));
            laidOut = true;
            return source.get() + own.get();
          });
          effects.push(new Effect(() => read.get()));
        }
      });
      return () => {
        own.set(own.get() + 1);
        pump.schedule();
      };
    },
    /** Cool every effect, as an update that changes them all does. */
    change() {
      source.set(source.get() + 1);
      pump.schedule();
    },
    /** @param {number} budget */
    frame(budget) {
      return /** @type {{ tick: (deadline: number) => boolean }} */ (ticker).tick(
        clock.now() + budget,
      );
    },
    dispose() {
      for (const effect of effects) {
        effect.dispose();
      }
      pump.dispose();
      clock.restore();
    },
  };
}

/** Lists of `rows` rows of a cell each: `1 + 2 * rows` nodes. @param {number} rows */
function list(rows) {
  const top = document.createElement("ul");
  for (let index = 0; index < rows; index++) {
    top.append(document.createElement("li"));
    top.lastElementChild?.append(document.createElement("b"));
  }
  return top;
}

describe("how far the pump has got", () => {
  test("counts what is under a queued node, not only what is queued", () => {
    const panel = costedPump();
    try {
      panel.costs.node = 10;
      const top = list(10);
      panel.root.append(top);
      panel.pump.enqueue(top);
      panel.pump.schedule();
      assert.equal(panel.pump.progress(), 0, "nothing done yet");
      for (let done = 1; done < 21; done++) {
        panel.frame(0);
        assert.ok(Math.abs(panel.pump.progress() - done / 21) < 1e-9, `${done} of 21`);
      }
    } finally {
      panel.dispose();
    }
  });

  test("counts a node queued under a queued one once", () => {
    const panel = costedPump();
    try {
      panel.costs.node = 10;
      const first = document.createElement("i");
      const top = list(4);
      panel.root.append(first, top);
      panel.pump.enqueue(first);
      panel.pump.enqueue(top);
      // The page put these in after their parent, so the observer has a
      // record of each.
      top.childNodes.forEach((row) => panel.pump.enqueue(row));
      panel.pump.schedule();
      panel.frame(0);
      assert.ok(Math.abs(panel.pump.progress() - 1 / 10) < 1e-9);
    } finally {
      panel.dispose();
    }
  });

  test("does not count what the page took out, nor what is built already", () => {
    const panel = costedPump();
    try {
      panel.costs.node = 10;
      const gone = list(10);
      const kept = document.createElement("ul");
      panel.root.append(gone, kept);
      panel.pump.enqueue(gone);
      panel.pump.enqueue(kept);
      panel.pump.schedule();
      // Built, with its rows queued, and out again.
      panel.frame(0);
      gone.remove();
      assert.ok(Math.abs(panel.pump.progress() - 1 / 2) < 1e-9, "taken out");
      // Back under one that is not built: its rows count, as they were
      // queued, and it does not.
      kept.append(gone);
      assert.ok(Math.abs(panel.pump.progress() - 1 / 22) < 1e-9, "built");
    } finally {
      panel.dispose();
    }
  });

  test("a small update does not outweigh a large one in what an effect costs", () => {
    const panel = costedPump();
    try {
      const land = () => {
        while (!panel.frame(9)) {
          // Read on.
        }
      };
      panel.addEffects(1000);
      panel.costs.effect = 0.1;
      panel.change();
      land();
      // A hover: a few effects that cost thirty times as much each.
      const hovered = panel.addEffects(20);
      panel.costs.effect = 3;
      hovered();
      land();
      // 100 ms to read, and 210 to build.
      panel.costs.effect = 0.1;
      panel.costs.node = 10;
      const top = list(10);
      panel.root.append(top);
      panel.pump.enqueue(top);
      panel.change();
      for (let index = 0; index < 20; index++) {
        panel.frame(0);
      }
      const progress = panel.pump.progress();
      assert.ok(progress > 0.5, `20 of 21 nodes: ${progress}`);
    } finally {
      panel.dispose();
    }
  });

  test("goes by this update's own costs once it has some", () => {
    const panel = costedPump();
    try {
      const page = (/** @type {number} */ rows) => {
        const top = list(rows);
        panel.root.append(top);
        panel.pump.enqueue(top);
        panel.pump.schedule();
      };
      panel.costs.node = 1;
      page(50);
      while (!panel.frame(9)) {
        // Build on.
      }
      panel.costs.node = 10;
      page(10);
      for (let index = 0; index < 10; index++) {
        panel.frame(0);
      }
      const progress = panel.pump.progress();
      assert.ok(progress < 0.65, `10 of 21 nodes: ${progress}`);
    } finally {
      panel.dispose();
    }
  });

  test("the tick that ends the build past its deadline does not price the reading", () => {
    const panel = costedPump();
    try {
      panel.addEffects(100);
      panel.costs.effect = 1;
      panel.change();
      while (!panel.frame(9)) {
        // Read on.
      }
      panel.costs.node = 10;
      panel.costs.layout = 40;
      const top = list(1);
      panel.root.append(top);
      panel.pump.enqueue(top);
      panel.change();
      panel.frame(0);
      panel.frame(0);
      const before = panel.pump.progress();
      panel.frame(0);
      const after = panel.pump.progress();
      assert.ok(after > before, `${before} to ${after}`);
    } finally {
      panel.dispose();
    }
  });

  test("weighs nodes and effects by what each has cost", () => {
    const panel = costedPump();
    try {
      // An update that only reads, which teaches what an effect costs.
      panel.addEffects(100);
      panel.costs.effect = 1;
      panel.change();
      while (!panel.frame(9)) {
        // Read on.
      }
      // Then one that also builds 21 nodes at 50 ms. What is left to read
      // is a tenth of a second and what is left to build a whole one.
      panel.costs.node = 50;
      const top = list(10);
      panel.root.append(top);
      panel.pump.enqueue(top);
      panel.change();
      for (let index = 0; index < 11; index++) {
        panel.frame(0);
      }
      const halfway = panel.pump.progress();
      assert.ok(halfway > 0.4 && halfway < 0.6, `half built: ${halfway}`);
      while (panel.channel.coldCount > 50) {
        panel.frame(0);
      }
      const reading = panel.pump.progress();
      assert.ok(reading > 0.9 && reading < 1, `half read: ${reading}`);
    } finally {
      panel.dispose();
    }
  });

  test("counts no more reading than there is time for before the pump lands it", () => {
    const panel = costedPump();
    try {
      // 20 s of reading, in ticks of 10 ms and frames of 40.
      panel.addEffects(2000);
      panel.costs.effect = 10;
      panel.change();
      let took = 0;
      let halfway = 0;
      while (!panel.frame(0)) {
        panel.clock.advance(30);
        took += 40;
        if (took === 520) {
          halfway = panel.pump.progress();
        }
      }
      assert.ok(took > 1000 && took < 1100, `landed by the bound, after ${took} ms`);
      assert.ok(Math.abs(halfway - 0.5) < 0.03, `half the time: ${halfway}`);
    } finally {
      panel.dispose();
    }
  });

  test("counts the layout a new node costs as building", () => {
    const panel = costedPump();
    try {
      panel.addEffects(100);
      panel.costs.effect = 1;
      panel.change();
      while (!panel.frame(9)) {
        // Read on.
      }
      panel.costs.node = 10;
      panel.costs.layout = 40;
      const top = list(10);
      panel.root.append(top);
      panel.pump.enqueue(top);
      panel.change();
      for (let index = 0; index < 5; index++) {
        panel.frame(0);
      }
      const progress = panel.pump.progress();
      assert.ok(progress > 0.18 && progress < 0.26, `5 of 21 nodes: ${progress}`);
    } finally {
      panel.dispose();
    }
  });

  test("starts again with the next update", () => {
    const panel = costedPump();
    try {
      panel.addEffects(20);
      panel.costs.effect = 5;
      for (let update = 0; update < 2; update++) {
        panel.change();
        panel.frame(0);
        assert.ok(panel.pump.progress() < 0.2, `${panel.pump.progress()}`);
        while (!panel.frame(0)) {
          // Read on.
        }
      }
    } finally {
      panel.dispose();
    }
  });
});
