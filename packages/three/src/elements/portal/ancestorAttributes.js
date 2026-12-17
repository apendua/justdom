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
 * A page also writes to those elements what no rule reads: a custom
 * property for a script, a smooth-scrolling library's state class. Each of
 * those cost every panel a whole restyle and re-measure, at frame rate for
 * one written on scroll, so a change counts only when a rule can see it.
 *
 * The rules:
 *
 *  - The elements watched are the root's ancestors when watching starts,
 *    `<html>` included. A root inside a shadow tree stops at the shadow
 *    root: its host and what is above the host are not watched. A root the
 *    page moves afterwards keeps the old chain, and the move itself
 *    restyles nothing, as before.
 *  - None of the portal's own attributes: a root is never inside another
 *    panel (`claimRoot` refuses one), so no ancestor carries them.
 *  - A value written again unchanged is no change.
 *  - A change to the page's own attributes counts only if the document's
 *    rules can see it, by the text of every rule (`rulesMention` in
 *    `documentStyles.js`):
 *      - a `class` when a class added or removed is in the text as `.name`,
 *        or the text has `[class` or `attr(class`;
 *      - a `style` when it changed a property other than a custom one,
 *        which an inherited one reaches the panel by through no rule at all,
 *        and no list here says which ones inherit; or a custom property the
 *        text names, or that an inline `style` naming a `var()` names,
 *        inside the panel or on one of the ancestors, since a `var()` can
 *        read it from any of those; or the text has `[style`;
 *      - an `id` when the old or the new one is in the text as `#name`, or
 *        the text has `[id` or `attr(id`;
 *      - a `data-` or an `aria-` attribute when the text has it as `[name`
 *        or as `attr(name`.
 *    Every other attribute counts: the browser reads them itself, through
 *    its own rules, a pseudo-class or a presentational hint (`hidden`,
 *    `disabled` on a `<fieldset>` for `:disabled`, `contenteditable` for
 *    `:read-write`, `href` for `:link`, `align`, `lang`), and no list here
 *    keeps up with them all. So does every change above a root inside a
 *    shadow tree, which its shadow root's sheets style and the text does
 *    not hold. A sheet whose rules cannot be read, a cross-origin `<link>`
 *    without `crossorigin` say, could name anything, so every change
 *    counts while there is one, as before the rules were read for this.
 *  - One flush with any change is one announcement, which the portal turns
 *    into a whole-panel restyle and re-measure, as for a stylesheet with no
 *    scope (`mirror.documentStylesChanged`), and a look for transitions the
 *    change started (`animationClock.sweep`). There is no telling which
 *    elements of the panel a selector through an ancestor reaches. A value
 *    a page rewrites every frame that a rule does read belongs on an
 *    element inside the panel, where it restyles only that element's
 *    subtree.
 *  - The siblings of the root and of its ancestors are not watched, so a
 *    rule like `.menu-open ~ main` is followed when its sheet changes and
 *    not when the class does.
 *  - A transition or an animation that runs on an ancestor is followed by
 *    `ancestorAnimations.js`, which the portal has look after each
 *    announcement here: a class is what starts most of them.
 *
 * A mutation observer's flush runs as a microtask, not in the rendering
 * step, so this keeps working inside an immersive session, where the page
 * is no longer rendered and transition events stop.
 */

import { rulesMention } from "../css/documentStyles.js";

/** @type {MutationObserverInit} */
const OPTIONS = { attributes: true, attributeOldValue: true };

/**
 * Call `onChange` after each observer flush in which an attribute of one of
 * `root`'s ancestors changed value in a way the document's rules can see.
 *
 * @param {Element} root The panel's root.
 * @param {() => void} onChange
 * @returns {() => void} Stops watching.
 */
export function watchAncestorAttributes(root, onChange) {
  const ancestors = ancestorsOf(root);
  const inShadowTree = root.getRootNode() !== root.ownerDocument;
  const observer = new MutationObserver((records) => {
    if (changedAny(records, root, ancestors, inShadowTree)) {
      onChange();
    }
  });
  for (const ancestor of ancestors) {
    observer.observe(ancestor, OPTIONS);
  }
  return () => observer.disconnect();
}

/**
 * The elements above `root` as they are now, nearest first, up to `<html>`
 * or to the shadow root that holds `root`.
 *
 * @param {Element} root
 * @returns {Element[]}
 */
export function ancestorsOf(root) {
  const ancestors = [];
  for (let current = root.parentElement; current; current = current.parentElement) {
    ancestors.push(current);
  }
  return ancestors;
}

