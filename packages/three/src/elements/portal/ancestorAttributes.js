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
 *    `<html>` included. A root inside a shadow tree stops at the shadow
 *    root: its host and what is above the host are not watched. A root the
 *    page moves afterwards keeps the old chain, and the move itself
 *    restyles nothing, as before.
 *  - Every attribute counts, the inline `style` with it, since any of them
 *    can be in a selector. None of the portal's own: a root is never inside
 *    another panel (`claimRoot` refuses one), so no ancestor carries them.
 *  - A value written again unchanged is no change.
 *  - One flush with any change is one announcement, which the portal turns
 *    into a whole-panel restyle and re-measure, as for a stylesheet with no
 *    scope (`mirror.documentStylesChanged`), and a look for transitions the
 *    change started (`animationClock.sweep`). There is no telling which
 *    elements of the panel a selector through an ancestor reaches. A value
 *    a page rewrites every frame, a custom property following the scroll
 *    say, belongs on an element inside the panel, where it restyles only
 *    that element's subtree.
 *  - The siblings of the root and of its ancestors are not watched, so a
 *    rule like `.menu-open ~ main` is followed when its sheet changes and
 *    not when the class does.
 *  - A transition or an animation that runs on an ancestor is not followed.
 *    The clock looks only inside the panel, so the panel reads the value
 *    the ancestor's transition starts from and keeps it. A theme that
 *    transitions declares the transition on elements inside the panel.
 *
 * A mutation observer's flush runs as a microtask, not in the rendering
 * step, so this keeps working inside an immersive session, where the page
 * is no longer rendered and transition events stop.
 */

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
      name !== null && /** @type {Element} */ (target).getAttribute(name) !== oldValue,
  );
}
