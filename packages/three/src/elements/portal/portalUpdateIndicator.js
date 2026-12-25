import { frameFor, getBorderBoxSize, measureClientRect } from "justdom-mirror";
import { noteStructureChange } from "../../structureChanges.js";
import { markMoved } from "../place.js";
import { createUpdateIndicator } from "./updateIndicator.js";

/**
 * @import {PortalState} from './portalState.js';
 * @import {UpdateIndicatorOptions} from './updateIndicator.js';
 */

/**
 * How long a click may come before the update it started, in
 * milliseconds, and still be the press the `press` look rings. A click
 * runs its handlers in the frame it lands in, and the first tick that
 * finds the update unfinished is the next one. Counted from the click,
 * which is what the page acts on, so a press held long is still rung.
 */
const PRESS_WINDOW = 500;

/**
 * Put an update indicator on a loaded panel: told by the pump's
 * `afterTick` whether each tick left the update unfinished, it begins at
 * the first tick that did, follows the share of the update read so far,
 * and ends at the tick that commits. It draws on frames of its own, so it
 * moves while the panel's channel holds the update back.
 *
 * What counts as read: the panel's channel counts the queued effects it
 * still has to read (`UpdateChannel.coldCount`), and the pump the nodes it
 * still has to build. Both fall as the update is read; the most the two
 * have added up to in this update is the whole of it.
 *
 * @param {PortalState} state
 * @param {UpdateIndicatorOptions} options
 * @param {"world" | "overlay" | "hud"} layer
 */
export function bindUpdateIndicator(state, options, layer) {
  const indicator = createUpdateIndicator(options);
  if (layer !== "world") {
    state.layerOrder.holdInSlot(indicator.object);
  }
  state.containerObject.add(indicator.object);
  noteStructureChange(state.containerObject);
  markMoved(indicator.object);

  /** The size the panel was drawn at when it last committed. */
  let committed = getBorderBoxSize(state.containerElement);

  /** Where the last click landed, and when. Only the `press` look asks. */
  let press = /** @type {{ x: number, y: number, at: number } | null} */ (null);
  const ringsPresses = options.look === "press";
  /** @param {Event} event */
  const onClick = (event) => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    // In the panel's layout px, which is what the indicator is drawn in,
    // whatever transforms or scales the panel's root on the page.
    const frame = frameFor(state.containerElement);
    const box = measureClientRect(target, frame);
    const panel = measureClientRect(state.containerElement, frame);
    press = {
      x: box.left + box.width / 2 - panel.left,
      y: box.bottom - panel.top,
      at: performance.now(),
    };
  };
  if (ringsPresses) {
    state.containerElement.addEventListener("click", onClick, true);
  }

  /** The most the update's work has added up to so far. */
  let whole = 0;

  /** @type {(() => void) | null} */
  let stopFrames = null;
  const draw = () => {
    indicator.layout(committed.width, committed.height);
    if (!indicator.tick(performance.now())) {
      stopFrames?.();
      stopFrames = null;
    }
  };

  return {
    /**
     * The pump's tick ended, with the update landed (`settled`) or not.
     *
     * @param {boolean} settled
     */
    afterTick(settled) {
      if (settled) {
        // The mount's own commit included, so the first update has the
        // size to draw at.
        committed = getBorderBoxSize(state.containerElement);
        // A click whose update landed in one tick is not the next one's.
        press = null;
      }
      if (state.loading.get()) {
        return;
      }
      const now = performance.now();
      if (settled) {
        indicator.end(now);
        return;
      }
      if (!indicator.isPending()) {
        const recent = press && now - press.at < PRESS_WINDOW ? press : null;
        indicator.begin(now, recent);
        press = null;
        whole = 0;
        stopFrames ??= state.requestFrames(draw);
      }
      const channel = state.channel;
      const nodes = state.pump?.queuedNodes() ?? 0;
      const left = nodes + (channel?.coldCount ?? 0);
      whole = Math.max(whole, nodes + (channel?.pendingCount ?? 0));
      indicator.progress(whole > 0 ? 1 - left / whole : 0);
    },

    /** The panel is coming down. */
    dispose() {
      stopFrames?.();
      stopFrames = null;
      state.containerElement.removeEventListener("click", onClick, true);
      indicator.dispose();
    },
  };
}
