/**
 * What a scene's frames cost, for an instrument to show: the CPU time of
 * each frame and what it went on, how many draws it made, and the GPU time
 * when the browser can measure it.
 *
 * The rules:
 *
 * - Nothing is measured unless something holds `measure`. `frameTimingOf`
 *   makes the record on the scene's host and reads no clock; while nobody
 *   holds it, the loop and the code that charges work check one flag a
 *   frame and read no clock for this. While somebody does, the CPU side is
 *   measured: a clock read at each end of a frame, of each phase below and
 *   of each piece of charged work. When the last holder lets go it stops
 *   again.
 * - A frame's CPU time is its span, from the top of the frame callback
 *   (`begin`) to `renderer.render()` returning (`end`), plus the charged
 *   work that ran between the previous frame's end and this frame's begin:
 *   a mutation observer's callback, the first look a portal takes at its
 *   content. That work is charged to the next frame, because that frame is
 *   the one it delays. Other work between frames, an app's own event
 *   handlers, is not counted anywhere.
 * - Work is charged by the code that does it (`frameWork`), to one of three
 *   accounts: `mirror`, a panel copying its DOM into the scene (measuring,
 *   painting, text, CSS animations); `instrument`, a panel that is itself
 *   measuring the scene (`PortalOptions.instrument`), so that a readout does
 *   not report its own cost as the scene's; and `input`, rays cast from
 *   hands and pointers and what follows them (carries, drags). Charges
 *   inside a frame's span are already part of its span; charges outside it
 *   are added to it.
 * - Two phases of the span are timed from the loop: `app`, the frame
 *   callbacks (`useFrame`, `frames(ctx)`), and `draw`, `renderer.render()`.
 *   Charged work inside a phase is taken out of it, so the accounts and
 *   the phases do not overlap. What is left of `cpuMs` once all five are
 *   taken out is the loop's own: the world matrices, the hooks `render()`
 *   was given.
 * - The draws are counted, not timed: `draws` is the last `render()`'s
 *   draw calls, as `renderer.info` has them, and `mirrorDraws` how many of
 *   those were the panels' own. Both count each eye in a session.
 * - The GPU time is measured only while some caller holds `measureGpu`, and
 *   only where `EXT_disjoint_timer_query_webgl2` is offered. One query wraps
 *   each frame's span from a pool of `GPU_QUERY_COUNT`; a result is read a
 *   few frames later, when the GPU has it, and `gpuFrames` counts the
 *   results so a reader can tell a new one from the last one again. A
 *   result the GPU reports as disjoint (the clock jumped, as across a power
 *   state change) is dropped. A frame that finds every query still waiting
 *   goes unmeasured, rather than growing the pool. The GPU is timed only
 *   while the CPU side is measured as well.
 * - A lost context takes the extension and every query with it, and no
 *   frame is drawn until it is back. So the pool is dropped when the
 *   context comes back (`webglcontextrestored`), not at a frame: the first
 *   frame after enables the extension again and makes new queries.
 * - A frame records over the last one's figures in place, so a reader takes
 *   what it needs inside its own frame callback, which runs after the
 *   previous frame ended and before this one does. No frame allocates.
 */
import { onCastFrame, RendererContext } from "./scene.js";
import { sceneHostOf, sceneHostOfRenderer } from "./sceneServices.js";

/** How many GPU timer queries can be in flight at once. */
export const GPU_QUERY_COUNT = 6;

/**
 * Where a piece of charged work goes (see the rules above).
 *
 * @typedef {"mirror" | "instrument" | "input"} WorkAccount
 */

