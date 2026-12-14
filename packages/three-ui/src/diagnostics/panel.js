/**
 * What the readout looks like: a number, a minute of history under it, and as
 * little else as the thing can be made of.
 */
import * as THREE from "three";
import { component, effects } from "justdom-signal";
import { $, branch, children, on, set, style, text } from "justdom-core";
import { dom } from "justdom-three";
import { SAMPLE_COUNT, SAMPLE_MS } from "./frameMeter.js";
import {
  bar,
  budgetLine,
  caption,
  chart,
  chartName,
  CHART_HEADROOM,
  CPU_CHART_HEIGHT,
  cpuChart,
  GPU_CHART_HEIGHT,
  gpuChart,
  hudCard,
  hudStage,
  PART_COLOURS,
  partsKey,
  partsKeyItem,
  reading,
  readingRow,
  statsCell,
  statsHead,
  statsHeading,
  statsLabel,
  statsRow,
  statsSubLabel,
  statsSubSubLabel,
  switcher,
  switchLabel,
  TICK_HEIGHT,
  timeMs,
  timeReading,
  timeRow,
  timeSegment,
  timeSlot,
  timeTick,
  timeUnit,
  unit,
  UI_SCALE,
} from "./styles.js";

/**
 * @import {Mountable} from 'justdom-core';
 * @import {Source} from 'justdom-signal';
 * @import {Component} from 'justdom-three';
 * @import {DiagnosticsControls, DiagnosticsPlace, DiagnosticsView} from './diagnostics.js';
 * @import {Sample, Spread} from './frameMeter.js';
 */

/**
 * Where the panel hangs below the eye line (`place: "below"`), in the
 * camera's own coordinates: down and to the left, a metre out. This is the middle of the stage the card stands in
 * (`hudStage`), ten degrees across and fourteen down, so the tallest view
 * spans from a few degrees under the eye line to about twenty-five below
 * it, and a shorter one hangs from the same bottom edge. Down because the
 * eyes rest a little below the horizon and turn down more easily than up:
 * a card this size above the eye line, where it started, had the reader
 * rolling their eyes up to its top rows. Below it also leaves clear the top
 * of the view, where a page's heading is. Ten across because that reads
 * without turning the eyes far, and on a Quest the card there does not get
 * in the way of typing on a keyboard open under the panel it types into;
 * twenty, tried first, was further out than it needed to be.
 *
 * A metre because a head-locked panel is read with both eyes and they have to
 * agree on where it is: much closer and it is a panel the player is going
 * cross-eyed at, much further and it is a panel behind the game.
 */
const BELOW = new THREE.Vector3(-0.17, -0.24, -0.95);

/**
 * Where it hangs above the eye line (`place: "above"`): `BELOW` turned over
 * the horizon, ten degrees left and fourteen up, for a scene whose own
 * business is below the eye line, such as a board on a table, that the card
 * hung below would cover. The stage still lines its views up on its bottom
 * edge, so a short view sits nearest the eye line and the switch stays where
 * it is from view to view.
 */
const ABOVE = new THREE.Vector3(BELOW.x, -BELOW.y, BELOW.z);

/**
 * Turned to face the eye rather than left facing straight ahead, which even at
 * this angle would show the player more of the panel's edge than of its face.
 */
const FACING_BELOW = new THREE.Euler(-0.24, 0.18, 0);

/** The same, for a card hung above: tilted down to the eye instead of up. */
const FACING_ABOVE = new THREE.Euler(-FACING_BELOW.x, FACING_BELOW.y, FACING_BELOW.z);

/**
 * Where a panel hangs, and how it is turned, for each place it can be given.
 *
 * @type {Record<DiagnosticsPlace, { position: THREE.Vector3, rotation: THREE.Euler }>}
 */
export const PLACES = {
  below: { position: BELOW, rotation: FACING_BELOW },
  above: { position: ABOVE, rotation: FACING_ABOVE },
};

/** How much of the last minute one bar stands for, in seconds. */
const WINDOW_SECONDS = Math.round((SAMPLE_MS * SAMPLE_COUNT) / 1000);

/**
 * Green while the display is keeping up, amber where it is missing some of the
 * frames it asked for, red where the scene has stopped being a scene and
 * started being a slideshow. The bands are fractions of the display's own rate
 * rather than absolute figures, because 72 fps is perfect on one headset and a
 * quarter of the frames dropped on another.
 */
