import * as THREE from "three";
import { rectGeometry } from "../paint/sdfRect.js";
import { placeAndScale } from "../place.js";

/**
 * @typedef {"border" | "comet" | "bar" | "glow" | "press"} UpdateIndicatorLook
 *
 * @typedef {object} UpdateIndicatorOptions
 * @property {UpdateIndicatorLook} [look] How the panel says it is reading an
 *   update. `border` fills the panel's border clockwise from its top-left
 *   corner as the update is read; `comet` runs a light round the border,
 *   one lap a second, and shows no progress; `bar` fills a thin bar along
 *   the top edge; `glow` pulses the border and a glow round it, with no
 *   progress; `press` fills a small ring under the control the last press
 *   landed on, or falls back to `border` when the update did not start
 *   with a press. `border` by default.
 * @property {string} [color] Anything `THREE.Color` reads. A light blue by
 *   default.
 * @property {number} [width] The border's, the bar's and the ring's width,
 *   in the panel's px. 4 by default.
 * @property {number} [radius] The panel's corner radius, in its px, which
 *   the border and the glow follow. 22 by default; the indicator does not
 *   read the panel's own `border-radius`.
 * @property {number} [delay] How long an update may take before the
 *   indicator comes up at all, in milliseconds from the first frame that
 *   ends with the update unfinished. An update that lands within it shows
 *   nothing. 150 by default.
 * @property {number} [minimumTime] The least time the indicator stays up
 *   once an update has outlasted `delay`, in milliseconds. An update that
 *   lands sooner lands all the same, and the indicator goes on over the new
 *   page until its time is up. The fill takes at least half of it to go
 *   round, so a quick update is seen to fill and not only to flash. 0 by
 *   default: the indicator goes as the update lands.
 * @property {number} [minimumWork] How much an update must have to read for
 *   the indicator to show it, counted in queued nodes and effects. The
 *   count is a property of the page and of what changed, not of the device,
 *   so it tells a page being turned from a control being hovered where
 *   `delay` cannot: a quick device turns the page in the time a slow one
 *   takes over the hover. 0 by default, which leaves it to `delay`.
 * @property {boolean} [onlyAfterPress] Show only updates that begin just
 *   after a click in the panel, so that hovering, a timer or data arriving
 *   never brings the indicator up, however much of the panel they change.
 *   False by default.
 * @property {number} [dimAfter] How long into an update the old page starts
 *   to dim, in milliseconds, telling the player not to read what is still
 *   shown. The dim goes in the frame the update lands, so the new page
 *   arrives clean. Off by default.
 */

/** What the indicator draws with unless the options say otherwise. */
const DEFAULT_COLOR = "#5cc8ff";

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
 * The most the frame after an update lands counts for, in milliseconds. The
 * commit can hold the thread for longer than a fade, and nothing is seen to
 * move meanwhile: counted whole, it would use the minimum time up on one
 * still.
 */
const LANDING_STEP = 50;

/** How long the old page takes to dim once `dimAfter` has passed. */
const DIM_IN = 300;

/** How far the old page dims at the most. */
const DIM_MAX = 0.55;

/** The ring's radius, and how far below the pressed control it sits. */
const RING_RADIUS = 16;
const RING_GAP = 16;

/** @type {Record<UpdateIndicatorLook, number>} */
const LOOKS = { border: 0, comet: 1, bar: 2, glow: 3, press: 4 };

// The fragment works in the panel's px, top-left origin, y down. `t` is
// where a point on the border lies along it, 0 to 1, clockwise from the top
// of the top-left corner's arc, measured as arc length so that a fill moves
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
uniform float uRadius;
uniform float uWidth;
uniform vec3 uColor;
uniform float uProgress;
uniform float uTime;
uniform int uLook;
uniform float uAlpha;
uniform float uDim;
uniform vec3 uPress;

const float PI = 3.14159265;

float roundedBox(vec2 q, vec2 hs, float r) {
  vec2 d = abs(q) - hs + r;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r;
}

