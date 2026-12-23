import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import * as fc from "fast-check";

import { DECLARATIONS, PSEUDO_DECLARATIONS, scenarios } from "../test/mirrorModel/arbitraries.js";
import { FOLLOWED, FOUND, NOT_FOLLOWED } from "../test/mirrorModel/corpus.js";
import { JSDOM_FACETS, keepJsdomCurrent } from "../test/mirrorModel/jsdom.js";
import { PSEUDO_PROPERTIES, STYLE_PROPERTIES } from "../test/mirrorModel/probes.js";
import { renderReport, runScenario } from "../test/mirrorModel/run.js";
import { renderScenario } from "../test/mirrorModel/scenario.js";
import { OBSERVER_OPTIONS } from "./portal/portal.js";

/**
 * @import {Report, RunOptions} from '../test/mirrorModel/run.js';
 * @import {Scenario} from '../test/mirrorModel/scenario.js';
 */

/**
 * A model-based test of the mirror: does a reader of a node's style, kept
 * current by the mirror, hold what `getComputedStyle` says after the page
 * changed itself?
 *
 * A scenario is a small page (a panel's root, a few elements and text nodes
 * under it, a few `<style>` sheets in the head) and a list of steps, each a
 * few writes made in one task: attributes and classes set and taken off,
 * inline styles, nodes inserted, removed and moved, text rewritten, sheets
 * rewritten, added and removed, and attributes written above the panel. A
 * mirror follows the page, wired as a portal wires its own
 * (`test/mirrorModel/subject.js`), with no scene and nothing drawn. Every
 * node has an effect per read (`test/mirrorModel/probes.js`: the full style,
 * the layout style, the transform, the position, visibility, the opacity
 * down from the root, whether anything above is transformed), which copies
 * what it reads when it runs. After each step, once the observers and the
 * effects have run, each copy is held against the browser asked afresh.
 *
 * A copy, because the declaration a browser hands out is live: a style the
 * mirror failed to invalidate still reads right to whoever asks it again.
 * What goes stale is a reader that was not run again, and that is what an
 * effect's copy shows.
 *
 * The model is the browser, and here the browser is jsdom, whose cascade is
 * simple: rules apply in source order whatever their specificity, and only
 * `color`, `visibility` and a few more inherit. That is no loss for what is
 * tested, which is whether the mirror told the reader, not what the reader
 * was told, as long as jsdom's own answers are current, which takes some
 * help (`test/mirrorModel/jsdom.js`). `bench/mirrorModel.browser.mjs` runs
 * the same scenarios in Chromium, where the cascade is the real one and a
 * pseudo-element's style can be read too.
 *
 * What the generator never does, so the test gives no cover for it:
 *
 * - Anything the reference lists as not followed (`:has()`,
 *   `:nth-last-child`, a sibling combinator on the ray's hover, and so on),
 *   and the two things this test found wrong. Each is a feature of the
 *   generator that is off (`test/mirrorModel/arbitraries.js`), and each has a
 *   scenario below that shows the test sees it.
 * - Animations and transitions, scrolling, fonts and images loading: the
 *   clock and the other watchers that feed the mirror are not wired.
 * - A node kept across a removal for its exit (`release`, `reclaim`).
 * - Anything measured. Only values that need no layout are compared, so a
 *   size, a rect or a line of text going stale is not seen here.
 * - Shadow roots, adopted stylesheets, sheets outside the head, `@layer`,
 *   `@container`, `@scope`, and a root moved after it was claimed.
 *
 * A failure prints the scenario, shrunk, with what was read and what the
 * browser says, and the seed and path that reproduce it. To replay one,
 * pass them in `MIRROR_SEED` and `MIRROR_PATH`; `MIRROR_RUNS` sets how many
 * scenarios a run tries, and `MIRROR_FEATURES` turns features of the
 * generator on, as `MIRROR_FEATURES=has,reparent`.
 */

/** @type {RunOptions} */
const OPTIONS = { observe: OBSERVER_OPTIONS, facets: JSDOM_FACETS };

/**
 * @param {Scenario} scenario
 * @param {Report} report
 * @returns {string}
 */
function explain(scenario, report) {
  return `${renderReport(report)}\nin\n${renderScenario(scenario)}`;
}

