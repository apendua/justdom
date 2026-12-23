import * as fc from "fast-check";

/**
 * @import {Command, NodeSpec, Outside, RuleSpec, Scenario, SheetSpec} from './scenario.js';
 */

/**
 * Random scenarios for the mirror's model test: a small page, a few rules,
 * and the writes a page makes to itself.
 *
 * The vocabulary is small on purpose. Four classes, two ids and a handful
 * of attributes, on four tags, so that a rule drawn at random matches
 * something, and a write drawn at random flips a match.
 *
 * What is drawn by default stays inside what the mirror says it follows.
 * What it does not is a feature here, off unless asked for, so that a run
 * can be made with one on to see the test find it. There are two kinds.
 *
 * The first is what the reference says is not followed (the "Not followed"
 * lists of `site/api/three/panels.md` and `css.md`): agreed, and off for
 * good unless the contract changes.
 *
 * The second is what this test found the mirror to get wrong inside its
 * contract. Each is off only until it is fixed, has a scenario of its own in
 * `mirror.model.test.js` that fails the day it no longer goes wrong, and is
 * to be turned on for good then.
 *
 * @typedef {object} Features
 * @property {boolean} has Agreed. `:has()` in a selector.
 * @property {boolean} nthLast Agreed. `:nth-last-child()` and
 *   `:nth-last-of-type()`.
 * @property {boolean} flagSiblings Agreed. A sibling combinator after a
 *   compound that tests `data-xr-hover` or `data-xr-focus`, as
 *   `[data-xr-hover] ~ p`.
 * @property {boolean} emptyText Agreed. A text node with no data, which
 *   `:empty` does not count, so that writing a text node's data can move
 *   `:empty`.
 * @property {boolean} inlineInherit Agreed. An inline `style` that says
 *   `inherit` for paint that otherwise stays on its element.
 * @property {boolean} cssom Agreed. A rule added through the CSSOM.
 * @property {boolean} beside Agreed. A write to the element before the
 *   root, which a rule can carry to the root with `~`.
 * @property {boolean} unreadCustom Agreed. A custom property written inline
 *   above the root that no rule and no inline `var()` names: a page writes
 *   those for its scripts, and the panel is not restyled for one
 *   (`ancestorAttributes.js`). The readers read the property itself, so
 *   they see it.
 * @property {boolean} lastChild Found. `:last-child` and `:only-child`. A
 *   child list changed after a text node or a comment restyles that node,
 *   and not the element before it, which is the one whose `:last-child`
 *   moved (`#restyleAround`, "Backward").
 * @property {boolean} reparent Found. A node moved under another parent. A
 *   style's context is a sum of counters over the node's ancestors
 *   (`getStyleContext`), and a move can lose in ancestors what the flush
 *   added in bumps, so that the sum comes out as it was and the style read
 *   where the node used to be is kept. Off, a node moves only among the
 *   children of the parent it has.
 */

/** What the mirror says it follows, and does. @type {Features} */
export const FOLLOWED = {
  has: false,
  nthLast: false,
  flagSiblings: false,
  emptyText: false,
  inlineInherit: false,
  cssom: false,
  beside: false,
  unreadCustom: false,
  lastChild: false,
  reparent: false,
};

const TAGS = ["div", "span", "p", "li"];

/** A tag for an element: a `div` more often than not, so that rules meet. */
const tag = fc.oneof(
  { weight: 3, arbitrary: fc.constant("div") },
  { weight: 2, arbitrary: fc.constantFrom(...TAGS) },
);
const CLASSES = ["a", "b", "c", "t"];
const IDS = ["x", "y"];

/**
 * What a rule or an inline style may declare. Each value is one a browser
 * hands back as written or resolves without laying anything out
 * (`STYLE_PROPERTIES` in `probes.js`, which holds every name here).
 *
 * @type {Record<string, string[]>}
 */
