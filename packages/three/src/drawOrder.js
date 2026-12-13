/**
 * @import { Generated } from "./elements/pseudoElements.js";
 */

/**
 * Where what goes over everything draws: the cursor and a drag's ghost.
 * Panels draw at a layer's base plus its level (see `getRenderBand` in
 * elevation.js), and a draggable panel's strips at `HANDLE_RENDER_ORDER`,
 * past them; this is past both, with a margin for a scene that orders
 * something of its own.
 */
export const OVERLAY_RENDER_ORDER = 1e9;

/**
 * Which of the scene's layers a panel draws in (`PortalOptions.layer`).
 * Each layer draws over every one before it, whatever stands where, and
 * takes a ray from it, whatever the ray met nearer:
 *
 * - `"world"`, the default: the panel stands in the scene, and what is in
 *   front of it hides it.
 * - `"overlay"`: over the world, for a game's menu.
 * - `"hud"`: over the overlays too, for an instrument the player keeps in
 *   view, such as a frame rate readout.
 *
 * Within a layer the panels hide one another as panels do.
 *
 * @typedef {"world" | "overlay" | "hud"} PanelLayer
 */

/**
 * Each layer's rank, the order the layers draw in: a layer of higher rank
 * draws over, and takes the rays of, every layer of lower rank.
 *
 * @type {Readonly<Record<PanelLayer, number>>}
 */
export const LAYER_RANK = { world: 0, overlay: 1, hud: 2 };

/**
 * Where overlay panels (`PortalOptions.layer`) start drawing: past every
 * world panel's slot and a world panel's strips at `HANDLE_RENDER_ORDER`
 * (1e8), past any order a scene gives its own objects short of this, and
 * short of an overlay's strips at `OVERLAY_HANDLE_RENDER_ORDER` (3e8), the
 * HUD and the cursor. The depth buffer is cleared once before the first
 * overlay (`layerOrder.js`), so nothing drawn before the overlays hides
 * them, and they hide one another as panels do.
 */
export const OVERLAY_PANEL_ORDER = 2e8;

/**
 * Where HUD panels start drawing: past every overlay's slot and an
 * overlay's strips, and short of a HUD panel's strips at
 * `HUD_HANDLE_RENDER_ORDER` (5e8) and the cursor. The depth buffer is
 * cleared again before the first of them, so neither the world nor an
 * overlay hides one.
 */
export const HUD_PANEL_ORDER = 4e8;

/**
 * Where a controller's beam draws (`ray.js`): past every world and overlay
 * panel and their strips, which would otherwise draw over it where it
 * crosses them, since it writes no depth; and short of the HUD's depth
 * clear, so a HUD panel still draws over it. It is depth-tested: what stands
 * in front of it in the world hides it, and so does an overlay panel in
 * front of it. While an overlay is up, the overlays' clear has taken the
 * world's depth by then, and only the overlays and the hands hide it
 * (`inputDepth.js`).
 */
export const RAY_RENDER_ORDER = HUD_PANEL_ORDER - 1;

/**
 * The objects the overlay and HUD panels that are up hang in, each one's
 * container and a draggable one's frame, which holds its strips, with the
 * rank of the panel's layer.
 *
 * @type {Map<import('three').Object3D, number>}
 */
const layered = new Map();

/**
 * Say that what hangs in `object` is drawn in `layer`, so that a ray on it
 * is on it whatever the ray meets nearer in a layer below
 * (`getLayerRank`). Returns what takes the mark off.
 *
 * @param {import('three').Object3D} object
 * @param {Exclude<PanelLayer, "world">} layer
 * @returns {() => void}
 */
export function markLayer(object, layer) {
  layered.set(object, LAYER_RANK[layer]);
  return () => {
    layered.delete(object);
  };
}

/**
 * Whether any overlay or HUD panel is up: what lets a scene with none skip
 * every question about layers.
 *
 * @returns {boolean}
 */
export function hasLayers() {
  return layered.size > 0;
}

/**
 * The rank of the layer `object` is drawn in (`LAYER_RANK`): the nearest
 * mark above it, and the world's, 0, for an object with none. A walk up the
 * parents, skipped while no overlay or HUD panel is up.
 *
 * @param {import('three').Object3D} object
 * @returns {number}
 */
