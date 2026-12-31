import * as THREE from "three";
import { addDependency, Derived, fromEvent, onCleanup } from "justdom-signal";
import { getComputedStyleCached } from "justdom-mirror";
import { closeImage, showFrame, Watched } from "./animatedImage.js";
import { contentImageEqual, getContentBox, placeContentImage } from "./image.js";

/**
 * @import VisualProperties from '../VisualProperties.js';
 * @import {ContentImage} from './image.js';
 * @import {Size} from '../objectFit.js';
 */

/**
 * A `<video>` in a panel: its box is drawn as an `<img>`'s is, and its
 * picture is the frame the element shows, uploaded into a texture of its
 * own.
 *
 * The rules, before any case:
 *
 * - **The page plays it.** Play, pause, seek, loop and the rate are the
 *   element's, set by the page; the panel has no controls of its own and
 *   draws whatever frame the element has. A ray's click reaches the element
 *   like any other click, so a page that plays on click works.
 * - **`autoplay` is followed.** A panel's elements live off screen, and
 *   Chrome pauses a muted `autoplay` video that is out of view, so the page
 *   copy would never start. When a box shows a video that has `autoplay`,
 *   is paused and has never played (`played` is empty), the panel calls
 *   `play()`; a page that pauses it after it played is not overruled, in
 *   this box or one built for the element later. A page that pauses it
 *   before it ever played cannot be told from a video waiting to start,
 *   and is overruled once per box.
 * - **One upload per new frame, while a box shows it.** A box shows it while
 *   it is mounted with a quad, not `visibility: hidden` and not culled, as
 *   an animated picture (`AnimationWatch`). While one does, the element's
 *   `requestVideoFrameCallback` says when a new frame is ready, and the
 *   next tick of the renderer takes it as a `VideoFrame` and uploads it,
 *   then asks for the following one; with no ticks, nothing is asked. A paused video
 *   uploads nothing; a seek while paused uploads the one frame it lands on.
 *   Where the element has no `requestVideoFrameCallback`, a tick uploads
 *   when `currentTime` has moved, as three's `VideoTexture` does.
 * - **Nothing while unseen.** When the last box stops showing it, the frame
 *   callback is cancelled and nothing uploads, though the page goes on
 *   playing. Shown again, the frame the element has now is uploaded at once.
 * - **Its own texture.** Unlike a picture's, a video's texture is not shared
 *   by URL, since two elements with one `src` play apart. It is built when
 *   the box first shows a frame and disposed when the box goes. It has no
 *   mipmaps, which would cost a pass per frame (`videoTexture`).
 * - **Uploaded at its own size.** The animated pictures' pixel cap does not
 *   apply: a 1080p video uploads about 8 MB a frame.
 * - **A video WebGL may not read draws nothing.** A cross-origin video
 *   without `crossorigin` and CORS headers plays on the page, but its
 *   frames cannot be taken: the box stays empty, and the video is named
 *   once on the console. So does a browser without `VideoFrame`.
 *
 * Not followed: sound in a session is the page's (it plays through the
 * page), the browser's own controls are not drawn, nor are captions, and
 * the `poster` is not drawn: until a frame has loaded the box is empty.
 */

/**
 * Whether this element is a `<video>`. A tag never changes, so callers may
 * read this once.
 *
 * @param {HTMLElement} element
 * @returns {boolean}
 */
export function isVideoElement(element) {
  return element.tagName.toLowerCase() === "video";
}

/** `HTMLMediaElement.HAVE_CURRENT_DATA`, where jsdom has no constant. */
const HAVE_CURRENT_DATA = 2;

/**
 * A video's frames going into its texture. See the rules at the top of this
 * file.
 */
export class VideoFrames extends Watched {
  /**
   * @param {HTMLVideoElement} video
   * @param {THREE.Texture} texture
   * @param {(video: HTMLVideoElement) => VideoFrame} [grab] Takes the frame
   *   the element shows.
   */
  constructor(video, texture, grab = grabFrame) {
    super();
    this.video = video;
    this.texture = texture;
    this.grab = grab;
    /** Whether a frame has come that the texture has not uploaded. */
    this.fresh = true;
    /** The pending frame callback, or 0. */
    this.callback = 0;
    /** `currentTime` at the last upload, without a frame callback. */
    this.lastTime = -1;
    /** Whether this box has answered `autoplay`. */
    this.autoplayed = false;
    /** Whether its frames cannot be taken, so nothing is tried again. */
    this.blocked = false;
    /** The frame callback, bound once. The next tick asks again. */
    this.onFrame = () => {
      this.fresh = true;
      this.callback = 0;
    };
  }

  /**
   * Seen, it listens for frames and uploads the one the element has;
   * unseen, it stops listening.
   *
   * @param {boolean} watching
   * @returns {void}
   */
  watched(watching) {
    const video = this.video;
    if (!watching) {
      if (this.callback) {
        video.cancelVideoFrameCallback(this.callback);
      }
      this.callback = 0;
      return;
    }
    this.fresh = true;
    this.lastTime = -1;
    this.#listen();
    if (!this.autoplayed) {
      this.autoplayed = true;
      if (video.autoplay && video.paused && !video.ended && video.played.length === 0) {
        // A rejection is the browser's policy (a video with sound and no
        // gesture yet); the page sees the same one it would on screen.
        video.play()?.catch(() => {});
      }
    }
  }

