import { Effect } from "justdom-signal";
import { isOwnPaintProperty } from "../../elements/portal/animationClock.js";
import {
  getComputedStyleCached,
  getLayoutStyleCached,
  getOpacity,
  getPositionStyle,
  getTransformStyle,
  hasTransform,
  hidesVisibility,
  isPortalRoot,
  isTransformed,
  isVisibilityHidden,
} from "../../elements/mirror/styleReads.js";

/**
 * What the test reads of each node, twice over: through the mirror, from an
 * effect that stands for whatever a panel draws from the read, and straight
 * from the browser. The two have to agree whenever the page is at rest.
 *
 * An effect and not a call, because a browser's computed style is a live
 * object: the declaration the mirror handed out a minute ago answers with
 * today's values whoever asks it, and so can never be caught out of date.
 * What can be is a reader. The mirror's promise is that a reader of a cached
 * read runs again when the value it read may have moved, so each probe
 * copies what it reads into plain strings as it runs, and a probe that was
 * not told keeps the copy it made before the change. That copy is what
 * `check` holds against the browser.
 */

/**
 * The properties compared, in the order a report lists them. Every property
 * a scenario declares is here (`arbitraries.js` is held to that), with the
 * ones a declaration moves without naming them.
 *
 * None of them resolves against layout: a browser answers `width`,
 * `transform-origin` or a percentage `translate` with the used value, which
 * moves with a box's size, and what follows that is the mirror's geometry
 * and not its styles.
 */
export const STYLE_PROPERTIES = [
  "display",
  "position",
  "visibility",
  "color",
  "background-color",
  "border-top-color",
  "border-top-style",
  "border-top-width",
  "opacity",
  "transform",
  "font-weight",
  "font-size",
  "text-transform",
  "white-space",
  "direction",
  "z-index",
  "--tone",
];

/**
 * The same without the paint that stays on its element, which a read of the
 * layout style may not ask for (`getLayoutStyleCached`).
 */
export const LAYOUT_PROPERTIES = STYLE_PROPERTIES.filter((name) => !isOwnPaintProperty(name));

/** What is compared of a `::before`. */
export const PSEUDO_PROPERTIES = ["content", "display", "color", "background-color"];

/**
 * One reading of a node, as named strings, so that two readings compare and
 * a difference names what differs.
 *
 * @typedef {Record<string, string>} Reading
 */

/**
 * @param {CSSStyleDeclaration} style
 * @param {readonly string[]} properties
 * @returns {Reading}
 */
function copy(style, properties) {
  /** @type {Reading} */
  const reading = {};
  for (const property of properties) {
    reading[property] = style.getPropertyValue(property);
  }
  return reading;
}

/**
 * The element whose style a node's is: its own, or a text node's parent's.
 *
 * @param {Node} node
 * @returns {Element}
 */
function styled(node) {
  return /** @type {Element} */ (node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement);
}

/**
 * `getOpacity`, asked of the browser.
 *
 * @param {Element} element
 * @param {StyleOf} styleOf
 * @returns {number}
 */
function opacityOf(element, styleOf) {
  const own = parseFloat(styleOf(element).opacity);
  const opacity = Number.isNaN(own) ? 1 : own;
  const parent = element.parentElement;
  return isPortalRoot(element) || !parent ? opacity : opacity * opacityOf(parent, styleOf);
}

/**
 * `isTransformed`, asked of the browser.
 *
 * @param {Element} element
 * @param {StyleOf} styleOf
 * @returns {boolean}
 */
function transformedOf(element, styleOf) {
  if (isPortalRoot(element)) {
    return false;
  }
  if (hasTransform(styleOf(element).transform)) {
    return true;
  }
  return element.parentElement ? transformedOf(element.parentElement, styleOf) : false;
}

/**
 * An element's computed style, asked of the browser. `check` hands one in
 * that asks once per element per check, whatever the number of facets.
 *
 * @typedef {(element: Element) => CSSStyleDeclaration} StyleOf
 */

