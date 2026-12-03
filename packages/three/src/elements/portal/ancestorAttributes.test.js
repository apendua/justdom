import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { watchAncestorAttributes } from "./ancestorAttributes.js";
import { watchDocumentStyles } from "../css/documentStyles.js";

// jsdom-env exposes the common DOM globals, but not MutationObserver.
globalThis.MutationObserver ??= window.MutationObserver;

/**
 * A wrapper in the document with a root in it, a watcher on the root that
 * counts its calls, and `rules` in a sheet of the document's, with a panel
 * watching the styles so that the rules are read.
 *
 * @param {string} rules
 */
function setup(rules) {
  const style = document.createElement("style");
  style.textContent = rules;
  document.head.appendChild(style);
  const stopStyles = watchDocumentStyles(() => {});
  const wrapper = document.createElement("div");
  const root = document.createElement("div");
  root.appendChild(document.createElement("p"));
  wrapper.appendChild(root);
  document.body.appendChild(wrapper);
  let calls = 0;
  const stop = watchAncestorAttributes(root, () => {
    calls += 1;
  });
  return {
    wrapper,
    root,
    /** The calls since the last ask, once the observer has flushed. */
    calls: async () => {
      await new Promise((resolve) => setTimeout(resolve));
      const counted = calls;
      calls = 0;
      return counted;
    },
    cleanup: () => {
      stop();
      stopStyles();
      wrapper.remove();
      style.remove();
      document.documentElement.removeAttribute("style");
    },
  };
}

describe("watchAncestorAttributes", () => {
  test("a custom property read by an inline style above the root counts", async () => {
    const { wrapper, calls, cleanup } = setup("p { color: red; }");
    try {
      wrapper.setAttribute("style", "font-size: calc(var(--kb-scale) * 16px)");
      await calls();
      document.documentElement.style.setProperty("--kb-scale", "2");
      assert.equal(await calls(), 1, "read by the wrapper");
      document.documentElement.style.setProperty("--kb-unread", "2");
      assert.equal(await calls(), 0, "read by nothing");
    } finally {
      cleanup();
    }
  });

  test("an attribute the browser reads counts with no rule naming it", async () => {
    const { wrapper, calls, cleanup } = setup("button:disabled { color: red; }");
    try {
      for (const name of ["disabled", "contenteditable", "inert", "align", "hidden"]) {
        wrapper.setAttribute(name, "");
        assert.equal(await calls(), 1, name);
      }
    } finally {
      cleanup();
    }
  });

  test("a page's own attribute counts when a rule reads it, by a selector or attr()", async () => {
    const { wrapper, calls, cleanup } = setup(
      "html { font-size: attr(data-kb-size px); } [aria-kb-state] p { color: red; }",
    );
    try {
      wrapper.setAttribute("data-kb-size", "20");
      assert.equal(await calls(), 1, "attr()");
      wrapper.setAttribute("aria-kb-state", "on");
      assert.equal(await calls(), 1, "a selector");
      wrapper.setAttribute("data-kb-unread", "1");
      assert.equal(await calls(), 0, "read by nothing");
    } finally {
      cleanup();
    }
  });

  test("an id counts under an [id] selector, whatever the id", async () => {
    const { wrapper, calls, cleanup } = setup('[id^="kb-page-"] p { color: red; }');
    try {
      wrapper.id = "kb-app";
      assert.equal(await calls(), 1);
    } finally {
      cleanup();
    }
  });

  test("above a root in a shadow tree every change counts", async () => {
    const style = document.createElement("style");
    const stopStyles = watchDocumentStyles(() => {});
    const host = document.createElement("div");
    document.body.appendChild(host);
    const shadow = host.attachShadow({ mode: "open" });
    style.textContent = ".kb-dark p { color: red; }";
    const wrapper = document.createElement("div");
    const root = document.createElement("div");
    wrapper.appendChild(root);
    shadow.append(style, wrapper);
    let calls = 0;
    const stop = watchAncestorAttributes(root, () => {
      calls += 1;
    });
    try {
      wrapper.classList.add("kb-dark");
      await new Promise((resolve) => setTimeout(resolve));
      assert.equal(calls, 1);
    } finally {
      stop();
      stopStyles();
      host.remove();
    }
  });
});
