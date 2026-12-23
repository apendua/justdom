import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  LONG_RUN_STRIDE,
  MAX_BEHIND_FRAMES,
  SMOOTH_FRAMES,
  watchAncestorAnimations,
} from "./ancestorAnimations.js";
import { resetRenderingUpdatesForTests } from "../renderingUpdates.js";
import { fakeClock } from "../../testing/clock.js";
import { fakeFrames, PAST_THE_TIMEOUT, renderingStep } from "../../testing/frames.js";
import { syntheticEvent } from "../../testing/events.js";

/**
 * @import {MutationBatch} from './animationClock.js';
 */

/**
 * An animation the way `getAnimations()` reports one, moving `property`
 * for `duration` ms. With no `startTime` it is one started where the page
 * is not rendered, which moves only when something moves it.
 *
 * @param {string} property camelCased, as keyframes name it.
 * @param {number} [duration]
 * @param {number | null} [startTime]
 */
function fakeAnimation(property, duration = 1000, startTime = null) {
  return {
    currentTime: 0,
    startTime,
    effect: { getKeyframes: () => [{ [property]: "a" }, { [property]: "b" }] },
    get playState() {
      return this.currentTime >= duration ? "finished" : "running";
    },
    pending: false,
  };
}

/**
 * A wrapper in the document with `panels` roots in it, each followed by a
 * watcher of its own, and the animations the wrapper reports.
 *
 * Unless `still`, each root reports a new width each time it is measured,
 * so every frame has something that moved, as an animation does.
 *
 * @param {{ panels?: number, held?: () => boolean, behind?: () => boolean, still?: boolean }} [options]
 */
function setup({ panels = 1, held, behind, still = false } = {}) {
  const wrapper = document.createElement("div");
  document.body.appendChild(wrapper);
  /** @type {ReturnType<typeof fakeAnimation>[]} */
  let animations = [];
  let looks = 0;
  Object.assign(wrapper, {
    getAnimations: () => {
      looks += 1;
      return animations.filter((animation) => animation.playState !== "finished");
    },
  });
  const watched = Array.from({ length: panels }, () => {
    const root = document.createElement("div");
    wrapper.appendChild(root);
    if (!still) {
      let width = 0;
      Object.defineProperty(root, "offsetWidth", { get: () => (width += 1) });
    }
    /** @type {MutationBatch[][]} */
    const emitted = [];
    const frames = fakeFrames();
    const watcher = watchAncestorAnimations(
      root,
      (batches) => emitted.push(batches),
      frames.requestFrames,
      { held, behind },
    );
    return { root, emitted, frames, watcher };
  });
  return {
    wrapper,
    watched,
    ...watched[0],
    /** @param {ReturnType<typeof fakeAnimation>[]} next */
    run: (next) => {
      animations = next;
    },
    looks: () => looks,
    cleanup: () => {
      for (const { watcher } of watched) {
        watcher.stop();
      }
      wrapper.remove();
    },
  };
}

/**
 * What a sample asked for, as text: each batch's types, and its targets
 * as "root" or "all".
 *
 * @param {MutationBatch[]} batches
 * @param {Element} root
 * @returns {string[]}
 */
function shape(batches, root) {
  return batches.map(({ types, targets }) => {
    const reach = targets === null ? "all" : [...targets].every((node) => node === root) && "root";
    return `${[...types].join("+")}:${reach}`;
  });
}

/**
 * Run `body` on a page that is not rendered: the rendering step never
 * runs, and real time is the test's to move.
 *
 * @param {(time: ReturnType<typeof fakeClock>) => Promise<void>} body
 */
async function withStalledClocks(body) {
  const time = fakeClock();
  const step = renderingStep();
  resetRenderingUpdatesForTests();
  Object.defineProperty(document, "timeline", {
    configurable: true,
    value: { currentTime: 500 },
  });
  try {
    await body(time);
  } finally {
    time.restore();
    step.restore();
    resetRenderingUpdatesForTests();
  }
}

