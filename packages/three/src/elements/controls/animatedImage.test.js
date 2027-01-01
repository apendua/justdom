import { afterEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  animationOf,
  cappedSize,
  DEFAULT_FRAME_MS,
  frameDuration,
  ImageAnimation,
  mayAnimate,
  openFrames,
  AnimationWatch,
} from "./animatedImage.js";
import { RendererContext, runFrame } from "../../scene.js";
import { acquireImage, contentImage, releaseIdleImages, releaseImage } from "./image.js";
import { deferredLoader } from "../../test/deferredLoader.js";
import { stubDecoder } from "../../test/stubImageDecoder.js";
import VisualProperties from "../VisualProperties.js";

/**
 * @import {DecodedFrame, FrameSource} from './animatedImage.js';
 */

afterEach(() => releaseIdleImages());

/** One frame at 72 frames a second, in ms. */
const FRAME = 1000 / 72;

/** Let every decode and open that was started land. */
function settle() {
  return new Promise((resolve) => setImmediate(resolve));
}

/**
 * A decoded frame that remembers being closed.
 *
 * @param {number} index
 * @param {number} duration
 */
function fakeFrame(index, duration) {
  const frame = {
    index,
    closed: false,
    width: 4,
    height: 4,
    close() {
      frame.closed = true;
    },
  };
  return /** @type {typeof frame & DecodedFrame["image"]} */ (frame);
}

/**
 * Frames for a stubbed decoder: `durations` in ms, decoded at once, and a
 * record of every frame handed out and every decode asked for.
 *
 * @param {number[]} durations
 * @param {number} [repetitionCount]
 */
function fakeSource(durations, repetitionCount = Infinity) {
  /** @type {ReturnType<typeof fakeFrame>[]} */
  const handed = [];
  /** @type {number[]} */
  const asked = [];
  let closed = 0;
  /** @type {FrameSource} */
  const source = {
    frameCount: durations.length,
    repetitionCount,
    decode: async (index) => {
      asked.push(index);
      const image = fakeFrame(index, durations[index]);
      handed.push(image);
      return { image, duration: durations[index] };
    },
    close: () => {
      closed += 1;
    },
  };
  return {
    source,
    handed,
    asked,
    closes: () => closed,
    /** The frames handed out and not closed yet. */
    open: () => handed.filter((frame) => !frame.closed).length,
  };
}

/**
 * An animation over `durations`, held and seen by one renderer, its
 * decoder opened. `opens` counts the decoders opened.
 *
 * @param {number[]} durations
 * @param {number} [repetitionCount]
 */
async function playing(durations, repetitionCount) {
  const fake = fakeSource(durations, repetitionCount);
  const texture = new THREE.Texture();
  let opens = 0;
  const animation = new ImageAnimation("a.gif", texture, async () => {
    opens += 1;
    return fake.source;
  });
  let settled = 0;
  animation.onSettled = () => {
    settled += 1;
  };
  animation.hold(true);
  const renderer = {};
  animation.addViewer(renderer, () => () => {});
  // The first tick of a seeing renderer opens the decoder.
  animation.tick(-1000);
  await settle();
  return {
    ...fake,
    animation,
    texture,
    renderer,
    opens: () => opens,
    settled: () => settled,
    /** The frame index the texture shows, or -1 for the still one. */
    shown: () => /** @type {{ index?: number }} */ (texture.image)?.index ?? -1,
  };
}

/**
 * Tick `animation` at 72 fps from `from` up to and excluding `to`, letting
 * decodes land between ticks, and report the frame shown after each tick
 * and how many uploads were asked for.
 *
 * @param {Awaited<ReturnType<typeof playing>>} play
 * @param {number} from
 * @param {number} to
 */
async function run(play, from, to) {
  const before = play.texture.version;
  /** @type {{ time: number, frame: number }[]} */
  const seen = [];
  for (let time = from; time < to; time += FRAME) {
    play.animation.tick(time);
    seen.push({ time, frame: play.shown() });
    await settle();
  }
  return { seen, uploads: play.texture.version - before };
}

