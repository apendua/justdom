import {
  CLEAN,
  CHECK,
  DIRTY,
  Resource,
  makeNonReactive,
  skipSynchronousValues,
  callWithComputation,
  withComputation,
} from "./core.js";
import { updateQueue } from "./scheduler.js";

/**
 * @import {Observer, Unsubscribable} from "./subscribable.js";
 * @import {Dependency} from "./core.js";
 */

/** @type {Unsubscribable} */
const CLOSED = { unsubscribe: () => {} };

/**
 * Say, as loudly as this library gets to, that a failure reached the end of
 * the graph with nobody listening.
 *
 * `console.error` rather than a colour code, because "red" is a different
 * string in each of the two places this runs: devtools already renders
 * `console.error` red and gives it a stack to expand, and Node puts it on
 * stderr, where a terminal that colours anything is colouring stderr. An ANSI
 * escape would be literal junk in the browser and a `%c` directive literal
 * junk in Node, so the level *is* the colour.
 *
 * Not a throw, which was the other candidate: there is no stack left to throw
 * into, so it would have to be re-thrown from a microtask, and an uncaught
 * exception from a graph that is otherwise still running is a heavier claim
 * than this can support — one dead node is not a dead program.
 *
 * @param {ReactiveNode} node
 * @param {unknown} err
 * @returns {void}
 */
function reportUnhandledFailure(node, err) {
  const name = /** @type {{ name?: unknown }} */ (node).name;
  const label =
    typeof name === "string" ? `${node.constructor.name} "${name}"` : node.constructor.name;
  console.error(
    `Unhandled failure in ${label}: nothing reads it and nothing subscribed to it with an ` +
      `\`error\`, so this had nowhere to go. It has stopped, and its cleanups have run. ` +
      `Give it an \`onError\`, or subscribe with one, if this should be handled.`,
    err,
  );
}

/**
 * Handed back by `detachCleanups` when there was nothing to detach, so that
 * the commonest recomputation — a node with no teardowns at all — allocates
 * nothing. Frozen because the whole point is that it is shared: anything that
 * tried to push onto it would be pushing onto every caller's list at once,
 * and would throw here instead.
 *
 * @type {Array<() => void>}
 */
const NO_CLEANUPS = /** @type {Array<() => void>} */ (/** @type {unknown} */ (Object.freeze([])));

// Shared stand-ins for a node's collections until it first writes to one.
// Most nodes in a rendered tree have no dependents, no observers or no
// edges, and an empty `Map` or `Set` costs as much as a small object; a list
// of a thousand rows holds tens of thousands of them. Only reads reach
// these: every write first swaps in a collection of the node's own, and a
// delete only follows a lookup that found something.
/** @type {Map<any, any>} */
const NO_EDGES = new Map();
/** @type {Set<any>} */
const NO_MEMBERS = new Set();

/**
 * One dependency edge, and everything this node remembers about it.
 *
 * `version` is the crux. It is the version of the dependency as of this
 * node's last evaluation, and comparing it against the dependency's version
 * now is how a `CHECK` is resolved without running anything: the dependency
 * is asked to bring itself up to date, and if it arrives at the same version
 * it had before, it did not really change and this node does not have to run.
 */
class Edge {
  /**
   * What the edge reads, kept on the edge so that a walk over a node's
   * edges goes by the map's values: a walk by its entries makes an array
   * for each one, and the walks below run for every node a frame resolves.
   *
   * @param {Dependency} dependency
   */
  constructor(dependency) {
    this.dependency = dependency;
  }

  /** @type {number} */
  version = -1;

  /**
   * How many times a foreign source has emitted. A `Subscribable` that is not
   * a node of this graph has no version of its own, so the edge counts for
   * it; the comparison above then works uniformly for both kinds.
   *
   * @type {number}
   */
  emitted = 0;

  /** @type {Unsubscribable | null} */
  subscription = null;

  /** Whether this edge is currently held open. */
  attached = false;

  /** Whether the last evaluation read this dependency. */
  seen = false;

  /**
   * Whether this edge survives a dependency sweep. A resource is attached
   * out of band rather than by being read, so nothing re-reads it and the
   * sweep would drop it on the first recomputation.
   */
  pinned = false;
}

