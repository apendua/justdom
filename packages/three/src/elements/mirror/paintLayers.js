import * as THREE from "three";
import { Signal } from "justdom-signal";
import {
  getBorderBoxSize,
  getStyleFeatures,
  movesAgainstScroll,
  OVERLAY,
} from "./geometryReads.js";
import { getBoxOffset } from "./placementReads.js";
import {
  getChildNodes,
  getComputedStyleCached,
  getParentElement,
  getTextDataCached,
  getTransformStyle,
  hasTransform,
  isTransformed,
} from "./styleReads.js";
import { nodeDerived } from "./records.js";
import { bandBase, PIECE_BAND } from "../../drawOrder.js";
import { nodeCache } from "./nodeCaches.js";
import { PORTAL_ATTRIBUTE } from "../portal/portalRoot.js";
import { composeTransform, getOwnTransform, hasDepthTransform } from "../css/cssTransform.js";
import { isSvgElement } from "../plugins.js";
import { getShadowBleed, parseTextShadow } from "../textHelpers.js";
import { isTextInput } from "../input/typing.js";
import { getPaintChildren, isGenerated } from "../pseudoElements.js";

/**
 * @import {Derived} from 'justdom-signal';
 * @import {Generated} from '../pseudoElements.js';
 * @import {LayerReads, PaintNode} from '../paint/layerReads.js';
 */

/*
 * How a panel keeps one thing in front of another. A page decides that by
 * paint order alone, and a panel does the same: it draws its content level,
 * in the order the page paints it, so that nothing has to hide anything by
 * depth (`docs/freedom-paint-order.md`).
 *
 * Every element belongs to a layer (`getLayer`): the panel's root, an
 * overlay (`isOverlay`) or an element transformed out of its parent's
 * plane. A pseudo-element that would be an overlay, positioned with a
 * positive `z-index`, is a layer of its own too. Within a layer the draw
 * level (`getDrawLevel`) counts from the layer's root, a level past the
 * parent, and an element that clears a sibling (`getClearedSiblings`) draws
 * after everything that sibling draws. Each layer draws from a base
 * (`getLayerBase`), which a walk of the panel's layers in their tree
 * (`layerTree.js`) writes, ordering them by their planes
 * (`layerOrder.js`). Only an overlay sits at a distance, `OVERLAY_LIFT` in
 * front of its parent's content (a pseudo-element's in front of its
 * element's), so that a menu still floats in stereo; an element transformed
 * out of its parent's plane is where its own matrix puts it, and everything
 * else is level with its parent's content.
 *
 * An element's `::before` and `::after` are ordered as its first and last
 * child would be: each function here takes their stand-in (`Generated`)
 * where it takes an element, and walks an element's paint children
 * (`getPaintChildren`) where it would walk its child nodes. A stand-in reads
 * its paint layer from the pseudo-element's style and its bounds from the
 * box its quad covers (`Generated.quad`).
 *
 * SVG content is drawn within the `<svg>`'s content level (`paintSlot` in
 * `svg/shape.js`), so an SVG element is never a layer of its own.
 *
 * The model's limits, each a place where the scene and the page can
 * disagree:
 *
 * - A piece of a layer cut by other layers' planes is drawn with its first
 *   `MAX_HALF_PLANES` half-planes (`halfPlanes.js`), and no more.
 * - Both eyes draw the order walked from the midpoint between them, so a
 *   layer seen edge-on, mid-flip, can be out of order for one eye.
 * - Two layers in one plane are ordered as siblings are, by the sign of
 *   `z-index` (`comparePaintOrder`).
 * - A `z-index` inside a box that forms no stacking context is read where
 *   the box is, among its siblings, and not let out of it as a page does.
 * - The pieces past a panel's slot (`PANEL_PIECES` in `drawOrder.js`)
 *   share one place, in no order among them, and a layer with a piece
 *   there is drawn whole.
 * - An element's painted bounds take in its own text's shadow but not the
 *   2 px a run's glyphs, drawn one by one, can come out wider than their
 *   box (`TEXT_RENDER_BLEED` in `textHelpers.js`). Where they do, the
 *   overhang is ink, and an item it overlaps can share its level and draw
 *   over or under it.
 * - Flow siblings are not ordered against each other. Only an element that
 *   is positioned or transformed clears its siblings, so a box pulled over
 *   a neighbour by a negative margin keeps its tree level. So does an
 *   `::after` in the flow, level with the earlier children it covers.
 * - A positioned box clears a flow sibling it covers whole, descendants
 *   included. A page paints that sibling's positioned descendants in tree
 *   order with the box, so one later in the tree than the box draws under
 *   it here and over it on a page.
 * - A box with a negative `z-index` is under its positioned siblings but
 *   level with the flow siblings it covers, not under them. Ordering it
 *   under the flow would have every flow box read its siblings' layers, and
 *   rerun on every child added to its parent.
 * - Only the sign of `z-index` counts. Two overlays stack in tree order,
 *   whatever their numbers.
 * - A child that overflows its parent is not counted. Overlap is tested on
 *   painted bounds (`getPaintedBounds`), so a later sibling that covers
 *   only a pin sticking out of an earlier card does not draw after the pin.
 * - A pile climbs. Every card in a stack of overlapping cards clears all
 *   the ones under it, a level a card, which `PIECE_BAND` is sized for.
 * - A box the scroll moves against its siblings, one anchored above a
 *   scroller its siblings scroll in, counts as covering everything. Every
 *   sibling a page paints over it draws after it, at every scroll
 *   position, rather than only those passing under it now.
 */

