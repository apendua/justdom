/**
 * What a row of the desk's Charts log costs once the log is full: the desk in
 * a session on the emulated headset, its timers running, the head still.
 *
 *   node bench/deskCharts.browser.mjs
 *   ROWS=10 CASES=published,append node bench/deskCharts.browser.mjs
 *   SPLIT=1 node bench/deskCharts.browser.mjs   # also where the commit goes
 *
 * The log timer (`logRow` in the desk's `charts.ts`, every 2.2 s) appends a
 * row and, once the log holds `LOG_ROWS` (40), removes the first. On a
 * headset that is where the desk hitches: every row of a full log is
 * followed by a frame callback over 25 ms. The bench fills the log to 40 rows
 * once the session is up, so it starts where the headset is after 70 s, and
 * then records `ROWS` rows (20) in each of three cases:
 *
 * - **published**: the desk as it is; each row removes the first, which
 *   moves the 39 rows that stay and flips `.log-row:nth-child(even)` on
 *   every one of them.
 * - **append**: the first row is never removed (`remove()` on a row of the
 *   log does nothing), as if `LOG_ROWS` were raised. Nothing moves and no
 *   stripe flips; the row's own cost.
 * - **flip**: as `append`, and with each row a `display: none` row goes in
 *   before the first, or comes out again if the last row put it there.
 *   Every stripe flips and nothing that shows moves. The insertion is still
 *   a change to the log's children, so every row after it re-reads its box
 *   (`#childrenMoved`), as it does on a removal; the difference from
 *   `append` is the flip's restyle and that re-read together.
 *
 * The browser's own `scroll` events are stopped and every scroll announces
 * itself, as on a headset, where the page is not drawn
 * (`bench/scriptScroll.browser.mjs` says why).
 *
 * For each case it prints, as the median with the lowest and highest over
 * the rows:
 *
 * - the commit frame: the animation frame in which the portal's commit put
 *   the row into the scene (it empties the set it had queued the row in,
 *   `pendingAttachments`). Its time, and its extra over the run's median
 *   frame;
 * - the warming frames: how many frames ran between the row and its commit,
 *   and the longest of them. The count follows the warm budget, which
 *   follows the frame interval, about 95 ms under SwiftShader, so it does
 *   not compare with a headset's;
 * - the time of the portal's `MutationObserver` callbacks inside the log
 *   timer's task, and inside each other chart timer's.
 *
 * A frame's time is its `requestAnimationFrame` callback, which in the
 * emulator holds the session's frame and so the portal's tick.
 *
 * With `SPLIT=1`, each case is recorded a second time under a trace with
 * V8's sampler on, and the bench prints how the commit frames' samples split
 * between the warm phase (`#warmLane`), the effects (`#runTask`), restyling
 * boxes (`setFromElement`) and the boxes writing their paint again
 * (`writeRectUniforms`, `writeGradientUniforms`), each counted when it is
 * anywhere on a sample's stack, so the effects hold the other two. None of
 * them stands for the new row: its build is spread over functions that
 * every box runs. The frame times above always come from the recording with
 * the sampler off.
 */
import { APPS } from "./emulatorApps.mjs";

const ROWS = Number(process.env.ROWS ?? 20);
const LOOK = process.env.LOOK ?? "beige";
const CASES = (process.env.CASES ?? "published,append,flip").split(",");
const SPLIT = process.env.SPLIT === "1";
/** `LOG_ROWS` in the desk's `charts.ts`. */
const LOG_ROWS = 40;
/** The chart timers' intervals in `charts.ts`, by what each draws. */
const TIMERS = { logRow: 2200, line: 1400, bars: 2600, donut: 3100, gauges: 1700 };
/**
 * The shortest `requestAnimationFrame` callback counted as a frame. The
 * emulator runs a loop of its own beside the session's, whose callbacks take
 * a few hundredths of a millisecond.
 */
const MIN_FRAME_MS = 1;
/** How long after a row its commit may come and still be its own. */
const COMMIT_WINDOW_MS = 1500;
/** The functions the split counts, by what they stand for. */
const SPLIT_PARTS = {
  warm: ["#warmLane"],
  effects: ["#runTask"],
  restyling: ["setFromElement"],
  repainting: ["writeRectUniforms", "writeGradientUniforms"],
};

/**
 * Wrap what the measurement times, before the page loads.
 *
 * @param {{ kase: string, intervals: Record<string, number>, minFrameMs: number }} options
 */