/**
 * One entry in a node's external observer list.
 *
 * `closed` is why this is an object rather than the observer itself. An
 * observer notified during a round may unsubscribe another, and the one that
 * is gone must not be called even though the round is iterating a snapshot
 * taken before it left.
 *
 * @typedef {object} Entry
 * @property {Partial<Observer<void>>} observer
 * @property {boolean} closed
 */

/**
 * A node of the dependency graph.
 *
 * Three things descend from this and they divide the work cleanly: a `Signal`
 * is an input and has a value but no dependencies, a `Derived` is a
 * transformation and has both, an `Effect` is an output and has dependencies
 * but no value. What they share is here — the edges, the liveness, and the
 * two-colour staleness marking that lets a write announce itself in one cheap
 * downward walk without computing anything.
 *
 * ### Marking, and why there are two colours
 *
 * A write marks its direct dependents `DIRTY` and everything below them
 * `CHECK`, and stops. The walk is cut short at any node that is already
 * marked, because everything beneath it was marked when *it* was — so a burst
 * of writes into one subgraph costs one walk, not one per write.
 *
 * `CHECK` means "ask, don't assume". Resolving one compares each dependency's
 * version against the version this node last saw, which is how an `isEqual`
 * that swallows a change stops the change from travelling any further. With
 * only one colour, every write at the root of a chain would re-evaluate the
 * whole chain to discover that nothing downstream actually moved.
 *
 * ### Liveness
 *
 * A node is **live** while something is reading it: another node depends on
 * it, or an external observer subscribed. Only a live node holds
 * subscriptions to foreign sources, keeps a cached value, or registers itself
 * as a dependent of the things it reads — so demand flows up from effects,
 * and a graph nobody is looking at holds nothing open.
 */
export default class ReactiveNode {
  /** @type {number} */
  state = CLEAN;

  /**
   * Bumped whenever this node's value actually changes. Dependents compare
   * against it to resolve a `CHECK`; nothing else reads it.
   *
   * @type {number}
   */
  version = 0;

  /** @type {Map<Dependency, Edge>} */
  #edges = NO_EDGES;

  /** @type {Set<ReactiveNode>} */
  #dependents = NO_MEMBERS;

  /** @type {ReactiveNode[] | null} */
  #dependentsSnapshot = null;

  /** @type {Set<Entry>} */
  #observers = NO_MEMBERS;

  /** @type {Entry[] | null} */
  #observersSnapshot = null;

  /** Whether this node currently holds its dependencies open. */
  #connected = false;

  /** @type {Array<() => void>} */
  #cleanups = NO_CLEANUPS;

  /**
   * The error this node died of, if it did. Terminal, because the only thing
   * that can produce one is a foreign source erroring, and an observable that
   * has errored will not emit again. Everything downstream has been told, and
   * anyone arriving later is told immediately rather than waiting for news
   * that cannot come.
   *
   * @type {{ value: unknown } | null}
   */
  #failure = null;

  /** @type {ReturnType<typeof setTimeout> | null} */
  #resetTimer = null;

  /**
   * How long to stay awake after the last reader leaves, in ms. Negative,
   * the default, lets go there and then. A method a subclass overrides
   * rather than an option, so that a node carries no options object and no
   * closure to answer it.
   *
   * @returns {number}
   */
  resetDelay() {
    return -1;
  }

  /**
   * Whether this node holds nothing: no dependency and no teardown owed.
   *
   * @returns {boolean}
   */
  holdsNothing() {
    return this.#edges.size === 0 && this.#cleanups.length === 0;
  }

  /**
   * Whether anything is reading this node.
   *
   * @returns {boolean}
   */
  isLive() {
    return this.#dependents.size > 0 || this.#observers.size > 0;
  }

  /**
   * Whether this node is holding its dependencies open.
   *
   * @returns {boolean}
   */
  isConnected() {
    return this.#connected;
  }

  /**
   * @returns {Iterable<Dependency>}
   */
  dependencies() {
    return this.#edges.keys();
  }

