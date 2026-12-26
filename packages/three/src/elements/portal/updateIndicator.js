import * as THREE from "three";
import { rectGeometry, SDF_GLSL } from "../paint/sdfRect.js";
import { markMoved } from "../place.js";
import {
  ownBorderWidth,
  readColor,
  readLength,
  resolveCorners,
  resolveField,
  writeColor,
} from "./surfaceStyle.js";

/**
 * @import {CornerRadii} from '../VisualProperties.js';
 * @import {RGBA} from '../css/cssColor.js';
 * @import {SurfaceField, SurfaceSource} from './surfaceStyle.js';
 */

/**
 * @typedef {"border" | "comet" | "bar" | "glow" | "press"} UpdateIndicatorLook
 *
 * What an update indicator is told by the panel's options. A look's fields
 * can come from the page's stylesheet as well: each says where it is taken
 * from when the option leaves it out, on the panel's surface, which is the
 * element marked `data-xr-surface` or else the panel's root (see
 * `surfaceStyle.js`). The page is read once each time the indicator comes
 * up, never a frame.
 *
 * @typedef {object} UpdateIndicatorOptions
 * @property {UpdateIndicatorLook} [look] How the panel says it is reading an
 *   update. `border` fills the panel's border clockwise from its top-left
 *   corner, at an even speed over the time the update looks to need; `comet`
 *   runs a light round the border, one lap a second, and shows no progress;
 *   `bar` fills a thin bar along the top edge; `glow` pulses the border and a
 *   glow round it, with no progress; `press` fills a small ring under the
 *   control the last press landed on, or falls back to `border` when the press
 *   landed outside the surface. Else `--xr-update-look`, which also takes
 *   `none`, for no indicator, and not `press`; else `border`.
 * @property {string} [color] A CSS colour. Its alpha multiplies the
 *   indicator's. Else `--xr-update-color`; else a light blue. Never the
 *   border's own colour, which is usually too quiet to be seen to fill.
 * @property {number} [width] The border's, the bar's and the ring's width,
 *   in the panel's px. Else `--xr-update-width`; else, for the looks that
 *   lie on the border (`border`, `comet`, `glow`), the surface's
 *   `border-top-width`, 2 at the least; else 4.
 * @property {number | CornerRadii} [radius] The corner radius the border and
 *   the glow follow, in the panel's px: one for all four, or top left, top
 *   right, bottom right and bottom left. Else the surface's own
 *   `border-radius`, if the surface is marked or has one; else 12.
 * @property {number} [delay] How long an update may take before the
 *   indicator comes up at all, in milliseconds from the first frame that
 *   ends with the update unfinished, no frame counting for more than 100.
 *   It comes up then only if the update looks to need as long again, going
 *   by how far it has got; one about to land is let land. 150 by default.
 * @property {number} [minimumTime] The least time the indicator stays up
 *   once it has come up, in milliseconds. An update that lands sooner lands
 *   all the same, and the indicator goes on over the new page until its time
 *   is up. The fill takes all of it to go round, so a quick update is seen to
 *   fill and not only to flash. 0 by default: the indicator goes once the
 *   update has landed and the fill has closed, which takes a quarter of a
 *   second.
 * @property {number} [dimAfter] How long into an update the old page starts
 *   to dim, in milliseconds, telling the player not to read what is still
 *   shown. The dim goes in the frame the update lands, so the new page
 *   arrives clean. Off by default.
 */

/** What the indicator draws with unless the options say otherwise. */
const DEFAULT_COLOR = /** @type {RGBA} */ ([0x5c / 255, 0xc8 / 255, 1, 1]);
const DEFAULT_WIDTH = 4;

/**
 * How far outside the panel the quad reaches, for the glow and for a ring
 * under a control at the panel's bottom edge, which reaches `RING_GAP` and
 * `RING_RADIUS` past it.
 */
const MARGIN = 36;

/** How long the indicator takes to come up and to go, in milliseconds. */
const FADE_IN = 150;
const FADE_OUT = 250;

