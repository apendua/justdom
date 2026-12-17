/**
 * The animations that run on the elements above a panel's root, followed on
 * behalf of the panel.
 *
 * The panel's clock (`animationClock.js`) looks inside the panel. A theme
 * that fades from above it, `body { transition: color .3s }` under a class
 * on `<html>`, runs its transition on `<body>`: the panel inherits a colour
 * that moves for a third of a second, and nothing inside the panel animates.
 * The restyle the class asks for (`ancestorAttributes.js`) reads the colour
 * the transition starts from, and the panel kept it.
 *
 * The rules:
 *
 *  - The elements are the root's ancestors when watching starts, the ones
 *    `ancestorAttributes.js` watches (`ancestorsOf`).
 *  - An animation counts while it is running or pending on one of them and
 *    moves something that can reach the panel, which is what `animatedBy`
 *    calls `inherited`: a property a panel inherits (`color`,
 *    `visibility`), and every property that is neither paint nor a
 *    transform, since any of those may inherit or move the root's own box
 *    (`font-size`, a custom property, a `margin` or a `padding`). One that
 *    moves only paint that stays on its element, a `background-color` on
 *    `<body>`, is not followed, a `transform` above the root with it.
 *  - A look reads `getAnimations()` of each ancestor. The portal asks for
 *    one after an attribute above the root changes, and the events that
 *    bubble from an ancestor (`transitionrun`, `transitionstart`,
 *    `animationstart`) ask for one where the page is rendered. A look also
 *    asks for one frame, which looks again: the browser may not have made
 *    the transition by the time the first look asks. Where the page is not
 *    rendered no event comes, so an animation there is found only by the
 *    portal's look.
 *  - While a look finds one, the watcher holds frames, and each frame looks
 *    again and then announces a sample: the root restyled with its subtree,
 *    and everything re-measured as well when a layout property moves
 *    (`font-size`, a custom property). A held panel, one still loading,
 *    announces no sample, as for the panel's own clock.
 *  - A sample is announced only when what the panel reads has moved since
 *    the last one:
 *     - the root's computed value of a property a counted animation names,
 *       which is what the panel inherits;
 *     - the document element's `font-size` and `line-height`, which `rem`
 *       and `rlh` read past the root;
 *     - the layout size of the root and of every ancestor, which a
 *       percentage, a container unit and an `@container` rule read.
 *    A `margin-top` moving on `<body>` moves none of them for a panel in
 *    the portal's own container, though a `margin-left` does, since it
 *    narrows the body; and an animation holding a value, at the turn of an
 *    `alternate` say, moves nothing. One whose properties cannot be
 *    read, an effect with no keyframes, is announced every frame.
 *  - Nor while the panel is behind: the pump has ticked on work and not
 *    finished it (`behind`), which a whole-panel re-measure of a large
 *    panel does for several frames of the pump's budget. A sample each
 *    frame on top of it kept the pump at its budget for as long as the
 *    animation ran. Work queued and not yet ticked on is not behind: a
 *    light panel builds it within the frame, and the page changing the
 *    panel before every frame queues some on every one. The wait is
 *    bounded: after `MAX_BEHIND_FRAMES` frames in a row that waited, the
 *    next due frame announces one regardless, so a panel kept busy by
 *    other work still follows the animation. The next due frame once the
 *    pump has caught up announces one, from the values as they are then.
 *  - A sample costs the whole panel, so an animation that runs on is
 *    followed less often: after the first `SMOOTH_FRAMES` frames the
 *    watcher holds without letting go, only every `LONG_RUN_STRIDE`th
 *    frame may announce one. The count is the watcher's, not an
 *    animation's: a theme's transition that starts with nothing else
 *    running ends well inside the smooth frames, and one that starts while
 *    another animation above the root has held the frames past them is
 *    followed on the stride too. An infinite animation above the root is
 *    followed at a fraction of the frame rate for as long as it runs.
 *    Letting the frames go starts the count again.
 *  - The frame whose look finds none any more lets the frames go and
 *    announces one last sample, held or not, since the value has landed and
 *    no later frame will read it.
 *  - Where the page is not rendered (`renderingUpdates.js`), each frame
 *    first moves every running animation on an ancestor by the time the
 *    browser did not, counted animation or not, since an animation that
 *    stands still never ends.
 *  - The time is kept on an account per animation, shared by every panel
 *    under it (`drive`), and an account lasts from one frame to the next.
 *    A frame here is every watcher's frame that comes with no microtask in
 *    between, as the frames of one renderer do (`frameNumber`).
 *     - A frame that finds a running animation with no account from the
 *       frame before opens one and moves nothing.
 *     - With one, the first watcher of the frame moves the animation by
 *       the time since the account was settled and settles it. A later
 *       watcher in the same frame leaves both alone, so an animation on
 *       `<body>` above ten panels is written once a frame.
 *     - A held panel moves nothing and keeps the account, so the time is
 *       made up by its first frame after the hold, or by another panel's
 *       frame before that.
 *     - An account no frame kept is gone: the animation was paused, the
 *       page was rendered, or no watcher above it held a frame, which is
 *       also what follows the last watcher letting its frames go or
 *       stopping. An animation that runs again starts a new account, and
 *       the time in between is not owed. One that is moved and does not
 *       count, a `background-color` beside a `color`, therefore stands
 *       still from the frame the watchers let go until one looks again.
 *  - Stopping takes the listeners off and lets the frames go. It announces
 *    nothing: the panel is going away.
 */