const HEALTH = /** @type {const} */ ([
  { from: 0.9, rgb: "126, 231, 168" },
  { from: 0.6, rgb: "247, 208, 96" },
  { from: 0, rgb: "255, 138, 128" },
]);

/**
 * @param {number} ratio Frame rate as a fraction of what the display can do.
 * @param {number} alpha
 * @returns {string}
 */
export function healthColour(ratio, alpha) {
  const band = HEALTH.find(({ from }) => ratio >= from) ?? HEALTH[HEALTH.length - 1];
  return `rgba(${band.rgb}, ${alpha})`;
}

/**
 * The reading for one bar, or null for a slot the session has not been running
 * long enough to have filled. The newest sample is the rightmost bar, so a
 * short history is padded on the left and the chart fills the way it is read.
 *
 * @template T
 * @param {readonly T[]} history
 * @param {number} index
 * @returns {T | null}
 */
export function sampleAt(history, index) {
  const offset = SAMPLE_COUNT - history.length;
  return index >= offset ? history[index - offset] : null;
}

/**
 * The frame rate as the reading shows it, whole frames a second.
 *
 * @param {DiagnosticsControls} controls
 * @returns {string}
 */
export function fpsText(controls) {
  const fps = controls.reading.get()?.fps ?? null;
  // Two seconds in, before there is anything to say. An eager zero would
  // read as a hung scene.
  return fps === null ? "--" : `${Math.round(fps)}`;
}

/**
 * The frame rate's colour: its band against the display's own rate.
 *
 * @param {DiagnosticsControls} controls
 * @returns {string}
 */
export function fpsColour(controls) {
  const fps = controls.reading.get()?.fps ?? null;
  return fps === null ? "" : healthColour(fps / controls.ceiling.get(), 0.92);
}

/**
 * One bar of the frame rate's chart: the sample `index` slots from the left,
 * of `SAMPLE_COUNT`.
 *
 * @param {DiagnosticsControls} controls
 * @param {number} index
 * @returns {Source<Mountable>}
 */
export function chartBar(controls, index) {
  /** @returns {number | null} */
  const ratio = () => {
    const value = sampleAt(controls.history.get(), index);
    return value === null ? null : Math.min(1, Math.max(0, value.fps / controls.ceiling.get()));
  };
  return $("div", [
    set("className", bar),
    // Both of these are the cheap tier: a transform is a matrix write on the
    // bar's own object and a colour is a uniform, so a chart shifting along by
    // one bar every two seconds costs the panel no layout at all.
    style("transform", () => `scaleY(${ratio() ?? 0})`),
    style("backgroundColor", () => {
      const value = ratio();
      return value === null ? "" : healthColour(value, 0.72);
    }),
  ]);
}

/**
 * The frame budget at the display's rate, in milliseconds: what a frame may
 * take for the display to keep up.
 *
 * @param {DiagnosticsControls} controls
 * @returns {number}
 */
function budgetMs(controls) {
  return 1000 / controls.ceiling.get();
}

/**
 * How healthy a frame time is, by the frame rate rule: a time is the frame
 * rate it would allow, as a fraction of the display's, so the bands mean the
 * same on every chart.
 *
 * @param {DiagnosticsControls} controls
 * @param {number} ms
 * @returns {number}
 */
function timeRatio(controls, ms) {
  return ms > 0 ? budgetMs(controls) / ms : 1;
}

/**
 * @param {number | null} ms
 * @returns {string}
 */
function formatMs(ms) {
  return ms === null ? "--" : ms.toFixed(1);
}

/** The CPU's parts, from the foot of a bar up. */
const PARTS = /** @type {const} */ (["mirror", "draw", "callbacks", "other"]);

/** @type {Record<(typeof PARTS)[number], (sample: Sample) => number | null>} */
const PART_OF = {
  mirror: (sample) => sample.mirrorMs,
  draw: (sample) => sample.drawMs,
  callbacks: (sample) => sample.callbacksMs,
  other: (sample) => sample.otherMs,
};

/**
 * How high a time stands on a chart `height` px tall, in whole px: full
 * height is `CHART_HEADROOM` frame budgets, and anything over is held at the
 * top.
 *
 * @param {DiagnosticsControls} controls
 * @param {number} height
 * @param {number} ms
 * @returns {number}
 */
