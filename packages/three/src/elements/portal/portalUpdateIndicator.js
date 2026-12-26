import * as THREE from "three";
import { frameFor, getBorderBoxSize, measureClientRect } from "justdom-mirror";
import { noteStructureChange } from "../../structureChanges.js";
import { markMoved, matrixWithin } from "../place.js";
import { findMarkedSurface, registerSurfaceProperties } from "./surfaceStyle.js";
import { createUpdateIndicator, UPDATE_PROPERTIES } from "./updateIndicator.js";

/**
 * @import {PortalState} from './portalState.js';
 * @import {UpdateIndicatorOptions} from './updateIndicator.js';
 */

/**
 * The box the indicator is drawn round: the panel's surface, as last
 * committed.
 *
 * @typedef {object} SurfaceBox
 * @property {HTMLElement} element
 * @property {boolean} marked Whether the page marked it, or it is the root
 *   for want of one that is.
 * @property {number} width
 * @property {number} height
 */

/**
 * Put an update indicator on a loaded panel: told by the pump's
 * `afterTick` whether each tick left the update unfinished, it begins at
 * the first tick that did, follows the share of the update read so far,
 * and ends at the tick that commits. It draws on frames of its own, so it
 * moves while the panel's channel holds the update back.
 *
 * Only a click makes an update one to show: the player pressed something and
 * waits to see it answered, and nobody waits for a hover, a timer or data
 * that arrived. A click counts for the update it began. One that lands while
 * an update is being read is read in with it, and that counts from the
 * click. A click is spent when an update lands, and in the first frame after
 * it that finds the pump with nothing queued: its handlers and the mutation
 * observer have run by then, so it began nothing, and what comes later is
 * not its own.
 *
 * What counts as read: the panel's channel counts the queued effects it
 * still has to read (`UpdateChannel.coldCount`), and the pump the nodes it
 * still has to build. Both fall as the update is read; the most the two
 * have added up to in this update is the whole of it.
 *
 * What it is drawn round is the panel's surface (`surfaceStyle.js`) as the
 * player sees it, not as the page has it: during an atomic update the page
 * is already ahead. So the surface is looked up and sized at each commit, and
 * its place is read off the object the panel drew for it, on each frame the
 * indicator draws, which follows a transform animating outside the channel
 * too. Once the indicator is up it stays with the surface it came up round,
 * through commits that resize it, and a surface the commit replaced leaves it
 * where it was. The style is the page's own, which is the update's.
 *
 * @param {PortalState} state
 * @param {UpdateIndicatorOptions} options
 * @param {"world" | "overlay" | "hud"} layer
 */
export function bindUpdateIndicator(state, options, layer) {
  registerSurfaceProperties(UPDATE_PROPERTIES);
  const root = state.containerElement;
  const toPanel = new THREE.Matrix4();
  const scratch = new THREE.Matrix4();

  /**
   * Read the surface into a box that is kept, since a panel may commit on
   * every frame.
   *
   * @param {SurfaceBox} out
   */
  const measure = (out) => {
    const found = findMarkedSurface(root);
    const drawn = found !== null && (found === root || isDrawn(found));
    const element = drawn ? found : root;
    const { width, height } = getBorderBoxSize(element);
    out.element = element;
    out.marked = drawn;
    out.width = width;
    out.height = height;
  };

  /**
   * Where a surface other than the root is drawn, or null while it is not.
   *
   * @param {HTMLElement} element
   */
  const placeOf = (element) => {
    const object = state.nodeToObject.get(element);
    return object ? matrixWithin(object, state.containerObject, scratch) : null;
  };

  /**
   * Whether the player sees the surface. One the page hides with
   * `display: none` still has an object, of no size.
   *
   * @param {HTMLElement} element
   */
  const isDrawn = (element) => {
    const { width, height } = getBorderBoxSize(element);
    return width > 0 && height > 0 && placeOf(element) !== null;
  };

  /** The surface as last committed, and the one the indicator is round. */
  const committed = { element: root, marked: false, width: 0, height: 0 };
  measure(committed);
  const framed = { ...committed };

  const layout = () => {
    if (framed.element === root) {
      toPanel.identity();
    } else {
      const place = placeOf(framed.element);
      if (place) {
        toPanel.copy(place);
      }
    }
    indicator.layout(framed.width, framed.height, toPanel);
  };

  const indicator = createUpdateIndicator(options, () => {
    Object.assign(framed, committed);
    layout();
    const { element, marked, width } = framed;
    // Not the cached read, which would tie the indicator to the panel's
    // channel, and that is what it is drawn outside of.
    return { style: element.isConnected ? window.getComputedStyle(element) : null, marked, width };
  });
  if (layer !== "world") {
    state.layerOrder.holdInSlot(indicator.object);
  }
  state.containerObject.add(indicator.object);
  noteStructureChange(state.containerObject);
  markMoved(indicator.object);

  /** Whether a click came that is not spent. */
  let pressed = false;
  /** Where it landed, which only the `press` look asks. */
  let press = /** @type {{ x: number, y: number } | null} */ (null);
  const ringsPresses = options.look === "press";
  /** @type {(() => void) | null} */
  let stopWatching = null;
  let disposed = false;
  // Asked for in a microtask: a click may be dispatched inside a frame, and
  // that frame could come round to the check before the mutation observer has
  // been told what the click changed.
  const watchClick = () => {
    if (disposed) {
      return;
    }
    stopWatching ??= state.requestFrames(() => {
      stopWatching?.();
      stopWatching = null;
      // With the pump queued, the tick that lands its work spends the click.
      if (!state.pumpQueued) {
        pressed = false;
      }
    });
  };
  /** @param {Event} event */
  const onClick = (event) => {
    pressed = true;
    queueMicrotask(watchClick);
    const target = event.target;
    if (!ringsPresses || !(target instanceof Element)) {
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
    };
  };
  state.containerElement.addEventListener("click", onClick, true);

  /** The most the update's work has added up to so far. */
  let whole = 0;

  /** @type {(() => void) | null} */
  let stopFrames = null;
  const draw = () => {
    layout();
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
        measure(committed);
        if (committed.element === framed.element) {
          Object.assign(framed, committed);
        }
        // A click whose update landed in one tick is not the next one's.
        pressed = false;
      }
      if (state.loading.get()) {
        return;
      }
      if (settled) {
        indicator.end();
        return;
      }
      if (!indicator.isPending()) {
        if (!pressed) {
          return;
        }
        indicator.begin(performance.now(), press);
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
      disposed = true;
      stopWatching?.();
      stopWatching = null;
      stopFrames?.();
      stopFrames = null;
      state.containerElement.removeEventListener("click", onClick, true);
      indicator.dispose();
    },
  };
}