export const DECLARATIONS = {
  // Paint that stays on its element.
  "background-color": ["rgb(250, 250, 0)", "rgb(0, 250, 250)"],
  "border-top-color": ["rgb(9, 9, 9)", "rgb(99, 99, 99)"],
  opacity: ["0.5", "0.25", "1"],
  // Paint a child inherits.
  color: ["rgb(200, 0, 0)", "rgb(0, 0, 200)"],
  visibility: ["hidden", "visible", "collapse"],
  // A transform.
  transform: ["matrix(1, 0, 0, 1, 8, 0)", "matrix(2, 0, 0, 2, 0, 0)", "none"],
  // Layout, inherited or not.
  display: ["block", "inline", "inline-block", "flex", "none"],
  position: ["relative", "absolute", "static"],
  "border-top-style": ["solid", "none"],
  "border-top-width": ["2px", "6px"],
  "font-weight": ["700", "400"],
  "font-size": ["20px", "1.5em"],
  "text-transform": ["uppercase", "none"],
  "white-space": ["nowrap", "normal"],
  direction: ["rtl", "ltr"],
  // A custom property, and something that reads it.
  "--tone": ["1", "2"],
  "z-index": ["var(--tone)", "auto"],
};

/** `DECLARATIONS` less the custom property, for an inline style above the root. */
const RULE_READ = Object.fromEntries(
  Object.entries(DECLARATIONS).filter(([property]) => !property.startsWith("--")),
);

/** The paint that stays on its element, which a rule may say `inherit` for. */
const OWN_PAINT = ["background-color", "border-top-color", "opacity"];

/** What a `::before` rule may declare (`PSEUDO_PROPERTIES` in `probes.js`). */
export const PSEUDO_DECLARATIONS = {
  content: ['"x"', '"yy"', "none"],
  display: ["block", "inline"],
  color: ["rgb(200, 0, 0)", "rgb(0, 0, 200)"],
  "background-color": ["rgb(250, 250, 0)", "rgb(0, 250, 250)"],
};

/**
 * One `property: value` out of a pool.
 *
 * @param {Record<string, string[]>} pool
 * @param {boolean} inherit Whether own paint may say `inherit`.
 * @returns {fc.Arbitrary<[string, string]>}
 */
function declaration(pool, inherit) {
  return fc
    .constantFrom(...Object.keys(pool))
    .chain((property) =>
      fc
        .constantFrom(
          ...pool[property],
          ...(inherit && OWN_PAINT.includes(property) ? ["inherit"] : []),
        )
        .map((value) => /** @type {[string, string]} */ ([property, value])),
    );
}

/**
 * A piece of a selector, and whether it tests one of the flags a sibling
 * combinator may not follow.
 *
 * @typedef {object} Piece
 * @property {string} text
 * @property {boolean} flag
 */

/**
 * @param {string[]} texts
 * @param {boolean} [flag]
 * @returns {fc.Arbitrary<Piece>}
 */
function pieces(texts, flag = false) {
  return fc.constantFrom(...texts).map((text) => ({ text, flag }));
}

/**
 * One simple selector other than a tag.
 *
 * @param {Features} features
 * @returns {fc.Arbitrary<Piece>}
 */
function simple(features) {
  const plain = fc.oneof(
    { weight: 6, arbitrary: pieces(CLASSES.map((name) => `.${name}`)) },
    { weight: 1, arbitrary: pieces(IDS.map((name) => `#${name}`)) },
    {
      weight: 3,
      arbitrary: pieces([
        "[data-state]",
        '[data-state="on"]',
        "[hidden]",
        "[title]",
        "[data-xr-checked]",
      ]),
    },
    {
      weight: 2,
      arbitrary: pieces(["[data-xr-hover]", ":hover", "[data-xr-focus]", ":focus"], true),
    },
    {
      weight: 5,
      arbitrary: pieces([
        ":first-child",
        ":nth-child(odd)",
        ":nth-child(even)",
        ":nth-child(2)",
        ":nth-child(3n+1)",
        ":nth-child(2 of .a)",
        ":first-of-type",
        ":last-of-type",
        ":only-of-type",
        ":nth-of-type(2)",
        ":empty",
      ]),
    },
    ...(features.lastChild
      ? [{ weight: 2, arbitrary: pieces([":last-child", ":only-child"]) }]
      : []),
    ...(features.nthLast
      ? [
          {
            weight: 3,
            arbitrary: pieces([
              ":nth-last-child(2)",
              ":nth-last-child(odd)",
              ":nth-last-of-type(2)",
            ]),
          },
        ]
      : []),
    ...(features.has
      ? [
          {
            weight: 3,
            arbitrary: pieces([":has(.a)", ":has(> .b)", ":has(+ .c)", ":has([hidden])"]),
          },
        ]
      : []),
  );
  return fc.oneof(
    { weight: 8, arbitrary: plain },
    { weight: 1, arbitrary: plain.map(({ text, flag }) => ({ text: `:not(${text})`, flag })) },
    {
      weight: 1,
      arbitrary: fc.tuple(plain, plain).map(([one, other]) => ({
        text: `:is(${one.text}, ${other.text})`,
        flag: one.flag || other.flag,
      })),
    },
  );
}