/**
 * The time of the first tick that showed each frame change, rounded.
 *
 * @param {{ time: number, frame: number }[]} seen
 */
function changes(seen) {
  /** @type {[number, number][]} */
  const out = [];
  let last = -2;
  for (const { time, frame } of seen) {
    if (frame !== last) {
      out.push([frame, Math.round(time)]);
      last = frame;
    }
  }
  return out;
}

describe("the clock", () => {
  test("three frames of 100 ms show at their times, one upload each", async () => {
    const play = await playing([100, 100, 100]);
    // The first tick only starts the clock, at 0.
    const { seen, uploads } = await run(play, 0, 300);
    assert.deepEqual(changes(seen), [
      [-1, 0],
      [0, 14],
      [1, 111],
      [2, 208],
    ]);
    assert.equal(uploads, 3);
  });

  test("a tick in which no frame is due uploads nothing", async () => {
    const play = await playing([100, 100, 100]);
    await run(play, 0, 20);
    const version = play.texture.version;
    // Frame 0 shows until 100 on the clock, which started at the first tick.
    await run(play, 20, 100);
    assert.equal(play.texture.version, version);
    assert.equal(play.shown(), 0);
  });

  test("hidden, it pauses, and shown again it resumes on the same frame", async () => {
    const play = await playing([100, 100, 100]);
    await run(play, 0, 150);
    assert.equal(play.shown(), 1);
    // A second of nobody seeing it: its one renderer stops ticking it, so
    // no tick comes at all until it is seen again.
    play.animation.removeViewer(play.renderer);
    play.animation.addViewer(play.renderer, () => () => {});
    const { seen } = await run(play, 1150, 1300);
    // The last tick before the pause put the clock at 139, and frame 1
    // shows until 200: 61 ms more after the tick that starts it again.
    assert.deepEqual(changes(seen), [
      [1, 1150],
      [2, 1219],
    ]);
  });

  test("a src swap leaves the old clock where it was and starts the new one at 0", async () => {
    const old = await playing([100, 100, 100]);
    await run(old, 0, 150);
    old.animation.removeViewer(old.renderer);
    const fresh = await playing([100, 100, 100]);
    const { seen } = await run(fresh, 150, 300);
    assert.deepEqual(changes(seen), [
      [-1, 150],
      [0, 164],
      [1, 261],
    ]);
    assert.equal(old.shown(), 1);
  });

  test("a renderer starting or stopping does not change the clock", async () => {
    // A session starting hands the ticks to the headset's loop; a second
    // renderer ticking the same frame adds no time.
    const play = await playing([100, 100, 100]);
    const headset = {};
    play.animation.addViewer(headset, () => () => {});
    for (let time = 0; time < 150; time += FRAME) {
      play.animation.tick(time);
      play.animation.tick(time);
      await settle();
    }
    assert.equal(play.shown(), 1);
    play.animation.removeViewer(play.renderer);
    const { seen } = await run(play, 153, 230);
    assert.equal(changes(seen).at(-1)?.[0], 2);
  });

  test("a file that plays once stops on its last frame and closes its decoder", async () => {
    const play = await playing([100, 100, 100], 0);
    await run(play, 0, 600);
    assert.equal(play.shown(), 2);
    assert.equal(play.animation.status, "ended");
    assert.equal(play.closes(), 1);
    assert.equal(play.settled(), 1);
    const version = play.texture.version;
    await run(play, 600, 800);
    assert.equal(play.texture.version, version);
  });

  test("a file that repeats once plays twice", async () => {
    const play = await playing([100, 100], 1);
    const { seen } = await run(play, 0, 600);
    assert.deepEqual(
      changes(seen).map(([frame]) => frame),
      [-1, 0, 1, 0, 1],
    );
    assert.equal(play.animation.status, "ended");
  });

  test("a slow frame skips to the frame the time calls for", async () => {
    const play = await playing([100, 100, 100, 100]);
    await run(play, 0, 50);
    assert.equal(play.shown(), 0);
    // A frame of 200 ms: the clock is at 250, in frame 2. Frame 1 is not
    // shown late; frame 2 is decoded and shown as it lands.
    play.animation.tick(250);
    await settle();
    play.animation.tick(250 + FRAME);
    assert.equal(play.shown(), 2);
    assert.ok(!play.handed.some((frame) => frame.index === 1 && !frame.closed));
    // And frame 3 comes at 300 on the clock, as it would have.
    const { seen } = await run(play, 250 + 2 * FRAME, 320);
    assert.deepEqual(changes(seen).at(-1), [3, 306]);
  });

  test("ticks further apart than the frames still show frames", async () => {
    // A frame skipped to is shown when it lands, even if the clock has passed
    // its end by then; otherwise each landing frame would be skipped again.
    const play = await playing([20, 20, 20, 20, 20]);
    const { uploads } = await run(play, 0, 30 * FRAME);
    assert.ok(uploads >= 10, `${uploads} uploads in 30 ticks`);
  });

  test("a decoder slower than the frames plays what it manages, one decode at a time", async () => {
    // 40 frames of 100 ms, and a decoder that takes 250 ms a frame and
    // answers in order, as `ImageDecoder` does.
    const texture = new THREE.Texture();
    /** @type {{ index: number, resolve: (frame: DecodedFrame) => void }[]} */
    const queue = [];
    let most = 0;
    let asked = 0;
    /** @type {FrameSource} */
    const source = {
      frameCount: 40,
      repetitionCount: Infinity,
      decode: (index) =>
        new Promise((resolve) => {
          asked += 1;
          queue.push({ index, resolve });
          most = Math.max(most, queue.length);
        }),
      close: () => {},
    };
    const animation = new ImageAnimation("a.gif", texture, async () => source);
    animation.hold(true);
    animation.addViewer({}, () => () => {});
    animation.tick(-1000);
    await settle();
    let since = 0;
    for (let time = 0; time < 3000; time += FRAME) {
      animation.tick(time);
      since += FRAME;
      if (since >= 250 && queue.length > 0) {
        since = 0;
        const { index, resolve } = /** @type {(typeof queue)[number]} */ (queue.shift());
        resolve({ image: fakeFrame(index, 100), duration: 100 });
      }
      await settle();
    }
    assert.equal(most, 1, "never more than one decode in flight");
    // Twelve decodes fit in 3 s, and each asks for the frame the clock
    // calls for when it is asked, so nearly all of them are shown.
    assert.ok(texture.version >= 9, `${texture.version} uploads in 3 s`);
    assert.ok(asked <= 13, `${asked} decodes asked for`);
  });

  test("a source that decodes in order is never skipped, and a late frame shows its full time", async () => {
    // 20 frames of 100 ms from a decoder that takes 300 ms each, painting
    // each frame on the one before (the script GIF decoder).
    const texture = new THREE.Texture();
    /** @type {{ index: number, resolve: (frame: DecodedFrame) => void }[]} */
    const queue = [];
    /** @type {number[]} */
    const asked = [];
    /** @type {FrameSource} */
    const source = {
      frameCount: 20,
      repetitionCount: Infinity,
      sequential: true,
      decode: (index) =>
        new Promise((resolve) => {
          asked.push(index);
          queue.push({ index, resolve });
        }),
      close: () => {},
    };
    const animation = new ImageAnimation("a.gif", texture, async () => source);
    animation.hold(true);
    animation.addViewer({}, () => () => {});
    animation.tick(-1000);
    await settle();
    let since = 0;
    /** @type {number[]} */
    const shownAt = [];
    let version = texture.version;
    for (let time = 0; time < 3000; time += FRAME) {
      animation.tick(time);
      if (texture.version !== version) {
        version = texture.version;
        shownAt.push(time);
      }
      since += FRAME;
      if (since >= 300 && queue.length > 0) {
        since = 0;
        const { index, resolve } = /** @type {(typeof queue)[number]} */ (queue.shift());
        resolve({ image: fakeFrame(index, 100), duration: 100 });
      }
      await settle();
    }
    assert.deepEqual(
      asked,
      asked.map((_, i) => i),
      "every frame is asked for, in order",
    );
    assert.ok(shownAt.length >= 8, `${shownAt.length} frames shown in 3 s`);
  });

  test("a sequential frame shown late keeps its whole duration", async () => {
    const play = await playing([100, 100, 100, 100], Infinity);
    play.source.sequential = true;
    await run(play, 0, 20);
    assert.equal(play.shown(), 0);
    // A long gap: the clock passes frames 1, 2 and more.
    play.animation.tick(1000);
    await settle();
    assert.equal(play.shown(), 1, "the next frame, not the one the clock calls for");
    play.animation.tick(1050);
    await settle();
    play.animation.tick(1099);
    await settle();
    assert.equal(play.shown(), 1, "it shows for its 100 ms from when it was shown");
    play.animation.tick(1101);
    assert.equal(play.shown(), 2);
  });

  test("a sequential source opened again starts from frame 0", async () => {
    const durations = Array.from({ length: 30 }, () => 100);
    const sources = [fakeSource(durations), fakeSource(durations)];
    sources.forEach(({ source }) => {
      source.sequential = true;
    });
    let opened = 0;
    const texture = new THREE.Texture();
    const animation = new ImageAnimation("a.gif", texture, async () => sources[opened++].source);
    const renderer = {};
    animation.hold(true);
    animation.addViewer(renderer, () => () => {});
    animation.tick(-1000);
    await settle();
    for (let time = 0; time < 2150; time += FRAME) {
      animation.tick(time);
      await settle();
    }
    const paused = /** @type {{ index: number }} */ (texture.image).index;
    assert.ok(paused > 10, `played to frame ${paused}`);
    animation.removeViewer(renderer);
    animation.hold(false);
    animation.hold(true);
    animation.addViewer(renderer, () => () => {});
    animation.tick(5000);
    await settle();
    assert.equal(
      /** @type {{ index: number }} */ (texture.image).index,
      paused,
      "the paused frame stays meanwhile",
    );
    for (let time = 5000 + FRAME; time < 5300; time += FRAME) {
      animation.tick(time);
      await settle();
    }
    assert.deepEqual(sources[1].asked.slice(0, 3), [0, 1, 2]);
  });

  test("a slow frame never skips past the end of the last play", async () => {
    const play = await playing([100, 100, 100], 0);
    await run(play, 0, 20);
    play.animation.tick(5000);
    await settle();
    play.animation.tick(5000 + FRAME);
    assert.equal(play.shown(), 2);
    assert.equal(play.animation.status, "ended");
  });

  test("at most two decoded frames are open, and the replaced one is closed", async () => {
    const play = await playing([100, 100, 100]);
    let most = 0;
    for (let time = 0; time < 1000; time += FRAME) {
      play.animation.tick(time);
      await settle();
      most = Math.max(most, play.open());
    }
    assert.equal(most, 2);
  });
});

