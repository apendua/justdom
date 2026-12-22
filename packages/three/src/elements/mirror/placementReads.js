import { clipBoxEqual, intersectClipBoxes, toLocalClipBox, UNCLIPPED } from "../clip.js";
import { nodeCache } from "./nodeCaches.js";
import { LIVE, probedRead } from "./records.js";
import {
  displaySplitsAcrossLines,
  getAnchoredOffset,
  getBorderBoxSize,
  getObjectPosition,
  getReflowContext,
  getScrollOffset,
  hidesOverflow,
  pixels,
  untransformedOffset,
} from "./geometryReads.js";
import {
  getComputedStyleCached,
  getParentElement,
  getPositionStyle,
  isPortalRoot,
  isTransformed,
} from "./styleReads.js";
import { getFirstFragmentShift } from "./textLayout.js";

/**
 * Where a box is placed in its parent's content group, and what its
 * ancestors clip it to there: the reads that put a box in its parent's
 * frame, above the measurements in `geometryReads.js` they are made from.
 */

/**
 * @import {Derived} from 'justdom-signal';
 * @import {ClipBox} from '../clip.js';
 */

/**
 * Where the element's object sits in its parent's content group, before its
 * own transform is applied. Client rects are transformed bounds, useless for
 * a box that has to come out untransformed and then carry the CSS transform
 * as its own matrix, so a box on a transformed chain falls back to layout
 * offsets. Everything else takes `getObjectPosition`, which is
 * scroll-invariant.
 *
 * Layout offsets put an inline box where its first fragment starts, not at
 * its border box, which is the frame its texts and children are measured
 * in; `layoutOffset` corrects for that on both ends.
 *
 * The layout offsets are plain DOM reads with no dependency of their own,
 * so that branch reads `getReflowContext`, which a layout move bumps. The
 * element's size is no stand-in: it is gated on equality, so a move that
 * keeps the size stops there.
 *
 * @param {HTMLElement} element
 * @returns {{ x: number, y: number }}
 */
export function getBoxOffset(element) {
  if (!isTransformed(element)) {
    return getObjectPosition(element);
  }
  getReflowContext(element);
  return layoutOffset(element, element.parentElement);
}

const NO_SHIFT = Object.freeze({ x: 0, y: 0 });

/**
 * Where the element's border box sits in `from`'s, from the layout offsets
 * (`untransformedOffset`), which a box on a transformed chain is placed by.
 *
 * The page offset each end is read at is not always its border box: the
 * difference is `pageShift`. Taking it off both ends leaves border box
 * against border box, the frame the element's texts, its children and its
 * clip are all in.
 *
 * @param {HTMLElement} element
 * @param {HTMLElement | null} from
 * @returns {{ x: number, y: number }}
 */
function layoutOffset(element, from) {
  const offset = untransformedOffset(element, from);
  const own = pageShift(element);
  const base = from ? pageShift(from) : NO_SHIFT;
  return { x: offset.x - own.x + base.x, y: offset.y - own.y + base.y };
}

/**
 * How far from its border box the page offset `untransformedOffset` reads
 * for the element is.
 *
 * An HTML element's is its `offsetLeft` and `offsetTop` chain, which for an
 * inline box is where its first fragment starts. For a box that wraps that
 * is not its border box, the union of its fragments, which starts at the
 * line's start, so the distance is the box's `getFirstFragmentShift`. For
 * any other box it is none. A `display: contents` element is no inline box
 * and has no shift.
 *
 * An `<svg>` root has no offsets. Its page offset is its client rect
 * against its parent's border box, added to the parent's page offset, so
 * it is off by what its parent's is.
 *
 * @param {Element} element
 * @returns {{ x: number, y: number }}
 */
function pageShift(element) {
  if (!(element instanceof HTMLElement)) {
    const parent = element.parentElement;
    return parent ? pageShift(parent) : NO_SHIFT;
  }
  return isInlineBox(element) ? getFirstFragmentShift(element) : NO_SHIFT;
}

/** @type {WeakMap<HTMLElement, Derived<boolean>>} */
const inlineBoxCache = nodeCache();

/**
 * Whether the element is an inline box: one that splits across lines
 * (`displaySplitsAcrossLines`) and is a box at all, which a
 * `display: contents` element is not. Behind its own gate, so that a
 * restyle that leaves the answer alone reaches no placement through it.
 *
 * @param {HTMLElement} element
 * @returns {boolean}
 */
