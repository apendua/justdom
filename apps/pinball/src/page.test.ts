import { readFileSync } from "node:fs";
import { createUnsupportedButton } from "justdom-three";
import { afterEach, describe, expect, it } from "vitest";

// Read off the disk, since vitest hands an imported stylesheet over empty.
const css = readFileSync("src/index.css", "utf8");

/*
 * Which elements the corner's rule reaches. That it outranks the `left` on the
 * element is the browser's to check: jsdom puts an element's own style over an
 * `!important` in a stylesheet.
 */

/** Lay the page out as `main.ts` does, with `way` as its way into a session. */
function page(way: HTMLElement): void {
  document.head.innerHTML = `<style>${css}</style>`;
  document.body.innerHTML = `<div id="root"><canvas></canvas></div>`;
  document.querySelector("#root")?.append(way);
}

describe("the page's corner", () => {
  afterEach(() => {
    document.head.innerHTML = "";
    document.body.innerHTML = "";
  });

  it("holds the link a browser without WebXR gets, off the deck", () => {
    const link = createUnsupportedButton();
    expect(link.tagName).toBe("A");
    page(link);
    expect(getComputedStyle(link).right).toBe("20px");
  });

  it("holds the Enter button", () => {
    const button = document.createElement("button");
    page(button);
    expect(getComputedStyle(button).right).toBe("20px");
  });
});
