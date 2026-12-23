/**
 * What one case of the mirror's model test is made of, as plain data: a
 * page to build and the writes to make to it, step by step. A scenario is
 * JSON, so the case a failure shrinks to can be printed, kept in a file and
 * run again as it is, under jsdom or in a browser.
 *
 * A write names its target by a number and not by a path: the number picks
 * among the nodes of that kind the page holds when the write is made, by its
 * remainder (`pick` in `page.js`). So a scenario stays valid whichever of its
 * earlier writes the shrinker takes out.
 */

/**
 * @typedef {object} ElementSpec
 * @property {string} tag
 * @property {Record<string, string>} attrs
 * @property {NodeSpec[]} children
 */

/**
 * @typedef {object} TextSpec
 * @property {string} text
 */

/**
 * A comment, which is what a framework leaves as an anchor and what
 * `:empty` does not count.
 *
 * @typedef {object} CommentSpec
 * @property {string} comment
 */

/** @typedef {ElementSpec | TextSpec | CommentSpec} NodeSpec */

/**
 * @typedef {object} RuleSpec
 * @property {string} selector
 * @property {[property: string, value: string][]} declarations
 * @property {string} [media] The condition of an `@media` around the rule.
 */

/** @typedef {RuleSpec[]} SheetSpec */

/**
 * The places above and beside a panel's root that a scenario writes to: the
 * document's root element, its body, the wrapper the root sits in, and the
 * element before the root in that wrapper.
 *
 * @typedef {"html" | "body" | "wrap" | "before"} Outside
 */

/**
 * One write to the page.
 *
 * - `attribute`: set an attribute of an element of the panel, the root
 *   included, or take it off (`value: null`).
 * - `class`: toggle one class of an element of the panel.
 * - `style`: set one property of an element's inline style, or take it out.
 * - `insert`: build a node and put it among an element's children.
 * - `remove`: take a node out of the panel.
 * - `move`: put a node of the panel somewhere else in it: under the element
 *   `to` picks, or with no `to`, somewhere else in the parent it has.
 * - `text`: write a text node's data.
 * - `content`: write an element's `textContent`.
 * - `sheet`: rewrite the text of a `<style>` in the head.
 * - `addSheet`, `removeSheet`: put a `<style>` in the head, or take one out.
 * - `outside`: set or take off an attribute above or beside the root.
 * - `outsideClass`: toggle a class there.
 * - `insertRule`: add a rule to a sheet through the CSSOM.
 *
 * @typedef {(
 *   | { do: "attribute", at: number, name: string, value: string | null }
 *   | { do: "class", at: number, name: string }
 *   | { do: "style", at: number, property: string, value: string | null }
 *   | { do: "insert", at: number, before: number, node: NodeSpec }
 *   | { do: "remove", at: number }
 *   | { do: "move", at: number, to: number | null, before: number }
 *   | { do: "text", at: number, data: string }
 *   | { do: "content", at: number, text: string }
 *   | { do: "sheet", at: number, rules: SheetSpec }
 *   | { do: "addSheet", rules: SheetSpec }
 *   | { do: "removeSheet", at: number }
 *   | { do: "outside", where: Outside, name: string, value: string | null }
 *   | { do: "outsideClass", where: Outside, name: string }
 *   | { do: "insertRule", at: number, rule: RuleSpec }
 * )} Command
 */

/**
 * @typedef {object} Scenario
 * @property {SheetSpec[]} sheets The `<style>` elements the head starts with.
 * @property {Record<string, string>} root The attributes of the panel's root.
 * @property {NodeSpec[]} content The root's children.
 * @property {Command[][]} steps The writes, in steps: the writes of one step
 *   are made one after another in one task, as an event handler makes them,
 *   and the page is checked once what follows them has settled.
 */

/**
 * @param {RuleSpec} rule
 * @returns {string}
 */
export function renderRule({ selector, declarations, media }) {
  const body = declarations.map(([property, value]) => `${property}: ${value};`).join(" ");
  const rule = `${selector} { ${body} }`;
  return media ? `@media ${media} { ${rule} }` : rule;
}

/**
 * @param {SheetSpec} rules
 * @returns {string}
 */
export function renderSheet(rules) {
  return rules.map(renderRule).join("\n");
}

/**
 * A node spec as the markup it builds, for a report a person reads.
 *
 * @param {NodeSpec} spec
 * @returns {string}
 */
export function renderNode(spec) {
  if ("text" in spec) {
    return JSON.stringify(spec.text);
  }
  if ("comment" in spec) {
    return `<!--${spec.comment}-->`;
  }
  const attrs = Object.entries(spec.attrs)
    .map(([name, value]) => (value === "" ? ` ${name}` : ` ${name}=${JSON.stringify(value)}`))
    .join("");
  return `<${spec.tag}${attrs}>${spec.children.map(renderNode).join("")}</${spec.tag}>`;
}

/**
 * A scenario as a page and a list of writes, for a report a person reads.
 *
 * @param {Scenario} scenario
 * @returns {string}
 */
export function renderScenario(scenario) {
  const lines = [];
  scenario.sheets.forEach((sheet, index) => {
    lines.push(`<style> #${index}`);
    for (const rule of sheet) {
      lines.push(`  ${renderRule(rule)}`);
    }
  });
  lines.push(
    renderNode({
      tag: "div",
      attrs: { "data-xr-portal": "", ...scenario.root },
      children: scenario.content,
    }),
  );
  scenario.steps.forEach((step, index) => {
    lines.push(`step ${index + 1}`);
    for (const command of step) {
      lines.push(`  ${JSON.stringify(command)}`);
    }
  });
  return lines.join("\n");
}
