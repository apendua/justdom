import { renderText } from "./text.js";
import { Derived, just, map, onCleanup, Stream, toObservable } from "justdom-signal";

/**
 * @import { Source, Subscribable } from "justdom-signal";
 */

const STYLE_KEY_ATTRIBUTE = "data-style-key";

/**
 * An identity token, compared with `===` by `stylesheet` below. It is never
 * subscribed, so its subscribe function has nothing to do — what matters is
 * that there is exactly one of it.
 *
 * @type {Source<string>}
 */
export const CLASS_NAME = new Stream(() => {});

/**
 * The `<style>` element in the document's head that carries `key`, or null
 * when there is none yet. Read from the document rather than from a cache
 * here, so that each document keeps its own (a server renders every request
 * into a document of its own), and so that a server rendered sheet is found
 * again while hydrating.
 *
 * @param {string} key
 * @returns {HTMLStyleElement | null}
 */
function styleElementOf(key) {
  return document.head.querySelector(`style[${STYLE_KEY_ATTRIBUTE}="${key}"]`);
}

/**
 * The `<style>` element carrying `key`, added to the document's head the
 * first time it is asked for and kept there from then on.
 *
 * It is never taken out, not even when nothing wears the class any more. A
 * panel that mirrors the page (`justdom-three`) restyles and re-measures as
 * a whole for every `<style>` added to or removed from the head that its
 * classes reach, so a sheet that came and went with its last wearer cost a
 * panel that swapped one state's class for another's a full restyle on
 * every swap, for rules that never changed. Kept, a sheet costs that once,
 * when it first arrives. There is one element per call site at most, so
 * what the head keeps is bounded by the source.
 *
 * @param {string} key
 * @returns {HTMLStyleElement}
 */
function keptStyleElement(key) {
  let element = styleElementOf(key);
  if (!element) {
    element = document.createElement("style");
    element.setAttribute(STYLE_KEY_ATTRIBUTE, key);
    document.head.appendChild(element);
  }
  return element;
}

/**
 * Writes `css` into the kept `<style>` for `key` for as long as it is
 * subscribed, following every value `css` emits. A value equal to the text
 * the element already holds is not written: a mirror watching the head
 * hears a rewrite of the same text as a change. That is what a sheet's next
 * wearer, after a time with none, writes first, and what a hydrating client
 * writes over the server's sheet.
 *
 * Unsubscribed, it stops following `css` and leaves the element as it is
 * (see `keptStyleElement`).
 *
 * @param {Subscribable<string>} css - An observable of the sheet's text.
 * @param {string} key - The generated name this stylesheet defines.
 * @returns {Source<never>}
 */
function styleElement(css, key) {
  return new Stream((subscriber) => {
    const element = keptStyleElement(key);
    subscriber.add(
      css.subscribe({
        next: (text) => {
          if (element.textContent !== text) {
            element.textContent = text;
          }
        },
      }),
    );
  });
}

/**
 * FNV-1a, enough to spread call sites across distinct names. This is not a
 * security boundary, so a 32 bit hash is fine.
 *
 * @param {string} value
 * @returns {string}
 */
function hash(value) {
  let result = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    result ^= value.charCodeAt(i);
    result = Math.imul(result, 0x01000193);
  }
  return (result >>> 0).toString(36);
}

/**
 * Joins the static chunks of a template before hashing them. It has to be
 * something that cannot occur in source text, so that `["a ", "b"]` and
 * `["a", " b"]` do not hash alike. Written as an escape on purpose: a literal
 * NUL in the file would make every tool treat this module as binary.
 */
const SEPARATOR = "\u0000";

/** @type {WeakMap<TemplateStringsArray, string>} */
const namesByCallSite = new WeakMap();

/** @type {Map<string, number>} */
const collisions = new Map();

/**
 * Derives a stable name from the *static* parts of a template literal.
 *
 * Only `strings` takes part in the hash — never the interpolated values. A
 * template like
 *
 * ```js
 * className`color: ${someSignal};`
 * ```
 *
 * keeps one name for its whole lifetime while the `<style>` content is
 * rewritten on every emission, which is what lets an element hold a single
 * class attribute across dynamic style updates.
 *
 * A template literal's `strings` object is interned per call site, so the same
 * call site always resolves to the same name within a process, and to the same
 * name in another process running the same source. That is what makes the name
 * usable across a server render and a client hydration.
 *
 * It also means one rule per call site, shared by every call made from it: a
 * call site reached once per instance, each with values of its own, writes
 * them all into the one `<style>`, and every instance shows whichever wrote
 * last. Values that differ per instance belong in a `style` attribute.
 *
 * @param {string} prefix
 * @param {TemplateStringsArray} strings
 * @param {boolean} isStatic Whether the template has no interpolations.
 * @returns {string}
 */
