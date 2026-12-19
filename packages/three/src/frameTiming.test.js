import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  castFrames,
  chargedFrame,
  createFrameTiming,
  frameTimingOf,
  frameWork,
  GPU_QUERY_COUNT,
} from "./frameTiming.js";
import { onLateFrame, RendererContext, runLateFrame } from "./scene.js";
import { createSceneHost, panelDraws } from "./sceneServices.js";
import { testScene } from "./test/sceneHost.js";

const TIME_ELAPSED_EXT = 0x88bf;
const GPU_DISJOINT_EXT = 0x8fbb;
const QUERY_RESULT = 0x8866;
const QUERY_RESULT_AVAILABLE = 0x8867;

/**
 * Just enough of a WebGL2 context to time: queries whose results the test
 * hands back by hand, and a disjoint flag it sets. `lose` and `restore`
 * behave as WebGL does: the loss takes the queries and the extension, and
 * the extension's enums are refused until it is asked for again.
 *
 * @param {{ supported?: boolean }} [options]
 */
function fakeGl({ supported = true } = {}) {
  /** @type {{ id: number; ns: number | null; deleted: boolean }[]} */
  const made = [];
  /** @type {{ id: number; ns: number | null; deleted: boolean } | null} */
  let active = null;
  let ended = 0;
  let enabled = false;
  /** @type {(() => void)[]} */
  const onRestored = [];
  const canvas = {
    /**
     * @param {string} type
     * @param {() => void} listener
     */
    addEventListener(type, listener) {
      assert.equal(type, "webglcontextrestored");
      onRestored.push(listener);
    },
  };
  const gl = {
    canvas,
    QUERY_RESULT,
    QUERY_RESULT_AVAILABLE,
    disjoint: false,
    lost: false,
    /** How many queries were begun. */
    begun: 0,
    made,
    get active() {
      return active;
    },
    get ended() {
      return ended;
    },
    /** @param {string} name */
    getExtension(name) {
      if (supported && name === "EXT_disjoint_timer_query_webgl2") {
        enabled = true;
        return { TIME_ELAPSED_EXT, GPU_DISJOINT_EXT };
      }
      return null;
    },
    lose() {
      gl.lost = true;
      enabled = false;
      active = null;
      for (const query of made) {
        query.deleted = true;
      }
    },
    restore() {
      gl.lost = false;
      for (const listener of onRestored) {
        listener();
      }
    },
    isContextLost: () => gl.lost,
    /** @param {number} name */
    getParameter(name) {
      assert.equal(name, GPU_DISJOINT_EXT);
      assert.ok(enabled, "the extension enabled on this context");
      return gl.disjoint;
    },
    createQuery() {
      const query = { id: made.length, ns: null, deleted: false };
      made.push(query);
      return query;
    },
    /**
     * @param {number} target
     * @param {{ id: number; ns: number | null; deleted: boolean }} query
     */
    beginQuery(target, query) {
      assert.equal(target, TIME_ELAPSED_EXT);
      assert.ok(enabled, "the extension enabled on this context");
      assert.ok(!query.deleted, "a query made on this context");
      assert.equal(active, null, "only one timer query runs at a time");
      active = query;
      gl.begun += 1;
    },
    /** @param {number} target */
    endQuery(target) {
      assert.equal(target, TIME_ELAPSED_EXT);
      assert.ok(active, "a query to end");
      active = null;
      ended += 1;
    },
    /**
     * @param {{ ns: number | null; deleted: boolean }} query
     * @param {number} pname
     */
    getQueryParameter(query, pname) {
      assert.ok(!query.deleted, "a query made on this context");
      return pname === QUERY_RESULT_AVAILABLE ? query.ns !== null : query.ns;
    },
  };
  return gl;
}

/** @param {ReturnType<typeof fakeGl>} gl */
function asGl(gl) {
  return /** @type {WebGL2RenderingContext} */ (/** @type {unknown} */ (gl));
}