  /**
   * Record that the currently evaluating node read `dependency`.
   *
   * @param {Dependency} dependency
   * @returns {void}
   */
  addDependency(dependency) {
    let edge = this.#edges.get(dependency);
    if (!edge) {
      edge = new Edge(dependency);
      if (this.#edges === NO_EDGES) {
        this.#edges = new Map();
      }
      this.#edges.set(dependency, edge);
      if (this.#connected) {
        this.#attach(edge);
      }
    }
    edge.seen = true;
  }

  /**
   * Attach something whose lifetime should follow this node's, rather than
   * its evaluation. Survives dependency sweeps; removed only by
   * `removeResource` or by this node going dormant.
   *
   * @param {Dependency} dependency
   * @returns {void}
   */
  addResource(dependency) {
    this.addDependency(dependency);
    const edge = this.#edges.get(dependency);
    if (edge) {
      edge.pinned = true;
    }
  }

  /**
   * @param {Dependency} dependency
   * @returns {void}
   */
  removeResource(dependency) {
    const edge = this.#edges.get(dependency);
    if (!edge || !edge.pinned) {
      return;
    }
    this.#edges.delete(dependency);
    this.#detach(edge);
  }

  /**
   * @param {() => void} fn
   * @returns {void}
   */
  onCleanup(fn) {
    // A literal rather than a push onto `[]`, which V8 would give room for
    // seventeen: most nodes are only ever owed one.
    if (this.#cleanups === NO_CLEANUPS) {
      this.#cleanups = [makeNonReactive(fn)];
    } else {
      this.#cleanups.push(makeNonReactive(fn));
    }
  }

  /**
   * Run every teardown this node is owed, exactly once each.
   *
   * The list is emptied before any of them runs, so a teardown that disposes
   * something that disposes this node cannot come back round to them — and
   * `runCleanups` carries the rest of the policy, including that one which
   * throws does not strand the ones behind it. Detaching first is also why
   * that matters here: once the list is gone, a sweep that gave up partway
   * would leave the remainder owed forever and paid never.
   *
   * @returns {void}
   */
  cleanup() {
    const cleanups = this.#cleanups;
    if (cleanups.length === 0) {
      return;
    }
    this.#cleanups = NO_CLEANUPS;
    runCleanups(cleanups);
  }

  /**
   * Take the teardowns registered so far off this node, without running them.
   *
   * For a caller that cannot yet say whether they are owed. A `Derived`
   * comparing a fresh value against the one it holds is the case: which set
   * of teardowns survives depends on which *value* survives, and that is not
   * known until the new one has been built.
   *
   * @returns {Array<() => void>}
   */
  detachCleanups() {
    const cleanups = this.#cleanups;
    if (cleanups.length === 0) {
      // Nothing to detach, and nothing to allocate. Deliberately *not* the
      // live array: handing that back and leaving it in place would alias the
      // two, and everything the next run registered would arrive in the list
      // the caller is holding as "what the previous run left behind".
      return NO_CLEANUPS;
    }
    this.#cleanups = NO_CLEANUPS;
    return cleanups;
  }

  /**
   * Put a detached list back, ahead of anything registered since.
   *
   * @param {Array<() => void>} cleanups
   * @returns {void}
   */
  restoreCleanups(cleanups) {
    if (cleanups.length === 0) {
      return;
    }
    this.#cleanups = this.#cleanups.length === 0 ? cleanups : cleanups.concat(this.#cleanups);
  }

  /**
   * Run `fn` as this node's evaluation: reads inside it become this node's
   * dependencies, and anything it stopped reading is let go of on the way
   * out.
   *
   * @template T
   * @param {() => T} fn
   * @param {boolean} [keepCleanups] leave the previous run's teardowns
   *   registered rather than running them on the way in — for a caller that
   *   will decide afterwards, through `detachCleanups`, which set is owed.
   * @returns {T}
   */
  track(fn, keepCleanups = false) {
    return this.trackCall(fn, undefined, keepCleanups);
  }