export function getLayerRank(object) {
  if (layered.size === 0) {
    return LAYER_RANK.world;
  }
  for (
    let node = /** @type {import('three').Object3D | null} */ (object);
    node;
    node = node.parent
  ) {
    const rank = layered.get(node);
    if (rank !== undefined) {
      return rank;
    }
  }
  return LAYER_RANK.world;
}

/**
 * How far past its own `renderOrder` each mesh of a panel draws, for the hit
 * test (`getObjectDrawOrder`).
 *
 * @type {WeakMap<import('three').Object3D, number>}
 */
const drawnAfter = new WeakMap();

/**
 * Say that a mesh is drawn by a panel, so a ray that meets it and something
 * level with it picks the one drawn on top: a panel draws its content level,
 * and only the order it draws in says which is on top. `after` is how far past
 * its own `renderOrder` it draws: `BOX_BUCKET_BIAS` for a batched box, which
 * the panel's one batch lays at `renderOrder + BOX_BUCKET_BIAS`, half a level
 * after the text of its order, and 0 for anything that draws itself.
 *
 * @param {import('three').Object3D} object
 * @param {number} [after]
 * @returns {void}
 */
export function registerDrawOrder(object, after = 0) {
  drawnAfter.set(object, after);
}

/**
 * The order `object` is drawn at, if a panel draws it: its
 * `renderOrder`, and for a batched box the half level the batch lays it later.
 * Minus infinity for any other object, which every registered one is drawn
 * over where the two are level.
 *
 * @param {import('three').Object3D} object
 * @returns {number}
 */
export function getObjectDrawOrder(object) {
  const after = drawnAfter.get(object);
  return after === undefined ? -Infinity : object.renderOrder + after;
}

/**
 * The DOM node each panel object mirrors, one map for every portal, which
 * writes it as it builds an object and drops the entry as it takes one
 * down (`portalNodes.js`).
 *
 * @type {WeakMap<import('three').Object3D, Node>}
 */
export const objectNodes = new WeakMap();

/**
 * The pseudo-element each `::before` or `::after` group draws, written by
 * `generatedContent.js` while the group is up. A pseudo-element is no node,
 * so it is kept apart from `objectNodes`, which the portals also read.
 *
 * @type {WeakMap<import('three').Object3D, Generated>}
 */
export const generatedObjects = new WeakMap();

/**
 * Whether `a` is drawn after `b` in tree order, which is the later drawn
 * of two at one draw order, as on a page. Each object is read as the
 * nearest node a panel object above it mirrors, or the pseudo-element
 * whose group it is in. A page paints an element's `::before` after the
 * element's own box and before its children, and its `::after` after
 * everything inside it. Objects in no panel, or in one place, are in no
 * order.
 *
 * @param {import('three').Object3D} a
 * @param {import('three').Object3D} b
 * @returns {boolean}
 */
export function isLaterInTree(a, b) {
  return placeAbove(a, placeA) && placeAbove(b, placeB) && isLaterPlace(placeA, placeB);
}

/**
 * Where a page paints a node or a pseudo-element in tree order: at a node's
 * start (`START`), just after its element's start for a `::before`
 * (`BEFORE`), or after all its element holds for an `::after` (`END`).
 *
 * @typedef {{ node: Node, at: number }} Place
 */
const START = 0;
const BEFORE = 1;
const END = 2;

/** Written by each `isLaterInTree`, so a tie allocates nothing. */
const placeA = /** @type {Place} */ ({
  node: /** @type {Node} */ (/** @type {unknown} */ (null)),
  at: START,
});
const placeB = /** @type {Place} */ ({
  node: /** @type {Node} */ (/** @type {unknown} */ (null)),
  at: START,
});

/**
 * @param {Place} a
 * @param {Place} b
 * @returns {boolean}
 */