describe("createFrameTiming", () => {
  test("a frame's CPU time is its span", () => {
    const timing = createFrameTiming(null);
    timing.begin(100);
    timing.end(106.5);
    assert.equal(timing.cpuMs, 6.5);
    assert.equal(timing.mirrorMs, 0);
    assert.equal(timing.instrumentMs, 0);
  });

  test("keeps the mirror's, the instruments' and the input's work apart", () => {
    const timing = createFrameTiming(null);
    timing.begin(0);
    timing.charge("mirror", 2);
    timing.charge("instrument", 0.25);
    timing.charge("mirror", 1);
    timing.charge("input", 0.5);
    timing.end(8);
    assert.equal(timing.cpuMs, 8, "work inside the span is already in it");
    assert.equal(timing.mirrorMs, 3);
    assert.equal(timing.instrumentMs, 0.25);
    assert.equal(timing.inputMs, 0.5);

    timing.begin(20);
    timing.end(25);
    assert.equal(timing.mirrorMs, 0, "each frame starts its accounts at zero");
    assert.equal(timing.instrumentMs, 0);
    assert.equal(timing.inputMs, 0);
  });

  test("takes the work charged inside a phase out of it", () => {
    // Goes red if the phases count the mirror's or the input's work a
    // second time, which would leave the loop's own share negative.
    const timing = createFrameTiming(null);
    timing.begin(0);
    timing.beginApp(1);
    timing.charge("mirror", 2);
    timing.charge("input", 1);
    timing.endApp(5);
    timing.charge("input", 0.5);
    timing.beginDraw(6, 10);
    timing.charge("instrument", 0.25);
    timing.endDraw(9, 40, 16);
    timing.end(10);
    assert.equal(timing.cpuMs, 10);
    assert.equal(timing.appMs, 1, "4 ms of callbacks, 3 of them charged");
    assert.equal(timing.drawMs, 2.75);
    assert.equal(timing.inputMs, 1.5);
    assert.equal(timing.draws, 40);
    assert.equal(timing.mirrorDraws, 6, "the panels' draws during render()");

    timing.charge("mirror", 3);
    timing.begin(20);
    timing.beginApp(20);
    timing.endApp(22);
    timing.end(25);
    assert.equal(timing.appMs, 2, "work between frames is in no phase");
    assert.equal(timing.drawMs, 0, "each frame starts its phases at zero");
    assert.equal(timing.draws, 0);
    assert.equal(timing.mirrorMs, 3);
  });

  test("charges work between frames to the next frame, on top of its span", () => {
    // Goes red if work outside the span is dropped, or counted in mirrorMs
    // without being added to cpuMs, which would leave the scene's share
    // negative.
    const timing = createFrameTiming(null);
    timing.begin(0);
    timing.end(5);
    timing.charge("mirror", 1.5);
    timing.charge("instrument", 0.5);
    assert.equal(timing.mirrorMs, 0, "not yet: the frame it delays has not ended");
    timing.begin(10);
    timing.end(14);
    assert.equal(timing.cpuMs, 6);
    assert.equal(timing.mirrorMs, 1.5);
    assert.equal(timing.instrumentMs, 0.5);
  });

  test("an end with no begin records nothing", () => {
    const timing = createFrameTiming(null);
    timing.begin(0);
    timing.end(4);
    timing.end(30);
    assert.equal(timing.cpuMs, 4);
  });

  test("times the GPU only while someone holds it", () => {
    const gl = fakeGl();
    const timing = createFrameTiming(asGl(gl));
    timing.begin(0);
    timing.end(1);
    assert.equal(gl.begun, 0);
    assert.equal(timing.gpuSupported, null, "not asked yet");

    const release = timing.measureGpu();
    const second = timing.measureGpu();
    timing.begin(10);
    assert.equal(gl.begun, 1);
    assert.ok(gl.active, "running through the frame");
    timing.end(11);
    assert.equal(gl.active, null, "ended with the frame");
    assert.equal(timing.gpuSupported, true);

    release();
    release();
    timing.begin(20);
    timing.end(21);
    assert.equal(gl.begun, 2, "still held by the second caller");
    second();
    timing.begin(30);
    timing.end(31);
    assert.equal(gl.begun, 2, "let go by both");
  });

  test("reads a result once the GPU has it, in nanoseconds to milliseconds", () => {
    const gl = fakeGl();
    const timing = createFrameTiming(asGl(gl));
    timing.measureGpu();
    timing.begin(0);
    timing.end(1);
    timing.begin(10);
    timing.end(11);
    assert.ok(Number.isNaN(timing.gpuMs), "nothing back yet");
    assert.equal(timing.gpuFrames, 0);

    gl.made[0].ns = 7_250_000;
    timing.begin(20);
    assert.equal(timing.gpuMs, 7.25);
    assert.equal(timing.gpuFrames, 1);
    timing.end(21);

    // In order: the second frame's result is read before the third's.
    gl.made[2].ns = 3_000_000;
    timing.begin(30);
    assert.equal(timing.gpuFrames, 1, "waits on the older query");
    timing.end(31);
    gl.made[1].ns = 5_000_000;
    timing.begin(40);
    timing.end(41);
    assert.equal(timing.gpuFrames, 3);
    assert.equal(timing.gpuMs, 3, "the newest of the two");
  });

  test("drops a result the GPU reports as disjoint", () => {
    const gl = fakeGl();
    const timing = createFrameTiming(asGl(gl));
    timing.measureGpu();
    timing.begin(0);
    timing.end(1);
    gl.made[0].ns = 9_000_000;
    gl.disjoint = true;
    timing.begin(10);
    timing.end(11);
    assert.equal(timing.gpuFrames, 0);
    assert.ok(Number.isNaN(timing.gpuMs));
  });

  test("skips a frame rather than grow the pool when every query is waiting", () => {
    const gl = fakeGl();
    const timing = createFrameTiming(asGl(gl));
    timing.measureGpu();
    for (let frame = 0; frame < GPU_QUERY_COUNT + 3; frame += 1) {
      timing.begin(frame * 10);
      timing.end(frame * 10 + 1);
    }
    assert.equal(gl.made.length, GPU_QUERY_COUNT);
    assert.equal(gl.begun, GPU_QUERY_COUNT);

    gl.made[0].ns = 1_000_000;
    timing.begin(1000);
    timing.end(1001);
    assert.equal(gl.made.length, GPU_QUERY_COUNT, "the slot read is used again");
    assert.equal(gl.begun, GPU_QUERY_COUNT + 1);
  });

  test("ends a query a frame cut short left running", () => {
    // A frame that throws never reaches `end`, and a second beginQuery
    // while one runs is an error the fake asserts on.
    const gl = fakeGl();
    const timing = createFrameTiming(asGl(gl));
    timing.measureGpu();
    timing.begin(0);
    timing.begin(10);
    assert.equal(gl.ended, 1);
    timing.end(11);
    assert.equal(gl.ended, 2);
  });

  test("makes the queries again after the context is lost and given back", () => {
    // No frame is drawn while the context is lost, so the first begin after
    // the loss already finds it back. Goes red if the pool is dropped only
    // by a begin during the loss: the waiting queries are the old context's,
    // and the extension is no longer enabled.
    const gl = fakeGl();
    const timing = createFrameTiming(asGl(gl));
    timing.measureGpu();
    for (let frame = 0; frame < 3; frame += 1) {
      timing.begin(frame * 10);
      timing.end(frame * 10 + 1);
    }
    gl.lose();
    const begun = gl.begun;
    timing.begin(25);
    timing.end(26);
    assert.equal(gl.begun, begun, "nothing begun on a lost context");
    gl.restore();
    for (let frame = 3; frame < 3 + 2 * GPU_QUERY_COUNT; frame += 1) {
      timing.begin(frame * 10);
      assert.ok(gl.active && !gl.active.deleted, `frame ${frame} timed on a new query`);
      gl.active.ns = 2e6;
      timing.end(frame * 10 + 1);
    }
    assert.ok(timing.gpuFrames > GPU_QUERY_COUNT, "results come back after the restore");
  });

  test("ends a frame's query when the last holder lets go inside it", () => {
    // Goes red with the query left running: no `end` comes for a frame
    // nobody measures any more.
    const gl = fakeGl();
    const timing = createFrameTiming(asGl(gl));
    const stopCpu = timing.measure();
    const stopGpu = timing.measureGpu();
    timing.begin(16);
    assert.ok(gl.active, "running through the frame");
    stopGpu();
    stopCpu();
    assert.equal(gl.active, null);
    assert.equal(gl.ended, 1);
  });

  test("says where the GPU cannot be timed", () => {
    const timing = createFrameTiming(asGl(fakeGl({ supported: false })));
    timing.measureGpu();
    timing.begin(0);
    timing.end(1);
    assert.equal(timing.gpuSupported, false);
    assert.ok(Number.isNaN(timing.gpuMs));
  });
});

