import { RendererContext } from "../../scene.js";
import { createFrameRequester } from "../portal/frameRequester.js";

/**
 * @import * as THREE from 'three';
 */

/**
 * Animated pictures in a panel: an animated GIF, WebP or APNG named by an
 * `<img>`, a `url()` background or a pseudo-element's `content: url()`.
 *
 * The texture cache (`image.js`) loads every picture once and uploads it
 * once, which is all a still picture needs. A WebGL upload of an animated
 * one takes whatever frame the browser had decoded at that moment, and in a
 * headset session the page is not rendered, so the browser may not advance
 * it at all. So an animated picture is decoded here, frame by frame, with
 * `ImageDecoder` (WebCodecs), or for a GIF in a browser without it by
 * `gifFrames.js` (`openGifFrames` in `image.js`), and each frame is
 * uploaded into the texture the cache already shares by URL. Every box
 * that names the URL draws the same texture, so every box shows the same
 * frame, and the upload is paid once per frame change however many boxes
 * there are.
 *
 * The rules of the clock, before any case. An animation has its own clock,
 * in milliseconds, that runs only while it is played, and the frame it
 * shows is the one its clock calls for:
 *
 * - **It is played while a box sees it.** A box sees it while the box is
 *   mounted with a quad, is not `visibility: hidden` and is not culled
 *   outside its clip (`AnimationWatch`). A box that is `display: none` is
 *   not mounted. The first box to see it starts the clock; the last one to
 *   stop pauses it, at once and whether or not a tick follows. The clock
 *   does not move while it is paused, so a box seen again resumes on the
 *   frame it paused on rather than jumping ahead.
 * - **It runs on the renderer's frames.** Each renderer a seeing box is in
 *   ticks it once a frame, from the top of its frame loop, in or out of a
 *   session, with the frame's time: the page's own `requestAnimationFrame`
 *   stops in a session and the renderer's loop does not. A tick adds the
 *   time since the last tick of any renderer, so two renderers do not run
 *   it twice as fast, and a session starting or ending changes nothing but
 *   which loop ticks. A frame whose time is not later than the last one's
 *   adds nothing.
 * - **It starts at frame 0, time 0, once the decoder is ready.** The
 *   decoder is opened by the first tick of a renderer with a box that sees
 *   the picture, not by the box, so a renderer that draws nothing yet (a
 *   `presentingOnly` scene before its session) opens nothing. Opening one
 *   fetches and parses the file, and until it is ready the texture shows
 *   the still frame the cache loaded and the clock does not run.
 * - **A frame shows for the duration the file gives it.** A frame is
 *   uploaded when the clock reaches its start, never before, and the next
 *   one is decoded while it shows, so an upload never waits on a decode.
 *   A tick in which no frame is due compares one time and allocates
 *   nothing.
 * - **A late frame is skipped.** When the clock has passed the end of the
 *   frame that was due (a slow frame, a long pause between ticks), the
 *   frames the clock went past are not shown: the one the clock calls for
 *   is decoded and shown at the first tick after it lands, even if the
 *   clock has passed its end by then, and the frames after it keep their
 *   times. A frame whose duration is not known yet, since it has not been
 *   decoded, counts as long as the last one that is.
 * - **One decode at a time.** A frame is asked for only when no decode is
 *   in flight. One that lands for a frame the clock has since moved past
 *   is closed, and the frame wanted now is asked for. After a caught-up
 *   frame is shown, the next one asked for is the one the clock calls for
 *   then. So a decoder slower than the picture plays at the rate it
 *   manages, dropping frames, and nothing queues behind it.
 * - **A source that decodes in order is never skipped.** A frame source
 *   whose frames each paint on the one before (`sequential`, the script
 *   GIF decoder) would pay for every frame a skip passes over, so for it
 *   the clock skips nothing: each decode is the next frame, and one shown
 *   after its end has passed starts its duration when it is shown. Opened
 *   again after the last element let go of it, it starts again from frame
 *   0. Such a picture falls behind a slow page rather than dropping frames,
 *   and one decode costs one frame.
 * - **The loop count is followed.** A file that plays N times stops on its
 *   last frame after the Nth, closes its decoder, and stays there; the
 *   texture keeps that frame.
 * - **The decoder is held only while the picture is used.** When the last
 *   box lets go of the URL (`releaseImage`), the decoder is closed and the
 *   texture joins the idle pictures, showing the frame it paused on. Used
 *   again, the decoder is opened again and the clock resumes from there.
 *   The texture going (`forget`) disposes the animation.
 *
 * An animation holds one texture and at most two decoded frames: the one
 * the texture shows, which three may upload again (a lost context
 * restored), and the next one. A frame is closed when the texture stops
 * showing it.
 */

