import { FACETS } from "./probes.js";

/**
 * What the model test needs done to jsdom before jsdom can stand in for a
 * browser: two things it keeps past the change that outdates them, which a
 * browser does not. With either left alone, the test reports the mirror for
 * what jsdom kept.
 */

/**
 * The reads jsdom can answer: all but a pseudo-element's, whose computed
 * style it does not implement.
 */
export const JSDOM_FACETS = Object.keys(FACETS).filter((name) => name !== "before");

/**
 * The selectors of every rule in the document, as one string: what a
 * rewrite of a rule through the CSSOM changes.
 *
 * @returns {string}
 */
function selectors() {
  let text = "";
  for (const sheet of document.styleSheets) {
    for (const rule of sheet.cssRules) {
      text += `${/** @type {CSSStyleRule} */ (rule).selectorText ?? rule.cssText}\n`;
    }
  }
  return text;
}

/**
 * Have jsdom answer by the page as it is. Two things are put right, for as
 * long as the function this returns has not been called.
 *
 * **Positions among siblings.** jsdom's selector engine (nwsapi) keeps the
 * position of each child it has counted for `:nth-child()`, `:nth-of-type()`
 * and their kin, and goes on answering from them after children come and
 * go: `matches(":nth-child(2)")` holds for a second child whose elder
 * sibling has left. It empties them only at the end of a `select` whose
 * selector names both kinds of position. A document has two engines, one
 * behind `matches` and `querySelector`, and one that only `getComputedStyle`
 * asks and nothing ever empties. So every way in, `matches`, `closest`,
 * `querySelector`, `querySelectorAll` and `getComputedStyle`, first makes
 * that `select` on both, of an element with nothing in it, which costs a
 * few microseconds.
 *
 * **Rules rewritten in place.** jsdom keeps the styles it has worked out
 * until the DOM next changes, and a rule rewritten through the CSSOM is no
 * DOM change. The watcher of the document's styles makes such a rewrite of
 * every sheet it reads, giving the page's `:hover` rules the portal's
 * attributes to answer, and tells its panels afterwards; a reader that ran
 * again then was handed the style from before the rewrite. So a
 * `getComputedStyle` that finds the rules' selectors changed since the one
 * before it first writes an attribute on an element of its own, which is a
 * DOM change to jsdom.
 *
 * Both use one element put in the body for the purpose. No observer of the
 * mirror's is told of a write to it: it is not in a panel, not in the head,
 * and not above a root.
 *
 * The second engine is not to be had but from jsdom's own object for the
 * document, so this reaches for it, and throws if a later jsdom keeps it
 * elsewhere. The model test checks that both are put right, so a jsdom that
 * needs something else fails there, by name, and not as a mismatch.
 *
 * @returns {() => void} Puts jsdom back as it was.
 */
export function keepJsdomCurrent() {
  const scratch = document.createElement("div");
  scratch.setAttribute("data-model", "scratch");
  document.body.appendChild(scratch);

  /** @type {any} */
  const internal = Object.getOwnPropertySymbols(document)
    .map((symbol) => /** @type {any} */ (document)[symbol])
    .find((value) => value && typeof value === "object" && "_ownerDocument" in value);
  if (!internal) {
    throw new Error("keepJsdomCurrent: this jsdom keeps its document's selector engines elsewhere");
  }
  const POSITIONS = ":nth-child(1), :nth-of-type(1)";
  const recount = () => {
    // Either engine is made when first asked, and has nothing kept before.
    internal._nwsapi?.select(POSITIONS, scratch);
    internal._nwsapiDontThrow?.select(POSITIONS, scratch);
  };

  /** @type {(() => void)[]} */
  const restores = [];
  /**
   * @param {any} holder
   * @param {string} name
   * @param {() => void} first
   */
  const precede = (holder, name, first) => {
    const original = holder[name];
    /** @this {unknown} */
    holder[name] = function (/** @type {unknown[]} */ ...args) {
      first();
      return original.apply(this, args);
    };
    restores.push(() => {
      holder[name] = original;
    });
  };

  for (const name of ["matches", "closest", "querySelector", "querySelectorAll"]) {
    precede(window.Element.prototype, name, recount);
  }
  for (const name of ["querySelector", "querySelectorAll"]) {
    precede(window.Document.prototype, name, recount);
    precede(window.DocumentFragment.prototype, name, recount);
  }

  let read = selectors();
  precede(window, "getComputedStyle", () => {
    recount();
    const now = selectors();
    if (now !== read) {
      read = now;
      scratch.toggleAttribute("data-read");
    }
  });

  return () => {
    for (const restore of restores.reverse()) {
      restore();
    }
    scratch.remove();
  };
}
