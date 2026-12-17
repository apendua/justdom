import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { positionCompoundsOf, positionReachOf } from "./structuralReach.js";

test("a selector that does not look at position reaches nothing", () => {
  for (const selector of [".row", "div p", ".list > .row[data-on]", ":hover", ".a:is(.b, .c)"]) {
    assert.equal(positionReachOf(selector), "none", selector);
  }
});

test("a position test in the subject's compound or its sibling chain stays on the subject", () => {
  for (const selector of [
    ".log-row:nth-child(even)",
    ".full-log > .log-row:nth-child(even)",
    "ul>li:first-child",
    "li:nth-child(2n+1)",
    "li:nth-child(2n + 1 of .a)",
    ".row + .row",
    ".row ~ .row:hover",
    ".list .row + .row",
    "[data-x='a b'] li:last-child",
    "a[href~=x]:first-child",
    "a\\:b:first-child",
  ]) {
    assert.equal(positionReachOf(selector), "own", selector);
  }
});

test("a position test that picks a descendant, or that this cannot place, reaches below", () => {
  for (const selector of [
    ".row:nth-child(even) .ts",
    ".row:first-child > span",
    ".row + .row .label",
    ".row:nth-child(even)::before",
    ".row:nth-child(even):after",
    ":is(.row:nth-child(2)) span",
    ".row:not(:first-child)",
    ".row:has(+ .row)",
  ]) {
    assert.equal(positionReachOf(selector), "deep", selector);
  }
});

test("a pseudo-element on a selector with no position test reaches nothing", () => {
  for (const selector of [".row::before", "input::placeholder", ".index li::marker", "p:after"]) {
    assert.equal(positionReachOf(selector), "none", selector);
  }
  assert.equal(positionReachOf(".row:nth-child(2)::marker"), "deep");
});

describe("positionCompoundsOf", () => {
  test("names the compounds up to the last positional one, tests taken out", () => {
    assert.deepEqual(positionCompoundsOf(".row:nth-child(even)"), [".row"]);
    assert.deepEqual(positionCompoundsOf(".row:nth-child(even) .ts"), [".row"]);
    assert.deepEqual(positionCompoundsOf(".chart .bar:nth-child(2) > .label"), [".chart", ".bar"]);
    assert.deepEqual(positionCompoundsOf("input:checked + label"), ["input", "label"]);
    assert.deepEqual(positionCompoundsOf(".a ~ .b .c"), [".a", ".b"]);
    assert.deepEqual(positionCompoundsOf(":first-child"), ["*"]);
    assert.deepEqual(positionCompoundsOf("li:is(:nth-child(2n of .z))::marker"), ["li"]);
    assert.deepEqual(positionCompoundsOf(".row:nth-child(2n+1)"), [".row"]);
    assert.deepEqual(
      positionCompoundsOf(":is(.row + .row)"),
      ["*"],
      "a sibling combinator in :is()",
    );
  });

  test("names nothing for a selector that does not test position", () => {
    assert.deepEqual(positionCompoundsOf("div"), []);
    assert.deepEqual(positionCompoundsOf(".x:has(.y)"), []);
    assert.deepEqual(positionCompoundsOf('a[href=":nth-child"] span'), []);
  });

  test("gives null for a position test inside :has()", () => {
    assert.equal(positionCompoundsOf(".x:has(> .r:first-child)"), null);
    assert.equal(positionCompoundsOf(".x:has(.a + .b)"), null);
  });
});
