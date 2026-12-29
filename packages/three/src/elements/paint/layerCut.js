import * as THREE from "three";
import { curveOf, followBefore } from "../curve.js";
import { markMoved } from "../place.js";
import {
  carryHalfPlanes,
  clearHalfPlanes,
  CUT,
  createHalfPlaneUniforms,
  halfPlanesOf,
  SKIP,
  writeHalfPlanes,
} from "./halfPlanes.js";
import { OVERFLOW, slotBase } from "./panelOrder.js";
import { bandBase, isDraw, isProxy, markProxy } from "../../drawOrder.js";

/**
 * @import {Polygon} from './layerTree.js';
 * @import {HalfPlaneUniforms} from './halfPlanes.js';
 * @import {PaintNode} from './layerReads.js';
 * @import {CutPlan} from './paintPlan.js';
 * @import {PanelSlots} from './panelOrder.js';
 */

/*
 * A panel's cut: the layers its walk (`layerOrder.js`) found in pieces, and
 * the meshes that draw them.
 *
 * - A layer cut in pieces draws each further piece with copies of its
 *   meshes, proxies that share their geometry and instance buffers and
 *   draw with a material of their own, whose half-planes cut that piece out
 *   (`halfPlanes.js`). They hang under the mesh they copy, take no rays,
 *   and are kept in step with it each frame the layer stays cut. The planes
 *   are written in world space, so they follow the panel when it moves.
 * - A panel another crosses is cut as a layer is, a layer of it at a time,
 *   in the slots its ink reaches (`#readOutcomes` in `layerOrder.js`): a
 *   layer whose ink one slot's piece holds whole is drawn once, uncut, by
 *   its own meshes at that slot's base, and any other is cut in each slot
 *   whose piece does not skip it, by the panel piece's half-planes after
 *   its own (`find`), the first such slot's piece drawn by the layer's
 *   meshes and the rest by proxies. Only the root's meshes in its own band
 *   and not the batch's are its own, since the depth quad, the blocker, the
 *   loading frame and the other layers' draws hang under the root's object
 *   too. The panel's depth quad draws last in its last slot, uncut.
 *
 * The cut reads the walk through one record the order makes once
 * (`Walked`), whose collections the walk rewrites in place, and writes
 * none of them. Nothing is made a frame once the pools hold what the panel
 * needs. A proxy the cut no longer needs goes to a spare list by the
 * material it was copied from (`#spares`), holding no geometry or texture
 * while it waits, and the next piece of a mesh of its kind drawn with that
 * material takes it back. The record of a mesh's proxies goes to a pool of
 * its own (`#spareCopies`). So a card that flips back and forth makes its
 * proxies and their record once. A material's spares go when it is
 * disposed, and the rest with the panel.
 */

/** The half-planes of a piece cut by none, and their sides. */
const NO_PLANES = /** @type {readonly THREE.Plane[]} */ ([]);
const NO_SIDES = /** @type {readonly number[]} */ ([]);

/** An outcome kept for a layer and a piece, and the stamps it was made at. */
export class Outcome {
  value = CUT;
  epoch = -1;
  marks = -1;
}

/**
 * A layer's outcomes, by the piece of the renderer's tree, and how many
 * times a flush has marked its ink: an outcome made at another count is
 * stale.
 */
export class LayerOutcomes {
  marks = 0;
  /** @type {Map<Polygon, Outcome>} */
  byPiece = new Map();
}

/**
 * Write a cut piece's half-planes into a material's uniforms.
 *
 * @param {HalfPlaneUniforms} uniforms
 * @param {CutPiece} piece
 * @param {THREE.Matrix4} panelToWorld
 */
function writePiece(uniforms, piece, panelToWorld) {
  writeHalfPlanes(
    uniforms,
    piece.planes,
    piece.sides,
    panelToWorld,
    piece.worldPlanes,
    piece.worldSides,
  );
}

/**
 * A piece a cut layer draws: the half-planes that cut it out of its layer,
 * in the panel's frame, those that cut its slot's piece out of the panel,
 * in world space, and the base it draws from.
 */
