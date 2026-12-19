/**
 * @import * as THREE from 'three';
 * @import {Generated} from '../pseudoElements.js';
 */

/**
 * What the paint order orders: an element, or an element's `::before` or
 * `::after`, which stands among its element's children where a page paints
 * it (`getPaintChildren`).
 *
 * @typedef {Element | Generated} PaintNode
 */

/**
 * What a panel's layer order and its tree read of the page, in one object
 * the portal builds (`createLayerReads` in `mirror/paintLayers.js`), so that
 * nothing under `paint/` reads the DOM or the mirror itself. Each member is
 * called when the walk called the read it stands for, every frame for the
 * sizes, so no change reaches the walk at a different commit.
 *
 * @typedef {object} LayerReads
 * @property {(layer: PaintNode) => THREE.Object3D | undefined} objectOf
 *   The object a layer is drawn under: the portal's for an element, and
 *   the one a lifted pseudo-element says it is drawn under.
 * @property {(layer: PaintNode) => { width: number, height: number }} sizeOf
 *   A layer's size: an element's border box, a pseudo-element's quad.
 * @property {(layer: PaintNode) => number} elevationOf How many layers a
 *   layer sits inside, the panel's root at 0 (`getElevation`): a count,
 *   not a distance, which the tree takes as the layer's depth.
 * @property {(layer: PaintNode, base: number) => void} setBase Give a
 *   layer the base its draws count from (`setLayerBase`).
 * @property {(root: Element, layer: PaintNode) => boolean} holds Whether a
 *   layer is still on the page under the panel's root.
 * @property {(a: PaintNode, b: PaintNode) => number} comparePaintOrder
 *   Which of two layers a page paints first, negative for `a`.
 */

export {};