import { documentTime, sampleRenderingUpdates } from "../renderingUpdates.js";
import { ancestorsOf } from "./ancestorAttributes.js";
import { animatedBy } from "./animationClock.js";

/**
 * @import {MutationBatch} from './animationClock.js';
 */

/**
 * The account of one animation on an ancestor (see the rules).
 *
 * @typedef {object} Account
 * @property {number} at When it was opened or last settled, in real time.
 * @property {number | null} documentTime The document time read then.
 * @property {number} kept The last frame that found the animation running.
 * @property {number} settled The frame that opened it or last moved the
 *   animation.
 */

/** @type {WeakMap<Animation, Account>} */
const accounts = new WeakMap();

/** The number of the frame the watchers are in, or were last in. */
let frame = 0;
/** Whether a watcher's frame has run since the last microtask. */
let inFrame = false;
/** How many watchers hold frames. */
let holders = 0;

const endFrame = () => {
  inFrame = false;
};

/**
 * The number of the frame this call is in: one more than the last for the
 * first watcher's frame since a microtask ran, the same for the rest.
 *
 * @returns {number}
 */
function frameNumber() {
  if (!inFrame) {
    inFrame = true;
    frame += 1;
    queueMicrotask(endFrame);
  }
  return frame;
}

/**
 * A watcher took frames, or let them go. With none held no frame is
 * counted, so the last one's accounts would look kept for as long as that
 * lasts: a frame is skipped instead, which leaves every account behind.
 *
 * @param {1 | -1} change
 * @returns {void}
 */
function hold(change) {
  holders += change;
  if (holders === 0) {
    frame += 1;
  }
}

/**
 * Settle `animation`'s account for frame `number`: open it, or move the
 * animation on by the real time since it was last settled, less what the
 * document's timeline covered of it. An animation the timeline does not
 * carry, one with no start time, is owed all of it (see `sweep` in
 * `animationClock.js`, which keeps such an account for the animations
 * inside one panel).
 *
 * @param {Animation} animation
 * @param {number} number The frame's number.
 * @param {number} now
 * @param {number | null} documentNow
 * @param {boolean} move False to keep the account and move nothing.
 * @returns {void}
 */