  /**
   * Upload the frame the element has, if it is new, and ask for the next.
   *
   * @param {number} _time
   * @returns {void}
   */
  tick(_time) {
    const video = this.video;
    if (this.blocked) {
      return;
    }
    this.#listen();
    if (video.readyState < HAVE_CURRENT_DATA) {
      return;
    }
    if (typeof video.requestVideoFrameCallback !== "function") {
      if (video.currentTime !== this.lastTime) {
        this.lastTime = video.currentTime;
        this.fresh = true;
      }
    }
    if (!this.fresh) {
      return;
    }
    this.fresh = false;
    let frame;
    try {
      frame = this.grab(video);
    } catch (error) {
      this.blocked = true;
      const hint =
        error instanceof Error && error.name === "SecurityError"
          ? " (a cross-origin video needs `crossorigin` and CORS headers)"
          : "";
      console.warn(
        `freedom: a panel cannot draw the frames of ${video.currentSrc || "a video"}${hint},` +
          " so its box stays empty:",
        error,
      );
      return;
    }
    showFrame(this.texture, frame);
  }

  /** Ask for the next frame callback, unless one is pending. */
  #listen() {
    if (this.callback === 0 && typeof this.video.requestVideoFrameCallback === "function") {
      this.callback = this.video.requestVideoFrameCallback(this.onFrame);
    }
  }

  /** The box went: stop listening and free the texture and its frame. */
  dispose() {
    this.stopWatching();
    this.watched(false);
    closeImage(this.texture.image);
    this.texture.dispose();
  }
}

/**
 * The frame a video shows, as a `VideoFrame`.
 *
 * A `VideoFrame` rather than the element. Three sizes a plain texture of
 * a `<video>` by its `width` and `height` attributes, often 0 by 0, so the
 * element uploads only as a `VideoTexture`, and that three stores as plain
 * `RGBA8` and leaves the sRGB decode to its own materials' shaders. The
 * panel's rect shader does not run that step, so the colours would be
 * encoded twice and come out too light. A `VideoFrame` uploads as any
 * picture does, into sRGB storage the GPU decodes, at its display size.
 *
 * @param {HTMLVideoElement} video
 * @returns {VideoFrame}
 */
function grabFrame(video) {
  if (typeof VideoFrame !== "function") {
    throw new Error("this browser has no VideoFrame");
  }
  return new VideoFrame(video);
}

/**
 * The texture a video's frames go into: sRGB and clamped, as a picture's
 * is, and without mipmaps, which would cost a pass per frame. Empty until
 * the first frame is shown.
 *
 * Turning mipmaps on would also draw the video black: three counts their
 * levels from `image.width`, which the bare `VideoFrame` of `grabFrame` does
 * not have. `withSize` in `animatedImage.js` gives it to a picture's frames.
 *
 * @returns {THREE.Texture}
 */
function videoTexture() {
  const texture = new THREE.Texture();
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  return texture;
}

/**
 * The size of the frames a video shows, once it knows: null until its
 * metadata has loaded, and after its source is emptied.
 *
 * @param {HTMLVideoElement} video
 * @returns {Size | null}
 */
function videoSize(video) {
  addDependency(fromEvent(video, "loadedmetadata"));
  addDependency(fromEvent(video, "resize"));
  addDependency(fromEvent(video, "emptied"));
  return video.videoWidth > 0 && video.videoHeight > 0
    ? { width: video.videoWidth, height: video.videoHeight }
    : null;
}

/**
 * @param {Size | null} a
 * @param {Size | null} b
 * @returns {boolean}
 */
function sizeEqual(a, b) {
  return a === b || (a !== null && b !== null && a.width === b.width && a.height === b.height);
}

/**
 * The picture a `<video>` paints in its box, as a signal: null until the
 * video knows its size, then its frames, fitted by `object-fit` and
 * `object-position` as an `<img>`'s picture is (`contentImage`).
 *
 * The same split as `contentImage`: the frames and their texture belong to
 * the box for as long as anything reads this, and are disposed when it goes
 * cold, while the placement re-runs as often as the layout or the style
 * moves.
 *
 * @param {HTMLElement} element
 * @param {VisualProperties} properties
 * @returns {Derived<ContentImage | null>}
 */
export function videoImage(element, properties) {
  const video = /** @type {HTMLVideoElement} */ (element);
  const size = new Derived(() => videoSize(video), { isEqual: sizeEqual });
  const frames = new Derived(() => {
    const owned = new VideoFrames(video, videoTexture());
    onCleanup(() => owned.dispose());
    return owned;
  });
  return new Derived(
    () => {
      const natural = size.get();
      if (!natural) {
        return null;
      }
      const playing = frames.get();
      const style = getComputedStyleCached(element);
      return placeContentImage(
        getContentBox(element, properties),
        style.objectFit || "contain",
        style.objectPosition || "50% 50%",
        natural,
        playing.texture,
        properties.opacity,
        playing,
      );
    },
    { isEqual: contentImageEqual },
  );
}