  /**
   * `track` for a function of one argument: `fn(argument)` runs as this
   * node's evaluation. For a caller that would otherwise build a closure at
   * every run only to carry the argument. `fn` is called with a second
   * argument, `undefined`, and `track`'s function with two, which only
   * `arguments.length` or a rest parameter can tell.
   *
   * @template A, T
   * @param {(argument: A) => T} fn
   * @param {A} argument
   * @param {boolean} [keepCleanups] As `track` takes it.
   * @returns {T}
   */
  trackCall(fn, argument, keepCleanups = false) {
    if (!keepCleanups) {
      this.cleanup();
    }
    for (const edge of this.#edges.values()) {
      edge.seen = edge.pinned;
    }
    try {
      return callWithComputation(this, fn, argument, undefined);
    } finally {
      this.settleDependencies();
    }
  }

  /**
   * The bookkeeping at the end of an evaluation, in one pass: drop what went
   * unread, and record where everything else stood. The versions are taken
   * here rather than at the moment of each read because a dependency is only
   * settled once it has been resolved, and resolving it is what the read was
   * doing. The map is read here rather than held from the top of `track`,
   * because a node's first read is what gives it a map of its own.
   *
   * `track` ends with it. It is a method of its own for an evaluation that
   * `track` did not start, the first run of an effect that was built partway
   * through it (see `Effect.adopt`).
   *
   * @returns {void}
   */
  settleDependencies() {
    const edges = this.#edges;
    let level = 0;
    for (const edge of edges.values()) {
      if (!edge.seen) {
        edges.delete(edge.dependency);
        this.#detach(edge);
        continue;
      }
      edge.version = versionOf(edge);
      const dependency = edge.dependency;
      if (dependency instanceof ReactiveNode) {
        const above = /** @type {Leveled} */ (/** @type {unknown} */ (dependency)).gateLevel;
        if (above > level) {
          level = above;
        }
      }
    }
    const self = /** @type {Leveled} */ (/** @type {unknown} */ (this));
    level += self.gateStep;
    if (level !== self.gateLevel) {
      // Written only when it moves: a graph with no gate in it never gets
      // the property, and reads the prototype's zero.
      self.gateLevel = level;
    }
  }

  /**
   * @template {unknown[]} TArgs
   * @template TReturn
   * @param {(...args: TArgs) => TReturn} fn
   * @returns {(...args: TArgs) => TReturn}
   */
  bind(fn) {
    return (...args) => this.track(() => fn(...args));
  }

  /**
   * Whether any dependency has moved since this node last ran.
   *
   * Resolving each dependency first is what makes the answer trustworthy, and
   * what makes this the whole ordering mechanism: by the time the question is
   * answered, everything upstream is current.
   *
   * @returns {boolean}
   */
  hasStaleDependencies() {
    for (const edge of this.#edges.values()) {
      const dependency = edge.dependency;
      if (dependency instanceof ReactiveNode) {
        dependency.updateIfNecessary();
      }
      if (edge.version !== versionOf(edge)) {
        return true;
      }
      // Resolving one dependency can invalidate this node outright — a
      // `Derived` that reads a foreign source subscribes to it on the way up,
      // and the source may fire. Nothing more to ask once that has happened.
      if (this.state === DIRTY) {
        return true;
      }
    }
    return false;
  }

  /**
   * Bring this node's value up to date. A `Signal` has nothing to do; the
   * subclasses that compute override this.
   *
   * @returns {void}
   */
  updateIfNecessary() {}

  /**
   * Mark this node stale and, the first time it stops being clean, tell
   * everything below it.
   *
   * @param {number} state `CHECK` or `DIRTY`
   * @returns {void}
   */
  markStale(state) {
    if (this.state >= state) {
      // Already at least this suspect. Whatever is below was told when this
      // node was first marked, and is still waiting to be resolved.
      return;
    }
    const wasClean = this.state === CLEAN;
    this.state = state;
    if (wasClean) {
      this.invalidateDependents(CHECK);
    }
  }