/**
 * How far in front of its parent's content an overlay sits, in the
 * container's local px: the one element at a distance. Enough that stereo
 * reads it as hovering, and at the scale panels are usually mounted at a
 * matter of millimetres.
 */
export const OVERLAY_LIFT = 10;

/**
 * Whether an element asks to float above what it overlaps, rather than merely
 * sitting somewhere unusual. `position` other than `static` plus a positive
 * `z-index` is how the ordinary web says exactly that, so a menu, a popover or
 * a modal opts in through its stylesheet with no extra attribute — the same
 * bargain `cursor: pointer` strikes for ray targets.
 *
 * Plenty of absolutely positioned boxes are not overlays: a badge pinned to a
 * corner overlaps nothing and wants no layer of its own. Asking for `z-index`
 * as well keeps the declaration deliberate.
 *
 * The magnitude is not modelled — only whether the element is an overlay. Two
 * layers are expressed by nesting one inside the other, not by writing a
 * bigger number, because the depth the scene gives an overlay is a physical
 * offset and `z-index: 1000` is an idiom, not a distance.
 *
 * One of the element's style features (`getStyleFeatures`), so a restyle
 * that leaves every feature alone tells no reader of it. One that flips
 * another feature does, and each reader decides again.
 *
 * @param {HTMLElement} element
 * @returns {boolean}
 */
export function isOverlay(element) {
  return (getStyleFeatures(element) & OVERLAY) !== 0;
}

/** @type {WeakMap<Element, Derived<PaintNode>>} */
const layerCache = nodeCache();

/**
 * The root of the layer the element is drawn in: the
 * element itself when it is the panel's root, an overlay (`isOverlay`) or
 * transformed out of its parent's plane (`hasDepthTransform`), and its
 * parent's layer otherwise. What is inside an `<svg>` is drawn within the
 * `<svg>`'s content level, so an SVG element is never a layer of its own.
 * Gated by identity, so a restyle that leaves an element in its layer
 * stops here.
 *
 * A pseudo-element is drawn in its element's layer, unless it is in the
 * paint layer an overlay is in (`getPaintLayer`), positioned with a
 * positive `z-index`: then it is an overlay of its own, lifted off its
 * element as an overlay is off its parent, with a blocker that hands a
 * press to its element (`generatedContent.js`).
 *
 * @param {PaintNode} element
 * @returns {PaintNode}
 */
export function getLayer(element) {
  if (isGenerated(element)) {
    return getPaintLayer(element) === 1 ? element : getLayer(element.element);
  }
  let signal = layerCache.get(element);
  if (!signal) {
    signal = nodeDerived(element, () => {
      const parent = getPanelParent(element);
      if (!parent) {
        return element;
      }
      const html = /** @type {HTMLElement} */ (element);
      if (!isSvgElement(element) && (isOverlay(html) || hasDepthTransform(html))) {
        return element;
      }
      return getLayer(parent);
    });
    layerCache.set(element, signal);
  }
  return signal.get();
}

/**
 * Where `element`'s box sits in the scene's draw order: its layer's base
 * (`getRenderBand`) plus its level in the layer (`getDrawLevel`). A
 * batched box draws half a level after it (`BOX_BUCKET_BIAS` in
 * `boxBatch.js`), and its content a level after it.
 *
 * @param {HTMLElement | Generated} element
 * @returns {number}
 */