describe("frameTimingOf and frameWork", () => {
  test("nothing is measured unless something holds it", () => {
    const scene = testScene();
    const work = frameWork(scene.ctx, "mirror");
    assert.ok(Number.isNaN(work.start()), "no clock read for nobody");

    const timing = frameTimingOf(scene.ctx);
    assert.ok(timing);
    assert.equal(frameTimingOf(scene.ctx), timing, "one per scene");
    assert.ok(Number.isNaN(work.start()), "made, but not measuring");

    const release = timing.measure();
    scene.driver.frame(0);
    const started = work.start();
    assert.ok(!Number.isNaN(started), "measured once held, by work made before");
    work.stop(started);
    scene.driver.endFrame();
    assert.ok(timing.cpuMs >= timing.mirrorMs);

    // Goes red if the record keeps measuring after its readout has gone,
    // which every scene that once showed the readout would pay for.
    release();
    assert.equal(timing.measuring, false);
    assert.ok(Number.isNaN(work.start()), "no clock read once let go");
    const cpuMs = timing.cpuMs;
    scene.driver.frame(100);
    scene.driver.endFrame();
    assert.equal(timing.cpuMs, cpuMs, "no frame recorded once let go");
    assert.equal(timing.cpuFrames, 1);
    scene.driver.dispose();
  });

  test("measures while any holder holds it", () => {
    const timing = createFrameTiming(null);
    const first = timing.measure();
    const second = timing.measure();
    first();
    first();
    assert.equal(timing.measuring, true, "still held by the second");
    second();
    assert.equal(timing.measuring, false);
  });

  test("counts the panels' draws in render() apart from the rest", () => {
    const scene = testScene();
    const timing = /** @type {import('./frameTiming.js').FrameTiming} */ (frameTimingOf(scene.ctx));
    timing.measure();
    scene.renderer.info = /** @type {any} */ ({ render: { calls: 0 } });
    panelDraws.count += 3;
    scene.driver.frame(0);
    scene.driver.beginDraw();
    panelDraws.count += 5;
    /** @type {any} */ (scene.renderer.info).render.calls = 12;
    scene.driver.endDraw();
    scene.driver.endFrame();
    assert.equal(timing.draws, 12);
    assert.equal(timing.mirrorDraws, 5);
    scene.driver.dispose();
  });

  test("charges each account to its own", () => {
    const scene = testScene();
    const timing = /** @type {import('./frameTiming.js').FrameTiming} */ (frameTimingOf(scene.ctx));
    timing.measure();
    /** @type {string[]} */
    const accounts = [];
    timing.charge = (account) => {
      accounts.push(account);
    };
    for (const account of /** @type {const} */ (["mirror", "instrument", "input"])) {
      const work = frameWork(scene.ctx, account);
      work.stop(work.start());
    }
    assert.deepEqual(accounts, ["mirror", "instrument", "input"]);
    scene.driver.dispose();
  });

  test("charges work from a context made before the scene's host", () => {
    // `render()` registers its controllers' rays under a context that has
    // the renderer and not yet the host. Goes red with such a context's
    // work charged nowhere, as the rays were: `input` read 0.00 ms.
    const renderer = /** @type {import('three').WebGLRenderer} */ (
      /** @type {unknown} */ ({ xr: {} })
    );
    const before = RendererContext.set({}, renderer);
    const early = chargedFrame(before, "input", () => {});
    const [ctx, driver] = createSceneHost(before, renderer, {});
    const timing = /** @type {import('./frameTiming.js').FrameTiming} */ (frameTimingOf(ctx));
    timing.measure();
    /** @type {string[]} */
    const accounts = [];
    timing.charge = (account) => {
      accounts.push(account);
    };
    early(0, /** @type {XRFrame} */ (/** @type {unknown} */ (null)));
    assert.deepEqual(accounts, ["input"]);
    driver.dispose();
  });

  test("puts a pointer's casts after every late callback of the frame", () => {
    // `render()` and `mouse()` hand this to the manager, and both register
    // before any panel registers its flush. Goes red with the casts on the
    // late callbacks, which run in the order they were asked for.
    const renderer = /** @type {import('three').WebGLRenderer} */ (
      /** @type {unknown} */ ({ xr: {} })
    );
    const ctx = RendererContext.set({}, renderer);
    /** @type {string[]} */
    const ran = [];
    const stopCast = castFrames(ctx)(() => ran.push("cast"));
    const stopFlush = onLateFrame(ctx, () => ran.push("flush"));
    runLateFrame(renderer, 0, /** @type {XRFrame} */ (/** @type {unknown} */ (null)));
    assert.deepEqual(ran, ["flush", "cast"]);
    stopCast();
    stopFlush();
  });

  test("is null outside a scene", () => {
    assert.equal(frameTimingOf({}), null);
    assert.ok(Number.isNaN(frameWork({}, "mirror").start()));
  });
});