/**
 * Whether any record in `records` is an attribute that now holds a value
 * other than the one the record replaced, and a change the rules can see
 * (`isSeen`). A value written again unchanged is not; one that went A to B
 * and back to A within the flush is, since the record of the second write
 * replaced a B.
 *
 * @param {MutationRecord[]} records
 * @param {Element} root
 * @param {readonly Element[]} ancestors
 * @param {boolean} inShadowTree
 * @returns {boolean}
 */
function changedAny(records, root, ancestors, inShadowTree) {
  return records.some(({ attributeName: name, target, oldValue }) => {
    if (name === null) {
      return false;
    }
    const value = /** @type {Element} */ (target).getAttribute(name);
    return (
      value !== oldValue &&
      (inShadowTree || isSeen(name, oldValue ?? "", value ?? "", root, ancestors))
    );
  });
}

/** The attributes that are the page's alone, which only its rules read. */
const PAGE_OWN = /^(data|aria)-/;

/**
 * Whether the rules can see `name` going from `before` to `after` on an
 * ancestor of `root`, by the rules in the header.
 *
 * @param {string} name
 * @param {string} before
 * @param {string} after
 * @param {Element} root
 * @param {readonly Element[]} ancestors
 * @returns {boolean}
 */
function isSeen(name, before, after, root, ancestors) {
  if (name === "class") {
    return (
      rulesMention("[class") ||
      rulesMention("attr(class") ||
      changedTokens(before, after).some((token) => rulesMention(`.${token}`))
    );
  }
  if (name === "style") {
    return (
      rulesMention("[style") ||
      changedProperties(before, after).some(
        (property) =>
          !property.startsWith("--") ||
          rulesMention(property) ||
          stylesInside(root, property) ||
          ancestors.some((ancestor) => readsInline(ancestor.getAttribute("style"), property)),
      )
    );
  }
  if (name === "id") {
    return (
      rulesMention("[id") ||
      rulesMention("attr(id") ||
      (before !== "" && rulesMention(`#${before}`)) ||
      (after !== "" && rulesMention(`#${after}`))
    );
  }
  if (PAGE_OWN.test(name)) {
    return rulesMention(`[${name}`) || rulesMention(`attr(${name}`);
  }
  return true;
}

/**
 * Whether an inline `style` may read `property` through a `var()`: it names
 * both. One that only sets the property, as the ancestor written to does,
 * reads nothing.
 *
 * @param {string | null} style
 * @param {string} property
 * @returns {boolean}
 */
function readsInline(style, property) {
  return style !== null && style.includes("var(") && style.includes(property);
}

/**
 * The class names in one of `before` and `after` and not in the other.
 *
 * @param {string} before
 * @param {string} after
 * @returns {string[]}
 */
function changedTokens(before, after) {
  const was = new Set(before.split(/\s+/).filter(Boolean));
  const is = new Set(after.split(/\s+/).filter(Boolean));
  return [...was, ...is].filter((token) => was.has(token) !== is.has(token));
}

/**
 * An element no document holds, whose `style` parses an old inline style
 * so that it can be compared with the new one property by property.
 *
 * @type {HTMLElement | null}
 */
let parser = null;

/**
 * The properties whose inline value differs between the declarations
 * `before` and `after`, shorthands read as the longhands they set.
 *
 * @param {string} before
 * @param {string} after
 * @returns {string[]}
 */
function changedProperties(before, after) {
  parser ??= document.createElement("div");
  const styles = [before, after].map((text) => {
    // Through the CSSOM rather than the attribute, which a `style-src`
    // policy without 'unsafe-inline' refuses.
    /** @type {HTMLElement} */ (parser).style.cssText = text;
    const style = /** @type {HTMLElement} */ (parser).style;
    const values = new Map();
    for (let index = 0; index < style.length; index++) {
      const property = style[index];
      values.set(
        property,
        `${style.getPropertyValue(property)}!${style.getPropertyPriority(property)}`,
      );
    }
    return values;
  });
  const [was, is] = styles;
  return [...new Set([...was.keys(), ...is.keys()])].filter(
    (property) => was.get(property) !== is.get(property),
  );
}

/**
 * Whether an inline `style` on `root` or inside it names `property`, which
 * a `var()` there reads from the ancestors.
 *
 * @param {Element} root
 * @param {string} property
 * @returns {boolean}
 */
function stylesInside(root, property) {
  return (
    (root.getAttribute("style") ?? "").includes(property) ||
    root.querySelector(`[style*="${property.replace(/["\\]/g, "\\$&")}"]`) !== null
  );
}
