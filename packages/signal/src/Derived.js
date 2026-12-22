import ReactiveNode, { runCleanups } from "./Node.js";
import { Signal } from "./Signal.js";
import {
  CLEAN,
  CHECK,
  DIRTY,
  CircularDependencyError,
  NoValueError,
  activeComputation,
  addDependency,
  gateStats,
  holdCleanups,
  resource,
} from "./core.js";
import { updateQueue } from "./scheduler.js";

/**
 * @import {Subscribable} from "./subscribable.js";
 * @import UpdateChannel from "./UpdateChannel.js";
 */

/**
 * What an evaluation is handed: the previous value, and the node's own
 * failure channel.
 *
 * `fail` is for work the evaluation *starts* rather than does — a node that
 * mounts a resource on the way through and holds it open with `onCleanup`
 * (`stylesheet.js` in `justdom-core` mounts a `<style>` element exactly
 * like this). Such work can die after the evaluation returned, with no stack
 * left to throw into, and `fail` is where that news goes: the node fails,
 * terminally, the way a foreign source erroring fails it. It is passed in
 * rather than reached for so that an inline evaluation does not have to close
 * over the node it is a part of.
 *
 * Called while the evaluation is still on the stack, it does *not* fail the
 * node — failing a node mid-evaluation disconnects it under the very run
 * that is rebuilding it, running the previous run's teardowns out of turn
 * and parking the current run's on a node nothing reads again. And it does
 * not throw either, because the caller is usually a foreign source's
 * `error` observer, and a source's teardown bookkeeping does not survive an
 * observer that throws. Instead the failure is set aside, and the evaluation
 * fails with it once it unwinds — the same place a thrown one lands: the
 * pull path, non-terminal, with the reader told synchronously.
 *
 * @template T
 * @typedef {object} EvaluationContext
 * @property {() => T} getValue the previous value, if there is one
 * @property {() => boolean} hasValue
 * @property {(err: unknown) => void} fail report that something this value
 *   was computed from has died. After the evaluation has returned: the node
 *   fails, terminally. During it: the evaluation itself fails, exactly as if
 *   it had thrown.
 */

/**
 * Options a `Derived` used to take, and what to do instead.
 *
 * Both were about *scheduling*, and a `Derived` no longer has a schedule: it
 * produces a value when somebody asks and there is nothing to defer. Ignoring
 * them in silence would leave a caller with a node that computes on demand
 * where they asked for one that waits for a frame — a difference nothing
 * would report.
 *
 * @type {Record<string, string>}
 */
const REMOVED_OPTIONS = {
  channel:
    "a `Derived` has no schedule to put in a channel. Move the work that has to " +
    "wait for the channel into an `Effect`, which takes `channel`.",
  deferred:
    "a `Derived` is already deferred — it computes when it is read, and never " +
    "before. `Effect` takes `deferred` if a first run should wait for its channel.",
};

/**
 * What a `Derived` holds when it holds no value. The value itself is held
 * rather than a box around it: a box is garbage at every recompute, and it
 * lives as long as the value it wraps, which for a value that changes every
 * few seconds is long enough to die in the old generation.
 */
const NO_VALUE = Symbol("no value");

/**
 * Complained about once per option for the life of the program: the mistake
 * is made at a call site, and a call site inside a list builds thousands of
 * nodes.
 *
 * @type {Set<string>}
 */
const warnedAboutOptions = new Set();

/**
 * @param {object} options
 * @returns {void}
 */
function warnAboutRemovedOptions(options) {
  for (const name of Object.keys(REMOVED_OPTIONS)) {
    if (!(name in options) || warnedAboutOptions.has(name)) {
      continue;
    }
    warnedAboutOptions.add(name);
    console.warn(
      new Error(
        `\`new Derived(fn, { ${name} })\` no longer does anything: ${REMOVED_OPTIONS[name]}`,
      ),
    );
  }
}