/**
 * One frame at `at` ms for every watcher given, as one renderer gives its
 * panels theirs a millisecond apart, and the microtasks that end it.
 *
 * @param {ReturnType<typeof fakeClock>} time
 * @param {number} at
 * @param {{ frames: ReturnType<typeof fakeFrames> }[]} watched
 * @returns {Promise<void>}
 */
async function frameAt(time, at, ...watched) {
  time.set(at);
  for (const { frames } of watched) {
    if (frames.running) {
      frames.step();
    }
    // Each panel's frame takes a while.
    time.advance(1);
  }
  await Promise.resolve();
}

/**
 * The two frames it takes for the page to count as not rendered: the one
 * that puts the detector's request in, and one long enough after it that
 * no rendering step can be coming. The second opens the accounts.
 *
 * @param {ReturnType<typeof fakeClock>} time
 * @param {{ frames: ReturnType<typeof fakeFrames> }[]} watched
 * @returns {Promise<void>}
 */
async function stall(time, ...watched) {
  await frameAt(time, 16, ...watched);
  await frameAt(time, PAST_THE_TIMEOUT, ...watched);
}

describe("watchAncestorAnimations", () => {
  test("samples the root while an ancestor moves a colour, and once more when it ends", () => {
    const { root, emitted, frames, watcher, run, cleanup } = setup();
    try {
      assert.equal(frames.running, false);
      const fade = fakeAnimation("color");
      run([fade]);
      watcher.look();
      assert.equal(frames.running, true);

      frames.step();
      frames.step();
      assert.equal(emitted.length, 2, "a sample per frame");
      assert.deepEqual(shape(emitted[0], root), ["animated:root"]);

      // Ended: the colour has landed, and no later frame will read it.
      fade.currentTime = 1000;
      frames.step();
      assert.equal(emitted.length, 3, "one last sample");
      assert.deepEqual(shape(emitted[2], root), ["animated:root"]);
      assert.equal(frames.running, false);
    } finally {
      cleanup();
    }
  });

  test("a frame on which nothing the panel reads moved announces no sample", () => {
    // A `margin` on the wrapper, or a value held at the turn of an
    // alternating animation: the root's colour and size stay as they are.
    const { wrapper, root, emitted, frames, watcher, run, cleanup } = setup({ still: true });
    try {
      wrapper.style.color = "rgb(1, 2, 3)";
      run([fakeAnimation("color")]);
      watcher.look();
      frames.step();
      frames.step();
      frames.step();
      assert.equal(emitted.length, 1, "the first frame reads it, and no other");

      wrapper.style.color = "rgb(4, 5, 6)";
      frames.step();
      assert.equal(emitted.length, 2, "until the colour the root inherits moves");

      Object.defineProperty(root, "offsetWidth", { get: () => 5 });
      frames.step();
      assert.equal(emitted.length, 3, "or the root's size does");
      frames.step();
      assert.equal(emitted.length, 3);
    } finally {
      cleanup();
    }
  });

  test("an animation that runs on is sampled on every few frames after the first ones", () => {
    const { emitted, frames, watcher, run, cleanup } = setup();
    try {
      run([fakeAnimation("color", Infinity)]);
      watcher.look();
      for (let frame = 0; frame < SMOOTH_FRAMES; frame++) {
        frames.step();
      }
      assert.equal(emitted.length, SMOOTH_FRAMES, "every frame at first");
      for (let frame = 0; frame < LONG_RUN_STRIDE * 10; frame++) {
        frames.step();
      }
      assert.equal(emitted.length, SMOOTH_FRAMES + 10, "then one in every stride");

      // Letting go starts the count again.
      run([]);
      frames.step();
      const ended = emitted.length;
      run([fakeAnimation("color", Infinity)]);
      watcher.look();
      frames.step();
      frames.step();
      assert.equal(emitted.length, ended + 2, "smooth again");
    } finally {
      cleanup();
    }
  });

  test("no sample while the panel is still building the last one", () => {
    let building = false;
    const { emitted, frames, watcher, run, cleanup } = setup({ behind: () => building });
    try {
      run([fakeAnimation("color", Infinity)]);
      watcher.look();
      frames.step();
      assert.equal(emitted.length, 1);
      building = true;
      frames.step();
      frames.step();
      assert.equal(emitted.length, 1, "none while it builds");
      building = false;
      frames.step();
      assert.equal(emitted.length, 2, "and the next frame after it has");

      // The end is announced whatever the panel is doing.
      building = true;
      run([]);
      frames.step();
      assert.equal(emitted.length, 3);
    } finally {
      cleanup();
    }
  });

  test("a panel behind on every frame is sampled once in every few all the same", () => {
    const { emitted, frames, watcher, run, cleanup } = setup({ behind: () => true });
    try {
      run([fakeAnimation("color", Infinity)]);
      watcher.look();
      for (let frame = 0; frame < (MAX_BEHIND_FRAMES + 1) * 3; frame++) {
        frames.step();
      }
      assert.equal(emitted.length, 3);
    } finally {
      cleanup();
    }
  });

  test("what the panel reads past the root moving is a sample too", () => {
    // `rem` reads the document element's font size, and a percentage or a
    // container unit the size of an element above the root.
    const { wrapper, emitted, frames, watcher, run, cleanup } = setup({ still: true });
    const html = document.documentElement;
    try {
      run([fakeAnimation("fontSize", Infinity)]);
      watcher.look();
      frames.step();
      frames.step();
      assert.equal(emitted.length, 1);

      html.style.fontSize = "20px";
      frames.step();
      assert.equal(emitted.length, 2, "the root element's font size");

      html.style.lineHeight = "2";
      frames.step();
      assert.equal(emitted.length, 3, "and its line height");

      Object.defineProperty(wrapper, "offsetWidth", { get: () => 300 });
      frames.step();
      assert.equal(emitted.length, 4, "an ancestor's size");
      frames.step();
      assert.equal(emitted.length, 4);
    } finally {
      html.style.removeProperty("font-size");
      html.style.removeProperty("line-height");
      cleanup();
    }
  });

  test("a look that finds nothing holds one frame, which looks again", () => {
    const { emitted, frames, watcher, looks, cleanup } = setup();
    try {
      watcher.look();
      assert.equal(looks(), 1);
      assert.equal(frames.running, true);
      frames.step();
      assert.equal(looks(), 2);
      assert.equal(frames.running, false);
      assert.deepEqual(emitted, []);
    } finally {
      cleanup();
    }
  });

  test("the frame after a look finds what the look was too early for", () => {
    const { emitted, frames, watcher, run, cleanup } = setup();
    try {
      watcher.look();
      run([fakeAnimation("color")]);
      frames.step();
      assert.equal(emitted.length, 1);
      assert.equal(frames.running, true);
    } finally {
      cleanup();
    }
  });

  test("an animation of nothing a panel inherits is not followed", () => {
    const { emitted, frames, watcher, run, cleanup } = setup();
    try {
      run([fakeAnimation("backgroundColor"), fakeAnimation("transform")]);
      watcher.look();
      frames.step();
      assert.deepEqual(emitted, []);
      assert.equal(frames.running, false);
    } finally {
      cleanup();
    }
  });

  test("a layout property re-measures everything as well", () => {
    const { root, emitted, frames, watcher, run, cleanup } = setup();
    try {
      // Beside a colour, whichever comes first.
      run([fakeAnimation("color"), fakeAnimation("fontSize"), fakeAnimation("color")]);
      watcher.look();
      frames.step();
      assert.deepEqual(shape(emitted[0], root), ["animated:root", "reflow:all"]);
    } finally {
      cleanup();
    }
  });

  test("an event from an ancestor asks for a look, and one from elsewhere does not", () => {
    const { wrapper, root, frames, run, looks, cleanup } = setup();
    try {
      run([fakeAnimation("color")]);
      root.dispatchEvent(syntheticEvent("transitionrun", { propertyName: "color" }));
      assert.equal(looks(), 0, "from inside the panel, which is the clock's");
      assert.equal(frames.running, false);

      wrapper.dispatchEvent(syntheticEvent("transitionrun", { propertyName: "color" }));
      assert.equal(looks(), 1);
      assert.equal(frames.running, true);
    } finally {
      cleanup();
    }
  });

  test("a held panel announces no sample, and the end all the same", () => {
    let held = true;
    const { emitted, frames, watcher, run, cleanup } = setup({ held: () => held });
    try {
      const fade = fakeAnimation("color");
      run([fade]);
      watcher.look();
      frames.step();
      assert.deepEqual(emitted, [], "held");
      held = false;
      frames.step();
      assert.equal(emitted.length, 1, "let go");
      held = true;
      fade.currentTime = 1000;
      frames.step();
      assert.equal(emitted.length, 2, "the end, held or not");
      assert.equal(frames.running, false);
    } finally {
      cleanup();
    }
  });

  test("stopping lets the frames go and stops listening", () => {
    const { wrapper, emitted, frames, watcher, run, looks, cleanup } = setup();
    try {
      run([fakeAnimation("color")]);
      watcher.look();
      frames.step();
      watcher.stop();
      assert.equal(frames.running, false);
      assert.equal(emitted.length, 1, "no last sample for a panel going away");
      const before = looks();
      wrapper.dispatchEvent(syntheticEvent("transitionrun", { propertyName: "color" }));
      assert.equal(looks(), before);
      assert.equal(frames.running, false);
    } finally {
      cleanup();
    }
  });
});

