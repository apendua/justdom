/**
 * What the book does to the elements of its pages while they are drawn.
 */
import { FOCUS_ATTRIBUTE } from "justdom-three";
import { isDevelopment } from "./development.js";

/** @import { BookPreset } from "./presets.js"; */

/** The pages `warnIfTooLong` has named, each once. @type {WeakSet<HTMLElement>} */
const named = new WeakSet();

/**
 * Lay an element out at the size of a page, whatever the author's styles or
 * the layout around it make of its width and height.
 *
 * @param {HTMLElement} element
 * @param {BookPreset["page"]} page
 * @returns {() => void} Puts back the inline styles it had.
 */
export function holdSize(element, { width, height }) {
  const { style } = element;
  const hadStyle = element.hasAttribute("style");
  // A panel is as large as its root's border box. The least and the most
  // keep a flex or a grid container from stretching or shrinking the page.
  const before = [
    ["box-sizing", "border-box"],
    ...["width", "min-width", "max-width"].map((name) => [name, `${width}px`]),
    ...["height", "min-height", "max-height"].map((name) => [name, `${height}px`]),
  ].map(([name, value]) => {
    const own = [name, style.getPropertyValue(name), style.getPropertyPriority(name)];
    // As important as a stylesheet's rule can be, so that none beats it.
    style.setProperty(name, value, "important");
    return own;
  });
  return () => {
    for (const [name, value, priority] of before) {
      // An empty value removes the property.
      style.setProperty(name, value, priority);
    }
    // Read as an attribute: Chrome writes it out only when it is read, and
    // removing it before that leaves an empty one.
    if (!hadStyle && element.getAttribute("style") === "") {
      element.removeAttribute("style");
    }
  };
}

/**
 * Have the browser load the images of an element that say `loading="lazy"`,
 * those that are added later too. It loads such an image only as it scrolls
 * into view, and a page that is drawn in the scene may never. Until then one
 * whose size is not in the markup takes no room, so the scene does not show it.
 *
 * @param {HTMLElement} element
 * @returns {() => void} Stops it, and makes those that are still in the element
 *   lazy again, unless something else has changed their `loading`.
 */
export function loadLazyImages(element) {
  /** @type {WeakSet<Element>} */
  const changed = new WeakSet();
  const load = () => {
    for (const image of element.querySelectorAll('img[loading="lazy" i]')) {
      image.setAttribute("loading", "eager");
      changed.add(image);
    }
  };
  load();
  const observer = new MutationObserver(load);
  observer.observe(element, { childList: true, subtree: true });
  return () => {
    observer.disconnect();
    for (const image of element.querySelectorAll('img[loading="eager"]')) {
      if (changed.has(image)) {
        image.setAttribute("loading", "lazy");
      }
    }
  };
}

/**
 * In development, say once that a page's content is larger than the page. A
 * panel does not clip at its root's edge, so it is drawn past it.
 *
 * @param {HTMLElement} element
 * @returns {void}
 */
export function warnIfTooLong(element) {
  if (!isDevelopment() || named.has(element)) {
    return;
  }
  // A pixel for the rounding of the two.
  const tooLong =
    element.scrollHeight > element.clientHeight + 1 ||
    element.scrollWidth > element.clientWidth + 1;
  if (tooLong) {
    named.add(element);
    console.warn(
      "The content of this page of a book does not fit in the page, and is drawn past its edge. " +
        "Shorten it, or put it in one child of the page with the page's size and `overflow: clip`.",
      element,
    );
  }
}

/**
 * Take the focus from a field of a page, and put away the keyboard that
 * types into it, which would otherwise stay up over a page that is turning
 * or covered.
 *
 * @param {HTMLElement} element
 * @returns {void}
 */
export function blurField(element) {
  const focused = element.ownerDocument.activeElement;
  if (focused instanceof HTMLElement && element.contains(focused)) {
    focused.blur();
  }
  if (element.querySelector(`[${FOCUS_ATTRIBUTE}]`)) {
    // A headset's keyboard is not the page's focus, so a blur does not reach
    // it. It goes on a press on the panel's background, which is a click on
    // the page's element, and this is that click. It does not bubble, so that
    // nothing around the page hears a click that nobody made.
    element.dispatchEvent(new MouseEvent("click"));
  }
}
