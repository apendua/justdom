import { PORTAL_ATTRIBUTE } from "../../elements/portal/portalRoot.js";
import { renderRule, renderSheet } from "./scenario.js";

/**
 * @import {Command, NodeSpec, Outside, Scenario} from './scenario.js';
 */

/**
 * The page a scenario describes, built in the document, and the writes a
 * scenario makes to it. Nothing here knows of the mirror: it is the page's
 * side of the test, and what it writes is all a real page would have
 * written.
 *
 * The page is laid out the same way for every scenario:
 *
 *     <html>
 *       <head> <style>…</style> … </head>
 *       <body>
 *         <div data-model="wrap">
 *           <div data-model="before"></div>
 *           <div data-xr-portal> …the scenario's content… </div>
 *         </div>
 *       </body>
 *     </html>
 *
 * so that a scenario has somewhere above the root to write to, and an
 * element before it for a sibling combinator to start from.
 *
 * @typedef {object} Page
 * @property {HTMLElement} root The panel's root.
 * @property {(command: Command) => void} apply Make one write.
 * @property {() => void} takeDown Leave the document as it was found.
 */

/** How many `<style>` elements a scenario may have in the head at once. */
const MAX_SHEETS = 4;

/**
 * The item of `list` that `at` names: its remainder, so that every number
 * names something while the list holds anything.
 *
 * @template T
 * @param {ArrayLike<T>} list
 * @param {number} at
 * @returns {T | undefined}
 */
export function pick(list, at) {
  return list.length === 0 ? undefined : list[at % list.length];
}

/**
 * @param {NodeSpec} spec
 * @returns {Node}
 */
export function buildNode(spec) {
  if ("text" in spec) {
    return document.createTextNode(spec.text);
  }
  if ("comment" in spec) {
    return document.createComment(spec.comment);
  }
  const element = document.createElement(spec.tag);
  for (const [name, value] of Object.entries(spec.attrs)) {
    element.setAttribute(name, value);
  }
  for (const child of spec.children) {
    element.appendChild(buildNode(child));
  }
  return element;
}

/**
 * Every node under `root`, in tree order, `root` itself left out.
 *
 * @param {Node} root
 * @returns {Node[]}
 */
export function nodesUnder(root) {
  /** @type {Node[]} */
  const nodes = [];
  /** @param {Node} node */
  const visit = (node) => {
    for (let child = node.firstChild; child; child = child.nextSibling) {
      nodes.push(child);
      visit(child);
    }
  };
  visit(root);
  return nodes;
}

/**
 * @param {Scenario} scenario
 * @returns {Page}
 */
export function buildPage(scenario) {
  const wrap = document.createElement("div");
  wrap.setAttribute("data-model", "wrap");
  const before = document.createElement("div");
  before.setAttribute("data-model", "before");
  const root = document.createElement("div");
  root.setAttribute(PORTAL_ATTRIBUTE, "");
  for (const [name, value] of Object.entries(scenario.root)) {
    root.setAttribute(name, value);
  }
  for (const spec of scenario.content) {
    root.appendChild(buildNode(spec));
  }
  wrap.append(before, root);

  /** @type {HTMLStyleElement[]} */
  const sheets = [];
  /** @param {string} text */
  const addSheet = (text) => {
    const style = document.createElement("style");
    style.textContent = text;
    document.head.appendChild(style);
    sheets.push(style);
  };
  for (const sheet of scenario.sheets) {
    addSheet(renderSheet(sheet));
  }
  document.body.appendChild(wrap);

  /** @type {Record<Outside, HTMLElement>} */
  const outside = { html: document.documentElement, body: document.body, wrap, before };
  /**
   * The attributes written to `<html>` and `<body>`, to take off again.
   *
   * @type {Map<HTMLElement, Set<string>>}
   */
  const written = new Map([
    [document.documentElement, new Set()],
    [document.body, new Set()],
  ]);

  const elements = () => [root, ...root.querySelectorAll("*")];
  const texts = () => nodesUnder(root).filter((node) => node.nodeType === Node.TEXT_NODE);

  /**
   * The child of `parent` a node goes in before, or null for the end.
   *
   * @param {Node} parent
   * @param {number} before
   * @returns {Node | null}
   */
  const place = (parent, before) =>
    parent.childNodes[before % (parent.childNodes.length + 1)] ?? null;

  /** @param {Command} command */
  const apply = (command) => {
    switch (command.do) {
      case "attribute": {
        const element = pick(elements(), command.at);
        if (command.value === null) {
          element?.removeAttribute(command.name);
        } else {
          element?.setAttribute(command.name, command.value);
        }
        break;
      }
      case "class": {
        pick(elements(), command.at)?.classList.toggle(command.name);
        break;
      }
      case "style": {
        const element = /** @type {HTMLElement | undefined} */ (pick(elements(), command.at));
        if (command.value === null) {
          element?.style.removeProperty(command.property);
        } else {
          element?.style.setProperty(command.property, command.value);
        }
        break;
      }
      case "insert": {
        const parent = pick(elements(), command.at);
        parent?.insertBefore(buildNode(command.node), place(parent, command.before));
        break;
      }
      case "remove": {
        const node = pick(nodesUnder(root), command.at);
        node?.parentNode?.removeChild(node);
        break;
      }
      case "move": {
        const node = pick(nodesUnder(root), command.at);
        const parent =
          command.to === null
            ? /** @type {Element | null} */ (node?.parentNode ?? null)
            : pick(elements(), command.to);
        // A node cannot go inside itself.
        if (!node || !parent || node.contains(parent)) {
          break;
        }
        const next = place(parent, command.before);
        parent.insertBefore(node, next === node ? node.nextSibling : next);
        break;
      }
      case "text": {
        const text = pick(texts(), command.at);
        if (text) {
          /** @type {Text} */ (text).data = command.data;
        }
        break;
      }
      case "content": {
        // Never the root's: the whole panel is one write away already.
        const element = pick(elements().slice(1), command.at);
        if (element) {
          element.textContent = command.text;
        }
        break;
      }
      case "sheet": {
        const style = pick(sheets, command.at);
        if (style) {
          style.textContent = renderSheet(command.rules);
        }
        break;
      }
      case "addSheet": {
        if (sheets.length < MAX_SHEETS) {
          addSheet(renderSheet(command.rules));
        }
        break;
      }
      case "removeSheet": {
        const style = pick(sheets, command.at);
        if (style) {
          sheets.splice(sheets.indexOf(style), 1);
          style.remove();
        }
        break;
      }
      case "outside": {
        const element = outside[command.where];
        written.get(element)?.add(command.name);
        if (command.value === null) {
          element.removeAttribute(command.name);
        } else {
          element.setAttribute(command.name, command.value);
        }
        break;
      }
      case "outsideClass": {
        const element = outside[command.where];
        written.get(element)?.add("class");
        element.classList.toggle(command.name);
        break;
      }
      case "insertRule": {
        const sheet = pick(sheets, command.at)?.sheet;
        try {
          sheet?.insertRule(renderRule(command.rule), sheet.cssRules.length);
        } catch {
          // A selector this engine does not read is a rule it does not have.
        }
        break;
      }
    }
  };

  return {
    root,
    apply,
    takeDown() {
      wrap.remove();
      for (const style of sheets) {
        style.remove();
      }
      for (const [element, names] of written) {
        for (const name of names) {
          element.removeAttribute(name);
        }
      }
    },
  };
}