/**
 * A compound selector: a tag or not, then up to two simple selectors.
 *
 * @param {Features} features
 * @returns {fc.Arbitrary<Piece>}
 */
function compound(features) {
  // Mostly one simple selector and no tag: the more a compound asks, the
  // fewer elements of a small page answer it.
  return fc
    .tuple(
      fc.oneof(
        { weight: 3, arbitrary: fc.constant(null) },
        { weight: 1, arbitrary: fc.constantFrom(...TAGS) },
      ),
      fc.oneof(
        { weight: 1, arbitrary: fc.constant([]) },
        { weight: 6, arbitrary: fc.tuple(simple(features)) },
        { weight: 2, arbitrary: fc.tuple(simple(features), simple(features)) },
      ),
    )
    .map(([name, simples]) => ({
      text: `${name ?? (simples.length === 0 ? "*" : "")}${simples.map(({ text }) => text).join("")}`,
      flag: simples.some(({ flag }) => flag),
    }));
}

/**
 * A complex selector: up to three compounds and the combinators between
 * them, the last maybe with a `::before`.
 *
 * @param {Features} features
 * @returns {fc.Arbitrary<{ selector: string, pseudo: boolean }>}
 */
function complex(features) {
  return fc
    .tuple(
      fc.array(fc.tuple(compound(features), fc.constantFrom(" ", " > ", " + ", " ~ ")), {
        minLength: 1,
        maxLength: 3,
        size: "xsmall",
      }),
      fc.nat(9),
    )
    .map(([parts, pseudo]) => {
      let selector = "";
      parts.forEach(([piece, combinator], index) => {
        selector += piece.text;
        if (index < parts.length - 1) {
          // A sibling of a hovered element keeps the style it had, by
          // contract (`SELF_SCOPED_ATTRIBUTES`), so a flag is followed by a
          // descendant combinator unless the feature is on.
          const sibling = combinator === " + " || combinator === " ~ ";
          selector += piece.flag && sibling && !features.flagSiblings ? " " : combinator;
        }
      });
      return pseudo === 0
        ? { selector: `${selector}::before`, pseudo: true }
        : { selector, pseudo: false };
    });
}

/**
 * @param {Features} features
 * @returns {fc.Arbitrary<RuleSpec>}
 */
function rule(features) {
  return fc
    .tuple(
      fc.array(complex(features), { minLength: 1, maxLength: 2 }),
      fc.array(declaration(DECLARATIONS, true), { minLength: 1, maxLength: 2 }),
      fc.array(declaration(PSEUDO_DECLARATIONS, false), { minLength: 1, maxLength: 2 }),
      fc.oneof(
        { weight: 9, arbitrary: fc.constant(undefined) },
        { weight: 1, arbitrary: fc.constantFrom("screen", "print", "(min-width: 1px)") },
      ),
    )
    .map(([selectors, declarations, pseudoDeclarations, media]) => {
      const pseudo = selectors.every((selector) => selector.pseudo);
      return {
        // A list is all of one kind, so that its declarations suit it.
        selector: selectors
          .filter((selector) => selector.pseudo === pseudo)
          .map(({ selector }) => selector)
          .join(", "),
        declarations: pseudo ? pseudoDeclarations : declarations,
        ...(media ? { media } : {}),
      };
    });
}

