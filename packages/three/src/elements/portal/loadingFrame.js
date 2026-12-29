import * as THREE from "three";
import { createRectMaterial, rectGeometry } from "../paint/sdfRect.js";
import { bendMesh, stripGeometry } from "../curve.js";
import { placeAndScale } from "../place.js";
import {
  ownBorderWidth,
  readColor,
  readLength,
  readShare,
  resolveCorners,
  resolveField,
  writeColor,
} from "./surfaceStyle.js";

/**
 * @import {CornerRadii} from '../VisualProperties.js';
 * @import {RGBA} from '../css/cssColor.js';
 * @import {Curve} from '../curve.js';
 * @import {SurfaceField, SurfaceSource} from './surfaceStyle.js';
 */

/**
 * What a loading frame is told by the panel's options. How it looks can come
 * from the page's stylesheet as well: each field says where it is taken from
 * when the option leaves it out, on the panel's surface, which is the element
 * marked `data-xr-surface` or else the panel's root (see `surfaceStyle.js`).
 * The page is read once, as the frame is shown.
 *
 * @typedef {object} LoadingFrameOptions
 * @property {string} [color] The border and the dots, as a CSS colour, whose
 *   alpha counts. Else `--xr-loader-color`; else black. Never the surface's
 *   own border colour.
 * @property {string} [fill] What the frame is filled with, on the same
 *   terms: else `--xr-loader-fill`; else white. Mostly see-through, by
 *   `fillOpacity`, which its alpha multiplies. Never the surface's own
 *   background, which would read as an empty panel.
 * @property {number} [fillOpacity] How opaque the fill is, 0 to 1. Else
 *   `--xr-loader-fill-opacity`; else 0.2, enough to say "a panel goes here"
 *   without being a panel.
 * @property {number} [borderWidth] The border's width in the panel's px.
 *   Else `--xr-loader-border-width`; else the surface's
 *   `border-top-width`, 2 at the least; else 2.
 * @property {number | CornerRadii} [radius] The corners' radius in the
 *   panel's px: one for all four, or top left, top right, bottom right and
 *   bottom left. Else the surface's own `border-radius`, if the surface is
 *   marked or has one; else 12.
 * @property {number} [delay] How long a mount may take before the frame is
 *   shown at all, in milliseconds from the mount's start. A panel that
 *   settles within it appears the moment it is built, with no frame and no
 *   hold: a loader for a wait nobody would have noticed is the thing that
 *   gets noticed. 250 by default; 0 shows the frame on the first frame the
 *   mount does not finish in.
 * @property {number} [minimumTime] The least time the frame stays up once
 *   shown, in milliseconds. A mount that finishes sooner waits for it: a
 *   frame that flashed for three frames and was gone reads as a glitch,
 *   not as a panel arriving. 500 by default — long enough to read as
 *   deliberate, short enough that a mount which only just outran `delay`
 *   lands at about three quarters of a second; 0 lets the panel land the
 *   moment it is built. A frame that was never shown — the mount finished
 *   within `delay` — holds nothing.
 */

/** The properties to register before the first read of a page. */
export const LOADER_PROPERTIES = /** @type {const} */ ({
  "--xr-loader-color": "color",
  "--xr-loader-fill": "color",
  "--xr-loader-fill-opacity": "number",
  "--xr-loader-border-width": "length",
});

/** @type {SurfaceField<RGBA>} */
const COLOR = { property: "--xr-loader-color", parse: readColor, fallback: [0, 0, 0, 1] };

/** @type {SurfaceField<RGBA>} */
const FILL = { property: "--xr-loader-fill", parse: readColor, fallback: [1, 1, 1, 1] };

/** @type {SurfaceField<number>} */
const FILL_OPACITY = { property: "--xr-loader-fill-opacity", parse: readShare, fallback: 0.2 };

/** @type {SurfaceField<number>} */
const WIDTH = {
  property: "--xr-loader-border-width",
  parse: readLength,
  own: ownBorderWidth,
  fallback: 2,
};

/** How many dots the indicator has. */
const DOT_COUNT = 3;

/** A dot's diameter, in the panel's px. */
const DOT_SIZE = 6;

/** From one dot's centre to the next, in the panel's px. */
const DOT_SPACING = 14;

/** One breath of a dot, in milliseconds. */
const PERIOD = 1200;