describe("watchAncestorAnimations where the page is not rendered", () => {
  test("moves an animation by the time that passed, once a frame for every panel under it", async () => {
    const { watched, run, cleanup } = setup({ panels: 3 });
    await withStalledClocks(async (time) => {
      try {
        const fade = fakeAnimation("color", 100);
        let writes = 0;
        let position = 0;
        Object.defineProperty(fade, "currentTime", {
          get: () => position,
          set: (value) => {
            writes += 1;
            position = value;
          },
        });
        run([fade]);
        for (const { watcher } of watched) {
          watcher.look();
        }
        // The frame request has only just gone in: not a stopped page yet.
        await frameAt(time, 16, ...watched);
        assert.equal(fade.currentTime, 0);
        // Stopped. The first frame to see the animation opens its account.
        await frameAt(time, PAST_THE_TIMEOUT, ...watched);
        assert.equal(fade.currentTime, 0);
        await frameAt(time, PAST_THE_TIMEOUT + 16, ...watched);
        assert.equal(fade.currentTime, 16, "16 ms, not 16 for each of three panels");
        await frameAt(time, PAST_THE_TIMEOUT + 48, ...watched);
        assert.equal(fade.currentTime, 48);
        // Each write dirties the style of everything under the ancestor.
        assert.equal(writes, 2, "one write a frame, by the first panel's");

        // Carried past its end by the first panel's frame, and every
        // panel says so.
        await frameAt(time, PAST_THE_TIMEOUT + 216, ...watched);
        assert.equal(fade.playState, "finished");
        for (const { emitted, frames } of watched) {
          assert.equal(emitted.length, 5, "four samples and the end");
          assert.equal(frames.running, false);
        }
      } finally {
        cleanup();
      }
    });
  });

  test("moves what the panel does not inherit too, so that it ends", async () => {
    const { emitted, frames, watcher, run, cleanup } = setup();
    await withStalledClocks(async (time) => {
      try {
        const background = fakeAnimation("backgroundColor", 1000);
        run([fakeAnimation("color", 1000), background]);
        watcher.look();
        await stall(time, { frames });
        await frameAt(time, PAST_THE_TIMEOUT + 16, { frames });
        assert.equal(background.currentTime, 16);
        assert.equal(emitted.length, 3, "and the colour beside it is sampled");
      } finally {
        cleanup();
      }
    });
  });

  test("an animation the timeline carries is moved only by what the timeline did not", async () => {
    const { frames, watcher, run, cleanup } = setup();
    await withStalledClocks(async (time) => {
      try {
        const fade = fakeAnimation("color", 1000, 0);
        run([fade]);
        watcher.look();
        await stall(time, { frames });
        // 16 ms passed and the timeline covered 10 of them.
        Object.defineProperty(document, "timeline", {
          configurable: true,
          value: { currentTime: 510 },
        });
        await frameAt(time, PAST_THE_TIMEOUT + 16, { frames });
        assert.equal(fade.currentTime, 6);
      } finally {
        cleanup();
      }
    });
  });

  test("a held panel moves nothing, and its first frame after makes up the hold", async () => {
    let held = true;
    const { frames, watcher, run, cleanup } = setup({ held: () => held });
    await withStalledClocks(async (time) => {
      try {
        const fade = fakeAnimation("color", 1000);
        run([fade]);
        watcher.look();
        await stall(time, { frames });
        await frameAt(time, PAST_THE_TIMEOUT + 100, { frames });
        assert.equal(fade.currentTime, 0, "held");
        held = false;
        await frameAt(time, PAST_THE_TIMEOUT + 116, { frames });
        assert.equal(fade.currentTime, 116);
      } finally {
        cleanup();
      }
    });
  });

  test("a panel that is not held moves it for one that is", async () => {
    const heldBy = [true, false];
    let asked = 0;
    const { watched, run, cleanup } = setup({ panels: 2, held: () => heldBy[asked++ % 2] });
    await withStalledClocks(async (time) => {
      try {
        const fade = fakeAnimation("color", 1000);
        run([fade]);
        for (const { watcher } of watched) {
          watcher.look();
        }
        await stall(time, ...watched);
        await frameAt(time, PAST_THE_TIMEOUT + 16, ...watched);
        // The second panel's frame comes a millisecond into each frame.
        assert.equal(fade.currentTime, 17);
        assert.equal(watched[0].emitted.length, 0, "the held one announces nothing");
      } finally {
        cleanup();
      }
    });
  });

  test("a pause is not owed: an animation that resumes starts a new account", async () => {
    const { frames, watcher, run, cleanup } = setup();
    await withStalledClocks(async (time) => {
      try {
        let paused = false;
        const fade = Object.defineProperty(fakeAnimation("color", 100_000), "playState", {
          get: () => (paused ? "paused" : "running"),
        });
        run([fade]);
        watcher.look();
        await stall(time, { frames });
        await frameAt(time, PAST_THE_TIMEOUT + 16, { frames });
        assert.equal(fade.currentTime, 16);

        // Paused: nothing counts, so the frames go.
        paused = true;
        await frameAt(time, PAST_THE_TIMEOUT + 32, { frames });
        assert.equal(frames.running, false);

        // And resumed half a minute later.
        paused = false;
        time.set(PAST_THE_TIMEOUT + 30_032);
        watcher.look();
        await frameAt(time, PAST_THE_TIMEOUT + 30_032, { frames });
        assert.equal(fade.currentTime, 16, "the frame that finds it running again");
        await frameAt(time, PAST_THE_TIMEOUT + 30_048, { frames });
        assert.equal(fade.currentTime, 32);
      } finally {
        cleanup();
      }
    });
  });

  test("a pause among frames that go on is not owed either", async () => {
    const { frames, watcher, run, cleanup } = setup();
    await withStalledClocks(async (time) => {
      try {
        let paused = false;
        const spin = Object.defineProperty(fakeAnimation("backgroundColor", 100_000), "playState", {
          get: () => (paused ? "paused" : "running"),
        });
        run([fakeAnimation("color", 100_000), spin]);
        watcher.look();
        await stall(time, { frames });
        await frameAt(time, PAST_THE_TIMEOUT + 16, { frames });
        paused = true;
        await frameAt(time, PAST_THE_TIMEOUT + 32, { frames });
        await frameAt(time, PAST_THE_TIMEOUT + 1032, { frames });
        paused = false;
        await frameAt(time, PAST_THE_TIMEOUT + 1048, { frames });
        assert.equal(spin.currentTime, 16, "a new account, which moves nothing yet");
        await frameAt(time, PAST_THE_TIMEOUT + 1064, { frames });
        assert.equal(spin.currentTime, 32);
      } finally {
        cleanup();
      }
    });
  });

  test("what does not count stands still once the frames go, and that time is not owed", async () => {
    const { frames, watcher, run, cleanup } = setup();
    await withStalledClocks(async (time) => {
      try {
        const fade = fakeAnimation("color", 32);
        const background = fakeAnimation("backgroundColor", 100_000);
        run([fade, background]);
        watcher.look();
        await stall(time, { frames });
        await frameAt(time, PAST_THE_TIMEOUT + 16, { frames });
        await frameAt(time, PAST_THE_TIMEOUT + 32, { frames });
        assert.equal(fade.playState, "finished");
        assert.equal(frames.running, false);
        assert.equal(background.currentTime, 32);

        // A minute later another fade starts beside it.
        run([fakeAnimation("color", 1000), background]);
        time.set(PAST_THE_TIMEOUT + 60_032);
        watcher.look();
        await frameAt(time, PAST_THE_TIMEOUT + 60_032, { frames });
        assert.equal(background.currentTime, 32, "not the minute at once");
        await frameAt(time, PAST_THE_TIMEOUT + 60_048, { frames });
        assert.equal(background.currentTime, 48);
      } finally {
        cleanup();
      }
    });
  });

  test("a panel built later does not take up a stopped one's account", async () => {
    const { wrapper, frames, watcher, run, cleanup } = setup();
    await withStalledClocks(async (time) => {
      const root = document.createElement("div");
      wrapper.appendChild(root);
      const later = fakeFrames();
      const second = watchAncestorAnimations(root, () => {}, later.requestFrames);
      try {
        const fade = fakeAnimation("color", 100_000);
        run([fade]);
        watcher.look();
        await stall(time, { frames });
        await frameAt(time, PAST_THE_TIMEOUT + 16, { frames });
        watcher.stop();

        time.set(PAST_THE_TIMEOUT + 10_016);
        second.look();
        await frameAt(time, PAST_THE_TIMEOUT + 10_016, { frames: later });
        assert.equal(fade.currentTime, 16);
        await frameAt(time, PAST_THE_TIMEOUT + 10_032, { frames: later });
        assert.equal(fade.currentTime, 32);
      } finally {
        second.stop();
        cleanup();
      }
    });
  });

  test("a frame on a rendered page keeps no account", async () => {
    const { frames, watcher, run, cleanup } = setup();
    const time = fakeClock();
    const step = renderingStep();
    resetRenderingUpdatesForTests();
    try {
      const fade = fakeAnimation("color", 10_000);
      run([fade]);
      watcher.look();
      await stall(time, { frames });
      await frameAt(time, PAST_THE_TIMEOUT + 16, { frames });
      assert.equal(fade.currentTime, 16);

      // The page renders again for a second, and the browser has the
      // animation. Then it stops: that second is not owed.
      step.run();
      await frameAt(time, PAST_THE_TIMEOUT + 1016, { frames });
      assert.equal(fade.currentTime, 16, "rendered: the browser's to move");
      await frameAt(time, 2 * PAST_THE_TIMEOUT + 1016, { frames });
      assert.equal(fade.currentTime, 16, "stopped again: a new account");
      await frameAt(time, 2 * PAST_THE_TIMEOUT + 1032, { frames });
      assert.equal(fade.currentTime, 32);
    } finally {
      time.restore();
      step.restore();
      resetRenderingUpdatesForTests();
      cleanup();
    }
  });
});