describe("the frames that tick it", () => {
  test("the clock follows the renderer's frame times, not the wall clock", async () => {
    const fake = fakeSource([100, 100, 100]);
    const texture = new THREE.Texture();
    const animation = new ImageAnimation("a.gif", texture, async () => fake.source);
    animation.hold(true);
    const renderer = /** @type {THREE.WebGLRenderer} */ (/** @type {unknown} */ ({}));
    const ctx = RendererContext.set({}, renderer);
    const watch = new AnimationWatch(ctx);
    watch.set(animation);
    const frame = /** @type {XRFrame} */ (/** @type {unknown} */ (null));
    runFrame(renderer, 1000, frame);
    await settle();
    // Frames that all claim one time, as a frozen test's do: it holds.
    for (let i = 0; i < 30; i += 1) {
      runFrame(renderer, 1234, frame);
      await settle();
    }
    assert.equal(texture.version, 0);
    // Frames 150 ms apart by their own clock: it moves on.
    for (let time = 1234; time < 1600; time += 150) {
      runFrame(renderer, time, frame);
      await settle();
    }
    assert.ok(texture.version > 0);
    watch.set(null);
    assert.equal(animation.viewers.size, 0);
  });

  test("a box's watch set again to the same animation changes nothing", () => {
    const animation = new ImageAnimation("a.gif", new THREE.Texture(), async () => null);
    const watch = new AnimationWatch({});
    watch.set(animation);
    const viewer = animation.viewers.values().next().value;
    watch.set(animation);
    assert.equal(animation.viewers.values().next().value, viewer);
    watch.set(null);
    assert.equal(animation.viewers.size, 0);
  });
});