function isInlineBox(element) {
  let signal = inlineBoxCache.get(element);
  if (!signal) {
    signal = probedRead(element, () => {
      const display = getComputedStyleCached(element).display;
      return display !== "contents" && displaySplitsAcrossLines(element, display);
    });
    inlineBoxCache.set(element, signal);
  }
  return signal.get();
}

/** @type {WeakMap<HTMLElement, Derived<ClipBox>>} */
const ownClipWindowCache = nodeCache();

/**
 * What an element confines its descendants to, in the element's *own*
 * border-box frame: its padding box, which is where CSS puts the edge of
 * `overflow: hidden`, on whichever axes are not `visible`, with the corners
 * its border radii round — reduced by the border they sit behind, the same
 * way the box's own inner edge is.
 *
 * The frame is the point. Expressed this way the window never moves when the
 * element scrolls — the *content* moves, which is the content groups'
 * departure — so this stays cached across every frame of a scroll and only
 * changes when the element is restyled or resized.
 *
 * @param {HTMLElement} element
 * @returns {ClipBox}
 */
function getOwnClipWindow(element) {
  let signal = ownClipWindowCache.get(element);
  if (!signal) {
    signal = probedRead(
      element,
      () => {
        const style = getComputedStyleCached(element);
        const clipsX = hidesOverflow(style, "overflowX");
        const clipsY = hidesOverflow(style, "overflowY");
        if (!clipsX && !clipsY) {
          return UNCLIPPED;
        }
        const size = getBorderBoxSize(element);
        const borderLeft = pixels(style.borderLeftWidth);
        const borderRight = pixels(style.borderRightWidth);
        const borderTop = pixels(style.borderTopWidth);
        const borderBottom = pixels(style.borderBottomWidth);
        /**
         * @param {string} radius
         * @param {number} first
         * @param {number} second
         * @returns {number}
         */
        const inset = (radius, first, second) =>
          Math.max(pixels(radius) - Math.max(first, second), 0);
        return {
          left: clipsX ? borderLeft : UNCLIPPED.left,
          right: clipsX ? size.width - borderRight : UNCLIPPED.right,
          top: clipsY ? borderTop : UNCLIPPED.top,
          bottom: clipsY ? size.height - borderBottom : UNCLIPPED.bottom,
          // A corner is only rounded on the axes that are actually being
          // clipped: one that hides overflow in y alone cuts two straight
          // horizontal lines.
          topLeft: clipsX && clipsY ? inset(style.borderTopLeftRadius, borderLeft, borderTop) : 0,
          topRight:
            clipsX && clipsY ? inset(style.borderTopRightRadius, borderRight, borderTop) : 0,
          bottomRight:
            clipsX && clipsY ? inset(style.borderBottomRightRadius, borderRight, borderBottom) : 0,
          bottomLeft:
            clipsX && clipsY ? inset(style.borderBottomLeftRadius, borderLeft, borderBottom) : 0,
        };
      },
      clipBoxEqual,
    );
    ownClipWindowCache.set(element, signal);
  }
  return signal.get();
}

/**
 * @typedef {object} ClipPair
 * @property {ClipBox} local What the ancestors leave of the element, in the
 *   element's own border-box frame.
 * @property {ClipBox} interior What the element's content is confined to —
 *   `local` intersected with the element's own overflow window — in the
 *   same frame.
 */

/** @type {ClipPair} */
const UNCLIPPED_PAIR = Object.freeze({ local: UNCLIPPED, interior: UNCLIPPED });

/**
 * @param {ClipPair} a
 * @param {ClipPair} b
 * @returns {boolean}
 */
function clipPairEqual(a, b) {
  return clipBoxEqual(a.local, b.local) && clipBoxEqual(a.interior, b.interior);
}

/** @type {WeakMap<HTMLElement, Derived<ClipPair>>} */
const clipPairCache = nodeCache();

