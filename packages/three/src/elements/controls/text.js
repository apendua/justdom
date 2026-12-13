import * as THREE from "three";
import { Derived, Signal, effects, just, onCleanup, selector } from "justdom-signal";
import { children } from "../../operators.js";
import { getRunRenderStyle, isTintableText, renderStyleEqual } from "../textHelpers.js";
import { getTextLayout } from "../mirror/textLayout.js";
import { getScrollOffset } from "../mirror/geometryReads.js";
import { getInteriorClipBox } from "../mirror/placementReads.js";
import {
  getComputedStyleCached,
  getOpacity,
  getParentElement,
  hidesVisibility,
} from "../mirror/styleReads.js";
import { getContentRenderOrder } from "../paint/elevation.js";
import {
  clipBoxEqual,
  toLocalClipBox,
  UNBOUNDED,
  unboundedClipUniform,
  UNCLIPPED,
} from "../clip.js";
import { place } from "../place.js";
import { TextBatchContext } from "../paint/textBatch.js";
import { textRun } from "./textRun.js";
import { attachRevealNode, detachRevealNode, getRevealCut } from "../reveal.js";

/**
 * The text node each run's object draws, for the runs that can be handed a
 * new one (`handOverText`).
 *
 * @type {WeakMap<THREE.Object3D, Signal<Text>>}
 */
const drawnNodes = new WeakMap();

/**
 * Give the run built for one text node the node that replaced it, so that
 * it draws the new node's text where it stands rather than being taken
 * down and built again. A page that sets `textContent` swaps its text node
 * on every write, and a dashboard writes its numbers several times a
 * second: a build is a mesh, a raster and every node the run's selectors
 * read. What the new node says and how it is laid out are read again
 * through the same nodes, and a raster is drawn only if they changed.
 *
 * Refused for a run `reveal.text` cuts, whose cut is read from the node
 * it was built for, and for an object that draws no run.
 *
 * @param {THREE.Object3D} object
 * @param {Text} next
 * @returns {boolean} Whether the run took the node.
 */
export function handOverText(object, next) {
  const node = drawnNodes.get(object);
  if (!node) {
    return false;
  }
  node.set(next);
  return true;
}

/**
 * @param {WeakKey} ctx
 * @param {Text} textNode
 * @returns {import("justdom-signal").Source<THREE.Object3D>}
 */