/**
 * The most pixels an animation's frame is uploaded at: 1024 by 1024. A
 * frame bigger than that is scaled down, keeping its aspect, as it is
 * decoded, so that a large animated picture does not upload megabytes ten
 * times a second. Proposed in the requirements, to be measured on a Quest.
 */
export const ANIMATION_PIXEL_CAP = 1024 * 1024;

/**
 * How long a frame shows when the file gives it 10 ms or less, or no
 * duration at all: 100 ms, which is what browsers do for a GIF, many of
 * which say 0.
 */
export const DEFAULT_FRAME_MS = 100;

/**
 * A URL whose picture may be animated: a GIF, WebP, PNG (APNG) or AVIF, by
 * its extension before any query or fragment, or by a data URL's type. A
 * JPEG, an SVG and the rest are never animated, and are never probed.
 */
const ANIMATABLE_URL =
  /^data:image\/(?:gif|webp|png|apng|avif)[;,]|\.(?:gif|webp|png|apng|avif)(?:[?#]|$)/i;

/**
 * A URL of a type that is usually animated when it is a GIF, WebP or APNG:
 * the ones a browser that cannot animate them names on the console. A PNG
 * or an AVIF is rarely animated, and naming every one would be noise.
 */
const USUALLY_ANIMATED_URL = /^data:image\/(?:gif|webp|apng)[;,]|\.(?:gif|webp|apng)(?:[?#]|$)/i;

/**
 * Whether a URL's picture may be animated, by its name alone.
 *
 * @param {string} url
 * @returns {boolean}
 */
export function mayAnimate(url) {
  return ANIMATABLE_URL.test(url);
}

/**
 * One decoded frame, ready to upload: the image and how long it shows.
 *
 * @typedef {object} DecodedFrame
 * @property {TexImageSource & { close(): void }} image
 * @property {number} duration In milliseconds.
 */

/**
 * The frames of an animated picture, as the clock asks for them.
 *
 * @typedef {object} FrameSource
 * @property {number} frameCount At least 2.
 * @property {number} repetitionCount How many times the animation repeats
 *   after its first play: 0 plays once, `Infinity` loops forever.
 * @property {(index: number) => Promise<DecodedFrame>} decode
 * @property {() => void} close
 * @property {boolean} [sequential] Whether each frame is painted on the
 *   one before, so that decoding a frame costs every frame since the last
 *   one decoded. Such a source is never skipped.
 */

/**
 * Opens a URL's frames, or answers null for a still picture or one that
 * cannot be decoded.
 *
 * @typedef {(url: string) => Promise<FrameSource | null>} FrameOpener
 */

/**
 * The size a frame is uploaded at: its own, or scaled down to fit `cap`
 * pixels, keeping its aspect.
 *
 * @param {number} width
 * @param {number} height
 * @param {number} [cap]
 * @returns {{ width: number, height: number }}
 */
export function cappedSize(width, height, cap = ANIMATION_PIXEL_CAP) {
  if (width * height <= cap) {
    return { width, height };
  }
  const scale = Math.sqrt(cap / (width * height));
  return {
    width: Math.max(1, Math.floor(width * scale)),
    height: Math.max(1, Math.floor(height * scale)),
  };
}

/**
 * A frame's duration as the clock counts it, from `VideoFrame.duration` in
 * microseconds.
 *
 * @param {number | null} microseconds
 * @returns {number}
 */
export function frameDuration(microseconds) {
  const ms = (microseconds ?? 0) / 1000;
  return ms > 10 ? ms : DEFAULT_FRAME_MS;
}

/**
 * A `VideoFrame` that also answers `width` and `height`. A frame has only
 * its display size, and three counts a texture's mipmap levels from
 * `image.width`: without one it asks for `NaN` levels, and the storage is
 * never allocated. That shows, as a black picture, when a texture's first
 * upload is a decoded frame rather than the cache's still picture, as on a
 * page that is mounted before it is seen.
 *
 * @param {VideoFrame} frame
 * @param {number} width
 * @param {number} height
 * @returns {VideoFrame & { width: number, height: number }}
 */
function withSize(frame, width, height) {
  return Object.assign(frame, { width, height });
}

/**
 * The browser's frames for a URL, through `ImageDecoder`: null where the
 * browser has none, for a picture that is not animated or has one frame,
 * and for one that fails to fetch or to parse.
 *
 * The URL is fetched again, which the browser's cache answers, since the
 * texture loader's `<img>` does not hand its bytes over. A still picture
 * costs that fetch and the parse of its header, once per URL.
 *
 * @type {FrameOpener}
 */
export async function openFrames(url) {
  if (typeof ImageDecoder === "undefined") {
    return null;
  }
  /** @type {Response | null} */
  let response = null;
  /** @type {ImageDecoder | null} */
  let decoder = null;
  try {
    response = await fetch(url, { cache: "force-cache" });
    const type = (response.headers.get("content-type") ?? "").split(";")[0].trim();
    if (!response.ok || !response.body || !(await ImageDecoder.isTypeSupported(type))) {
      await response.body?.cancel();
      return null;
    }
    decoder = new ImageDecoder({ data: response.body, type });
    await decoder.tracks.ready;
    const track = decoder.tracks.selectedTrack;
    if (!track?.animated) {
      decoder.close();
      return null;
    }
    // The count can grow while the file streams in; it is final once the
    // whole of it has.
    await decoder.completed;
    if (track.frameCount < 2) {
      decoder.close();
      return null;
    }
    const frames = decoder;
    return {
      frameCount: track.frameCount,
      repetitionCount: track.repetitionCount,
      decode: async (frameIndex) => {
        const { image } = await frames.decode({ frameIndex });
        const duration = frameDuration(image.duration);
        const width = image.displayWidth;
        const height = image.displayHeight;
        const size = cappedSize(width, height);
        if (size.width === width && size.height === height) {
          return { image: withSize(image, width, height), duration };
        }
        try {
          // WebGL ignores the pixel store for an `ImageBitmap`, so what
          // three asks of every picture's upload is asked here instead: the
          // flip, and straight alpha, which is how three uploads every
          // other picture and how the shader reads it. A `VideoFrame`
          // honours the pixel store like an `<img>`.
          const bitmap = await createImageBitmap(image, {
            resizeWidth: size.width,
            resizeHeight: size.height,
            resizeQuality: "medium",
            imageOrientation: "flipY",
            premultiplyAlpha: "none",
          });
          return { image: bitmap, duration };
        } finally {
          image.close();
        }
      },
      close: () => frames.close(),
    };
  } catch {
    // A truncated file rejects `tracks.ready` or `completed`. The decoder
    // owns the body once it has it; before that the body is ours to cancel.
    if (decoder) {
      decoder.close();
    } else {
      response?.body?.cancel().catch(() => {});
    }
    warnStill(url, "it failed to decode");
    return null;
  }
}

/** A GIF, by its extension or a data URL's type. */
const GIF_URL = /^data:image\/gif[;,]|\.gif(?:[?#]|$)/i;

/**
 * Whether a browser without `ImageDecoder` can still play a URL's picture:
 * a GIF, which `gifFrames.js` decodes in script.
 *
 * @param {string} url
 * @returns {boolean}
 */
export function playsWithoutDecoder(url) {
  return GIF_URL.test(url);
}

/** URLs already warned about, so each is named once. */
const warned = new Set();

/**
 * Say once per URL that a picture which is usually animated is drawn still.
 *
 * @param {string} url
 * @param {string} why
 * @returns {void}
 */
export function warnStill(url, why) {
  if (warned.has(url) || !USUALLY_ANIMATED_URL.test(url)) {
    return;
  }
  warned.add(url);
  console.warn(
    `freedom: ${url} may be animated, but ${why}, so a panel draws its first frame only.`,
  );
}

/**
 * Where a renderer's ticks are kept apart when a box is in no renderer: a
 * plain page or a test, which tick from `requestAnimationFrame`.
 */
const NO_RENDERER = {};

/** @type {WeakMap<THREE.Texture, ImageAnimation>} */
const animations = new WeakMap();

/**
 * The animation a texture shows, if it shows one.
 *
 * @param {THREE.Texture} texture
 * @returns {ImageAnimation | undefined}
 */
export function animationOf(texture) {
  return animations.get(texture);
}

/**
 * A picture whose texture changes while a box shows it: an animated image
 * here, or a video (`video.js`). It keeps count of the boxes that see it,
 * by renderer, and has each renderer with one tick it once a frame with the
 * frame's time. `AnimationWatch` is how a box joins and leaves.
 *
 * @abstract
 */
export class Watched {
  constructor() {
    /**
     * How many seeing boxes each renderer has, and how to stop its ticks.
     *
     * @type {Map<object, { count: number, stop: () => void }>}
     */
    this.viewers = new Map();
    /**
     * What a renderer's frame calls, bound once. It is handed the frame's
     * time rather than reading the wall clock, so a test that pins the
     * frames' time pins the picture with them.
     *
     * @param {number} time
     */
    this.ticker = (time) => this.tick(time);
  }

  /**
   * A box in `key`'s renderer started seeing the picture; `requestFrames`
   * gives that renderer's frames.
   *
   * @param {object} key
   * @param {(tick: (time: number) => void) => () => void} requestFrames
   * @returns {void}
   */
  addViewer(key, requestFrames) {
    const viewer = this.viewers.get(key);
    if (viewer) {
      viewer.count += 1;
      return;
    }
    this.viewers.set(key, { count: 1, stop: requestFrames(this.ticker) });
    if (this.viewers.size === 1) {
      this.watched(true);
    }
  }

  /**
   * A box in `key`'s renderer stopped seeing it.
   *
   * @param {object} key
   * @returns {void}
   */
  removeViewer(key) {
    const viewer = this.viewers.get(key);
    if (!viewer) {
      return;
    }
    viewer.count -= 1;
    if (viewer.count > 0) {
      return;
    }
    viewer.stop();
    this.viewers.delete(key);
    if (this.viewers.size === 0) {
      this.watched(false);
    }
  }

  /** Stop every renderer's ticks. */
  stopWatching() {
    for (const viewer of this.viewers.values()) {
      viewer.stop();
    }
    this.viewers.clear();
  }

  /**
   * The first box started seeing the picture, or the last one stopped.
   *
   * @param {boolean} _watching
   * @returns {void}
   */
  watched(_watching) {}

  /**
   * A frame of a renderer that has a box seeing the picture.
   *
   * @abstract
   * @param {number} _time
   * @returns {void}
   */
  tick(_time) {}
}

/**
 * One animated picture: its decoder, its clock and the texture it uploads
 * into. See the rules at the top of this file.
 */
export class ImageAnimation extends Watched {
  /**
   * @param {string} url
   * @param {THREE.Texture} texture
   * @param {FrameOpener} [open]
   */
  constructor(url, texture, open = openFrames) {
    super();
    this.url = url;
    this.texture = texture;
    this.open = open;
    animations.set(texture, this);
    /**
     * What the animation is: `unknown` until a decoder has been opened
     * once, then `animated`, or `still` for a picture with one frame or
     * none to decode, which is never asked again. `ended` once its loop
     * count is reached, and `disposed` once its texture is gone.
     *
     * @type {"unknown" | "animated" | "still" | "ended" | "disposed"}
     */
    this.status = "unknown";
    /**
     * Told when the animation stops for good (`still` or `ended`), so that
     * the cache can stop the boxes watching it.
     *
     * @type {(() => void) | null}
     */
    this.onSettled = null;
    /** @type {FrameSource | null} */
    this.source = null;
    /** Whether a decoder is being opened. */
    this.opening = false;
    /**
     * Bumped when the decoder is closed, so that a decode or an open that
     * lands after it is dropped.
     */
    this.generation = 0;
    /** Whether the cache holds the picture: anyone has it acquired. */
    this.held = false;
    /** The animation's own clock, in milliseconds. */
    this.clock = 0;
    /** The time of the last tick, or -1 when the next tick only starts. */
    this.last = -1;
    /** The frame to show next, and when on the clock it starts. */
    this.want = 0;
    this.wantStart = 0;
    /** How many plays have finished. */
    this.loops = 0;
    /** @type {Float64Array} Durations of the frames decoded so far, 0 for unknown. */
    this.durations = new Float64Array(0);
    /** The duration of the frame decoded last, for those not decoded yet. */
    this.lastDuration = DEFAULT_FRAME_MS;
    /** @type {DecodedFrame | null} The decoded `want`, waiting for its start. */
    this.ready = null;
    /** Which frame a decode in flight is for, or -1. */
    this.decoding = -1;
    /**
     * Whether `want` is a frame skipped to. It is shown when it lands even
     * if the clock has passed its end by then, or ticks further apart than
     * the frames would skip every frame as it lands and show none.
     */
    this.catchingUp = false;
  }

  /** Whether the clock runs: seen, and its decoder ready. */
  get playing() {
    return this.viewers.size > 0 && this.source !== null;
  }

  /**
   * The cache's hold on the picture changed: someone acquired it, or the
   * last user let go. Letting go closes the decoder.
   *
   * @param {boolean} held
   * @returns {void}
   */
  hold(held) {
    this.held = held;
    if (!held) {
      this.#closeSource();
    }
  }

  /**
   * Unseen, the decoder stays open and the clock pauses (`playing`). No
   * tick may follow, so the next one only starts counting again, whenever
   * it comes. Seen again, the first tick opens the decoder if it is not
   * open (`tick`).
   *
   * @param {boolean} watching
   * @returns {void}
   */
  watched(watching) {
    if (!watching) {
      this.last = -1;
    }
  }

  /**
   * Advance the clock to `now` and show the frame it calls for.
   *
   * @param {number} now
   * @returns {void}
   */
  tick(now) {
    if (!this.playing) {
      // Not open yet: a tick is what opens it, so a renderer that draws
      // nothing yet (a `presentingOnly` scene before its session) opens
      // nothing. The next tick only starts counting.
      this.last = -1;
      this.#ensureOpen();
      return;
    }
    if (this.last < 0) {
      this.last = now;
      return;
    }
    if (now <= this.last) {
      // Another renderer ticked this frame already.
      return;
    }
    this.clock += now - this.last;
    this.last = now;
    if (this.clock < this.wantStart) {
      return;
    }
    if (!this.catchingUp) {
      this.#skip();
    }
    const ready = this.ready;
    if (!ready) {
      return;
    }
    this.ready = null;
    const caughtUp = this.catchingUp;
    this.catchingUp = false;
    showFrame(this.texture, ready.image);
    if (this.#isLast(this.want)) {
      this.#settle("ended");
      return;
    }
    if (this.source?.sequential && this.clock >= this.wantStart + this.#durationOf(this.want)) {
      // Never skipped, so a frame shown after its end starts now.
      this.wantStart = this.clock;
    }
    this.#advance();
    if (caughtUp) {
      // The frame after a caught-up one has usually passed too: skip to
      // the one the clock calls for before asking, rather than decode a
      // frame only to drop it.
      this.#skip();
    }
    this.#decodeWant();
  }

  /**
   * Close everything: the texture is gone.
   *
   * @returns {void}
   */
  dispose() {
    this.#closeSource();
    this.stopWatching();
    closeImage(this.texture.image);
    this.status = "disposed";
    animations.delete(this.texture);
  }

  /**
   * The duration of frame `index`: its own once decoded, and the last one
   * decoded before that.
   *
   * @param {number} index
   * @returns {number}
   */
  #durationOf(index) {
    return this.durations[index] || this.lastDuration;
  }

  /**
   * Whether frame `index` is the last of the last play.
   *
   * @param {number} index
   * @returns {boolean}
   */
  #isLast(index) {
    return (
      index === this.durations.length - 1 &&
      this.loops >= (this.source?.repetitionCount ?? Infinity)
    );
  }

  /** Make `want` the frame after it, from when it ends. */
  #advance() {
    this.wantStart += this.#durationOf(this.want);
    if (this.want + 1 < this.durations.length) {
      this.want += 1;
      return;
    }
    this.loops += 1;
    this.want = 0;
  }

  /**
   * If the clock has passed the end of `want`, move `want` on to the frame
   * the clock calls for, and drop what was decoded for the old one. The
   * last frame of the last play is never passed.
   *
   * @returns {void}
   */
  #skip() {
    if (this.source?.sequential) {
      return;
    }
    const before = this.want;
    while (!this.#isLast(this.want) && this.clock >= this.wantStart + this.#durationOf(this.want)) {
      this.#advance();
    }
    if (this.want === before) {
      return;
    }
    this.catchingUp = true;
    if (this.ready) {
      this.ready.image.close();
      this.ready = null;
    }
    this.#decodeWant();
  }

  /** Decode `want`, unless it is decoded or on its way. */
  #decodeWant() {
    const source = this.source;
    if (!source || this.ready || this.decoding !== -1) {
      // One decode at a time: one in flight for a frame no longer wanted
      // asks for `want` when it lands.
      return;
    }
    this.decoding = this.want;
    const generation = this.generation;
    const index = this.want;
    source.decode(index).then(
      (frame) => this.#landed(generation, index, frame),
      () => this.#landed(generation, index, null),
    );
  }

  /**
   * A decode landed. Kept if it is still the one wanted, closed otherwise.
   *
   * @param {number} generation
   * @param {number} index
   * @param {DecodedFrame | null} frame
   * @returns {void}
   */
  #landed(generation, index, frame) {
    if (generation !== this.generation) {
      frame?.image.close();
      return;
    }
    this.decoding = -1;
    if (!frame) {
      // A frame that fails to decode stops the animation where it is, as a
      // broken frame stops a page's.
      this.#settle("ended");
      return;
    }
    this.durations[index] = frame.duration;
    this.lastDuration = frame.duration;
    if (index !== this.want || this.ready) {
      frame.image.close();
      this.#decodeWant();
      return;
    }
    this.ready = frame;
  }

  /** Open the decoder if the picture is held, seen and may still play. */
  #ensureOpen() {
    if (
      !this.held ||
      this.viewers.size === 0 ||
      this.source ||
      this.opening ||
      (this.status !== "unknown" && this.status !== "animated")
    ) {
      return;
    }
    this.opening = true;
    const generation = this.generation;
    this.open(this.url).then(
      (source) => this.#opened(generation, source),
      () => this.#opened(generation, null),
    );
  }

  /**
   * @param {number} generation
   * @param {FrameSource | null} source
   * @returns {void}
   */
  #opened(generation, source) {
    if (generation !== this.generation) {
      source?.close();
      return;
    }
    this.opening = false;
    if (!source) {
      // Nothing to animate. A picture that played before and fails to open
      // again stays on the frame it paused on.
      this.#settle(this.status === "unknown" ? "still" : "ended");
      return;
    }
    this.source = source;
    if (this.status === "unknown") {
      this.status = "animated";
      this.durations = new Float64Array(source.frameCount);
    }
    if (source.sequential && this.want !== 0) {
      // Opened again after a let-go: its frames start from nothing, so the
      // picture starts again from frame 0 rather than paint its way to
      // `want` in one decode. The texture keeps the paused frame meanwhile.
      this.want = 0;
      this.wantStart = this.clock;
    }
    this.last = -1;
    this.#decodeWant();
  }

  /**
   * Stop for good: a still picture, or the loop count reached. The decoder
   * closes and the texture keeps its frame; `onSettled` lets the cache stop
   * the boxes watching.
   *
   * @param {"still" | "ended"} status
   * @returns {void}
   */
  #settle(status) {
    this.status = status;
    this.#closeSource();
    this.onSettled?.();
  }

  /** Close the decoder and what it decoded ahead; the texture stays. */
  #closeSource() {
    this.generation += 1;
    this.opening = false;
    this.decoding = -1;
    this.catchingUp = false;
    if (this.ready) {
      this.ready.image.close();
      this.ready = null;
    }
    this.source?.close();
    this.source = null;
  }
}