function instrument({ kase, intervals, minFrameMs: MIN_FRAME_MS }) {
  const byMs = new Map(Object.entries(intervals).map(([name, ms]) => [ms, name]));
  const stats = {
    kase,
    recording: false,
    /** @type {{ start: number, ms: number }[]} */
    frames: [],
    /** @type {number[]} */
    commits: [],
    /** @type {number[]} */
    rows: [],
    /** @type {{ timer: string, ms: number }[]} */
    callbacks: [],
    /** @type {string | null} */
    timer: null,
    log: /** @type {Element | null} */ (null),
    hidden: /** @type {Element | null} */ (null),
    /** Whether the last row's commit has yet to come. */
    awaiting: false,
    /** The row the log timer appended last. @type {Element | null} */
    row: /** @type {Element | null} */ (null),
    /** The set the row was queued in for its commit. @type {Set<unknown> | null} */
    queue: /** @type {Set<unknown> | null} */ (null),
  };
  /** @type {any} */ (window).deskCharts = stats;

  window.addEventListener(
    "scroll",
    (event) => {
      if (event.isTrusted) {
        event.stopImmediatePropagation();
      }
    },
    true,
  );

  const raf = window.requestAnimationFrame;
  window.requestAnimationFrame = (callback) =>
    raf.call(window, (time) => {
      const start = performance.now();
      try {
        callback(time);
      } finally {
        const ms = performance.now() - start;
        // Callbacks that do next to nothing are other loops' (the
        // emulator's own), not the session's frame.
        if (stats.recording && ms >= MIN_FRAME_MS) {
          stats.frames.push({ start, ms });
        }
      }
    });

  const Observer = window.MutationObserver;
  window.MutationObserver = class extends Observer {
    /** @param {MutationCallback} callback */
    constructor(callback) {
      super((records, observer) => {
        const timer = stats.timer;
        const start = performance.now();
        try {
          callback(records, observer);
        } finally {
          if (stats.recording && timer) {
            stats.callbacks.push({ timer, ms: performance.now() - start });
          }
        }
      });
    }
  };

  const remove = Element.prototype.remove;
  Element.prototype.remove = function () {
    if (stats.kase !== "published" && stats.log && this.parentElement === stats.log) {
      return;
    }
    remove.call(this);
  };

  // The commit: a portal queues each node it builds in a set
  // (`pendingAttachments`, by `attach` in `portalNodes.js`), and its commit
  // puts them into the scene and empties the set. So that set is found as
  // the row goes into it, and the row's commit is when it is next emptied.
  // The row goes into a few other sets on its way, so an add of the row is
  // checked against its caller: a stack is looked at only then, a few times
  // a row and never in a commit frame. Otherwise each hook costs a
  // comparison a call and allocates nothing.
  const add = Set.prototype.add;
  Set.prototype.add = function (value) {
    if (
      stats.awaiting &&
      value === stats.row &&
      /at attach \(.*portalNodes\.js/.test(String(new Error().stack))
    ) {
      stats.queue = this;
    }
    return add.call(this, value);
  };
  const clear = Set.prototype.clear;
  Set.prototype.clear = function () {
    if (stats.awaiting && this === stats.queue && this.has(stats.row)) {
      stats.awaiting = false;
      stats.commits.push(performance.now());
    }
    return clear.call(this);
  };

  const setInterval = window.setInterval;
  window.setInterval = /** @type {any} */ (
    (/** @type {Function} */ callback, /** @type {number} */ ms, /** @type {any[]} */ ...rest) =>
      setInterval(
        (/** @type {any[]} */ ...args) => {
          const name = byMs.get(ms) ?? null;
          stats.timer = name;
          callback(...args);
          if (name === "logRow" && stats.log) {
            if (stats.kase === "flip") {
              // In at one row and out at the next, so the stripes flip at
              // every row and the log does not grow by more than its rows.
              if (stats.hidden) {
                remove.call(stats.hidden);
                stats.hidden = null;
              } else {
                const hidden = document.createElement("div");
                hidden.className = "log-row";
                hidden.style.display = "none";
                stats.log.prepend(hidden);
                stats.hidden = hidden;
              }
            }
            if (stats.recording) {
              stats.rows.push(performance.now());
              stats.row = stats.log.lastElementChild;
              stats.queue = null;
              stats.awaiting = true;
            }
          }
          // The observer's callback is a microtask queued by the first
          // mutation, so it runs before this one: inside the timer's task.
          queueMicrotask(() => {
            stats.timer = null;
          });
        },
        ms,
        ...rest,
      )
  );
}

/**
 * @param {number[]} values
 * @returns {{ median: number, low: number, high: number }}
 */
function spread(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return {
    median: sorted[Math.floor(sorted.length / 2)] ?? NaN,
    low: sorted[0] ?? NaN,
    high: sorted[sorted.length - 1] ?? NaN,
  };
}

/**
 * @param {number[]} values
 * @param {number} [digits]
 * @returns {string}
 */
function show(values, digits = 1) {
  const { median, low, high } = spread(values);
  return `${median.toFixed(digits)} (${low.toFixed(digits)}-${high.toFixed(digits)})`;
}

/**
 * Patch the page's own copy of `PaintBatch`, so the commit can be seen,
 * and fill the log to `LOG_ROWS`.
 *
 * @param {import("playwright-core").Page} page
 */
async function prepare(page) {
  const ready = await page.evaluate(async (rows) => {
    const stats = /** @type {any} */ (window).deskCharts;
    const resources = performance.getEntriesByType("resource").map((entry) => entry.name);
    const updatesUrl = resources.find((name) => name.includes("/elements/renderingUpdates.js"));
    if (!updatesUrl) {
      return "the page loaded no renderingUpdates.js";
    }

    const updates = await import(/* @vite-ignore */ updatesUrl);
    updates.announceScrollsForTests(true);
    const log = document.querySelector("[data-log]");
    if (!log || !log.firstElementChild) {
      return "the desk has no [data-log] with rows";
    }
    stats.log = log;
    while (log.children.length < rows) {
      log.append(log.firstElementChild.cloneNode(true));
    }
    return null;
  }, LOG_ROWS);
  if (ready) {
    throw new Error(ready);
  }
  // Let the filled log settle into the scene before anything is counted.
  await page.waitForTimeout(5000);
}

/**
 * Record `ROWS` rows.
 *
 * @param {import("playwright-core").Page} page
 */
async function record(page) {
  await page.evaluate(() => {
    const stats = /** @type {any} */ (window).deskCharts;
    stats.frames = [];
    stats.commits = [];
    stats.rows = [];
    stats.callbacks = [];
    stats.recording = true;
  });
  await page.waitForFunction(
    (rows) => /** @type {any} */ (window).deskCharts.rows.length >= rows,
    ROWS,
    {
      timeout: (ROWS + 4) * TIMERS.logRow * 2,
      polling: 500,
    },
  );
  // The last row's commit comes after it.
  await page.waitForTimeout(COMMIT_WINDOW_MS);
  return /** @type {{ frames: { start: number, ms: number }[], commits: number[], rows: number[], callbacks: { timer: string, ms: number }[], logLength: number }} */ (
    await page.evaluate(() => {
      const stats = /** @type {any} */ (window).deskCharts;
      stats.recording = false;
      const { frames, commits, rows, callbacks } = stats;
      return { frames, commits, rows, callbacks, logLength: stats.log.children.length };
    })
  );
}

/**
 * Each row's commit frame and the frames before it.
 *
 * @param {Awaited<ReturnType<typeof record>>} run
 */
function commits(run) {
  return run.rows.flatMap((row) => {
    const at = run.commits.find((time) => time >= row && time < row + COMMIT_WINDOW_MS);
    if (at === undefined) {
      return [];
    }
    const frame = run.frames.find((f) => f.start <= at && at <= f.start + f.ms);
    if (!frame) {
      return [];
    }
    const warming = run.frames.filter((f) => f.start > row && f.start < frame.start);
    return [{ row, frame, warming }];
  });
}

/**
 * The commit frames' samples, split by `SPLIT_PARTS`, as a share of the
 * samples taken in commit frames, from a recording with V8's sampler on.
 *
 * The profile's times are microseconds on the browser's monotonic clock,
 * and `performance.now()` is not. So each commit frame goes into a trace as
 * a `performance.measure`, which the trace places on that same clock.
 *
 * @param {import("playwright-core").Page} page
 */
async function split(page) {
  const cdp = await page.context().newCDPSession(page);
  /** @type {any[]} */
  const events = [];
  cdp.on("Tracing.dataCollected", (event) => events.push(...event.value));
  const done = new Promise((resolve) => cdp.once("Tracing.tracingComplete", resolve));
  await cdp.send("Profiler.enable");
  await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
  await cdp.send("Profiler.start");
  const run = await record(page);
  const { profile } = await cdp.send("Profiler.stop");
  await cdp.send("Tracing.start", {
    traceConfig: { includedCategories: ["blink.user_timing"] },
    transferMode: "ReportEvents",
  });
  await page.evaluate(
    (frames) => {
      for (const frame of frames) {
        performance.measure("desk-charts-commit", {
          start: frame.start,
          end: frame.start + frame.ms,
        });
      }
    },
    commits(run).map((commit) => commit.frame),
  );
  await cdp.send("Tracing.end");
  await done;
  await cdp.detach();

  // A measure is a begin and an end event that share an id.
  /** @type {Map<string, number[]>} */
  const marks = new Map();
  for (const e of events) {
    if (e.name === "desk-charts-commit") {
      const key = `${e.ph}:${e.id2?.local ?? e.id}`;
      marks.set(key, [...(marks.get(key) ?? []), e.ts]);
    }
  }
  const windows = [...marks]
    .filter(([key]) => key.startsWith("b:"))
    .flatMap(([key, begins]) =>
      begins.map((ts, i) => [ts, marks.get(`e${key.slice(1)}`)?.[i] ?? ts]),
    )
    .sort((a, b) => a[0] - b[0]);

  /** @type {Map<number, { name: string, parent?: number }>} */
  const nodes = new Map();
  for (const node of profile.nodes) {
    nodes.set(node.id, { name: node.callFrame.functionName });
  }
  for (const node of profile.nodes) {
    for (const child of node.children ?? []) {
      const entry = nodes.get(child);
      if (entry) {
        entry.parent = node.id;
      }
    }
  }
  /** @type {{ ts: number, node: number }[]} */
  const samples = [];
  let ts = profile.startTime;
  for (let i = 0; i < (profile.samples ?? []).length; i++) {
    ts += profile.timeDeltas?.[i] ?? 0;
    samples.push({ ts, node: /** @type {number[]} */ (profile.samples)[i] });
  }
  /** @type {Record<string, number>} */
  const counts = Object.fromEntries(Object.keys(SPLIT_PARTS).map((part) => [part, 0]));
  let inside = 0;
  for (const { ts, node } of samples) {
    if (!windows.some(([from, to]) => ts >= from && ts <= to)) {
      continue;
    }
    /** @type {Set<string>} */
    const stack = new Set();
    for (
      let id = /** @type {number | undefined} */ (node);
      id !== undefined;
      id = nodes.get(id)?.parent
    ) {
      const name = nodes.get(id)?.name;
      if (name === undefined) {
        break;
      }
      stack.add(name);
    }
    if (stack.has("(idle)") || stack.has("(program)") || stack.has("(garbage collector)")) {
      continue;
    }
    inside += 1;
    for (const [part, names] of Object.entries(SPLIT_PARTS)) {
      if (names.some((name) => stack.has(name))) {
        counts[part] += 1;
      }
    }
  }
  return { frames: windows.length, inside, counts };
}

for (const kase of CASES) {
  if (!["published", "append", "flip"].includes(kase)) {
    throw new Error(`no case called ${kase}`);
  }
  await APPS.desk(
    async (page, _base, label) => {
      await prepare(page);
      const run = await record(page);
      const found = commits(run);
      if (kase === "published" && run.logLength !== LOG_ROWS) {
        // The desk's cap moved: no row removed the first, and the figures
        // below would be append-only ones under this case's name.
        throw new Error(`the log ended with ${run.logLength} rows; is LOG_ROWS still the desk's?`);
      }
      if (found.length < run.rows.length / 2) {
        // The commit no longer empties the set the row was queued in, or
        // the rows stopped
        // reaching the scene: no figure below would mean anything.
        throw new Error(`found a commit for only ${found.length} of ${run.rows.length} rows`);
      }
      const ordinary = spread(run.frames.map((frame) => frame.ms)).median;
      console.log(
        `\n${label}, ${kase}, ${found.length} of ${run.rows.length} rows with their commit found, ` +
          `log filled to ${LOG_ROWS} rows first`,
      );
      console.log(`  ordinary frame (median of all): ${ordinary.toFixed(1)} ms`);
      console.log(
        `  commit frame: ${show(found.map((c) => c.frame.ms))} ms, ` +
          `extra ${show(found.map((c) => c.frame.ms - ordinary))} ms`,
      );
      console.log(
        `  warming frames before it: ${show(
          found.map((c) => c.warming.length),
          0,
        )}, ` + `longest ${show(found.map((c) => Math.max(0, ...c.warming.map((f) => f.ms))))} ms`,
      );
      for (const timer of Object.keys(TIMERS)) {
        const times = run.callbacks.filter((c) => c.timer === timer).map((c) => c.ms);
        if (times.length > 0) {
          console.log(`  observer callback in ${timer}: ${show(times)} ms over ${times.length}`);
        }
      }
      if (SPLIT) {
        const { frames, inside, counts } = await split(page);
        const parts = Object.entries(counts)
          .map(([part, count]) => `${part} ${((100 * count) / Math.max(inside, 1)).toFixed(0)}%`)
          .join(", ");
        console.log(`  commit frames' samples (${frames} frames, ${inside} samples): ${parts}`);
      }
    },
    {
      look: LOOK,
      setUp: (page) =>
        page.addInitScript(instrument, { kase, intervals: TIMERS, minFrameMs: MIN_FRAME_MS }),
    },
  );
}