/**
 * @typedef {object} FrameTiming
 * @property {boolean} measuring Whether anybody holds `measure`.
 * @property {number} cpuMs The last finished frame's CPU time.
 * @property {number} cpuFrames How many frames have been measured, so a
 *   reader can tell a frame it has not seen from one it has, as across a
 *   stretch nobody measured.
 * @property {number} mirrorMs The panels' mirror work, part of `cpuMs`.
 * @property {number} instrumentMs The instruments' part of `cpuMs`.
 * @property {number} inputMs Rays and what follows them, part of `cpuMs`.
 * @property {number} appMs The frame callbacks, less the work charged
 *   inside them; part of `cpuMs`.
 * @property {number} drawMs `renderer.render()`, less the work charged
 *   inside it; part of `cpuMs`.
 * @property {number} draws The last `render()`'s draw calls.
 * @property {number} mirrorDraws How many of `draws` were the panels'.
 * @property {number} gpuMs The latest GPU time to come back, or NaN.
 * @property {number} gpuFrames How many GPU times have come back.
 * @property {boolean | null} gpuSupported Whether the GPU can be timed here;
 *   null until `measureGpu` has been held for a measured frame.
 * @property {() => () => void} measure Measure the CPU side until the
 *   returned function is called. Held by more than one caller, it stops
 *   with the last of them.
 * @property {() => () => void} measureGpu Time the GPU as well, on the same
 *   terms.
 * @property {(now: number) => void} begin The top of a frame.
 * @property {(now: number) => void} beginApp Before the frame callbacks.
 * @property {(now: number) => void} endApp After them.
 * @property {(now: number, mirrorDraws: number) => void} beginDraw Before
 *   `renderer.render()`, with the panels' draw count so far.
 * @property {(now: number, draws: number, mirrorDraws: number) => void}
 *   endDraw After it, with its draw calls and the panels' count again.
 * @property {(now: number) => void} end The end of the frame.
 * @property {(account: WorkAccount, ms: number) => void} charge Work done
 *   by the code that charges it.
 */

/**
 * @typedef {object} TimerQueryExtension
 * @property {number} TIME_ELAPSED_EXT
 * @property {number} GPU_DISJOINT_EXT
 */

/**
 * A held count, for `measure` and `measureGpu`: the returned function lets
 * go once, however often it is called.
 *
 * @param {(holders: number) => void} changed
 * @returns {() => () => void}
 */
export function holdCount(changed) {
  let holders = 0;
  return () => {
    holders += 1;
    changed(holders);
    let held = true;
    return () => {
      if (held) {
        held = false;
        holders -= 1;
        changed(holders);
      }
    };
  };
}

/**
 * @param {WebGL2RenderingContext | null} gl Null where there is no context
 *   to time, as under a test runner with a made-up renderer.
 * @returns {FrameTiming}
 */
