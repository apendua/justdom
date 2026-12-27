import * as THREE from "three";
import { LayerTree } from "./layerTree.js";
import {
  HUD_PANEL_ORDER,
  LAYER_RANK,
  markLayer,
  OVERLAY_PANEL_ORDER,
  PANEL_PIECES,
  PIECE_BAND,
} from "../../drawOrder.js";
import { createDepthClear } from "../blocker.js";

/**
 * @import {Polygon} from './layerTree.js';
 * @import {PanelLayer} from '../../drawOrder.js';
 * @import {LayerReads} from './layerReads.js';
 */

/*
 * The order of a renderer's panels among themselves, and each panel's
 * record of where it falls in it: its slots (`layerOrder.js` walks each
 * panel's own layers within them).
 *
 * - The renderer's panels are ordered by a tree of their own: one
 *   `LayerTree` over the shown panels' roots, in world space, built when a
 *   panel joins, leaves, moves, changes size or is shown or hidden, and
 *   walked from the viewpoint every frame. Each piece of a panel the walk
 *   visits takes the next slot of `PANEL_PIECES` places, and the panel
 *   draws its whole walk once in each of its slots. The tree cuts a panel
 *   only where it passes through another's rectangle (`onlyWhereMet`), so a
 *   panel nothing passes through is one piece and one slot, drawn whole,
 *   back to front. Coplanar panels draw in the order they joined the
 *   renderer's, and a panel not in the tree, hidden or of no size, after
 *   the rest, far to near.
 * - The renderer's panels are in layers (`PortalOptions.layer`): the
 *   world, the overlays and the HUD, drawn in that order. Each layer's
 *   panels are ordered among themselves by a tree of their own, built and
 *   walked as above, and those not in it after them, far to near. The
 *   world's take the slots from 0, the overlays' those from
 *   `OVERLAY_SLOT` and the HUD's those from `HUD_SLOT`, or from the slot
 *   after the layer below's last when the layer below fills its range.
 *   Their middles alone do not order a layer's panels: a readout hung off
 *   to the side of the eye, in front of a menu card straight ahead, has the
 *   farther middle, and drawn first, its depth quad hid the card behind
 *   it. The depth buffer is cleared before each layer but the world's
 *   (`createDepthClear`), so what was drawn in a lower layer hides none of
 *   its panels. What an overlay or HUD panel draws outside its layers, its
 *   loading frame, is held in its first slot (`holdInSlot`), after the
 *   clear. What a panel of any layer draws over itself, its update
 *   indicator, is held after everything in its last slot but its depth quad
 *   (`holdOver`), so that a panel drawn later hides it where it hides the
 *   panel.
 */

/**
 * The first overlay panel's slot: the first that starts at
 * `OVERLAY_PANEL_ORDER` or later.
 */
export const OVERLAY_SLOT = Math.ceil(OVERLAY_PANEL_ORDER / (PANEL_PIECES * PIECE_BAND));

/**
 * The first HUD panel's slot: the first that starts at `HUD_PANEL_ORDER` or
 * later.
 */
export const HUD_SLOT = Math.ceil(HUD_PANEL_ORDER / (PANEL_PIECES * PIECE_BAND));

/** Each layer's first slot, by its rank (`LAYER_RANK`). */
const FIRST_SLOTS = /** @type {readonly number[]} */ ([0, OVERLAY_SLOT, HUD_SLOT]);

/** The place the pieces past a slot share, the last before the quad's. */
export const OVERFLOW = PANEL_PIECES - 2;

/**
 * The base of `place` in the slot that starts at `start`, both in pieces.
 *
 * @param {number} start
 * @param {number} place
 * @returns {number}
 */
export function slotBase(start, place) {
  return (start + Math.min(place, OVERFLOW)) * PIECE_BAND;
}

/** Every panel's record, by its root, for the renderer's tree to find. */
/** @type {WeakMap<Element, PanelSlots>} */
// Not a nodeCache: keyed by a panel's root, set and deleted by that panel's
// `PanelSlots`.
const panels = new WeakMap();