/**
 * @template T
 * @typedef {object} DerivedOptions
 * @property {(a: T, b: T) => boolean} [isEqual]
 * @property {number} [cacheTTL] how long to keep the cached value after the
 *   last reader leaves, in ms. Negative — the default — drops it there and
 *   then.
 * @property {UpdateChannel | (() => UpdateChannel | null)} [gate] make this
 *   node a gate in that channel: see "Gates" on `Derived`. A function is
 *   asked each time the clean node is marked, and `null`, or a channel that
 *   drains of its own accord, means no gate that time.
 * @property {string} [label] what a gate's resolutions are counted under in
 *   `gateStats.byLabel`, while `gateStats.counting` is on. Kept only by a
 *   gate, and only when given.
 */

/**
 * What a gate keeps, as own properties of the gate itself over the
 * prototype's defaults (set below the class), so that a node that is not a
 * gate pays no field for the feature and a gate pays no second object.
 *
 * @typedef {object} GateFields
 * @property {UpdateChannel | (() => UpdateChannel | null) | undefined} gateOption
 * @property {UpdateChannel | null} gateChannel the channel the gate is
 *   pending in, or null while it is not pending
 * @property {number} gateCall the update queue's call the count below is for
 * @property {number} gateResolutions resolutions in that call
 * @property {number} gateStep
 * @property {string | undefined} gateLabel what `gateStats.byLabel` counts
 *   it under
 * @property {(state: number) => void} markStale
 */

/**
 * @param {unknown} node
 * @returns {GateFields}
 */
function fieldsOf(node) {
  return /** @type {GateFields} */ (node);
}

/**
 * Count one resolution of a gate under its label in `gateStats.byLabel`,
 * and whether its value moved.
 *
 * @param {string | undefined} label
 * @param {boolean} moved
 * @returns {void}
 */
function countResolution(label, moved) {
  const key = label ?? "";
  let counts = gateStats.byLabel.get(key);
  if (!counts) {
    counts = { resolved: 0, moved: 0 };
    gateStats.byLabel.set(key, counts);
  }
  counts.resolved += 1;
  if (moved) {
    counts.moved += 1;
  }
}

/**
 * `markStale` for a gate, which holds the mark (see "Gates" on `Derived`).
 * One function shared by every gate, put on each over the prototype's, so
 * that a node that is not a gate marks through the same code it always
 * has: marking is the walk every write makes.
 *
 * @this {Derived<any>}
 * @param {number} state
 * @returns {void}
 */
function markGate(state) {
  if (this.state >= state) {
    return;
  }
  if (this.state !== CLEAN) {
    // Pending already, or holding nothing to be clean about: the mark that
    // made it so was told, or held, then.
    this.state = state;
    return;
  }
  const gate = fieldsOf(this);
  const option = gate.gateOption;
  const channel = typeof option === "function" ? option() : (option ?? null);
  if (channel === null || !channel.drainsOnDemand) {
    ReactiveNode.prototype.markStale.call(this, state);
    return;
  }
  this.state = state;
  gate.gateChannel = channel;
  updateQueue.enqueueGate(this, channel);
}

/**
 * @param {UpdateChannel} channel
 * @returns {UpdateChannel}
 */
function onDemandChannel(channel) {
  if (!channel.drainsOnDemand) {
    throw new TypeError(
      `A gate's channel must drain on demand (a \`trigger\`, or \`manual\`), and ` +
        `"${channel.name}" drains of its own accord: its gates would have to resolve at the ` +
        `end of every write.`,
    );
  }
  return channel;
}

