import { describe, test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { HUD_PANEL_ORDER, InteractionContext, InteractionManager } from "justdom-three";
import { createDiagnostics } from "./diagnostics.js";
import { Panel, textWorkLine } from "./panel.js";

describe("the diagnostics panel", () => {
  test("is in the HUD, so neither the scene nor an overlay can hide it", () => {
    // A HUD panel carries the depth clear that runs before the HUD draws, an
    // empty mesh ordered just under it. Goes red with the panel drawn in the
    // world, which has no clear, or as an overlay, whose clear runs before
    // the overlays and leaves a nearer menu card to hide the readout.
    const ctx = InteractionContext.set({}, new InteractionManager());
    const camera = new THREE.Group();
    /** @type {(() => void) | undefined} */
    let unmount;
    const subscription = Panel(ctx, createDiagnostics()).subscribe((component) => {
      unmount = component.addTo(camera);
    });
    try {
      /** @type {THREE.Mesh | undefined} */
      let clear;
      camera.traverse((object) => {
        if (object instanceof THREE.Mesh && object.geometry.drawRange.count === 0) {
          clear = object;
        }
      });
      assert.ok(clear, "the HUD's depth clear");
      assert.ok(clear.renderOrder > HUD_PANEL_ORDER - 1, `the clear at ${clear.renderOrder}`);
    } finally {
      unmount?.();
      subscription.unsubscribe();
    }
  });

  test("says how long the longest pieces took, to a tenth of a millisecond", () => {
    const controls = createDiagnostics();
    assert.equal(textWorkLine(controls), "draw -- · upload -- ms");
    controls.textWork.set({ drawMs: 3.14, uploadMs: 0.86 });
    assert.equal(textWorkLine(controls), "draw 3.1 · upload 0.9 ms");
  });

  /**
   * The panel's page, mounted under a made-up camera, for as long as `fn`
   * runs.
   *
   * @param {import('./diagnostics.js').DiagnosticsControls} controls
   * @param {() => void | Promise<void>} fn
   */
  async function withPanel(controls, fn) {
    const ctx = InteractionContext.set({}, new InteractionManager());
    const camera = new THREE.Group();
    /** @type {(() => void) | undefined} */
    let unmount;
    const subscription = Panel(ctx, controls).subscribe((component) => {
      unmount = component.addTo(camera);
    });
    try {
      await fn();
    } finally {
      unmount?.();
      subscription.unsubscribe();
    }
  }

  /** The switch on the panel's page: the element whose text names all three. */
  function findSwitch() {
    const found = [...document.body.querySelectorAll("div")].find(
      (element) => element.textContent === "FPSCPU/GPUAVG",
    );
    assert.ok(found, "the switch");
    return found;
  }

  test("a press on the switch shows the next view, and after the last the first", async () => {
    const controls = createDiagnostics();
    await withPanel(controls, () => {
      const viewSwitch = findSwitch();
      assert.equal(controls.view.get(), "fps");
      viewSwitch.click();
      assert.equal(controls.view.get(), "timings");
      viewSwitch.click();
      assert.equal(controls.view.get(), "averages");
      viewSwitch.click();
      assert.equal(controls.view.get(), "fps");
    });
  });

  test("shows what the view says, and only that", async () => {
    const controls = createDiagnostics({ view: "timings" });
    await withPanel(controls, () => {
      const page = () => document.body.textContent ?? "";
      assert.match(page(), /ms cpu/);
      assert.match(page(), /ms gpu/);
      assert.match(page(), /text ahead/);
      assert.doesNotMatch(page(), /full height/);
      controls.view.set("averages");
      assert.match(page(), /WORST/);
      assert.doesNotMatch(page(), /ms cpu/);
      controls.view.set("fps");
      assert.match(page(), /full height/);
      assert.doesNotMatch(page(), /WORST/);
      assert.doesNotMatch(page(), /text ahead/);
    });
  });

  test("says when the GPU cannot be timed rather than show a dash forever", async () => {
    const controls = createDiagnostics({ view: "timings" });
    await withPanel(controls, () => {
      controls.gpuSupported.set(false);
      assert.match(document.body.textContent ?? "", /n\/a/);
    });
  });

  /**
   * A bar of the given frame rate and CPU time, the rest of it empty.
   *
   * @param {number} fps
   * @param {number | null} [cpuMs]
   * @returns {import('./frameMeter.js').Sample}
   */
  function bar(fps, cpuMs = null) {
    return { fps, cpuMs, cpuWorstMs: cpuMs, panelsMs: null, gpuMs: null, gpuWorstMs: null };
  }

  /**
   * How many elements on the page wear each background colour.
   *
   * @returns {Record<string, number>}
   */
  function backgrounds() {
    /** @type {Record<string, number>} */
    const counts = {};
    for (const element of document.body.querySelectorAll("div")) {
      const colour = element.style.backgroundColor;
      if (colour) {
        counts[colour] = (counts[colour] ?? 0) + 1;
      }
    }
    return counts;
  }

  test("colours each frame rate bar by the share of the display's rate it is", async () => {
    const controls = createDiagnostics();
    controls.ceiling.set(90);
    controls.history.set([bar(90), bar(88), bar(60), bar(20)]);
    await withPanel(controls, () => {
      const counts = backgrounds();
      assert.equal(counts["rgba(126, 231, 168, 0.72)"], 2);
      assert.equal(counts["rgba(247, 208, 96, 0.72)"], 1);
      assert.equal(counts["rgba(255, 138, 128, 0.72)"], 1);
    });
  });

  test("colours each frame time bar by the frame rate it would allow", async () => {
    // 11.1 ms is the budget at 90 Hz: 5 ms keeps up, 15 ms allows 74% of
    // the rate and 40 ms a quarter of it. Goes red if a time is coloured as
    // a rate, where a longer time would read as healthier.
    const controls = createDiagnostics({ view: "timings" });
    controls.ceiling.set(90);
    controls.history.set([bar(90, 5), bar(70, 15), bar(30, 40)]);
    await withPanel(controls, () => {
      const counts = backgrounds();
      assert.equal(counts["rgba(126, 231, 168, 0.72)"], 1);
      assert.equal(counts["rgba(247, 208, 96, 0.72)"], 1);
      assert.equal(counts["rgba(255, 138, 128, 0.72)"], 1);
      assert.equal(counts["rgba(255, 255, 255, 0.8)"], 3, "a worst-frame tick over each bar");
    });
  });

  test("stacks a CPU bar from the panels' part up to its slowest frame", async () => {
    // At 90 Hz the chart is 22.2 ms over 34 px: 5 ms of which 2 are the
    // panels', with a slowest frame of 15 ms.
    const controls = createDiagnostics({ view: "timings" });
    controls.ceiling.set(90);
    controls.history.set([
      { fps: 90, cpuMs: 5, cpuWorstMs: 15, panelsMs: 2, gpuMs: null, gpuWorstMs: null },
    ]);
    await withPanel(controls, () => {
      const bar = [...document.body.querySelectorAll("div")]
        .reverse()
        .find(
          (element) =>
            element.children.length === 3 &&
            /** @type {HTMLElement} */ (element.lastElementChild).style.marginBottom !== "",
        );
      assert.ok(bar, "the CPU chart's last bar, with its three parts");
      const [panels, rest, tick] = /** @type {HTMLElement[]} */ ([...bar.children]);
      assert.equal(panels.style.height, "3px");
      assert.equal(rest.style.height, "5px", "8 px for the mean, less the panels' 3");
      assert.equal(tick.style.marginBottom, "15px", "lifted to 23 px, the slowest frame");
    });
  });

  test("colours the averages' means and worst frames as the charts do", async () => {
    // At 90 Hz: 84 fps and 6.4 ms keep up, a worst of 58 fps and 17.8 ms
    // allow 64% and 62% of the rate, and the GPU's worst of 40 ms a quarter.
    // The spread and the panels' and scene's parts have no budget of their
    // own, so they stay uncoloured. Goes red with the averages left plain.
    const controls = createDiagnostics({ view: "averages" });
    controls.ceiling.set(90);
    /** @param {number} mean @param {number} worst */
    const spread = (mean, worst) => ({ mean, sd: 1, worst });
    controls.averages.set({
      seconds: 60,
      frames: 5400,
      fps: spread(84, 58),
      cpu: spread(6.4, 17.8),
      panels: spread(2.6, 12.9),
      scene: spread(3.8, 5.6),
      gpu: spread(8.3, 40),
      instrumentMs: 0.1,
    });
    await withPanel(controls, () => {
      /** @type {Record<string, number>} */
      const counts = {};
      for (const element of document.body.querySelectorAll("div")) {
        const colour = element.style.color;
        if (colour.endsWith("0.92)") && !colour.startsWith("rgba(255, 255, 255")) {
          counts[colour] = (counts[colour] ?? 0) + 1;
        }
      }
      assert.deepEqual(counts, {
        "rgba(126, 231, 168, 0.92)": 3,
        "rgba(247, 208, 96, 0.92)": 2,
        "rgba(255, 138, 128, 0.92)": 1,
      });
    });
  });
});
