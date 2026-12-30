import * as THREE from "three";
import { effects, just, onCleanup } from "justdom-signal";
import { isVisibilityHidden } from "justdom-mirror";
import VisualProperties from "../VisualProperties.js";
import { BoxNumbers } from "../boxNumbers.js";
import { BoxBatchContext, UNBATCHED_BOX_BIAS } from "../paint/boxBatch.js";
import { RampSlot } from "../paint/gradient.js";
import { rectGeometry } from "../paint/sdfRect.js";
import { AnimationWatch } from "./animatedImage.js";
import { drawQuad, LIT_ATTRIBUTE } from "./div.js";
import { backgroundImage } from "./image.js";

/**
 * @import {Source} from 'justdom-signal';
 */

/**
 * The box of a panel's root itself, for a panel asked to draw it
 * (`PortalOptions.ownBox`): the background, border, outline and shadows of
 * the element, as `box` in `div.js` draws any other element's, under
 * everything in the panel. The root is at level 0 of the panel's first layer
 * and its content starts a level later (`getDrawLevel`), so the box has a
 * place of its own in the order without anything else moving.
 *
 * It is the quad and nothing more. The panel's container stands for the
 * root's object: it is placed by the panel's size, the root's own transform
 * is never mirrored, and the root has no clip above it. Nor does a ray meet
 * the quad. A press on it is a press on the panel's background, which the
 * panel's blocker takes, just behind it, where the panel takes rays at all.
 *
 * @param {WeakKey} ctx The panel's.
 * @param {HTMLElement} element The panel's root.
 * @returns {Source<THREE.Mesh>}
 */
export function rootBox(ctx, element) {
  const mesh = new THREE.Mesh(rectGeometry);
  mesh.raycast = () => {};
  const properties = new VisualProperties();
  const panelBatch = BoxBatchContext.get(ctx);
  const numbers = new BoxNumbers(mesh, panelBatch);
  const rampSlot = new RampSlot();
  const watch = new AnimationWatch(ctx);
  const background = backgroundImage(properties);
  const lit = element.getAttribute(LIT_ATTRIBUTE);
  const hasPicture = () => properties.backgroundPictureUrl !== null;
  /** The batch that draws the box now; none while it is lit or has a picture. */
  const batch = () => (lit !== null || hasPicture() ? null : panelBatch);
  const shown = () => !isVisibilityHidden(element) && (properties.paints || hasPicture());

  return just(mesh, [
    effects(() => {
      properties.setFromElement(element);
    }),
    ...drawQuad(ctx, mesh, numbers.uniforms, batch, () => properties.paints, lit),
    effects(() => {
      onCleanup(() => {
        rampSlot.release();
        watch.set(null);
      });
    }),
    effects(() => {
      numbers.show(shown());
    }),
    effects(() => {
      numbers.paint(properties, rampSlot);
      numbers.place(0, 0, properties.totalWidth, properties.totalHeight);
      numbers.order(properties.renderOrder + (batch() ? 0 : UNBATCHED_BOX_BIAS));
    }),
    // Apart from the rest, as in `box`: a picture that arrives rewrites
    // nothing else.
    effects(() => {
      const picture = background.get();
      numbers.image(picture);
      watch.set(picture?.animation && shown() ? picture.animation : null);
    }),
  ]);
}
