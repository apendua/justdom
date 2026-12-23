import { style } from "justdom-core";
import type { Mode } from "../looks";
import type { TableState } from "../store/TableState";

/**
 * Show an element only while `mode` is the view that is on. A part of the
 * card that differs from view to view is built for every view once, with
 * this on each version, so a change of view flips `display` on two of them
 * instead of taking one subtree down and building another.
 *
 * In a headset session that keeps the frames after a press short, since the
 * panel has no elements to build for the switch. On a Quest 3 the 95th
 * percentile frame fell from 12 ms to 7. The new view shows no sooner, about
 * 1.2 s after the press: the panel does not finish re-reading the tiles in
 * the second it allows itself, and then reads the rest in one long frame
 * (`MAX_COMMIT_WAIT` in justdom-three's `portalPump.js`).
 */
export function shownIn(state: TableState, mode: Mode) {
  return style("display", () => (state.mode === mode ? "" : "none"));
}
