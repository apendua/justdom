/**
 * What a panel does when the page under it changes: the observer's
 * mutations, the container's size and scroll, and the animation clock's
 * batches. `buildPortal` registers each of these with the state it built.
 */

import { CameraContext, RendererContext } from "../../scene.js";
import { coverBox } from "../blocker.js";
import {
  getBorderBoxSize,
  isBookkeepingMutation,
  isHandScroll,
  LOADING_ATTRIBUTE,
} from "justdom-mirror";
import { placeAndScale } from "../place.js";
import { markLoaded } from "./portalLoading.js";
import { attach, detach, getOrCreateObjectForNode, projectChanges } from "./portalNodes.js";
import { handOverText } from "../controls/text.js";
import { isRevealNode } from "../reveal.js";
import { NAME_ATTRIBUTE, nameNodeObjects } from "./xrNames.js";

/**
 * The panel's units per px: a centimetre a px, which is what `placeContainer`
 * scales the container by and what anything hung beside the panel — the
 * keyboard — has to work its px offsets through.
 */
export const PANEL_SCALE = 0.01;

/**
 * @import {PortalState} from './portalState.js';
 * @import {MutationBatch} from 'justdom-mirror';
 */

/**
 * What a batch owes gets paid at the end of the frame, before anything is
 * drawn. Most of what invalidates a batch arrives as its own task and is
 * settled by the microtask the batch queues for itself; what arrives from
 * inside the frame callback — a sampled CSS animation, a scroll drag in an
 * immersive session — is not, and would otherwise be drawn a frame late.
 *
 * @param {PortalState} state
 * @param {number} time
 */
export function flushBatches(state, time) {
  // The layers' order first, which moves what the batches draw.
  const renderer = RendererContext.get(state.ctx);
  const camera = CameraContext.get(state.ctx);
  if (renderer && camera) {
    // What the walk answers the batch: keep ink while another panel
    // crosses this one, and rebuild when a base moved or the cut changed.
    state.paintBatch.followWalk(state.layerOrder.frame(time, renderer, camera));
  }
  // First, so that a step the panel shows from this frame is one the runs
  // swap to in it rather than one they find out about next frame. The step
  // is shown once the prepare pump has it ready.
  state.textScale?.measure(state.textPreparer?.ready);
  // And the step it is preparing, which that measurement may have moved.
  if (state.textScale) {
    state.textPreparer?.retarget(state.textScale.prepared());
  }
  state.paintBatch.flush();
  // And the layers cut in pieces, once their draws are this frame's.
  state.layerOrder.cut();
}

/**
 * Put the container where a panel of this size goes: a centimetre a px,
 * centred on its origin, and flipped half a turn about x so the CSS y
 * axis runs the right way. Written by the resize effect at every commit,
 * and by the loading frame's ticks during the mount — see there for why
 * the mount cannot wait for the effect.
 *
 * @param {PortalState} state
 * @param {number} width in the panel's px
 * @param {number} height
 * @returns {void}
 */
export function placeContainer(state, width, height) {
  const scale = PANEL_SCALE;
  const sizeX = scale * width;
  const sizeY = scale * height;
  // The rotation is written first and committed by `placeAndScale` with
  // everything else: setting an Euler keeps the quaternion in step, and the
  // quaternion is what the matrix is composed from.
  //
  // This one object matters out of all proportion to its number. Three
  // recomputes a world matrix for every descendant of anything that
  // recomposed its own — an object that auto-updates sets the flag that
  // forces the whole subtree beneath it — so a container left to itself
  // would hand the entire panel the work its boxes just opted out of.
  state.containerObject.rotation.set(Math.PI, 0, 0);
  placeAndScale(state.containerObject, -sizeX / 2, sizeY / 2, 0, scale, scale, scale);
  // The bend follows the width and the radius asked for, and is written only
  // here.
  state.curve?.resize(width);
  // The strips go where the edges are, from the same writes: a mount's
  // frame ticks move the panel as well as the commit does.
  state.handles?.layout(width, height, scale);
}

