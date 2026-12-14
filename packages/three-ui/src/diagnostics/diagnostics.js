/**
 * The frame rate readout, tied to the head rather than to the room.
 *
 * Every app here already had a `stats.js` panel pinned to the corner of the
 * page, which is exactly the wrong place for it: the moment the headset takes
 * the display, the page stops being drawn and the one reading that matters —
 * what the frame rate is *in the session* — is the one nobody can see. This is
 * the same reading, in the room, where it can be read while playing.
 */
import { Signal, useEffect, useEffects } from "justdom-signal";
import { children as pageChildren } from "justdom-core";
import {
  children,
  frameTimingOf,
  getCamera,
  getXRSession,
  pageHud,
  RendererContext,
  textWork,
  useFrame,
} from "justdom-three";
import { chartCeiling, createFrameMeter } from "./frameMeter.js";
import { PageReadout } from "./pageReadout.js";
import { Panel } from "./panel.js";

/**
 * @import {Averages, Reading, Sample} from './frameMeter.js';
 */

/**
 * What the panel shows: the frame rate, the CPU and GPU time of a frame, the
 * averages over the last minute, or what getting text ready cost over it. A
 * press on the panel's switch steps through them in this order.
 *
 * @typedef {"fps" | "timings" | "averages" | "text"} DiagnosticsView
 */

/** @type {readonly DiagnosticsView[]} */
export const DIAGNOSTICS_VIEWS = ["fps", "timings", "averages", "text"];

/**
 * How the panel is switched and what it is reading, held apart from the
 * component that draws it: the readings are taken wherever the scene is built,
 * while the button that hides the panel is usually several routes away, and
 * both reach it through this.
 *
 * @typedef {object} DiagnosticsControls
 * @property {Signal<boolean>} visible Whether the panel is being drawn. The
 *   frame rate is counted either way, so a panel switched back on has the
 *   last minute of it to show rather than an empty chart; the frame times
 *   are measured only while the panel is shown.
 * @property {Signal<DiagnosticsView>} view What the panel shows.
 * @property {() => void} nextView Shows the next of `DIAGNOSTICS_VIEWS`,
 *   after the last the first. What the panel's own switch calls.
 * @property {Signal<Reading | null>} reading The big numbers, frame rate
 *   and frame times, or null until there has been enough of a session.
 * @property {Signal<readonly Sample[]>} history The chart, oldest bar first.
 * @property {Signal<Averages | null>} averages Mean, spread and worst over
 *   the last minute.
 * @property {Signal<boolean | null>} gpuSupported Whether this browser can
 *   time the GPU; null until it has been asked.
 * @property {Signal<number>} ceiling What full height on the chart means, in
 *   frames per second: the display's own rate. In a session that reports it
 *   (`XRSession.frameRate`), that rate; otherwise the highest the display
 *   has managed since the session started or ended.
 * @property {() => void} toggle Shows the panel, or hides it.
 * @property {DiagnosticsPlace} place Where the panel hangs in a headset:
 *   below the eye line or above it, to the left either way.
 */

/**
 * Where the readout hangs in a headset, to the left of the middle of the
 * view: `"below"` the eye line, where the eyes turn most easily and a page's
 * heading stays clear, or `"above"` it, for a scene whose own business is
 * below the eye line, such as a board on a table, that the card would
 * otherwise cover. On the page an emulator draws into, it is in the place
 * the emulator offers either way.
 *
 * @typedef {"below" | "above"} DiagnosticsPlace
 */

/**
 * @typedef {object} DiagnosticsOptions
 * @property {boolean} [visible] Whether the panel starts out shown. It does.
 * @property {DiagnosticsView} [view] What it shows first: `"fps"` unless
 *   this says otherwise.
 * @property {DiagnosticsPlace} [place] Where it hangs in a headset:
 *   `"below"` the eye line unless this says otherwise.
 */

/**
 * @param {DiagnosticsOptions} [options]
 * @returns {DiagnosticsControls}
 */
export function createDiagnostics({
  visible: initial = true,
  view: firstView = "fps",
  place = "below",
} = {}) {
  const visible = Signal.of(initial);
  const view = Signal.of(firstView);
  return {
    visible,
    view,
    nextView: () => {
      view.setFn(
        (shown) =>
          DIAGNOSTICS_VIEWS[(DIAGNOSTICS_VIEWS.indexOf(shown) + 1) % DIAGNOSTICS_VIEWS.length],
      );
    },
    reading: Signal.of(/** @type {Reading | null} */ (null)),
    history: Signal.of(/** @type {readonly Sample[]} */ ([])),
    averages: Signal.of(/** @type {Averages | null} */ (null)),
    gpuSupported: Signal.of(/** @type {boolean | null} */ (null)),
    // The lowest rate anything runs at, until a reading says otherwise. Wrong
    // in the safe direction: a chart that starts too short grows once, where
    // one that starts too tall spends the first seconds saying the scene is
    // struggling when it is not.
    ceiling: Signal.of(chartCeiling(0)),
    toggle: () => {
      visible.setFn((shown) => !shown);
    },
    place,
  };
}

