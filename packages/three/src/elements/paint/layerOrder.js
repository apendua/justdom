import * as THREE from "three";
import { createProperty } from "justdom-signal";
import { bandBase, getElevation, setLayerBase } from "./elevation.js";
import { inkOutcome, CUT, SKIP, WHOLE } from "./halfPlanes.js";
import { LayerTree } from "./layerTree.js";
import { getBorderBoxSize } from "../mirror/geometryReads.js";
import { isGenerated } from "../pseudoElements.js";
import { clearHitShift, HitShift, isDraw, setHitShift } from "../../drawOrder.js";
import { KEEP_INK, REBUILD } from "./paintPlan.js";
import { OVERFLOW, PanelOrder, PanelSlots, slotBase } from "./panelOrder.js";
import { eachMesh, LayerCut, LayerOutcomes, Outcome } from "./layerCut.js";

/**
 * @import {Polygon} from './layerTree.js';
 * @import {PaintNode} from './elevation.js';
 * @import {PanelLayer} from '../../drawOrder.js';
 * @import {CutPlan, Ink} from './paintPlan.js';
 * @import {Placed} from './panelOrder.js';
 * @import {Based, Walked} from './layerCut.js';
 */

/*
 * The order a panel draws its layers in, from where the viewer stands. Within a
 * layer the draw level orders everything (`getDrawLevel`); between layers the
 * panel's tree does (`layerTree.js`), walked from the viewpoint every frame.
 *
 * - The tree is built when a layer appears or goes, or when a layer's plane
 *   moves: its object's matrix in the panel's frame, or its border box's
 *   size, changes. The matrix is composed from the local matrices between
 *   the object and the container, which are the same numbers to the bit
 *   while nothing in the panel moves, however the panel moves in the world.
 *   A layer's content changing builds nothing.
 * - The walk visits the pieces back to front. The first piece of a layer it
 *   visits is drawn by the layer's own meshes, which the walk moves by
 *   writing the layer's base (`setLayerBase`): the piece's place in the
 *   walk, a `PIECE_BAND` a place, from the panel's place among the panels.
 *   The base is written only when it moves, so a walk that finds the order
 *   it found last frame changes nothing. When it moves, or is written for
 *   the first time, the walk also moves the layer's meshes to it in that
 *   frame (`#rebase`), ahead of the mirror's effects, which the batch and
 *   the cut cannot wait for.
 * - A layer the walk finds in pieces is cut by the panel's `LayerCut`
 *   (`layerCut.js`), which draws each further piece with proxies.
 * - The panel's place among the renderer's panels, its slots, comes from
 *   the renderer's `PanelOrder` (`panelOrder.js`), which the panel's
 *   `PanelSlots` joins at its first frame. A panel another crosses draws its
 *   walk once in each of its slots, each layer in the slots its ink reaches
 *   (`#readOutcomes`).
 *
 * Nothing is made a frame once the pools hold what the panel needs. The
 * tree's polygons and the walk's order come back at each build and grow
 * only when a layer appears.
 */

/**
 * What `#rebase` moves a layer's meshes from when the walk places it for
 * the first time: no band, since a band is never below 0.
 */
const FIRST_BASE = -1;

/**
 * The panel's order, for its boxes to tell it which elements are layers.
 * Null outside a portal.
 */
export const LayerOrderContext = createProperty(
  /**
   * @returns {LayerOrder | null}
   */
  () => null,
);

/** Every panel's order, by its root, for a test or a snapshot to ask. */
/** @type {WeakMap<Element, LayerOrder>} */
// Not a nodeCache: keyed by a panel's root, set and deleted by that panel's
// `LayerOrder`.
const orders = new WeakMap();

/**
 * The order of the panel under `root`, if a portal draws it.
 *
 * @param {Element} root
 * @returns {LayerOrder | undefined}
 */
export function getLayerOrder(root) {
  return orders.get(root);
}