/**
 * @param {Features} features
 * @returns {fc.Arbitrary<SheetSpec>}
 */
function sheet(features) {
  return fc.array(rule(features), { minLength: 0, maxLength: 4 });
}

/**
 * An inline style's value: one declaration, as the text of a `style`
 * attribute.
 *
 * @param {Features} features
 * @param {Record<string, string[]>} [pool]
 * @returns {fc.Arbitrary<string>}
 */
function inlineStyle(features, pool = DECLARATIONS) {
  return declaration(pool, features.inlineInherit).map(
    ([property, value]) => `${property}: ${value};`,
  );
}

/**
 * An attribute and a value for it, as an element of the panel may carry.
 *
 * @param {Features} features
 * @returns {fc.Arbitrary<[name: string, value: string]>}
 */
function attribute(features) {
  /**
   * @param {string} name
   * @param {fc.Arbitrary<string>} value
   * @returns {fc.Arbitrary<[string, string]>}
   */
  const named = (name, value) => value.map((text) => [name, text]);
  return fc.oneof(
    {
      weight: 8,
      arbitrary: named(
        "class",
        fc.subarray(CLASSES, { minLength: 1 }).map((names) => names.join(" ")),
      ),
    },
    { weight: 2, arbitrary: named("id", fc.constantFrom(...IDS)) },
    { weight: 3, arbitrary: named("data-state", fc.constantFrom("on", "off")) },
    { weight: 1, arbitrary: named("hidden", fc.constant("")) },
    { weight: 1, arbitrary: named("title", fc.constantFrom("one", "two")) },
    { weight: 1, arbitrary: named("dir", fc.constantFrom("rtl", "ltr")) },
    { weight: 2, arbitrary: named("data-xr-hover", fc.constant("")) },
    { weight: 1, arbitrary: named("data-xr-focus", fc.constant("")) },
    { weight: 1, arbitrary: named("data-xr-checked", fc.constant("")) },
    { weight: 3, arbitrary: named("style", inlineStyle(features)) },
  );
}

/**
 * @param {Features} features
 * @returns {fc.Arbitrary<Record<string, string>>}
 */
function attributes(features) {
  return fc
    .array(attribute(features), { minLength: 0, maxLength: 3 })
    .map((pairs) => Object.fromEntries(pairs));
}

/**
 * @param {Features} features
 * @returns {fc.Arbitrary<string>}
 */
function textData(features) {
  return fc.constantFrom("x", "yy", " ", ...(features.emptyText ? [""] : []));
}

/**
 * A node to put in the panel: an element with what is under it, a text
 * node, or now and then a comment.
 *
 * @param {Features} features
 * @returns {fc.Arbitrary<NodeSpec>}
 */
function node(features) {
  return fc.letrec((tie) => ({
    node: fc.oneof(
      { depthSize: "small", withCrossShrink: true },
      { weight: 3, arbitrary: textData(features).map((text) => ({ text })) },
      { weight: 1, arbitrary: fc.constant({ comment: "" }) },
      { weight: 6, arbitrary: tie("element") },
    ),
    element: fc.record({
      tag,
      attrs: attributes(features),
      children: fc.array(/** @type {fc.Arbitrary<NodeSpec>} */ (tie("node")), { maxLength: 4 }),
    }),
  })).node;
}

/**
 * One write.
 *
 * @param {Features} features
 * @returns {fc.Arbitrary<Command>}
 */
