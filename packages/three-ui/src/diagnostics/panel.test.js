import { describe, test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { HUD_PANEL_ORDER, InteractionContext, InteractionManager } from "justdom-three";
import { createDiagnostics } from "./diagnostics.js";
import { Panel } from "./panel.js";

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

  test("hangs left of the middle, below the eye line or above it as it is placed", () => {
    // Goes red where the panel ignores `place` and hangs below whatever the
    // controls say.
    const ctx = InteractionContext.set({}, new InteractionManager());
    /** @type {Record<string, THREE.Object3D>} */
    const hung = {};
    for (const place of /** @type {const} */ (["below", "above"])) {
      const camera = new THREE.Group();
      /** @type {(() => void) | undefined} */
      let unmount;
      const subscription = Panel(ctx, createDiagnostics({ place })).subscribe((component) => {
        unmount = component.addTo(camera);
      });
      try {
        assert.equal(camera.children.length, 1, `the ${place} panel`);
        hung[place] = camera.children[0].clone(false);
      } finally {
        unmount?.();
        subscription.unsubscribe();
      }
    }
    assert.ok(hung.below.position.y < 0, `below at y ${hung.below.position.y}`);
    assert.ok(hung.above.position.y > 0, `above at y ${hung.above.position.y}`);
    for (const place of ["below", "above"]) {
      assert.ok(hung[place].position.x < 0, `${place} at x ${hung[place].position.x}`);
      assert.ok(hung[place].position.z < 0, `${place} at z ${hung[place].position.z}`);
    }
    // Each is tilted to face the eye: a card under the eye line leans back
    // up towards it, one over it leans down.
    assert.ok(hung.below.rotation.x < 0, `below tilted ${hung.below.rotation.x}`);
    assert.ok(hung.above.rotation.x > 0, `above tilted ${hung.above.rotation.x}`);
  });

  test("takes only a place it knows", () => {
    // @ts-expect-error A place is below or above, and nothing else.
    createDiagnostics({ place: "right" });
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

  /** The switch on the panel's page: the element whose text names all four. */
  function findSwitch() {
    const found = [...document.body.querySelectorAll("div")].find(
      (element) => element.textContent === "FPSCPU/GPUAVGTEXT",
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
      assert.equal(controls.view.get(), "text");
      viewSwitch.click();
      assert.equal(controls.view.get(), "fps");
    });
  });

  test("shows what the view says, and only that", async () => {
    const controls = createDiagnostics({ view: "timings" });
    await withPanel(controls, () => {
      const page = () => document.body.textContent ?? "";
      assert.match(page(), /cpu--gpums/);
      assert.match(page(), /mirrordrawcallbacksother/, "the parts' key");
      assert.doesNotMatch(page(), /full height/);
      controls.view.set("averages");
      assert.match(page(), /WORST/);
      assert.doesNotMatch(page(), /cpu--gpums/);
      assert.doesNotMatch(page(), /longest/);
      controls.view.set("text");
      assert.match(page(), /longest/);
      assert.doesNotMatch(page(), /mirror/);
      controls.view.set("fps");
      assert.match(page(), /full height/);
      assert.doesNotMatch(page(), /WORST/);
      assert.doesNotMatch(page(), /longest/);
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
   * A bar of the given frame rate and GPU time, the rest of it empty.
   *
   * @param {number} fps
   * @param {number | null} [gpuMs]
   * @returns {import('./frameMeter.js').Sample}
   */
  function bar(fps, gpuMs = null) {
    return {
      fps,
      cpuMs: null,
      cpuWorstMs: null,
      mirrorMs: null,
      drawMs: null,
      callbacksMs: null,
      otherMs: null,
      gpuMs,
      gpuWorstMs: gpuMs,
    };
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

  test("colours each GPU bar by the frame rate it would allow", async () => {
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
      assert.equal(counts["rgba(255, 255, 255, 0.8)"], 1, "a worst-frame tick on the chart");
      assert.equal(counts["rgb(255, 138, 128)"], 2, "red for 15 and 40 ms, past 13.9 at the top");
    });
  });

  /**
   * The CPU chart's last bar: its four parts and its tick.
   *
   * @returns {HTMLElement[]}
   */
  function lastCpuBar() {
    const bar = [...document.body.querySelectorAll("div")]
      .reverse()
      .find(
        (element) =>
          element.children.length === 5 &&
          /** @type {HTMLElement} */ (element.lastElementChild).style.marginBottom !== "",
      );
    assert.ok(bar, "the CPU chart's last bar, with its parts and its tick");
    return /** @type {HTMLElement[]} */ ([...bar.children]);
  }

  test("stacks a CPU bar from its four parts up to its slowest frame", async () => {
    // At 90 Hz the chart is 1.25 budgets, 13.9 ms, over 110 px: 7.92 px a
    // millisecond. Goes red with the chart two budgets tall, as it was.
    const controls = createDiagnostics({ view: "timings" });
    controls.ceiling.set(90);
    controls.history.set([
      {
        ...bar(90),
        cpuMs: 4.6,
        cpuWorstMs: 6,
        mirrorMs: 1,
        drawMs: 2,
        callbacksMs: 1,
        otherMs: 0.5,
      },
    ]);
    await withPanel(controls, () => {
      const [mirror, draw, callbacks, other, tick] = lastCpuBar();
      // Cut where the parts under each end: 1, 3, 4 and 4.5 ms are 8, 24,
      // 32 and 36 px.
      assert.equal(mirror.style.height, "8px");
      assert.equal(draw.style.height, "16px");
      assert.equal(callbacks.style.height, "8px");
      assert.equal(other.style.height, "4px");
      assert.equal(mirror.style.backgroundColor, "rgba(120, 170, 255, 0.85)");
      assert.equal(tick.style.marginBottom, "12px", "lifted to 48 px, the slowest frame");
      assert.equal(tick.style.backgroundColor, "rgba(255, 255, 255, 0.8)");
    });
  });

  test("holds a bar and its tick at the top of the chart, the tick red", async () => {
    const controls = createDiagnostics({ view: "timings" });
    controls.ceiling.set(90);
    controls.history.set([
      {
        ...bar(30),
        cpuMs: 33,
        cpuWorstMs: 60,
        mirrorMs: 10,
        drawMs: 10,
        callbacksMs: 10,
        otherMs: 3,
      },
    ]);
    await withPanel(controls, () => {
      const [mirror, draw, callbacks, other, tick] = lastCpuBar();
      const heights = [mirror, draw, callbacks, other].map((part) => parseInt(part.style.height));
      assert.deepEqual(heights, [79, 31, 0, 0], "cut at 110 px");
      assert.equal(tick.style.marginBottom, "0px", "at the top, over the bar");
      assert.equal(tick.style.backgroundColor, "rgb(255, 138, 128)");
    });
  });

  test("colours the averages' means and worst frames as the charts do", async () => {
    // At 90 Hz: 84 fps and 6.4 ms keep up, a worst of 58 fps and 17.8 ms
    // allow 64% and 62% of the rate, and the GPU's worst of 40 ms a quarter.
    // The spread and the CPU's parts have no budget of their own, so they
    // stay uncoloured. Goes red with the averages left plain.
    const controls = createDiagnostics({ view: "averages" });
    controls.ceiling.set(90);
    /** @param {number} mean @param {number} worst */
    const spread = (mean, worst) => ({ mean, sd: 1, worst });
    controls.averages.set({
      seconds: 60,
      frames: 5400,
      fps: spread(84, 58),
      cpu: spread(6.4, 17.8),
      mirror: spread(2.6, 12.9),
      draw: spread(2.5, 3.1),
      callbacks: spread(1, 2),
      input: spread(0.6, 1.5),
      app: spread(0.4, 0.5),
      other: spread(0.3, 0.6),
      gpu: spread(8.3, 40),
      instrumentMs: 0.1,
      text: null,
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

  test("names the mirror and the draw with the last frame's draw calls", async () => {
    const controls = createDiagnostics({ view: "averages" });
    await withPanel(controls, () => {
      assert.match(document.body.textContent ?? "", /mirror--/, "no count before a reading");
      controls.reading.set({
        fps: 90,
        cpuMs: 5,
        mirrorMs: 1,
        drawMs: 2,
        callbacksMs: 1,
        otherMs: 1,
        instrumentMs: 0.1,
        gpuMs: null,
        draws: 38,
        mirrorDraws: 6,
      });
      const text = document.body.textContent ?? "";
      assert.match(text, /mirror \(6\)--/);
      assert.match(text, /draw \(38\)--/);
    });
  });

  test("shows the text's averages: per frame, and the longest pieces", async () => {
    const controls = createDiagnostics({ view: "text" });
    /** @param {number} mean @param {number} worst */
    const spread = (mean, worst) => ({ mean, sd: 0.5, worst });
    await withPanel(controls, () => {
      const page = () => (document.body.textContent ?? "").replace(/\s+/g, " ");
      assert.match(page(), /prep--/, "nothing before the first minute");
      controls.averages.set({
        seconds: 60,
        frames: 5400,
        fps: spread(90, 72),
        cpu: null,
        mirror: null,
        draw: null,
        callbacks: null,
        input: null,
        app: null,
        other: null,
        gpu: null,
        instrumentMs: 0.1,
        text: {
          prep: spread(0.3, 9.5),
          draw: spread(0.2, 7.6),
          upload: spread(0.1, 1.9),
          longestDraw: spread(1.2, 3.1),
          longestUpload: spread(0.4, 0.9),
        },
      });
      const text = page();
      assert.match(text, /prep0\.30\.59\.5draw0\.20\.57\.6upload0\.10\.51\.9/);
      assert.match(text, /longestdraw1\.20\.53\.1upload0\.40\.50\.9/);
    });
  });
});
