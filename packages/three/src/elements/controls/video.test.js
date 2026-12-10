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
  video.autoplay = autoplay;
  video.play = async () => {
    state.plays += 1;
    state.paused = false;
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

describe("a video's frames", () => {
  test("only a video element is one", () => {
    assert.equal(isVideoElement(document.createElement("video")), true);
    assert.equal(isVideoElement(document.createElement("img")), false);
  });

  test("seen, it uploads the frame it has, then one per new frame", () => {
    const { video, frame } = fakeVideo();
    const texture = new THREE.Texture(video);
    const frames = new VideoFrames(video, texture);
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
    const texture = new THREE.Texture(video);
    const frames = new VideoFrames(video, texture);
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
    const texture = new THREE.Texture(video);
    const frames = new VideoFrames(video, texture);
    frames.addViewer(RENDERER, NO_FRAMES);
    frames.tick(0);
    assert.equal(texture.version, 0);
    state.readyState = 2;
    frames.tick(14);
    assert.equal(texture.version, 1);
  });

  test("without frame callbacks, it uploads when the clock has moved", () => {
    const { video, state } = fakeVideo({ callbacks: false });
    const texture = new THREE.Texture(video);
    const frames = new VideoFrames(video, texture);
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
    const frames = new VideoFrames(video, new THREE.Texture(video));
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
    const frames = new VideoFrames(video, new THREE.Texture(video));
    frames.addViewer(RENDERER, NO_FRAMES);
    assert.equal(state.plays, 0);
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
    assert.equal(painted.texture.image, video);
    // Built, and seen by no box: it asks for no frames and uploads nothing,
    // though three's `VideoTexture` would on its own.
    assert.equal(state.pending.size, 0);
    /** @type {THREE.VideoTexture} */ (painted.texture).update();
    assert.equal(painted.texture.version, 0);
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
    assert.equal(state.pending.size, 1, "and goes on listening");
    subscription.unsubscribe();
    assert.equal(state.pending.size, 0, "and stops when it goes");
    video.remove();
  });
});
