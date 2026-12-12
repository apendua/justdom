import { describe, test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { Effect } from "justdom-signal";
import {
  CameraContext,
  InteractionContext,
  InteractionManager,
  pageHud,
  RendererContext,
  runFrame,
  textWork,
} from "justdom-three";

/**
 * The host `render()` gives a scene, which keeps the text account. It is
 * not exported, since only `render()` makes one, and a static import of
 * the file would put justdom-three's sources in this package's type check,
 * so it is loaded by URL, from the copy `justdom-three` resolves to.
 *
 * @type {(ctx: WeakKey, renderer: unknown, options: object) => [WeakKey, { dispose(): void }]}
 */
const createSceneHost = (
  await import(new URL("../../../three/src/sceneServices.js", import.meta.url).href)
).createSceneHost;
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
 *   run: (fps: number, ms: number, after?: (time: number) => void) => void,
 *   ctx: WeakKey) => Promise<void>} fn
 * @param {{ scene?: boolean }} [options] `scene` puts the readout under a
 *   scene's host, as `render()` does, for the accounts the host keeps.
 */
async function withMeter(controls, fn, { scene = false } = {}) {
  const renderer = fakeRenderer();
  const base = RendererContext.set({}, /** @type {any} */ (renderer));
  const [hosted, driver] = scene
    ? createSceneHost(base, /** @type {any} */ (renderer), {})
    : [base, null];
  const ctx = InteractionContext.set(CameraContext.set(hosted, camera), new InteractionManager());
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
    await fn(renderer, run, ctx);
  } finally {
    effect.dispose();
    driver?.dispose();
  }
}

/** The camera the HUD hangs off, in every scene these tests make. */
const camera = new THREE.PerspectiveCamera();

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

describe("where the readout is drawn", () => {
  /** The chip, where the page shows the readout. */
  const chipIn = (/** @type {HTMLElement} */ place) => place.querySelector("button");

  test("on the page the emulator offers, while a session runs, and on the camera otherwise", async () => {
    // Goes red with the HUD drawn in an emulated session, a few pixels of
    // the view that a pinch does not zoom, or with the page readout left up
    // after the session, over the page's own scene.
    const place = document.createElement("div");
    document.body.append(place);
    pageHud.set(place);
    const controls = createDiagnostics();
    try {
      await withMeter(controls, async (renderer) => {
        assert.equal(chipIn(place), null, "no session yet");
        assert.equal(camera.children.length, 1, "the HUD");
        renderer.startSession({});
        await settled();
        assert.ok(chipIn(place), "the page's chip");
        assert.equal(camera.children.length, 0, "and no HUD");
        controls.toggle();
        assert.equal(chipIn(place), null, "the app's switch hides it there too");
        controls.toggle();
        assert.ok(chipIn(place));
        renderer.endSession();
        await settled();
        assert.equal(chipIn(place), null);
        assert.equal(camera.children.length, 1, "the HUD again");
      });
    } finally {
      pageHud.set(null);
      place.remove();
    }
  });

  test("on the camera in a session where no emulator offers a place", async () => {
    const controls = createDiagnostics();
    await withMeter(controls, async (renderer) => {
      renderer.startSession({});
      await settled();
      assert.equal(camera.children.length, 1);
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

describe("the readout's text account", () => {
  test("is held while the readout is shown and read into its averages", async () => {
    // Goes red with the readout not holding the account (the TEXT view
    // stays `--`), and with the meter handed an account nobody holds.
    const controls = createDiagnostics({ visible: true });
    /** @type {import('justdom-three').TextWork | null} */
    let work = null;
    await withMeter(
      controls,
      async (_renderer, run, ctx) => {
        work = textWork(ctx);
        assert.ok(work);
        assert.equal(work.measuring, true, "held while shown");
        const held = work;
        run(60, 4500, () => {
          held.drawMs += 1;
          held.uploadMs += 0.5;
          held.longestDrawMs = 3;
        });
        const text = controls.averages.get()?.text;
        assert.ok(text, "the averages carry the text");
        const { draw, prep, longestDraw } = text;
        assert.ok(draw && prep && longestDraw);
        assert.ok(Math.abs(draw.mean - 1) < 1e-9, `draw ${draw.mean}`);
        assert.ok(Math.abs(prep.mean - 1.5) < 1e-9, `prep ${prep.mean}`);
        assert.equal(longestDraw.worst, 3);

        controls.visible.set(false);
        await settled();
        assert.equal(held.measuring, false, "let go once hidden");
        held.drawMs = 7;
        run(60, 100);
        assert.equal(held.drawMs, 7, "a hidden readout reads nothing");
        controls.visible.set(true);
        await settled();
        assert.equal(held.measuring, true, "held again once shown");
      },
      { scene: true },
    );
    assert.equal(/** @type {any} */ (work).measuring, false, "let go on unmount");
  });
});