export function chartPx(controls, height, ms) {
  return Math.round(Math.min(1, ms / (CHART_HEADROOM * budgetMs(controls))) * height);
}

/**
 * The tick at a bar's slowest frame: its height off the foot, and whether
 * the frame is past the top of the chart, where the tick is held and shown
 * red.
 *
 * @param {DiagnosticsControls} controls
 * @param {number} height
 * @param {number} worst
 * @returns {{ px: number; over: boolean }}
 */
export function tickAt(controls, height, worst) {
  const over = worst > CHART_HEADROOM * budgetMs(controls);
  return { px: Math.min(height - TICK_HEIGHT, chartPx(controls, height, worst)), over };
}

/** The tick's colour: white, or red for a frame past the top. */
const TICK_COLOURS = { under: "rgba(255, 255, 255, 0.8)", over: "rgba(255, 138, 128, 1)" };

/**
 * One bar of a timings chart, from the foot up: for the CPU its four parts
 * in their colours, for the GPU its two seconds' mean frame time coloured
 * by health, and a tick at the slowest frame of the two seconds, which the
 * mean would average away.
 *
 * A CPU bar's parts add up to its time less the readout's own. Each is cut
 * at whole px by where the parts under it end, so the bar stands as high as
 * their sum and is held at the top of the chart with them.
 *
 * Stacked by height, in whole px, where the frame rate chart's bars are
 * squashed by a transform. A transformed box reads its place again whenever
 * the panel lays out, which it does at every change of the readings' text:
 * the hundred and twenty transformed bars and ticks the two charts had cost
 * the readout 0.9 ms a frame on the emulated headset, and boxes stacked by
 * height cost it 0.3. A height moves the boxes after it, but the bars change
 * only once every two seconds.
 *
 * @param {DiagnosticsControls} controls
 * @param {number} index
 * @param {"cpu" | "gpu"} part
 * @returns {Source<Mountable>}
 */
function timeBar(controls, index, part) {
  const height = part === "cpu" ? CPU_CHART_HEIGHT : GPU_CHART_HEIGHT;
  /** @returns {Sample | null} */
  const sample = () => sampleAt(controls.history.get(), index);
  /** @param {number} ms */
  const px = (ms) => chartPx(controls, height, ms);
  /**
   * Where the first `count` parts end, in px.
   *
   * @param {number} count
   */
  const top = (count) => {
    const value = sample();
    if (value === null) {
      return 0;
    }
    if (part === "gpu") {
      return count > 0 ? px(value.gpuMs ?? 0) : 0;
    }
    let ms = 0;
    for (let k = 0; k < count; k += 1) {
      ms += PART_OF[PARTS[k]](value) ?? 0;
    }
    return px(ms);
  };
  const barTop = () => top(part === "cpu" ? PARTS.length : 1);
  /** @returns {{ px: number; over: boolean } | null} */
  const tick = () => {
    const value = sample();
    const worst = value === null ? null : part === "cpu" ? value.cpuWorstMs : value.gpuWorstMs;
    return worst === null ? null : tickAt(controls, height, worst);
  };
  /** @param {number} k */
  const segment = (k) => style("height", () => `${top(k + 1) - top(k)}px`);
  const segments =
    part === "cpu"
      ? PARTS.map((name, k) =>
          $("div", [
            set("className", timeSegment),
            segment(k),
            style("backgroundColor", () => PART_COLOURS[name]),
          ]),
        )
      : [
          $("div", [
            set("className", timeSegment),
            segment(0),
            style("backgroundColor", () => {
              const ms = sample()?.gpuMs ?? null;
              return ms === null ? "" : healthColour(timeRatio(controls, ms), 0.72);
            }),
          ]),
        ];
  return $("div", [
    set("className", timeSlot),
    children(
      ...segments,
      $("div", [
        set("className", timeTick),
        // Lifted off the bar by its margin rather than by a box of its own.
        style("marginBottom", () => `${Math.max(0, (tick()?.px ?? 0) - barTop())}px`),
        style("backgroundColor", () => {
          const value = tick();
          return value === null ? "" : value.over ? TICK_COLOURS.over : TICK_COLOURS.under;
        }),
      ]),
    ),
  ]);
}

/**
 * @param {DiagnosticsControls} controls
 * @param {"cpu" | "gpu"} part
 * @returns {Source<Mountable>}
 */