/** Scratch, for one panel's walk at a time. */
const panelFromWorld = new THREE.Matrix4();
const layerToPanel = new THREE.Matrix4();
const viewpoint = new THREE.Vector3();
const middle = new THREE.Vector3();

export class LayerOrder {
  /** @type {THREE.Object3D} */
  #container;
  /** @type {Element} */
  #root;
  /** @type {(layer: PaintNode) => THREE.Object3D | undefined} */
  #objectOf;
  /**
   * Each band's ink, as the batch's flushes leave it, which the walk reads
   * while another panel crosses this one.
   *
   * @type {Ink}
   */
  #ink;
  /** Whether the walk answers that the batch keeps ink (`KEEP_INK`). */
  #keepsInk = false;
  /** Whether this walk moved a base or changed the cut (`REBUILD`). */
  #rebuild = false;
  /** The panel's place among the renderer's panels. @type {PanelSlots} */
  #panelSlots;
  /** The panel's cut. @type {LayerCut} */
  #layerCut;

  /** @type {Set<PaintNode>} */
  #layers = new Set();
  /** @type {Map<PaintNode, Placed>} */
  #placed = new Map();
  /** Whether a layer came or went since the last build. */
  #changed = true;
  #tree = new LayerTree();

  /** The pieces of the last walk, in order. @type {Polygon[]} */
  #order = [];
  /**
   * Each layer's base, kept from walk to walk, so that a walk writes into
   * records and a table it already has. @type {Map<PaintNode, Based>}
   */
  #based = new Map();
  /** The records of the layers the last walk gave a base. @type {Based[]} */
  #bases = [];
  /** How many walks the panel has taken, which tells this one's bases. */
  #walks = 0;
  /** Whether a layer went since the last walk, for it to forget its base. */
  #forget = false;
  /**
   * The layers' objects, each to its layer, which stop a search for a
   * layer's meshes at a nested layer. Brought up to date before each
   * search (`#mapLayers`) rather than emptied after it, so that a walk
   * that cuts gives the map no new table.
   * @type {Map<THREE.Object3D, PaintNode>}
   */
  #layerOf = new Map();
  /**
   * The band `#rebase` moves meshes from, or `FIRST_BASE` for a layer with
   * none, and the one it moves them to.
   */
  #from = 0;
  #to = 0;
  /**
   * In a panel another crosses, what each piece of the renderer's tree
   * does to each layer (`SKIP`, `WHOLE` or `CUT`), by the piece: the walk
   * hands the pieces out to slots again every frame, and a piece keeps its
   * planes until its layer's tree builds again. An outcome holds while its
   * stamps are the panel's `#epoch` and its layer's `marks`; a stale one is
   * made again where it is kept when next read (`#readOutcomes`), so
   * nothing is emptied or made a frame once every pair has its entry.
   *
   * @type {Map<PaintNode, LayerOutcomes>}
   */
  #outcomes = new Map();
  /**
   * Counts the builds of the panel's layer's tree in the renderer's, as far
   * as the outcomes know them: one past the last, an outcome made before
   * is stale.
   */
  #epoch = 0;
  /** The builds of that tree `#epoch` last counted (`PanelSlots.builds`). */
  #sceneBuilds = -1;
  /** The shifts this panel gave the hit test, the first `#shiftsUsed`. @type {HitShift[]} */
  #shifts = [];
  #shiftsUsed = 0;
  /** How many outcomes the walks have made (`#readOutcomes`). For tests. */
  tested = 0;
  /**
   * Move a mesh in `#from`'s band to the same level in `#to`'s, if it draws
   * colour and is not one of the batch's draws (`#rebase`). For a layer's
   * first base, a mesh in any band but `#to`'s.
   *
   * @param {THREE.Mesh} mesh
   */
  #rebaseMesh = (mesh) => {
    const material = /** @type {THREE.Material} */ (mesh.material);
    if (material.colorWrite === false || isDraw(mesh)) {
      return;
    }
    const band = bandBase(mesh.renderOrder);
    if (band === this.#from || (this.#from === FIRST_BASE && band !== this.#to)) {
      mesh.renderOrder = this.#to + (mesh.renderOrder - band);
    }
  };
  /** @param {Polygon} piece */
  #visit = (piece) => {
    piece.place = this.#order.length;
    this.#order.push(piece);
  };

  /**
   * @param {object} options
   * @param {THREE.Object3D} options.container The portal's container, the
   *   panel's frame.
   * @param {Element} options.root The portal's root element.
   * @param {(node: Element) => THREE.Object3D | undefined} options.objectOf
   * @param {CutPlan} options.cutPlan Where the walk writes its cut, for the
   *   panel's batch to read (`paintPlan.js`).
   * @param {Ink} options.ink The batch's ink (`PaintBatch.ink`).
   * @param {readonly THREE.Mesh[]} options.draws The batch's draws
   *   (`PaintBatch.draws`).
   * @param {THREE.Mesh | null} options.depthQuad
   * @param {PanelLayer} [options.layer] The layer the panel draws in
   *   (`PortalOptions.layer`).
   */
  constructor({ container, root, objectOf, cutPlan, ink, draws, depthQuad, layer = "world" }) {
    this.#container = container;
    this.#root = root;
    // A lifted pseudo-element is no node the portal holds an object for;
    // it says itself which object it is drawn under.
    this.#objectOf = (layer) =>
      isGenerated(layer) ? (layer.layerObject ?? undefined) : objectOf(layer);
    this.#ink = ink;
    this.#layers.add(root);
    orders.set(root, this);
    this.#panelSlots = new PanelSlots({ container, root, depthQuad, layer });
    /** @type {Walked} */
    const walked = {
      order: this.#order,
      bases: this.#bases,
      based: this.#based,
      outcomes: this.#outcomes,
      layerOf: this.#layerOf,
      slots: this.#panelSlots,
    };
    this.#layerCut = new LayerCut({
      walked,
      container,
      root,
      objectOf: this.#objectOf,
      draws,
      cutPlan,
    });
  }

  /**
   * Which layers the last walk cut in pieces, as the panel's batch reads
   * them (`paintPlan.js`).
   *
   * @returns {Readonly<CutPlan>}
   */
  get cutPlan() {
    return this.#layerCut.cutPlan;
  }

  /**
   * The panel's place among the renderer's panels, for a test to put it in
   * a slot.
   *
   * @returns {PanelSlots}
   */
  get panelSlots() {
    return this.#panelSlots;
  }

  /**
   * An element of the panel, or a pseudo-element, became the root of a
   * layer.
   *
   * @param {PaintNode} layer
   */
  addLayer(layer) {
    this.#layers.add(layer);
    this.#changed = true;
  }

  /**
   * An element of the panel, or a pseudo-element, is no longer the root of
   * a layer.
   *
   * @param {PaintNode} layer
   */
  removeLayer(layer) {
    if (layer !== this.#root && this.#layers.delete(layer)) {
      this.#placed.delete(layer);
      // Its base stays until the next walk: the cut that ends this one
      // still draws it.
      this.#forget = true;
      this.#changed = true;
    }
  }

  /**
   * One frame's walk, from where the renderer's viewer stands: sort the
   * renderer's panels if this frame has not, then walk this one. The cut
   * follows once the batches have flushed (`cut`).
   *
   * @param {number} time The frame's, which tells this panel whether the
   *   panels have been sorted yet.
   * @param {THREE.WebGLRenderer} renderer
   * @param {THREE.Camera} camera
   * @returns {number} What the walk answers the batch (`walk`).
   */
  frame(time, renderer, camera) {
    const viewer = renderer.xr.isPresenting ? renderer.xr.getCamera() : camera;
    viewpoint.setFromMatrixPosition(viewer.matrixWorld);
    const panels = PanelOrder.of(renderer);
    if (panels.join(this.#panelSlots)) {
      this.#sceneBuilds = -1;
    }
    panels.sort(time, viewpoint);
    return this.walk(viewpoint);
  }

  /**
   * Walk the panel's tree from `from`, in world space, and put every layer
   * where the walk does, by its base. Builds the tree first if a layer came,
   * went or moved. Before the batches flush, which lay the layers' boxes
   * and runs into draws by the orders the bases give them; `cut` comes
   * after.
   *
   * Answers what the batch is to do before it flushes, which
   * `flushBatches` does (`paintPlan.js`): `REBUILD` when a base moved or
   * the cut changed, and `KEEP_INK` while another panel crosses this one,
   * the one case that reads ink.
   *
   * @param {THREE.Vector3} from
   * @returns {number}
   */
  walk(from) {
    this.#rebuild = false;
    this.#container.updateWorldMatrix(true, false);
    panelFromWorld.copy(this.#container.matrixWorld).invert();
    if (this.#moved()) {
      this.#build();
    }
    const local = middle.copy(from).applyMatrix4(panelFromWorld);
    this.#order.length = 0;
    this.#tree.walk(local, this.#visit);
    this.#place();
    if (this.#layerCut.find()) {
      this.#rebuild = true;
    }
    this.#panelSlots.place();
    return (this.#rebuild ? REBUILD : 0) | (this.#keepsInk ? KEEP_INK : 0);
  }

  /**
   * Hold the meshes under `object`, which the panel draws outside its
   * layers, in its first slot (`PanelSlots.holdInSlot`).
   *
   * @param {THREE.Object3D} object
   */
  holdInSlot(object) {
    this.#panelSlots.holdInSlot(object);
  }

  /**
   * Cut the layers the last walk found cut in pieces: their meshes as the
   * first piece, a proxy of each for every further one. After the batches
   * flush, so that the draws cut are the ones this frame draws.
   */
  cut() {
    if (this.#layerCut.holdsAny) {
      // What every cut layer's meshes are found among, gathered once a
      // walk: the layers' objects, which stop a search at a nested layer.
      this.#mapLayers();
    }
    this.#layerCut.apply();
  }

  /**
   * The pieces of the last walk, back to front: each a layer and the
   * half-planes that cut it out.
   *
   * @returns {readonly Polygon[]}
   */
  pieces() {
    return this.#order;
  }

  /** The panel is going: forget it among the panels. */
  dispose() {
    this.#layerCut.dispose();
    orders.delete(this.#root);
    this.#panelSlots.dispose();
    this.#clearShifts();
  }

  /**
   * Whether a layer came or went, or one's plane moved, since the last
   * build. Brings the record of where each is up to date.
   *
   * @returns {boolean}
   */
  #moved() {
    let moved = this.#changed;
    this.#changed = false;
    for (const layer of this.#layers) {
      // A layer the page has taken out is a layer until the mirror's flush
      // reaches its removal, which its budget can leave for a later frame.
      // It has no place meanwhile: out of the tree from the walk that finds
      // it gone, and keeping the base it had (`#place`).
      if (!this.#root.contains(nodeOf(layer))) {
        if (this.#placed.delete(layer)) {
          moved = true;
        }
        continue;
      }
      const object = this.#objectOf(layer);
      if (!object) {
        continue;
      }
      if (!inPanel(object, this.#container, layerToPanel)) {
        continue;
      }
      const { width, height } = isGenerated(layer)
        ? layer.quad()
        : getBorderBoxSize(/** @type {HTMLElement} */ (layer));
      let placed = this.#placed.get(layer);
      if (!placed) {
        placed = { matrix: new THREE.Matrix4(), width: Number.NaN, height: 0 };
        this.#placed.set(layer, placed);
      }
      if (
        placed.width !== width ||
        placed.height !== height ||
        !placed.matrix.equals(layerToPanel)
      ) {
        // Not placed: a record of where the layer was, not an object.
        placed.matrix.copy(layerToPanel);
        placed.width = width;
        placed.height = height;
        moved = true;
      }
    }
    return moved;
  }

  #build() {
    const tree = this.#tree;
    tree.begin();
    for (const layer of this.#layers) {
      const placed = this.#placed.get(layer);
      if (placed) {
        const depth = getElevation(layer);
        tree.add(layer, depth, placed.matrix, placed.width, placed.height);
      }
    }
    tree.build();
  }

  /**
   * Make stale the outcomes a build of the panel's layer's tree in the
   * renderer's moved, and those of the layers whose ink the last flush
   * marked, before `#place` reads them. A build of the panel's own tree
   * changes nothing an outcome is made from: a layer whose plane moved has
   * moved its ink, which the flush marks, and a new layer has no ink yet.
   * A layer is known to the batch by the band the last walk put it in,
   * which is where the flush since drew it.
   */
  #freshenOutcomes() {
    const builds = this.#panelSlots.builds;
    if (builds !== undefined && builds !== this.#sceneBuilds) {
      this.#sceneBuilds = builds;
      this.#epoch += 1;
    }
    const marks = this.#ink.marks;
    if (marks.length === 0) {
      return;
    }
    const bases = this.#bases;
    for (let index = 0; index < bases.length; index += 1) {
      const { layer, base } = bases[index];
      const outcomes = this.#outcomes.get(layer);
      if (outcomes && marks.includes(base)) {
        outcomes.marks += 1;
      }
    }
    marks.length = 0;
  }

  /**
   * Write each layer's base from the walk, the layers it missed last, and
   * move what the panel draws to them (`#rebase`).
   */
  #place() {
    // Ink is kept only while another panel crosses this one, the one case
    // that reads it. The batch starts keeping it once the walk answers, so
    // a walk that turns it on reads none (`Ink.inkOf`), and every layer it
    // reaches comes out `CUT`.
    this.#keepsInk = this.#panelSlots.slots.length > 1;
    this.#freshenOutcomes();
    if (this.#forget) {
      this.#forget = false;
      for (const layer of this.#based.keys()) {
        if (!this.#layers.has(layer)) {
          this.#based.delete(layer);
          this.#outcomes.delete(layer);
        }
      }
    }
    this.#walks += 1;
    this.#bases.length = 0;
    const order = this.#order;
    let place = 0;
    for (let index = 0; index < order.length; index += 1) {
      this.#giveBase(order[index].layer, place);
      place += 1;
    }
    // A layer with no plane to give, one with no area or past a perspective's
    // eye, is drawn whole, after the rest. One the page has taken out keeps
    // the base it had, so that it does not draw over the rest until the
    // mirror takes it down.
    for (const layer of this.#layers) {
      if (!this.#hasBase(layer) && this.#root.contains(nodeOf(layer))) {
        this.#giveBase(layer, place);
        place += 1;
      }
    }
    const bases = this.#bases;
    let moved = false;
    for (let index = 0; index < bases.length; index += 1) {
      const { layer, base, was } = bases[index];
      setLayerBase(layer, base);
      moved ||= was !== base;
    }
    this.#shiftHits();
    if (moved) {
      this.#rebase();
    }
  }

  /**
   * Tell the hit test the bands this walk put in another slot than the
   * panel's first, and by how much (`toHitOrder`), and take back the ones
   * the last walk told it, if they changed.
   */
  #shiftHits() {
    const bases = this.#bases;
    const shifts = this.#shifts;
    let count = 0;
    let changed = false;
    for (let index = 0; index < bases.length; index += 1) {
      const { base, hit } = bases[index];
      if (base !== hit) {
        const record = shifts[count];
        changed ||=
          count >= this.#shiftsUsed || record.band !== base || record.shift !== base - hit;
        count += 1;
      }
    }
    if (!changed && count === this.#shiftsUsed) {
      return;
    }
    this.#clearShifts();
    count = 0;
    for (let index = 0; index < bases.length; index += 1) {
      const { base, hit } = bases[index];
      if (base !== hit) {
        if (count === shifts.length) {
          shifts.push(new HitShift());
        }
        const record = shifts[count];
        record.band = base;
        record.shift = base - hit;
        setHitShift(record);
        count += 1;
      }
    }
    this.#shiftsUsed = count;
  }

  /** Take back every shift the panel gave the hit test. */
  #clearShifts() {
    for (let index = 0; index < this.#shiftsUsed; index += 1) {
      clearHitShift(this.#shifts[index]);
    }
    this.#shiftsUsed = 0;
  }

  /**
   * Whether this walk gave the layer a base.
   *
   * @param {PaintNode} layer
   * @returns {boolean}
   */
  #hasBase(layer) {
    return this.#based.get(layer)?.walk === this.#walks;
  }

  /**
   * Give the layer the base of `place`, unless this walk gave it one.
   *
   * @param {PaintNode} layer
   * @param {number} place
   */
  #giveBase(layer, place) {
    const walk = this.#walks;
    let based = this.#based.get(layer);
    if (!based) {
      based = {
        layer,
        base: Number.NaN,
        walk: 0,
        was: Number.NaN,
        place: 0,
        hit: 0,
        first: 0,
        whole: -1,
      };
      this.#based.set(layer, based);
    } else if (based.walk === walk) {
      return;
    }
    based.was = based.walk === walk - 1 ? based.base : Number.NaN;
    based.place = place;
    based.hit = this.#baseAt(place);
    this.#readOutcomes(based);
    based.base = based.first > 0 ? slotBase(this.#panelSlots.slots[based.first], place) : based.hit;
    based.walk = walk;
    this.#bases.push(based);
  }

  /**
   * Find, for a layer `#giveBase` is placing, the slots it is drawn in:
   * `first` and `whole` (`Based`). In a panel another crosses, from its
   * outcome in each slot's piece, made now if no outcome is kept for it.
   * A layer at a place past the slot's shares its band with others, so its
   * ink is not its own: it is cut in every slot, as is one skipped in
   * every slot, which only an ink the batch has not laid yet can be.
   *
   * @param {Based} based Its record, `was` and `place` written.
   */
  #readOutcomes(based) {
    based.first = 0;
    based.whole = -1;
    const slots = this.#panelSlots.slots;
    if (slots.length <= 1) {
      return;
    }
    if (based.place >= OVERFLOW) {
      based.first = -1;
      return;
    }
    let outcomes = this.#outcomes.get(based.layer);
    if (!outcomes) {
      outcomes = new LayerOutcomes();
      this.#outcomes.set(based.layer, outcomes);
    }
    let first = -1;
    for (let slot = 0; slot < slots.length; slot += 1) {
      const piece = this.#panelSlots.slotPieces[slot];
      let outcome = CUT;
      if (piece) {
        let kept = outcomes.byPiece.get(piece);
        if (!kept) {
          kept = new Outcome();
          outcomes.byPiece.set(piece, kept);
        }
        if (kept.epoch !== this.#epoch || kept.marks !== outcomes.marks) {
          const ink = Number.isNaN(based.was) ? null : this.#ink.inkOf(based.was);
          kept.value = ink ? inkOutcome(ink, this.#container.matrixWorld, piece) : CUT;
          this.tested += 1;
          kept.epoch = this.#epoch;
          kept.marks = outcomes.marks;
        }
        outcome = kept.value;
      }
      if (outcome === WHOLE) {
        // Every corner on the kept side of this piece's planes: so on the
        // dropped side of the other pieces', which part space.
        based.whole = slot;
        first = slot;
        break;
      }
      if (outcome !== SKIP && first < 0) {
        first = slot;
      }
    }
    based.first = first;
  }

  /**
   * Move every mesh a layer draws from the base it had to the base `#place`
   * gave it, in this frame, keeping its order within the band, and every
   * mesh of a layer placed for the first time to its first base.
   *
   * The rule is the mirror's: a mesh's order is its layer's base and its
   * level, written by the mesh's effect whenever either changes. That
   * effect runs at the top of a later frame, and the batch, the cut and
   * three's sort read the order in this one, so the walk writes the same
   * order first. Left to the effects, a frame that moves a base draws the
   * panel from orders a base behind the bases the cut tests them against:
   * a slot the panel swaps with another as the viewer moves moves every
   * base, and the batch, with no cut layer's band among the orders it lays,
   * lays the panel in one draw. When the effect runs, it writes the order
   * already there and asks the batch to lay its draws once more, which the
   * frame after a move pays for.
   *
   * A mesh is its layer's when it is under the layer's object and no nested
   * layer's. Of those, the ones that draw colour and are in the old band
   * move: the cut stamps the proxies, the batch lays its draws again from
   * the orders this moves, and a blank mesh, a blocker or the depth quad,
   * keeps an order of its own.
   *
   * A layer the walk places for the first time has no old band: an element
   * that became a layer since the last walk, such as a card that rises
   * under the ray, one the page took out and put back, and every layer on
   * a panel's first walk. Its meshes hold the band they were ordered in
   * before. If their effect has run since the element became a layer, that
   * is the base a layer falls back to before any walk, its elevation's
   * band: in any slot past the first, below the panel's slot, which draws
   * the layer under its own panel's background, and in the first, whichever
   * of the panel's places it lands on. If it has not, it is the band of the
   * layer they were in. For a layer the page put back, it is the base the
   * layer kept when the page took it out. So every one in another band than
   * the new base's moves to it, at its level in the band it held: its own
   * layer's, or for one whose effect has not run, its old layer's, which
   * keeps its meshes in their order among themselves until the effect
   * writes the level it has in its own. What is left to the effects is a
   * mesh made since its effect last ran in a layer whose base moved, which
   * can draw a frame from the order it was made with.
   */
  #rebase() {
    this.#mapLayers();
    const bases = this.#bases;
    for (let index = 0; index < bases.length; index += 1) {
      const { layer, base, was } = bases[index];
      const object = this.#objectOf(layer);
      if (was === base || !object) {
        continue;
      }
      this.#from = Number.isNaN(was) ? FIRST_BASE : was;
      this.#to = base;
      eachMesh(object, this.#layerOf, this.#rebaseMesh);
    }
    this.#rebuild = true;
  }

  /**
   * Map each layer's object to its layer, into `#layerOf`, and let go of
   * an object that is no longer its layer's, or whose layer went.
   */
  #mapLayers() {
    const layerOf = this.#layerOf;
    for (const [object, layer] of layerOf) {
      if (!this.#layers.has(layer) || this.#objectOf(layer) !== object) {
        layerOf.delete(object);
      }
    }
    for (const layer of this.#layers) {
      const object = this.#objectOf(layer);
      if (object) {
        layerOf.set(object, layer);
      }
    }
  }

  /**
   * The base of a place in the panel's first slot.
   *
   * @param {number} place
   * @returns {number}
   */
  #baseAt(place) {
    return slotBase(this.#panelSlots.offset, place);
  }
}

/**
 * Write into `out` the matrix from `object`'s frame into `container`'s,
 * composed from the local matrices between them. False when `object` is
 * not under `container`.
 *
 * @param {THREE.Object3D} object
 * @param {THREE.Object3D} container
 * @param {THREE.Matrix4} out
 * @returns {boolean}
 */
function inPanel(object, container, out) {
  out.identity();
  for (let each = object; each !== container;) {
    out.premultiply(each.matrix);
    const parent = each.parent;
    if (!parent) {
      return false;
    }
    each = parent;
  }
  return true;
}

/**
 * The node a layer is on the page: its element, or a pseudo-element's.
 *
 * @param {PaintNode} layer
 * @returns {Element}
 */
function nodeOf(layer) {
  return isGenerated(layer) ? layer.element : layer;
}