class CutPiece {
  planes = NO_PLANES;
  sides = NO_SIDES;
  worldPlanes = NO_PLANES;
  worldSides = NO_SIDES;
  base = 0;
}

/**
 * A layer's base, where its first piece is put, and the walk that gave it.
 *
 * @typedef {object} Based
 * @property {PaintNode} layer
 * @property {number} base
 * @property {number} walk The walk that gave `base`.
 * @property {number} was The base the walk before that one gave, or NaN
 *   if that walk gave none.
 * @property {number} place The layer's place in the walk that gave `base`.
 * @property {number} hit The base the hit test reads the layer at: its
 *   place's in the panel's first slot (`toHitOrder`).
 * @property {number} first In a panel another crosses, the index in
 *   `PanelSlots.slots` of the first slot the layer is drawn in, its
 *   meshes' own; -1 when it is cut in every slot. 0 in a panel nothing
 *   crosses.
 * @property {number} whole The index of the one slot the layer falls in
 *   whole, or -1.
 */

/**
 * What the walk hands its panel's cut: its own records, rewritten in place
 * by every walk and never by the cut.
 *
 * @typedef {object} Walked
 * @property {readonly Polygon[]} order The pieces of the last walk, in
 *   order.
 * @property {readonly Based[]} bases The records of the layers the last
 *   walk gave a base.
 * @property {ReadonlyMap<PaintNode, Based>} based Each layer's base.
 * @property {ReadonlyMap<PaintNode, LayerOutcomes>} outcomes In a panel
 *   another crosses, what each piece of the renderer's tree does to each
 *   layer.
 * @property {ReadonlyMap<THREE.Object3D, PaintNode>} layerOf The layers'
 *   objects, each to its layer, as the order last mapped them.
 * @property {PanelSlots} slots The panel's slots among the panels.
 */

/**
 * A mesh of a layer cut in pieces, and its copies for the further pieces.
 *
 * @typedef {object} Copied
 * @property {THREE.Mesh[]} proxies
 * @property {THREE.Material} source The material the proxies were made
 *   from, to tell when the mesh changes it.
 */

/**
 * The proxies a material's meshes gave back, and what forgets them when
 * the material is disposed.
 *
 * @typedef {object} Spare
 * @property {THREE.Mesh[]} proxies
 * @property {() => void} forget
 */

/** What a spare proxy draws while it waits: nothing. */
const NO_GEOMETRY = new THREE.BufferGeometry();
const NO_INSTANCES = new THREE.InstancedBufferAttribute(new Float32Array(16), 16);
/** The source of a spare record of proxies, none. */
const NO_MATERIAL = new THREE.Material();

/**
 * @param {THREE.Object3D} object
 * @returns {boolean}
 */
function isInstanced(object) {
  return object instanceof THREE.InstancedMesh;
}