function timeChart(controls, part) {
  return $("div", [
    set("className", part === "cpu" ? cpuChart : gpuChart),
    children(
      $("div", [set("className", budgetLine)]),
      ...(part === "gpu" ? [$("div", [set("className", chartName), children(text`gpu`)])] : []),
      ...Array.from({ length: SAMPLE_COUNT }, (_, i) => timeBar(controls, i, part)),
    ),
  ]);
}

/**
 * The frame rate and its minute of bars: the panel as it always was.
 *
 * @param {DiagnosticsControls} controls
 * @returns {Source<Mountable>[]}
 */
function fpsView(controls) {
  return [
    $("div", [
      set("className", readingRow),
      children(
        $("div", [
          set("className", reading),
          style("color", () => fpsColour(controls)),
          children(text`${() => fpsText(controls)}`),
        ]),
        $("div", [set("className", unit), children(text`fps`)]),
      ),
    ]),
    $("div", [
      set("className", chart),
      children(...Array.from({ length: SAMPLE_COUNT }, (_, i) => chartBar(controls, i))),
    ]),
    $("div", [
      set("className", caption),
      children(text`${() => `${WINDOW_SECONDS} s · full height ${controls.ceiling.get()} fps`}`),
    ]),
  ];
}

/**
 * The CPU and the GPU time of a frame, side by side, and a minute of each
 * against the frame budget, the CPU's in its four parts with a key to them.
 * Only the charts and the two numbers: the parts' own numbers and the draws
 * are on the averages.
 *
 * @param {DiagnosticsControls} controls
 * @returns {Source<Mountable>[]}
 */
function timingsView(controls) {
  /**
   * @param {"cpu" | "gpu"} part
   * @returns {number | null}
   */
  const now = (part) => {
    const value = controls.reading.get();
    return value === null ? null : part === "cpu" ? value.cpuMs : value.gpuMs;
  };
  /** @param {"cpu" | "gpu"} part */
  const timeReadingOf = (part) =>
    $("div", [
      set("className", timeReading),
      style("color", () => {
        const ms = now(part);
        return ms === null ? "" : healthColour(timeRatio(controls, ms), 0.92);
      }),
      children(
        text`${() =>
          part === "gpu" && controls.gpuSupported.get() === false ? "n/a" : formatMs(now(part))}`,
      ),
    ]);
  return [
    $("div", [
      set("className", timeRow),
      children(
        timeReadingOf("cpu"),
        $("div", [set("className", timeUnit), children(text`cpu`)]),
        timeReadingOf("gpu"),
        $("div", [set("className", timeUnit), children(text`gpu`)]),
        $("div", [set("className", timeMs), children(text`ms`)]),
      ),
    ]),
    timeChart(controls, "cpu"),
    $("div", [
      set("className", partsKey),
      children(
        ...PARTS.map((name) =>
          $("div", [
            set("className", partsKeyItem),
            style("borderLeftColor", () => PART_COLOURS[name]),
            children(text`${name}`),
          ]),
        ),
      ),
    ]),
    timeChart(controls, "gpu"),
    $("div", [
      set("className", caption),
      children(
        text`${() => `${WINDOW_SECONDS} s · readout ${formatMs(controls.reading.get()?.instrumentMs ?? null)} ms`}`,
      ),
    ]),
  ];
}

/**
 * One row of the averages: a measure's mean, the spread of single frames
 * around it and its worst frame.
 *
 * @param {string | (() => string)} label
 * @param {() => Spread | null} spread
 * @param {(value: number) => string} format
 * @param {object} [options]
 * @param {0 | 1 | 2} [options.level] 1 for a part of the row above, set in
 *   under it and left uncoloured, since it has no budget of its own; 2 for a
 *   part of a part.
 * @param {(value: number) => number} [options.health] The value as a fraction
 *   of what the display can do, to colour the mean and the worst frame by the
 *   bands the charts use.
 * @returns {Source<Mountable>}
 */
function statsLine(label, spread, format, { level = 0, health } = {}) {
  /**
   * @param {(value: Spread) => number} pick
   * @param {boolean} [coloured]
   */
  const cell = (pick, coloured = false) =>
    $("div", [
      set("className", statsCell),
      ...(coloured && health
        ? [
            style("color", () => {
              const value = spread();
              return value === null ? "" : healthColour(health(pick(value)), 0.92);
            }),
          ]
        : []),
      children(
        text`${() => {
          const value = spread();
          return value === null ? "--" : format(pick(value));
        }}`,
      ),
    ]);
  return $("div", [
    set("className", statsRow),
    children(
      $("div", [
        set("className", [statsLabel, statsSubLabel, statsSubSubLabel][level]),
        children(text`${label}`),
      ]),
      cell((value) => value.mean, true),
      cell((value) => value.sd),
      cell((value) => value.worst, true),
    ),
  ]);
}

