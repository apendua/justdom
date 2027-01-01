/**
 * Where a book's markup is: the container of a book that is given as a string,
 * and following the markup as it changes.
 */

/**
 * Put a book that is given as HTML in the document, laid out and out of sight.
 *
 * @param {string} html
 * @returns {HTMLElement} The pages' parent.
 */
export function createSource(html) {
  const source = document.createElement("div");
  // As `justdom-three` hides the container of a panel whose tree it was given:
  // above and to the left of the page, where nothing scrolls to, and not by
  // its `visibility`, which the pages would inherit.
  Object.assign(source.style, {
    position: "absolute",
    top: "0",
    left: "0",
    transform: "translate(-100%, -100%)",
    visibility: "visible",
    overflow: "hidden",
  });
  // The pages are used in the scene, so the browser's own Tab, search and
  // screen reader pass them by.
  source.setAttribute("inert", "");
  source.setAttribute("aria-hidden", "true");
  source.innerHTML = html;
  document.body.append(source);
  return source;
}

/**
 * Call `onChange` after every change of what `readPages` reads: the children,
 * their numbers and which of them are covers, and the count of pages.
 *
 * @param {HTMLElement} source
 * @param {() => void} onChange
 * @returns {() => void} Stops it.
 */
export function followMarkup(source, onChange) {
  // Two, since an observer takes one set of options for an element, and what
  // is added and removed inside a page is no matter of the book's.
  const children = new MutationObserver(onChange);
  children.observe(source, { childList: true });
  const attributes = new MutationObserver(onChange);
  attributes.observe(source, {
    subtree: true,
    attributeFilter: ["data-book", "data-book-page", "data-book-pages"],
  });
  return () => {
    children.disconnect();
    attributes.disconnect();
  };
}