/**
 * How far apart, in world units, two panels' planes may be and still share
 * a node of the renderer's tree: ten micrometres for a scene in metres.
 */
const PANELS_COPLANAR = 1e-5;

/**
 * Of two coplanar panels, the one that joined the renderer's first, which
 * the tree keeps between builds whatever the viewer has done since.
 *
 * @param {Polygon} a
 * @param {Polygon} b
 * @returns {number}
 */
function joinedFirst(a, b) {
  return a.index - b.index;
}

/**
 * The panel a piece of the renderer's tree is of.
 *
 * @param {Polygon} piece
 * @returns {PanelSlots}
 */
function panelOf(piece) {
  return /** @type {PanelSlots} */ (panels.get(/** @type {Element} */ (piece.layer)));
}

/** @type {WeakMap<object, PanelOrder>} */
const orders = new WeakMap();

/** Scratch, for one panel at a time. */
const middle = new THREE.Vector3();

/**
 * Where a layer's plane was when the tree was last built.
 *
 * @typedef {object} Placed
 * @property {THREE.Matrix4} matrix
 * @property {number} width
 * @property {number} height
 */

/**
 * The panels under one renderer, the frame they were last sorted in, and
 * the array they are sorted in, kept.
 */
export class PanelOrder {
  /** The frame the panels were last sorted in. */
  time = Number.NaN;
  /** @type {Set<PanelSlots>} */
  panels = new Set();
  /** @type {PanelSlots[]} */
  sorted = [];
  /** Each layer's first slot, by rank, as last sorted. */
  starts = [...FIRST_SLOTS];
  /** Each layer's tree, by rank (`sortPanels`). */
  trees = FIRST_SLOTS.map(
    () => new LayerTree({ coplanar: PANELS_COPLANAR, tie: joinedFirst, onlyWhereMet: true }),
  );
  /** Whether each layer's tree is to be built again, by rank: written by each sort. */
  build = FIRST_SLOTS.map(() => true);
  /** Whether a panel joined or left since the trees were last built. */
  changed = true;
  /**
   * How many times a sort has built each layer's tree, by rank, which tells
   * a panel of that layer its outcomes are stale (`#freshenOutcomes` in
   * `layerOrder.js`).
   */
  builds = FIRST_SLOTS.map(() => 0);
  /** How many slots its walk has given so far. */
  slots = 0;
  /**
   * Give a piece the next slot.
   *
   * @param {Polygon} piece
   */
  visit = (piece) => {
    panelOf(piece).addSlot(this.slots, piece);
    this.slots += 1;
  };

  /**
   * The panels under a renderer, made the first time it is asked for.
   *
   * @param {object} renderer
   * @returns {PanelOrder}
   */
  static of(renderer) {
    let order = orders.get(renderer);
    if (!order) {
      order = new PanelOrder();
      orders.set(renderer, order);
    }
    return order;
  }

  /**
   * Put a panel among these, taking it out of the renderer's it was among.
   * Says whether it moved, which tells it its outcomes are stale.
   *
   * @param {PanelSlots} slots
   * @returns {boolean}
   */
  join(slots) {
    if (slots.panelOrder === this) {
      return false;
    }
    slots.panelOrder?.leave(slots);
    slots.panelOrder = this;
    this.panels.add(slots);
    this.changed = true;
    return true;
  }

  /**
   * Take a panel out of these, if it is among them.
   *
   * @param {PanelSlots} slots
   */
  leave(slots) {
    if (!this.panels.delete(slots)) {
      return;
    }
    slots.panelOrder = null;
    this.changed = true;
    if (this.panels.size === 0) {
      // Nothing builds the trees again, and their polygons hold the roots.
      for (const tree of this.trees) {
        tree.release();
      }
    }
  }

  /**
   * Sort the panels from `from`, once a frame.
   *
   * @param {number} time The frame's.
   * @param {THREE.Vector3} from
   */
  sort(time, from) {
    if (this.time !== time) {
      this.time = time;
      sortPanels(this, from);
    }
  }
}

/**
 * A panel's place among the renderer's panels: where its root stood, its
 * distance, its slots, and what it draws at their edges, its depth clear
 * and depth quad and the meshes held in its first slot.
 */
