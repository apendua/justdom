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

/**
 * The compounds of `selector` that a moved element has to match for the
 * selector's position test to be about that element: every compound from
 * the start through the last one that tests position or stands beside a
 * sibling combinator, each with its pseudo-classes and pseudo-elements
 * taken out (`.row:nth-child(even)` gives `.row`, `:first-child` gives
 * `*`). Taking a test out only widens what a compound matches, which errs
 * toward restyling. A compound with a position test or a sibling
 * combinator inside a pseudo-class's argument stands for any element
 * (`testsPositionInArgument`). A compound after the last positional one is a
 * descendant of the element whose position counts, and a move does not
 * change its own ancestors' places.
 *
 * Null when the moved element cannot be named this way: a position test
 * or a sibling combinator inside `:has()` makes the subject depend on the
 * position of something below it, so any element may be the one that
 * changes. An empty list when nothing in the selector depends on
 * position.
 *
 * @param {string} selector One complex selector, nesting resolved.
 * @returns {string[] | null}
 */
export function positionCompoundsOf(selector) {
  const text = selector.trim();
  /** @type {{ text: string, positional: boolean }[]} */
  const compounds = [];
  let start = 0;
  let depth = 0;
  /** @type {string | null} */
  let quote = null;
  let lastPositional = -1;
  // Whether the combinator before the compound now being read is `+`/`~`.
  let afterSibling = false;
  /** @param {number} end @param {boolean} beforeSibling */
  const close = (end, beforeSibling) => {
    const part = text.slice(start, end).trim();
    if (part) {
      const positional = afterSibling || beforeSibling || testsPosition(part);
      compounds.push({ text: part, positional });
      if (positional) {
        lastPositional = compounds.length - 1;
      }
    }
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
    if (c === "\\") {
      i += 1;
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === "(" || c === "[") {
      if (c === "(" && depth === 0 && pseudoBefore(text, i) === "has") {
        const end = closingParen(text, i);
        const argument = text.slice(i + 1, end);
        if (testsPosition(argument)) {
          return null;
        }
      }
      depth += 1;
    } else if (c === ")" || c === "]") {
      depth -= 1;
    } else if (
      depth === 0 &&
      (c === " " || c === "\n" || c === "\t" || c === ">" || c === "+" || c === "~")
    ) {
      // A run of whitespace and at most one of `>`, `+`, `~` is one
      // combinator.
      let j = i;
      let sibling = false;
      while (j < text.length && " \n\t>+~".includes(text[j])) {
        sibling ||= text[j] === "+" || text[j] === "~";
        j += 1;
      }
      close(i, sibling);
      afterSibling = sibling;
      start = j;
      i = j - 1;
    }
  }
  close(text.length, false);
  if (lastPositional === -1) {
    return [];
  }
  return compounds
    .slice(0, lastPositional + 1)
    .map((part) => (testsPositionInArgument(part.text) ? "*" : stripPseudo(part.text)));
}

/**
 * Whether a functional pseudo-class in `compound` tests position, or holds
 * a sibling combinator, inside its argument. The element whose place
 * counts is then some other element the argument names, an ancestor in
 * `.ts:is(.row:nth-child(even) *)`, so no part of the compound names the
 * moved one, and it stands for any element (`*`). The `An+B` that opens an
 * `:nth-*()` argument is no test of its own.
 *
 * @param {string} compound
 * @returns {boolean}
 */
function testsPositionInArgument(compound) {
  for (let i = 0; i < compound.length; i++) {
    if (compound[i] === "\\") {
      i += 1;
    } else if (compound[i] === "(") {
      const end = closingParen(compound, i);
      let argument = compound.slice(i + 1, end);
      if (pseudoBefore(compound, i).startsWith("nth-")) {
        const of = /\sof\s/i.exec(argument);
        argument = of ? argument.slice(of.index + of[0].length) : "";
      }
      if (testsPosition(argument)) {
        return true;
      }
      i = end;
    }
  }
  return false;
}

/**
 * Whether `text` depends on position anywhere, inside a functional
 * pseudo-class's argument too: a position pseudo-class, or a sibling
 * combinator, which at the top level of a compound can only sit inside
 * one (`:is(.a + .b)`). Attribute selectors' values and the `An+B` of an
 * `:nth-*()` are neither.
 *
 * @param {string} text
 * @returns {boolean}
 */
function testsPosition(text) {
  text = text.replace(/\[(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\]"'])*\]/g, "[]");
  for (const match of text.matchAll(/:(-?[_a-zA-Z][-_a-zA-Z0-9]*)/g)) {
    if (text[match.index - 1] !== ":" && POSITION_PSEUDO_CLASSES.has(match[1].toLowerCase())) {
      return true;
    }
  }
  // Only reached with no position pseudo-class, so no `An+B` is left.
  return /[+~]/.test(text);
}

/**
 * The index of the parenthesis that closes the one at `open`, or the end
 * of `text` when none does.
 *
 * @param {string} text
 * @param {number} open
 * @returns {number}
 */
function closingParen(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === "\\") {
      i += 1;
    } else if (c === "(") {
      depth += 1;
    } else if (c === ")") {
      depth -= 1;
      if (depth === 0) {
        return i;
      }
    }
  }
  return text.length;
}

/**
 * One compound with its pseudo-classes, their arguments, and its
 * pseudo-elements taken out, or `*` when nothing else is left.
 *
 * @param {string} compound
 * @returns {string}
 */
function stripPseudo(compound) {
  let out = "";
  let quote = null;
  let bracket = 0;
  for (let i = 0; i < compound.length; i++) {
    const c = compound[i];
    if (quote) {
      out += c;
      if (c === "\\") {
        out += compound[++i] ?? "";
      } else if (c === quote) {
        quote = null;
      }
      continue;
    }
    if (c === "\\") {
      out += c + (compound[++i] ?? "");
    } else if (bracket > 0) {
      if (c === '"' || c === "'") {
        quote = c;
      } else if (c === "]") {
        bracket -= 1;
      }
      out += c;
    } else if (c === "[") {
      bracket += 1;
      out += c;
    } else if (c === ":") {
      let j = i + 1;
      if (compound[j] === ":") {
        j += 1;
      }
      j += NAME.exec(compound.slice(j))?.[0].length ?? 0;
      if (compound[j] === "(") {
        j = closingParen(compound, j) + 1;
      }
      i = j - 1;
    } else {
      out += c;
    }
  }
  return out.trim() || "*";
}