export class LayerCut {
  /** @type {Walked} */
  #walked;
  /** @type {THREE.Object3D} */
  #container;
  /** @type {Element} */
  #root;
  /** @type {(layer: PaintNode) => THREE.Object3D | undefined} */
  #objectOf;
  /**
   * The meshes the batch draws with, as its last rebuild left them, which
   * the cut finds a layer's draws among.
   *
   * @type {readonly THREE.Mesh[]}
   */
  #draws;
  /**
   * Which layers the walk cut in pieces, which `find` writes and the
   * panel's batch reads to lay its draws out (`paintPlan.js`).
   *
   * @type {CutPlan}
   */
  #cutPlan;
  /** The layers the last walk found cut. @type {Map<PaintNode, CutPiece[]>} */
  #cut = new Map();
  /** What `#cut`'s pieces are taken from, and how many are. @type {CutPiece[]} */
  #cutPool = [];
  #cutUsed = 0;
  /**
   * Scratch for the pieces of each layer the panel's own tree cuts.
   * @type {Map<PaintNode, Polygon[]>}
   */
  #inner = new Map();
  /** @type {Map<THREE.Mesh, Copied>} */
  #copies = new Map();
  /**
   * The proxies the cut gave back, by the material they were copied from,
   * for the next layer cut with a mesh drawn with it: a card that flips
   * back and forth takes the same ones. A material has an entry from the
   * frame the cut first meets it on a mesh, while it is known to be in
   * use, to the one it is disposed in, when its spares go; a proxy given
   * back with no entry for its material is disposed with it. The rest go
   * with the panel.
   *
   * @type {Map<THREE.Material, Spare>}
   */
  #spares = new Map();
  /** The records `#copies` let go of, for its next. @type {Copied[]} */
  #spareCopies = [];
  /** Scratch for the meshes of one layer. @type {THREE.Mesh[]} */
  #meshes = [];
  /** Scratch for the layers cut before this walk. @type {Set<PaintNode>} */
  #wasCut = new Set();
  /**
   * The last walk's bases of the layers in `#cut`, swapped with the plan's
   * (`CutPlan.cutBases`).
   *
   * @type {Set<number>}
   */
  #lastCutBases = new Set();
  /**
   * And of every piece in `#cut`, swapped with the plan's
   * (`CutPlan.pieceBases`).
   *
   * @type {number[]}
   */
  #lastPieceBases = [];
  /** Scratch for the layers with a piece past the slot. @type {Set<PaintNode>} */
  #overflowing = new Set();
  /** Scratch for the meshes drawn cut this walk. @type {Set<THREE.Mesh>} */
  #seen = new Set();
  /**
   * The materials whose half-planes this walk wrote.
   * A material the walk does not write stops cutting, whichever mesh it is
   * on: a draw grows into a new mesh with the same material.
   * @type {Set<THREE.Material>}
   */
  #written = new Set();
  /**
   * The last walk's, during a cut. Empty between cuts: the cut that swaps
   * it in empties it at its end. @type {Set<THREE.Material>}
   */
  #wrote = new Set();
  /**
   * Gather into `#meshes` a mesh a layer cut in pieces draws with: one
   * shown, with half-planes.
   *
   * @param {THREE.Mesh} mesh
   */
  #collect = (mesh) => {
    const material = /** @type {THREE.Material} */ (mesh.material);
    if (mesh.visible && material.visible && halfPlanesOf(material)) {
      this.#meshes.push(mesh);
    }
  };
  /** The root's base, for `#collectRoot`. */
  #rootBase = 0;
  /**
   * Gather into `#meshes` a mesh the root draws, cut when another panel
   * crosses it: one `#collect` takes, in the root's band and not one of the
   * batch's draws, which `#meshesOf` finds apart. The rest under the root's
   * object are the panel's own, the depth quad above all, which the cut
   * leaves whole.
   *
   * @param {THREE.Mesh} mesh
   */
  #collectRoot = (mesh) => {
    if (bandBase(mesh.renderOrder) === this.#rootBase && !isDraw(mesh)) {
      this.#collect(mesh);
    }
  };

  /**
   * @param {object} options
   * @param {Walked} options.walked
   * @param {THREE.Object3D} options.container The portal's container, the
   *   panel's frame.
   * @param {Element} options.root The portal's root element.
   * @param {(layer: PaintNode) => THREE.Object3D | undefined} options.objectOf
   *   The object a layer is drawn under, a lifted pseudo-element's
   *   included.
   * @param {readonly THREE.Mesh[]} options.draws The batch's draws
   *   (`PaintBatch.draws`).
   * @param {CutPlan} options.cutPlan Where `find` writes the cut, for the
   *   panel's batch to read.
   */
  constructor({ walked, container, root, objectOf, draws, cutPlan }) {
    this.#walked = walked;
    this.#container = container;
    this.#root = root;
    this.#objectOf = objectOf;
    this.#draws = draws;
    this.#cutPlan = cutPlan;
  }

  /**
   * Which layers the last walk cut in pieces, as the panel's batch reads
   * them (`paintPlan.js`).
   *
   * @returns {Readonly<CutPlan>}
   */
  get cutPlan() {
    return this.#cutPlan;
  }

  /**
   * Whether the last walk found any layer cut, for the order to map its
   * layers' objects before `apply` searches them.
   */
  get holdsAny() {
    return this.#cut.size > 0;
  }

  /**
   * Which layers the walk found cut, and their pieces in the walk's order,
   * into `#cut`, and their bases into the plan (`CutPlan.cutBases`). A
   * layer is cut by the walk when it has a piece with half-planes, short of
   * the slot's last place, and, in a panel another crosses, in each slot it
   * is not skipped in, unless one slot holds it whole (`#readOutcomes` in
   * `layerOrder.js`).
   *
   * Answers whether the cut changed, which the batch lays its draws out
   * again for.
   *
   * @returns {boolean}
   */
  find() {
    const overflowing = this.#overflowing;
    clearIfAny(overflowing);
    const before = this.#wasCut;
    clearIfAny(before);
    for (const [layer, pieces] of this.#cut) {
      before.add(layer);
      pieces.length = 0;
    }
    this.#cutUsed = 0;
    const inner = this.#inner;
    for (const pieces of inner.values()) {
      pieces.length = 0;
    }
    const order = this.#walked.order;
    for (let index = 0; index < order.length; index += 1) {
      const piece = order[index];
      if (piece.halfPlanes.length === 0) {
        continue;
      }
      if (piece.place >= OVERFLOW) {
        // Its layer is drawn whole; see `PANEL_PIECES`.
        overflowing.add(piece.layer);
        continue;
      }
      let pieces = inner.get(piece.layer);
      if (!pieces) {
        pieces = [];
        inner.set(piece.layer, pieces);
      }
      pieces.push(piece);
    }
    for (const [layer, pieces] of inner) {
      if (pieces.length === 0 || overflowing.has(layer)) {
        inner.delete(layer);
      }
    }
    if (this.#walked.slots.slots.length > 1) {
      // Crossed by another panel: each layer in the slots it is not skipped
      // in, cut by their pieces' planes, or in the one it falls in whole.
      const bases = this.#walked.bases;
      for (let index = 0; index < bases.length; index += 1) {
        const { layer, place, first, whole } = bases[index];
        const own = inner.get(layer);
        if (whole >= 0 && !own) {
          // Drawn once, uncut, by its own meshes at its base.
          continue;
        }
        const pieces = this.#cutOf(layer, before);
        const outcomes = this.#walked.outcomes.get(layer);
        for (let slot = 0; slot < this.#walked.slots.slots.length; slot += 1) {
          const start = this.#walked.slots.slots[slot];
          const panelPiece = this.#walked.slots.slotPieces[slot];
          if (
            whole >= 0
              ? slot !== whole
              : first >= 0 && panelPiece && outcomes?.byPiece.get(panelPiece)?.value === SKIP
          ) {
            continue;
          }
          const worldPlanes = (whole < 0 && panelPiece?.halfPlanes) || NO_PLANES;
          const worldSides = (whole < 0 && panelPiece?.sides) || NO_SIDES;
          if (!own) {
            pieces.push(
              this.#cutPiece(NO_PLANES, NO_SIDES, worldPlanes, worldSides, slotBase(start, place)),
            );
            continue;
          }
          for (const piece of own) {
            pieces.push(
              this.#cutPiece(
                piece.halfPlanes,
                piece.sides,
                worldPlanes,
                worldSides,
                slotBase(start, piece.place),
              ),
            );
          }
        }
      }
    } else {
      for (const [layer, own] of inner) {
        const pieces = this.#cutOf(layer, before);
        for (const piece of own) {
          pieces.push(
            this.#cutPiece(
              piece.halfPlanes,
              piece.sides,
              NO_PLANES,
              NO_SIDES,
              slotBase(this.#walked.slots.offset, piece.place),
            ),
          );
        }
      }
    }
    for (const layer of before) {
      this.#cut.delete(layer);
    }
    const plan = this.#cutPlan;
    const last = plan.cutBases;
    const cutBases = this.#lastCutBases;
    plan.cutBases = cutBases;
    this.#lastCutBases = last;
    clearIfAny(cutBases);
    let changed = false;
    for (const layer of this.#cut.keys()) {
      const base = this.#baseOf(layer);
      cutBases.add(base);
      changed ||= !last.has(base);
    }
    const lastPieces = plan.pieceBases;
    const pieceBases = this.#lastPieceBases;
    plan.pieceBases = pieceBases;
    this.#lastPieceBases = lastPieces;
    pieceBases.length = 0;
    for (const pieces of this.#cut.values()) {
      for (let index = 0; index < pieces.length; index += 1) {
        pieceBases.push(pieces[index].base);
      }
    }
    // Unsorted: `#cut` and its pieces come out in the same order on a walk
    // that changed nothing, and a sort would copy the list every frame. A
    // layer that leaves `#cut` and comes back moves to the map's end, which
    // costs one rebuild.
    changed ||= !sameNumbers(pieceBases, lastPieces);
    // The batch keeps a cut layer's draws apart from the rest (`isCut`),
    // and a layer can be cut or not with nothing it draws changing: a
    // viewer who moves carries a piece past the slot or back. So the batch
    // lays its draws out again when the cut layers change. Their bases
    // stand in for them, since the batch knows a layer by its band: one
    // layer cut at a base another stopped being cut at has moved its first
    // piece there, which the order's `#place` writes and `#rebase` asks a
    // rebuild for. The batch also breaks its draws at every piece's band
    // (`pieceBases`), so it lays them out again when any piece moves,
    // as a viewer who moves round a crossed panel moves its further ones.
    return changed || cutBases.size !== last.size;
  }

  /**
   * The list of a layer's pieces in `#cut`, made if it has none, and the
   * layer taken out of the ones no longer cut.
   *
   * @param {PaintNode} layer
   * @param {Set<PaintNode>} before
   * @returns {CutPiece[]}
   */
  #cutOf(layer, before) {
    before.delete(layer);
    let pieces = this.#cut.get(layer);
    if (!pieces) {
      pieces = [];
      this.#cut.set(layer, pieces);
    }
    return pieces;
  }

  /**
   * A piece from the pool, filled.
   *
   * @param {readonly THREE.Plane[]} planes
   * @param {readonly number[]} sides
   * @param {readonly THREE.Plane[]} worldPlanes
   * @param {readonly number[]} worldSides
   * @param {number} base
   * @returns {CutPiece}
   */
  #cutPiece(planes, sides, worldPlanes, worldSides, base) {
    if (this.#cutUsed === this.#cutPool.length) {
      this.#cutPool.push(new CutPiece());
    }
    const piece = this.#cutPool[this.#cutUsed];
    this.#cutUsed += 1;
    piece.planes = planes;
    piece.sides = sides;
    piece.worldPlanes = worldPlanes;
    piece.worldSides = worldSides;
    piece.base = base;
    return piece;
  }

  /**
   * Draw each layer the walk found cut: its meshes as its first piece, and
   * a proxy of each for every further one. A layer no longer cut has its
   * proxies taken away and its half-planes cleared. After the batches
   * flush, so that the draws cut are the ones this frame draws, and after
   * the order maps its layers' objects, if `holdsAny`.
   */
  apply() {
    const seen = this.#seen;
    clearIfAny(seen);
    const wrote = this.#written;
    const written = this.#wrote;
    this.#written = written;
    this.#wrote = wrote;
    if (this.#cut.size > 0) {
      // What every cut layer's meshes are found among: the layers'
      // objects, which stop a search at a nested layer, mapped by the
      // order once a walk; the batch's meshes are its draws, as its flush
      // left them.
      for (const [layer, pieces] of this.#cut) {
        this.#cutLayer(layer, pieces, seen, written);
      }
      this.#meshes.length = 0;
    }
    for (const [mesh, copied] of this.#copies) {
      if (!seen.has(mesh)) {
        for (const proxy of copied.proxies) {
          this.#putProxy(proxy, copied.source);
        }
        copied.proxies.length = 0;
        // Its material may be one just disposed, with an image's texture.
        copied.source = NO_MATERIAL;
        this.#spareCopies.push(copied);
        this.#copies.delete(mesh);
      }
    }
    for (const material of wrote) {
      const uniforms = halfPlanesOf(material);
      if (uniforms && !written.has(material)) {
        clearHalfPlanes(uniforms);
      }
    }
    clearIfAny(wrote);
  }

  /** The panel is going: dispose of its proxies and their spares. */
  dispose() {
    for (const copied of this.#copies.values()) {
      for (const proxy of copied.proxies) {
        disposeProxy(proxy);
      }
    }
    this.#copies.clear();
    for (const [source, spare] of this.#spares) {
      source.removeEventListener("dispose", spare.forget);
      for (const proxy of spare.proxies) {
        disposeProxy(proxy);
      }
    }
    this.#spares.clear();
  }

  /**
   * A proxy of `mesh` for a further piece: one a piece of a mesh of its
   * kind with the same material gave back, if there is one, hung under
   * `mesh` with its geometry and instances, or a new one.
   *
   * @param {THREE.Mesh} mesh
   * @returns {THREE.Mesh}
   */
  #takeProxy(mesh) {
    const spare = this.#spares.get(/** @type {THREE.Material} */ (mesh.material));
    const instanced = isInstanced(mesh);
    let at = -1;
    if (spare) {
      for (let i = spare.proxies.length - 1; i >= 0 && at < 0; i -= 1) {
        if (isInstanced(spare.proxies[i]) === instanced) {
          at = i;
        }
      }
    }
    if (!spare || at < 0) {
      return createProxy(mesh);
    }
    const proxy = spare.proxies[at];
    spare.proxies[at] = spare.proxies[spare.proxies.length - 1];
    spare.proxies.pop();
    proxy.geometry = mesh.geometry;
    if (proxy instanceof THREE.InstancedMesh && mesh instanceof THREE.InstancedMesh) {
      proxy.instanceMatrix = mesh.instanceMatrix;
    }
    mesh.add(proxy);
    // Its world matrix is the last mesh's until it is told: it updates its
    // matrix only when asked, and a parent passes the force down only in a
    // frame it moved itself.
    markMoved(proxy);
    return proxy;
  }

  /**
   * Take a proxy out of the panel and keep it for the next piece of a mesh
   * drawn with `source`, the material it was copied from, holding none of
   * what it drew while it waits; or dispose of it, if `source` has been.
   *
   * @param {THREE.Mesh} proxy
   * @param {THREE.Material} source
   */
  #putProxy(proxy, source) {
    const spare = this.#spares.get(source);
    if (!spare) {
      disposeProxy(proxy);
      return;
    }
    proxy.removeFromParent();
    proxy.geometry = NO_GEOMETRY;
    if (proxy instanceof THREE.InstancedMesh) {
      proxy.instanceMatrix = NO_INSTANCES;
      proxy.count = 0;
    }
    const material = /** @type {THREE.MeshBasicMaterial} */ (proxy.material);
    if (material.isMeshBasicMaterial) {
      material.map = null;
      material.alphaMap = null;
      material.needsUpdate = true;
    }
    spare.proxies.push(proxy);
  }

  /**
   * Give `material` its entry in `#spares`, if it has none, and listen for
   * its disposal, which disposes its spares and drops the entry.
   *
   * @param {THREE.Material} material A material the cut met on a mesh this
   *   frame, so not yet disposed.
   */
  #keepSpares(material) {
    if (this.#spares.has(material)) {
      return;
    }
    /** @type {Spare} */
    const spare = {
      proxies: [],
      forget: () => {
        material.removeEventListener("dispose", spare.forget);
        for (const proxy of spare.proxies) {
          disposeProxy(proxy);
        }
        this.#spares.delete(material);
      },
    };
    this.#spares.set(material, spare);
    material.addEventListener("dispose", spare.forget);
  }

  /**
   * @param {PaintNode} layer
   * @param {CutPiece[]} pieces In the walk's order, slot by slot.
   * @param {Set<THREE.Mesh>} seen The meshes drawn cut this frame.
   * @param {Set<THREE.Material>} written Their materials.
   */
  #cutLayer(layer, pieces, seen, written) {
    const base = this.#baseOf(layer);
    const toWorld = this.#container.matrixWorld;
    for (const mesh of this.#meshesOf(layer, base)) {
      seen.add(mesh);
      const material = /** @type {THREE.Material} */ (mesh.material);
      const own = halfPlanesOf(material);
      if (!own) {
        continue;
      }
      writePiece(own, pieces[0], toWorld);
      written.add(material);
      let copied = this.#copies.get(mesh);
      if (copied?.source !== material) {
        if (copied) {
          for (const proxy of copied.proxies) {
            this.#putProxy(proxy, copied.source);
          }
          copied.proxies.length = 0;
        } else {
          copied = this.#spareCopies.pop() ?? { proxies: [], source: material };
          this.#copies.set(mesh, copied);
        }
        copied.source = material;
        this.#keepSpares(material);
      }
      while (copied.proxies.length < pieces.length - 1) {
        copied.proxies.push(this.#takeProxy(mesh));
      }
      while (copied.proxies.length > pieces.length - 1) {
        this.#putProxy(/** @type {THREE.Mesh} */ (copied.proxies.pop()), material);
      }
      const local = mesh.renderOrder - base;
      for (let i = 1; i < pieces.length; i += 1) {
        const proxy = copied.proxies[i - 1];
        follow(proxy, mesh);
        const uniforms = /** @type {HalfPlaneUniforms} */ (
          halfPlanesOf(/** @type {THREE.Material} */ (proxy.material))
        );
        writePiece(uniforms, pieces[i], toWorld);
        proxy.renderOrder = pieces[i].base + local;
      }
    }
  }

  /**
   * The meshes that draw a layer: those under its object, short of the
   * layers nested in it, and the batches' meshes whose order is in its
   * first piece's band. For the root, only those in its band
   * (`#collectRoot`).
   *
   * @param {PaintNode} layer
   * @param {number} base
   * @returns {THREE.Mesh[]}
   */
  #meshesOf(layer, base) {
    const meshes = this.#meshes;
    meshes.length = 0;
    const object = this.#objectOf(layer);
    if (object && layer !== this.#root) {
      eachMesh(object, this.#walked.layerOf, this.#collect);
    } else if (object) {
      this.#rootBase = base;
      eachMesh(object, this.#walked.layerOf, this.#collectRoot);
    }
    for (const mesh of this.#draws) {
      if (mesh.visible && bandBase(mesh.renderOrder) === base) {
        meshes.push(mesh);
      }
    }
    return meshes;
  }

  /**
   * The base this walk gave a layer it gave one.
   *
   * @param {PaintNode} layer
   * @returns {number}
   */
  #baseOf(layer) {
    return /** @type {Based} */ (this.#walked.based.get(layer)).base;
  }
}