export function text(ctx, textNode) {
  const object = new THREE.Object3D();

  /** The node drawn, which `handOverText` can replace. */
  const node = new Signal({ value: textNode });

  /**
   * The batch this run is drawn by, if the portal keeps one, told when
   * something it copied out of the run has changed.
   *
   * @type {import('../paint/textBatch.js').TextBatch | null}
   */
  const batch = TextBatchContext.get(ctx);

  // Measured with transforms neutralized, so both the line boxes and the
  // parent-relative position come back in layout space — the space the
  // mirror draws in, with any transform riding on the ancestors' matrices.
  const layout = selector(() => {
    return getTextLayout(node.get());
  });

  const style = selector(() => {
    return getComputedStyleCached(node.get());
  });

  // What actually reaches the rasterizer. Tintable text, which is almost
  // every label, is drawn white and colored by the material below. One
  // node, not a selector: the run reads every key at once, and a selector
  // would build two nodes a key for every text node the page adds.
  const renderStyle = new Derived(() => getRunRenderStyle(style), { isEqual: renderStyleEqual });

  // The color the material paints the mask with. Kept as the raw string so
  // that the per-frame samples of an animating neighbourhood gate on string
  // equality; parsing happens in the effect, only when this actually changed.
  const tint = selector(() => {
    if (!isTintableText(style)) {
      return { masked: false, color: "#ffffff" };
    }
    return { masked: true, color: style.color || "#000000" };
  });

  // Text has an origin of its own — where its line boxes start inside the
  // parent — so the clip has to be read in that frame, not the parent's.
  // The parent's interior window is cached in the parent's border frame,
  // where a scroll cannot move it; the layout offset is content-space, which
  // a scroll cannot move either. The scroll offset is the one live term, so
  // text sliding through its own parent's window pays exactly one
  // subtraction here — and text whose window did not move pays nothing.
  const clipBox = new Derived(
    () => {
      const parentElement = getParentElement(node.get());
      if (!parentElement) {
        return UNCLIPPED;
      }
      const box = getInteriorClipBox(parentElement);
      if (box === UNCLIPPED) {
        return box;
      }
      const scroll = getScrollOffset(parentElement);
      return toLocalClipBox(box, layout.left - scroll.left, layout.top - scroll.top);
    },
    { isEqual: clipBoxEqual },
  );

  const clipUniform = unboundedClipUniform();

  /**
   * Where this run is cut short, and the uniform that says so — for a node
   * `reveal.text` built, and `null` for every other text node in the scene,
   * which is the overwhelming majority of them and pays nothing for any of
   * this, not even the vector.
   *
   * Asked here, before anything is built: what it answers decides which
   * program the material compiles and whether the run joins the batch, and
   * neither of those is a thing to change afterwards.
   *
   * The uniform starts at "nothing drawn" rather than "all of it". The effect
   * below writes the real cut before the first frame either way, so this only
   * says which way to fail — and a letter that flashed itself whole and then
   * erased is the failure somebody would see.
   */
  const cut = getRevealCut(textNode);
  const reveal = cut
    ? { cut, uniform: { value: new THREE.Vector4(-UNBOUNDED, -UNBOUNDED, -UNBOUNDED, 1) } }
    : null;
  if (!reveal) {
    drawnNodes.set(object, node);
  }

  return just(object, [
    // One effect for both cheap writes: where the text sits and what trims
    // it move together — a scroll shifts the clip while the content-space
    // position holds still, and a re-layout can move both.
    // Each tells the batch only what it changed: a move is matrices
    // written where they are, and a clip is the runs' numbers.
    effects((obj) => {
      const { position } = obj;
      if (obj.matrixAutoUpdate || position.x !== layout.left || position.y !== layout.top) {
        place(obj, layout.left, layout.top, -0.01);
        batch?.moved(obj);
      }
      const box = clipBox.get();
      const clip = clipUniform.value;
      if (
        clip.x !== box.left ||
        clip.y !== box.top ||
        clip.z !== box.right ||
        clip.w !== box.bottom
      ) {
        clip.set(box.left, box.top, box.right, box.bottom);
        batch?.changedUnder(obj);
      }
    }),
    children(
      textRun(
        ctx,
        {
          layout: () => layout,
          renderStyle: () => renderStyle.get(),
          tint: () => tint,
          // Faded by the opacity of every element it is in, as on a page,
          // where an element's `opacity` fades its text with the rest of it.
          opacity: () => {
            const parentElement = getParentElement(node.get());
            return parentElement ? getOpacity(parentElement) : 1;
          },
          renderOrder: () => {
            const parentElement = getParentElement(node.get());
            return parentElement ? getContentRenderOrder(parentElement) : 0;
          },
          // Text is hidden by its parent's `visibility`, which is where its
          // computed style comes from. Read through `style`, whose per-key
          // gate this run already pays for, rather than a per-node signal of
          // its own.
          hidden: () => hidesVisibility(style.visibility),
          clip: clipUniform,
          reveal: reveal?.uniform ?? null,
        },
        [
          // Reads nothing reactive, so this runs once, in the pass in
          // which the run's `add` asks for a rebuild: the `moved` is never
          // the only thing pending, and says what kind of change a place is.
          effects((obj) => {
            place(obj, 0, 0, 0.01);
            batch?.moved(obj);
          }),
          // Spread in rather than written inline and returning early,
          // because an effect that does nothing is not free: it is a
          // tracking scope built, mounted and torn down per text node, and a
          // panel has one text node per label. Ordinary text does not build
          // these at all.
          ...(reveal
            ? [
                // Now that the node is somewhere `compareDocumentPosition`
                // can answer about, which is what the offsets between a
                // handle's nodes are found with.
                effects(() => {
                  attachRevealNode(textNode);
                  onCleanup(() => {
                    detachRevealNode(textNode);
                  });
                }),
                // The whole of what a keystroke costs: one uniform write of
                // four floats, and the draw that was going to happen anyway.
                // Nothing here touches the texture, the geometry, the DOM or
                // the batch.
                effects(() => {
                  const [x, wholeBottom, cutBottom, direction] = reveal.cut.get();
                  reveal.uniform.value.set(x, wholeBottom, cutBottom, direction);
                }),
              ]
            : []),
        ],
      ),
    ),
  ]);
}
