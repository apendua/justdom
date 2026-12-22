import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { Signal, Derived, Effect, batch, defaultChannel, gateStats, onCleanup } from "./index.js";
import UpdateChannel from "./UpdateChannel.js";

/**
 * A manual channel with a clock driven by hand, so a budget test cuts where
 * it says it does.
 *
 * @param {object} [options]
 * @param {boolean} [options.atomic]
 * @param {string} [options.name]
 */
function makeChannel({ atomic = false, name = "panel" } = {}) {
  const clock = { time: 0 };
  const channel = new UpdateChannel({
    name,
    order: 1,
    manual: true,
    atomic,
    now: () => clock.time,
  });
  return { channel, clock };
}

describe("Derived with a gate", () => {
  it("refuses a channel that drains of its own accord", () => {
    assert.throws(() => new Derived(() => 1, { gate: defaultChannel }), TypeError);
  });

  it("holds the mark, and tells its readers only once its channel resolves it", () => {
    const { channel } = makeChannel();
    const source = new Signal({ value: 1 });
    const gate = new Derived(() => source.get() * 2, { gate: channel });
    const below = new Derived(() => gate.get() + 1);
    /** @type {number[]} */
    const seen = [];
    const effect = new Effect(() => seen.push(below.get()), { channel });
    channel.flush();
    assert.deepEqual(seen, [3]);

    source.set(2);
    // The gate waits in the lane; nothing below it was marked.
    assert.equal(channel.pendingCount, 1);
    assert.equal(gate.gatePending, true);
    assert.equal(effect.queued, false);

    channel.flush();
    assert.equal(gate.gatePending, false);
    assert.deepEqual(seen, [3, 5]);
    effect.dispose();
  });

  it("sets aside what a gate's new value replaces until the atomic sweep, as a warm does", () => {
    const { channel } = makeChannel({ atomic: true });
    /** @type {string[]} */
    const log = [];
    const source = new Signal({ value: 1 });
    const gate = new Derived(
      () => {
        const value = source.get();
        onCleanup(() => log.push(`dispose ${value}`));
        return { value };
      },
      { gate: channel },
    );
    const effect = new Effect(() => log.push(`draw ${gate.get().value}`), { channel });
    channel.flush();
    source.set(2);
    assert.equal(channel.warm(), true);
    // Warm, and not committed: the effect still draws with the first value.
    assert.deepEqual(log, ["draw 1"]);
    channel.flush();
    assert.deepEqual(log, ["draw 1", "draw 2", "dispose 1"]);
    effect.dispose();
  });

  it("runs the teardown of an equal run at once, under the atomic hold", () => {
    const { channel } = makeChannel({ atomic: true });
    /** @type {string[]} */
    const log = [];
    const source = new Signal({ value: 1 });
    const gate = new Derived(
      () => {
        const value = source.get();
        onCleanup(() => log.push(`dispose ${value}`));
        return value > 0;
      },
      { gate: channel },
    );
    const effect = new Effect(() => log.push(`draw ${gate.get()}`), { channel });
    channel.flush();
    source.set(2);
    assert.equal(channel.warm(), true);
    // Equal: the old value is kept, and the run that came out equal is
    // discarded with its teardown, which nothing holds.
    assert.deepEqual(log, ["draw true", "dispose 2"]);
    effect.dispose();
  });

  it("evaluates a child its queued owner is about to let go of, on an atomic lane, as a plain child is in the warm", () => {
    // The gate phase has the warm's exposure, no more: both resolve what
    // the lane's effects read before any of them runs, so a child read by
    // an effect whose owner is about to dispose it is evaluated against
    // the data that owner is letting go of. The failure stays with the
    // node, and the owner's run disposes it unread.
    for (const gated of [false, true]) {
      const { channel } = makeChannel({ atomic: true });
      const alive = new Signal({ value: true });
      const data = new Signal({ value: /** @type {{ x: number } | null} */ ({ x: 1 }) });
      let evaluations = 0;
      const owner = new Effect(
        () => {
          if (!alive.get()) {
            return;
          }
          const child = new Derived(
            () => {
              evaluations += 1;
              return /** @type {{ x: number }} */ (data.get()).x;
            },
            gated ? { gate: channel } : {},
          );
          const reader = new Effect(() => void child.get(), { channel });
          onCleanup(() => reader.dispose());
        },
        { channel },
      );
      channel.flush();
      evaluations = 0;
      // The owner is marked first, so it runs first and disposes the reader
      // before the reader's turn.
      batch(() => {
        alive.set(false);
        data.set(null);
      });
      channel.flush();
      assert.equal(evaluations, 1, gated ? "gated" : "plain");
      assert.equal(channel.pendingCount, 0);
      owner.dispose();
    }
  });

  it("lets go of what a gate resolved mid-sweep set aside when only readers outside the lane heard it", () => {
    const { channel } = makeChannel({ atomic: true });
    /** @type {string[]} */
    const log = [];
    const kick = new Signal({ value: 0 });
    const source = new Signal({ value: 1 });
    const gate = new Derived(
      () => {
        const value = source.get();
        onCleanup(() => log.push(`dispose ${value}`));
        return { value };
      },
      { gate: channel },
    );
    const outside = new Effect(() => log.push(`draw ${gate.get().value}`));
    // The lane's one task moves the gate; the sweep resolves it after the
    // task, and nothing of the lane reads it.
    const task = new Effect(
      () => {
        const value = kick.get();
        if (value > 0) {
          source.set(value + 1);
        }
      },
      { channel },
    );
    channel.flush();
    kick.set(1);
    channel.flush();
    assert.ok(log.includes("dispose 1"), log.join(", "));
    outside.dispose();
    task.dispose();
  });

  it("lets go of what an equal gate resolved mid-sweep stopped reading", () => {
    const { channel } = makeChannel({ atomic: true });
    /** @type {string[]} */
    const log = [];
    const kick = new Signal({ value: 0 });
    const on = new Signal({ value: true });
    const inner = new Derived(() => {
      onCleanup(() => log.push("dispose inner"));
      return 0;
    });
    const gate = new Derived(() => (on.get() ? inner.get() : 0), { gate: channel });
    const reader = new Effect(() => log.push(`draw ${gate.get()}`), { channel });
    const task = new Effect(
      () => {
        if (kick.get() > 0) {
          on.set(false);
        }
      },
      { channel },
    );
    channel.flush();
    kick.set(1);
    channel.flush();
    assert.deepEqual(log, ["draw 0", "dispose inner"]);
    reader.dispose();
    task.dispose();
  });

  it("tells nobody when its value comes out equal", () => {
    const { channel } = makeChannel();
    const source = new Signal({ value: 1 });
    const gate = new Derived(() => source.get() > 0, { gate: channel });
    const below = new Derived(() => (gate.get() ? "on" : "off"));
    /** @type {string[]} */
    const seen = [];
    const effect = new Effect(() => seen.push(below.get()), { channel });
    channel.flush();
    const evaluations = below.getEvaluations();

    source.set(2);
    channel.flush();
    assert.equal(below.getEvaluations(), evaluations);
    assert.deepEqual(seen, ["on"]);
    assert.equal(channel.pendingCount, 0);
    effect.dispose();
  });

  it("answers a read from outside its channel's pass with its last value, and stays pending", () => {
    const { channel } = makeChannel();
    const source = new Signal({ value: 1 });
    const gate = new Derived(() => source.get() * 10, { gate: channel });
    const effect = new Effect(() => gate.get(), { channel });
    channel.flush();
    const evaluations = gate.getEvaluations();

    source.set(2);
    assert.equal(gate.get(), 10);
    assert.equal(gate.gatePending, true);
    assert.equal(gate.getEvaluations(), evaluations);

    // A plain node read from outside asks the gate and hears nothing moved.
    const outside = new Derived(() => gate.get() + 1);
    const probe = new Effect(() => outside.get());
    assert.equal(outside.get(), 11);
    assert.equal(gate.gatePending, true);

    channel.flush();
    assert.equal(gate.get(), 20);
    probe.dispose();
    effect.dispose();
  });

  it("does not let another channel's pass resolve it", () => {
    const { channel: first } = makeChannel({ name: "first" });
    const { channel: second } = makeChannel({ name: "second" });
    const source = new Signal({ value: 1 });
    const upper = new Derived(() => source.get(), { gate: first });
    const lower = new Derived(() => upper.get() + source.get() * 100, { gate: second });
    /** @type {number[]} */
    const seen = [];
    const effect = new Effect(() => seen.push(lower.get()), { channel: second });
    first.flush();
    second.flush();
    assert.deepEqual(seen, [101]);

    source.set(2);
    assert.equal(upper.gatePending, true);
    assert.equal(lower.gatePending, true);
    // The second channel's pass reads the first's gate as it last was.
    second.flush();
    assert.deepEqual(seen, [101, 201]);
    assert.equal(upper.gatePending, true);

    // The first's pass moves it, and that marks the gate below for the
    // second's next pass.
    first.flush();
    assert.equal(lower.gatePending, true);
    second.flush();
    assert.deepEqual(seen, [101, 201, 202]);
    effect.dispose();
  });

  it("resolves the gate above first when a plain node sits between two gates", () => {
    const { channel } = makeChannel();
    const near = new Signal({ value: 1 });
    const far = new Signal({ value: 1 });
    // `upper` is a gate, `middle` is not, `lower` is a gate that reads
    // `middle` and is also marked straight from `near`, ahead of `upper`.
    const upper = new Derived(() => far.get() * 10, { gate: channel });
    const middle = new Derived(() => upper.get() + 1);
    /** @type {number[]} */
    const inputs = [];
    const lower = new Derived(
      () => {
        inputs.push(middle.get());
        return near.get() + middle.get();
      },
      { gate: channel },
    );
    const effect = new Effect(() => lower.get(), { channel });
    channel.flush();
    assert.equal(upper.levelOfGates(), 1);
    assert.equal(lower.levelOfGates(), 2);
    inputs.length = 0;

    batch(() => {
      near.set(2);
      far.set(2);
    });
    channel.flush();
    // One evaluation, against the new `middle`: never against the old one.
    assert.deepEqual(inputs, [21]);
    assert.equal(lower.get(), 23);
    effect.dispose();
  });

  it("keeps the atomic lane from committing while a gate is pending, budget and all", () => {
    const { channel, clock } = makeChannel({ atomic: true });
    const source = new Signal({ value: 1 });
    const first = new Derived(
      () => {
        clock.time += 5;
        return source.get();
      },
      { gate: channel },
    );
    const second = new Derived(
      () => {
        clock.time += 5;
        return source.get() * 2;
      },
      { gate: channel },
    );
    /** @type {number[][]} */
    const seen = [];
    const effect = new Effect(() => seen.push([first.get(), second.get()]), { channel });
    channel.flush({ budget: Infinity });
    assert.deepEqual(seen, [[1, 2]]);

    source.set(2);
    // The budget runs out after the first gate.
    assert.equal(channel.warm({ budget: 4 }), false);
    assert.equal(first.gatePending, false);
    assert.equal(second.gatePending, true);
    assert.deepEqual(seen, [[1, 2]]);

    // An outside reader of the first gate sees its new value; one of the
    // second sees the old. That is the mixed state a budget cut can leave.
    assert.equal(first.get(), 2);
    assert.equal(second.get(), 2);

    assert.equal(channel.warm({ budget: Infinity }), true);
    channel.flush({ budget: Infinity });
    assert.deepEqual(seen, [
      [1, 2],
      [2, 4],
    ]);
    effect.dispose();
  });

  it("resolves its gates before the warm, so the effects they mark are warm in the same call", () => {
    const { channel } = makeChannel({ atomic: true });
    const source = new Signal({ value: 1 });
    const gate = new Derived(() => source.get(), { gate: channel });
    const other = new Signal({ value: 0 });
    /** @type {number[]} */
    const seen = [];
    const effect = new Effect(() => seen.push(gate.get() + other.get()), { channel });
    channel.flush({ budget: Infinity });

    // Queued for another reason as well as by the gate.
    batch(() => {
      other.set(10);
      source.set(2);
    });
    assert.equal(channel.warm({ budget: Infinity }), true);
    channel.flush({ budget: Infinity });
    assert.deepEqual(seen, [1, 12]);
    effect.dispose();
  });

  it("does not mark the reader that pulled it, which already has the new value", () => {
    const { channel } = makeChannel();
    const input = new Signal({ value: 1 });
    const copy = new Signal({ value: 0 });
    const gate = new Derived(() => copy.get() * 2, { gate: channel });
    let runs = 0;
    /** @type {number[]} */
    const seen = [];
    // Writes what the gate reads, then reads the gate: the gate is pending
    // by then, and the run pulls it.
    const effect = new Effect(
      () => {
        runs += 1;
        copy.set(input.get());
        seen.push(gate.get());
      },
      { channel },
    );
    channel.flush();
    runs = 0;

    input.set(5);
    channel.flush();
    assert.deepEqual(seen.at(-1), 10);
    assert.equal(runs, 1);
    effect.dispose();
  });

  it("resolves a gate an effect's write marked in the same pass", () => {
    const { channel } = makeChannel();
    const input = new Signal({ value: 1 });
    const copy = new Signal({ value: 0 });
    const gate = new Derived(() => copy.get() * 2, { gate: channel });
    /** @type {number[]} */
    const seen = [];
    const writer = new Effect(() => copy.set(input.get()), { channel });
    const reader = new Effect(() => seen.push(gate.get()), { channel });
    channel.flush();
    assert.deepEqual(seen, [2]);

    input.set(5);
    channel.flush();
    assert.deepEqual(seen, [2, 10]);
    assert.equal(channel.pendingCount, 0);
    writer.dispose();
    reader.dispose();
  });

  it("stops waiting when it loses its last reader", () => {
    const { channel } = makeChannel();
    const source = new Signal({ value: 1 });
    const gate = new Derived(() => source.get(), { gate: channel });
    const effect = new Effect(() => gate.get(), { channel });
    channel.flush();
    source.set(2);
    assert.equal(channel.pendingCount, 1);

    effect.dispose();
    assert.equal(gate.gatePending, false);
    assert.equal(channel.pendingCount, 0);
    // With no value left to answer with, a read evaluates on the spot.
    assert.equal(gate.get(), 2);
  });

  it("asks a function for its channel each time it is marked clean, and null means no gate", () => {
    const { channel } = makeChannel();
    /** @type {UpdateChannel | null} */
    let current = null;
    const source = new Signal({ value: 1 });
    const gate = new Derived(() => source.get(), { gate: () => current });
    /** @type {number[]} */
    const seen = [];
    const effect = new Effect(() => seen.push(gate.get()), { channel });
    channel.flush();

    source.set(2);
    assert.equal(gate.gatePending, false);
    channel.flush();
    assert.deepEqual(seen, [1, 2]);

    current = channel;
    source.set(3);
    assert.equal(gate.gatePending, true);
    channel.flush();
    assert.deepEqual(seen, [1, 2, 3]);
    effect.dispose();
  });

  it("counts the readers outside its channel it tells, while counting is on", () => {
    const { channel } = makeChannel();
    const source = new Signal({ value: 1 });
    const gate = new Derived(() => source.get(), { gate: channel });
    const inside = new Effect(() => gate.get(), { channel });
    const outside = new Effect(() => gate.get());
    channel.flush();
    gateStats.counting = true;
    gateStats.crossings = 0;
    try {
      source.set(2);
      channel.flush();
      assert.equal(gateStats.crossings, 1);
    } finally {
      gateStats.counting = false;
      inside.dispose();
      outside.dispose();
    }
  });
  it("counts each label's resolutions and the ones that moved, while counting is on", () => {
    const { channel } = makeChannel();
    const source = new Signal({ value: 1 });
    const parity = new Derived(() => source.get() % 2, { gate: channel, label: "parity" });
    const same = new Derived(() => source.get(), { gate: channel, label: "same" });
    const plain = new Derived(() => -source.get(), { gate: channel });
    const reader = new Effect(
      () => {
        parity.get();
        same.get();
        plain.get();
      },
      { channel },
    );
    channel.flush();
    gateStats.counting = true;
    gateStats.byLabel.clear();
    try {
      source.set(3);
      channel.flush();
      source.set(4);
      channel.flush();
      assert.deepEqual(Object.fromEntries(gateStats.byLabel), {
        parity: { resolved: 2, moved: 1 },
        same: { resolved: 2, moved: 2 },
        "": { resolved: 2, moved: 2 },
      });
    } finally {
      gateStats.counting = false;
      gateStats.byLabel.clear();
      reader.dispose();
    }
  });

  it("keeps a label only on a gate", () => {
    const source = new Signal({ value: 1 });
    const plain = new Derived(() => source.get(), { label: "plain" });
    assert.equal(Object.hasOwn(plain, "gateLabel"), false);
  });

  /**
   * A panel effect wakes a default-channel effect, which writes what a gate
   * of the panel reads: the gate is marked from another lane after the
   * panel's gate phase. The default channel comes first, so the pass warns
   * that work flowed back; the warning is silenced here.
   *
   * @param {boolean} withTask whether a panel task is queued as well
   */
  function markedFromAnotherLane(withTask) {
    const { channel } = makeChannel({ atomic: true });
    const tick = new Signal({ value: 0 });
    const echo = new Signal({ value: 0 });
    const model = new Signal({ value: 0 });
    const late = new Signal({ value: 0 });
    const gate = new Derived(() => model.get() * 10, { gate: channel });
    const below = new Derived(() => gate.get() + 1);
    /** @type {string[]} */
    const seen = [];
    const warn = console.warn;
    console.warn = () => {};
    const effects = [
      new Effect(() => void seen.push(`${late.get()}:${below.get()}`), { channel }),
      new Effect(() => echo.set(tick.get()), { channel }),
      new Effect(() => model.set(echo.get())),
    ];
    try {
      channel.flush();
      batch(() => {
        tick.set(5);
        if (withTask) {
          late.set(1);
        }
      });
      channel.flush();
      return { seen, pending: channel.pendingCount, gatePending: gate.gatePending };
    } finally {
      console.warn = warn;
      for (const effect of effects) {
        effect.dispose();
      }
    }
  }

  it("resolves a gate another lane marked during the pass, in the same pass", () => {
    const { seen, pending, gatePending } = markedFromAnotherLane(false);
    assert.deepEqual(seen, ["0:1", "0:51"]);
    assert.equal(pending, 0);
    assert.equal(gatePending, false);
  });

  it("runs no task of the lane while a gate another lane marked is pending", () => {
    const { seen, pending } = markedFromAnotherLane(true);
    // Not "1:1" first: that would be the task reading the gate's last value.
    assert.deepEqual(seen, ["0:1", "1:51"]);
    assert.equal(pending, 0);
  });

  it("goes back for a gate a later lane marked during the pass", () => {
    const { channel } = makeChannel({ atomic: true });
    const after = new UpdateChannel({ name: "after", order: 2 });
    const tick = new Signal({ value: 0 });
    const echo = new Signal({ value: 0 });
    const model = new Signal({ value: 0 });
    const gate = new Derived(() => model.get() * 10, { gate: channel });
    /** @type {number[]} */
    const seen = [];
    const warn = console.warn;
    console.warn = () => {};
    const effects = [
      new Effect(() => void seen.push(gate.get()), { channel }),
      new Effect(() => echo.set(tick.get()), { channel }),
      new Effect(() => model.set(echo.get()), { channel: after }),
    ];
    try {
      channel.flush();
      tick.set(5);
      channel.flush();
      assert.deepEqual(seen, [0, 50]);
      assert.equal(channel.pendingCount, 0);
    } finally {
      console.warn = warn;
      for (const effect of effects) {
        effect.dispose();
      }
    }
  });

  it("lets go of a gate a cacheTTL keeps without evaluating it", () => {
    const { channel } = makeChannel();
    const source = new Signal({ value: 1 });
    const gate = new Derived(() => source.get() * 10, { gate: channel, cacheTTL: 1000 });
    const effect = new Effect(() => gate.get(), { channel });
    channel.flush();
    effect.dispose();
    source.set(2);
    assert.equal(channel.pendingCount, 1);
    const before = gate.getEvaluations();
    channel.flush();
    assert.equal(gate.getEvaluations(), before);
    assert.equal(channel.pendingCount, 0);
    assert.equal(gate.get(), 20);
  });

  it("gives up on a gate that moves what it reads, and leaves it pending", () => {
    const { channel } = makeChannel();
    const source = new Signal({ value: 0 });
    const gate = new Derived(
      () => {
        const value = source.get();
        source.set(value + 1);
        return value;
      },
      { gate: channel },
    );
    const effect = new Effect(() => gate.get(), { channel });
    try {
      source.set(100);
      assert.throws(() => channel.flush(), /has resolved 64 times/);
      assert.equal(gate.gatePending, true);
    } finally {
      effect.dispose();
    }
  });
});