function drive(animation, number, now, documentNow, move) {
  const account = accounts.get(animation);
  if (!account || account.kept < number - 1) {
    accounts.set(animation, { at: now, documentTime: documentNow, kept: number, settled: number });
    return;
  }
  account.kept = number;
  if (!move || account.settled === number) {
    return;
  }
  const elapsed = now - account.at;
  const covered =
    account.documentTime === null || documentNow === null
      ? 0
      : Math.max(0, documentNow - account.documentTime);
  account.at = now;
  account.documentTime = documentNow;
  account.settled = number;
  const anchored = typeof animation.startTime === "number";
  const delta = anchored ? Math.max(0, elapsed - covered) : elapsed;
  if (delta <= 0) {
    return;
  }
  const current = animation.currentTime;
  if (typeof current === "number") {
    animation.currentTime = current + delta;
  } else if (!anchored) {
    animation.currentTime = delta;
  }
}

const EVENTS = ["transitionrun", "transitionstart", "animationstart"];

/** How many frames a watcher may announce a sample on each (see the rules). */
export const SMOOTH_FRAMES = 72;

/** After `SMOOTH_FRAMES`, a sample may be announced on every this many frames. */
export const LONG_RUN_STRIDE = 4;

/**
 * After this many frames in a row that waited for a panel that was behind,
 * a sample is announced regardless (see the rules).
 */
export const MAX_BEHIND_FRAMES = 12;

/**
 * Follow the animations on `root`'s ancestors that reach the panel (see the
 * rules above).
 *
 * @param {Element} root The panel's root.
 * @param {(batches: MutationBatch[]) => void} emit Receives each sample.
 * @param {(tick: () => void) => () => void} requestFrames Starts calling
 *   `tick` once per frame; returns the way to stop.
 * @param {object} [options]
 * @param {() => boolean} [options.held] Whether the panel is held, asked
 *   every frame.
 * @param {() => boolean} [options.behind] Whether the panel's pump has
 *   ticked on work and not finished it, asked on a frame that may announce
 *   a sample.
 * @returns {{ look: () => void, stop: () => void }} `look` after a change
 *   that may have started an animation above the root; `stop` to stop
 *   following.
 */