export class PanelSlots {
  /** @type {THREE.Object3D} */
  #container;
  /** @type {Element} */
  #root;
  /** The root's size (`LayerReads.sizeOf`). @type {LayerReads["sizeOf"]} */
  #sizeOf;
  /** @type {THREE.Mesh | null} */
  #depthQuad;
  /**
   * An overlay's or HUD panel's depth clear, first in its layer's slots;
   * null for a world panel.
   *
   * @type {THREE.Mesh | null}
   */
  #depthClear = null;
  /**
   * The meshes held in the slot (`holdInSlot`), each with its order in it.
   * @type {Map<THREE.Mesh, number>}
   */
  #held = new Map();
  /** What the panel draws over itself (`holdOver`). @type {THREE.Mesh | null} */
  #over = null;
  /** What takes the layer's mark off its container. @type {(() => void) | null} */
  #removeLayer = null;
  /** The rank of the panel's layer (`PortalOptions.layer`, `LAYER_RANK`). */
  rank = LAYER_RANK.world;
  /**
   * The renderer's panels this one is among, once it has joined them.
   * Written by `PanelOrder.join` and `leave`.
   *
   * @type {PanelOrder | null}
   */
  panelOrder = null;
  /** The panel's place among the panels, in pieces: its first slot's. */
  #offset = 0;
  /**
   * Where each of the panel's slots starts, in pieces, in the order the
   * renderer's tree walked them; one for a panel no other panel cuts.
   *
   * @type {number[]}
   */
  #slots = [0];
  /**
   * For each of `#slots`, the piece of the panel's root the renderer's tree
   * drew there, whose half-planes, in world space, cut it out; or null for
   * a panel the tree did not cut.
   *
   * @type {(Polygon | null)[]}
   */
  #slotPieces = [null];
  /** Its distance from the viewpoint, as the panels were last sorted. */
  distance = 0;
  /** Whether the renderer's tree, as last built, holds the panel's root. */
  inTree = false;
  /**
   * Where the panel's root stood, its size, and whether it was shown, when
   * `movedInScene` last read them.
   *
   * @type {Placed & { shown: boolean }}
   */
  #inScene = { matrix: new THREE.Matrix4(), width: Number.NaN, height: 0, shown: false };