function stableName(prefix, strings, isStatic) {
  const cached = namesByCallSite.get(strings);
  if (cached) {
    return cached;
  }
  const base = `${prefix}${hash(strings.raw.join(SEPARATOR))}`;
  // Two call sites can share their static parts and still render different css
  // once their interpolations are applied, so those have to stay distinct. A
  // template without interpolations always renders the same css, so sharing a
  // name there is not just safe, it deduplicates the rule.
  let name = base;
  if (!isStatic) {
    const seen = collisions.get(base) ?? 0;
    collisions.set(base, seen + 1);
    if (seen > 0) {
      name = `${base}_${seen}`;
    }
  }
  namesByCallSite.set(strings, name);
  return name;
}

/**
 * Creates a CSS class name observable from template strings and values.
 * @param {TemplateStringsArray} strings - The template strings.
 * @param {...import("./text.js").Renderable} values - The values to interpolate.
 * @returns {import("justdom-signal").Source<string>}
 */
export function className(strings, ...values) {
  const key = stableName("class_", strings, values.length === 0);
  return shared(
    key,
    map((/** @type {string} */ value) => `.${key} {${value}}`)(renderText(strings, ...values)),
  );
}

/**
 * One style element however many subscribers, the name replayed to a late
 * one, and the sheet's values followed until the last one goes. The element
 * itself stays in the head after that (see `keptStyleElement`).
 *
 * This is the one place in the package that *wants* sharing — a class name is
 * used by every element that wears it, and each of them holding its own copy
 * of the rule would fill `document.head` with duplicates — so the sharing is
 * explicit and local: a `Derived` whose evaluation follows the sheet's values
 * and whose refcount is the subscribers. `just` is deliberately cold and no
 * help here; if cross-call-site sharing is ever wanted, `memoizeDerived` is
 * the tool to reach for.
 *
 * @param {string} key
 * @param {Subscribable<string>} content
 * @returns {Source<string>}
 */
function shared(key, content) {
  // The failure channel is the evaluation context's, not a closure over the
  // node: `fail` called while the evaluation is still on the stack — which
  // is when `styleElement`'s subscribe function can throw — fails the
  // *evaluation*, synchronously and retryably, instead of failing the node
  // mid-evaluation and stranding the teardown registered below on a node
  // nothing reads any more.
  /** @type {Derived<string>} */
  const node = new Derived(({ fail }) => {
    const subscription = styleElement(content, key).subscribe({
      error: fail,
    });
    onCleanup(() => subscription.unsubscribe());
    return key;
  });
  return toObservable(node);
}

/**
 * Creates a CSS class name observable from template strings and values.
 * @param {TemplateStringsArray} strings - The template strings.
 * @param {...import("./text.js").Renderable} values - The values to interpolate.
 * @returns {import("justdom-signal").Source<string>}
 */
export function stylesheet(strings, ...values) {
  const name = stableName("class_", strings, values.length === 0);
  return shared(
    name,
    renderText(
      strings,
      ...values.map((value) => {
        if (value === CLASS_NAME) {
          return just(name);
        }
        return value;
      }),
    ),
  );
}

/**
 * @param {string} fontUrl
 * @param {object} [options]
 * @param {string} [options.format]
 * @param {string} [options.fontWeight]
 * @param {string} [options.fontStyle]
 * @returns {import("justdom-signal").Source<string>}
 */
export function fontFace(fontUrl, options = {}) {
  const { format = "truetype", fontWeight = "normal", fontStyle = "normal" } = options;
  // Every input to the rule is known up front, so the name can be derived from
  // them and stays the same across a server render and a client hydration.
  const fontName = `font_${hash([fontUrl, format, fontWeight, fontStyle].join(" "))}`;
  const node = new Derived(() => {
    // Kept in the head once added, as a class's sheet is: see
    // `keptStyleElement`. An `@font-face` rule names no class, so its coming
    // and going restyled every panel on the page.
    const element = keptStyleElement(fontName);
    const text = `
      @font-face {
        font-family: ${fontName};
        src: url('${fontUrl}') format('${format}');
        font-weight: ${fontWeight};
        font-style: ${fontStyle};
      }
    `;
    if (element.textContent !== text) {
      element.textContent = text;
    }
    return fontName;
  });
  return toObservable(node);
}