/**
 * A transformation: a value computed from other values, remembered until one
 * of them moves.
 *
 * Lazy, and that is the whole design. A `Derived` does not recompute when its
 * inputs change; it is *marked*, and it recomputes the next time somebody
 * reads it — which may be never, if nothing downstream cares any more.
 *
 * Reading one resolves its dependencies first, so a read returns a value
 * computed from inputs that are themselves current. That is where the
 * ordering of this library lives: not in a schedule, but in the call stack of
 * a read. Nothing has to know how deep a node sits, or be able to see through
 * whatever an application wrapped it in, because nothing is being sorted.
 *
 * The evaluation function must be **pure**. It runs at times nobody chose,
 * possibly more than once, possibly not at all. Anything that should happen
 * on a schedule, or that touches the world, is an `Effect`.
 *
 * ### Gates
 *
 * A write marks everything below it at once, and an `isEqual` stops the
 * recomputation but not the marking. A node built with `gate: channel` holds
 * the mark instead: marked while clean, it tells nobody, and waits in the
 * channel's lane. The channel's pass resolves it, and only if its value
 * moved does it mark its dependents, `DIRTY`. Marking then grows with what
 * changed rather than with what sits below. The rules:
 *
 * 1. **Only the channel's pass resolves a pending gate**: its gate phase,
 *    the warm of its effects, or one of its effects run by the sweep. Any
 *    other read gets the gate's last value, and the gate stays pending. So
 *    a node below a pending gate is clean, and read from outside the channel
 *    gives its value as of the last pass, as an atomic channel's outputs do.
 * 2. **Gates above resolve first.** The pass resolves gates by level (how
 *    many gates sit above, learned at evaluation), lowest first, and before
 *    any effect of the lane runs: in its gate phase, and again before each
 *    of the lane's tasks the sweep runs, for a gate a write during the
 *    sweep marked, in this lane or another. A level learned before the
 *    node started reading a new gate is too low: the gate resolves early
 *    and once more when the gate above moves.
 * 3. **The reader that pulled it is not marked**: it reads the new value
 *    itself.
 * 4. **A gate that loses its last reader stops waiting.** Its value goes, as
 *    any `Derived`'s does, and a read of it evaluates on the spot. One kept
 *    by a `cacheTTL` is let go of by the pass without evaluating, and
 *    resolves when a reader comes back.
 *
 * A gate whose evaluation moves what it reads is marked again by its own
 * resolution. The pass gives up after 64 resolutions of one gate in one
 * call, with a `CircularDependencyError`, and the gate stays pending.
 *
 * The channel has to drain on demand: on one that drains of its own accord
 * a gate would resolve at the end of every write, which saves nothing.
 *
 * @template T
 */
export class Derived extends ReactiveNode {
  /** @type {T | typeof NO_VALUE} */
  #current = NO_VALUE;

  /**
   * The error the last evaluation threw, kept so that a repeated read is
   * answered the same way without running the function again. Cleared by the
   * next successful evaluation — unlike a node failure, which is terminal.
   *
   * @type {{ error: unknown } | null}
   */
  #error = null;

  /** @type {number} */
  #cacheTTL = -1;

  /** @type {(ctx: EvaluationContext<T>) => T} */
  #evaluate;

  /** @type {(a: T, b: T) => boolean} */
  #isEqual;

  /** @type {number} */
  #evaluations = 0;

  /** @type {boolean} */
  #evaluating = false;

  /**
   * A failure `context.fail` reported while the evaluation it was handed to
   * was still running. Picked up — and cleared — the moment that evaluation
   * unwinds, where it becomes the evaluation's own failure; see the
   * `EvaluationContext` docstring for why it is parked rather than acted on.
   *
   * @type {{ value: unknown } | null}
   */
  #pendingFailure = null;

  /** @type {EvaluationContext<T> | null} */
  #context = null;

  /**
   * @param {(ctx: EvaluationContext<T>) => T} evaluate
   * @param {((a: T, b: T) => boolean) | DerivedOptions<T>} [options]
   */
  constructor(evaluate, options = Object.is) {
    super();
    this.#evaluate = evaluate;
    if (typeof options === "function") {
      this.#isEqual = options;
    } else {
      const { isEqual = Object.is, cacheTTL = -1, gate, label } = options;
      this.#isEqual = isEqual;
      this.#cacheTTL = cacheTTL;
      if (gate !== undefined) {
        const fields = fieldsOf(this);
        fields.gateOption = typeof gate === "function" ? gate : onDemandChannel(gate);
        fields.gateChannel = null;
        fields.gateCall = 0;
        fields.gateResolutions = 0;
        fields.markStale = markGate;
        // Its own, over the prototype's zero (`gateStep` in `Node.js`).
        fields.gateStep = 1;
        if (label !== undefined) {
          fields.gateLabel = label;
        }
      }
      warnAboutRemovedOptions(options);
    }
    // Nothing has been computed yet, so there is nothing to be clean about.
    this.state = DIRTY;
  }

  /**
   * @returns {number}
   */
  resetDelay() {
    return this.#cacheTTL;
  }

