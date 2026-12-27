import { test } from "node:test";
import assert from "node:assert/strict";
import { openShowcase } from "./harness.js";

/** @typedef {typeof import("./indicatorAlone.js")} IndicatorAlone */

/** How far the panel leans, in radians: a pixel's step every 50. */
const LEAN = 0.02;

// Drawn by itself: the scene shows an indicator only while a panel reads an
// update, which no photograph can be timed to.
test("the update indicator's bar has smooth edges on a leaning panel", async () => {
  const { page, close } = await openShowcase();
  try {
    const middles = await page.evaluate(async (lean) => {
      /** @type {IndicatorAlone} */
      const { drawTiltedBar } = await import(
        new URL("tests/indicatorAlone.js", document.baseURI).href
      );
      return drawTiltedBar(lean);
    }, LEAN);
    const steps = middles.slice(1).map((middle, i) => middle - (middles[i] ?? 0));
    const worst = Math.max(...steps.map((step) => Math.abs(step - LEAN)));
    assert.ok(worst < 0.1, `a step of ${worst.toFixed(2)} px`);
  } finally {
    await close();
  }
});

test("the old page dims to darker, on a dark page as on a light one", async () => {
  const { page, close } = await openShowcase();
  try {
    for (const behind of ["#0b1020", "#ffffff"]) {
      const { dimmed, clear } = await page.evaluate(async (color) => {
        /** @type {IndicatorAlone} */
        const { drawDimmed } = await import(
          new URL("tests/indicatorAlone.js", document.baseURI).href
        );
        return drawDimmed(color);
      }, behind);
      assert.ok(dimmed < clear, `${behind}: ${dimmed} against ${clear}`);
    }
  } finally {
    await close();
  }
});
