import ReactiveNode from "./Node.js";
import { CLEAN, DIRTY } from "./core.js";

/**
 * A bare tracking scope: something that remembers what a function read and
 * passes on the news when any of it changes.
 *
 * Neither an input, a transformation nor an output — it has no value at all —
 * so it sits outside the three-way split the rest of this library is built
 * on. Two things want it anyway.
 *
 * A **relay**: a node standing in for a foreign source so that the source can
 * be shared, filtered or cached before the graph depends on it. That is what
 * `memoizeDependency` builds. The per-key dependencies of a `ReactiveMap`
 * are relays with no source at all, which the map invalidates itself (see
 * `KeyRelays`). A relay has no value, so it announces every invalidation and bumps
 * its version each time — a dependent resolving a `CHECK` against it must
 * conclude "changed", because there is nothing to compare.
 *
 * A **listener wrapper**: an event handler whose reactive reads should be
 * tracked and released with the listener, rather than leaking into whatever
 * happened to be evaluating when the event arrived.
 */
export class Computation extends ReactiveNode {
  /**
   * Run `fn(argument)` as this scope's evaluation, and consider the scope
   * settled afterwards so that the next invalidation is announced afresh.
   *
   * `track` comes through here too, so this covers both ways in.
   *
   * @template A, T
   * @param {(argument: A) => T} fn
   * @param {A} argument
   * @param {boolean} [keepCleanups]
   * @returns {T}
   */
  trackCall(fn, argument, keepCleanups) {
    try {
      return super.trackCall(fn, argument, keepCleanups);
    } finally {
      this.state = CLEAN;
    }
  }

  /**
   * Announce every invalidation, whatever colour it arrived in.
   *
   * The base class takes a state because it has a value to protect: a second
   * invalidation can pass in silence, since the value is what dependents will
   * compare against. This has nothing for them to compare, so silence would
   * read as "nothing changed" — hence no parameter, and `DIRTY` every time.
   *
   * @returns {void}
   */
  markStale() {
    this.version += 1;
    this.state = DIRTY;
    this.invalidateDependents(DIRTY);
  }

  /**
   * Announce an invalidation nobody upstream asked for.
   *
   * @returns {void}
   */
  invalidate() {
    this.markStale();
  }
}

export default Computation;
