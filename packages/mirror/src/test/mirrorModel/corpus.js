/**
 * @import {Features} from './arbitraries.js';
 * @import {ElementSpec, NodeSpec, RuleSpec, Scenario} from './scenario.js';
 */

/**
 * Scenarios written by hand, each for one thing, with what is expected of
 * the mirror in it. A random run finds what nobody thought of; these say
 * what somebody did, and say it on every run, in jsdom and in a browser.
 *
 * Three kinds:
 *
 * - `FOLLOWED`: a write the mirror says it follows. No reader may be left
 *   behind, and the browser's answer must move, or the case shows nothing.
 * - `NOT_FOLLOWED`: a write the reference lists under "Not followed". A
 *   reader must be left behind. These show that the test sees what it is
 *   for; one that stops failing means the mirror follows more than it says,
 *   and its feature in `arbitraries.js` can go on for good.
 * - `FOUND`: a write inside the contract that the mirror gets wrong, found
 *   by this test. A reader is left behind today. One that stops failing was
 *   fixed: move it to `FOLLOWED` and turn its feature on for good.
 *
 * @typedef {object} Case
 * @property {string} name
 * @property {Scenario} scenario
 * @property {keyof Features} [feature] The feature of the generator this is
 *   the hand-written case of.
 * @property {boolean} [browserOnly] Whether only a browser can show it.
 *   jsdom resolves no `inherit` but for the few properties it inherits
 *   itself, does not take an element whose only child is a text node with
 *   no data for `:empty`, and neither inherits a custom property nor
 *   resolves a `var()`.
 */

/**
 * @param {string} tag
 * @param {Record<string, string>} [attrs]
 * @param {...NodeSpec} children
 * @returns {ElementSpec}
 */
const el = (tag, attrs = {}, ...children) => ({ tag, attrs, children });

/**
 * @param {string} selector
 * @param {...[string, string]} declarations
 * @returns {RuleSpec}
 */
const rule = (selector, ...declarations) => ({ selector, declarations });

const x = { text: "x" };
/** @type {[string, string]} */
const YELLOW = ["background-color", "rgb(250, 250, 0)"];
/** @type {[string, string]} */
const RED = ["color", "rgb(200, 0, 0)"];

/**
 * The elements of a page are numbered from the root, which is 0, in
 * document order; its nodes from the first under the root, which is 0.
 *
 * @type {Case[]}
 */
