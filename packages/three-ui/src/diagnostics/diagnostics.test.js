import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { Effect } from "justdom-signal";
import { RendererContext, runFrame } from "justdom-three";
import { createDiagnostics, useDiagnostics } from "./diagnostics.js";

/**
 * A renderer with nothing but the session events and the session itself: what
 * the readout reads of it outside the frames it is handed.
 */
function fakeRenderer() {
  /** @type {Map<string, Set<(event: { type: string }) => void>>} */
  const listeners = new Map();
  /** @type {{ frameRate?: number } | null} */
  let session = null;
  const xr = {
    getSession: () => session,
    /**
     * @param {string} type
     * @param {(event: { type: string }) => void} listener
     */
    addEventListener(type, listener) {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(listener);
    },
    /**
     * @param {string} type
     * @param {(event: { type: string }) => void} listener
     */
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener);
    },
    /** @param {string} type */
    dispatch(type) {
      for (const listener of [...(listeners.get(type) ?? [])]) {
        listener({ type });
      }
    },
  };
  return {
    xr,
    /** @param {{ frameRate?: number }} next */
    startSession(next) {
      session = next;
      xr.dispatch("sessionstart");
    },
    endSession() {
      session = null;
      xr.dispatch("sessionend");
    },
  };
}

/**
 * The readout's meter running on a made-up renderer, for as long as `fn`
 * runs; `fn` is handed a way to draw frames at a steady rate.
 *
 * @param {import('./diagnostics.js').DiagnosticsControls} controls
 * @param {(renderer: ReturnType<typeof fakeRenderer>,
 *   run: (fps: number, ms: number, after?: (time: number) => void) => void)
 *   => Promise<void>} fn
 */
async function withMeter(controls, fn) {
  const renderer = fakeRenderer();
  const ctx = RendererContext.set({}, /** @type {any} */ (renderer));
  let time = 0;
  /**
   * @param {number} fps
   * @param {number} ms
   * @param {(time: number) => void} [after] Called after each frame.
   */
  const run = (fps, ms, after) => {
    const until = time + ms;
    while (time < until) {
      time += 1000 / fps;
      runFrame(/** @type {any} */ (renderer), time, /** @type {any} */ (undefined));
      after?.(time);
    }
  };
  const effect = new Effect(() => {
    useDiagnostics(ctx, controls);
  });
  try {
    await fn(renderer, run);
  } finally {
    effect.dispose();
  }
}

/** Lets the effects a session event scheduled run. */
function settled() {
  return new Promise((done) => setTimeout(done, 0));
}

describe("the readout's chart ceiling", () => {
  test("takes the rate a session reports over what the page managed before it", async () => {
    // The page before a session runs at the browser's rate, and a Quest's
    // runs at 90 while the session it opens runs at 72. Goes red with the
    // ceiling kept at the highest rate ever seen, which coloured a session
    // that was keeping up as a fifth of its frames short.
    const controls = createDiagnostics({ visible: false });
    await withMeter(controls, async (renderer, run) => {
      run(90, 6000);
      assert.equal(controls.ceiling.get(), 90);
      renderer.startSession({ frameRate: 72 });
      await settled();
      run(72, 6000);
      assert.equal(controls.ceiling.get(), 72);
    });
  });

  test("follows a session that changes its rate after it starts", async () => {
    // `requestFrameRate` asks for a rate once the session has started, and
    // the runtime answers when it likes. Goes red with a rate the session
    // reported once kept as a floor.
    const controls = createDiagnostics({ visible: false });
    await withMeter(controls, async (renderer, run) => {
      const session = { frameRate: 90 };
      renderer.startSession(session);
      run(90, 6000);
      assert.equal(controls.ceiling.get(), 90);
      session.frameRate = 72;
      run(72, 6000);
      assert.equal(controls.ceiling.get(), 72, "down as well as up");
      session.frameRate = 96;
      run(96, 6000);
      assert.equal(controls.ceiling.get(), 96, "a rate outside the usual ones as it is");
    });
  });

  test("starts over from the session's own frames where it reports no rate", async () => {
    const controls = createDiagnostics({ visible: false });
    await withMeter(controls, async (renderer, run) => {
      run(120, 6000);
      assert.equal(controls.ceiling.get(), 120);
      renderer.startSession({});
      await settled();
      run(72, 6000);
      assert.equal(controls.ceiling.get(), 72, "measured again from the start of the session");
      run(40, 6000);
      assert.equal(controls.ceiling.get(), 72, "and only ever upwards within it");
      renderer.endSession();
      await settled();
      run(60, 6000);
      assert.equal(controls.ceiling.get(), 60, "and again after it ends");
    });
  });
});

describe("the readout's updates", () => {
  test("change the panel at most once every two seconds, all in the same frame", async () => {
    // Each change re-lays-out the panel and re-rasterizes its text on the
    // headset it is measuring. Goes red with the readings and the averages
    // re-read twice a second while the bars move once every two.
    const controls = createDiagnostics({ visible: false });
    await withMeter(controls, async (_renderer, run) => {
      /** @type {number[]} */
      const changes = [];
      let last = [controls.reading.get(), controls.history.get(), controls.averages.get()];
      run(90, 10000, (time) => {
        const now = [controls.reading.get(), controls.history.get(), controls.averages.get()];
        const changed = now.map((value, index) => value !== last[index]);
        if (changed.some(Boolean)) {
          assert.deepEqual(changed, [true, true, true], `all three at once, at ${time} ms`);
          changes.push(time);
        }
        last = now;
      });
      assert.ok(changes.length >= 4, `${changes.length} changes in ten seconds`);
      for (let index = 1; index < changes.length; index += 1) {
        const gap = changes[index] - changes[index - 1];
        assert.ok(gap >= 1999, `${gap.toFixed(1)} ms between changes`);
      }
    });
  });
});
