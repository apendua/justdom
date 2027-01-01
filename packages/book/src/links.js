/** @import { Turning } from "./turning.js"; */

/**
 * Have the links of a book turn it: a click on a link to an id that is in one
 * of its pages opens it there, and the browser does not scroll. Every other
 * click is left alone, and so is a link that the browser would open or save
 * somewhere else.
 *
 * @param {HTMLElement} source The book's element.
 * @param {Turning} turning
 * @returns {() => void} Stops it.
 */
export function followLinks(source, turning) {
  const follow = (/** @type {MouseEvent} */ event) => {
    // With a key held, a browser opens the link in a tab or a window, or
    // saves it.
    const isPlain = !(event.ctrlKey || event.metaKey || event.shiftKey || event.altKey);
    if (event.defaultPrevented || !isPlain || !(event.target instanceof Element)) {
      return;
    }
    const link = event.target.closest('a[href^="#"]');
    if (!link || !source.contains(link) || opensElsewhere(link)) {
      return;
    }
    const href = link.getAttribute("href");
    const target = href ? findTarget(source, href.slice(1)) : null;
    const opening = target && turning.openingOf(target);
    if (opening !== null) {
      event.preventDefault();
      turning.open(opening);
    }
  };
  source.addEventListener("click", follow);
  return () => source.removeEventListener("click", follow);
}

/**
 * @param {Element} link
 * @returns {boolean}
 */
function opensElsewhere(link) {
  const target = link.getAttribute("target");
  return link.hasAttribute("download") || (!!target && target.toLowerCase() !== "_self");
}

/**
 * The element a link's fragment names, as a browser finds it: by the id as it
 * is written, and then with its escapes decoded.
 *
 * @param {HTMLElement} source
 * @param {string} fragment Without its `#`.
 * @returns {Element | null}
 */
function findTarget(source, fragment) {
  // A document, or a shadow root, since a book is in one of the two.
  const root = /** @type {Document | ShadowRoot} */ (source.getRootNode());
  const target = root.getElementById(fragment);
  if (target) {
    return target;
  }
  try {
    return root.getElementById(decodeURIComponent(fragment));
  } catch {
    // Not an escape, so there is nothing else it could name.
    return null;
  }
}