/**
 * A table's heading and its column heads.
 *
 * @param {string} heading
 * @returns {Source<Mountable>[]}
 */
function statsTop(heading) {
  return [
    $("div", [set("className", statsHeading), children(text`${heading}`)]),
    $("div", [
      set("className", statsHead),
      children(
        $("div", [set("className", statsLabel)]),
        $("div", [set("className", statsCell), children(text`MEAN`)]),
        $("div", [set("className", statsCell), children(text`± σ`)]),
        $("div", [set("className", statsCell), children(text`WORST`)]),
      ),
    ]),
  ];
}

/**
 * The averages' caption: how much time they cover, and the readout's own
 * cost.
 *
 * @param {DiagnosticsControls} controls
 * @returns {Source<Mountable>}
 */
function statsCaption(controls) {
  return $("div", [
    set("className", caption),
    children(
      text`${() => {
        const value = controls.averages.get();
        return value === null
          ? "--"
          : `${Math.round(value.seconds)} s · readout ${formatMs(value.instrumentMs)} ms`;
      }}`,
    ),
  ]);
}

/**
 * Mean, spread and worst frame over the last minute, for every measure at
 * once: the numbers to read off before a change and after it.
 *
 * @param {DiagnosticsControls} controls
 * @returns {Source<Mountable>[]}
 */
function averagesView(controls) {
  const averages = () => controls.averages.get();
  /** @param {number} value */
  const ms = (value) => value.toFixed(1);
  /** @param {number} fps */
  const fpsHealth = (fps) => fps / controls.ceiling.get();
  /** @param {number} value */
  const timeHealth = (value) => timeRatio(controls, value);
  return [
    ...statsTop("average"),
    statsLine("fps", () => averages()?.fps ?? null, ms, { health: fpsHealth }),
    statsLine("cpu", () => averages()?.cpu ?? null, ms, { health: timeHealth }),
    statsLine(
      () => counted("mirror", controls.reading.get()?.mirrorDraws ?? null),
      () => averages()?.mirror ?? null,
      ms,
      { level: 1 },
    ),
    statsLine(
      () => counted("draw", controls.reading.get()?.draws ?? null),
      () => averages()?.draw ?? null,
      ms,
      { level: 1 },
    ),
    statsLine("callbacks", () => averages()?.callbacks ?? null, ms, { level: 1 }),
    statsLine("input", () => averages()?.input ?? null, ms, { level: 2 }),
    statsLine("app", () => averages()?.app ?? null, ms, { level: 2 }),
    statsLine("other", () => averages()?.other ?? null, ms, { level: 1 }),
    statsLine("gpu", () => averages()?.gpu ?? null, ms, { health: timeHealth }),
    statsCaption(controls),
  ];
}

/**
 * What the panels' prepare pumps spent getting text ready for the step it
 * is shown at next, over the last minute: per frame, all of it and its two
 * kinds, drawing runs and uploading them, which are part of the mirror on
 * the averages; and the longest single piece of each kind, which is what a
 * frame can lose to text whatever its budget, as a mean and spread of each
 * two seconds' longest and the minute's longest as the worst. Zeros in a
 * scene where no text is changing step; `--` only in the first two seconds
 * and outside a scene `render()` made, which keeps no account.
 *
 * @param {DiagnosticsControls} controls
 * @returns {Source<Mountable>[]}
 */
function textView(controls) {
  const textAverages = () => controls.averages.get()?.text ?? null;
  /** @param {number} value */
  const ms = (value) => value.toFixed(1);
  return [
    ...statsTop("text"),
    statsLine("prep", () => textAverages()?.prep ?? null, ms),
    statsLine("draw", () => textAverages()?.draw ?? null, ms, { level: 1 }),
    statsLine("upload", () => textAverages()?.upload ?? null, ms, { level: 1 }),
    $("div", [
      set("className", statsRow),
      children($("div", [set("className", statsLabel), children(text`longest`)])),
    ]),
    statsLine("draw", () => textAverages()?.longestDraw ?? null, ms, { level: 1 }),
    statsLine("upload", () => textAverages()?.longestUpload ?? null, ms, { level: 1 }),
    statsCaption(controls),
  ];
}

