/**
 * What a script's scroll costs inside the task that makes it: the desk in a
 * session on the emulated headset, its timers running, the head still. The
 * charts' log timer (every 2.2 s) writes a row and scrolls the log to it
 * with `scrollElementBy`.
 *
 *   node bench/scriptScroll.browser.mjs
 *   SECS=60 LOOK=ops node bench/scriptScroll.browser.mjs
 *
 * On a headset the page is not drawn, so the browser sends no `scroll`
 * event and `scrollElementBy` dispatches one inside the timer. The emulator
 * draws the page, so the bench makes it behave as the headset does: every
 * scroll announces itself (`announceScrollsForTests`), and the browser's
 * own `scroll` events are stopped before a panel hears them.
 *
 * For each fire of the log timer it times the `scroll` dispatch and lists
 * the text drawn inside it (`fillText`), then prints the median and worst
 * dispatch and how many fires drew anything. Where the scroll flushes the
 * panel, the text drawn is the labels other timers queued since the last
 * commit (the 1.4 s line and the 2.6 s bars).
 */
import { APPS } from "./emulatorApps.mjs";

const SECS = Number(process.env.SECS ?? 40);
const LOOK = process.env.LOOK ?? "beige";
/** The log timer's interval, `setInterval(logRow, 2200)` in the desk's `charts.ts`. */
const LOG_MS = 2200;

/**
 * Wrap what the measurement times, before the page loads.
 */
function instrument() {
  /**
   * @typedef {{ scrollMs: number, scrolls: number, texts: string[] }} Fire
   */
  const stats = {
    /** @type {Fire[]} */
    fires: [],
    /** @type {Fire | null} */
    current: null,
    inScroll: false,
    logMs: 0,
  };
  /** @type {any} */ (window).scriptScroll = stats;

  // As on a headset, where the page is not drawn: the browser announces
  // no scroll, so only the ones the page dispatches reach a panel.
  window.addEventListener(
    "scroll",
    (event) => {
      if (event.isTrusted) {
        event.stopImmediatePropagation();
      }
    },
    true,
  );

  const dispatch = EventTarget.prototype.dispatchEvent;
  EventTarget.prototype.dispatchEvent = function (event) {
    const fire = stats.current;
    if (event.type !== "scroll" || !fire) {
      return dispatch.call(this, event);
    }
    stats.inScroll = true;
    const start = performance.now();
    try {
      return dispatch.call(this, event);
    } finally {
      fire.scrollMs += performance.now() - start;
      fire.scrolls += 1;
      stats.inScroll = false;
    }
  };

  const fillText = CanvasRenderingContext2D.prototype.fillText;
  CanvasRenderingContext2D.prototype.fillText = /** @type {any} */ (
    /** @this {CanvasRenderingContext2D} */
    function (/** @type {any[]} */ ...args) {
      if (stats.inScroll && stats.current) {
        stats.current.texts.push(String(args[0]));
      }
      return fillText.apply(this, /** @type {any} */ (args));
    }
  );

  const setInterval = window.setInterval;
  window.setInterval = /** @type {any} */ (
    (/** @type {Function} */ callback, /** @type {number} */ ms, /** @type {any[]} */ ...rest) =>
      setInterval(
        (/** @type {any[]} */ ...args) => {
          if (ms !== stats.logMs) {
            callback(...args);
            return;
          }
          /** @type {Fire} */
          const fire = { scrollMs: 0, scrolls: 0, texts: [] };
          stats.current = fire;
          try {
            callback(...args);
          } finally {
            stats.current = null;
            stats.fires.push(fire);
          }
        },
        ms,
        ...rest,
      )
  );
}

/**
 * @param {number[]} values
 * @returns {number}
 */
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

await APPS.desk(
  async (page, _base, label) => {
    // The page's own copy of the module, so the switch is the one its
    // panels read.
    const announced = await page.evaluate(async (logMs) => {
      const url = performance
        .getEntriesByType("resource")
        .map((entry) => entry.name)
        .find((name) => name.includes("/elements/renderingUpdates.js"));
      if (!url) {
        return false;
      }
      const module = await import(/* @vite-ignore */ url);
      if (typeof module.announceScrollsForTests !== "function") {
        return false;
      }
      module.announceScrollsForTests(true);
      /** @type {any} */ (window).scriptScroll.logMs = logMs;
      return true;
    }, LOG_MS);
    if (!announced) {
      throw new Error("the page's renderingUpdates.js has no announceScrollsForTests");
    }
    await page.waitForTimeout(SECS * 1000);
    /** @type {{ scrollMs: number, scrolls: number, texts: string[] }[]} */
    const fires = await page.evaluate(() => /** @type {any} */ (window).scriptScroll.fires);
    const announcedFires = fires.filter((fire) => fire.scrolls > 0);
    if (announcedFires.length === 0) {
      // The desk's interval moved, or its log stopped scrolling: no figure
      // below would mean anything.
      throw new Error(`no ${LOG_MS} ms timer announced a scroll; is LOG_MS still the desk's?`);
    }
    const times = announcedFires.map((fire) => fire.scrollMs);
    const drew = announcedFires.filter((fire) => fire.texts.length > 0);
    console.log(`\n${label}, head still ${SECS} s`);
    console.log(
      `  log timer fires ${fires.length}, ${announcedFires.length} of them scrolled and announced it`,
    );
    console.log(
      `  scroll dispatch: median ${median(times).toFixed(1)} ms, worst ${Math.max(0, ...times).toFixed(1)} ms`,
    );
    console.log(`  fires that drew text inside the dispatch: ${drew.length}`);
    for (const fire of drew) {
      console.log(`    ${fire.scrollMs.toFixed(1)} ms: ${fire.texts.join(" | ")}`);
    }
  },
  { look: LOOK, setUp: (page) => page.addInitScript(instrument) },
);