/**
 * Put `image`, a decoded frame, in `texture` and ask for its upload,
 * closing the frame the texture showed. An animated picture and a video
 * (`video.js`) both show their frames this way.
 *
 * @param {THREE.Texture} texture
 * @param {TexImageSource & { close?(): void }} image
 * @returns {void}
 */
export function showFrame(texture, image) {
  const before = texture.image;
  if (!sameSize(before, image)) {
    // Three allocates a texture's storage once, at its first upload, and
    // writes later uploads into it, so a frame of another size (the first
    // one under the pixel cap, after the cache's full-size still frame, or
    // a video's after a resize) would fill a corner of it. Disposing frees
    // the storage, and the upload this asks for allocates it again at the
    // new size.
    texture.dispose();
  }
  closeImage(before);
  texture.image = image;
  texture.needsUpdate = true;
}

/**
 * The size an image uploads at: a `VideoFrame`'s display size, or anything
 * else's own.
 *
 * @param {unknown} image
 * @returns {[number, number]}
 */
function sizeOf(image) {
  const sized =
    /** @type {{ displayWidth?: number, displayHeight?: number, width?: number, height?: number } | null} */ (
      image
    );
  return [sized?.displayWidth ?? sized?.width ?? 0, sized?.displayHeight ?? sized?.height ?? 0];
}

