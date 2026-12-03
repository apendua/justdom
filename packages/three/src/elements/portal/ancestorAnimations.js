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
 *    moves a property a panel inherits (`animatedBy` answers `inherited`):
 *    `color`, `visibility`, the font and text properties, a custom property.
 *    One that moves nothing inherited, a `background-color` on `<body>`,
 *    is not followed, a `transform` above the root with it.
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
 *  - The frame whose look finds none any more lets the frames go and
 *    announces one last sample, held or not, since the value has landed and
 *    no later frame will read it.
 *  - Where the page is not rendered (`renderingUpdates.js`), each frame
 *    first moves every running animation on an ancestor by the time the
 *    browser did not, counted animation or not, since an animation that
 *    stands still never ends. The account is kept per animation and shared
 *    by every panel (`drive`), so an animation on `<body>` above ten panels
 *    moves once per frame's worth of time and not ten times. The first
 *    frame to see an animation opens its account and moves nothing. A held
 *    panel moves nothing and leaves the account open, so the time is made
 *    up by its first frame after the hold, or by another panel's frame
 *    before that. A frame on a rendered page closes the account.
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
 * When each animation on an ancestor was last moved on by hand, or first
 * seen by a frame on a page that is not rendered, with the document time
 * read then. Shared by every panel under the ancestor (see the rules).
 *
 * @type {WeakMap<Animation, { at: number, documentTime: number | null }>}
 */
const accounts = new WeakMap();

/**
 * Move `animation` on by the real time since its account was last settled,
 * less what the document's timeline covered of it. An animation the
 * timeline does not carry, one with no start time, is owed all of it (see
 * `sweep` in `animationClock.js`, which keeps the same account for the
 * animations inside one panel).
 *
 * @param {Animation} animation
 * @param {number} now
 * @param {number | null} documentNow
 * @param {boolean} move False to open the account and move nothing.
 * @returns {void}
 */
function drive(animation, now, documentNow, move) {
  const account = accounts.get(animation);
  if (!account) {
    accounts.set(animation, { at: now, documentTime: documentNow });
    return;
  }
  if (!move) {
    return;
  }
  const elapsed = now - account.at;
  const covered =
    account.documentTime === null || documentNow === null
      ? 0
      : Math.max(0, documentNow - account.documentTime);
  account.at = now;
  account.documentTime = documentNow;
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
 * @returns {{ look: () => void, stop: () => void }} `look` after a change
 *   that may have started an animation above the root; `stop` to stop
 *   following.
 */
export function watchAncestorAnimations(root, emit, requestFrames, { held = () => false } = {}) {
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

  /**
   * Read what runs on the ancestors now, into `sample`.
   *
   * @param {boolean | null} driving From a frame, whether the page is not
   *   rendered, so that the accounts are settled first: moved on where it
   *   is not, closed where it is. Null from a look outside a frame, which
   *   leaves the accounts alone.
   * @param {boolean} move Whether to move the animations, or only open
   *   their accounts.
   * @returns {void}
   */
  function find(driving, move) {
    const now = driving ? performance.now() : 0;
    const documentNow = driving ? documentTime() : null;
    sample = null;
    for (const ancestor of ancestors) {
      if (typeof ancestor.getAnimations !== "function") {
        continue;
      }
      for (const animation of ancestor.getAnimations()) {
        if (driving === false) {
          accounts.delete(animation);
        } else if (driving && animation.playState === "running") {
          drive(animation, now, documentNow, move);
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
      }
    }
  }

  function tick() {
    const last = sample;
    const isHeld = held();
    find(sampleRenderingUpdates(), !isHeld);
    if (sample !== null) {
      if (!isHeld) {
        emit(sample);
      }
      return;
    }
    stopFrames?.();
    stopFrames = null;
    if (last !== null) {
      emit(last);
    }
  }

  function look() {
    if (!stopFrames) {
      find(null, false);
      stopFrames = requestFrames(tick);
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
      stopFrames?.();
      stopFrames = null;
      sample = null;
    },
  };
}
