import { describe, test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { InteractionContext } from "../../interactions.js";
import VisualProperties from "../VisualProperties.js";
import { div } from "./div.js";
import { isVideoElement, VideoFrames, videoImage } from "./video.js";

// jsdom has no Font Loading API, and `VisualProperties` will not resolve
// size units until `document.fonts` says the fonts are in.
Object.defineProperty(document, "fonts", {
  configurable: true,
  value: {
    status: "loaded",
    ready: Promise.resolve(),
    addEventListener: () => {},
    removeEventListener: () => {},
  },
});

/**
 * A `<video>` with the parts of a playing one jsdom leaves out: a ready
 * state, a size, a clock, `play()` and frame callbacks that the test hands
 * out with `frame()`.
 *
 * @param {object} [options]
 * @param {boolean} [options.callbacks] Whether it has
 *   `requestVideoFrameCallback`.
 * @param {boolean} [options.autoplay]
 */
function fakeVideo({ callbacks = true, autoplay = false } = {}) {
  const video = /** @type {HTMLVideoElement} */ (document.createElement("video"));
  const state = {
    readyState: 4,
    videoWidth: 160,
    videoHeight: 90,
    currentTime: 0,
    paused: true,
    played: 0,
    plays: 0,
    /** @type {Map<number, () => void>} */
    pending: new Map(),
    next: 1,
  };
  for (const key of /** @type {const} */ ([
    "readyState",
    "videoWidth",
    "videoHeight",
    "currentTime",
    "paused",
  ])) {
    Object.defineProperty(video, key, { configurable: true, get: () => state[key] });
  }
  Object.defineProperty(video, "played", {
    configurable: true,
    get: () => /** @type {TimeRanges} */ (/** @type {unknown} */ ({ length: state.played })),
  });
  video.autoplay = autoplay;
  video.play = async () => {
    state.plays += 1;
    state.paused = false;
    state.played = 1;
  };
  if (callbacks) {
    video.requestVideoFrameCallback = (callback) => {
      const id = state.next++;
      state.pending.set(id, () => callback(0, /** @type {VideoFrameCallbackMetadata} */ ({})));
      return id;
    };
    video.cancelVideoFrameCallback = (id) => {
      state.pending.delete(id);
    };
  } else {
    // jsdom has neither; say so outright, as a browser without them would.
    Object.defineProperty(video, "requestVideoFrameCallback", { value: undefined });
  }
  return {
    video,
    state,
    /** The element presents a new frame. */
    frame: () => {
      const callbacks = [...state.pending.values()];
      state.pending.clear();
      for (const callback of callbacks) {
        callback();
      }
    },
  };
}

const RENDERER = {};
const NO_FRAMES = () => () => {};

/**
 * A stand-in for `VideoFrame`: the element's size when it was taken, and
 * whether it was closed.
 */
class FakeFrame {
  /** @param {HTMLVideoElement} video */
  constructor(video) {
    this.displayWidth = video.videoWidth;
    this.displayHeight = video.videoHeight;
    this.closed = false;
  }

  close() {
    this.closed = true;
  }
}

/**
 * @param {HTMLVideoElement} video
 * @returns {VideoFrame}
 */
const grab = (video) => /** @type {VideoFrame} */ (/** @type {unknown} */ (new FakeFrame(video)));

describe("a video's frames", () => {
  test("only a video element is one", () => {
    assert.equal(isVideoElement(document.createElement("video")), true);
    assert.equal(isVideoElement(document.createElement("img")), false);
  });

  test("seen, it uploads the frame it has, then one per new frame", () => {
    const { video, frame } = fakeVideo();
    const texture = new THREE.Texture();
    const frames = new VideoFrames(video, texture, grab);
    frames.addViewer(RENDERER, NO_FRAMES);
    frames.tick(0);
    assert.equal(texture.version, 1, "the frame it has when first seen");
    frames.tick(14);
    frames.tick(28);
    assert.equal(texture.version, 1, "no new frame, no upload");
    frame();
    frames.tick(42);
    frames.tick(56);
    assert.equal(texture.version, 2);
  });

  test("unseen, it stops listening and uploads nothing; seen again, it catches up", () => {
    const { video, state, frame } = fakeVideo();
    const texture = new THREE.Texture();
    const frames = new VideoFrames(video, texture, grab);
    frames.addViewer(RENDERER, NO_FRAMES);
    frames.tick(0);
    frames.removeViewer(RENDERER);
    assert.equal(state.pending.size, 0, "the frame callback is cancelled");
    frame();
    frames.tick(14);
    assert.equal(texture.version, 1);
    frames.addViewer(RENDERER, NO_FRAMES);
    frames.tick(28);
    assert.equal(texture.version, 2, "the frame the element has now");
  });

  test("nothing uploads before the element has a frame", () => {
    const { video, state } = fakeVideo();
    state.readyState = 1;
    const texture = new THREE.Texture();
    const frames = new VideoFrames(video, texture, grab);
    frames.addViewer(RENDERER, NO_FRAMES);
    frames.tick(0);
    assert.equal(texture.version, 0);
    state.readyState = 2;
    frames.tick(14);
    assert.equal(texture.version, 1);
  });

  test("without frame callbacks, it uploads when the clock has moved", () => {
    const { video, state } = fakeVideo({ callbacks: false });
    const texture = new THREE.Texture();
    const frames = new VideoFrames(video, texture, grab);
    frames.addViewer(RENDERER, NO_FRAMES);
    frames.tick(0);
    frames.tick(14);
    assert.equal(texture.version, 1);
    state.currentTime = 0.04;
    frames.tick(28);
    assert.equal(texture.version, 2);
  });

  test("autoplay starts it once, the first time it is seen", () => {
    const { video, state } = fakeVideo({ autoplay: true });
    const frames = new VideoFrames(video, new THREE.Texture(), grab);
    frames.addViewer(RENDERER, NO_FRAMES);
    assert.equal(state.plays, 1);
    // The page pauses it, and it is hidden and shown again: not overruled.
    state.paused = true;
    frames.removeViewer(RENDERER);
    frames.addViewer(RENDERER, NO_FRAMES);
    assert.equal(state.plays, 1);
  });

  test("a video without autoplay is not started", () => {
    const { video, state } = fakeVideo();
    const frames = new VideoFrames(video, new THREE.Texture(), grab);
    frames.addViewer(RENDERER, NO_FRAMES);
    assert.equal(state.plays, 0);
  });
});

describe("a video's frames as they are taken", () => {
  test("each upload is a frame taken from the element; the one it replaces is closed", () => {
    const { video, state, frame } = fakeVideo();
    const texture = new THREE.Texture();
    let disposed = 0;
    texture.addEventListener("dispose", () => {
      disposed += 1;
    });
    const frames = new VideoFrames(video, texture, grab);
    frames.addViewer(RENDERER, NO_FRAMES);
    frames.tick(0);
    const first = /** @type {FakeFrame} */ (texture.image);
    assert.ok(first instanceof FakeFrame);
    frame();
    frames.tick(14);
    assert.equal(first.closed, true, "the frame it showed is closed");
    assert.equal(disposed, 1, "only the first frame allocated storage");
    // A stream that changes size: the storage is allocated again.
    state.videoWidth = 320;
    state.videoHeight = 180;
    frame();
    frames.tick(28);
    assert.equal(disposed, 2);
    const last = /** @type {FakeFrame} */ (texture.image);
    frames.dispose();
    assert.equal(last.closed, true, "the box going closes the last frame");
  });

  test("with no ticks, it asks for no more frames", () => {
    // A `presentingOnly` scene after its session: the box stays mounted,
    // and no renderer frame comes to take a frame.
    const { video, state, frame } = fakeVideo();
    const frames = new VideoFrames(video, new THREE.Texture(), grab);
    frames.addViewer(RENDERER, NO_FRAMES);
    frames.tick(0);
    assert.equal(state.pending.size, 1);
    frame();
    assert.equal(state.pending.size, 0, "the callback did not ask again");
    frames.tick(14);
    assert.equal(state.pending.size, 1, "the next tick did");
  });

  test("a video whose frames cannot be taken is named once and tried no more", () => {
    const { video, state, frame } = fakeVideo();
    let tries = 0;
    const refuse = () => {
      tries += 1;
      throw new DOMException("tainted", "SecurityError");
    };
    /** @type {unknown[][]} */
    const warnings = [];
    const warn = console.warn;
    console.warn = (...args) => {
      warnings.push(args);
    };
    try {
      const texture = new THREE.Texture();
      const frames = new VideoFrames(video, texture, refuse);
      frames.addViewer(RENDERER, NO_FRAMES);
      frames.tick(0);
      frame();
      frames.tick(14);
      assert.equal(tries, 1);
      assert.equal(texture.version, 0);
      frame();
      frames.tick(28);
      assert.equal(state.pending.size, 0, "no more frame callbacks asked for");
      assert.equal(warnings.length, 1);
      assert.match(String(warnings[0][0]), /crossorigin/);
    } finally {
      console.warn = warn;
    }
  });

  test("a box built again does not start a video the page stopped", () => {
    // The page's stop button: `pause()` and back to the start. The element
    // is then moved, and its new box has a `VideoFrames` of its own.
    const { video, state } = fakeVideo({ autoplay: true });
    const first = new VideoFrames(video, new THREE.Texture(), grab);
    first.addViewer(RENDERER, NO_FRAMES);
    assert.equal(state.plays, 1);
    state.paused = true;
    state.currentTime = 0;
    first.dispose();
    const second = new VideoFrames(video, new THREE.Texture(), grab);
    second.addViewer(RENDERER, NO_FRAMES);
    assert.equal(state.plays, 1, "it has played, so autoplay is answered");
    second.dispose();
  });
});

describe("videoImage", () => {
  test("nothing to paint until the video knows its size, then its frames, fitted", () => {
    const { video, state } = fakeVideo();
    state.videoWidth = 0;
    state.videoHeight = 0;
    document.body.appendChild(video);
    video.getBoundingClientRect = () =>
      /** @type {DOMRect} */ ({ left: 0, top: 0, width: 160, height: 180 });
    const properties = new VisualProperties();
    properties.setFromElement(video);
    const picture = videoImage(video, properties);
    const subscription = picture.subscribe({});
    assert.equal(picture.get(), null);
    state.videoWidth = 160;
    state.videoHeight = 90;
    video.dispatchEvent(new Event("loadedmetadata"));
    const painted = picture.get();
    assert.ok(painted);
    assert.ok(painted.animation instanceof VideoFrames);
    // Built, and seen by no box: it asks for no frames and uploads nothing.
    assert.equal(state.pending.size, 0);
    assert.equal(painted.texture.version, 0);
    // Not a `VideoTexture`: three stores those as plain RGBA8 and leaves
    // the sRGB decode to its own materials' shaders, which the rect shader
    // does not run, so a mid grey would come out too light. The frames go
    // in as `VideoFrame`s, into sRGB storage like a picture's.
    assert.notEqual(
      /** @type {{ isVideoTexture?: boolean }} */ (painted.texture).isVideoTexture,
      true,
    );
    assert.equal(painted.texture.colorSpace, THREE.SRGBColorSpace);
    assert.equal(painted.texture.generateMipmaps, false);
    // `contain` in a 160 by 180 box: the full width, centred down it.
    assert.deepEqual([painted.left, painted.top, painted.right, painted.bottom], [0, 45, 160, 135]);
    const texture = painted.texture;
    let disposed = 0;
    texture.addEventListener("dispose", () => {
      disposed += 1;
    });
    subscription.unsubscribe();
    assert.equal(disposed, 1, "the box's texture goes with it");
    video.remove();
  });

  test("a projected video plays while its box shows it", () => {
    const { video, state, frame } = fakeVideo();
    document.body.appendChild(video);
    video.getBoundingClientRect = () =>
      /** @type {DOMRect} */ ({ left: 0, top: 0, width: 160, height: 90 });
    const manager = /** @type {import('../../interactions.js').InteractionManager} */ (
      /** @type {unknown} */ ({ add: () => {}, remove: () => {}, stopPropagation: () => {} })
    );
    const subscription = div(InteractionContext.set({}, manager), video).subscribe(() => {});
    assert.equal(state.pending.size, 1, "the box listens for frames");
    frame();
    assert.equal(state.pending.size, 0, "the renderer's next tick asks again, and none comes here");
    subscription.unsubscribe();
    assert.equal(state.pending.size, 0, "and stops when it goes");
    video.remove();
  });
});