/** @param {PortalState} state */
export function resizeCallback(state) {
  const size = getBorderBoxSize(state.containerElement);
  placeContainer(state, size.width, size.height);
  // The measurement wants the middle of the panel, and the middle moves
  // with the size. In the container's own pixels, which is the frame it is
  // handed back through.
  state.textScale?.setPanelSize(size.width, size.height);
  // Container-local px units, y down; content sits at negative local z
  // (toward the viewer after the flip above), so +1 puts the blocker just
  // behind everything the portal draws.
  if (state.blocker) {
    coverBox(state.blocker, size.width, size.height, 1);
  }
  if (state.depthQuad) {
    coverBox(state.depthQuad, size.width, size.height, 0);
  }
}

/**
 * One observer flush, applied as one transaction. The mirror routes each
 * record to the signals of exactly the nodes it names — deduplicating
 * against `oldValue`, so the hover handlers re-asserting an attribute
 * invalidate nothing — and the object tree is reconciled for the nodes
 * that came and went.
 *
 * @param {PortalState} state
 * @param {MutationRecord[]} mutationList
 * @returns {boolean} Whether the flush changed the content, rather than
 *   only the portal's own bookkeeping attributes.
 */
export function mutationCallback(state, mutationList) {
  if (mutationList.every(isBookkeepingMutation)) {
    return false;
  }
  projectChanges(state, () => {
    state.mirror.ingest(mutationList);
    /** @type {Set<MutationRecord> | null} */
    let handedOver = null;
    for (const mutation of mutationList) {
      if (mutation.type === "attributes" && mutation.attributeName === NAME_ATTRIBUTE) {
        renamed(state, mutation.target);
      }
      if (mutation.type !== "childList") {
        continue;
      }
      if (handOver(state, mutation)) {
        (handedOver ??= new Set()).add(mutation);
        continue;
      }
      state.sawContent = true;
      mutation.addedNodes.forEach((node) => {
        renameReturned(state, node);
        // A node the portal has never seen goes to the queue and gets
        // built when the pump reaches it — that is the slicing. One it
        // has seen — a reinsertion, a move — already paid its cost and
        // reattaches without queueing, in the frame the rest of the
        // change lands in. One already out of the tree again by this
        // flush, a spinner made and dropped between two reads, has
        // nothing to build, and queueing it would count it as an arrival
        // towards `MAX_BUILD_WAIT`.
        if (state.pump && !state.nodeToObject.has(node)) {
          if (state.containerElement.contains(node)) {
            state.pump.enqueue(node);
          }
          return;
        }
        // Listed whether or not the parent has an object yet: a node
        // moved under a row still queued to be built has nowhere to go
        // *now*, and somewhere to go by the commit.
        if (getOrCreateObjectForNode(state, node)) {
          attach(state, node);
        }
      });
    }
    for (const mutation of mutationList) {
      if (mutation.type !== "childList" || handedOver?.has(mutation)) {
        continue;
      }
      mutation.removedNodes.forEach((node) => {
        // Moved if the tree still holds it; gone otherwise, however many
        // times the flush put it back in between.
        if (!state.containerElement.contains(node)) {
          detach(state, node);
        }
      });
    }
  });
  contentChanged(state);
  if (!state.pumpQueued) {
    // A flush that left the panel nothing to do, such as a write of what
    // was already there, has no commit coming. The panel already shows
    // all of it, so what the flush counted goes up in outlines mode now.
    state.outlines?.commit();
  }
  return true;
}

/**
 * A record that swaps one text node for another in its place, as setting
 * `textContent` on an element holding nothing but text does, hands the old
 * node's run to the new node (`handOverText`) instead of taking it down
 * and building one for the new node. The record names one node removed and
 * one added, both text; the removed one has a run, is out of the panel
 * and goes to the mirror's forgetting at once, and the added one is still
 * under the record's target, with nothing built for it yet, and is
 * not a `reveal.text` node, whose run is built to cut it. Any other record
 * is left to the walks that build and take down.
 *
 * A run built and still waiting for its commit to be placed waits under
 * the new node instead, so that the commit places it.
 *
 * A record later in the same flush that moves or removes the new node, or
 * takes the target out of the panel, is one of those, and acts on the run
 * as it would on one built for it.
 *
 * @param {PortalState} state
 * @param {MutationRecord} mutation
 * @returns {boolean} Whether the run was handed over.
 */