describe("the decoder's life", () => {
  test("nothing is opened until a renderer with a seeing box ticks", async () => {
    // A `presentingOnly` renderer mounts its scene at once and ticks only
    // once a session presents: seen but not ticked, nothing opens.
    const fake = fakeSource([100, 100]);
    let opens = 0;
    const animation = new ImageAnimation("a.gif", new THREE.Texture(), async () => {
      opens += 1;
      return fake.source;
    });
    animation.hold(true);
    animation.addViewer({}, () => () => {});
    await settle();
    assert.equal(opens, 0);
    animation.tick(0);
    await settle();
    assert.equal(opens, 1);
  });

  test("a picture let go of is not opened by a tick", async () => {
    let opens = 0;
    const animation = new ImageAnimation("a.gif", new THREE.Texture(), async () => {
      opens += 1;
      return null;
    });
    animation.addViewer({}, () => () => {});
    animation.tick(0);
    await settle();
    assert.equal(opens, 0);
  });

  test("letting go closes the decoder, and a new hold resumes where it paused", async () => {
    const play = await playing([100, 100, 100]);
    await run(play, 0, 150);
    play.animation.removeViewer(play.renderer);
    play.animation.hold(false);
    assert.equal(play.closes(), 1);
    assert.equal(play.open(), 1, "the texture keeps the frame it shows");
    play.animation.hold(true);
    play.animation.addViewer(play.renderer, () => () => {});
    play.animation.tick(1900);
    await settle();
    assert.equal(play.opens(), 2);
    const { seen } = await run(play, 2000, 2100);
    // Paused at 139 on the clock, as above.
    assert.deepEqual(changes(seen), [
      [1, 2000],
      [2, 2069],
    ]);
  });

  test("a still picture is never asked again, and the cache is told", async () => {
    let opens = 0;
    const animation = new ImageAnimation("a.png", new THREE.Texture(), async () => {
      opens += 1;
      return null;
    });
    let settled = 0;
    animation.onSettled = () => {
      settled += 1;
    };
    animation.hold(true);
    animation.addViewer({}, () => () => {});
    animation.tick(0);
    await settle();
    assert.equal(animation.status, "still");
    assert.equal(settled, 1);
    animation.hold(false);
    animation.hold(true);
    animation.tick(14);
    await settle();
    assert.equal(opens, 1);
  });

  test("each renderer ticks it once, and stops when its last box does", () => {
    const animation = new ImageAnimation("a.gif", new THREE.Texture(), async () => null);
    let subscribed = 0;
    let stopped = 0;
    const requestFrames = () => {
      subscribed += 1;
      return () => {
        stopped += 1;
      };
    };
    const renderer = {};
    animation.addViewer(renderer, requestFrames);
    animation.addViewer(renderer, requestFrames);
    assert.equal(subscribed, 1);
    animation.removeViewer(renderer);
    assert.equal(stopped, 0);
    animation.removeViewer(renderer);
    assert.equal(stopped, 1);
  });

  test("disposing closes the decoder, the shown frame and the ticks", async () => {
    const play = await playing([100, 100, 100]);
    await run(play, 0, 50);
    play.animation.dispose();
    assert.equal(play.open(), 0);
    assert.equal(play.closes(), 1);
    assert.equal(animationOf(play.texture), undefined);
  });
});