/**
 * The readout, as something a scene switches on.
 *
 * An effect rather than a component, because none of what it does is a thing
 * to hand back. It counts frames on the renderer's own loop, and it hangs the
 * panel off the *camera* rather than off wherever it was called — which is
 * what makes it a HUD: the panel keeps its place in the corner of the view
 * however the player turns, and the coordinates it is placed at are the ones
 * measured from the eye. The camera is already in the scene, so there has
 * never been anything for a caller to mount. In a session an emulator draws
 * into a browser tab, it mounts the same card on the page instead, in the
 * place the emulator offers (`pageHud`), under a chip that opens it
 * (`PageReadout`).
 *
 * It used to say that by being a component whose value was the camera, handed
 * to `use()` so the value could be dropped again. Call it from any effect
 * instead, the way `useFrame` is called, and the surrounding computation owns
 * everything below:
 *
 * ```js
 * effects(() => {
 *   useDiagnostics(ctx, diagnostics);
 * });
 * ```
 *
 * The meter runs for as long as that computation does, whether or not the
 * panel is being drawn: counting frames is a few sums in a callback the
 * renderer was making anyway. Timing them, the CPU's parts and the GPU,
 * runs only while the panel is shown, so a hidden readout costs what a
 * scene without one does, but for the count. What the meter and the panel
 * do cost is charged to the frame timing's `instrument` account, so the
 * other figures are the scene's own.
 *
 * @param {WeakKey} ctx
 * @param {DiagnosticsControls} controls
 * @returns {void}
 */
export function useDiagnostics(ctx, controls) {
  const { xr } = RendererContext.get(ctx);
  // Whether the next readout counts frames from both sides of a session
  // starting or ending, and so says nothing about either display.
  let straddling = false;
  // What the frames cost, measured from here on. Null outside a scene
  // `render()` made, where the panel has the frame rate and nothing else.
  const timing = frameTimingOf(ctx);
  const meter = createFrameMeter({
    onReadout: (reading) => {
      controls.reading.set(reading);
      // A session that says what rate it runs at is taken at its word, and
      // read again at every readout, since the runtime may settle on another
      // rate after the session starts (at what `requestFrameRate` asked for,
      // say).
      const rate = displayRate(xr.getSession());
      // Otherwise only ever upwards, from the first readout that counts
      // frames of this display alone. The scale a chart is read against has
      // to hold still, and a display that has once managed 90 is a 90 Hz
      // display for the rest of the session however badly the next minute
      // goes.
      if (rate !== null) {
        // Rounded rather than snapped to the usual rates: a reported rate
        // is exact, and 96 or 100 Hz is not a 120 Hz display.
        controls.ceiling.set(Math.round(rate));
      } else if (!straddling) {
        controls.ceiling.setFn((current) => Math.max(current, chartCeiling(reading.fps)));
      }
      straddling = false;
      controls.gpuSupported.set(timing ? timing.gpuSupported : false);
    },
    onSample: (history) => {
      controls.history.set(history);
    },
    onAverages: (averages) => {
      controls.averages.set(averages);
    },
  });
  // A session starting or ending is a different display, or the same one at
  // another rate: the page before a session runs at the browser's rate, not
  // the headset's. So the scale starts again from the lowest rate.
  useEffect(
    () => {
      getXRSession(ctx);
      controls.ceiling.set(chartCeiling(0));
      straddling = true;
    },
    { name: "diagnostics-display" },
  );
  // What the panels' prepare pumps spend on text, kept by the scene. Null
  // outside a scene `render()` made, like the timing.
  const text = textWork(ctx);
  // The frames are timed, the GPU and the text with them, only while the
  // panel is shown (`visible`, whichever view, and on the page whether or
  // not its card is open): a scene whose readout is hidden pays for counting
  // frames and nothing else. A panel switched back on has the frame rate's
  // whole minute to show; its timings and text keep what they had and miss
  // the hidden stretch.
  useEffect(
    () => {
      if (!controls.visible.get()) {
        return;
      }
      const stops = [timing?.measure(), timing?.measureGpu(), text?.measure()];
      return () => {
        for (const stop of stops) {
          stop?.();
        }
      };
    },
    { name: "diagnostics-timing" },
  );
  // The measured frames this callback has seen, so that it passes on only
  // a frame measured since, and never the record's last figures again.
  let seen = timing ? timing.cpuFrames : 0;
  useFrame(ctx, (time) => {
    const kept = text?.measuring ? text : null;
    if (!timing || timing.cpuFrames === seen) {
      meter.frame(time, null, kept);
      return;
    }
    seen = timing.cpuFrames;
    // The meter's own time, and what the signals it sets run in the panel
    // right away, is the readout's and not the scene's.
    const started = performance.now();
    meter.frame(time, timing, kept);
    timing.charge("instrument", performance.now() - started);
  });

  // The switch, as the guard on an effect of its own: the panel is built by a
  // run that read `visible` as true and taken down by the run that reads it
  // false, which is the whole of what the old `Nothing()` branch was for. Its
  // own effect rather than the caller's, so that hiding the panel rebuilds
  // nothing else — the meter above included, which would otherwise lose the
  // minute of history a panel switched back on is there to show.
  //
  // Where it goes is the same effect's business. A session the emulator
  // draws into a tab shows it on the page, in the place the emulator offers
  // (`pageHud`), where it is the page's text and the page's buttons rather
  // than a few pixels of the view; anything else, a headset's session or
  // the page's own scene, in the scene, on the camera.
  useEffect(
    () => {
      if (!controls.visible.get()) {
        return;
      }
      const place = pageHud.get();
      if (place && getXRSession(ctx)) {
        useEffects(place, [pageChildren(PageReadout(controls))]);
        return;
      }
      useEffects(getCamera(ctx), [children(Panel(ctx, controls))]);
    },
    { name: "diagnostics" },
  );
}

/**
 * The rate a session says it runs at, or null where it does not say: outside
 * a session, and in runtimes without `XRSession.frameRate`.
 *
 * @param {XRSession | null} session
 * @returns {number | null}
 */
function displayRate(session) {
  const rate = /** @type {{ frameRate?: number } | null} */ (session)?.frameRate;
  return typeof rate === "number" && rate > 0 ? rate : null;
}