/**
 * How long the dots take to fade in, in milliseconds. A mount usually takes
 * less than a second, and an indicator that arrived at full strength for a
 * mount that took four frames would be the most visible thing about it. The
 * frame itself does not fade: the point of it is to be there at once.
 */
const FADE_IN = 300;

/** The least and the most a dot is ever drawn at, once faded in. */
const DOT_ALPHA_MIN = 0.2;
const DOT_ALPHA_MAX = 0.85;

/**
 * Where the dots' wave is, at `elapsed` milliseconds, for the dot at `index`:
 * a slow sine, each dot a third of a cycle behind the one before it, so the
 * three breathe in turn rather than in step.
 *
 * @param {number} elapsed
 * @param {number} index
 * @returns {number} 0 to 1
 */
function wave(elapsed, index) {
  const phase = (2 * Math.PI * elapsed) / PERIOD - (index * 2 * Math.PI) / DOT_COUNT;
  return 0.5 + 0.5 * Math.sin(phase);
}

/**
 * What the player sees where a panel is going to be, while the panel is
 * still being built: a translucent rounded rectangle its surface's size, with
 * a border, and three dots in the middle that brighten in turn.
 *
 * Drawn with the same distance-field material as every box in the panel —
 * a frame is a box with a border and no content, and a dot is a box whose
 * radius is half its size — so it costs no program the scene did not
 * already have. The dots are the only thing here that moves, and they move
 * on a clock the caller feeds, which is what makes them testable.
 *
 * Nothing here is a ray target. A panel that is not there yet cannot be
 * pressed, and the portal registers its blocker only once it is.
 *
 * @param {LoadingFrameOptions} [options]
 * @param {Curve | null} [curve] How the panel is bent, and the frame with it.
 */