/**
 * The element's clipping, both halves in one computation: what its
 * ancestors leave of it (`local` — the box its own quad is drawn and
 * raycast in) and what it passes on to its content (`interior` — the box a
 * child inherits and a text node is trimmed by). One derived per element
 * rather than one per half, because the two always move together and a
 * frame of scrolling recomputes every element in the scrolled subtree —
 * at half the computations, half the queue traffic.
 *
 * Each level derives from the level above: the holder's interior window —
 * cached in the holder's frame, where a scroll cannot move it — shifted by
 * where this element currently sits in that frame. That offset is the one
 * place the scroll offset enters, so scrolling recomputes the boxes of the
 * scrolled subtree as plain arithmetic on cached values: no styles are
 * read, nothing is measured, and the equality gate stops the propagation
 * wherever a box came out where it already was.
 *
 * Who does the confining is decided by where the box *lives*, which for a
 * positioned element is not its parent: an absolutely positioned box hangs
 * off its containing block, so `overflow` ancestors below that block never
 * clip it — how a dropdown anchored outside a list stays whole while its
 * trigger row scrolls away — and a fixed box escapes every ancestor there
 * is. The walk stops at the portal's container either way: what the page
 * around the scene does with `body` is none of a panel's business.
 *
 * @param {HTMLElement} element
 * @returns {ClipPair}
 */
function getClipPair(element) {
  let signal = clipPairCache.get(element);
  if (!signal) {
    signal = probedRead(
      element,
      () => {
        const local = evaluateLocalClip(element);
        const own = getOwnClipWindow(element);
        if (own === UNCLIPPED) {
          return local === UNCLIPPED ? UNCLIPPED_PAIR : { local, interior: local };
        }
        const interior = local === UNCLIPPED ? own : intersectClipBoxes(local, own);
        return { local, interior };
      },
      clipPairEqual,
      // Live: marked when the box or a clip above it moved, and the pair
      // moves with it on most marks (`LIVE`).
      LIVE,
    );
    clipPairCache.set(element, signal);
  }
  return signal.get();
}

/**
 * @param {HTMLElement} element
 * @returns {ClipBox}
 */
function evaluateLocalClip(element) {
  if (isPortalRoot(element)) {
    return UNCLIPPED;
  }
  const position = getPositionStyle(element);
  if (position === "fixed") {
    return UNCLIPPED;
  }
  if (position === "absolute") {
    const anchored = getAnchoredOffset(element);
    const anchor = anchored.anchor;
    if (!anchor || isPortalRoot(anchor)) {
      return UNCLIPPED;
    }
    const base = getClipPair(anchor).interior;
    if (base === UNCLIPPED) {
      return UNCLIPPED;
    }
    const scroll = getScrollOffset(anchor);
    const at = isTransformed(element) ? untransformedAnchorOffset(element, anchor) : anchored;
    return toLocalClipBox(base, at.x - scroll.left, at.y - scroll.top);
  }
  const holder = getParentElement(element);
  if (!holder || isPortalRoot(holder)) {
    return UNCLIPPED;
  }
  const base = getClipPair(holder).interior;
  if (base === UNCLIPPED) {
    return UNCLIPPED;
  }
  // In the flow, the box's object position is its content position, and
  // `getBoxOffset` is the one place that swaps it for the layout offset
  // when the element is on a transformed chain.
  const offset = getBoxOffset(element);
  const scroll = getScrollOffset(holder);
  return toLocalClipBox(base, offset.x - scroll.left, offset.y - scroll.top);
}

/**
 * Where a transformed element's border box sits in its anchor's, from the
 * layout rather than the client rects `getAnchoredOffset` measures. A
 * transformed element's client rect is the bounding box of what the
 * transform made of it, which grows and moves as a rotation turns, and a
 * clip placed by it slides about with the angle. The layout offset is
 * where the box is before its transform, which is the frame its quad is
 * drawn and clipped in.
 *
 * @param {HTMLElement} element
 * @param {HTMLElement} anchor
 * @returns {{ x: number, y: number }}
 */
function untransformedAnchorOffset(element, anchor) {
  getReflowContext(element);
  return layoutOffset(element, anchor);
}

/**
 * What this element's content is confined to, in the element's border-box
 * frame. `UNCLIPPED` keeps its identity the whole way down a subtree nobody
 * clips, which is what lets everything in it skip the arithmetic.
 *
 * @param {HTMLElement} element
 * @returns {ClipBox}
 */
export function getInteriorClipBox(element) {
  return getClipPair(element).interior;
}

/**
 * The region the element's ancestors confine it to, in the element's own
 * border-box frame — the frame its quad is drawn in, so the same numbers
 * serve the shader uniform and the raycast filter directly.
 *
 * @param {HTMLElement} element
 * @returns {ClipBox}
 */
export function getLocalClipBox(element) {
  return getClipPair(element).local;
}