describe("helpers", () => {
  test("a frame over the pixel cap is scaled down, keeping its aspect", () => {
    assert.deepEqual(cappedSize(640, 480), { width: 640, height: 480 });
    assert.deepEqual(cappedSize(2048, 1024), { width: 1448, height: 724 });
    assert.deepEqual(cappedSize(400, 100, 100), { width: 20, height: 5 });
  });

  test("a frame of 10 ms or less, or none, shows for 100 ms", () => {
    assert.equal(frameDuration(50_000), 50);
    assert.equal(frameDuration(10_000), DEFAULT_FRAME_MS);
    assert.equal(frameDuration(0), DEFAULT_FRAME_MS);
    assert.equal(frameDuration(null), DEFAULT_FRAME_MS);
  });

  test("only a picture type that can animate is probed", () => {
    assert.equal(mayAnimate("/spinner.gif"), true);
    assert.equal(mayAnimate("/logo.WEBP?v=2"), true);
    assert.equal(mayAnimate("/a.png#x"), true);
    assert.equal(mayAnimate("data:image/gif;base64,R0lG"), true);
    assert.equal(mayAnimate("/photo.jpg"), false);
    assert.equal(mayAnimate("/icon.svg"), false);
    assert.equal(mayAnimate("/gif/photo.jpeg"), false);
  });
});