/**
 * The most each of the `LANDING_FRAMES` after an update lands counts for, in
 * milliseconds. The commit can hold the thread for longer than a fade, and so
 * can the first drawing of the new page, which uploads its text and pictures.
 * Nothing is seen to move meanwhile: counted whole, either would use the
 * minimum time up on one still.
 */
const LANDING_STEP = 50;

/** The frame the commit held up, and the one its drawing did. */
const LANDING_FRAMES = 2;

/**
 * The most a frame counts for toward an update's `delay`, in milliseconds. A
 * frame held up by something else reads no more of the update than any other,
 * and counted whole it would make a small update look like a long one.
 */
const SLOWEST_FRAME = 100;

/**
 * How many times as long as the frame before it a frame may count for toward
 * the fill of a pending update. One that comes late then moves it little more
 * than any other, so the player sees it wait and go on, and not leap to where
 * it would have been. On a device where every frame is slow none is late.
 */
const LATE_FRAME = 2;

/** How long the fill takes to close once the update has landed, at the least. */
const CLOSE = 250;

/** How long an update is taken to need when nothing says, in milliseconds. */
const EXPECTED = 600;

/**
 * How full the indicator is when an update has taken as long as it looked to
 * need. Past it the fill slows down, and does not get all the way round.
 */
const FILL_WHEN_DUE = 0.8;

/** How long the old page takes to dim once `dimAfter` has passed. */
const DIM_IN = 300;

/** How far the old page dims at the most. */
const DIM_MAX = 0.55;

/** The ring's radius, and how far below the pressed control it sits. */
const RING_RADIUS = 16;
const RING_GAP = 16;

/** @type {Record<UpdateIndicatorLook, number>} */
const LOOKS = { border: 0, comet: 1, bar: 2, glow: 3, press: 4 };

/** The properties to register before the first read of a page. */
export const UPDATE_PROPERTIES = /** @type {const} */ ({
  "--xr-update-color": "color",
  "--xr-update-width": "length",
});

/**
 * The looks a stylesheet can name. Not `press`, whose ring needs the click
 * before the update, and so a listener bound with the panel.
 */
const CSS_LOOKS = /** @type {const} */ (["border", "comet", "bar", "glow", "none"]);

/** @type {SurfaceField<UpdateIndicatorLook | "none">} */
const LOOK = {
  property: "--xr-update-look",
  parse: (text) => CSS_LOOKS.find((look) => look === text.toLowerCase()) ?? null,
  fallback: "border",
};

/** @type {SurfaceField<RGBA>} */
const COLOR = { property: "--xr-update-color", parse: readColor, fallback: DEFAULT_COLOR };

/** @type {SurfaceField<number>} */
const WIDTH = { property: "--xr-update-width", parse: readLength, fallback: DEFAULT_WIDTH };

/** For the looks that lie on the border, and so are as wide as it is. */
const WIDTH_ON_BORDER = { ...WIDTH, own: ownBorderWidth };

/**
 * What the indicator is drawn with, by the order in `surfaceStyle.js`.
 *
 * @param {UpdateIndicatorOptions} options
 * @param {SurfaceSource} source
 */
export function resolveUpdateStyle({ look, color, width, radius }, source) {
  const drawn = resolveField(LOOK, look, source);
  const onBorder = drawn === "border" || drawn === "comet" || drawn === "glow";
  return {
    look: drawn,
    color: resolveField(COLOR, readColor(color, source.style), source),
    width: resolveField(onBorder ? WIDTH_ON_BORDER : WIDTH, width, source),
    radii: resolveCorners(radius, source),
  };
}