  /**
   * Tell everything downstream that this node may have moved.
   *
   * Dependents first, in registration order, then external observers.
   * Both walks iterate a snapshot with a liveness check, because a notified
   * party may unsubscribe another mid-round.
   *
   * @param {number} state
   * @param {unknown} [except] a dependent to leave unmarked: the one a
   *   gate resolved under, which reads the new value itself
   * @returns {void}
   */
  invalidateDependents(state, except = null) {
    if (this.#dependents.size > 0) {
      const dependents = this.#peekDependents();
      for (let index = 0; index < dependents.length; index += 1) {
        const dependent = dependents[index];
        // Every change to the set drops the snapshot, so while this walk's
        // snapshot is still the one held, the set is as it was taken and
        // every entry in it is a dependent. Only after a change mid-walk
        // does an entry need asking about.
        if (
          dependent !== except &&
          (this.#dependentsSnapshot === dependents || this.#dependents.has(dependent))
        ) {
          dependent.markStale(state);
        }
      }
    }
    if (this.#observers.size > 0) {
      const observers = this.#peekObservers();
      for (let index = 0; index < observers.length; index += 1) {
        const entry = observers[index];
        if (!entry.closed) {
          entry.observer.next?.(undefined);
        }
      }
    }
  }

  /**
   * How many of the parties `invalidateDependents` would tell sit outside
   * `channel`: observers, and effects of another channel. For the gate
   * crossing count (`gateStats`); a node with no dependent that has a
   * channel counts its observers alone.
   *
   * @param {unknown} channel
   * @returns {number}
   */
  countOutside(channel) {
    let count = this.#observers.size;
    for (const dependent of this.#dependents) {
      const other = /** @type {{ channel?: unknown }} */ (dependent).channel;
      if (other !== undefined && other !== channel) {
        count += 1;
      }
    }
    return count;
  }

  /**
   * Subscribe to this node's **invalidations**, not to its values.
   *
   * An observer hears that the node may have changed, eagerly, as part of the
   * write that changed it — and then decides for itself whether to pull. That
   * is the whole of the push half of this library: news travels, values do
   * not. Anything that wants the value on a schedule is an `Effect`.
   *
   * @param {Partial<Observer<void>>} observer
   * @returns {Unsubscribable}
   */
  subscribe(observer) {
    if (this.#failure) {
      observer.error?.(this.#failure.value);
      return CLOSED;
    }
    /** @type {Entry} */
    const entry = { observer, closed: false };
    if (this.#observers === NO_MEMBERS) {
      this.#observers = new Set();
    }
    this.#observers.add(entry);
    this.#observersSnapshot = null;
    this.#cancelReset();
    if (!this.#connected) {
      this.connect();
    }
    return {
      unsubscribe: () => {
        if (entry.closed) {
          return;
        }
        entry.closed = true;
        this.#observers.delete(entry);
        this.#observersSnapshot = null;
        if (!this.isLive()) {
          this.#scheduleReset();
        }
      },
    };
  }

  /**
   * Register a node that reads this one. The internal counterpart of
   * `subscribe`: no observer object, no subscription, one method call each
   * way.
   *
   * @param {ReactiveNode} dependent
   * @returns {void}
   */
  addDependent(dependent) {
    if (this.#failure) {
      dependent.fail(this.#failure.value);
      return;
    }
    if (this.#dependents === NO_MEMBERS) {
      this.#dependents = new Set();
    }
    this.#dependents.add(dependent);
    this.#dependentsSnapshot = null;
    this.#cancelReset();
    if (!this.#connected) {
      this.connect();
    }
  }

  /**
   * @param {ReactiveNode} dependent
   * @returns {void}
   */
  removeDependent(dependent) {
    if (!this.#dependents.delete(dependent)) {
      return;
    }
    this.#dependentsSnapshot = null;
    if (!this.isLive()) {
      this.#scheduleReset();
    }
  }

  /**
   * Hold this node's dependencies open. Called when the first reader arrives.
   *
   * @returns {void}
   */
  connect() {
    this.#connected = true;
    // The map is walked as it stands: attaching can start a resource, which
    // can evaluate and replace the edges wholesale. What that leaves behind
    // is settled by `track`'s own bookkeeping, and anything it added attaches
    // on the spot through `addDependency`, this node being connected by now.
    for (const edge of this.#edges.values()) {
      this.#attach(edge);
    }
    this.onConnect();
  }

  /**
   * @returns {void}
   */
  disconnect() {
    this.#cancelReset();
    if (!this.#connected) {
      return;
    }
    this.#connected = false;
    // The drain is held until this node has let go of everything. Letting go
    // of a dependency can take it out of the graph too, and its teardowns can
    // write a signal: a drain then and there would run effects against a
    // node half disconnected, and one that threw would stop it halfway,
    // leaving whatever it had not yet let go of held for ever.
    updateQueue.deferDrain();
    try {
      for (const edge of this.#edges.values()) {
        this.#detach(edge);
      }
      this.cleanup();
      this.onDisconnect();
    } finally {
      updateQueue.resumeDrain();
    }
  }

  /**
   * Hooks for subclasses. `onConnect` runs once this node is holding its
   * dependencies; `onDisconnect` once it has let go of them.
   *
   * @returns {void}
   */
  onConnect() {}

  /**
   * @returns {void}
   */
  onDisconnect() {}

  /**
   * Tell everyone, then die. Nothing is left subscribed and nothing more will
   * be said; a reader arriving afterwards is handed the same error.
   *
   * If there was no one to tell, the error is logged rather than dropped. This
   * is the only place in the library that can know that: an error thrown where
   * something is reading travels up the stack until somebody catches it, but a
   * failure that arrives here has already left every stack it could have
   * travelled, and this is the last frame that will ever hold it. A node with
   * no dependents and no error-handling observer is the end of the line — an
   * `Effect` nothing subscribes to, most often, which is what an effect
   * usually is — so the alternative to logging is losing it, and a frame loop
   * that stops for a reason nobody can see is the worst kind of bug to be
   * handed.
   *
   * Propagation counts as being told: the dependent this hands off to asks the
   * same question of itself, so a chain logs once, at the end that nobody was
   * listening to, rather than at every link along it.
   *
   * @param {unknown} err
   * @returns {void}
   */
  fail(err) {
    if (this.#failure) {
      return;
    }
    this.#failure = { value: err };
    const dependents = this.#peekDependents();
    const observers = this.#peekObservers();
    this.#dependents = NO_MEMBERS;
    this.#dependentsSnapshot = null;
    this.#observers = NO_MEMBERS;
    this.#observersSnapshot = null;
    this.disconnect();
    let heard = dependents.length > 0;
    for (let index = 0; index < dependents.length; index += 1) {
      dependents[index].fail(err);
    }
    for (let index = 0; index < observers.length; index += 1) {
      const entry = observers[index];
      if (!entry.closed) {
        entry.closed = true;
        // An observer with no `error` is not a handler. Subscribing says "tell
        // me when this moves"; only an `error` says "and tell me when it dies".
        if (entry.observer.error) {
          entry.observer.error(err);
          heard = true;
        }
      }
    }
    if (!heard) {
      this.handleUnheardFailure(err);
    }
  }

  /**
   * What to do with a failure that found no dependents and no error-handling
   * observer. The base answer is the report above — say so, loudly, because
   * this frame is the last that will ever hold the error. A subclass with a
   * listener the observer list cannot see overrides this: `Effect` delivers
   * to its `onError`, or to the run still on the stack, before falling back
   * here.
   *
   * @param {unknown} err
   * @returns {void}
   */
  handleUnheardFailure(err) {
    reportUnhandledFailure(this, err);
  }

  /**
   * What this node died of, wrapped so that `null` means "still alive" and a
   * failure whose value is `undefined` is still a failure.
   *
   * @returns {{ value: unknown } | null}
   */
  get failure() {
    return this.#failure;
  }

  /**
   * @param {Edge} edge
   * @returns {void}
   */
  #attach(edge) {
    const dependency = edge.dependency;
    if (edge.attached) {
      return;
    }
    edge.attached = true;
    if (dependency instanceof ReactiveNode) {
      // The overwhelmingly common case: node reading node, wired up directly
      // with nothing in between.
      dependency.addDependent(this);
      return;
    }
    // Non-reactive, because a foreign source's `subscribe` may itself read
    // reactive things, and those are not this node's dependencies.
    withComputation(null, () => {
      if (dependency instanceof Resource) {
        // A resource never emits; an error on the way in is the one thing it
        // can deliver.
        edge.subscription = dependency.subscribe({
          error: (err) => this.fail(err),
        });
        return;
      }
      edge.subscription = skipSynchronousValues(dependency).subscribe({
        next: () => {
          edge.emitted += 1;
          this.markStale(DIRTY);
        },
        error: (err) => this.fail(err),
      });
    });
  }

  /**
   * @param {Edge} edge
   * @returns {void}
   */
  #detach(edge) {
    const dependency = edge.dependency;
    if (!edge.attached) {
      return;
    }
    edge.attached = false;
    if (dependency instanceof ReactiveNode) {
      dependency.removeDependent(this);
      return;
    }
    const subscription = edge.subscription;
    edge.subscription = null;
    subscription?.unsubscribe();
  }

  /**
   * @returns {ReactiveNode[]}
   */
  #peekDependents() {
    if (!this.#dependentsSnapshot) {
      this.#dependentsSnapshot = Array.from(this.#dependents);
    }
    return this.#dependentsSnapshot;
  }