function handOver(state, mutation) {
  const { addedNodes, removedNodes } = mutation;
  if (addedNodes.length !== 1 || removedNodes.length !== 1) {
    return false;
  }
  const next = addedNodes[0];
  const gone = removedNodes[0];
  if (
    next.nodeType !== Node.TEXT_NODE ||
    gone.nodeType !== Node.TEXT_NODE ||
    next.parentNode !== mutation.target ||
    state.nodeToObject.has(next) ||
    state.containerElement.contains(gone) ||
    isRevealNode(/** @type {Text} */ (next))
  ) {
    return false;
  }
  const object = state.nodeToObject.get(gone);
  if (!object) {
    return false;
  }
  state.mirror.adopt(next);
  if (!handOverText(object, /** @type {Text} */ (next))) {
    return false;
  }
  state.nodeToObject.delete(gone);
  state.nodeToObject.set(next, object);
  state.objectToNode.set(object, next);
  if (state.pendingAttachments.delete(gone)) {
    state.pendingAttachments.add(next);
  }
  state.mirror.forget(gone);
  return true;
}

/**
 * Name an element's objects after its `data-xr-name` as it stands now
 * (`xrNames.js`). One built later reads it as it is built, and the
 * container is the page's element rather than one of the panel's: its
 * object is the portal's, with the portal's own chrome under it.
 *
 * @param {PortalState} state
 * @param {Node} node
 * @returns {void}
 */
function renamed(state, node) {
  const object = state.nodeToObject.get(node);
  if (object && node !== state.containerElement) {
    nameNodeObjects(object, /** @type {Element} */ (node).getAttribute(NAME_ATTRIBUTE));
  }
}

/**
 * Read `data-xr-name` again for every element under an added node that
 * kept its object while it was out of the panel. The observer reports no
 * attribute written to an element out of the container, and an element
 * put back before its object is taken down gets the same object back,
 * built under the name it left with. The same holds under a wrapper the
 * panel has never seen, whose children the pump adopts as they are.
 * Elements with no object yet read the attribute when they are built.
 *
 * @param {PortalState} state
 * @param {Node} node
 * @returns {void}
 */
function renameReturned(state, node) {
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return;
  }
  renamed(state, node);
  for (const child of /** @type {Element} */ (node).children) {
    renameReturned(state, child);
  }
}

/**
 * What follows any change to the panel's content, once it has been routed
 * into the mirror and the object tree: an observer flush, or the first
 * look at an element the page handed over with content already in it.
 * The rays are cast again by the caller: by the observer's callback, the
 * first look, or the pump's tick once it has built.
 *
 * @param {PortalState} state
 */
export function contentChanged(state) {
  // A class swap is how most transitions begin, and inside an immersive
  // session the mutation is the only trace of one that reaches us: the
  // events that would announce it are dispatched with the rendering
  // updates the session has suspended. Observer callbacks are microtasks
  // and keep arriving, so this is where the clock gets to look.
  state.animationClock.sweep();
  if (state.sawContent && state.loading.get()) {
    // The mount is under way: say so where the DOM can see it, and start
    // placing the panel and the frame that may stand in for it. Both end
    // with `markLoaded`. The flag is written once, not on every flush of
    // the mount, since the observer reports a write of the value already
    // there as a record of its own. Such a record does not lead back here:
    // `mutationCallback` skips a flush made only of the portal's flags.
    if (!state.containerElement.hasAttribute(LOADING_ATTRIBUTE)) {
      state.containerElement.setAttribute(LOADING_ATTRIBUTE, "");
    }
    state.startLoadingFrame();
  }
  if (state.pump) {
    state.pump.schedule();
  } else {
    // No frames to slice across: everything above was built synchronously,
    // so the first flush that carried content is also the moment the panel
    // is done mounting.
    markLoaded(state);
  }
}

