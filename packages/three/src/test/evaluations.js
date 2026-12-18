import { Computation, Derived, Effect, Signal } from "justdom-signal";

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

/**
 * Count, from now on, the nodes a change marks stale and the staleness checks
 * it costs. An evaluation is the work a node does once it is asked; marking
 * is what reaches it before anyone asks, and a node marked and then found
 * current costs a check and no evaluation, so `countEvaluations` misses it.
 *
 * `marked` counts a node each time it goes from clean to stale. `markStale`
 * is patched on every class that defines its own: the base node, `Effect`
 * and `Computation`, none of which calls another's, so a node is counted
 * once a mark. A subclass whose `markStale` called up to the base one would
 * be counted twice, and would need a guard here.
 * `checks` counts calls of `hasStaleDependencies`, the question a node marked
 * `CHECK` asks of its dependencies before it decides whether to evaluate.
 * Set both to 0 to start over, and give the methods back with `restore`.
 *
 * @returns {{ marked: number, checks: number, restore: () => void }}
 */
export function countMarking() {
  /** @type {any} */
  const node = Object.getPrototypeOf(Derived.prototype);
  /** @type {Array<{ owner: any, markStale: Function }>} */
  const patched = [];
  const hasStaleDependencies = node.hasStaleDependencies;
  if (typeof node.markStale !== "function" || typeof hasStaleDependencies !== "function") {
    throw new Error(
      "Cannot count marking: the reactive node has no `markStale` or `hasStaleDependencies`.",
    );
  }
  const counter = {
    marked: 0,
    checks: 0,
    restore() {
      for (const { owner, markStale } of patched) {
        owner.markStale = markStale;
      }
      node.hasStaleDependencies = hasStaleDependencies;
    },
  };
  // A signal is never stale, so a new one reads the state a clean node has
  // (`CLEAN`, which justdom-signal does not export).
  const clean = /** @type {any} */ (Signal.of(0)).state;
  for (const owner of [node, Effect.prototype, Computation.prototype]) {
    if (!Object.hasOwn(owner, "markStale")) {
      continue;
    }
    const markStale = owner.markStale;
    patched.push({ owner, markStale });
    /**
     * @this {{ state: number }}
     * @param {...unknown} args
     * @returns {unknown}
     */
    owner.markStale = function countingMarkStale(...args) {
      const wasClean = this.state === clean;
      try {
        return markStale.apply(this, args);
      } finally {
        if (wasClean && this.state !== clean) {
          counter.marked += 1;
        }
      }
    };
  }
  /**
   * @this {unknown}
   * @returns {boolean}
   */
  node.hasStaleDependencies = function countingHasStaleDependencies() {
    counter.checks += 1;
    return hasStaleDependencies.call(this);
  };
  return counter;
}