  /**
   * @returns {T}
   */
  get() {
    // Registered before anything else so that a reader arriving now is on the
    // list before the node is asked whether it is holding anything open — the
    // answer decides whether it keeps what it is about to compute. Several
    // invariants depend on the order of these two steps; think before
    // changing it.
    addDependency(this);
    const current = this.#current;
    if (current !== NO_VALUE && this.state === CLEAN) {
      // The hot path, and worth spelling out rather than reaching it through
      // `isConnected()` and `updateIfNecessary()`: a cached value only exists
      // on a node that is holding its dependencies open, and `CLEAN` only
      // holds while it is current, so these two fields answer the question
      // between them. A panel reads tens of thousands of already-computed
      // values a frame.
      return current;
    }
    if (!this.isConnected()) {
      // Not connected: no subscriptions to its sources, nothing marking it
      // when they move, and therefore nothing that could keep a cached value
      // coherent. Computing afresh is the only honest answer.
      //
      // Connected-but-not-live is a different state and must not come here.
      // A `cacheTTL` window is exactly that — the last reader has gone but
      // the node is still subscribed and still holding its value — so a read
      // during one takes the ordinary cached path below. Sending it here
      // instead would run the held value's teardowns on the way in and
      // refresh the edge versions on the way out, leaving a cache whose
      // resource is disposed and whose bookkeeping claims it is current.
      const failure = this.failure;
      if (failure) {
        throw failure.value;
      }
      return this.#evaluateUncached();
    }
    return this.#resolveConnected();
  }

