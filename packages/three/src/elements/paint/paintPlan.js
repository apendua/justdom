import { bandBase } from "../../drawOrder.js";

/**
 * @import {Box3} from 'three';
 */

/*
 * What a panel's order and its batch tell each other, as plain values that
 * neither holds the other through. The order writes the cut plan and the
 * batch reads it at every flush; the batch writes the ink and its draws and
 * the order reads them at its next walk. The two calls that cross, the
 * batch's `keepInk` and `invalidate`, are made from what the order's walk
 * answers (`REBUILD`, `KEEP_INK`), by `flushBatches` (`portalWatchers.js`)
 * handing the answer to the batch's `followWalk`, before it flushes.
 */

/** The walk moved a base or changed the cut: the batch must rebuild. */
export const REBUILD = 1;

/** Another panel crosses the panel, so the batch keeps each band's ink. */
export const KEEP_INK = 2;

/**
 * The layers the order's last walk cut in pieces, as the batch reads them
 * to lay its draws out: it keeps a cut layer's draws apart from the rest
 * (`isCut`), and breaks its draws at every piece's band (`pieceBases`).
 * The order rewrites both in place, swapping each with the last walk's.
 */
export class CutPlan {
  /** The base of every layer cut in pieces. @type {Set<number>} */
  cutBases = new Set();
  /**
   * The base of every piece of a cut layer, first or further, in no
   * promised order: the batch sorts its breaks itself. A further piece is a
   * proxy the batch does not walk, and a draw that ran on across its band
   * would take the order of its first instance and draw before it.
   *
   * @type {number[]}
   */
  pieceBases = [];

  /**
   * Whether the layer drawn at `order` is cut in pieces, for the batch to
   * keep what it draws apart from every other layer's: a piece's proxies
   * copy a whole draw.
   *
   * @param {number} order A render order in the layer's band.
   * @returns {boolean}
   */
  isCut(order) {
    return this.cutBases.has(bandBase(order));
  }
}

/**
 * Each band's ink, as the batch's flushes leave it, for the order to test
 * a crossed panel's layers against another panel's planes. Kept only while
 * the batch is told to (`PaintBatch.keepInk`).
 */
export class Ink {
  /** Whether the batch keeps ink at all. */
  kept = false;
  /**
   * Each band's ink rectangle, in the container's frame, as the last flush
   * left it. The batch swaps it with the last rebuild's.
   *
   * @type {Map<number, Box3>}
   */
  bands = new Map();
  /**
   * The bands a mesh that draws itself is in, as the last rebuild met them.
   * The batch swaps it with the last rebuild's.
   *
   * @type {Set<number>}
   */
  selfDrawn = new Set();
  /**
   * The bands whose ink a flush changed since the order last read them, each
   * once. The order empties it as it reads it. A list, which empties without
   * a new table.
   *
   * @type {number[]}
   */
  marks = [];

  /**
   * The ink rectangle of the band that starts at `band`, as the last flush
   * left it: what a rebuild met there, grown by every patch since. Null
   * while no ink is kept, for a band nothing was drawn in, or one a mesh
   * that draws itself is in, which can change with no flush to say so: a
   * picture, a shape moved by its position, a caret. A rectangle can be
   * larger than the ink, never smaller: clips are not read, and a patch only
   * grows it.
   *
   * @param {number} band
   * @returns {Box3 | null}
   */
  inkOf(band) {
    if (!this.kept) {
      return null;
    }
    return this.selfDrawn.has(band) ? null : (this.bands.get(band) ?? null);
  }
}