/**
 * Empty a map or set that holds anything. V8 gives a collection a new table
 * on every `clear`, even an empty one's, and the walk's scratch is cleared
 * every frame and empty in most.
 *
 * @param {{ size: number, clear(): void }} collection
 */
function clearIfAny(collection) {
  if (collection.size > 0) {
    collection.clear();
  }
}

/**
 * Whether two lists hold the same numbers in the same order.
 *
 * @param {readonly number[]} a
 * @param {readonly number[]} b
 * @returns {boolean}
 */
function sameNumbers(a, b) {
  if (a.length !== b.length) {
    return false;
  }
  for (let index = 0; index < a.length; index += 1) {
    if (a[index] !== b[index]) {
      return false;
    }
  }
  return true;
}

/**
 * Visit every mesh under `object`, short of the objects in `stop`, which
 * are other layers', and of the proxies, which the cut stamps.
 *
 * @param {THREE.Object3D} object
 * @param {ReadonlyMap<THREE.Object3D, PaintNode>} stop
 * @param {(mesh: THREE.Mesh) => void} visit
 */
export function eachMesh(object, stop, visit) {
  for (const child of object.children) {
    if (stop.has(child) || isProxy(child)) {
      continue;
    }
    if (child instanceof THREE.Mesh) {
      visit(child);
    }
    eachMesh(child, stop, visit);
  }
}