export function getBoxRenderOrder(element) {
  return getRenderBand(element) + getDrawLevel(element);
}

/**
 * Where content belonging to `element` sits in the scene's draw order: one
 * level after the element's own box, which `VisualProperties.renderOrder`
 * puts at its layer's base plus `getDrawLevel`. That is the level of a
 * child's box, which the panel's one batch lays half a level later
 * (`BOX_BUCKET_BIAS` in `boxBatch.js`). Text uses
 * this: a glyph drawn before the surface it sits on blends its antialiased
 * edges with whatever was behind the panel instead, and writes depth that
 * then keeps the surface out.
 *
 * @param {HTMLElement | Generated} element
 * @returns {number}
 */
export function getContentRenderOrder(element) {
  return getBoxRenderOrder(element) + 1;
}

// The band's size and its base live with the draw order, which the hit test
// reads them in (`toHitOrder`).
export { bandBase, PIECE_BAND };

/** @type {WeakMap<PaintNode, Signal<number | null>>} */
// Not a nodeCache: keyed by a layer and set by the panel's walk, which writes
// it whole each time.
const layerBases = new WeakMap();

/**
 * @param {PaintNode} layer
 * @returns {Signal<number | null>}
 */
function layerBaseSignal(layer) {
  let signal = layerBases.get(layer);
  if (!signal) {
    signal = Signal.of(/** @type {number | null} */ (null));
    layerBases.set(layer, signal);
  }
  return signal;
}

/**
 * Where the first piece of a layer of a panel starts in
 * the scene's draw order: what the panel's walk last wrote (`setLayerBase`),
 * which is the piece's place in the walk, or, before any walk, a
 * `PIECE_BAND` for each layer it is nested in. Reactive, so a layer the
 * walk moves takes its boxes and marks with it.
 *
 * @param {PaintNode} layer
 * @returns {number}
 */
export function getLayerBase(layer) {
  return layerBaseSignal(layer).get() ?? getElevation(layer) * PIECE_BAND;
}

/**
 * Put a layer's first piece where the panel's walk puts it.
 *
 * @param {PaintNode} layer
 * @param {number} base A whole number of `PIECE_BAND`s.
 */
export function setLayerBase(layer, base) {
  const signal = layerBaseSignal(layer);
  if (signal.get() !== base) {
    signal.set(base);
  }
}

/**
 * Where the element's draw level counts from in the scene's draw order: its
 * layer's base.
 *
 * @param {HTMLElement | Generated} element
 * @returns {number}
 */
export function getRenderBand(element) {
  return getLayerBase(getLayer(element));
}

/** @type {WeakMap<Element, Derived<number>>} */
const elevationCache = nodeCache();

/**
 * How many layers this element sits inside (`getLayer`), not counting the
 * panel's root: the root is at 0, and each overlay or element transformed
 * out of its parent's plane one past the layer it is in. It places a
 * layer's base before the panel's first walk (`getLayerBase`). Cached for
 * each element as its parent's count and its own, so that a restyle above it
 * reaches its readers only when the count changes, and a box that left the
 * panel keeps the count it was drawn with (`nodeDerived`). A pseudo-element
 * counts as a child of its element.
 *
 * @param {PaintNode} element
 * @returns {number}
 */
export function getElevation(element) {
  if (isGenerated(element)) {
    return (getLayer(element) === element ? 1 : 0) + getElevation(element.element);
  }
  let signal = elevationCache.get(element);
  if (!signal) {
    signal = nodeDerived(element, () => {
      const parent = getPanelParent(element);
      return parent ? (getLayer(element) === element ? 1 : 0) + getElevation(parent) : 0;
    });
    elevationCache.set(element, signal);
  }
  return signal.get();
}

/**
 * @typedef {object} PaintedBounds
 * @property {number} left
 * @property {number} top
 * @property {number} right
 * @property {number} bottom
 */

/**
 * What an element whose bounds cannot be worked out is taken to cover:
 * everything, which is the answer that never leaves a sibling coplanar.
 *
 * @type {PaintedBounds}
 */
const EVERYWHERE = Object.freeze({
  left: -Infinity,
  top: -Infinity,
  right: Infinity,
  bottom: Infinity,
});