describe("the mirror against getComputedStyle", () => {
  /** @type {() => void} */
  let restore;
  before(() => {
    globalThis.MutationObserver ??= window.MutationObserver;
    restore = keepJsdomCurrent();
  });
  after(() => restore());

  describe("jsdom, kept current", () => {
    test("a position among siblings is counted again after the siblings change", () => {
      const style = document.createElement("style");
      style.textContent = "i:nth-of-type(2) { color: rgb(1, 2, 3); }";
      document.head.appendChild(style);
      const list = document.createElement("div");
      const first = document.createElement("i");
      const second = document.createElement("i");
      list.append(first, second);
      document.body.appendChild(list);
      try {
        assert.equal(second.matches(":nth-of-type(2)"), true);
        assert.equal(window.getComputedStyle(second).color, "rgb(1, 2, 3)");
        first.remove();
        assert.equal(second.matches(":nth-of-type(2)"), false);
        assert.notEqual(window.getComputedStyle(second).color, "rgb(1, 2, 3)");
      } finally {
        list.remove();
        style.remove();
      }
    });

    test("a rule rewritten in place is read as rewritten", () => {
      const style = document.createElement("style");
      style.textContent = "i.one { color: rgb(1, 2, 3); }";
      document.head.appendChild(style);
      const element = document.createElement("i");
      element.className = "two";
      document.body.appendChild(element);
      try {
        assert.notEqual(window.getComputedStyle(element).color, "rgb(1, 2, 3)");
        const [rule] = /** @type {CSSStyleSheet} */ (style.sheet).cssRules;
        /** @type {CSSStyleRule} */ (rule).selectorText = "i.two";
        assert.equal(window.getComputedStyle(element).color, "rgb(1, 2, 3)");
      } finally {
        element.remove();
        style.remove();
      }
    });
  });

  describe("the generator", () => {
    test("declares nothing the readers do not compare", () => {
      for (const property of Object.keys(DECLARATIONS)) {
        assert.ok(STYLE_PROPERTIES.includes(property), property);
      }
      for (const property of Object.keys(PSEUDO_DECLARATIONS)) {
        assert.ok(PSEUDO_PROPERTIES.includes(property), property);
      }
    });
  });

  describe("followed", () => {
    for (const { name, scenario, browserOnly } of FOLLOWED) {
      test(name, { skip: browserOnly && "jsdom cannot show it" }, async () => {
        const report = await runScenario(scenario, OPTIONS);
        assert.deepEqual(report.errors, []);
        assert.equal(report.mismatches.length, 0, explain(scenario, report));
        assert.equal(report.steps, scenario.steps.length + 1);
        assert.ok(report.moved > 0, "the scenario moves no style, so it shows nothing");
      });
    }
  });

  describe("seen, where the mirror says it does not follow", () => {
    for (const { name, scenario, browserOnly } of NOT_FOLLOWED) {
      test(name, { skip: browserOnly && "jsdom cannot show it" }, async () => {
        const report = await runScenario(scenario, OPTIONS);
        assert.deepEqual(report.errors, []);
        assert.ok(
          report.mismatches.length > 0,
          `every reader was current, so the mirror follows this now:\n${renderScenario(scenario)}`,
        );
      });
    }
  });

  describe("seen, where the mirror is wrong", () => {
    for (const { name, scenario, feature } of FOUND) {
      test(name, async () => {
        const report = await runScenario(scenario, OPTIONS);
        assert.deepEqual(report.errors, []);
        assert.ok(
          report.mismatches.length > 0,
          `every reader was current, so this is fixed: move the case to FOLLOWED, and turn ` +
            `"${feature}" on for good in arbitraries.js\n${renderScenario(scenario)}`,
        );
      });
    }

    test("a mirror that is told of no attribute", async () => {
      const [{ scenario }] = FOLLOWED;
      const report = await runScenario(scenario, {
        ...OPTIONS,
        ingest: (mirror, records) =>
          mirror.ingest(records.filter((record) => record.type !== "attributes")),
      });
      assert.ok(report.mismatches.length > 0);
      assert.equal(report.mismatches[0].step, 1);
    });
  });

  test("every reader holds what the browser says, after every step", async () => {
    const features = Object.fromEntries(
      (process.env.MIRROR_FEATURES ?? "")
        .split(",")
        .filter(Boolean)
        .map((name) => [name, true]),
    );
    await fc.assert(
      fc.asyncProperty(scenarios(features), async (scenario) => {
        const report = await runScenario(scenario, OPTIONS);
        if (report.mismatches.length > 0 || report.errors.length > 0) {
          throw new Error(explain(scenario, report));
        }
      }),
      {
        numRuns: Number(process.env.MIRROR_RUNS ?? 200),
        includeErrorInReport: true,
        ...(process.env.MIRROR_SEED
          ? {
              seed: Number(process.env.MIRROR_SEED),
              ...(process.env.MIRROR_PATH ? { path: process.env.MIRROR_PATH } : {}),
              endOnFailure: true,
            }
          : {}),
      },
    );
  });
});
