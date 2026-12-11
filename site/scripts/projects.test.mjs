import assert from "node:assert/strict";
import { test } from "node:test";
import { demos, listedDemo } from "./projects.mjs";

test("a demo is listed unless its manifest says it is not", () => {
  assert.equal(listedDemo({}), true);
  assert.equal(listedDemo({ "justdom-site": {} }), true);
  assert.equal(listedDemo({ "justdom-site": { listed: true } }), true);
  assert.equal(listedDemo({ "justdom-site": { listed: false } }), false);
});

test("the slides are served with the demos but not listed among them", () => {
  const all = demos();
  const slides = all.find((demo) => demo.slug === "slides");
  assert.ok(slides, "the site serves apps/slides");
  assert.equal(slides.listed, false);
  assert.ok(
    all.filter((demo) => demo.slug !== "slides").every((demo) => demo.listed),
    "every other demo is listed",
  );
});