  /**
   * @returns {Entry[]}
   */
  #peekObservers() {
    if (!this.#observersSnapshot) {
      this.#observersSnapshot = Array.from(this.#observers);
    }
    return this.#observersSnapshot;
  }

  #cancelReset() {
    if (this.#resetTimer !== null) {
      clearTimeout(this.#resetTimer);
      this.#resetTimer = null;
    }
  }

  /**
   * @returns {void}
   */
  #scheduleReset() {
    const delay = this.resetDelay();
    if (!(delay >= 0)) {
      this.disconnect();
      return;
    }
    this.#resetTimer = setTimeout(() => {
      this.#resetTimer = null;
      if (!this.isLive()) {
        this.disconnect();
      }
    }, delay);
  }
}

/**
 * Run a detached list of teardowns, in the order they were registered.
 *
 * One that throws does not strand the rest: they all run, and the first
 * failure is raised once they have — the policy `Stream.#undo` states for the
 * same job. Without it a single throwing teardown abandoned every teardown
 * behind it, and since the list reaching here has already been detached from
 * the node, nothing would ever come back for them: a subscription nobody
 * unsubscribes, an inner effect nobody disposes, lost to an unrelated
 * teardown's bug.
 *
 * This is where `Derived` sweeps on a *recompute* — the abandoned branches of
 * a rebuild, and the previous evaluation's cleanups on the way into the next
 * one. `ReactiveNode.cleanup` below is the same sweep over a node's own list,
 * and defers to this so there is one implementation of the policy rather than
 * two to keep in step.
 *
 * @param {Array<() => void>} cleanups
 * @returns {void}
 */
