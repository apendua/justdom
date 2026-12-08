/**
 * What a scene's frames cost, for an instrument to show: the CPU time of
 * each frame, the part of it the panels spent, and the GPU time when the
 * browser can measure it.
 *
 * The rules:
 *
 * - Nothing is measured until something asks. `frameTimingOf` makes the
 *   record on the scene's host the first time it is called; until then the
 *   loop reads one null field a frame and the portals one more, and no
 *   clock is read for this. From then on the CPU side is measured for the
 *   life of the scene, readout or not: a clock read at each end of a frame
 *   and of each piece of panel work.
 * - A frame's CPU time is its span, from the top of the frame callback
 *   (`begin`) to `renderer.render()` returning (`end`), plus the panel work
 *   that ran between the previous frame's end and this frame's begin: a
 *   mutation observer's callback, the first look a portal takes at its
 *   content. That work is charged to the next frame, because that frame is
 *   the one it delays. Other work between frames, an app's own event
 *   handlers, is not counted anywhere.
 * - Panel work is charged by the code that does it (`panelWork`), to one of
 *   two accounts: `panels`, and `instrument` for a panel that is itself
 *   measuring the scene (`PortalOptions.instrument`), so that a readout does
 *   not report its own cost as the scene's. Charges inside a frame's span
 *   are already part of its span; charges outside it are added to it.
 * - The rest of the frame is the scene: `cpuMs - panelsMs - instrumentMs`.
 * - The GPU time is measured only while some caller holds `measureGpu`, and
 *   only where `EXT_disjoint_timer_query_webgl2` is offered. One query wraps
 *   each frame's span from a pool of `GPU_QUERY_COUNT`; a result is read a
 *   few frames later, when the GPU has it, and `gpuFrames` counts the
 *   results so a reader can tell a new one from the last one again. A
 *   result the GPU reports as disjoint (the clock jumped, as across a power
 *   state change) is dropped. A frame that finds every query still waiting
 *   goes unmeasured, rather than growing the pool.
 * - A lost context takes the extension and every query with it, and no
 *   frame is drawn until it is back. So the pool is dropped when the
 *   context comes back (`webglcontextrestored`), not at a frame: the first
 *   frame after enables the extension again and makes new queries.
 * - A frame records over the last one's figures in place, so a reader takes
 *   what it needs inside its own frame callback, which runs after the
 *   previous frame ended and before this one does. No frame allocates.
 */
import { sceneHostOf } from "./sceneServices.js";

/** How many GPU timer queries can be in flight at once. */
export const GPU_QUERY_COUNT = 6;

/**
 * @typedef {object} FrameTiming
 * @property {number} cpuMs The last finished frame's CPU time.
 * @property {number} panelsMs The panels' share of `cpuMs`.
 * @property {number} instrumentMs The instruments' share of `cpuMs`.
 * @property {number} gpuMs The latest GPU time to come back, or NaN.
 * @property {number} gpuFrames How many GPU times have come back.
 * @property {boolean | null} gpuSupported Whether the GPU can be timed here;
 *   null until `measureGpu` has been held for a frame.
 * @property {() => () => void} measureGpu Time the GPU until the returned
 *   function is called. Held by more than one caller, it stops with the
 *   last of them.
 * @property {(now: number) => void} begin The top of a frame.
 * @property {(now: number) => void} end After the frame's draw.
 * @property {(instrument: boolean, ms: number) => void} charge Panel work.
 */

/**
 * @typedef {object} TimerQueryExtension
 * @property {number} TIME_ELAPSED_EXT
 * @property {number} GPU_DISJOINT_EXT
 */

/**
 * @param {WebGL2RenderingContext | null} gl Null where there is no context
 *   to time, as under a test runner with a made-up renderer.
 * @returns {FrameTiming}
 */