export function createFrameTiming(gl) {
  let spanStart = 0;
  let inFrame = false;
  let mirror = 0;
  let instrument = 0;
  let input = 0;
  let outside = 0;
  // Everything charged inside the span so far, for taking it out of the
  // phase it ran in.
  let charged = 0;
  let phaseStart = 0;
  let phaseCharged = 0;
  let app = 0;
  let draw = 0;
  let draws = 0;
  let mirrorDrawsBefore = 0;
  let mirrorDraws = 0;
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

  /** @param {number} now */
  function phaseTime(now) {
    return now - phaseStart - (charged - phaseCharged);
  }

  /** @param {number} now */
  function startPhase(now) {
    phaseStart = now;
    phaseCharged = charged;
  }

  /** @type {FrameTiming} */
  const timing = {
    measuring: false,
    cpuMs: 0,
    cpuFrames: 0,
    mirrorMs: 0,
    instrumentMs: 0,
    inputMs: 0,
    appMs: 0,
    drawMs: 0,
    draws: 0,
    mirrorDraws: 0,
    gpuMs: NaN,
    gpuFrames: 0,
    gpuSupported: null,
    measure: holdCount((holders) => {
      timing.measuring = holders > 0;
      if (!timing.measuring) {
        // A frame that was in progress when the last holder let go ends
        // unrecorded, and its charges with it, and so does its GPU query,
        // which no `end` will close now.
        if (running >= 0 && gl && !gl.isContextLost()) {
          gl.endQuery(/** @type {TimerQueryExtension} */ (ext).TIME_ELAPSED_EXT);
          waiting[running] = 0;
        }
        running = -1;
        inFrame = false;
        mirror = 0;
        instrument = 0;
        input = 0;
        outside = 0;
      }
    }),
    measureGpu: holdCount((holders) => {
      gpuHolders = holders;
    }),
    begin(now) {
      spanStart = now;
      inFrame = true;
      charged = 0;
      app = 0;
      draw = 0;
      draws = 0;
      mirrorDraws = 0;
      if (gpuHolders > 0 && gl) {
        beginQuery(gl);
      }
    },
    beginApp: startPhase,
    endApp(now) {
      app += phaseTime(now);
    },
    beginDraw(now, panelDraws) {
      startPhase(now);
      mirrorDrawsBefore = panelDraws;
    },
    endDraw(now, calls, panelDraws) {
      draw += phaseTime(now);
      draws = calls;
      mirrorDraws = panelDraws - mirrorDrawsBefore;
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
      timing.cpuFrames += 1;
      timing.mirrorMs = mirror;
      timing.instrumentMs = instrument;
      timing.inputMs = input;
      timing.appMs = app;
      timing.drawMs = draw;
      timing.draws = draws;
      timing.mirrorDraws = mirrorDraws;
      mirror = 0;
      instrument = 0;
      input = 0;
      outside = 0;
    },
    charge(account, ms) {
      if (account === "mirror") {
        mirror += ms;
      } else if (account === "instrument") {
        instrument += ms;
      } else {
        input += ms;
      }
      if (inFrame) {
        charged += ms;
      } else {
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
 * The frame timing of the scene `ctx` is under, made on the first call and
 * the same record after; null outside a scene `render()` made. Making it
 * measures nothing: hold `measure()` for that.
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
 * @typedef {object} FrameWork
 * @property {() => number} start The clock, or NaN while nothing measures.
 * @property {(started: number) => void} stop Charge the time since `start`.
 */

/**
 * Work nothing measures: outside a scene.
 *
 * @type {FrameWork}
 */
export const UNMEASURED = { start: () => NaN, stop: () => {} };

/**
 * How code charges its work to the scene's frame timing: read the clock
 * with `start` where the work begins and hand it to `stop` where it ends.
 * Both do nothing while nobody holds the timing's `measure`, which is
 * looked up at each `start`, so work set up before the readout is measured
 * once the readout is up, and not after it has gone.
 *
 * @param {WeakKey} ctx
 * @param {WorkAccount} account
 * @returns {FrameWork}
 */
export function frameWork(ctx, account) {
  const host = sceneHostOf(ctx);
  if (host) {
    return {
      start: () => (host.timing?.measuring ? performance.now() : NaN),
      stop(started) {
        if (!Number.isNaN(started)) {
          host.timing?.charge(account, performance.now() - started);
        }
      },
    };
  }
  // A context made before the scene's host, as `render()`'s own
  // controllers' is, finds the host by its renderer once there is one.
  // Outside a scene there is no renderer either, and nothing to charge.
  const renderer = rendererOf(ctx);
  if (!renderer) {
    return UNMEASURED;
  }
  /** @type {import('./sceneServices.js').SceneHost | null} */
  let found = null;
  return {
    start() {
      found ??= sceneHostOfRenderer(renderer);
      return found?.timing?.measuring ? performance.now() : NaN;
    },
    stop(started) {
      if (!Number.isNaN(started)) {
        found?.timing?.charge(account, performance.now() - started);
      }
    },
  };
}

/**
 * @param {WeakKey} ctx
 * @returns {import('three').WebGLRenderer | null}
 */
function rendererOf(ctx) {
  try {
    return RendererContext.get(ctx);
  } catch {
    return null;
  }
}

/**
 * A frame callback that charges each of its runs to `account`: for one
 * whose whole run is one kind of work.
 *
 * @param {WeakKey} ctx
 * @param {WorkAccount} account
 * @param {XRFrameRequestCallback} fn
 * @returns {XRFrameRequestCallback}
 */
export function chargedFrame(ctx, account, fn) {
  const work = frameWork(ctx, account);
  if (work === UNMEASURED) {
    return fn;
  }
  return (time, frame) => {
    const started = work.start();
    try {
      fn(time, frame);
    } finally {
      work.stop(started);
    }
  };
}

/**
 * How the interaction manager puts a pointer's casts on the frame loop
 * (`InteractionManager.addController`): in the cast phase, after every
 * panel has flushed (`onCastFrame`), and charged to the input account.
 * `render()` hands it in for each hand and `mouse()` for the mouse.
 *
 * @param {WeakKey} ctx
 * @returns {(fn: XRFrameRequestCallback) => () => void}
 */
export function castFrames(ctx) {
  return (fn) => onCastFrame(ctx, chargedFrame(ctx, "input", fn));
}