function command(features) {
  const at = fc.nat(63);
  /** @type {fc.Arbitrary<Outside>} */
  const where = fc.constantFrom(
    .../** @type {Outside[]} */ (["html", "body", "wrap", ...(features.beside ? ["before"] : [])]),
  );
  return fc.oneof(
    {
      weight: 6,
      arbitrary: fc.tuple(at, attribute(features), fc.boolean()).map(
        ([target, [name, value], off]) =>
          /** @type {Command} */ ({
            do: "attribute",
            at: target,
            name,
            value: off ? null : value,
          }),
      ),
    },
    {
      weight: 6,
      arbitrary: fc.record({
        do: fc.constant(/** @type {const} */ ("class")),
        at,
        name: fc.constantFrom(...CLASSES),
      }),
    },
    {
      weight: 4,
      arbitrary: fc.tuple(at, declaration(DECLARATIONS, features.inlineInherit), fc.boolean()).map(
        ([target, [property, value], off]) =>
          /** @type {Command} */ ({
            do: "style",
            at: target,
            property,
            value: off ? null : value,
          }),
      ),
    },
    {
      weight: 5,
      arbitrary: fc.record({
        do: fc.constant(/** @type {const} */ ("insert")),
        at,
        before: at,
        node: node(features),
      }),
    },
    { weight: 4, arbitrary: fc.record({ do: fc.constant(/** @type {const} */ ("remove")), at }) },
    {
      weight: 4,
      arbitrary: fc.record({
        do: fc.constant(/** @type {const} */ ("move")),
        at,
        to: features.reparent ? fc.option(at, { nil: null }) : fc.constant(null),
        before: at,
      }),
    },
    {
      weight: 2,
      arbitrary: fc.record({
        do: fc.constant(/** @type {const} */ ("text")),
        at,
        data: textData(features),
      }),
    },
    {
      weight: 1,
      arbitrary: fc.record({
        do: fc.constant(/** @type {const} */ ("content")),
        at,
        text: textData(features),
      }),
    },
    {
      weight: 3,
      arbitrary: fc.record({
        do: fc.constant(/** @type {const} */ ("sheet")),
        at,
        rules: sheet(features),
      }),
    },
    {
      weight: 1,
      arbitrary: fc.record({
        do: fc.constant(/** @type {const} */ ("addSheet")),
        rules: sheet(features),
      }),
    },
    {
      weight: 1,
      arbitrary: fc.record({ do: fc.constant(/** @type {const} */ ("removeSheet")), at }),
    },
    {
      weight: 2,
      arbitrary: fc
        .tuple(
          where,
          fc.oneof(
            fc.constantFrom(
              /** @type {[string, string]} */ (["data-state", "on"]),
              /** @type {[string, string]} */ (["id", "x"]),
              /** @type {[string, string]} */ (["dir", "rtl"]),
            ),
            inlineStyle(FOLLOWED, features.unreadCustom ? DECLARATIONS : RULE_READ).map(
              (text) => /** @type {[string, string]} */ (["style", text]),
            ),
          ),
          fc.boolean(),
        )
        .map(
          ([place, [name, value], off]) =>
            /** @type {Command} */ ({
              do: "outside",
              where: place,
              name,
              value: off ? null : value,
            }),
        ),
    },
    {
      weight: 2,
      arbitrary: fc.record({
        do: fc.constant(/** @type {const} */ ("outsideClass")),
        where,
        name: fc.constantFrom(...CLASSES),
      }),
    },
    ...(features.cssom
      ? [
          {
            weight: 3,
            arbitrary: fc.record({
              do: fc.constant(/** @type {const} */ ("insertRule")),
              at,
              rule: rule(features),
            }),
          },
        ]
      : []),
  );
}

/**
 * Scenarios: a page of up to four top-level nodes, up to three sheets, and
 * up to twelve steps of one to three writes each.
 *
 * @param {Partial<Features>} [features] The things the mirror says it does
 *   not follow that a scenario may hold all the same; none by default.
 * @returns {fc.Arbitrary<Scenario>}
 */
export function scenarios(features = {}) {
  const on = { ...FOLLOWED, ...features };
  return fc.record({
    sheets: fc.array(sheet(on), { minLength: 0, maxLength: 3 }),
    root: attributes(on),
    content: fc.array(node(on), { minLength: 1, maxLength: 4 }),
    steps: fc.array(fc.array(command(on), { minLength: 1, maxLength: 3 }), {
      minLength: 1,
      maxLength: 12,
    }),
  });
}
