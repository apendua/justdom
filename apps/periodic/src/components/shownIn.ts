import { style } from "justdom-core";
import type { Mode } from "../looks";
import type { TableState } from "../store/TableState";

/**
 * Show an element only while `mode` is the view that is on. A part of the
 * card that differs from view to view is built for every view once, with
 * this on each version, so a change of view flips `display` on two of them
 * instead of taking one subtree down and building another.
 *
 * In a headset session that is what lets the new view show soon: the panel
 * builds new elements a few at a time under its frame budget and shows a
 * change only once all of it is built, and on a Quest 3 rebuilding the
 * dial and the legend kept the old view up for about 0.4 s, against about
 * 0.1 s without.
 */
export function shownIn(state: TableState, mode: Mode) {
  return style("display", () => (state.mode === mode ? "" : "none"));
}
