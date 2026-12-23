import { batch } from "justdom-signal";
import { watchDocumentStyles } from "../../elements/css/documentStyles.js";
import { createMirror } from "../../elements/mirror.js";
import { isBookkeepingMutation } from "../../elements/mirror/mutationRules.js";
import { watchAncestorAttributes } from "../../elements/portal/ancestorAttributes.js";
import { nodesUnder } from "./page.js";

/**
 * @import {DomMirror} from '../../elements/mirror.js';
 */

/**
 * What the test is told as the nodes of the panel come and go, so that it
 * can read each node while the mirror holds it and stop when it lets go.
 *
 * @typedef {object} Following
 * @property {(node: Node) => void} arrived The mirror has adopted the node.
 * @property {(node: Node) => void} left The mirror has forgotten the node.
 */

/**
 * @typedef {object} Subject
 * @property {() => void} stop Stop following and forget every node.
 */

/**
 * @typedef {object} FollowOptions
 * @property {MutationObserverInit} observe What the observer watches in the
 *   root's tree: the portal's `OBSERVER_OPTIONS`. Handed in, since the
 *   module that has them brings the whole scene with it.
 * @property {(mirror: DomMirror, records: MutationRecord[]) => void} [ingest]
 *   Hands one observer flush to the mirror. A test of the test replaces it
 *   with one that loses records, to see the loss found.
 */

/**
 * A mirror following `root` the way a portal has one follow its container,
 * with no scene behind it: the three roads by which a portal tells its
 * mirror that styles may have moved, and the adoption and forgetting of the
 * nodes that come and go.
 *
 *  - The observer of the root's tree, whose flush the mirror ingests. As in
 *    `mutationCallback`: the nodes a record added are adopted next, each
 *    with what is under it, and the nodes a record removed that the flush
 *    left out of the tree are forgotten, as a portal that builds without a
 *    pump forgets them. All in the one batch.
 *  - The document's stylesheets (`watchDocumentStyles`), to
 *    `classRulesChanged` when the change names its classes and to
 *    `documentStylesChanged` when it does not.
 *  - The attributes above the root (`watchAncestorAttributes`), to
 *    `documentStylesChanged`.
 *
 * What a portal does besides, and this leaves out: the animation clock and
 * the watcher of animations above the root, so a scenario declares no
 * transition and no animation; scroll, images and fonts, which move layout
 * and no computed style; and the pump, which builds a budget's worth a
 * frame and lets go of a departed row before it forgets it.
 *
 * @param {Element} root The panel's root, in the document, with its content.
 * @param {Following} following
 * @param {FollowOptions} options
 * @returns {Subject}
 */
export function followWithMirror(root, { arrived, left }, { observe, ingest }) {
  const mirror = createMirror();
  /** @type {Set<Node>} */
  const adopted = new Set();

  /** @param {Node} node */
  const adopt = (node) => {
    if (!adopted.has(node)) {
      mirror.adopt(node);
      adopted.add(node);
      arrived(node);
    }
  };
  /** @param {Node} node */
  const forget = (node) => {
    if (adopted.delete(node)) {
      left(node);
      mirror.forget(node);
    }
  };

  const observer = new MutationObserver((records) => {
    if (records.every(isBookkeepingMutation)) {
      return;
    }
    batch(() => {
      if (ingest) {
        ingest(mirror, records);
      } else {
        mirror.ingest(records);
      }
      for (const record of records) {
        record.addedNodes.forEach((node) => {
          if (root.contains(node)) {
            [node, ...nodesUnder(node)].forEach(adopt);
          }
        });
      }
      for (const record of records) {
        record.removedNodes.forEach((node) => {
          if (!root.contains(node)) {
            [node, ...nodesUnder(node)].forEach(forget);
          }
        });
      }
    });
  });

  observer.observe(root, observe);
  // Before anything is read, as a portal has it: the first watcher of the
  // document's styles rewrites the page's `:hover` rules, and announces
  // nothing, since no panel has read them yet.
  const stopWatchingStyles = watchDocumentStyles((classes) => {
    batch(() => {
      if (classes) {
        mirror.classRulesChanged(root, classes);
      } else {
        mirror.documentStylesChanged();
      }
    });
  });
  const stopWatchingAncestors = watchAncestorAttributes(root, () => {
    batch(() => mirror.documentStylesChanged());
  });
  batch(() => {
    [root, ...nodesUnder(root)].forEach(adopt);
  });

  return {
    stop() {
      observer.disconnect();
      stopWatchingStyles();
      stopWatchingAncestors();
      batch(() => {
        [...adopted].forEach(forget);
      });
    },
  };
}