  /**
   * The tail of a read that has to resolve the node first: bring it up to
   * date, and answer with whatever that produced.
   *
   * A method rather than the rest of `get` because `get` is small enough for
   * the engine to inline and this is the part with no claim on being: it
   * ends in two throws, one of which allocates. Folded back in, the memoized
   * read — the one a panel does tens of thousands of times a frame — measures
   * about 3.5% slower; split out it is within 1% of the code before any of
   * this, which is the noise floor. Twelve rounds with the order of the
   * variants rotated, trimmed means: the harness favours whichever runs
   * first in a round by about 1%, so an A-then-B comparison invents a
   * difference of roughly the size being looked for.
   *
   * @returns {T}
   */
  #resolveConnected() {
    // Held until the value is in hand, not only until the node is resolved:
    // an effect the drain runs can let go of this node, which drops its value
    // on the way out of the graph.
    updateQueue.deferDrain();
    /** @type {T | typeof NO_VALUE} */
    let computed;
    try {
      this.updateIfNecessary();
      if (!this.isConnected()) {
        // Let go of while it resolved: resolving upstream disposed its last
        // reader, which dropped the cached value on the way out. The read is
        // still owed an answer, and an unconnected node's answer is computed
        // afresh, as `get` gives one that was never connected — unless it
        // was let go of by failing, which `get` answers with the failure too.
        const failure = this.failure;
        if (failure) {
          throw failure.value;
        }
        return this.#evaluateUncached();
      }
      if (this.#error) {
        throw this.#error.error;
      }
      computed = this.#current;
    } finally {
      updateQueue.resumeDrain();
    }
    if (computed === NO_VALUE) {
      // Connected, up to date as far as the state says, and holding nothing.
      // Of a node still connected after resolving, the only way to be all
      // three is to be *inside* this node's own evaluation:
      // `updateIfNecessary` settles the state to `CLEAN` before running the
      // function, so a read that comes back round from within it
      // finds a node claiming to be current that has not produced a value
      // yet. Which is a cycle, and saying so beats the `TypeError` about a
      // property of `null` that reading the value used to raise.
      //
      // Caught here rather than by moving `updateIfNecessary`'s `#evaluating`
      // guard above its own `CLEAN` return, which would look like the fix and
      // is not: resolving a `CHECK` walks edges a *previous* evaluation left
      // behind, and two nodes that read each other only under opposite
      // conditions leave exactly such an edge pointing back. That is a cycle
      // the graph had, not one it has. Only a read happening now is one it
      // still does.
      throw new CircularDependencyError();
    }
    return computed;
  }

  /**
   * The cached value, without depending on this node and without computing
   * anything. Throws if there is nothing cached.
   *
   * @returns {T}
   */
  peek() {
    const failure = this.failure;
    if (failure) {
      throw failure.value;
    }
    if (this.#error) {
      throw this.#error.error;
    }
    const current = this.#current;
    if (current === NO_VALUE) {
      throw new NoValueError("Derived has no cached value to peek at");
    }
    return current;
  }

  /**
   * How many times the evaluation function has run. For tests and
   * benchmarks — it is the number this library exists to keep small.
   *
   * @returns {number}
   */
  getEvaluations() {
    return this.#evaluations;
  }

  /**
   * Bring this node up to date, resolving whatever it depends on first.
   *
   * @returns {void}
   */
  updateIfNecessary() {
    if (this.state === CLEAN) {
      return;
    }
    const gateChannel = fieldsOf(this).gateChannel;
    if (gateChannel !== null) {
      if (!updateQueue.mayResolveGate(gateChannel)) {
        // Pending, and nobody who may resolve it is asking: the reader gets
        // the last value, as the state of everything below says it should.
        return;
      }
      this.#resolveGate(gateChannel);
      return;
    }
    if (this.#evaluating) {
      throw new CircularDependencyError();
    }
    // Held while this node resolves, upstream and its own run alike, so that
    // a signal written on the way drains once the value is in hand.
    updateQueue.deferDrain();
    try {
      this.#resolve();
    } finally {
      updateQueue.resumeDrain();
    }
  }

  /**
   * Whether this gate is waiting for its channel's pass.
   *
   * @returns {boolean}
   */
  get gatePending() {
    return fieldsOf(this).gateChannel !== null;
  }

  /**
   * How many gates sit above this node, itself included: see `gateLevel` in
   * `Node.js`. For the update queue's buckets, and for tests.
   *
   * @returns {number}
   */
  levelOfGates() {
    return /** @type {{ gateLevel: number }} */ (/** @type {unknown} */ (this)).gateLevel;
  }

  /**
   * Count one more resolution of this gate in the update queue's call
   * `call`, and answer how many there have been in it.
   *
   * @param {number} call
   * @returns {number}
   */
  countResolution(call) {
    const gate = fieldsOf(this);
    if (gate.gateCall !== call) {
      gate.gateCall = call;
      gate.gateResolutions = 0;
    }
    gate.gateResolutions += 1;
    return gate.gateResolutions;
  }

  /**
   * Resolve this gate from its channel's gate phase. A failure is kept by the
   * node and delivered to its next reader, as `Effect.warm` leaves it.
   *
   * @returns {void}
   */
  resolveGate() {
    const gateChannel = fieldsOf(this).gateChannel;
    if (gateChannel === null) {
      return;
    }
    if (!this.isLive()) {
      // Nobody reads it any more, but it still has a value: a `cacheTTL`
      // keeps one after the last reader leaves. It stops waiting without
      // evaluating, stays marked, and a reader that comes back resolves it.
      fieldsOf(this).gateChannel = null;
      updateQueue.gateLeft(gateChannel);
      return;
    }
    try {
      this.#resolveGate(gateChannel);
    } catch {
      // Kept by the node, delivered by the read.
    }
  }

  /**
   * Resolve this pending gate, and tell its dependents if its value moved:
   * all of them but the node evaluating, if it is one, which pulled the gate
   * by reading it and gets the new value from that read. Marked, it would
   * run again for a value it already has. The gate phase runs before a
   * lane's warm, so the warm of an effect meets a pending gate only if
   * something marked the gate during that warm, and then the effect goes
   * cold and waits for the next pass, as an effect cooled mid-warm does.
   *
   * @param {UpdateChannel} gateChannel
   * @returns {void}
   */
  #resolveGate(gateChannel) {
    if (this.#evaluating) {
      throw new CircularDependencyError();
    }
    fieldsOf(this).gateChannel = null;
    updateQueue.gateLeft(gateChannel);
    gateStats.resolutions += 1;
    const version = this.version;
    updateQueue.deferDrain();
    try {
      this.#resolve();
      const moved = this.version !== version;
      if (gateStats.counting) {
        countResolution(fieldsOf(this).gateLabel, moved);
      }
      if (moved && this.isConnected()) {
        if (gateStats.counting) {
          gateStats.crossings += this.countOutside(gateChannel);
        }
        this.invalidateDependents(DIRTY, activeComputation);
      }
    } finally {
      updateQueue.resumeDrain();
    }
  }

  /**
   * The body of `updateIfNecessary`, with the drain held.
   *
   * @returns {void}
   */
  #resolve() {
    if (!this.isConnected()) {
      // A value is cached only while this node holds its dependencies open
      // (`onDisconnect` lets go of it), and one computed now would keep
      // teardowns nobody will run. A reader gets its value from `get()`,
      // which computes afresh; the only callers that land here are
      // dependents that have let go of this node partway through resolving
      // it — an effect disposed by something else it reads — and a plain
      // read whose resolution disposed the node's last reader, which
      // `#resolveConnected` then answers uncached.
      return;
    }
    const stale = this.state === DIRTY || this.hasStaleDependencies();
    if (!this.isConnected()) {
      // Let go of by its last reader while asking upstream: see above.
      return;
    }
    if (!stale) {
      // Asked upstream rather than assuming, and every dependency came back
      // at the version last seen. Nothing really moved, so this node keeps
      // its value — which is how an `isEqual` that swallows a change stops
      // the change from travelling any further.
      this.state = CLEAN;
      return;
    }
    // Marked clean *before* running, not after. A dependency can be marked
    // while this node is evaluating — a foreign source attached on the way up
    // and firing, most plausibly — and a write of `CLEAN` after the fact
    // would swallow it, leaving a node that believes it is current and never
    // asks again.
    this.state = CLEAN;
    this.#recompute();
  }

  /**
   * This node's teardowns, on the way out of the graph: the one path a
   * `Derived` takes to them that is not a recompute. Under a warm it is
   * reached by a node losing its last reader — an item dropped from a list a
   * parent maps over — and the parent's previous value, which the warm has
   * set aside, still holds what these free until the sweep. So they are set
   * aside with it, rather than run while an effect is still drawing with
   * them. An effect's own teardowns are not: nothing holds an effect's value
   * but the effect.
   *
   * @returns {void}
   */
  cleanup() {
    const cleanups = this.detachCleanups();
    if (cleanups.length > 0 && !holdCleanups(cleanups)) {
      runCleanups(cleanups);
    }
  }

  /**
   * @returns {void}
   */
  onDisconnect() {
    this.#current = NO_VALUE;
    this.#error = null;
    this.state = DIRTY;
    const gate = fieldsOf(this);
    if (gate.gateChannel !== null) {
      // With no value there is no last value to answer with, and nobody left
      // to tell: the gate stops waiting.
      updateQueue.gateLeft(gate.gateChannel);
      gate.gateChannel = null;
    }
  }

  /**
   * @returns {void}
   */
  #recompute() {
    const previous = this.#current;
    // Set aside rather than run. Which set of teardowns is owed depends on
    // which *value* ends up being the node's, and that is not known until the
    // new one has been built and compared — see below.
    const previousCleanups = this.detachCleanups();
    /** @type {T | typeof NO_VALUE} */
    let computed = NO_VALUE;
    /** @type {{ error: unknown } | null} */
    let failure = null;
    this.#evaluating = true;
    this.#evaluations += 1;
    try {
      const value = this.trackCall(this.#evaluate, this.#getContext(), true);
      if (this.#pendingFailure) {
        // The run reported a failure through `context.fail` while it was
        // still on the stack. Thrown here, after `track` has settled its
        // bookkeeping, so it takes exactly the path a throw from the body
        // takes: the failure branch below, with both sets of cleanups owed
        // and the reader told synchronously. The value the run also produced
        // is discarded — it was computed from something already dead.
        throw this.#pendingFailure.value;
      }
      computed = value;
    } catch (err) {
      failure = { error: err };
    } finally {
      this.#evaluating = false;
      this.#pendingFailure = null;
    }

    if (failure) {
      // Nothing survives: there is no new value and the old one is no longer
      // this node's. Both sets are owed — whatever the failed run managed to
      // register on its way down, and whatever the value it was replacing
      // was holding open.
      const abandoned = this.detachCleanups();
      this.#current = NO_VALUE;
      // A value turning into an error is a change like any other, and so is
      // one error turning into a different one: whoever reads this node needs
      // to hear about it. Only failing again with the error already held is
      // no change — and that one has to be checked rather than assumed, or a
      // node that keeps failing differently would leave its dependents
      // resolving a `CHECK` against an unmoved version and re-throwing the
      // first error for ever.
      if (!this.#error || previous !== NO_VALUE || !Object.is(this.#error.error, failure.error)) {
        this.version += 1;
      }
      this.#error = failure;
      runCleanups(abandoned);
      // The old value outlives the failure exactly as it would a success, for
      // as long as a warm's effects are still holding it.
      if (!holdCleanups(previousCleanups)) {
        runCleanups(previousCleanups);
      }
      return;
    }

    this.#error = null;
    const result = /** @type {T} */ (computed);
    if (previous !== NO_VALUE && this.#isEqual(previous, result)) {
      // The cutoff. Nothing downstream is told, and every `CHECK` below
      // resolves back to `CLEAN` without running.
      //
      // The value that survives it is the one already held, not the one just
      // built: `isEqual` is the author saying the two are interchangeable,
      // and the held one is what every dependent is already holding a
      // reference to, so it is the one that has to stay valid. Which makes
      // the *new* run the one to undo.
      //
      // That is what lets a `Derived` memoize an expensive resource. A node
      // that builds a texture and disposes it through `onCleanup`, with an
      // `isEqual` that compares whatever the texture is built from, keeps the
      // texture it has and throws away the rebuild — rather than swapping a
      // live handle for a dead one behind its readers' backs.
      const rebuild = this.detachCleanups();
      this.restoreCleanups(previousCleanups);
      runCleanups(rebuild);
      return;
    }

    this.#current = result;
    this.version += 1;
    // The old value is out of the graph now, so what it was holding open can
    // go. After the new one exists rather than before: an evaluation that
    // throws then leaves the old resource intact instead of having destroyed
    // it on the way to failing. Unless a warm is resolving it: the effects
    // that read it go on holding the old value until the sweep, so what it
    // holds open goes when the sweep has run — see `holdCleanups`.
    if (!holdCleanups(previousCleanups)) {
      runCleanups(previousCleanups);
    }
  }

  /**
   * @returns {T}
   */
  #evaluateUncached() {
    if (this.#evaluating) {
      throw new CircularDependencyError();
    }
    this.#evaluating = true;
    this.#evaluations += 1;
    // Held as in `updateIfNecessary`, and resumed once this node is no
    // longer evaluating, so a reader the drain runs does not take it for a
    // cycle.
    updateQueue.deferDrain();
    try {
      const value = this.trackCall(this.#evaluate, this.#getContext());
      if (this.#pendingFailure) {
        // Same conversion as `#recompute`'s: a failure the run reported
        // while still on the stack is the run's own failure, thrown to the
        // reader once it has unwound.
        throw this.#pendingFailure.value;
      }
      return value;
    } finally {
      this.#evaluating = false;
      this.#pendingFailure = null;
      updateQueue.resumeDrain();
    }
  }

  /**
   * @returns {EvaluationContext<T>}
   */
  #getContext() {
    if (!this.#context) {
      this.#context = new Derived.#Context(this);
    }
    return this.#context;
  }

  /**
   * The context an evaluation is handed: one object per node, whose three
   * functions are made the first time each is read. Most evaluations take
   * no argument, and a node built for one of those then holds one small
   * object rather than an object and three closures. Getters rather than
   * prototype methods, so that a destructured `({ fail }) => …` still gets
   * a function bound to its node.
   */
  static #Context = class {
    /** @type {Derived<any>} */
    #node;

    /** @type {(() => any) | undefined} */
    #getValue;

    /** @type {(() => boolean) | undefined} */
    #hasValue;

    /** @type {((err: unknown) => void) | undefined} */
    #fail;

    /** @param {Derived<any>} node */
    constructor(node) {
      this.#node = node;
    }

    get getValue() {
      const node = this.#node;
      return (this.#getValue ??= () => {
        const current = node.#current;
        if (current === NO_VALUE) {
          throw new NoValueError("Derived has not been evaluated yet");
        }
        return current;
      });
    }

    get hasValue() {
      const node = this.#node;
      return (this.#hasValue ??= () => node.#current !== NO_VALUE);
    }

    get fail() {
      const node = this.#node;
      return (this.#fail ??= (err) => {
        if (node.#evaluating) {
          node.#pendingFailure = node.#pendingFailure ?? { value: err };
          return;
        }
        node.fail(err);
      });
    }
  };

  /**
   * @template TValue
   * @param {(ctx: EvaluationContext<TValue>) => TValue} fn
   * @returns {Derived<TValue>}
   */
  static of(fn) {
    return new Derived(fn);
  }

  /**
   * A `Derived` fed by work that runs for as long as the node is live.
   *
   * The escape hatch for a value that the graph cannot compute — one that
   * arrives from outside, later, possibly many times. `start` runs when the
   * first reader arrives and its teardown runs when the last one leaves, and
   * the context it is handed is the *only* way in: `setValue` lands a value,
   * `fail` ends the node.
   *
   * Nothing here bends the node's contract, because the value lands through
   * a `Signal` the node reads. A read before the first `setValue` throws
   * `NoValueError` — "not yet", which an effect answers by waiting — so a
   * read never has to block on work that has not finished. A `setValue` is
   * an ordinary write: it batches, it invalidates through the normal edge,
   * and the node's own `isEqual` still decides whether dependents hear about
   * it. Dormancy tears the work down, and the next reader starts it afresh —
   * which is why `start` is a function and not a subscription taken here and
   * now; the last value landed stays behind meanwhile, answering an early
   * reader until the restarted work brings fresh news, which is the bargain
   * `from` has always struck. And `fail` is `ReactiveNode`'s `fail`:
   * terminal, the way a source that died is terminal.
   *
   * A `start` that throws on the way in fails the node the same way — the
   * first reader is told, synchronously.
   *
   * This is `from` generalised from "an observable" to "anything that can
   * call two functions": a WebSocket handler, a `ResizeObserver`, a promise
   * chain. If what feeds the node is already an observable, `from` says so
   * more directly.
   *
   * @template TValue
   * @typedef {object} LiveContext
   * @property {(value: TValue) => void} setValue land a value: readers are
   *   invalidated through the ordinary write path, and the next read returns
   *   it.
   * @property {(err: unknown) => void} fail end the node, terminally, the
   *   way a foreign source erroring would.
   */

  /**
   * @template TValue
   * @param {(context: LiveContext<TValue>) => (void | (() => void))} start
   * @param {DerivedOptions<TValue>} [options]
   * @returns {Derived<TValue>}
   */
  static live(start, options = {}) {
    /** @type {Signal<TValue>} */
    const signal = new Signal();
    /** @type {Derived<TValue>} */
    const derived = new Derived(() => signal.get(), options);
    derived.addResource(
      resource(() =>
        start({
          setValue: (value) => signal.set(value),
          fail: (err) => derived.fail(err),
        }),
      ),
    );
    return derived;
  }

  /**
   * A `Derived` fed by an observable.
   *
   * The observable is a **source**, held open for exactly as long as somebody
   * is reading the node: it writes into a signal, and the node reads the
   * signal. There is deliberately nothing clever here — the boundary between
   * this library and RxJS is a source on one side and a sink on the other,
   * and never a node in the middle whose place in the graph has to be
   * guessed at. `live` above is this with the observable generalised away,
   * and this is `live` applied to one.
   *
   * @template TValue
   * @param {Subscribable<TValue>} observable
   * @param {object} [options]
   * @param {number} [options.cacheTTL]
   * @returns {Derived<TValue>}
   */
  static from(observable, options = {}) {
    return Derived.live(
      ({ setValue, fail }) => {
        const subscription = observable.subscribe({
          next: setValue,
          error: fail,
        });
        return () => subscription.unsubscribe();
      },
      { cacheTTL: options.cacheTTL },
    );
  }
}

export default Derived;

// A node that is not a gate reads these, and pays no field for them.
fieldsOf(Derived.prototype).gateOption = undefined;
fieldsOf(Derived.prototype).gateLabel = undefined;
fieldsOf(Derived.prototype).gateChannel = null;
