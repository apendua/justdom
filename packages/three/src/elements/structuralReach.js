/**
 * Whether a change of an element's position among its siblings can move a
 * computed value below the element, read off one selector.
 *
 * A change in a child list moves the children after it, and the
 * structural pseudo-classes (`:nth-child` and its kind) and the sibling
 * combinators (`+`, `~`) can then match those children differently. The
 * mirror restyles each of them (`#restyleAround`), and by default with its
 * whole subtree. That is needed only when a rule could hand a different
 * value to something below the child: when position picks a descendant, as
 * in `.row:nth-child(even) .ts`, or when the rule sets a property the
 * child's descendants inherit. A rule whose position test sits in the
 * subject's own compound, or in the sibling chain that ends at it, and that
 * declares only paint properties that do not inherit, changes the child
 * alone.
 *
 * The reading is deliberately coarse, and every doubt counts against
 * narrowing: a position test inside a functional pseudo-class (`:is()`,
 * `:not()`, `:has()`), a pseudo-element on a selector that tests position,
 * or a selector this cannot read gives `"deep"`. A wrong `"deep"` costs a restyle; a wrong `"own"`
 * leaves a descendant stale with no error.
 */

/**
 * The pseudo-classes whose match depends on where the element stands among
 * its siblings.
 *
 * @type {ReadonlySet<string>}
 */
const POSITION_PSEUDO_CLASSES = new Set([
  "first-child",
  "last-child",
  "only-child",
  "nth-child",
  "nth-last-child",
  "first-of-type",
  "last-of-type",
  "only-of-type",
  "nth-of-type",
  "nth-last-of-type",
]);

/** The single-colon spellings that CSS 2 had for pseudo-elements. */
const LEGACY_PSEUDO_ELEMENTS = new Set(["before", "after", "first-line", "first-letter"]);

/** A name as a selector spells one, as far as this needs to read it. */
const NAME = /^-?[_a-zA-Z\u0080-\uffff][-_a-zA-Z0-9\u0080-\uffff]*/;

/**
 * How far a position change reaches through `selector`: `"none"` when the
 * selector does not depend on position at all, `"own"` when it does only in
 * the compounds from its last descendant or child combinator to its end,
 * the subject and the sibling chain ending at it, and `"deep"` otherwise.
 *
 * @param {string} selector One complex selector, nesting resolved.
 * @returns {"none" | "own" | "deep"}
 */
export function positionReachOf(selector) {
  const text = selector.trim();
  let depth = 0;
  /** @type {string | null} */
  let quote = null;
  // Index of the last descendant or child combinator at the top level, and
  // of the first position test there.
  let lastDescent = -1;
  let firstPosition = -1;
  // Whitespace after a compound, not yet known to be a combinator of its
  // own or the padding around `>`, `+` or `~`.
  let gap = false;
  // Just after a combinator: whitespace there is padding.
  let afterCombinator = true;
  let deep = false;
  let pseudoElement = false;
  // The pseudo-class each open parenthesis belongs to, innermost last; an
  // attribute selector's bracket is recorded as "[".
  /** @type {string[]} */
  const open = [];
  /** @param {number} i */
  const compound = (i) => {
    if (gap && depth === 0) {
      lastDescent = i;
    }
    gap = false;
    afterCombinator = false;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === "\\") {
        i += 1;
      } else if (c === quote) {
        quote = null;
      }
      continue;
    }
    if (depth > 0) {
      if (c === "\\") {
        i += 1;
      } else if (c === '"' || c === "'") {
        quote = c;
      } else if (c === "(" || c === "[") {
        open.push(c === "[" ? "[" : pseudoBefore(text, i));
        depth += 1;
      } else if (c === ")" || c === "]") {
        open.pop();
        depth -= 1;
      } else if ((c === "+" || c === "~") && !open.at(-1)?.startsWith("nth-")) {
        // A sibling combinator inside `:has()` or `:is()`; the `+` of an
        // `An+B` is no combinator.
        if (open.at(-1) !== "[") {
          deep = true;
        }
      } else if (c === ":" && text[i + 1] !== ":") {
        // A position test inside `:is()`, `:not()`, `:has()` or an
        // `:nth-child(… of …)`: where it applies is not read here.
        const name = NAME.exec(text.slice(i + 1))?.[0].toLowerCase() ?? "";
        if (POSITION_PSEUDO_CLASSES.has(name)) {
          deep = true;
        }
      }
      continue;
    }
    if (c === " " || c === "\n" || c === "\t") {
      if (!afterCombinator) {
        gap = true;
      }
    } else if (c === ">") {
      lastDescent = i;
      gap = false;
      afterCombinator = true;
    } else if (c === "+" || c === "~") {
      if (firstPosition === -1) {
        firstPosition = i;
      }
      gap = false;
      afterCombinator = true;
    } else if (c === "(" || c === "[") {
      compound(i);
      open.push(c === "[" ? "[" : pseudoBefore(text, i));
      depth += 1;
    } else if (c === ":") {
      compound(i);
      if (text[i + 1] === ":") {
        pseudoElement = true;
        i += 1;
        continue;
      }
      const name = NAME.exec(text.slice(i + 1))?.[0].toLowerCase() ?? "";
      if (LEGACY_PSEUDO_ELEMENTS.has(name)) {
        pseudoElement = true;
      }
      if (POSITION_PSEUDO_CLASSES.has(name) && firstPosition === -1) {
        firstPosition = i;
      }
      i += name.length;
    } else {
      compound(i);
      if (c === "\\") {
        i += 1;
      }
    }
  }
  if (deep) {
    return "deep";
  }
  if (firstPosition === -1) {
    return "none";
  }
  // A pseudo-element is a box below the subject that the rule styles.
  if (pseudoElement) {
    return "deep";
  }
  return firstPosition > lastDescent ? "own" : "deep";
}

/**
 * The lowercased name of the pseudo-class whose argument opens at `paren`,
 * or an empty string when none does.
 *
 * @param {string} text
 * @param {number} paren
 * @returns {string}
 */
function pseudoBefore(text, paren) {
  const match = /:([-_a-zA-Z0-9]+)$/.exec(text.slice(0, paren));
  return match ? match[1].toLowerCase() : "";
}
