import { effects } from "justdom-signal";
import { unboundedClipUniform } from "./clip.js";
import { toLocalClipBox } from "justdom-mirror";
import { place } from "./place.js";
import { TextBatchContext } from "./paint/textBatch.js";
import { textRun } from "./controls/textRun.js";

/**
 * @import {Mesh} from 'three';
 * @import {EntityEffect} from 'justdom-signal';
 * @import {Component} from '../core.js';
 * @import {BoxSurface} from './controls/div.js';
 * @import {ClipBox} from 'justdom-mirror';
 * @import {TextRunSource} from './controls/textRun.js';
 */

/**
 * What a run drawn by a box is drawn from. Every getter is read reactively,
 * and each is expected to hand back an equal value when nothing it depends
 * on moved, as `TextRunSource` says.
 *
 * @typedef {object} SurfaceRunSource
 * @property {TextRunSource["layout"]} layout
 * @property {TextRunSource["renderStyle"]} renderStyle
 * @property {TextRunSource["tint"]} tint
 * @property {() => { x: number, y: number }} origin Where the run's top
 *   left sits, in the box's frame.
 * @property {() => ClipBox} clip What the run may show, in the box's frame.
 */

/**
 * A run of text a box draws inside itself rather than one a text node owns:
 * a field's value, a list item's marker. It is the run a text node draws
 * (`textRun`), and differs in where it learns things. Its style, its fade
 * and its draw order are the box's, and so is its `visibility`: it is the
 * box's own painting, and goes with it.
 *
 * @param {WeakKey} ctx
 * @param {BoxSurface} surface
 * @param {SurfaceRunSource} source
 * @param {EntityEffect<Mesh>[]} [extra] Effects of the caller's own,
 *   mounted with the run, after the trim of its hits to the box's clip and
 *   before everything else on it.
 * @returns {import("justdom-signal").Source<Component>}
 */
export function surfaceRun(ctx, surface, source, extra = []) {
  const batch = TextBatchContext.get(ctx);
  const clip = unboundedClipUniform();

  return textRun(
    ctx,
    {
      layout: source.layout,
      renderStyle: source.renderStyle,
      tint: source.tint,
      // Faded with the box, which is faded by every element it is in.
      opacity: () => surface.properties.opacity,
      renderOrder: () => surface.contentRenderOrder(),
      // Painted by the box, so hidden with it.
      hidden: () => surface.hidden(),
      clip,
    },
    [
      // Trimmed to the box's clip for the ray, before anything else.
      (obj) => {
        surface.clipMesh(obj);
      },
      ...extra,
      // Where the run sits and what trims it, together: a field's value
      // scrolling under its caret moves both.
      // Each tells the batch only what it changed, as in `text.js`.
      effects((obj) => {
        const at = source.origin();
        const { position } = obj;
        if (obj.matrixAutoUpdate || position.x !== at.x || position.y !== at.y) {
          place(obj, at.x, at.y, 0);
          batch?.moved(obj);
        }
        const box = toLocalClipBox(source.clip(), at.x, at.y);
        const value = clip.value;
        if (
          value.x !== box.left ||
          value.y !== box.top ||
          value.z !== box.right ||
          value.w !== box.bottom
        ) {
          value.set(box.left, box.top, box.right, box.bottom);
          batch?.changed(obj);
        }
      }),
    ],
  );
}