describe("openFrames", () => {
  test("an animated picture opens with its frames and durations", async () => {
    const stub = stubDecoder([50, 80]);
    try {
      const source = await openFrames("/spinner.gif");
      assert.ok(source);
      assert.equal(source.frameCount, 2);
      const frame = await source.decode(1);
      assert.equal(frame.duration, 80);
      source.close();
      assert.equal(stub.decoders[0].closed, true);
    } finally {
      stub.restore();
    }
  });

  test("a frame says its width and height, which three counts mipmap levels from", async () => {
    // A `VideoFrame` has only `displayWidth` and `displayHeight`. Without
    // the plain ones three allocates no storage for a texture whose first
    // upload is a frame, and the picture is black.
    const stub = stubDecoder([50, 80], { size: 48 });
    try {
      const source = await openFrames("/spinner.gif");
      assert.ok(source);
      const { image } = await source.decode(0);
      const { width, height } = /** @type {{ width: number, height: number }} */ (
        /** @type {unknown} */ (image)
      );
      assert.deepEqual([width, height], [48, 48]);
      source.close();
    } finally {
      stub.restore();
    }
  });

  test("a picture of one frame is still", async () => {
    const stub = stubDecoder([50]);
    try {
      assert.equal(await openFrames("/dot.gif"), null);
      assert.equal(stub.decoders[0].closed, true);
    } finally {
      stub.restore();
    }
  });

  test("a truncated file closes its decoder and is drawn still", async (t) => {
    t.mock.method(console, "warn", () => {});
    const stub = stubDecoder([50, 80], { truncated: true });
    try {
      assert.equal(await openFrames("/cut.gif"), null);
      assert.equal(stub.decoders[0].closed, true);
    } finally {
      stub.restore();
    }
  });

  test("a frame over the cap is scaled with the flip and straight alpha", async () => {
    const stub = stubDecoder([50, 80], { size: 2048 });
    const saved = globalThis.createImageBitmap;
    /** @type {ImageBitmapOptions[]} */
    const asked = [];
    globalThis.createImageBitmap = /** @type {typeof createImageBitmap} */ (
      /** @type {unknown} */ (
        async (/** @type {unknown} */ _image, /** @type {ImageBitmapOptions} */ options) => {
          asked.push(options);
          return { width: options.resizeWidth, height: options.resizeHeight, close() {} };
        }
      )
    );
    try {
      const source = await openFrames("/big.gif");
      assert.ok(source);
      const frame = await source.decode(0);
      assert.equal(
        /** @type {{ width: number }} */ (/** @type {unknown} */ (frame.image)).width,
        1024,
      );
      assert.equal(asked[0].imageOrientation, "flipY");
      assert.equal(asked[0].premultiplyAlpha, "none");
      assert.equal(stub.frames[0].closed, true, "the full-size frame is closed");
    } finally {
      globalThis.createImageBitmap = saved;
      stub.restore();
    }
  });

  test("without ImageDecoder there is nothing to open", async () => {
    assert.equal(typeof globalThis.ImageDecoder, "undefined");
    assert.equal(await openFrames("/spinner.gif"), null);
  });
});