float along(vec2 q, vec2 hs, float r) {
  vec2 inner = hs - r;
  float top = 2.0 * inner.x;
  float side = 2.0 * inner.y;
  float arc = 0.5 * PI * r;
  float total = 2.0 * top + 2.0 * side + 4.0 * arc;
  vec2 c = clamp(q, -inner, inner);
  vec2 d = q - c;
  float s;
  if (d.x == 0.0 && d.y == 0.0) {
    float toTop = q.y + hs.y;
    float toRight = hs.x - q.x;
    float toBottom = hs.y - q.y;
    float toLeft = q.x + hs.x;
    float m = min(min(toTop, toRight), min(toBottom, toLeft));
    if (m == toTop) d = vec2(0.0, -1.0);
    else if (m == toRight) d = vec2(1.0, 0.0);
    else if (m == toBottom) d = vec2(0.0, 1.0);
    else d = vec2(-1.0, 0.0);
  }
  if (d.x == 0.0 && d.y < 0.0) {
    s = arc + (q.x + inner.x);
  } else if (d.x > 0.0 && d.y < 0.0) {
    s = arc + top + atan(d.x, -d.y) / (0.5 * PI) * arc;
  } else if (d.y == 0.0 && d.x > 0.0) {
    s = 2.0 * arc + top + (q.y + inner.y);
  } else if (d.x > 0.0 && d.y > 0.0) {
    s = 2.0 * arc + top + side + atan(d.y, d.x) / (0.5 * PI) * arc;
  } else if (d.x == 0.0 && d.y > 0.0) {
    s = 3.0 * arc + top + side + (inner.x - q.x);
  } else if (d.x < 0.0 && d.y > 0.0) {
    s = 3.0 * arc + 2.0 * top + side + atan(-d.x, d.y) / (0.5 * PI) * arc;
  } else if (d.y == 0.0 && d.x < 0.0) {
    s = 4.0 * arc + 2.0 * top + side + (inner.y - q.y);
  } else {
    s = atan(-d.y, -d.x) / (0.5 * PI) * arc;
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
  float r = min(uRadius, min(hs.x, hs.y));
  float d = roundedBox(q, hs, r);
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
    float t = along(q, hs, r);
    ink = stroke * (t <= uProgress ? 1.0 : 0.18);
  } else if (look == 1) {
    float t = along(q, hs, r);
    float head = fract(uTime / 1000.0);
    float k = fract(head - t);
    float tail = k < 0.14 ? pow(1.0 - k / 0.14, 2.0) : 0.0;
    ink = stroke * max(tail, 0.14);
  } else if (look == 2) {
    float x = vPx.x / uSize.x;
    float strip = (vPx.y >= 0.0 && vPx.y <= uWidth) ? inside : 0.0;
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
    color = mix(color, vec4(0.02, 0.06, 0.11, 0.85), disc);
    ink = ring * filled;
  }
  color.rgb = mix(color.rgb, uColor, ink);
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
 * show: one quad, the panel's size and a margin, and a shader that draws
 * the chosen look from a progress figure and a clock. Drawn by the portal,
 * outside the panel's channel, so it moves while the update waits for its
 * commit, and nothing in the page changes for it.
 *
 * The caller says when an update begins and ends and how far it has got;
 * this keeps the delay, the fades and the dimming, and says when it is
 * done drawing so the caller can stop asking for frames.
 *
 * @param {UpdateIndicatorOptions} [options]
 */
export function createUpdateIndicator({
  look = "border",
  color = DEFAULT_COLOR,
  width = 4,
  radius = 22,
  delay = 150,
  minimumTime = 0,
  dimAfter = Infinity,
} = {}) {
  const ink = new THREE.Color(color);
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
      uRadius: { value: radius },
      uWidth: { value: width },
      uColor: { value: new THREE.Vector3(ink.r, ink.g, ink.b) },
      uProgress: { value: 0 },
      uTime: { value: 0 },
      uLook: { value: LOOKS[look] ?? 0 },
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

  let panelWidth = -1;
  let panelHeight = -1;
  /**
   * The rules, frame by frame. An update is pending from `begin` to `end`.
   * The indicator is wanted while an update is pending and has been for
   * `delay`. While it is wanted its alpha rises over `FADE_IN`, and while it
   * is not, it falls over `FADE_OUT`, from wherever it stands: an update that
   * begins during a fade lets the fade go on through its own delay, rather
   * than cutting it, and takes the indicator back up only if it outlasts
   * the delay. An update that outlasts its delay raises the indicator, in
   * the first frame that finds it has or, where no frame came between, as
   * it lands. From then the indicator stays wanted for `minimumTime` even
   * if the update lands, or another begins, meanwhile. The first frame
   * after a landing counts for `LANDING_STEP` at the most.
   *
   * What is drawn is the press and the progress of the last update to
   * outlast its delay. The fill starts empty with that update and closes
   * once it has landed, going round in no less than half of `minimumTime`.
   * The old page is dimmed only while an update past its delay is pending,
   * so the new page arrives clean.
   */
  /** When the pending update began, or null while none is. */
  let begunAt = /** @type {number | null} */ (null);
  /** The furthest the pending update has got, so the fill never goes back. */
  let shown = 0;
  /** Where the pending update's press landed, if one started it. */
  let press = /** @type {{ x: number, y: number } | null} */ (null);
  /** How much of the indicator is drawn, 0 to 1, and when that was. */
  let alpha = 0;
  let tickedAt = /** @type {number | null} */ (null);
  /** When the indicator last came up from nothing, for the moving looks. */
  let upSince = 0;
  /** Whether the pending update has raised the indicator yet. */
  let raised = false;
  /** How much of the minimum time is left, for the last update that did. */
  let holdLeft = 0;
  /** Whether an update has landed since the last frame. */
  let landed = false;
  /** The progress last drawn, which follows `shown` and then closes. */
  let drawnProgress = 0;

  /**
   * The pending update has outlasted its delay: what is drawn is its own
   * from here, for `minimumTime` at the least.
   *
   * @param {number} now
   */
  function raise(now) {
    raised = true;
    holdLeft = minimumTime;
    drawnProgress = 0;
    if (alpha === 0) {
      upSince = now;
    }
    if (press) {
      u.uPress.value.set(press.x, press.y + RING_GAP, 1);
    } else {
      u.uPress.value.set(0, 0, 0);
    }
  }

  return {
    /** The thing to put in the scene, in the panel's own frame of reference. */
    object: mesh,

    /**
     * Size the quad to the panel. In the panel's px, top-left origin, y
     * down. A no-op when nothing changed.
     *
     * @param {number} nextWidth
     * @param {number} nextHeight
     */
    layout(nextWidth, nextHeight) {
      if (nextWidth === panelWidth && nextHeight === panelHeight) {
        return;
      }
      panelWidth = nextWidth;
      panelHeight = nextHeight;
      u.uSize.value.set(Math.max(panelWidth, 1), Math.max(panelHeight, 1));
      // Two px toward the viewer, which after the container's flip is
      // negative local z: in front of the panel's own boxes.
      placeAndScale(
        mesh,
        -MARGIN,
        -MARGIN,
        -2,
        Math.max(panelWidth + 2 * MARGIN, 1e-6),
        Math.max(panelHeight + 2 * MARGIN, 1e-6),
        1,
      );
    },

    /**
     * An update began at `now`. `at` is where the press that started it
     * landed, in the panel's px, if one did.
     *
     * @param {number} now
     * @param {{ x: number, y: number } | null} at
     */
    begin(now, at) {
      begunAt = now;
      raised = false;
      shown = 0;
      press = at;
    },

    /** Whether an update is pending. */
    isPending() {
      return begunAt !== null;
    },

    /**
     * How far the pending update has got, 0 to 1. The largest figure so
     * far is what is drawn.
     *
     * @param {number} progress
     */
    progress(progress) {
      shown = Math.max(shown, Math.min(Math.max(progress, 0), 1));
    },

    /**
     * The pending update landed: the fill closes and the indicator fades
     * once its minimum time is up, if the update outlasted its delay.
     *
     * @param {number} now
     */
    end(now) {
      if (begunAt === null) {
        return;
      }
      // No frame may have come since the delay ran out. With no minimum
      // time there is nothing left to show for it.
      if (!raised && minimumTime > 0 && now - begunAt >= delay) {
        raise(now);
      }
      begunAt = null;
      landed = true;
    },

    /**
     * Draw the frame at `now`. Answers whether there is anything left to
     * draw, which is the caller's cue to stop asking for frames.
     *
     * @param {number} now
     * @returns {boolean}
     */
    tick(now) {
      let dt = tickedAt === null ? 0 : now - tickedAt;
      if (landed) {
        landed = false;
        dt = Math.min(dt, LANDING_STEP);
      }
      tickedAt = now;
      const due = begunAt !== null && now - begunAt >= delay;
      if (due && !raised) {
        raise(now);
      }
      const dimSince = due ? now - /** @type {number} */ (begunAt) - dimAfter : 0;
      u.uDim.value = dimSince > 0 ? DIM_MAX * Math.min(dimSince / DIM_IN, 1) : 0;

      const wanted = due || holdLeft > 0;
      holdLeft = Math.max(holdLeft - dt, 0);
      alpha = wanted ? Math.min(alpha + dt / FADE_IN, 1) : Math.max(alpha - dt / FADE_OUT, 0);
      const fillStep = minimumTime > 0 ? (2 * dt) / minimumTime : 1;
      drawnProgress = Math.min(drawnProgress + fillStep, due ? shown : 1);
      if (alpha === 0) {
        mesh.visible = false;
        if (!wanted) {
          tickedAt = null;
        }
        return begunAt !== null || holdLeft > 0;
      }
      u.uAlpha.value = alpha;
      u.uProgress.value = drawnProgress;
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