/** @typedef {-1 | 0 | 1 | null} PaintLayer */

/**
 * @param {PaintedBounds} a
 * @param {PaintedBounds} b
 * @returns {boolean}
 */
function boundsEqual(a, b) {
  return a.left === b.left && a.top === b.top && a.right === b.right && a.bottom === b.bottom;
}

/**
 * Whether two boxes share any area. Boxes that only touch along an edge do
 * not: cards laid edge to edge on a board are not stacked.
 *
 * @param {PaintedBounds} a
 * @param {PaintedBounds} b
 * @returns {boolean}
 */
export function overlaps(a, b) {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

/**
 * Keyed by stand-ins too, which go with the element's own cached reads
 * (`getGenerated`).
 *
 * @type {WeakMap<PaintNode, Derived<PaintLayer>>}
 */
const paintLayerCache = nodeCache();

/**
 * Which of a page's painting layers an element is in, among the siblings a
 * page paints over one another, or `null` for a box in the flow. CSS paints
 * a positioned element (`position` other than `static`) and one with a
 * `transform` of its own after the flow. Within that, a negative `z-index`
 * goes under everything else (-1), a positive one over it (1, which is
 * `isOverlay`), and the rest are one layer (0). A later element covers an
 * earlier one in the same layer, and a higher layer covers a lower one
 * whatever the tree order. As with `isOverlay`, the number itself is not
 * modelled, only its sign.
 *
 * A pseudo-element's is read from its own style. It is drawn without a
 * transform of its own, so only its position and `z-index` count.
 *
 * Behind its own signal, so that a restyle which leaves the answer alone
 * does not re-run the sibling scan in `getClearedSiblings` for every other
 * sibling.
 *
 * @param {PaintNode} element
 * @returns {PaintLayer}
 */
export function getPaintLayer(element) {
  let signal = paintLayerCache.get(element);
  if (!signal) {
    const owner = isGenerated(element) ? element.element : element;
    signal = nodeDerived(owner, () => {
      const style = isGenerated(element) ? element.style() : getComputedStyleCached(element);
      const positioned = !!style.position && style.position !== "static";
      if (!positioned) {
        return !isGenerated(element) && hasTransform(getTransformStyle(element).transform)
          ? 0
          : null;
      }
      const zIndex = parseInt(style.zIndex, 10);
      return zIndex < 0 ? -1 : zIndex > 0 ? 1 : 0;
    });
    paintLayerCache.set(element, signal);
  }
  return signal.get();
}

/** What an element without a shadowed text of its own adds to its box. */
const NO_BLEED = Object.freeze({ right: 0, bottom: 0 });

/**
 * How far the shadow of `element`'s own text reaches past its box: none
 * when it has no text of its own, since `text-shadow` is inherited by
 * every descendant and inked only where there are glyphs.
 *
 * @param {HTMLElement} element
 * @returns {{ right: number, bottom: number }}
 */
function ownShadowBleed(element) {
  // The shadow first: nearly every element has text and no shadow, and its
  // bounds then need not follow its children.
  const shadow = parseTextShadow(getComputedStyleCached(element).textShadow);
  if (!shadow || !drawsOwnText(element)) {
    return NO_BLEED;
  }
  return getShadowBleed(shadow);
}

/**
 * Whether `element` draws text of its own: a text child with characters
 * in it, read through its character data so that text filled in later
 * counts, or a field, whose value or placeholder `textInput.js` draws as
 * a run styled by the field itself. The portal picks fields by the same
 * test (`isTextInput`).
 *
 * @param {HTMLElement} element
 * @returns {boolean}
 */
function drawsOwnText(element) {
  if (isTextInput(element)) {
    return true;
  }
  for (const node of getChildNodes(element)) {
    if (node.nodeType === Node.TEXT_NODE && getTextDataCached(/** @type {Text} */ (node)).trim()) {
      return true;
    }
  }
  return false;
}

/** Scratch for transforming an element's corners into its parent's frame. */
const cornerMatrix = new THREE.Matrix4();
const corner = new THREE.Vector3();

/** @type {WeakMap<PaintNode, Derived<PaintedBounds>>} */
const paintedBoundsCache = nodeCache();

/** The origin `paintedBoundsInto` is given with no matrix to apply it to. */
const NO_ORIGIN = Object.freeze({ x: 0, y: 0, z: 0 });

/**
 * The area `element` covers in its parent's content space with its border
 * box, `width` by `height`, at `x`, `y` and its own transform `matrix` about
 * `origin`, or none for `matrix` null: `getPaintedBounds` for numbers given
 * rather than read. Written into `out`, or `EVERYWHERE` when a corner goes
 * to or behind the eye. Allocates nothing, for the motion step's check of a
 * transform against the bounds its siblings were ordered by (`div.js`).
 *
 * @param {PaintedBounds} out
 * @param {HTMLElement} element
 * @param {number} x
 * @param {number} y
 * @param {number} borderWidth
 * @param {number} borderHeight
 * @param {THREE.Matrix4 | null} matrix
 * @param {{ x: number, y: number, z: number }} origin
 * @returns {PaintedBounds}
 */
export function paintedBoundsInto(out, element, x, y, borderWidth, borderHeight, matrix, origin) {
  const bleed = ownShadowBleed(element);
  const width = borderWidth + bleed.right;
  const height = borderHeight + bleed.bottom;
  if (!matrix) {
    out.left = x;
    out.top = y;
    out.right = x + width;
    out.bottom = y + height;
    return out;
  }
  composeTransform(cornerMatrix, x, y, 0, matrix, origin);
  const e = cornerMatrix.elements;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (let i = 0; i < 4; i += 1) {
    const cornerX = i & 1 ? width : 0;
    const cornerY = i & 2 ? height : 0;
    // A perspective that sends a corner to or behind the eye has no
    // finite box to give: dividing by a w at or below zero would
    // mirror that corner to the wrong side rather than fail.
    if (e[3] * cornerX + e[7] * cornerY + e[15] <= 0) {
      return EVERYWHERE;
    }
    corner.set(cornerX, cornerY, 0).applyMatrix4(cornerMatrix);
    left = Math.min(left, corner.x);
    top = Math.min(top, corner.y);
    right = Math.max(right, corner.x);
    bottom = Math.max(bottom, corner.y);
  }
  out.left = left;
  out.top = top;
  out.right = right;
  out.bottom = bottom;
  return out;
}

/**
 * The area an element covers in its parent's content space, the frame its
 * object is placed in: its border box at `getBoxOffset`. For an element with
 * a transform of its own this is the axis-aligned box around the four
 * transformed corners, so a rotated card is taken to cover every point its
 * corners span, which can be more than it does. A perspective that puts a
 * corner at or behind the eye gives no such box, and the element is taken
 * to cover everything. Descendants that overflow the border box are not
 * counted. The box takes in the shadow of the element's own text, which is
 * ink past it (`getShadowBleed`).
 *
 * A pseudo-element covers what its quad covers (`Generated.quad`): the
 * border box measured for it, or a picture that reaches past it, in its
 * element's content space, the frame its element's children are placed in.
 *
 * @param {HTMLElement | Generated} element
 * @returns {PaintedBounds}
 */
export function getPaintedBounds(element) {
  let signal = paintedBoundsCache.get(element);
  if (!signal && isGenerated(element)) {
    const generated = element;
    signal = nodeDerived(
      generated.element,
      () => {
        const at = generated.quad();
        return { left: at.x, top: at.y, right: at.x + at.width, bottom: at.y + at.height };
      },
      { isEqual: boundsEqual },
    );
    paintedBoundsCache.set(element, signal);
  }
  if (!signal) {
    const html = /** @type {HTMLElement} */ (element);
    signal = nodeDerived(
      html,
      () => {
        // A box the scroll moves against its siblings overlaps different
        // ones at every step of the scroll. Taken to cover everything, it
        // keeps the draw levels, and the sibling scans behind them, out of
        // the scroll's frames.
        if (!isTransformed(html) && movesAgainstScroll(html)) {
          return EVERYWHERE;
        }
        const size = getBorderBoxSize(html);
        const offset = getBoxOffset(html);
        const own = getOwnTransform(html);
        return paintedBoundsInto(
          { left: 0, top: 0, right: 0, bottom: 0 },
          html,
          offset.x,
          offset.y,
          size.width,
          size.height,
          own ? own.matrix : null,
          own ? own.origin : NO_ORIGIN,
        );
      },
      { isEqual: boundsEqual },
    );
    paintedBoundsCache.set(element, signal);
  }
  return signal.get();
}

/** @type {readonly PaintNode[]} */
const NOTHING_CLEARED = Object.freeze([]);

/**
 * @param {readonly PaintNode[]} a
 * @param {readonly PaintNode[]} b
 * @returns {boolean}
 */
function clearedEqual(a, b) {
  return a.length === b.length && a.every((sibling, i) => sibling === b[i]);
}

/**
 * The element a node is painted inside of within its panel: a
 * pseudo-element's own element, an element's parent, or null for the
 * panel's root, above which everything is the page's.
 *
 * @param {PaintNode} node
 * @returns {HTMLElement | null}
 */
function getPanelParent(node) {
  if (isGenerated(node)) {
    return node.element;
  }
  return node.hasAttribute(PORTAL_ATTRIBUTE) ? null : getParentElement(node);
}

/**
 * A paint child as what the paint order orders, or null for a text node or
 * a comment, which is drawn as its element's content.
 *
 * @param {Node | Generated} child
 * @returns {PaintNode | null}
 */
function paintNode(child) {
  if (isGenerated(child)) {
    return child;
  }
  return child.nodeType === Node.ELEMENT_NODE ? /** @type {Element} */ (child) : null;
}

/**
 * Whether a box in painting layer `layer` clears a sibling it overlaps in
 * painting layer `below` (`getPaintLayer`), where `earlier` says whether the
 * sibling comes first in tree order. This is the rule `getClearedSiblings`
 * applies: a box in the flow (`null`) or with a negative `z-index` (`-1`)
 * clears nothing, and any other clears a flow sibling, a sibling in a lower
 * layer and an earlier one in its own.
 *
 * @param {PaintLayer} layer
 * @param {PaintLayer} below
 * @param {boolean} earlier
 * @returns {boolean}
 */
export function clears(layer, below, earlier) {
  if (layer === null || layer === -1) {
    return false;
  }
  return below === null || below < layer || (below === layer && earlier);
}

/**
 * Whether an overlap between two siblings, neither of them a layer
 * (`getLayer`), decides a draw level: whether either clears the other
 * (`clears`). That is so exactly when one of them is in painting layer 0 or
 * 1. Two boxes in the flow, a box with a negative `z-index` and one in the
 * flow, and two boxes with a negative `z-index` are drawn in their order
 * however they overlap. Tree order does not change the answer: of two boxes
 * in one layer that clears, the later clears the earlier. Whatever holds a
 * step until the order it changes is committed asks this, so that it holds
 * for exactly the overlaps `getDrawLevel` reads.
 *
 * @param {PaintLayer} layer the box's painting layer
 * @param {PaintLayer} theirs the sibling's
 * @returns {boolean}
 */
export function overlapOrders(layer, theirs) {
  return clears(layer, theirs, true) || clears(theirs, layer, true);
}

/** @type {WeakMap<PaintNode, Derived<readonly PaintNode[]>>} */
const clearedCache = nodeCache();

/**
 * The siblings an element draws after, in tree order. An element in a
 * painting layer (see `getPaintLayer`) clears every sibling it overlaps
 * that a page paints under it: the earlier siblings in its own layer,
 * every sibling in a lower one and every flow sibling, earlier or later,
 * since a page paints the flow first. Without that, the text of one card
 * would draw over a later card that covers it. Siblings that do not overlap
 * are not cleared, so a board of separate cards shares its levels however
 * many cards it holds. A box with a negative `z-index` clears nothing, and
 * nor does the portal's root.
 *
 * The siblings are the paint children of the parent (`getPaintChildren`),
 * so an element's `::before` and `::after` clear and are cleared as a first
 * and a last child would be.
 *
 * This is the one place the paint-layer and overlap rules are applied.
 * Whatever orders an element against its siblings reads it rather than
 * scanning again: `getDrawLevel`, and the paint-order count in
 * `test/paintOrderCount.js`. The motion step in `div.js`, which tests
 * bounds no scan has read yet, asks the same rule through `clears`
 * (`overlapOrders`) and the same test through `overlaps`.
 *
 * Reactive: it follows the style, layout and child list of the parent's
 * children. Nothing here runs per frame. The scan reads every sibling's
 * layer once per recompute, and the bounds of those painted under it, so a
 * parent with n positioned children costs O(n²) cached reads when it is
 * built, and again when its first child moves, since every later child's
 * scan read that child's bounds. Flow siblings are painted under it too, so
 * one badge in a list of n rows reads n bounds, and its scan reruns when
 * any row's layout changes. A flow element clears nothing and reads only its
 * own paint layer, so a row added to a list reruns no other row's scan.
 * Behind an equality gate, so a sibling that moved without changing what is
 * cleared stops here.
 *
 * @param {PaintNode} element
 * @returns {readonly PaintNode[]}
 */
export function getClearedSiblings(element) {
  // A box with a negative `z-index` clears nothing either: anything it
  // cleared would also put it after its flow siblings, which a page paints
  // over it. Asked before the scan, so that such a box reads no sibling at
  // all, and before the scan's node is built, so that the flow, nearly
  // every box, builds none: the paint layer is a node of its own already.
  if (!clears(getPaintLayer(element), null, true)) {
    return NOTHING_CLEARED;
  }
  let signal = clearedCache.get(element);
  if (!signal) {
    const owner = isGenerated(element) ? element.element : element;
    signal = nodeDerived(
      owner,
      () => {
        const layer = getPaintLayer(element);
        // Asked again: a reader's staleness check can run this node after
        // the layer changed and before the reader asks the gate above.
        if (!clears(layer, null, true)) {
          return NOTHING_CLEARED;
        }
        // The portal's root has no siblings inside the portal.
        const parent = getPanelParent(element);
        if (!parent) {
          return NOTHING_CLEARED;
        }
        const bounds = getPaintedBounds(/** @type {HTMLElement | Generated} */ (element));
        /** @type {PaintNode[] | null} */
        let cleared = null;
        let earlier = true;
        for (const child of getPaintChildren(parent)) {
          if (child === element) {
            earlier = false;
            continue;
          }
          const sibling = paintNode(child);
          if (!sibling) {
            continue;
          }
          // A flow sibling is under the element in either tree order: a
          // page paints the flow before any positioned box.
          if (!clears(layer, getPaintLayer(sibling), earlier)) {
            continue;
          }
          if (
            !overlaps(bounds, getPaintedBounds(/** @type {HTMLElement | Generated} */ (sibling)))
          ) {
            continue;
          }
          (cleared ??= []).push(sibling);
        }
        return cleared ?? NOTHING_CLEARED;
      },
      { isEqual: clearedEqual },
    );
    clearedCache.set(element, signal);
  }
  return signal.get();
}

/** @type {WeakMap<PaintNode, Derived<number>>} */
const drawLevelCache = nodeCache();

/**
 * Where the element's box sits in the draw order, counted from its layer's
 * base (`getLayerBase`). Its content draws one level later
 * (`getContentRenderOrder`).
 *
 * A layer's root is at level 0, and the rest of the layer counts from it, a
 * level past the parent, so its levels are the order a page paints it in
 * and nothing has to hide anything by depth. An element that clears
 * siblings (see `getClearedSiblings`) draws after everything such a sibling
 * draws, at `getDrawLevel(sibling) + getDrawReach(sibling) + 1` where that
 * is higher, and its subtree comes with it. Only the siblings in its own
 * layer count: the panel's walk places the rest, sibling layers included.
 * A pile of cards climbs a level a card, which `PIECE_BAND` is sized for.
 * A pseudo-element counts as a child of its element.
 *
 * @param {PaintNode} element
 * @returns {number}
 */
export function getDrawLevel(element) {
  let signal = drawLevelCache.get(element);
  if (!signal) {
    const owner = isGenerated(element) ? element.element : element;
    signal = nodeDerived(owner, () => {
      const parent = getPanelParent(element);
      if (!parent || getLayer(element) === element) {
        return 0;
      }
      let level = getDrawLevel(parent) + 1;
      for (const sibling of getClearedSiblings(element)) {
        if (getLayer(sibling) !== sibling) {
          level = Math.max(level, getDrawLevel(sibling) + getDrawReach(sibling) + 1);
        }
      }
      return level;
    });
    drawLevelCache.set(element, signal);
  }
  return signal.get();
}

/** @type {WeakMap<Element, Derived<number>>} */
const drawReachCache = nodeCache();

/**
 * How many levels past its own draw level an element's subtree draws: 1 for
 * its own content alone, and more for each descendant whose box or content
 * draws later. A layer inside it is left out, since the panel's walk places
 * it, and so is what is inside an `<svg>`, which is drawn within the
 * `<svg>`'s content level (`paintSlot` in `svg/shape.js`). Its `::before`
 * and `::after` count as children with their own content alone, so an
 * element's subtree reaches past its `::after`, and a sibling drawn after
 * the element draws after it too.
 *
 * @param {PaintNode} element
 * @returns {number}
 */
function getDrawReach(element) {
  if (isGenerated(element)) {
    return 1;
  }
  let signal = drawReachCache.get(element);
  if (!signal) {
    signal = nodeDerived(element, () => {
      if (isSvgElement(element)) {
        return 1;
      }
      const level = getDrawLevel(element);
      let reach = 1;
      for (const child of getPaintChildren(element)) {
        const node = paintNode(child);
        if (!node || getLayer(node) === node) {
          continue;
        }
        reach = Math.max(reach, getDrawLevel(node) - level + getDrawReach(node));
      }
      return reach;
    });
    drawReachCache.set(element, signal);
  }
  return signal.get();
}

/**
 * What a node is painted inside of: a pseudo-element's element, or an
 * element's parent.
 *
 * @param {PaintNode} node
 * @returns {PaintNode | null}
 */
function paintParent(node) {
  return isGenerated(node) ? node.element : node.parentElement;
}

/**
 * Whether `node` is painted inside `ancestor`, at any depth.
 *
 * @param {PaintNode} ancestor
 * @param {PaintNode} node
 * @returns {boolean}
 */
function paintsInside(ancestor, node) {
  if (isGenerated(ancestor)) {
    return false;
  }
  const inner = isGenerated(node) ? node.element : node;
  return ancestor === inner ? isGenerated(node) : ancestor.contains(inner);
}

/**
 * Which of two children of one element is first in tree order, negative
 * for `a`: a `::before` before the child nodes and an `::after` after
 * them (`getPaintChildren`).
 *
 * @param {PaintNode} a
 * @param {PaintNode} b
 * @returns {number}
 */
function compareTreeOrder(a, b) {
  /** @param {PaintNode} node */
  const end = (node) => (isGenerated(node) ? (node.kind === "before" ? -1 : 1) : 0);
  const ends = end(a) - end(b);
  if (ends !== 0) {
    return ends;
  }
  const following = /** @type {Element} */ (a).compareDocumentPosition(/** @type {Element} */ (b));
  return following & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
}

/**
 * Which of two layers' roots a page paints first, negative for `a`. Two
 * roots are compared where their paths from the root split, by the two
 * children of their nearest common ancestor that hold them: by
 * `getPaintLayer`, a negative `z-index` before the rest and a positive one
 * after, and tree order within each. A box in the flow counts as the rest:
 * it forms no stacking context, so the roots inside it are painted with
 * the positioned boxes around it, in tree order, not at its own step. A
 * root paints before the layers inside it. A pseudo-element is a child of
 * its element, its first or its last.
 *
 * @param {PaintNode} a
 * @param {PaintNode} b
 * @returns {number}
 */
export function comparePaintOrder(a, b) {
  if (a === b) {
    return 0;
  }
  if (paintsInside(a, b)) {
    return -1;
  }
  if (paintsInside(b, a)) {
    return 1;
  }
  let left = a;
  while (!paintsInside(/** @type {PaintNode} */ (paintParent(left)), b)) {
    left = /** @type {PaintNode} */ (paintParent(left));
  }
  let right = b;
  while (paintParent(right) !== paintParent(left)) {
    right = /** @type {PaintNode} */ (paintParent(right));
  }
  return (getPaintLayer(left) ?? 0) - (getPaintLayer(right) ?? 0) || compareTreeOrder(left, right);
}

/**
 * The reads a panel's layer order and its tree make of the page
 * (`LayerReads`), for the portal to hand them.
 *
 * @param {(node: Element) => THREE.Object3D | undefined} objectOf The
 *   portal's object for an element.
 * @returns {LayerReads}
 */
export function createLayerReads(objectOf) {
  return {
    // A lifted pseudo-element is no node the portal holds an object for;
    // it says itself which object it is drawn under.
    objectOf: (layer) => (isGenerated(layer) ? (layer.layerObject ?? undefined) : objectOf(layer)),
    sizeOf: (layer) =>
      isGenerated(layer) ? layer.quad() : getBorderBoxSize(/** @type {HTMLElement} */ (layer)),
    elevationOf: getElevation,
    setBase: setLayerBase,
    holds: (root, layer) => root.contains(isGenerated(layer) ? layer.element : layer),
    comparePaintOrder,
  };
}
