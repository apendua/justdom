import * as THREE from "three";
import { addDependency, Derived, fromEvent, onCleanup } from "justdom-signal";
import { getComputedStyleCached } from "../mirror/styleReads.js";
import { Watched } from "./animatedImage.js";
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
 *   copy would never start. The first time a box shows a video that has
 *   `autoplay`, is paused and has not played, the panel calls `play()`
 *   once; a page that pauses it later is not overruled.
 * - **One upload per new frame, while a box shows it.** A box shows it while
 *   it is mounted with a quad, not `visibility: hidden` and not culled, as
 *   an animated picture (`AnimationWatch`). While one does, the element's
 *   `requestVideoFrameCallback` says when a new frame is ready, and the
 *   texture uploads it at the next tick of the renderer. A paused video
 *   uploads nothing; a seek while paused uploads the one frame it lands on.
 *   Where the element has no `requestVideoFrameCallback`, a tick uploads
 *   when `currentTime` has moved, as three's `VideoTexture` does.
 * - **Nothing while unseen.** When the last box stops showing it, the frame
 *   callback is cancelled and nothing uploads, though the page goes on
 *   playing. Shown again, the frame the element has now is uploaded at once.
 * - **Its own texture.** Unlike a picture's, a video's texture is not shared
 *   by URL, since two elements with one `src` play apart. It is built when
 *   the box first shows a frame and disposed when the box goes. It has no
 *   mipmaps, which would cost a pass per frame (`PanelVideoTexture`).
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
   */
  constructor(video, texture) {
    super();
    this.video = video;
    this.texture = texture;
    /** Whether a frame has come that the texture has not uploaded. */
    this.fresh = true;
    /** The pending frame callback, or 0. */
    this.callback = 0;
    /** `currentTime` at the last upload, without a frame callback. */
    this.lastTime = -1;
    /** Whether `autoplay` has been answered. */
    this.autoplayed = false;
    /** The frame callback, bound once. */
    this.onFrame = () => {
      this.fresh = true;
      this.callback = this.video.requestVideoFrameCallback(this.onFrame);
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
    const callbacks = typeof video.requestVideoFrameCallback === "function";
    if (!watching) {
      if (callbacks && this.callback) {
        video.cancelVideoFrameCallback(this.callback);
      }
      this.callback = 0;
      return;
    }
    this.fresh = true;
    this.lastTime = -1;
    if (callbacks) {
      this.callback = video.requestVideoFrameCallback(this.onFrame);
    }
    if (!this.autoplayed) {
      this.autoplayed = true;
      if (video.autoplay && video.paused && !video.ended && video.currentTime === 0) {
        // A rejection is the browser's policy (a video with sound and no
        // gesture yet); the page sees the same one it would on screen.
        video.play()?.catch(() => {});
      }
    }
  }

  /**
   * Upload the frame the element has, if it is new.
   *
   * @param {number} _time
   * @returns {void}
   */
  tick(_time) {
    const video = this.video;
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
    this.texture.needsUpdate = true;
  }

  /** The box went: stop listening and free the texture. */
  dispose() {
    this.stopWatching();
    this.watched(false);
    this.texture.dispose();
  }
}

/**
 * The texture a video's frames go into, uploaded only when `VideoFrames`
 * says so.
 *
 * A `VideoTexture`, because three sizes any other texture's storage by the
 * element's `width` and `height` attributes, which a video usually does not
 * have, and allocates nothing for 0 by 0; a `VideoTexture` is uploaded with
 * `texImage2D`, at the frame's own size. But a `VideoTexture` uploads on its
 * own: from its constructor it asks for every frame the video presents, and
 * where the video cannot say, three calls its `update` every frame to
 * upload. Both would upload a video nobody sees, so the first request is
 * taken back and `update` does nothing.
 */
class PanelVideoTexture extends THREE.VideoTexture {
  /** @param {HTMLVideoElement} video */
  constructor(video) {
    super(video);
    const own = /** @type {{ _requestVideoFrameCallbackId: number }} */ (
      /** @type {unknown} */ (this)
    );
    if (own._requestVideoFrameCallbackId) {
      video.cancelVideoFrameCallback(own._requestVideoFrameCallbackId);
      own._requestVideoFrameCallbackId = 0;
    }
    // sRGB, as a picture's is, and clamped; a `VideoTexture` is already
    // linear and without mipmaps, which would cost a pass per frame.
    this.colorSpace = THREE.SRGBColorSpace;
    this.wrapS = THREE.ClampToEdgeWrapping;
    this.wrapT = THREE.ClampToEdgeWrapping;
  }

  update() {}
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
    const owned = new VideoFrames(video, new PanelVideoTexture(video));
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
