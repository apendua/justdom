/**
 * The cost of a cell in justdom-signal alone: a `Signal`, a `Derived` that
 * reads it, and an `Effect` that reads that, the shape every reactive DOM
 * attribute has. It measures, for `CELLS` cells:
 *
 *   - create: building them, each effect's first run included;
 *   - heap: what they hold once built, per cell, after a full collection;
 *   - write: one batch writing every signal, the effects rerunning;
 *   - fan-out: one signal read by `n` deriveds, each read by an effect, for
 *     `n` from 1 to 100,000, one write, per edge;
 *   - dispose: disposing every effect, which lets the rest go.
 *
 * Run from packages/signal:
 *
 *   node --expose-gc bench/cells.bench.js [runs]
 *
 * Each run builds everything afresh; the table gives each measure's median
 * over the runs and its range. Timings are in ms unless named per cell or
 * per edge.
 */

import { Derived, Effect, Signal, batch } from "../src/index.js";

const CELLS = 20_000;
const FAN_OUT = [1, 10, 100, 1_000, 10_000, 100_000];
const runs = Number(process.argv[2] ?? 5);

const gc = /** @type {(() => void) | undefined} */ (globalThis.gc);
if (!gc) {
  throw new Error("Run with --expose-gc: the heap measure needs a full collection.");
}

/**
 * @param {() => void} fn
 * @returns {number} ms
 */
function time(fn) {
  const start = performance.now();
  fn();
  return performance.now() - start;
}

/** @returns {number} bytes */
function heap() {
  gc?.();
  gc?.();
  return process.memoryUsage().heapUsed;
}

/**
 * One run of every measure.
 *
 * @returns {Record<string, number>}
 */
function run() {
  /** @type {Record<string, number>} */
  const result = {};
  let sink = 0;

  const before = heap();
  /** @type {Signal<number>[]} */
  const signals = [];
  /** @type {Effect[]} */
  const effects = [];
  result["create ms"] = time(() => {
    for (let i = 0; i < CELLS; i++) {
      const signal = Signal.of(i);
      const derived = new Derived(() => signal.get() * 2);
      effects.push(
        new Effect(() => {
          sink += derived.get();
        }),
      );
      signals.push(signal);
    }
  });
  result["heap B/cell"] = (heap() - before) / CELLS;

  let round = 1;
  result["write ms"] = time(() => {
    batch(() => {
      for (const signal of signals) {
        signal.set(signal.peek() + round);
      }
    });
  });
  round += 1;

  result["dispose ms"] = time(() => {
    for (const effect of effects) {
      effect.dispose();
    }
  });
  signals.length = 0;
  effects.length = 0;

  for (const n of FAN_OUT) {
    const source = Signal.of(0);
    /** @type {Effect[]} */
    const readers = [];
    for (let i = 0; i < n; i++) {
      const derived = new Derived(() => source.get() + 1);
      readers.push(
        new Effect(() => {
          sink += derived.get();
        }),
      );
    }
    // Warm the path once, so the timed write is the steady state.
    source.set(1);
    const ms = time(() => source.set(2));
    result[`fan-out ${n} ns/edge`] = (ms * 1e6) / n;
    for (const reader of readers) {
      reader.dispose();
    }
  }

  if (sink === 0) {
    throw new Error("the effects never ran");
  }
  return result;
}

/** @type {Record<string, number[]>} */
const samples = {};
for (let i = 0; i < runs; i++) {
  for (const [name, value] of Object.entries(run())) {
    (samples[name] ??= []).push(value);
  }
}

/**
 * @param {number[]} values
 * @returns {number}
 */
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** @param {number} value */
const show = (value) => (value >= 100 ? value.toFixed(0) : value.toFixed(2));
console.log(`${CELLS} cells, ${runs} runs: median (min to max)`);
for (const [name, values] of Object.entries(samples)) {
  console.log(
    `${name.padEnd(24)} ${show(median(values)).padStart(9)}  (${show(Math.min(...values))} to ${show(Math.max(...values))})`,
  );
}