describe("in the texture cache", () => {
  test("an animated picture is shared by URL, and held while anyone uses it", async () => {
    const stub = stubDecoder([100, 100]);
    const loader = deferredLoader();
    try {
      const first = acquireImage("/spinner.gif");
      const second = acquireImage("/spinner.gif");
      loader.loads[0].land(4, 4);
      const { animation } = first.state.peek();
      assert.ok(animation);
      assert.equal(second.state.peek().animation, animation);
      animation.addViewer({}, () => () => {});
      animation.tick(0);
      await settle();
      assert.equal(stub.decoders.length, 1);
      releaseImage("/spinner.gif");
      assert.equal(stub.decoders[0].closed, false);
      releaseImage("/spinner.gif");
      assert.equal(stub.decoders[0].closed, true, "idle closes the decoder");
    } finally {
      loader.restore();
      stub.restore();
    }
  });

  test("a picture that turns out still stops being an animation", async () => {
    const stub = stubDecoder([100]);
    const loader = deferredLoader();
    try {
      const entry = acquireImage("/dot.gif");
      loader.loads[0].land(4, 4);
      const animation = entry.state.peek().animation;
      assert.ok(animation);
      animation.addViewer({}, () => () => {});
      animation.tick(0);
      await settle();
      assert.equal(entry.state.peek().animation, null);
      releaseImage("/dot.gif");
    } finally {
      loader.restore();
      stub.restore();
    }
  });

  test("without ImageDecoder a WebP is drawn still, and the console says so once", (t) => {
    const warn = t.mock.method(console, "warn", () => {});
    const loader = deferredLoader();
    try {
      for (const url of ["/once.webp", "/once.webp", "/still-too.png"]) {
        const entry = acquireImage(url);
        loader.loads.at(-1)?.land(4, 4);
        const animation = entry.state.peek().animation;
        releaseImage(url);
        releaseIdleImages();
        assert.equal(animation, null);
      }
      assert.equal(warn.mock.callCount(), 1);
      assert.match(String(warn.mock.calls[0].arguments[0]), /\/once\.webp .*no ImageDecoder/);
    } finally {
      loader.restore();
    }
  });

  test("without ImageDecoder a GIF plays, decoded in script", async (t) => {
    // Six by ten, four frames: see `HAND_WRITTEN` in `gifFrames.test.js`.
    const bytes = Buffer.from(
      "R0lGODlhBgAKAPcAAAAAAP8AAAD/AAAA////AAljxwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEDAAAh+QQEBQAAACwAAAAABgAKAEAIRgADBAgQIEAAAgQIECBAoECBAgUKFBgwYMCAAQMECBAgQIAAAQIECBAggAABAgQIEAgQIECAAAEGDBgwYMCAAgUKFChQICAAIfkECAcAAAAsAQABAAIAAgAACAcABwwYMCAgACH5BA0IAAAALAIABQADAAMAAAgNAAkQIEAAAAECBAgEBAAh+QQECQAAACwAAAkAAQABAAAIBAAFBAQAOw==",
      "base64",
    );
    const warn = t.mock.method(console, "warn", () => {});
    const saved = {
      fetch: globalThis.fetch,
      ImageData: globalThis.ImageData,
      createImageBitmap: globalThis.createImageBitmap,
    };
    globalThis.fetch = async () => new Response(bytes);
    globalThis.ImageData = /** @type {typeof ImageData} */ (
      /** @type {unknown} */ (
        class {
          /**
           * @param {Uint8ClampedArray} data
           * @param {number} width
           * @param {number} height
           */
          constructor(data, width, height) {
            Object.assign(this, { data, width, height });
          }
        }
      )
    );
    globalThis.createImageBitmap = /** @type {typeof createImageBitmap} */ (
      /** @type {unknown} */ (
        async (/** @type {{ width: number, height: number }} */ image) => ({
          width: image.width,
          height: image.height,
          close() {},
        })
      )
    );
    const loader = deferredLoader();
    try {
      const entry = acquireImage("/plays.gif");
      const { texture } = loader.loads[0].land(6, 10);
      const animation = entry.state.peek().animation;
      assert.ok(animation, "a GIF gets an animation without ImageDecoder");
      animation.addViewer({}, () => () => {});
      for (let time = 0; time < 400; time += FRAME) {
        animation.tick(time);
        await settle();
      }
      assert.equal(animation.status, "animated");
      assert.ok(texture.version >= 3, `${texture.version} uploads`);
      assert.equal(warn.mock.callCount(), 0);
      releaseImage("/plays.gif");
      releaseIdleImages();
    } finally {
      loader.restore();
      Object.assign(globalThis, saved);
    }
  });

  test("a JPEG never gets an animation", () => {
    const stub = stubDecoder([100, 100]);
    const loader = deferredLoader();
    try {
      const entry = acquireImage("/photo.jpg");
      loader.loads[0].land(4, 4);
      assert.equal(entry.state.peek().animation, null);
      releaseImage("/photo.jpg");
    } finally {
      loader.restore();
      stub.restore();
    }
  });

  test("forgetting a picture whose animation ended closes its last frame", async () => {
    const stub = stubDecoder([100, 100], { repetitionCount: 0 });
    const loader = deferredLoader();
    try {
      const entry = acquireImage("/once.gif");
      loader.loads[0].land(4, 4);
      const animation = entry.state.peek().animation;
      assert.ok(animation);
      animation.addViewer({}, () => () => {});
      for (let time = 0; time < 400; time += FRAME) {
        animation.tick(time);
        await settle();
      }
      assert.equal(animation.status, "ended");
      assert.equal(entry.state.peek().animation, null);
      const last = stub.frames.find((frame) => !frame.closed);
      assert.equal(last?.index, 1, "the texture shows the last frame");
      releaseImage("/once.gif");
      releaseIdleImages();
      assert.equal(animation.status, "disposed");
      assert.equal(last?.closed, true);
    } finally {
      loader.restore();
      stub.restore();
    }
  });

  test("forgetting the picture disposes its animation", () => {
    const stub = stubDecoder([100, 100]);
    const loader = deferredLoader();
    try {
      const entry = acquireImage("/spinner.gif");
      const { texture } = loader.loads[0].land(4, 4);
      const animation = entry.state.peek().animation;
      releaseImage("/spinner.gif");
      releaseIdleImages();
      assert.equal(animation?.status, "disposed");
      assert.equal(animationOf(texture), undefined);
    } finally {
      loader.restore();
      stub.restore();
    }
  });

  test("an img's picture carries the animation to the box that draws it", () => {
    const stub = stubDecoder([100, 100]);
    const loader = deferredLoader();
    try {
      const node = document.createElement("img");
      node.src = "http://localhost/spinner.gif";
      document.body.appendChild(node);
      node.getBoundingClientRect = () =>
        /** @type {DOMRect} */ ({ left: 0, top: 0, width: 4, height: 4 });
      const properties = new VisualProperties();
      properties.setFromElement(node);
      const picture = contentImage(node, properties);
      const subscription = picture.subscribe({});
      assert.equal(picture.get(), null, "nothing until the picture lands");
      loader.loads[0].land(4, 4);
      const painted = picture.get();
      assert.ok(painted);
      assert.equal(painted.animation, animationOf(painted.texture));
      assert.ok(painted.animation);
      subscription.unsubscribe();
      releaseImage("http://localhost/spinner.gif");
      node.remove();
    } finally {
      loader.restore();
      stub.restore();
    }
  });
});
