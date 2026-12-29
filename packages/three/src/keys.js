import { KEY_ATTRIBUTE } from "justdom-mirror/page";

/**
 * @import {Object3D} from 'three';
 */

/**
 * What a panel answers with when asked for its keys.
 *
 * @typedef {object} KeyPanel
 * @property {HTMLElement} element The panel's root element.
 * @property {(node: Node) => Object3D | undefined} objectOf Which object
 *   draws an element.
 */

/**
 * The panels in the scene, by the object at the top of each. Kept here,
 * under the panels, so that the mouse can ask about a key without knowing
 * how a panel is made: each panel puts itself in as it registers
 * (`registerPanel`).
 *
 * @type {WeakMap<Object3D, KeyPanel>}
 */
export const keyPanels = new WeakMap();

/**
 * Whether what a ray met is a key: whether the mesh is part of an element
 * its panel marks with `KEY_ATTRIBUTE`. Asked of one ray's own hit, so that
 * with several fingers down each is told about the key under it and not
 * about one another finger is on.
 *
 * @param {Object3D | undefined} object The mesh the ray met, if it met one.
 * @returns {boolean}
 */
export function isOnKey(object) {
  /** @type {Set<Object3D>} */
  const path = new Set();
  for (let node = /** @type {Object3D | null} */ (object ?? null); node; node = node.parent) {
    path.add(node);
    const panel = keyPanels.get(node);
    if (panel) {
      return [panel.element, ...panel.element.querySelectorAll(`[${KEY_ATTRIBUTE}]`)].some(
        (element) => {
          const drawnBy = element.hasAttribute(KEY_ATTRIBUTE) && panel.objectOf(element);
          return !!drawnBy && path.has(drawnBy);
        },
      );
    }
  }
  return false;
}
