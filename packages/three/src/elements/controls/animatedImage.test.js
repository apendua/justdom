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
  watchAnimation,
} from "./animatedImage.js";
import { RendererContext, runFrame } from "../../scene.js";
import { Effect } from "justdom-signal";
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
    play.animation.removeViewer(play.renderer);
    // A second of nobody seeing it: no tick comes, and none that did would
    // move it.
    play.animation.tick(600);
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
    const effect = new Effect(() => watchAnimation(ctx, animation));
    await settle();
    const frame = /** @type {XRFrame} */ (/** @type {unknown} */ (null));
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
    effect.dispose();
    assert.equal(animation.viewers.size, 0);
  });
});

describe("the decoder's life", () => {
  test("nothing is opened until the picture is held and seen", async () => {
    const fake = fakeSource([100, 100]);
    let opens = 0;
    const animation = new ImageAnimation("a.gif", new THREE.Texture(), async () => {
      opens += 1;
      return fake.source;
    });
    animation.hold(true);
    await settle();
    assert.equal(opens, 0);
    animation.addViewer({}, () => () => {});
    await settle();
    assert.equal(opens, 1);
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
    await settle();
    assert.equal(animation.status, "still");
    assert.equal(settled, 1);
    animation.hold(false);
    animation.hold(true);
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

  test("a picture of one frame is still", async () => {
    const stub = stubDecoder([50]);
    try {
      assert.equal(await openFrames("/dot.gif"), null);
      assert.equal(stub.decoders[0].closed, true);
    } finally {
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
      await settle();
      assert.equal(entry.state.peek().animation, null);
      releaseImage("/dot.gif");
    } finally {
      loader.restore();
      stub.restore();
    }
  });

  test("without ImageDecoder a GIF is drawn still, and the console says so once", (t) => {
    const warn = t.mock.method(console, "warn", () => {});
    const loader = deferredLoader();
    try {
      for (const url of ["/once.gif", "/once.gif", "/still-too.png"]) {
        const entry = acquireImage(url);
        loader.loads.at(-1)?.land(4, 4);
        assert.equal(entry.state.peek().animation, null);
        releaseImage(url);
        releaseIdleImages();
      }
      assert.equal(warn.mock.callCount(), 1);
      assert.match(String(warn.mock.calls[0].arguments[0]), /\/once\.gif .*no ImageDecoder/);
    } finally {
      loader.restore();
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