/**
 * Whether two images upload at the same size.
 *
 * @param {unknown} a
 * @param {unknown} b
 * @returns {boolean}
 */
function sameSize(a, b) {
  const [aw, ah] = sizeOf(a);
  const [bw, bh] = sizeOf(b);
  return aw === bw && ah === bh;
}

/**
 * Close a decoded frame or bitmap a texture showed. The cache's own still
 * frame, an `<img>` or a canvas, has nothing to close.
 *
 * @param {unknown} image
 * @returns {void}
 */
export function closeImage(image) {
  if (image && typeof (/** @type {{ close?: unknown }} */ (image).close) === "function") {
    /** @type {{ close(): void }} */ (image).close();
  }
}

/**
 * A box's watch on the animation it shows: the box's renderer ticks it while
 * any box of that renderer sees it. The box says which animation it sees
 * with `set`, null while it sees none (hidden, culled, a still picture) and
 * when it goes.
 *
 * Held for the life of the box rather than built in the effect that decides,
 * so that the effect running again with the same answer (an `opacity`
 * transition re-runs it every frame) changes nothing and allocates nothing.
 */
export class AnimationWatch {
  /** @param {WeakKey} ctx */
  constructor(ctx) {
    this.ctx = ctx;
    /** @type {Watched | null} */
    this.animation = null;
    /** @type {object | null} The box's renderer, found once. */
    this.key = null;
  }

  /**
   * @param {Watched | null} animation
   * @returns {void}
   */
  set(animation) {
    if (animation === this.animation) {
      return;
    }
    if (this.animation && this.key) {
      this.animation.removeViewer(this.key);
    }
    this.animation = animation;
    if (!animation) {
      return;
    }
    if (!this.key) {
      this.key = NO_RENDERER;
      try {
        this.key = RendererContext.get(this.ctx);
      } catch {
        // Not in a renderer: the page's frames tick it.
      }
    }
    animation.addViewer(this.key, createFrameRequester(this.ctx));
  }
}
