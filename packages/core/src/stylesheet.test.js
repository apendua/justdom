import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Signal, just, toObservable } from "justdom-signal";
import { className, fontFace, stylesheet } from "./stylesheet.js";

/**
 * Subscribes to a name observable and reports the emitted name together with
 * the css that was injected into the document head while it was subscribed.
 *
 * @param {import("justdom-signal").Subscribable<string>} name$
 * @returns {{ name: string, css: string, unsubscribe: () => void }}
 */
function mount(name$) {
  /** @type {string} */
  let name = "";
  const subscription = name$.subscribe({
    next: (value) => {
      name = value;
    },
  });
  return {
    get name() {
      return name;
    },
    get css() {
      return Array.from(document.head.querySelectorAll("style"))
        .map((element) => element.innerHTML)
        .join("\n");
    },
    unsubscribe: () => subscription.unsubscribe(),
  };
}

describe("className()", () => {
  it("should keep the same name across subscriptions", () => {
    const style = className`
      color: red;
    `;

    const first = mount(style);
    const nameWhileMounted = first.name;
    first.unsubscribe();

    const second = mount(style);
    assert.strictEqual(second.name, nameWhileMounted);
    second.unsubscribe();
  });

  it("should derive the same name in a separate evaluation of the same source", () => {
    // Two call sites with byte-identical static parts stand in for the same
    // template being evaluated by a server and by a client.
    const onServer = className`
      color: blue;
    `;
    const onClient = className`
      color: blue;
    `;

    const server = mount(onServer);
    const client = mount(onClient);
    assert.strictEqual(server.name, client.name);
    server.unsubscribe();
    client.unsubscribe();
  });

  it("should keep the name stable while an interpolated value changes", () => {
    const color = Signal.of("red");
    const style = className`
      color: ${toObservable(color)};
    `;

    const mounted = mount(style);
    const before = mounted.name;
    assert.match(mounted.css, /color: red;/);

    color.set("green");
    assert.match(mounted.css, /color: green;/, "expected the css to be rewritten");
    assert.strictEqual(mounted.name, before, "expected the class name to stay put");

    mounted.unsubscribe();
  });

  it("should not collide when two call sites share their static parts", () => {
    // Same static parts, different interpolations: these must not share a name,
    // or they would overwrite each other's rule.
    const first = className`
      color: ${just("red")};
    `;
    const second = className`
      color: ${just("blue")};
    `;

    const a = mount(first);
    const b = mount(second);

    assert.notStrictEqual(a.name, b.name);
    assert.match(a.css, /color: red;/);
    assert.match(a.css, /color: blue;/);

    a.unsubscribe();
    b.unsubscribe();
  });

  it("should keep the style element in the head once nothing wears the class", () => {
    const style = className`
      color: hotpink;
    `;

    const mounted = mount(style);
    const element = document.head.querySelector(`style[data-style-key="${mounted.name}"]`);
    assert.ok(element, "expected the sheet to be in the head");
    mounted.unsubscribe();

    assert.strictEqual(element.isConnected, true, "expected the sheet to stay in the head");
    assert.match(element.textContent ?? "", /hotpink/);
  });

  it("should neither add, remove nor rewrite a sheet when its last wearer goes and a new one comes", () => {
    const style = className`
      color: rebeccapurple;
    `;

    const first = mount(style);
    const element = document.head.querySelector(`style[data-style-key="${first.name}"]`);
    /** @type {MutationRecord[]} */
    const records = [];
    // The test setup puts the document on the globals, not its observer.
    const { MutationObserver } = /** @type {Window & typeof globalThis} */ (document.defaultView);
    const observer = new MutationObserver((batch) => records.push(...batch));
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });

    first.unsubscribe();
    const second = mount(style);
    records.push(...observer.takeRecords());
    observer.disconnect();

    assert.deepStrictEqual(records, [], "expected the head to hear nothing");
    assert.strictEqual(
      document.head.querySelectorAll(`style[data-style-key="${first.name}"]`).length,
      1,
    );
    assert.strictEqual(
      document.head.querySelector(`style[data-style-key="${first.name}"]`),
      element,
    );
    second.unsubscribe();
  });

  it("should stop following a value once nothing wears the class, and catch up on the next wearer", () => {
    const color = Signal.of("navy");
    const style = className`
      color: ${toObservable(color)};
    `;

    const first = mount(style);
    const element = document.head.querySelector(`style[data-style-key="${first.name}"]`);
    first.unsubscribe();

    color.set("olive");
    assert.match(element?.textContent ?? "", /navy/, "expected no rewrite with no wearer");

    const second = mount(style);
    assert.match(element?.textContent ?? "", /olive/, "expected the next wearer to catch up");
    second.unsubscribe();
  });
});

describe("stylesheet()", () => {
  it("should keep the same name across subscriptions", () => {
    const style = stylesheet`
      .nested {
        color: teal;
      }
    `;

    const first = mount(style);
    const nameWhileMounted = first.name;
    first.unsubscribe();

    const second = mount(style);
    assert.strictEqual(second.name, nameWhileMounted);
    second.unsubscribe();
  });
});

describe("fontFace()", () => {
  it("should derive the same name from the same inputs", () => {
    const first = mount(fontFace("/fonts/example.ttf"));
    const second = mount(fontFace("/fonts/example.ttf"));

    assert.strictEqual(first.name, second.name);
    first.unsubscribe();
    second.unsubscribe();
  });

  it("should share one kept element between calls for the same font", () => {
    const first = mount(fontFace("/fonts/kept.ttf"));
    const second = mount(fontFace("/fonts/kept.ttf"));
    first.unsubscribe();
    second.unsubscribe();

    const elements = Array.from(document.head.querySelectorAll("style")).filter((element) =>
      element.textContent?.includes("/fonts/kept.ttf"),
    );
    assert.strictEqual(elements.length, 1);
  });

  it("should derive different names for different inputs", () => {
    const first = mount(fontFace("/fonts/example.ttf"));
    const second = mount(fontFace("/fonts/other.ttf"));

    assert.notStrictEqual(first.name, second.name);
    first.unsubscribe();
    second.unsubscribe();
  });
});
