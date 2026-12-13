import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { just } from "justdom-signal";
import { children } from "justdom-core";
import { createDiagnostics } from "./diagnostics.js";
import { CHIP_BARS, OPEN_KEY, PageReadout } from "./pageReadout.js";

/** A page's storage, as far as the chip uses it. */
const storage = new Map();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    /** @param {string} key */
    getItem: (key) => storage.get(key) ?? null,
    /**
     * @param {string} key
     * @param {string} value
     */
    setItem: (key, value) => storage.set(key, value),
  },
});

/**
 * The page readout mounted into a place of its own, for as long as `fn` runs.
 *
 * @param {import('./diagnostics.js').DiagnosticsControls} controls
 * @param {(place: HTMLElement) => void | Promise<void>} fn
 * @param {typeof PageReadout} [readout]
 */
async function withReadout(controls, fn, readout = PageReadout) {
  const place = document.createElement("div");
  document.body.append(place);
  const subscription = just(place, [children(readout(controls))]).subscribe({});
  try {
    await fn(place);
  } finally {
    subscription.unsubscribe();
    place.remove();
  }
}

/** @param {HTMLElement} place */
const chipOf = (place) => {
  const found = place.querySelector("button");
  assert.ok(found, "the chip");
  return found;
};

/** @param {HTMLElement} place */
const switchOf = (place) =>
  [...place.querySelectorAll("div")].find((element) => element.textContent === "FPSCPU/GPUAVGTEXT");

describe("the readout on the page", () => {
  test("starts as the chip alone, and a tap opens the HUD's card under it", async () => {
    const controls = createDiagnostics();
    await withReadout(controls, (place) => {
      assert.equal(switchOf(place), undefined, "closed to start with");
      chipOf(place).click();
      assert.ok(switchOf(place), "the card, switch and all");
      assert.equal(storage.get(OPEN_KEY), "1", "and remembered");
      chipOf(place).click();
      assert.equal(switchOf(place), undefined);
      assert.equal(storage.get(OPEN_KEY), "0");
    });
  });

  test("leaves the keyboard where it was after a press", async () => {
    // A focused chip takes the next Space or Enter as another press, and in
    // the desktop emulator those keys are the app's: Castle's shot opened
    // and closed the card. Goes red with the press's focus left to happen.
    const controls = createDiagnostics();
    await withReadout(controls, (place) => {
      const chip = chipOf(place);
      // What a browser does with a press of the mouse on a button, which
      // jsdom does not: focus it, unless the press is cancelled.
      const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
      if (chip.dispatchEvent(press)) {
        chip.focus();
      }
      chip.click();
      assert.notEqual(document.activeElement, chip);
      chip.click();
    });
  });

  test("is the HUD's card: its switch steps through the same views", async () => {
    const controls = createDiagnostics();
    await withReadout(controls, (place) => {
      chipOf(place).click();
      const viewSwitch = switchOf(place);
      assert.ok(viewSwitch);
      viewSwitch.click();
      assert.equal(controls.view.get(), "timings");
      assert.match(place.textContent ?? "", /cpu--gpums/);
      chipOf(place).click();
    });
  });

  test("shows the frame rate and the newest bars of the chart on the chip", async () => {
    const controls = createDiagnostics();
    await withReadout(controls, (place) => {
      assert.match(chipOf(place).textContent ?? "", /^--FPS/, "nothing to say yet");
      controls.reading.set({
        fps: 57.4,
        cpuMs: null,
        mirrorMs: null,
        drawMs: null,
        callbacksMs: null,
        otherMs: null,
        instrumentMs: null,
        gpuMs: null,
        draws: null,
        mirrorDraws: null,
      });
      assert.match(chipOf(place).textContent ?? "", /^57FPS/);
      const bars = chipOf(place).querySelectorAll("span > div");
      assert.equal(bars.length, CHIP_BARS);
      const sample = {
        fps: 30,
        cpuMs: null,
        cpuWorstMs: null,
        mirrorMs: null,
        drawMs: null,
        callbacksMs: null,
        otherMs: null,
        gpuMs: null,
        gpuWorstMs: null,
      };
      controls.ceiling.set(60);
      controls.history.set([sample]);
      const newest = /** @type {HTMLElement} */ (bars[CHIP_BARS - 1]);
      assert.equal(newest.style.transform, "scaleY(0.5)", "the newest sample on the right");
    });
  });

  test("opens as the page last left it", async () => {
    storage.set(OPEN_KEY, "1");
    // A page loaded afresh: the module evaluated again, reading storage anew.
    const again = new URL("./pageReadout.js?reloaded", import.meta.url).href;
    const fresh = /** @type {typeof import('./pageReadout.js')} */ (await import(again));
    await withReadout(
      createDiagnostics(),
      (place) => {
        assert.ok(switchOf(place), "open");
      },
      fresh.PageReadout,
    );
  });
});
