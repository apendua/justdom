/**
 * The namespace every SVG element is created in, which is how the portal
 * tells an `<svg>` and what is inside it apart from the HTML around it —
 * a `tagName` alone would not: SVG has a `<title>`, an `<a>` and a
 * `<style>` too.
 */
export const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

/**
 * @param {Node} node
 * @returns {boolean}
 */
export function isSvgElement(node) {
  return (
    node.nodeType === Node.ELEMENT_NODE &&
    /** @type {Element} */ (node).namespaceURI === SVG_NAMESPACE
  );
}

/**
 * The SVG element an id names in `element`'s document, or null for an id
 * that is missing, names nothing, or names an element of another namespace
 * or, with `localName`, of another kind.
 *
 * @param {Element} element
 * @param {string | null} id
 * @param {string | null} [localName] The kind it must be, `"marker"` or
 *   `"clipPath"`, or null for any.
 * @returns {Element | null}
 */
export function findSvgElement(element, id, localName = null) {
  const found = id ? element.ownerDocument.getElementById(id) : null;
  return found && isSvgElement(found) && (localName === null || found.localName === localName)
    ? found
    : null;
}

/**
 * Whether the node is an `<svg>` root: the one element in the namespace that
 * is also a CSS box in the HTML flow around it, with a background, a border
 * and a size the page laid out — and so the one the portal draws as a box
 * whether or not anything claims what is inside it.
 *
 * Only the outermost one, whose parent is HTML: an `<svg>` nested in another
 * is a viewport in user space, and is a plugin's to draw.
 *
 * @param {Node} node
 * @returns {boolean}
 */
export function isSvgRoot(node) {
  if (!isSvgElement(node) || /** @type {Element} */ (node).localName !== "svg") {
    return false;
  }
  const parent = node.parentNode;
  return !parent || parent.nodeType !== Node.ELEMENT_NODE || !isSvgElement(parent);
}

/**
 * An SVG element's bounds in its own user space, as `getBBox` reports them,
 * or null where there is no `getBBox`, as under jsdom. A layout read, and
 * not a dependency of its own: it is read again only when what reads it
 * runs again.
 *
 * For a clip on a shape (`svg/shape.js`) that is when the shape's chain
 * runs. For a `<g>`, whose box is its children's, that is when one of its
 * children has an attribute changed, since the mirror restyles every child
 * of the `<g>` then and each child's chain reads the box again. A restyle
 * the mirror scopes to one element, such as `data-xr-hover`, reads it again
 * for that child alone, and a change the mirror never sees reads nothing.
 * Each shape's chain reads it for itself, so an `objectBoundingBox` clip on
 * a `<g>` reads the `<g>`'s box once per shape below it.
 *
 * @param {Element} element
 * @returns {DOMRect | null}
 */
export function readBBox(element) {
  const graphics = /** @type {SVGGraphicsElement} */ (element);
  return typeof graphics.getBBox === "function" ? graphics.getBBox() : null;
}