export const FOLLOWED = [
  {
    name: "a class restyles the element and what inherits from it",
    scenario: {
      sheets: [[rule(".a", RED, YELLOW)]],
      root: {},
      content: [el("div", {}, el("span", {}, x))],
      steps: [[{ do: "class", at: 1, name: "a" }], [{ do: "class", at: 1, name: "a" }]],
    },
  },
  {
    name: "a class reaches the siblings a rule carries it to",
    scenario: {
      sheets: [[rule(".a ~ p", YELLOW), rule(".a + span", RED)]],
      root: {},
      content: [el("div"), el("span", {}, x), el("p")],
      steps: [[{ do: "class", at: 1, name: "a" }], [{ do: "class", at: 1, name: "a" }]],
    },
  },
  {
    name: "an attribute an app made up is followed like any other",
    scenario: {
      sheets: [[rule('[data-state="on"] span', RED)]],
      root: {},
      content: [el("div", { "data-state": "off" }, el("span", {}, x))],
      steps: [[{ do: "attribute", at: 1, name: "data-state", value: "on" }]],
    },
  },
  {
    name: "an inline style, written and taken off",
    scenario: {
      sheets: [],
      root: {},
      content: [el("div", {}, x)],
      steps: [
        [{ do: "style", at: 1, property: "color", value: "rgb(200, 0, 0)" }],
        [{ do: "style", at: 1, property: "color", value: null }],
      ],
    },
  },
  {
    name: "a row put first moves every row's :nth-child",
    scenario: {
      sheets: [[rule(":nth-child(odd)", YELLOW)]],
      root: {},
      content: [el("div", {}, el("p"), el("p"), el("p"))],
      steps: [[{ do: "insert", at: 1, before: 0, node: el("p") }]],
    },
  },
  {
    name: "a row taken out of the middle moves the rows after it",
    scenario: {
      sheets: [[rule(":nth-child(2)", YELLOW), rule(":first-child", RED)]],
      root: {},
      content: [el("div", {}, el("p"), el("p"), el("p"))],
      steps: [[{ do: "remove", at: 2 }], [{ do: "remove", at: 1 }]],
    },
  },
  {
    name: "a row moved among its siblings",
    scenario: {
      sheets: [[rule(":nth-child(2)", YELLOW)]],
      root: {},
      content: [el("div", {}, el("p"), el("span"), el("p"))],
      steps: [[{ do: "move", at: 3, to: null, before: 0 }]],
    },
  },
  {
    name: "a list emptied and filled moves :empty, and what sits beside it",
    scenario: {
      sheets: [[rule(":empty", YELLOW), rule(":empty + p", RED)]],
      root: {},
      content: [el("div", {}, el("span")), el("p", {}, x)],
      steps: [[{ do: "remove", at: 1 }], [{ do: "insert", at: 1, before: 0, node: x }]],
    },
  },
  {
    name: "the last of a kind, with text between it and the arrival",
    scenario: {
      sheets: [[rule(":last-of-type", YELLOW)]],
      root: {},
      content: [el("div", {}, el("p"), x)],
      steps: [[{ do: "insert", at: 1, before: 2, node: el("p") }]],
    },
  },
  {
    name: "a stylesheet's text rewritten",
    scenario: {
      sheets: [[rule("div", YELLOW)]],
      root: {},
      content: [el("div", {}, x)],
      steps: [[{ do: "sheet", at: 0, rules: [rule("div", RED)] }]],
    },
  },
  {
    name: "a stylesheet arriving and leaving",
    scenario: {
      sheets: [],
      root: {},
      content: [el("div", {}, x)],
      steps: [
        [{ do: "addSheet", rules: [rule("div", YELLOW, RED)] }],
        [{ do: "removeSheet", at: 0 }],
      ],
    },
  },
  {
    name: "a rule under a media query",
    scenario: {
      sheets: [],
      root: {},
      content: [el("div", {}, x)],
      steps: [[{ do: "addSheet", rules: [{ ...rule("div", YELLOW), media: "screen" }] }]],
    },
  },
  {
    name: "a class above the panel that a rule tests",
    scenario: {
      sheets: [[rule(".a div", YELLOW, RED)]],
      root: {},
      content: [el("div", {}, x)],
      steps: [
        [{ do: "outsideClass", where: "html", name: "a" }],
        [{ do: "outsideClass", where: "html", name: "a" }],
        [{ do: "outsideClass", where: "wrap", name: "a" }],
      ],
    },
  },
  {
    name: "an inline style above the panel that the panel inherits",
    scenario: {
      sheets: [],
      root: {},
      content: [el("div", {}, x)],
      steps: [[{ do: "outside", where: "body", name: "style", value: "color: rgb(200, 0, 0);" }]],
    },
  },
  {
    name: "a custom property above the panel that a rule reads",
    browserOnly: true,
    scenario: {
      sheets: [[rule("div", ["position", "relative"], ["z-index", "var(--tone)"])]],
      root: {},
      content: [el("div", {}, x)],
      steps: [[{ do: "outside", where: "html", name: "style", value: "--tone: 2;" }]],
    },
  },
  {
    name: "the ray's hover, which the page's :hover rules answer",
    scenario: {
      sheets: [[rule("div:hover", YELLOW), rule(":hover > span", RED)]],
      root: {},
      content: [el("div", {}, el("span", {}, x))],
      steps: [
        [{ do: "attribute", at: 1, name: "data-xr-hover", value: "" }],
        [{ do: "attribute", at: 1, name: "data-xr-hover", value: null }],
      ],
    },
  },
  {
    name: "a tick, which reaches the label beside the box",
    scenario: {
      sheets: [[rule("[data-xr-checked] + span", RED)]],
      root: {},
      content: [el("div"), el("span", {}, x)],
      steps: [[{ do: "attribute", at: 1, name: "data-xr-checked", value: "" }]],
    },
  },
  {
    name: "opacity, as the product down to each box",
    scenario: {
      sheets: [[rule(".a", ["opacity", "0.5"])]],
      root: {},
      content: [el("div", {}, el("div", { class: "a" }, el("span", {}, x)))],
      steps: [[{ do: "class", at: 1, name: "a" }], [{ do: "class", at: 2, name: "a" }]],
    },
  },
  {
    name: "a transform above a box",
    scenario: {
      sheets: [[rule(".a", ["transform", "matrix(1, 0, 0, 1, 8, 0)"])]],
      root: {},
      content: [el("div", {}, el("span", {}, x))],
      steps: [[{ do: "class", at: 1, name: "a" }], [{ do: "class", at: 1, name: "a" }]],
    },
  },
  {
    name: "visibility, down to the text",
    scenario: {
      sheets: [[rule(".a", ["visibility", "hidden"])]],
      root: {},
      content: [el("div", {}, el("span", {}, x))],
      steps: [[{ do: "class", at: 1, name: "a" }], [{ do: "class", at: 0, name: "a" }]],
    },
  },
  {
    name: "a subtree arriving with rules already waiting for it",
    scenario: {
      sheets: [[rule(".a span", RED), rule("p + div", YELLOW)]],
      root: {},
      content: [el("p")],
      steps: [
        [{ do: "insert", at: 0, before: 1, node: el("div", { class: "a" }, el("span", {}, x)) }],
        [{ do: "class", at: 2, name: "a" }],
      ],
    },
  },
  {
    // The surviving child the change happened after is the text node, and
    // the element that was last is the one before it. Found by this test:
    // the text node was restyled, as nothing, and the `p` kept its style.
    name: ":last-child, on a row appended after a text node",
    scenario: {
      sheets: [[rule(":last-child", YELLOW)]],
      root: {},
      content: [el("div", {}, el("p"), x)],
      steps: [[{ do: "insert", at: 1, before: 2, node: el("span") }]],
    },
  },
  {
    name: ":only-child, on the row left when the one after a text node goes",
    scenario: {
      sheets: [[rule(":only-child", YELLOW)]],
      root: {},
      content: [el("div", {}, el("p"), x, el("span"))],
      steps: [[{ do: "remove", at: 3 }]],
    },
  },
  {
    // Found by this test, when a style's context was a sum of counters over
    // the node's ancestors: out from under the `div` the `p` lost the 1 the
    // `div` counted for, the `div`, left empty, restyled what sits beside it
    // through the root's `members`, which the `p` now read, 1 more, and the
    // style read under the `div` was kept. See `getStyleContext`.
    name: "an only child moved out to beside its parent",
    scenario: {
      sheets: [],
      root: {},
      content: [el("div", { style: "color: rgb(0, 0, 200);" }, el("p", {}, x))],
      steps: [[{ do: "move", at: 1, to: 0, before: 0 }]],
    },
  },
  {
    name: "a node moved from three levels down into an empty element",
    scenario: {
      sheets: [],
      root: {},
      content: [
        el("div", { style: "visibility: hidden;" }, el("div", {}, el("div", {}, el("p")))),
        el("div"),
      ],
      steps: [[{ do: "move", at: 3, to: 5, before: 0 }]],
    },
  },
  {
    // Stamps alone do not follow this one. The rewritten sheet, whose rule
    // is on no class and so restyles the panel, stamps the mirror's
    // `restyle`, which every chain reads: it is the latest on the node's
    // chain under either parent, and the move writes nothing later on the
    // new one, since no rule here lets a child list restyle a row.
    // The node is restyled because it arrived under a parent it did not
    // have (`arrivedUnder` in `mirror.js`), and for nothing else.
    name: "a node moved under another parent, with nothing else to restyle it",
    scenario: {
      sheets: [[]],
      root: {},
      content: [el("div"), el("div", { style: "color: rgb(200, 0, 0);" }, el("div"))],
      steps: [
        [{ do: "sheet", at: 0, rules: [rule("p", YELLOW)] }],
        [{ do: "move", at: 0, to: 2, before: 0 }],
      ],
    },
  },
];