/**
 * A copy of `mesh` for another piece of its layer: the same geometry and,
 * for an instanced mesh, the same instances, drawn with a material of its
 * own made from the mesh's, so that its half-planes are its own. It hangs
 * under the mesh, at the mesh's place, and no ray meets it.
 *
 * @param {THREE.Mesh} mesh
 * @returns {THREE.Mesh}
 */
function createProxy(mesh) {
  const material = copyMaterial(/** @type {THREE.Material} */ (mesh.material));
  /** @type {THREE.Mesh} */
  let proxy;
  if (mesh instanceof THREE.InstancedMesh) {
    const instanced = new THREE.InstancedMesh(mesh.geometry, material, 0);
    instanced.instanceMatrix = mesh.instanceMatrix;
    proxy = instanced;
  } else {
    proxy = new THREE.Mesh(mesh.geometry, material);
  }
  // The proxy can draw before its mesh, and a copy has no hook of its own.
  const curve = curveOf(/** @type {THREE.Material} */ (mesh.material));
  if (curve) {
    followBefore(material, curve);
  }
  proxy.raycast = () => {};
  proxy.frustumCulled = false;
  proxy.matrixAutoUpdate = false;
  markMoved(proxy);
  markProxy(proxy);
  mesh.add(proxy);
  return proxy;
}