function isLaterPlace(a, b) {
  if (a.node === b.node) {
    return a.at > b.at;
  }
  const relation = b.node.compareDocumentPosition(a.node);
  if (relation & Node.DOCUMENT_POSITION_CONTAINED_BY) {
    // `a` is inside `b`: after `b`'s start, before its end.
    return b.at !== END;
  }
  if (relation & Node.DOCUMENT_POSITION_CONTAINS) {
    // `b` is inside `a`: only `a`'s end comes after it.
    return a.at === END;
  }
  return (relation & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}

/**
 * Write where `object` is painted into `place`.
 *
 * @param {import('three').Object3D} object
 * @param {Place} place
 * @returns {boolean} Whether it is in a panel.
 */
function placeAbove(object, place) {
  for (
    let node = /** @type {import('three').Object3D | null} */ (object);
    node;
    node = node.parent
  ) {
    const generated = generatedObjects.get(node);
    if (generated) {
      place.node = generated.element;
      place.at = generated.kind === "before" ? BEFORE : END;
      return true;
    }
    const found = objectNodes.get(node);
    if (found) {
      place.node = found;
      place.at = START;
      return true;
    }
  }
  return false;
}

/**
 * Each element's box mesh, and each `::before` and `::after` quad, while
 * it has one mounted.
 *
 * @type {WeakMap<Element | Generated, import('three').Object3D>}
 */
const boxes = new WeakMap();

/**
 * Say which mesh draws an element's box, or a pseudo-element's quad, or
 * that none does any more, so the scan that hit-tests elements
 * (`hitElement` in `elements/input/dragAndDrop.js`) orders the box by the
 * number the cast compares for that mesh.
 *
 * @param {Element | Generated} element
 * @param {import('three').Object3D | null} mesh
 * @returns {void}
 */
export function setBoxMesh(element, mesh) {
  if (mesh) {
    boxes.set(element, mesh);
  } else {
    boxes.delete(element);
  }
}

/**
 * The order an element's box is drawn at, as the cast reads it for the box's
 * mesh (`getObjectDrawOrder`), or `undefined` while no box mesh is mounted.
 *
 * @param {Element | Generated} element
 * @returns {number | undefined}
 */
export function getBoxDrawOrder(element) {
  const mesh = boxes.get(element);
  return mesh ? getObjectDrawOrder(mesh) : undefined;
}

/**
 * How many draw levels a piece of a layer has to itself (`getLayerBase`):
 * more than the deepest pile of cards a layer climbs through, a level a
 * card. A box's content and a batched box's bias (`BOX_BUCKET_BIAS`) stay
 * within its level's place, so a piece's draws never reach the next's.
 */
export const PIECE_BAND = 4096;

/**
 * The first order of the band `order` is in: the base of the piece that
 * draws at it.
 *
 * @param {number} order
 * @returns {number}
 */
export function bandBase(order) {
  return Math.floor(order / PIECE_BAND) * PIECE_BAND;
}

/**
 * A band drawn at another base than the hit test reads it at, and by how
 * much, written by the panel whose layer draws there (`setHitShift`).
 */
export class HitShift {
  band = 0;
  shift = 0;
}

/**
 * The bands whose hits read at another order than they draw at, each to the
 * record of its shift. A layer of a crossed panel draws its own meshes in
 * the first slot it is drawn in (`layerOrder.js`): the one it falls in
 * whole, or the first that does not skip it, which can be a later slot than
 * its panel's first. The hit test compares the base it would have in its
 * panel's first slot, which is what it compared while every layer was cut
 * in every slot: so no tie between two hits changes hands. Keyed by band
 * alone, since a slot is the renderer's and two panels never draw in one
 * band.
 *
 * @type {Map<number, HitShift>}
 */
const hitShifts = new Map();

/**
 * Say that the band of `record` draws `record.shift` past the order its hits
 * read at, until `clearHitShift` takes it back.
 *
 * @param {HitShift} record
 */
export function setHitShift(record) {
  hitShifts.set(record.band, record);
}

/**
 * Take back a shift `setHitShift` gave, if no other panel has given its band
 * one since: a panel's band in the last frame can be another's in this one,
 * and the other can have walked first.
 *
 * @param {HitShift} record
 */
export function clearHitShift(record) {
  if (hitShifts.get(record.band) === record) {
    hitShifts.delete(record.band);
  }
}

/**
 * The order the hit test compares for something drawn at `order`: the
 * order itself, less its band's shift for a layer whose own meshes draw in
 * a later slot than its panel's first, whole or cut (`HitShift`).
 *
 * @param {number} order
 * @returns {number}
 */
export function toHitOrder(order) {
  if (hitShifts.size === 0) {
    return order;
  }
  const record = hitShifts.get(bandBase(order));
  return record ? order - record.shift : order;
}