export function watchAncestorAnimations(
  root,
  emit,
  requestFrames,
  { held = () => false, behind = () => false } = {},
) {
  const ancestors = ancestorsOf(root);
  const targets = new Set([root]);
  /** @type {MutationBatch[]} What a sample of paint asks for. */
  const paint = [{ types: new Set(["animated"]), targets }];
  /** @type {MutationBatch[]} And one that moves layout. */
  const layout = [...paint, { types: new Set(["reflow"]), targets: null }];
  /**
   * The sample the last look asks for; null when it found no animation
   * that counts.
   *
   * @type {MutationBatch[] | null}
   */
  let sample = null;
  /** @type {(() => void) | null} */
  let stopFrames = null;
  /** The frames held since the watcher last let go (see the rules). */
  let heldFrames = 0;
  /**
   * What the counted animations move, as the last look read it, kept so
   * that a frame allocates no list of its own; and whether all of it could
   * be read.
   *
   * @type {string[]}
   */
  const moved = [];
  let readable = true;
  /**
   * What `moves` read when the last sample was announced, in the order it
   * reads them, and its place and verdict while it reads.
   *
   * @type {(string | number)[]}
   */
  const shown = [];
  let taken = 0;
  let changed = false;
  /** The due frames in a row that waited for the panel (see the rules). */
  let waited = 0;

  /**
   * Read what runs on the ancestors now, into `sample`.
   *
   * @param {number | null} number The frame's number where the page is not
   *   rendered, so that the accounts are settled first. Null on a rendered
   *   page and from a look outside a frame, which leave them alone.
   * @param {boolean} move Whether to move the animations, or only keep
   *   their accounts.
   * @returns {void}
   */
  function find(number, move) {
    const now = number === null ? 0 : performance.now();
    const documentNow = number === null ? null : documentTime();
    sample = null;
    moved.length = 0;
    readable = true;
    for (const ancestor of ancestors) {
      if (typeof ancestor.getAnimations !== "function") {
        continue;
      }
      for (const animation of ancestor.getAnimations()) {
        if (number !== null && animation.playState === "running") {
          drive(animation, number, now, documentNow, move);
        }
        // Read after the move, which may have carried it past its end.
        if (animation.playState !== "running" && !animation.pending) {
          continue;
        }
        const animated = animatedBy(animation);
        if (!animated.inherited) {
          continue;
        }
        if (animated.cls === "layout") {
          sample = layout;
        } else if (sample === null) {
          sample = paint;
        }
        if (animated.names === null) {
          readable = false;
        } else {
          moved.push(...animated.names);
        }
      }
    }
  }

  function release() {
    if (stopFrames) {
      stopFrames();
      stopFrames = null;
      hold(-1);
    }
    heldFrames = 0;
    waited = 0;
  }

  /**
   * Whether the root's value of a property the counted animations move, or
   * its size, differs from what the last sample read; and if so, take them
   * as read.
   *
   * @returns {boolean}
   */
  function moves() {
    const view = root.ownerDocument.defaultView;
    if (!readable || !view) {
      return true;
    }
    taken = 0;
    changed = false;
    const style = view.getComputedStyle(root);
    for (let index = 0; index < moved.length; index++) {
      take(moved[index]);
      take(style.getPropertyValue(moved[index]));
    }
    const top = view.getComputedStyle(root.ownerDocument.documentElement);
    take(top.fontSize);
    take(top.lineHeight);
    // Layout sizes, in whole px: a client rect is the panel frame's to read
    // (`panelFrame.js`), and a change of size is all this asks.
    take(/** @type {HTMLElement} */ (root).offsetWidth);
    take(/** @type {HTMLElement} */ (root).offsetHeight);
    for (const ancestor of ancestors) {
      take(/** @type {HTMLElement} */ (ancestor).offsetWidth);
      take(/** @type {HTMLElement} */ (ancestor).offsetHeight);
    }
    if (shown.length !== taken) {
      shown.length = taken;
      changed = true;
    }
    return changed;
  }

  /**
   * Compare the next reading of `moves` with the one the last sample took,
   * and keep it.
   *
   * @param {string | number} value
   */
  function take(value) {
    if (shown[taken] !== value) {
      shown[taken] = value;
      changed = true;
    }
    taken += 1;
  }

  function tick() {
    const last = sample;
    const isHeld = held();
    // Counted on a rendered page too, where it settles nothing: that is
    // the frame no account is kept through.
    const number = frameNumber();
    heldFrames += 1;
    find(sampleRenderingUpdates() ? number : null, !isHeld);
    if (sample !== null) {
      const due = heldFrames <= SMOOTH_FRAMES || heldFrames % LONG_RUN_STRIDE === 0;
      if (isHeld || !due) {
        return;
      }
      if (behind() && waited < MAX_BEHIND_FRAMES) {
        waited += 1;
        return;
      }
      waited = 0;
      if (moves()) {
        emit(sample);
      }
      return;
    }
    release();
    if (last !== null) {
      emit(last);
    }
  }

  function look() {
    if (!stopFrames) {
      find(null, false);
      stopFrames = requestFrames(tick);
      hold(1);
    }
  }

  /** @param {Event} event */
  const onEvent = (event) => {
    if (ancestors.includes(/** @type {Element} */ (event.target))) {
      look();
    }
  };
  // An event on an ancestor bubbles to the topmost one.
  const top = ancestors.at(-1);
  for (const type of EVENTS) {
    top?.addEventListener(type, onEvent);
  }

  return {
    look,
    stop() {
      for (const type of EVENTS) {
        top?.removeEventListener(type, onEvent);
      }
      release();
      sample = null;
    },
  };
}