/**
 * What the animation clock's batches mean in the mirror's vocabulary:
 * `animated` is a style change stretched over time, `animatedSelf` the
 * same confined to the element, `transformed` confined to its transform,
 * `reflow` is rects
 * moving without a mutation — a settling transform for its own subtree,
 * an animating layout property for everyone.
 *
 * @param {PortalState} state
 * @param {MutationBatch[]} batches
 */
export function applyAnimationBatches(state, batches) {
  projectChanges(state, () => {
    for (const animationBatch of batches) {
      if (animationBatch.types.has("animated") && animationBatch.targets) {
        state.mirror.animatedStyles(animationBatch.targets);
      }
      if (animationBatch.types.has("animatedSelf") && animationBatch.targets) {
        state.mirror.animatedStyles(animationBatch.targets, {
          subtree: false,
          names: animationBatch.names,
        });
      }
      if (animationBatch.types.has("transformed") && animationBatch.targets) {
        state.mirror.transformed(animationBatch.targets, { names: animationBatch.names });
      }
      if (animationBatch.types.has("reflow")) {
        state.mirror.reflowed(animationBatch.targets);
      }
    }
  });
}

/**
 * A scroll mutates nothing — no attribute, no child, no character — so the
 * observer never hears about it. What it does change is exactly one thing
 * the mirror keeps: the scroller's offset signal. Everything that follows —
 * the content group sliding, the clip boxes of the scrolled subtree, the
 * culling at the window's edges — derives from that signal as arithmetic
 * on cached values; nothing is re-measured, however long the list is. The
 * listener is capturing because scroll events do not bubble.
 *
 * When the panel shows the new offset depends on who moved it
 * (`isHandScroll` in justdom-mirror's `renderingUpdates.js`):
 *
 * 1. A hand's scroll settles before the event returns. Everything the
 *    offset moves is cheap by the mirror's own design; what a budget would
 *    buy here is not a smoother frame but a torn one, the content sliding
 *    in this frame and its clipping catching up over the next several,
 *    because the translation is one shallow task and the clipping is one
 *    per row. An interaction has to land whole in the frame that carries
 *    it. The flush drains whatever else the channel holds along with it,
 *    since the queue cannot take one signal's consequences and leave
 *    another's, which is the accepted cost of a hand on the panel.
 * 2. A script's scroll, one `scrollElementBy` announced, is a content
 *    change like any other: the offset is recorded here and the panel's
 *    pump commits it with the rest of what the panel has waiting, at its
 *    next commit. Flushing here would draw, unbudgeted and inside the
 *    script's own task, every label other timers had queued: a log that
 *    keeps its newest row in view would pay for the whole panel's changes
 *    each time it wrote a row. The pump recasts the rays at the end of the
 *    tick that commits it, as it does for every change it takes in.
 *    On a panel with `atomic: false` the pump runs the effects themselves
 *    under its budget, so a long list's offset can land in instalments,
 *    the content group first and the rows' clipping over the next frames,
 *    as any other change on such a panel does.
 * 3. Where there are no frames there is no channel to wait in and no pump
 *    to recast the rays: the offset lands at once and the rays are cast
 *    again here, whoever moved it.
 *
 * @param {PortalState} state
 * @param {Event} event
 */
export function scrollCallback(state, event) {
  const target = event.target;
  if (!(target instanceof Node)) {
    return;
  }
  projectChanges(state, () => {
    state.mirror.scrolled(target);
  });
  if (state.pump && !isHandScroll(event)) {
    return;
  }
  state.channel?.flush({ budget: Infinity });
  state.motionChannel?.flush({ budget: Infinity });
  // Content has moved out from under a ray that did not move with it. The
  // manager only recasts when a hand moves or when it is told the scene
  // changed, and this is the second case.
  state.interactionManager.updateIntersections();
}
