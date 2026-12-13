import { Derived } from "justdom-signal";

/**
 * Count every reactive evaluation in the process from now on. `trackCall`
 * is the one funnel every evaluation goes through, since it opens the scope
 * a run's reads are recorded against, and it lives on the base class
 * every signal and derived shares: `track` calls it, and a `Derived` calls
 * it directly. Patching `run` instead, which is not a method of anything,
 * once counted 0 everywhere, which looks exactly like a portal that costs
 * nothing. Set `count` to 0 to start over, and give `trackCall` back with
 * `restore`, in a `finally`.
 *
 * @returns {{ count: number, restore: () => void }}
 */
export function countEvaluations() {
  /** @type {any} */
  const node = Object.getPrototypeOf(Derived.prototype);
  const track = node.trackCall;
  if (typeof track !== "function") {
    throw new Error("Cannot count evaluations: the reactive node has no `trackCall`.");
  }
  const counter = {
    count: 0,
    restore() {
      node.trackCall = track;
    },
  };
  /**
   * @this {unknown}
   * @param {...unknown} args
   * @returns {unknown}
   */
  node.trackCall = function countingTrack(...args) {
    counter.count += 1;
    return track.apply(this, args);
  };
  return counter;
}