/**
 * One thing read of a node: through the mirror (`seen`), and of the browser
 * (`fresh`).
 *
 * @typedef {object} Facet
 * @property {boolean} text Whether a text node has one, as an element has.
 * @property {(node: any) => Reading} seen
 * @property {(node: any, styleOf: StyleOf) => Reading} fresh
 */

/**
 * Every read `mirror/styleReads.js` makes of computed style, by the name a
 * report gives it.
 *
 * @type {Record<string, Facet>}
 */
export const FACETS = {
  // `getComputedStyleCached`, of an element and of a text node.
  style: {
    text: true,
    seen: (node) => copy(getComputedStyleCached(node), STYLE_PROPERTIES),
    fresh: (node, styleOf) => copy(styleOf(styled(node)), STYLE_PROPERTIES),
  },
  // `getLayoutStyleCached`.
  layout: {
    text: false,
    seen: (node) => copy(getLayoutStyleCached(node), LAYOUT_PROPERTIES),
    fresh: (node, styleOf) => copy(styleOf(node), LAYOUT_PROPERTIES),
  },
  // `getComputedStyleCached` of a pseudo-element.
  before: {
    text: false,
    seen: (node) => copy(getComputedStyleCached(node, "::before"), PSEUDO_PROPERTIES),
    fresh: (node) => copy(window.getComputedStyle(node, "::before"), PSEUDO_PROPERTIES),
  },
  // The reads behind a gate of their own, each of which may stop a restyle
  // that left its answer alone and may not stop one that moved it.
  transform: {
    text: false,
    seen: (node) => ({ transform: getTransformStyle(node).transform }),
    fresh: (node, styleOf) => ({ transform: styleOf(node).transform }),
  },
  position: {
    text: false,
    seen: (node) => ({ position: getPositionStyle(node) }),
    fresh: (node, styleOf) => ({ position: styleOf(node).position || "static" }),
  },
  hidden: {
    text: true,
    seen: (node) => ({ hidden: String(isVisibilityHidden(node)) }),
    fresh: (node, styleOf) => ({
      hidden: String(hidesVisibility(styleOf(styled(node)).visibility)),
    }),
  },
  opacity: {
    text: false,
    seen: (node) => ({ opacity: String(getOpacity(node)) }),
    fresh: (node, styleOf) => ({ opacity: String(opacityOf(node, styleOf)) }),
  },
  transformed: {
    text: false,
    seen: (node) => ({ transformed: String(isTransformed(node)) }),
    fresh: (node, styleOf) => ({ transformed: String(transformedOf(node, styleOf)) }),
  },
};

/**
 * A reader of one facet of one node.
 *
 * @typedef {object} Probe
 * @property {Node} node
 * @property {string} facet
 * @property {Reading} seen What the reader read when it last ran.
 * @property {Reading | null} truth What the browser said at the last check.
 * @property {number} runs How many times the reader has run.
 * @property {() => void} dispose
 */

/**
 * The readers of a node, started: one per facet the node has. A comment has
 * none.
 *
 * @param {Node} node
 * @param {readonly string[]} facets
 * @returns {Probe[]}
 */
export function probe(node, facets) {
  const isText = node.nodeType === Node.TEXT_NODE;
  if (!isText && node.nodeType !== Node.ELEMENT_NODE) {
    return [];
  }
  return facets
    .filter((name) => !isText || FACETS[name].text)
    .map((name) => {
      /** @type {Probe} */
      const reader = {
        node,
        facet: name,
        seen: {},
        truth: null,
        runs: 0,
        dispose: () => effect.dispose(),
      };
      const effect = new Effect(() => {
        reader.runs += 1;
        try {
          reader.seen = FACETS[name].seen(node);
        } catch (error) {
          // Kept as what the reader saw, for the check to report: a read
          // that throws has told its reader nothing.
          reader.seen = { threw: String(error) };
        }
      });
      return reader;
    });
}

/**
 * The properties two readings differ in.
 *
 * @param {Reading} seen
 * @param {Reading} fresh
 * @returns {string[]}
 */
export function differences(seen, fresh) {
  return [...new Set([...Object.keys(seen), ...Object.keys(fresh)])].filter(
    (name) => seen[name] !== fresh[name],
  );
}