/**
 * A label with a count after it, as the averages name the mirror and the
 * draw with their draw calls: the last frame's, since they hardly change.
 *
 * @param {string} label
 * @param {number | null} count
 * @returns {string}
 */
export function counted(label, count) {
  return count === null ? label : `${label} (${count})`;
}

/** What the switch calls each view. */
const VIEW_LABELS = /** @type {const} */ ({
  fps: "FPS",
  timings: "CPU/GPU",
  averages: "AVG",
  text: "TEXT",
});

/**
 * The switch: the four views named in a row, the one shown marked. A press
 * anywhere on it shows the next.
 *
 * @param {DiagnosticsControls} controls
 * @returns {Source<Mountable>}
 */
function viewSwitch(controls) {
  /** @param {DiagnosticsView} view */
  const label = (view) =>
    $("div", [
      set("className", switchLabel),
      style("backgroundColor", () =>
        controls.view.get() === view ? "rgba(255, 255, 255, 0.14)" : "",
      ),
      style("color", () =>
        controls.view.get() === view ? "rgba(255, 255, 255, 0.92)" : "rgba(255, 255, 255, 0.45)",
      ),
      children(text`${VIEW_LABELS[view]}`),
    ]);
  return $("div", [
    set("className", switcher),
    on("click", () => {
      controls.nextView();
    }),
    children(label("fps"), label("timings"), label("averages"), label("text")),
  ]);
}

/**
 * The card itself: the reading, the chart and the switch, as ordinary DOM.
 * The HUD projects it into the scene (`Panel`), and an emulated session that
 * offers a place on the page mounts it there as it is (`PageReadout`), so the
 * two are one readout drawn in two places.
 *
 * @param {DiagnosticsControls} controls
 * @returns {Source<Mountable>}
 */
export function card(controls) {
  return $("div", [
    set("className", hudCard),
    children(
      branch(
        () => controls.view.get(),
        (view) =>
          $("div", [
            children(
              ...(view === "timings"
                ? timingsView(controls)
                : view === "averages"
                  ? averagesView(controls)
                  : view === "text"
                    ? textView(controls)
                    : fpsView(controls)),
            ),
          ]),
      ),
      viewSwitch(controls),
    ),
  ]);
}

/**
 * The panel, as a component to be added to whatever should carry it — which is
 * the camera; see `useDiagnostics`.
 *
 * It is projected through a portal that lets rays through everywhere but on
 * its switch. It sits between the player and the whole scene: a panel that
 * stopped rays here would be a pane of glass the player's own pointer kept
 * landing on, a foot in front of the game. The switch is the exception,
 * because it is pressed, and it is a strip along the bottom of a card in the
 * corner of the view.
 *
 * And it is in the HUD layer. A metre out is where the panel is, not where the
 * game is: a card at arm's length or a board carried up to the face is nearer
 * in the same direction and would hide it, which is the honest answer for a
 * thing in the room and the wrong one for an instrument. So is a game's menu
 * drawn as an overlay. In the HUD it draws after the rest of the scene, every
 * world panel and every overlay, over a cleared depth buffer, so the reading
 * stays legible whatever the scene is doing.
 *
 * It measures the scene, so it keeps out of the way of what it measures. Its
 * portal has the lowest priority in the scene's shared frame budget, so it is
 * offered frame time after every other panel, and it is an instrument, so its
 * own work is charged apart from the panels' (`PortalOptions.instrument`)
 * and shown on its caption.
 *
 * @type {(ctx: WeakKey, controls: DiagnosticsControls) => Source<Component>}
 */
export const Panel = component(
  /**
   * @param {WeakKey} ctx
   * @param {DiagnosticsControls} controls
   */
  (ctx, controls) => {
    return dom(
      ctx,
      $("div", [set("className", hudStage), children(card(controls))]),
      [
        effects((obj) => {
          const { position, rotation } = PLACES[controls.place];
          obj.position.copy(position);
          obj.rotation.copy(rotation);
          obj.scale.setScalar(UI_SCALE);
        }),
      ],
      { opaqueToRays: false, layer: "hud", priority: -Infinity, instrument: true },
    );
  },
);
