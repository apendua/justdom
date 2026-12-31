import { setupJsdom } from "@apendua/jsdom-env";

const { window } = setupJsdom();

// What a panel and the book use as globals, and `setupJsdom` leaves out.
// Node has a `CustomEvent` of its own, which jsdom does not dispatch.
Object.assign(globalThis, {
  MutationObserver: window.MutationObserver,
  CustomEvent: window.CustomEvent,
  getComputedStyle: window.getComputedStyle.bind(window),
});

// jsdom lays nothing out. An element with a size in its style has it, at the
// page's corner or where `data-at` says, as "left,top".
window.HTMLElement.prototype.getBoundingClientRect = function () {
  const [left, top] = (this.dataset.at ?? "0,0").split(",").map(Number);
  const width = Number.parseFloat(this.style.width) || 0;
  const height = Number.parseFloat(this.style.height) || 0;
  return new window.DOMRect(left, top, width, height);
};

// jsdom has no fonts to load, and no text layout: it says that a run of text
// has no lines.
Object.defineProperty(document, "fonts", {
  value: Object.assign(new window.EventTarget(), { status: "loaded", ready: Promise.resolve() }),
});
window.Range.prototype.getClientRects = () => /** @type {any} */ ([]);