// The fragment works in the panel's px, top-left origin, y down. `t` is
// where a point on the border lies along it, 0 to 1, clockwise from where
// the left edge meets the top-left corner's arc, measured as arc length so that a fill moves
// at one speed round corners and edges alike.
const VERTEX = /* glsl */ `
varying vec2 vPx;
uniform vec2 uSize;
uniform float uMargin;
void main() {
  vPx = position.xy * (uSize + 2.0 * uMargin) - uMargin;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
varying vec2 vPx;
uniform vec2 uSize;
uniform vec4 uRadii;
uniform float uWidth;
uniform vec4 uColor;
uniform float uProgress;
uniform float uTime;
uniform int uLook;
uniform float uAlpha;
uniform float uDim;
uniform vec3 uPress;

const float PI = 3.14159265;

${SDF_GLSL}

float along(vec2 q, vec2 hs) {
  vec4 r = vec4(
    cornerRadius(vec2(-1.0, -1.0), hs, uRadii),
    cornerRadius(vec2(1.0, -1.0), hs, uRadii),
    cornerRadius(vec2(1.0, 1.0), hs, uRadii),
    cornerRadius(vec2(-1.0, 1.0), hs, uRadii)
  );
  vec4 arc = 0.5 * PI * r;
  float top = 2.0 * hs.x - r.x - r.y;
  float right = 2.0 * hs.y - r.y - r.z;
  float bottom = 2.0 * hs.x - r.z - r.w;
  float left = 2.0 * hs.y - r.w - r.x;
  float atTop = arc.x;
  float atTopRight = atTop + top;
  float atRight = atTopRight + arc.y;
  float atBottomRight = atRight + right;
  float atBottom = atBottomRight + arc.z;
  float atBottomLeft = atBottom + bottom;
  float atLeft = atBottomLeft + arc.w;
  float total = atLeft + left;
  vec2 d = abs(q) - hs + cornerRadius(q, hs, uRadii);
  float s;
  if (d.x > 0.0 && d.y > 0.0) {
    float turn = atan(d.y, d.x) / (0.5 * PI);
    s = q.x < 0.0
      ? (q.y < 0.0 ? turn * arc.x : atBottomLeft + (1.0 - turn) * arc.w)
      : (q.y < 0.0 ? atTopRight + (1.0 - turn) * arc.y : atBottomRight + turn * arc.z);
  } else {
    float toTop = q.y + hs.y;
    float toRight = hs.x - q.x;
    float toBottom = hs.y - q.y;
    float toLeft = q.x + hs.x;
    float m = min(min(toTop, toRight), min(toBottom, toLeft));
    if (m == toTop) s = atTop + clamp(toLeft - r.x, 0.0, top);
    else if (m == toRight) s = atRight + clamp(toTop - r.y, 0.0, right);
    else if (m == toBottom) s = atBottom + clamp(toRight - r.z, 0.0, bottom);
    else s = atLeft + clamp(toBottom - r.w, 0.0, left);
  }
  return s / total;
}

float band(float d, float lo, float hi) {
  float w = max(fwidth(d), 1e-4);
  return smoothstep(lo - w, lo + w, d) * (1.0 - smoothstep(hi - w, hi + w, d));
}

void main() {
  vec2 hs = 0.5 * uSize;
  vec2 q = vPx - hs;
  float d = sdRoundedBox(q, hs, cornerRadius(q, hs, uRadii));
  float w = max(fwidth(d), 1e-4);
  float inside = 1.0 - smoothstep(-w, w, d);
  vec4 color = vec4(0.0);

  // The old page dims under whatever the look draws.
  color = vec4(vec3(0.02, 0.04, 0.09), uDim * inside);

  float stroke = band(d, -uWidth, 0.0);
  float ink = 0.0;
  int look = uLook;
  if (look == 4 && uPress.z < 0.5) {
    look = 0;
  }
  if (look == 0) {
    float t = along(q, hs);
    ink = stroke * (t <= uProgress ? 1.0 : 0.18);
  } else if (look == 1) {
    float t = along(q, hs);
    float head = fract(uTime / 1000.0);
    float k = fract(head - t);
    float tail = k < 0.14 ? pow(1.0 - k / 0.14, 2.0) : 0.0;
    ink = stroke * max(tail, 0.14);
  } else if (look == 2) {
    float x = vPx.x / uSize.x;
    // Smoothed at the bottom as the panel's edge is at the top: a panel is
    // seldom square to the eye, and a hard edge crosses it in steps.
    float below = max(fwidth(vPx.y), 1e-4);
    float strip = inside * (1.0 - smoothstep(uWidth - below, uWidth + below, vPx.y));
    float edge = max(fwidth(vPx.x / uSize.x), 1e-4);
    float filled = 1.0 - smoothstep(uProgress - edge, uProgress + edge, x);
    ink = strip * mix(0.15, 1.0, filled);
  } else if (look == 3) {
    float pulse = 0.5 + 0.5 * sin(2.0 * PI * uTime / 1100.0);
    float glow = d > 0.0 ? exp(-d / 9.0) * 0.6 * pulse : 0.0;
    ink = max(stroke * (0.45 + 0.55 * pulse), glow);
  } else {
    vec2 c = uPress.xy;
    float dc = length(vPx - c);
    float disc = 1.0 - smoothstep(RING_OUTER - w, RING_OUTER + w, dc);
    float ring = band(dc, RING_OUTER - uWidth, RING_OUTER);
    vec2 v = vPx - c;
    float a = atan(v.x, -v.y) / (2.0 * PI);
    a = a < 0.0 ? a + 1.0 : a;
    float filled = a <= uProgress ? 1.0 : 0.25;
    color = mix(color, vec4(0.02, 0.06, 0.11, 0.85 * uColor.a), disc);
    ink = ring * filled;
  }
  ink *= uColor.a;
  color.rgb = mix(color.rgb, uColor.rgb, ink);
  color.a = max(color.a, ink);
  color.a *= uAlpha;
  if (color.a <= 0.001) {
    discard;
  }
  gl_FragColor = color;
  #include <colorspace_fragment>
}
`.replace(/RING_OUTER/g, `${RING_RADIUS.toFixed(1)}`);