export function createLoadingFrame(
  { color, fill, fillOpacity, borderWidth, radius, delay = 250, minimumTime = 500 } = {},
  curve = null,
) {
  const quad = curve ? stripGeometry : rectGeometry;
  const group = new THREE.Group();
  group.name = "loading-frame";
  // Everything under a portal's container keeps its own matrices; this
  // group never moves, so an identity composed once is its matrix for good.
  group.matrixAutoUpdate = false;
  // Not placed: built loose; the portal marks it when it attaches it.
  group.updateMatrix();

  const frameMaterial = createRectMaterial();
  const frame = new THREE.Mesh(quad, frameMaterial);
  bendMesh(frame, frameMaterial, curve);
  group.add(frame);

  /** @type {THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[]} */
  const dots = [];
  for (let index = 0; index < DOT_COUNT; index += 1) {
    const material = createRectMaterial();
    const { uSize, uRadii } = material.uniforms;
    uSize.value.set(DOT_SIZE, DOT_SIZE);
    uRadii.value.set(DOT_SIZE / 2, DOT_SIZE / 2, DOT_SIZE / 2, DOT_SIZE / 2);
    const dot = new THREE.Mesh(quad, material);
    bendMesh(dot, material, curve);
    // After the frame, whose fill it composites over.
    dot.renderOrder = 1;
    dots.push(dot);
    group.add(dot);
  }

  /** @param {SurfaceSource} source */
  const restyle = (source) => {
    const { uRadii, uBorder, uFillColor, uBorderColor } = frameMaterial.uniforms;
    uRadii.value.fromArray(resolveCorners(radius, source));
    uBorder.value.setScalar(resolveField(WIDTH, borderWidth, source));
    writeColor(uFillColor.value, resolveField(FILL, readColor(fill, source.style), source));
    uFillColor.value.w *= resolveField(FILL_OPACITY, fillOpacity, source);
    const line = resolveField(COLOR, readColor(color, source.style), source);
    writeColor(uBorderColor.value, line);
    dotAlpha = line[3];
    for (const dot of dots) {
      const dotColor = dot.material.uniforms.uFillColor.value;
      writeColor(dotColor, line);
      // Faded out until the first tick says otherwise.
      dotColor.w = 0;
    }
  };

  let left = 0;
  let top = 0;
  let width = -1;
  let height = -1;
  /** How opaque the dots' colour is, which their breath multiplies. */
  let dotAlpha = 1;
  /**
   * When the frame was shown, on the caller's clock — and whether it has
   * been: a frame that was never shown holds nothing and draws nothing.
   *
   * @type {number | null}
   */
  let startedAt = null;
  /**
   * When the wait the frame may stand in for began — the mount's start, on
   * the caller's clock — and whether it has: `delay` counts from here.
   *
   * @type {number | null}
   */
  let waitingSince = null;

  return {
    /** The thing to put in the scene, in the panel's own frame of reference. */
    object: group,

    /**
     * Start the wait: the mount the frame may stand in for began at `now`,
     * and `delay` counts from it. Only the first call counts.
     *
     * @param {number} now milliseconds
     * @returns {void}
     */
    begin(now) {
      if (waitingSince === null) {
        waitingSince = now;
      }
    },

    /**
     * Whether the wait has gone on long enough to be worth showing: `delay`
     * has passed since `begin`. A wait that never began is not overdue.
     *
     * @param {number} now milliseconds
     * @returns {boolean}
     */
    isOverdue(now) {
      return waitingSince !== null && now - waitingSince >= delay;
    },

    /**
     * Start the frame's clock: it is in the scene from `now`, its dots fade
     * in from `now`, and its minimum time counts from `now`. The caller
     * puts `object` in the scene alongside; this only says when, and takes
     * its look from the page as it is then. Only the first call counts.
     *
     * @param {number} now milliseconds
     * @param {SurfaceSource} source
     * @returns {void}
     */
    show(now, source) {
      if (startedAt === null) {
        startedAt = now;
        restyle(source);
      }
    },

    /**
     * Whether `show` has been called.
     *
     * @returns {boolean}
     */
    isShown() {
      return startedAt !== null;
    },

    /**
     * Place the frame round a box and centre the dots in it. In the panel's
     * px, top-left origin, y down — the convention every box in a portal is
     * placed in. A no-op when nothing changed, so a tick can call it freely.
     *
     * @param {number} nextLeft
     * @param {number} nextTop
     * @param {number} nextWidth
     * @param {number} nextHeight
     * @returns {void}
     */
    layout(nextLeft, nextTop, nextWidth, nextHeight) {
      if (nextLeft === left && nextTop === top && nextWidth === width && nextHeight === height) {
        return;
      }
      left = nextLeft;
      top = nextTop;
      width = nextWidth;
      height = nextHeight;
      frameMaterial.uniforms.uSize.value.set(width, height);
      // A quad scaled to nothing has no surface to draw, and a zero scale is
      // not invertible; an empty panel is better described as very small —
      // the convention the blocker and every box follow.
      placeAndScale(frame, left, top, 0, Math.max(width, 1e-6), Math.max(height, 1e-6), 1);
      const firstDot = left + width / 2 - ((DOT_COUNT - 1) * DOT_SPACING) / 2 - DOT_SIZE / 2;
      const dotTop = top + height / 2 - DOT_SIZE / 2;
      dots.forEach((dot, index) => {
        // One px toward the viewer, which after the container's flip is
        // negative local z — the same side of the frame the panel's own
        // content will be on.
        placeAndScale(dot, firstDot + index * DOT_SPACING, dotTop, -1, DOT_SIZE, DOT_SIZE, 1);
      });
    },

    /**
     * Move the dots along. `now` is whatever clock the caller keeps; only
     * differences in it matter, and `show` is where the clock starts —
     * before that there is nothing to move.
     *
     * @param {number} now milliseconds
     * @returns {void}
     */
    tick(now) {
      if (startedAt === null) {
        return;
      }
      const elapsed = now - startedAt;
      const fade = Math.min(elapsed / FADE_IN, 1);
      dots.forEach((dot, index) => {
        const breath = DOT_ALPHA_MIN + (DOT_ALPHA_MAX - DOT_ALPHA_MIN) * wave(elapsed, index);
        dot.material.uniforms.uFillColor.value.w = fade * breath * dotAlpha;
      });
    },

    /**
     * Whether the panel may take the frame's place: the frame has been up
     * for its minimum time, or was never shown at all. A frame nobody saw
     * has nothing to hold the panel for — which is what lets a mount that
     * finished in its first frame land in that frame.
     *
     * @param {number} now milliseconds
     * @returns {boolean}
     */
    isDue(now) {
      if (startedAt === null || minimumTime <= 0) {
        return true;
      }
      return now - startedAt >= minimumTime;
    },

    /**
     * Take the frame out of the scene and let go of what it drew with. The
     * geometry is the one every box shares and is not this frame's to
     * dispose.
     *
     * @returns {void}
     */
    dispose() {
      group.removeFromParent();
      frameMaterial.dispose();
      for (const dot of dots) {
        dot.material.dispose();
      }
    },
  };
}
