/**
 * The attributes of the elements above a panel's root, watched on behalf of
 * the panel.
 *
 * The portal's observer watches the root's subtree, and a page themes from
 * above it: a class or a `data-theme` on `<html>`, a custom property written
 * to `document.documentElement.style`, a state class on `<body>`. Each of
 * those restyles the page through inheritance or through a selector such as
 * `.dark .label`, and the panel under it went on showing the colours it read
 * when it mounted.
 *
 * The rules:
 *
 *  - The elements watched are the root's ancestors when watching starts,
 *    `<html>` included. A root the page moves afterwards keeps the old
 *    chain, and the move itself restyles nothing, as before.
 *  - Every attribute counts, the inline `style` with it, since any of them
 *    can be in a selector. The portal's own markers on a container
 *    (`PORTAL_BOOKKEEPING_ATTRIBUTES`) do not: a panel whose root sits inside
 *    another panel would otherwise restyle each time the outer one loads or
 *    goes busy.
 *  - A value written again unchanged is no change.
 *  - One flush with any change is one announcement, which the portal turns
 *    into a whole-panel restyle and re-measure, as for a stylesheet with no
 *    scope (`mirror.documentStylesChanged`). There is no telling which
 *    elements of the panel a selector through an ancestor reaches. A value
 *    a page rewrites every frame, a custom property following the scroll
 *    say, belongs on an element inside the panel, where it restyles only
 *    that element's subtree.
 *  - The siblings of the root and of its ancestors are not watched, so a
 *    rule like `.menu-open ~ main` is followed when its sheet changes and
 *    not when the class does.
 *
 * A mutation observer's flush runs as a microtask, not in the rendering
 * step, so this keeps working inside an immersive session, where the page
 * is no longer rendered and transition events stop.
 */

import { PORTAL_BOOKKEEPING_ATTRIBUTES } from "../mirror/mutationRules.js";

/** @type {MutationObserverInit} */
const OPTIONS = { attributes: true, attributeOldValue: true };

/**
 * Call `onChange` after each observer flush in which an attribute of one of
 * `root`'s ancestors changed value.
 *
 * @param {Element} root The panel's root.
 * @param {() => void} onChange
 * @returns {() => void} Stops watching.
 */
export function watchAncestorAttributes(root, onChange) {
  const observer = new MutationObserver((records) => {
    if (changedAny(records)) {
      onChange();
    }
  });
  for (let current = root.parentElement; current; current = current.parentElement) {
    observer.observe(current, OPTIONS);
  }
  return () => observer.disconnect();
}

/**
 * Whether any record in `records` is an attribute that now holds a value
 * other than the one the record replaced. A value written again unchanged
 * is not; one that went A to B and back to A within the flush is, since the
 * record of the second write replaced a B.
 *
 * @param {MutationRecord[]} records
 * @returns {boolean}
 */
function changedAny(records) {
  return records.some(
    ({ attributeName: name, target, oldValue }) =>
      name !== null &&
      !PORTAL_BOOKKEEPING_ATTRIBUTES.has(name) &&
      /** @type {Element} */ (target).getAttribute(name) !== oldValue,
  );
}
