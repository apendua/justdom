import { buildPage } from "./page.js";
import { differences, FACETS, probe } from "./probes.js";
import { followWithMirror } from "./subject.js";

/**
 * @import {Probe} from './probes.js';
 * @import {Scenario} from './scenario.js';
 * @import {FollowOptions} from './subject.js';
 */

/**
 * One reader found holding a value the browser no longer gives.
 *
 * @typedef {object} Mismatch
 * @property {number} step The step after which it was found; 0 is the page
 *   as built, before any write.
 * @property {string} node Where the node is, and what it is (`describe`).
 * @property {string} facet The read (`FACETS`).
 * @property {string} property
 * @property {string | undefined} seen What the reader last read.
 * @property {string | undefined} fresh What the browser says now.
 */

/**
 * @typedef {object} Report
 * @property {Mismatch[]} mismatches Those of the first step that had any:
 *   the run stops there, since nothing after it says anything new.
 * @property {string[]} errors What was thrown and caught by nobody while
 *   the scenario ran, such as by an observer's callback.
 * @property {number} steps How many steps were checked, the build included.
 * @property {number} checks How many readers were compared, over all steps.
 * @property {number} moved How many of those the browser's answer had moved
 *   for since the step before: what had to be read again.
 * @property {number} reruns How many times a reader ran again after its
 *   first run: what was read again. Never under `moved` on a run with no
 *   mismatch, and the nearer it, the less the mirror restyles for nothing.
 */

/**
 * @typedef {object} RunOptions
 * @property {MutationObserverInit} observe What a portal's observer watches:
 *   `OBSERVER_OPTIONS` in `mutationRules.js`.
 * @property {readonly string[]} [facets] The reads to check, all by default.
 * @property {FollowOptions["ingest"]} [ingest] See `FollowOptions`.
 */

/**
 * Wait until everything a step's writes set off has run: the observers'
 * flushes, which are microtasks, the microtask an adoption announces itself
 * from, and the effects each of them leaves queued. A task later, all of
 * them have.
 *
 * @returns {Promise<void>}
 */
function settle() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * Where a node is under the root, as the indexes of the child to take at
 * each level, and what it is.
 *
 * @param {Node} root
 * @param {Node} node
 * @returns {string}
 */
function describe(root, node) {
  const path = [];
  for (let current = node; current !== root && current.parentNode; current = current.parentNode) {
    path.unshift(Array.prototype.indexOf.call(current.parentNode.childNodes, current));
  }
  const what =
    node.nodeType === Node.ELEMENT_NODE
      ? /** @type {Element} */ (node).cloneNode(false)
      : node.cloneNode(false);
  const markup =
    what.nodeType === Node.ELEMENT_NODE
      ? /** @type {Element} */ (what).outerHTML.replace(/<\/[^>]+>$/, "")
      : JSON.stringify(what.nodeValue);
  return `/${path.join("/")} ${markup}`;
}

/**
 * Build a scenario's page, have a mirror follow it, make the scenario's
 * writes step by step, and after each step hold every reader of every node
 * in the panel against the browser.
 *
 * It needs a document with a `<head>` and a `<body>`, and leaves it as it
 * found it. One scenario at a time: the watchers of the document's styles
 * are the page's, not a panel's.
 *
 * @param {Scenario} scenario
 * @param {RunOptions} options
 * @returns {Promise<Report>}
 */
export async function runScenario(scenario, { observe, facets = Object.keys(FACETS), ingest }) {
  /** @type {Report} */
  const report = { mismatches: [], errors: [], steps: 0, checks: 0, moved: 0, reruns: 0 };
  /** @param {ErrorEvent} event */
  const onError = (event) => {
    report.errors.push(String(event.error?.stack ?? event.message));
    event.preventDefault();
  };
  window.addEventListener("error", onError);

  const page = buildPage(scenario);
  /** @type {Map<Node, Probe[]>} */
  const probes = new Map();
  const subject = followWithMirror(
    page.root,
    {
      arrived(node) {
        probes.set(node, probe(node, facets));
      },
      left(node) {
        for (const reader of probes.get(node) ?? []) {
          report.reruns += reader.runs - 1;
          reader.dispose();
        }
        probes.delete(node);
      },
    },
    { observe, ingest },
  );

  /** @param {number} step */
  const check = (step) => {
    report.steps += 1;
    /** @type {Map<Element, CSSStyleDeclaration>} */
    const styles = new Map();
    /** @param {Element} element */
    const styleOf = (element) => {
      let style = styles.get(element);
      if (!style) {
        style = window.getComputedStyle(element);
        styles.set(element, style);
      }
      return style;
    };
    for (const [node, readers] of probes) {
      for (const reader of readers) {
        const fresh = FACETS[reader.facet].fresh(node, styleOf);
        report.checks += 1;
        if (reader.truth && differences(reader.truth, fresh).length > 0) {
          report.moved += 1;
        }
        reader.truth = fresh;
        for (const property of differences(reader.seen, fresh)) {
          report.mismatches.push({
            step,
            node: describe(page.root, node),
            facet: reader.facet,
            property,
            seen: reader.seen[property],
            fresh: fresh[property],
          });
        }
      }
    }
  };

  try {
    await settle();
    check(0);
    for (const [index, step] of scenario.steps.entries()) {
      if (report.mismatches.length > 0 || report.errors.length > 0) {
        break;
      }
      for (const command of step) {
        page.apply(command);
      }
      await settle();
      check(index + 1);
    }
  } finally {
    subject.stop();
    page.takeDown();
    await settle();
    window.removeEventListener("error", onError);
  }
  return report;
}

/**
 * A report's mismatches and errors, as lines a person reads.
 *
 * @param {Report} report
 * @returns {string}
 */
export function renderReport(report) {
  return [
    ...report.errors.map((error) => `thrown: ${error}`),
    ...report.mismatches.map(
      ({ step, node, facet, property, seen, fresh }) =>
        `after step ${step}, ${node}: ${facet} read ${property} as ` +
        `${JSON.stringify(seen)}, and the browser says ${JSON.stringify(fresh)}`,
    ),
  ].join("\n");
}