/**
 * A material that draws as `material` does, with half-planes of its own: a
 * `ShaderMaterial`'s uniforms shared but those, a patched material's
 * patch carried over, which makes its own (`carryHalfPlanes`).
 *
 * A `ShaderMaterial` is copied without its uniforms. `clone` copies them
 * deep, and an array of textures slot by slot once its first slot holds
 * one, which throws on a slot that holds none: the one batch's draw has
 * one for each size class of runs it samples and none past them (`uRuns`
 * in `paintBatch.js`).
 *
 * @param {THREE.Material} material
 * @returns {THREE.Material}
 */
function copyMaterial(material) {
  const shader = /** @type {THREE.ShaderMaterial} */ (material);
  if (shader.isShaderMaterial) {
    const uniforms = shader.uniforms;
    shader.uniforms = {};
    /** @type {THREE.ShaderMaterial} */
    let own;
    try {
      own = shader.clone();
    } finally {
      shader.uniforms = uniforms;
    }
    own.uniforms = { ...uniforms, ...createHalfPlaneUniforms() };
    return own;
  }
  const copy = material.clone();
  copy.onBeforeCompile = material.onBeforeCompile;
  copy.customProgramCacheKey = material.customProgramCacheKey;
  // Now, and not at its first compile, which comes after the walk has
  // written them.
  carryHalfPlanes(copy);
  return copy;
}

/**
 * Keep a proxy drawing what its mesh draws: shown when it is, with as many
 * instances, and, for a material whose look is its properties rather than
 * shared uniforms, the same colour, opacity and textures.
 *
 * @param {THREE.Mesh} proxy
 * @param {THREE.Mesh} mesh
 */
function follow(proxy, mesh) {
  proxy.visible = mesh.visible;
  if (proxy instanceof THREE.InstancedMesh && mesh instanceof THREE.InstancedMesh) {
    proxy.count = mesh.count;
  }
  const from = /** @type {THREE.MeshBasicMaterial} */ (mesh.material);
  const to = /** @type {THREE.MeshBasicMaterial} */ (proxy.material);
  to.visible = from.visible;
  if (from.isMeshBasicMaterial) {
    to.color.copy(from.color);
    to.opacity = from.opacity;
    if (to.map !== from.map || to.alphaMap !== from.alphaMap) {
      to.map = from.map;
      to.alphaMap = from.alphaMap;
      to.needsUpdate = true;
    }
  }
}

/**
 * @param {THREE.Mesh} proxy
 */
function disposeProxy(proxy) {
  proxy.removeFromParent();
  /** @type {THREE.Material} */ (proxy.material).dispose();
}