/**
 * What a panel draws over itself while it reads an update it has yet to
 * show: one quad, its surface's size and a margin, and a shader that draws
 * the chosen look from a progress figure and a clock. Drawn by the portal,
 * outside the panel's channel, so it moves while the update waits for its
 * commit, and nothing in the page changes for it.
 *
 * The caller says when an update begins and ends and how far it has got;
 * this keeps the delay, the fades and the dimming, and says when it is
 * done drawing so the caller can stop asking for frames.
 *
 * @param {UpdateIndicatorOptions} options
 * @param {() => SurfaceSource} readSurface Asked once each time the
 *   indicator comes up from nothing, for the page it takes its look from.
 */
export function createUpdateIndicator(options, readSurface) {
  const { delay = 150, minimumTime = 0, dimAfter = Infinity } = options;
  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    // The container flips y and z, which turns the unit quad's winding
    // round: the front face would be culled.
    side: THREE.DoubleSide,
    uniforms: {
      uSize: { value: new THREE.Vector2(1, 1) },
      uMargin: { value: MARGIN },
      uRadii: { value: new THREE.Vector4() },
      uWidth: { value: DEFAULT_WIDTH },
      uColor: { value: new THREE.Vector4() },
      uProgress: { value: 0 },
      uTime: { value: 0 },
      uLook: { value: 0 },
      uAlpha: { value: 0 },
      uDim: { value: 0 },
      uPress: { value: new THREE.Vector3(0, 0, 0) },
    },
  });
  const mesh = new THREE.Mesh(rectGeometry, material);
  mesh.name = "update-indicator";
  mesh.matrixAutoUpdate = false;
  mesh.frustumCulled = false;
  // After everything the panel draws: it is drawn over the panel.
  mesh.renderOrder = 1e9;
  mesh.visible = false;
  const u = material.uniforms;

  let boxWidth = -1;
  let boxHeight = -1;
  /** From the box's own px to the panel's, and the quad's place in the box. */
  const place = new THREE.Matrix4();
  const quad = new THREE.Matrix4();
  const toBox = new THREE.Matrix4();
  const ring = new THREE.Vector3();
  /**
   * The rules, frame by frame. An update is pending from `begin` to `end`. It
   * is worth showing in the first frame that finds it has been pending for
   * `delay` and will be for as long again, at the rate it has gone so far.
   * Until a frame finds so it is asked of every frame, and once one has it is
   * not asked again. Both times are of frames that count for `SLOWEST_FRAME` at
   * the most. An update is shown from the frame that finds it worth showing.
   * The indicator is wanted while an update being shown is pending, and for
   * `minimumTime` from when it was first shown even if it lands meanwhile.
   * While it is wanted its alpha rises over `FADE_IN`, and while it is not, it
   * falls over `FADE_OUT`, from wherever it stands. The first `LANDING_FRAMES`
   * after a landing count for `LANDING_STEP` each at the most.
   *
   * An update that begins while the indicator is still up takes it over at once
   * if it looks long enough to be shown by itself, which takes `delay` twice:
   * the fill starts again and the minimum time with it. How long it needs is
   * judged as it begins, by how far the ticks it has had got it: what is left
   * takes ticks at the same rate, each as long as the shortest frame of the
   * last update shown. The shortest, since the frame that first draws the
   * indicator often stalls. One tick is little to go by, so once it has been
   * pending for `delay` the speed of the fill is set again, by the rate it has
   * gone at.
   *
   * A smaller one leaves the indicator to finish, with no minimum time of its
   * own, so a run of small changes does not keep it up. While it is pending the
   * indicator does not fade below where it stands. Should it prove long after
   * all, it is shown by what is up already, with its own press rung. The fill
   * goes on from where it is, or from `FILL_WHEN_DUE` if it had got further, so
   * that there is a gap to close. So one press never shows an indicator going
   * and then another starting.
   *
   * What is drawn is the press and the fill of the last update shown. The fill
   * says that the panel is at work and not how much of the work is done, which
   * comes in fits and starts. It starts empty and moves by the clock, at the
   * speed that takes it to `FILL_WHEN_DUE` in the time the update looked to
   * need when it was found worth showing, or in `minimumTime` or `CLOSE` if
   * those are longer. That is asked once. Until it is known, as for an update
   * that took the indicator over, the time is `minimumTime`, or `EXPECTED`
   * without one, and once it is the fill goes on from where it is at the new
   * speed. Past `FILL_WHEN_DUE` the speed falls with the square of what is
   * left, so an update that takes three times as long still finds a gap of more
   * than 2% of the way round, closing. No frame counts for more than
   * `LATE_FRAME` times the one before it. Once the update has landed the fill
   * closes at an even speed over what is left of `minimumTime`, `CLOSE` at the
   * least, and the indicator stays wanted until it has. The old page is dimmed
   * only while an update being shown is pending, so the new page arrives clean.
   *
   * The quad is in the draw, with nothing to see, from the first frame of an
   * update on, worth showing or not. The first draw of a material after a
   * while without one can hold a frame up as the driver gets it ready, and
   * then it does so before anything moves.
   *
   * The look is latched in the first frame the indicator is wanted with
   * nothing drawn, and kept until it has faded to nothing, so it does not
   * change in the middle of a fade. A look of `none` draws nothing and asks
   * for no more frames, and the next update to begin reads the look again.
   */
  /** When the pending update began, or null while none is. */
  let begunAt = /** @type {number | null} */ (null);
  /**
   * How far the pending update has got, and had when it began, which is
   * what the tick that found it unfinished had read.
   */
  let read = 0;
  let readAtBegin = 0;
  /** How long it has been pending, and the frame that was counted to. */
  let elapsed = 0;
  let countedTo = 0;
  /** Where the pending update's press landed, if one started it. */
  let press = /** @type {{ x: number, y: number } | null} */ (null);
  /** How much of the indicator is drawn, 0 to 1, and when that was. */
  let alpha = 0;
  let tickedAt = /** @type {number | null} */ (null);
  /** When the indicator last came up from nothing, for the moving looks. */
  let upSince = 0;
  /** Whether the look is latched, and whether it is `none`. */
  let latched = false;
  let off = false;
  /** Where the press being rung landed, in the panel's px. */
  let rung = /** @type {{ x: number, y: number } | null} */ (null);
  /** Whether the pending update is being shown. */
  let raised = false;
  /** Whether how long it needs has been asked, once pending for `delay`. */
  let asked = false;
  /** Its shortest frame, and that of the last one shown and asked so. */
  let shortest = Infinity;
  let pendingFrame = 0;
  /** How much of the minimum time is left, for the last update shown. */
  let holdLeft = 0;
  /** How many of the frames after the last landing are still to come. */
  let landingFrames = 0;
  /** How long the last frame took. */
  let frameBefore = 0;
  /** How full the indicator is, 0 to 1. */
  let fill = 0;
  /** How long the update shown is taken to need, from when it is. */
  let expected = EXPECTED;
  /** How long the fill has left to close in, once the update has landed. */
  let closeLeft = 0;

  /**
   * How long the pending update looks to need yet, at the rate it has gone so
   * far. Nothing gained is no rate to go by, and no sign of an end either.
   */
  function timeLeft() {
    const gained = read - readAtBegin;
    return gained > 0 ? (elapsed * (1 - read)) / gained : Infinity;
  }

  /**
   * Set how long the update shown is taken to need.
   *
   * @param {number} time `Infinity` for one there is no telling of.
   */
  function expect(time) {
    const known = time === Infinity ? minimumTime || EXPECTED : time;
    expected = Math.max(known, minimumTime, CLOSE);
  }

  /**
   * The pending update is shown: what is drawn is its own from here, for
   * `minimumTime` at the least.
   *
   * @param {number} now
   */
  function raise(now) {
    raised = true;
    holdLeft = minimumTime;
    closeLeft = 0;
    fill = 0;
    expect(Infinity);
    if (alpha === 0) {
      upSince = now;
    }
    ringPress();
  }

  /** The ring is round the press of the pending update from here. */
  function ringPress() {
    rung = press;
    placeRing();
  }

  /**
   * Put the ring under the press in the box's own px. A press that landed
   * where the quad does not reach has none, as an update with no press.
   */
  function placeRing() {
    if (rung) {
      ring.set(rung.x, rung.y, 0).applyMatrix4(toBox.copy(place).invert());
    }
    const reached =
      rung !== null &&
      ring.x >= -MARGIN &&
      ring.x <= boxWidth + MARGIN &&
      ring.y >= -MARGIN &&
      ring.y <= boxHeight + MARGIN;
    u.uPress.value.set(ring.x, ring.y + RING_GAP, reached ? 1 : 0);
  }

  function latch() {
    latched = true;
    const { look, color, width, radii } = resolveUpdateStyle(options, readSurface());
    off = look === "none";
    if (look !== "none") {
      u.uLook.value = LOOKS[look];
    }
    writeColor(u.uColor.value, color);
    u.uWidth.value = width;
    u.uRadii.value.fromArray(radii);
  }

  return {
    /** The thing to put in the scene, in the panel's own frame of reference. */
    object: mesh,

    /**
     * Lay the quad over a box of the given size, top-left origin, y down,
     * which `matrix` takes into the panel's px. A no-op when nothing changed.
     *
     * @param {number} width
     * @param {number} height
     * @param {THREE.Matrix4} matrix
     */
    layout(width, height, matrix) {
      if (width === boxWidth && height === boxHeight && place.equals(matrix)) {
        return;
      }
      boxWidth = width;
      boxHeight = height;
      place.copy(matrix);
      u.uSize.value.set(Math.max(width, 1), Math.max(height, 1));
      // Two px toward the viewer, which after the container's flip is
      // negative local z: in front of the panel's own boxes.
      quad
        .makeScale(Math.max(width + 2 * MARGIN, 1e-6), Math.max(height + 2 * MARGIN, 1e-6), 1)
        .setPosition(-MARGIN, -MARGIN, -2);
      mesh.matrix.multiplyMatrices(place, quad);
      markMoved(mesh);
      placeRing();
    },

    /**
     * An update began at `now`. `at` is where the press that started it
     * landed, in the panel's px, for a look that rings it, and `progress`
     * how far the `ticks` it has had got it, 0 to 1. It has had more than one
     * where the press came while the panel was at work on something else.
     *
     * @param {number} now
     * @param {{ x: number, y: number } | null} at
     * @param {number} progress
     * @param {number} ticks
     */
    begin(now, at, progress, ticks) {
      begunAt = now;
      raised = false;
      read = progress;
      readAtBegin = progress;
      elapsed = 0;
      asked = false;
      shortest = Infinity;
      countedTo = now;
      press = at;
      if (off) {
        off = false;
        latched = false;
      }
      if (alpha > 0) {
        const left = (pendingFrame * ticks * (1 - progress)) / progress;
        if (left >= 2 * delay) {
          raise(now);
          expect(left);
        }
      }
    },

    /** Whether an update is pending. */
    isPending() {
      return begunAt !== null;
    },

    /**
     * How far the pending update has got, 0 to 1, which says how long is
     * left.
     *
     * @param {number} progress
     */
    progress(progress) {
      read = Math.min(Math.max(progress, 0), 1);
    },

    /**
     * The pending update landed: the fill closes and the indicator fades
     * once it has, if the update raised it.
     */
    end() {
      if (begunAt !== null) {
        begunAt = null;
        landingFrames = LANDING_FRAMES;
        // With a look of `none` there is nothing to close.
        if (raised && !off) {
          closeLeft = Math.max(holdLeft, CLOSE);
        }
      }
    },

    /**
     * Draw the frame at `now`. Answers whether there is anything left to
     * draw, which is the caller's cue to stop asking for frames.
     *
     * @param {number} now
     * @returns {boolean}
     */
    tick(now) {
      const since = tickedAt;
      let dt = since === null ? 0 : now - since;
      if (landingFrames > 0) {
        landingFrames -= 1;
        dt = Math.min(dt, LANDING_STEP);
      }
      tickedAt = now;
      if (begunAt !== null && !asked) {
        const frame = now - countedTo;
        elapsed += Math.min(frame, SLOWEST_FRAME);
        // From the frame before, where the indicator was drawn in it: the
        // update may have begun late in that one. With nothing up it is from
        // `begin` to the first draw, a frame less what the pump's tick took.
        shortest = Math.min(shortest, now - (since ?? begunAt));
        countedTo = now;
        const left = timeLeft();
        if (elapsed >= delay && (raised || left >= delay)) {
          asked = true;
          pendingFrame = shortest;
          if (!raised && alpha === 0) {
            frameBefore = frame;
            raise(now);
          } else if (!raised) {
            fill = Math.min(fill, FILL_WHEN_DUE);
            ringPress();
          }
          raised = true;
          expect(left);
        }
      }
      const due = begunAt !== null && raised;
      const wanted = due || closeLeft > 0;
      if (wanted && !latched) {
        latch();
      }
      if (off) {
        closeLeft = 0;
        u.uDim.value = 0;
        mesh.visible = false;
        tickedAt = null;
        return false;
      }
      const dimSince = due ? now - /** @type {number} */ (begunAt) - dimAfter : 0;
      u.uDim.value = dimSince > 0 ? DIM_MAX * Math.min(dimSince / DIM_IN, 1) : 0;

      if (wanted) {
        alpha = Math.min(alpha + dt / FADE_IN, 1);
      } else if (begunAt === null) {
        alpha = Math.max(alpha - dt / FADE_OUT, 0);
      }
      if (due) {
        holdLeft = Math.max(holdLeft - dt, 0);
        const slowing = Math.min((1 - fill) / (1 - FILL_WHEN_DUE), 1);
        fill +=
          (Math.min(dt, LATE_FRAME * frameBefore) / expected) * FILL_WHEN_DUE * slowing * slowing;
      } else if (closeLeft > 0) {
        fill += (1 - fill) * Math.min(dt / closeLeft, 1);
        closeLeft = Math.max(closeLeft - dt, 0);
      }
      // The frame that brings the indicator up from nothing has no `dt`.
      frameBefore = dt || frameBefore;
      u.uAlpha.value = alpha;
      if (alpha === 0) {
        if (!wanted) {
          tickedAt = null;
          latched = false;
        }
        mesh.visible = begunAt !== null;
        return begunAt !== null || closeLeft > 0;
      }
      u.uProgress.value = fill;
      u.uTime.value = now - upSince;
      mesh.visible = true;
      return true;
    },

    /** Take the quad out of the scene and let go of its material. */
    dispose() {
      mesh.removeFromParent();
      material.dispose();
    },
  };
}