  /**
   * @param {object} options
   * @param {THREE.Object3D} options.container The portal's container, the
   *   panel's frame.
   * @param {Element} options.root The portal's root element.
   * @param {LayerReads["sizeOf"]} options.sizeOf How the root's size is
   *   read (`LayerReads`).
   * @param {THREE.Mesh | null} options.depthQuad
   * @param {PanelLayer} [options.layer] The layer the panel draws in
   *   (`PortalOptions.layer`).
   */
  constructor({ container, root, sizeOf, depthQuad, layer = "world" }) {
    this.#container = container;
    this.#root = root;
    this.#sizeOf = sizeOf;
    this.#depthQuad = depthQuad;
    panels.set(root, this);
    if (layer !== "world") {
      const rank = LAYER_RANK[layer];
      this.rank = rank;
      // In the layer's slots before the first sort too.
      this.#offset = FIRST_SLOTS[rank] * PANEL_PIECES;
      this.#depthClear = createDepthClear(layer);
      // Placed now, not at the first walk: a clear left at 0 until then
      // would clear before everything transparent.
      this.#depthClear.renderOrder = clearOrder(FIRST_SLOTS[rank]);
      container.add(this.#depthClear);
      this.#removeLayer = markLayer(container, layer);
    }
  }

  /**
   * Where each of the panel's slots starts, in pieces.
   *
   * @returns {readonly number[]}
   */
  get slots() {
    return this.#slots;
  }

  /**
   * The piece of the panel's root drawn in each slot, or null.
   *
   * @returns {readonly (Polygon | null)[]}
   */
  get slotPieces() {
    return this.#slotPieces;
  }

  /** The panel's place among the panels, in pieces: its first slot's. */
  get offset() {
    return this.#offset;
  }

  /**
   * How many times the renderer's panels have built the tree of the
   * panel's layer; undefined before the panel joins them.
   *
   * @returns {number | undefined}
   */
  get builds() {
    return this.panelOrder?.builds[this.rank];
  }

  /**
   * Put what the panel draws at the edges of its slots: the depth quad last
   * in its last slot, after what it draws over itself, the depth clear
   * before its layer's first, and the held meshes in its first.
   */
  place() {
    // The place after every piece's in the panel's last slot, the only one
    // these two draw in.
    const end = (this.#slots[this.#slots.length - 1] + PANEL_PIECES - 1) * PIECE_BAND;
    if (this.#over) {
      // Each frame, since a walk that moves the root's base takes the mesh
      // for one of the root's (`LayerOrder`'s `#rebaseMesh`).
      this.#over.renderOrder = end;
    }
    if (this.#depthQuad) {
      this.#depthQuad.renderOrder = end + 1;
    }
    if (this.#depthClear) {
      // Before the layer's first slot, after the last slot of the layer
      // below and its strips. Every clear of the layer is here, and the
      // first drawn clears for all (`createDepthClear`).
      this.#depthClear.renderOrder = clearOrder(
        this.panelOrder?.starts[this.rank] ?? FIRST_SLOTS[this.rank],
      );
    }
    // Only an overlay's or HUD panel's loading frame is held, so a panel
    // with nothing held starts no iterator.
    if (this.#held.size > 0) {
      for (const [mesh, order] of this.#held) {
        mesh.renderOrder = this.#offset * PIECE_BAND + order;
      }
    }
  }

  /**
   * Hold the meshes under `object`, which the panel draws outside its
   * layers, at their orders counted from the start of the panel's slot
   * rather than from 0: an overlay's or HUD panel's loading frame, which
   * would otherwise draw before its layer's depth clear and be hidden by
   * what was drawn before.
   *
   * @param {THREE.Object3D} object
   */
  holdInSlot(object) {
    object.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        this.#held.set(child, child.renderOrder);
      }
    });
  }

  /**
   * Draw `mesh` over the panel: after every layer of it, in its last slot,
   * and before its depth quad.
   *
   * @param {THREE.Mesh} mesh
   */
  holdOver(mesh) {
    this.#over = mesh;
  }

  /**
   * The distance from `from` to the panel's middle.
   *
   * @param {THREE.Vector3} from
   * @returns {number}
   */
  distanceTo(from) {
    const { width, height } = this.#sizeOf(this.#root);
    this.#container.updateWorldMatrix(true, false);
    return middle
      .set(width / 2, height / 2, 0)
      .applyMatrix4(this.#container.matrixWorld)
      .distanceTo(from);
  }

  /** Take the panel out of its slots, for `sortPanels` to give it new ones. */
  clearSlots() {
    this.#slots.length = 0;
    this.#slotPieces.length = 0;
  }

  /**
   * Give the panel its next slot among the panels, for one piece of it.
   *
   * @param {number} slot
   * @param {Polygon | null} piece The piece of its root the renderer's tree
   *   drew there, or null for the panel whole.
   */
  addSlot(slot, piece) {
    if (this.#slots.length === 0) {
      this.#offset = slot * PANEL_PIECES;
    }
    this.#slots.push(slot * PANEL_PIECES);
    this.#slotPieces.push(piece);
  }

  /**
   * Read where the panel's root stands in the world, its size, and whether
   * it is shown, for the renderer's tree. Says whether any of them changed
   * since the last read, which builds the tree again (`sortPanels`).
   *
   * @returns {boolean}
   */
  movedInScene() {
    const { width, height } = this.#sizeOf(this.#root);
    this.#container.updateWorldMatrix(true, false);
    const shown = isShown(this.#container);
    const placed = this.#inScene;
    if (
      placed.shown === shown &&
      placed.width === width &&
      placed.height === height &&
      placed.matrix.equals(this.#container.matrixWorld)
    ) {
      return false;
    }
    placed.shown = shown;
    placed.width = width;
    placed.height = height;
    // Not placed: a record of where the panel was, not an object.
    placed.matrix.copy(this.#container.matrixWorld);
    return true;
  }

  /**
   * Add the panel's root to the renderer's tree, where `movedInScene` last
   * read it, if it is shown.
   *
   * @param {LayerTree} tree
   */
  addTo(tree) {
    const placed = this.#inScene;
    this.inTree =
      placed.shown && tree.add(this.#root, 0, placed.matrix, placed.width, placed.height);
  }

  /** The panel is going: take it out of the renderer's panels. */
  dispose() {
    panels.delete(this.#root);
    this.panelOrder?.leave(this);
    this.#held.clear();
    this.#over = null;
    this.#depthClear?.removeFromParent();
    this.#depthClear = null;
    this.#removeLayer?.();
    this.#removeLayer = null;
  }
}

/**
 * Order a renderer's panels from `from`, a layer at a time from the world
 * up: each layer's panels by the walk of its tree, a slot a piece from the
 * layer's first slot (`FIRST_SLOTS`), or from the slot after the layer
 * below's last when the layer below fills its range, and those not in the
 * tree after them, far to near. A tree is built again when a panel joins
 * or leaves, or one of its panels moves, changes size, or is shown or
 * hidden, and walked every frame.
 *
 * @param {PanelOrder} scene
 * @param {THREE.Vector3} from
 */
function sortPanels(scene, from) {
  const build = scene.build;
  build.fill(scene.changed);
  scene.changed = false;
  for (const panel of scene.panels) {
    panel.distance = panel.distanceTo(from);
    panel.clearSlots();
    if (panel.movedInScene()) {
      build[panel.rank] = true;
    }
  }
  for (let rank = 0; rank < FIRST_SLOTS.length; rank += 1) {
    if (build[rank]) {
      buildTree(scene, rank);
      scene.builds[rank] += 1;
    }
  }
  // What no tree holds, by layer, and each layer far to near.
  const sorted = scene.sorted;
  sorted.length = 0;
  for (const panel of scene.panels) {
    if (!panel.inTree) {
      sorted.push(panel);
    }
  }
  sorted.sort(lowerLayerFirst);
  scene.slots = 0;
  let next = 0;
  for (let rank = 0; rank < FIRST_SLOTS.length; rank += 1) {
    const start = Math.max(FIRST_SLOTS[rank], scene.slots);
    scene.starts[rank] = start;
    scene.slots = start;
    scene.trees[rank].walk(from, scene.visit);
    while (next < sorted.length && sorted[next].rank === rank) {
      sorted[next].addSlot(scene.slots, null);
      scene.slots += 1;
      next += 1;
    }
  }
}

/**
 * Build one layer's tree again from its panels.
 *
 * @param {PanelOrder} scene
 * @param {number} rank The layer's (`LAYER_RANK`).
 */
function buildTree(scene, rank) {
  const tree = scene.trees[rank];
  tree.begin();
  for (const panel of scene.panels) {
    if (panel.rank === rank) {
      panel.addTo(tree);
    }
  }
  tree.build();
}

/**
 * Whether an object is drawn: shown, as every object above it is, up to a
 * scene.
 *
 * @param {THREE.Object3D} object
 * @returns {boolean}
 */
function isShown(object) {
  let each = object;
  while (each.parent) {
    if (!each.visible) {
      return false;
    }
    each = each.parent;
  }
  return each.visible && /** @type {THREE.Scene} */ (each).isScene === true;
}

/**
 * Where a layer's depth clear draws: half an order before the layer's
 * first slot.
 *
 * @param {number} start The layer's first slot.
 * @returns {number}
 */
function clearOrder(start) {
  return start * PANEL_PIECES * PIECE_BAND - 0.5;
}

/**
 * Far to near.
 *
 * @param {PanelSlots} a
 * @param {PanelSlots} b
 * @returns {number}
 */
function fartherFirst(a, b) {
  return b.distance - a.distance;
}

/**
 * The panels of lower layers first, and each layer far to near.
 *
 * @param {PanelSlots} a
 * @param {PanelSlots} b
 * @returns {number}
 */
function lowerLayerFirst(a, b) {
  return a.rank - b.rank || fartherFirst(a, b);
}