export function runCleanups(cleanups) {
  /** @type {{ value: unknown } | null} */
  let failure = null;
  for (let index = 0; index < cleanups.length; index += 1) {
    try {
      cleanups[index]();
    } catch (err) {
      failure = failure ?? { value: err };
    }
  }
  if (failure) {
    throw failure.value;
  }
}

/**
 * Where a dependency stands right now: its own version if it is a node of
 * this graph, or how many times it has emitted if it is a foreign source.
 *
 * @param {Edge} edge
 * @returns {number}
 */
function versionOf(edge) {
  const dependency = edge.dependency;
  return dependency instanceof ReactiveNode ? dependency.version : edge.emitted;
}

/**
 * @typedef {object} Leveled
 * @property {number} gateLevel
 * @property {number} gateStep
 */

/**
 * How many gates sit above a node: the highest `gateLevel` among what it read
 * on its last evaluation, plus `gateStep`. Learned when an evaluation settles
 * its edges (`settleDependencies`), so it lags a change in what is above
 * until the node evaluates again. Only the update queue reads it, to resolve
 * gates above before gates below.
 *
 * On the prototype, with `gateStep`, rather than as fields: most graphs have
 * no gate, and their nodes then carry neither.
 *
 * @type {number}
 */
/** @type {Leveled} */ (/** @type {unknown} */ (ReactiveNode.prototype)).gateLevel = 0;

/**
 * One for a gate, which counts itself in its own level; zero otherwise. A gate
 * sets its own.
 *
 * @type {number}
 */
/** @type {Leveled} */ (/** @type {unknown} */ (ReactiveNode.prototype)).gateStep = 0;