/** @type {Case[]} */
export const NOT_FOLLOWED = [
  {
    name: ":has(), which lets a row restyle its list",
    feature: "has",
    scenario: {
      sheets: [[rule("div:has(.a)", YELLOW)]],
      root: {},
      content: [el("div", {}, el("span", {}, x))],
      steps: [[{ do: "class", at: 2, name: "a" }]],
    },
  },
  {
    name: ":nth-last-child, on a row appended",
    feature: "nthLast",
    scenario: {
      sheets: [[rule(":nth-last-child(2)", YELLOW)]],
      root: {},
      content: [el("div", {}, el("p"), el("p"))],
      steps: [[{ do: "insert", at: 1, before: 2, node: el("p") }]],
    },
  },
  {
    name: "a sibling combinator on the ray's hover",
    feature: "flagSiblings",
    scenario: {
      sheets: [[rule("[data-xr-hover] + span", YELLOW)]],
      root: {},
      content: [el("div"), el("span", {}, x)],
      steps: [[{ do: "attribute", at: 1, name: "data-xr-hover", value: "" }]],
    },
  },
  {
    name: ":empty moved by a text node's data",
    feature: "emptyText",
    browserOnly: true,
    scenario: {
      sheets: [[rule(":empty + p", YELLOW)]],
      root: {},
      content: [el("div", {}, x), el("p", {}, x)],
      steps: [[{ do: "text", at: 0, data: "" }]],
    },
  },
  {
    name: "an inline inherit under a row restyled alone",
    feature: "inlineInherit",
    browserOnly: true,
    scenario: {
      sheets: [[rule("p:nth-child(even)", YELLOW)]],
      root: {},
      content: [
        el(
          "div",
          {},
          el("p", {}, el("span", { style: "background-color: inherit;" }, x)),
          el("p", {}, el("span", { style: "background-color: inherit;" }, x)),
        ),
      ],
      steps: [[{ do: "insert", at: 1, before: 0, node: el("p") }]],
    },
  },
  {
    name: "a rule added through the CSSOM",
    feature: "cssom",
    scenario: {
      sheets: [[]],
      root: {},
      content: [el("div", {}, x)],
      steps: [[{ do: "insertRule", at: 0, rule: rule("div", YELLOW) }]],
    },
  },
  {
    name: "a class on the element before the panel",
    feature: "beside",
    scenario: {
      sheets: [[rule(".a ~ div", YELLOW)]],
      root: {},
      content: [x],
      steps: [[{ do: "outsideClass", where: "before", name: "a" }]],
    },
  },
  {
    name: "a custom property above the panel that nothing reads",
    feature: "unreadCustom",
    browserOnly: true,
    scenario: {
      sheets: [],
      root: {},
      content: [el("div", {}, x)],
      steps: [[{ do: "outside", where: "html", name: "style", value: "--tone: 2;" }]],
    },
  },
];

/**
 * None today. The two this test found at first, `:last-child` past a text
 * node and a node moved under another parent, are fixed and in `FOLLOWED`.
 *
 * @type {Case[]}
 */
export const FOUND = [];