export function createFrameTiming(gl) {
  let spanStart = 0;
  let inFrame = false;
  let panels = 0;
  let instrument = 0;
  let outside = 0;
  let gpuHolders = 0;

  /** @type {TimerQueryExtension | null | undefined} */
  let ext;
  /** @type {(WebGLQuery | null)[]} */
  const queries = [];
  /** Whether each query has been begun and its result not yet read. */
  const waiting = new Uint8Array(GPU_QUERY_COUNT);
  /** The next query to begin, and the oldest one to read. */
  let next = 0;
  let oldest = 0;
  /** The query begun for the frame in progress, or -1. */
  let running = -1;

  gl?.canvas.addEventListener("webglcontextrestored", () => {
    ext = undefined;
    queries.length = 0;
    waiting.fill(0);
    running = -1;
    next = 0;
    oldest = 0;
  });

  /** @type {FrameTiming} */
  const timing = {
    cpuMs: 0,
    panelsMs: 0,
    instrumentMs: 0,
    gpuMs: NaN,
    gpuFrames: 0,
    gpuSupported: null,
    measureGpu() {
      gpuHolders += 1;
      let held = true;
      return () => {
        if (held) {
          held = false;
          gpuHolders -= 1;
        }
      };
    },
    begin(now) {
      spanStart = now;
      inFrame = true;
      if (gpuHolders > 0 && gl) {
        beginQuery(gl);
      }
    },
    end(now) {
      if (!inFrame) {
        return;
      }
      inFrame = false;
      if (running >= 0 && gl && !gl.isContextLost()) {
        gl.endQuery(/** @type {TimerQueryExtension} */ (ext).TIME_ELAPSED_EXT);
      }
      running = -1;
      timing.cpuMs = now - spanStart + outside;
      timing.panelsMs = panels;
      timing.instrumentMs = instrument;
      panels = 0;
      instrument = 0;
      outside = 0;
    },
    charge(isInstrument, ms) {
      if (isInstrument) {
        instrument += ms;
      } else {
        panels += ms;
      }
      if (!inFrame) {
        outside += ms;
      }
    },
  };

  /**
   * Read what has come back, then begin this frame's query if a slot is
   * free. A frame cut short by a throw leaves its query running, which the
   * next begin ends and forgets, since only one can run at a time.
   *
   * @param {WebGL2RenderingContext} gl
   */
  function beginQuery(gl) {
    if (ext === undefined) {
      ext = /** @type {TimerQueryExtension | null} */ (
        gl.getExtension("EXT_disjoint_timer_query_webgl2")
      );
      timing.gpuSupported = ext !== null;
    }
    if (!ext) {
      return;
    }
    if (gl.isContextLost()) {
      // The restore listener drops what the loss took.
      return;
    }
    if (running >= 0) {
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      waiting[running] = 0;
      running = -1;
    }
    const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT);
    while (waiting[oldest]) {
      const query = /** @type {WebGLQuery} */ (queries[oldest]);
      if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
        break;
      }
      if (!disjoint) {
        timing.gpuMs = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
        timing.gpuFrames += 1;
      }
      waiting[oldest] = 0;
      oldest = (oldest + 1) % GPU_QUERY_COUNT;
    }
    if (waiting[next]) {
      return;
    }
    let query = queries[next];
    if (!query) {
      query = gl.createQuery();
      queries[next] = query;
      if (!query) {
        return;
      }
    }
    gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
    waiting[next] = 1;
    running = next;
    next = (next + 1) % GPU_QUERY_COUNT;
  }

  return timing;
}

/**
 * The frame timing of the scene `ctx` is under, measured from this call
 * on; null outside a scene `render()` made.
 *
 * @param {WeakKey} ctx
 * @returns {FrameTiming | null}
 */
export function frameTimingOf(ctx) {
  const host = sceneHostOf(ctx);
  if (!host) {
    return null;
  }
  if (!host.timing) {
    const gl = host.renderer.getContext?.();
    host.timing = createFrameTiming(
      typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext
        ? gl
        : null,
    );
  }
  return host.timing;
}

/**
 * @typedef {object} PanelWork
 * @property {() => number} start The clock, or NaN while nothing measures.
 * @property {(started: number) => void} stop Charge the time since `start`.
 */

/**
 * Work nothing measures: outside a scene, or before anything asked.
 *
 * @type {PanelWork}
 */
export const UNMEASURED = { start: () => NaN, stop: () => {} };

/**
 * How a portal charges its work to the scene's frame timing: read the
 * clock with `start` where the work begins and hand it to `stop` where it
 * ends. Both do nothing until something has asked for the timing, which is
 * looked up at each `start`, so a panel mounted before the readout is
 * measured once the readout is up.
 *
 * @param {WeakKey} ctx
 * @param {boolean} instrument The `instrument` account rather than `panels`.
 * @returns {PanelWork}
 */
export function panelWork(ctx, instrument) {
  const host = sceneHostOf(ctx);
  if (!host) {
    return UNMEASURED;
  }
  return {
    start: () => (host.timing ? performance.now() : NaN),
    stop(started) {
      if (!Number.isNaN(started)) {
        host.timing?.charge(instrument, performance.now() - started);
      }
    },
  };
}
