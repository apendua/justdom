import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  enableThemingMode,
  followUserActions,
  GENERATED_COPY_ATTRIBUTE,
  getGeneratedSelectors,
  getSiblingReach,
  getStructuralReach,
  structuralReachOf,
  leadingClass,
  rulesMention,
  watchDocumentStyles,
  withGeneratedCopyRule,
} from "./documentStyles.js";
import { forgetComputedStyles } from "../../testing/computedStyles.js";
import { CLASS_NAME, stylesheet } from "justdom-core";
import { Signal, toObservable } from "justdom-signal";

// jsdom-env exposes the common DOM globals, but not MutationObserver.
if (typeof globalThis.MutationObserver === "undefined") {
  globalThis.MutationObserver = window.MutationObserver;
}

/**
 * Observer callbacks are microtasks, and a listener hears about a flush
 * rather than about a write.
 *
 * @returns {Promise<void>}
 */
function flush() {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

/**
 * @returns {{ count: () => number, stop: () => void }}
 */
function watch() {
  let count = 0;
  const stop = watchDocumentStyles(() => {
    count += 1;
  });
  return { count: () => count, stop };
}

describe("watchDocumentStyles", () => {
  test("the rule for generated box copies stands once while panels watch", () => {
    const copyRules = () =>
      [...document.querySelectorAll("style")].filter((style) =>
        style.textContent?.includes(`[${GENERATED_COPY_ATTRIBUTE}]`),
      );
    const first = watch();
    const second = watch();
    try {
      assert.equal(copyRules().length, 1);
      assert.equal(copyRules()[0].parentElement, document.head);
      // Not the page's rule: it gives no element a generated box.
      assert.deepEqual(getGeneratedSelectors(), { before: null, after: null });
      withGeneratedCopyRule(() => assert.equal(copyRules().length, 1));
      first.stop();
      assert.equal(copyRules().length, 1);
    } finally {
      first.stop();
      second.stop();
    }
    assert.equal(copyRules().length, 0);
    withGeneratedCopyRule(() => assert.equal(copyRules().length, 1));
    assert.equal(copyRules().length, 0);
  });

  test("a rule rewritten in place is announced", async () => {
    const style = document.createElement("style");
    style.innerHTML = ".a { color: red; }";
    document.head.appendChild(style);
    const watcher = watch();
    try {
      style.innerHTML = ".a { color: blue; }";
      await flush();
      assert.equal(watcher.count(), 1);

      // The other way to write one: through the text node rather than over it.
      const text = /** @type {Text | null} */ (style.firstChild);
      assert.ok(text);
      text.data = ".a { color: green; }";
      await flush();
      assert.equal(watcher.count(), 2);
    } finally {
      watcher.stop();
      style.remove();
    }
  });

  test("a sheet arriving or leaving is announced", async () => {
    const watcher = watch();
    try {
      const style = document.createElement("style");
      style.innerHTML = ".b { color: red; }";
      document.head.appendChild(style);
      await flush();
      assert.equal(watcher.count(), 1);

      style.remove();
      await flush();
      assert.equal(watcher.count(), 2);

      const link = document.createElement("link");
      link.setAttribute("rel", "stylesheet");
      link.setAttribute("href", "/late.css");
      document.head.appendChild(link);
      await flush();
      assert.equal(watcher.count(), 3);

      // A `<link>` says nothing while it is in flight, and everything when it
      // lands: the panel that mounted before its own stylesheet arrived is
      // otherwise wrong forever.
      link.dispatchEvent(new window.Event("load"));
      assert.equal(watcher.count(), 4);

      link.remove();
    } finally {
      watcher.stop();
    }
  });

  test("a burst of rewrites in one tick is one announcement", async () => {
    const style = document.createElement("style");
    style.innerHTML = ".c { color: red; }";
    document.head.appendChild(style);
    const watcher = watch();
    try {
      style.innerHTML = ".c { color: blue; }";
      style.innerHTML = ".c { color: green; }";
      style.innerHTML = ".c { color: black; }";
      await flush();
      assert.equal(watcher.count(), 1, "the panel restyles once for the value it ended on");
    } finally {
      watcher.stop();
      style.remove();
    }
  });

  test("the rest of the head is not a stylesheet", async () => {
    const watcher = watch();
    try {
      const meta = document.createElement("meta");
      meta.setAttribute("name", "description");
      document.head.appendChild(meta);
      await flush();

      meta.setAttribute("content", "a panel");
      const title = document.createElement("title");
      title.textContent = "a page";
      document.head.appendChild(title);
      await flush();

      // A `<link>` that carries no rules: a preload is a link, and it even
      // fires `load` when it lands, but only `rel="stylesheet"` dresses
      // anything.
      const preload = document.createElement("link");
      preload.setAttribute("rel", "preload");
      preload.setAttribute("href", "/font.woff2");
      document.head.appendChild(preload);
      await flush();
      preload.dispatchEvent(new window.Event("load"));

      assert.equal(watcher.count(), 0);
      meta.remove();
      title.remove();
      preload.remove();
    } finally {
      watcher.stop();
    }
  });

  test("one observer serves every watcher, and outlives all but the last", async () => {
    const style = document.createElement("style");
    style.innerHTML = ".d { color: red; }";
    document.head.appendChild(style);
    const first = watch();
    const second = watch();
    try {
      style.innerHTML = ".d { color: blue; }";
      await flush();
      assert.equal(first.count(), 1);
      assert.equal(second.count(), 1);

      first.stop();
      // Idempotent: a portal disposed twice must not take the observer down
      // while somebody is still watching through it.
      first.stop();

      style.innerHTML = ".d { color: green; }";
      await flush();
      assert.equal(first.count(), 1, "the one that left hears nothing more");
      assert.equal(second.count(), 2, "the one still watching does");

      second.stop();
      style.innerHTML = ".d { color: black; }";
      await flush();
      assert.equal(second.count(), 2, "and the last one out stops the observer");
    } finally {
      first.stop();
      second.stop();
      style.remove();
    }
  });

  describe("in theming mode", () => {
    /**
     * A `<style>` in the head, and its sheet, for a test to edit through the
     * CSSOM.
     *
     * @param {string} css
     * @returns {{ style: HTMLStyleElement, sheet: CSSStyleSheet }}
     */
    function addSheet(css) {
      const style = document.createElement("style");
      style.textContent = css;
      document.head.appendChild(style);
      const sheet = style.sheet;
      assert.ok(sheet);
      return { style, sheet };
    }

    test("a rule edited through the CSSOM is announced at the next read", async (t) => {
      t.mock.timers.enable({ apis: ["setInterval"] });
      const { style, sheet } = addSheet(".e { color: red; }");
      await flush();
      const watcher = watch();
      const stopTheming = enableThemingMode({ interval: 100 });
      try {
        // What the developer tools do to a declaration: the rule object is
        // written, and the `<style>` element's text is left as it was.
        const rule = /** @type {CSSStyleRule} */ (sheet.cssRules[0]);
        rule.style.setProperty("color", "blue");
        await flush();
        assert.equal(watcher.count(), 0, "no observer reports a CSSOM write");
        t.mock.timers.tick(100);
        assert.equal(watcher.count(), 1);

        sheet.insertRule(".f { color: green; }", 1);
        t.mock.timers.tick(100);
        assert.equal(watcher.count(), 2);

        sheet.deleteRule(1);
        t.mock.timers.tick(100);
        assert.equal(watcher.count(), 3);

        t.mock.timers.tick(500);
        assert.equal(watcher.count(), 3, "rules that stayed the same are not announced");
      } finally {
        stopTheming();
        watcher.stop();
        style.remove();
      }
    });

    test("without it, a CSSOM write stays unseen", async (t) => {
      t.mock.timers.enable({ apis: ["setInterval"] });
      const { style, sheet } = addSheet(".g { color: red; }");
      await flush();
      const watcher = watch();
      try {
        const rule = /** @type {CSSStyleRule} */ (sheet.cssRules[0]);
        rule.style.setProperty("color", "blue");
        await flush();
        t.mock.timers.tick(1000);
        assert.equal(watcher.count(), 0);
      } finally {
        watcher.stop();
        style.remove();
      }
    });

    test("an edit the observer reported is not announced again by the next read", async (t) => {
      t.mock.timers.enable({ apis: ["setInterval"] });
      const { style } = addSheet(".h { color: red; }");
      await flush();
      const watcher = watch();
      const stopTheming = enableThemingMode({ interval: 100 });
      try {
        style.textContent = ".h { color: blue; }";
        await flush();
        assert.equal(watcher.count(), 1);
        t.mock.timers.tick(100);
        assert.equal(watcher.count(), 1, "the panel restyles once for one edit");
      } finally {
        stopTheming();
        watcher.stop();
        style.remove();
      }
    });

    test("it stays on until every caller has turned it off", async (t) => {
      t.mock.timers.enable({ apis: ["setInterval"] });
      const { style, sheet } = addSheet(".i { color: red; }");
      await flush();
      const watcher = watch();
      const stopFirst = enableThemingMode({ interval: 100 });
      const stopSecond = enableThemingMode({ interval: 100 });
      try {
        const rule = /** @type {CSSStyleRule} */ (sheet.cssRules[0]);
        stopFirst();
        // Idempotent: the first caller turning it off twice must not take
        // the second caller's request with it.
        stopFirst();
        rule.style.setProperty("color", "blue");
        t.mock.timers.tick(100);
        assert.equal(watcher.count(), 1, "the second caller still has it on");

        stopSecond();
        rule.style.setProperty("color", "green");
        t.mock.timers.tick(1000);
        assert.equal(watcher.count(), 1, "and the last one out stops the reads");
      } finally {
        stopFirst();
        stopSecond();
        watcher.stop();
        style.remove();
      }
    });

    test("a caller asking for a shorter interval keeps an edit not yet read", async (t) => {
      t.mock.timers.enable({ apis: ["setInterval"] });
      const { style, sheet } = addSheet(".k { color: red; }");
      await flush();
      const watcher = watch();
      const stopSlow = enableThemingMode({ interval: 1000 });
      let stopFast = () => {};
      try {
        const rule = /** @type {CSSStyleRule} */ (sheet.cssRules[0]);
        rule.style.setProperty("color", "blue");
        stopFast = enableThemingMode({ interval: 100 });
        t.mock.timers.tick(100);
        assert.equal(watcher.count(), 1);
      } finally {
        stopFast();
        stopSlow();
        watcher.stop();
        style.remove();
      }
    });

    test("a sheet switched off is announced", async (t) => {
      t.mock.timers.enable({ apis: ["setInterval"] });
      const { style, sheet } = addSheet(".l { color: red; }");
      await flush();
      const watcher = watch();
      const stopTheming = enableThemingMode({ interval: 100 });
      try {
        // The developer tools' checkbox on a whole sheet: no rule's text
        // changes, only whether the sheet applies.
        sheet.disabled = true;
        t.mock.timers.tick(100);
        assert.equal(watcher.count(), 1);
      } finally {
        stopTheming();
        watcher.stop();
        style.remove();
      }
    });

    test("a rule edited in an imported sheet is announced", async (t) => {
      t.mock.timers.enable({ apis: ["setInterval"] });
      const { style, sheet } = addSheet("@import url('data:text/css,'); .m { color: red; }");
      await flush();
      const imported = /** @type {CSSImportRule} */ (sheet.cssRules[0]).styleSheet;
      assert.ok(imported);
      const watcher = watch();
      const stopTheming = enableThemingMode({ interval: 100 });
      try {
        // The `@import` rule's own text is the same before and after.
        imported.insertRule(".n { color: blue; }", 0);
        t.mock.timers.tick(100);
        assert.equal(watcher.count(), 1);
      } finally {
        stopTheming();
        watcher.stop();
        style.remove();
      }
    });

    test("a sheet that hides its rules is read without throwing", async (t) => {
      t.mock.timers.enable({ apis: ["setInterval"] });
      const { style, sheet } = addSheet(".o { color: red; }");
      await flush();
      // What a sheet from another origin served without CORS does.
      Object.defineProperty(sheet, "cssRules", {
        get() {
          throw new window.DOMException("cross-origin", "SecurityError");
        },
      });
      const watcher = watch();
      const stopTheming = enableThemingMode({ interval: 100 });
      try {
        t.mock.timers.tick(300);
        assert.equal(watcher.count(), 0);
      } finally {
        stopTheming();
        watcher.stop();
        style.remove();
      }
    });

    test("an interval that is not a positive number does not stop the reads", async (t) => {
      t.mock.timers.enable({ apis: ["setInterval"] });
      const { style, sheet } = addSheet(".p { color: red; }");
      await flush();
      const watcher = watch();
      const stopFirst = enableThemingMode({ interval: 100 });
      const stopSecond = enableThemingMode({ interval: 0 });
      const stopThird = enableThemingMode({ interval: Number.NaN });
      try {
        const rule = /** @type {CSSStyleRule} */ (sheet.cssRules[0]);
        rule.style.setProperty("color", "blue");
        t.mock.timers.tick(100);
        assert.equal(watcher.count(), 1);
      } finally {
        stopThird();
        stopSecond();
        stopFirst();
        watcher.stop();
        style.remove();
      }
    });

    test("a caller asking for a shorter interval announces no edit nobody made", async (t) => {
      t.mock.timers.enable({ apis: ["setInterval"] });
      const { style } = addSheet(".q { color: red; }");
      await flush();
      const watcher = watch();
      const stopSlow = enableThemingMode({ interval: 1000 });
      const stopFast = enableThemingMode({ interval: 100 });
      try {
        t.mock.timers.tick(1000);
        assert.equal(watcher.count(), 0);
      } finally {
        stopFast();
        stopSlow();
        watcher.stop();
        style.remove();
      }
    });

    test("a panel that starts watching hears the edits after it, not before", async (t) => {
      t.mock.timers.enable({ apis: ["setInterval"] });
      const { style, sheet } = addSheet(".j { color: red; }");
      await flush();
      const stopTheming = enableThemingMode({ interval: 100 });
      let watcher = null;
      try {
        const rule = /** @type {CSSStyleRule} */ (sheet.cssRules[0]);
        rule.style.setProperty("color", "blue");
        t.mock.timers.tick(100);
        // A panel mounted after the edit reads the rules as they are when it
        // mounts, so the edit is no change to announce to it. The reads start
        // from there, since nothing was listening before.
        watcher = watch();
        t.mock.timers.tick(100);
        assert.equal(watcher.count(), 0);

        rule.style.setProperty("color", "green");
        t.mock.timers.tick(100);
        assert.equal(watcher.count(), 1);
      } finally {
        stopTheming();
        watcher?.stop();
        style.remove();
      }
    });
  });

  test("a sheet whose rules all start from classes is announced with them", async () => {
    // What a styling library writes as the elements it dresses arrive, a
    // keyboard's when the keyboard opens. Only a panel the classes reach
    // restyles, so the announcement has to name them, for a sheet arriving,
    // rewritten, and leaving.
    /** @type {(ReadonlySet<string> | null)[]} */
    const heard = [];
    const stop = watchDocumentStyles((scope) => heard.push(scope));
    const style = document.createElement("style");
    try {
      style.innerHTML =
        ".kb { color: red; } .kb:active, .kb[data-xr-active] > .cap { color: blue; }" +
        " @media (min-width: 1px) { .row + .row { margin: 1px; } }";
      document.head.appendChild(style);
      await flush();
      style.innerHTML = ".keys { color: green; }";
      await flush();
      style.remove();
      await flush();
      assert.deepEqual(
        heard.map((scope) => scope && [...scope].sort()),
        [["kb", "row"], ["kb", "keys", "row"], ["keys"]],
        "what it styled when it arrived, before and after the rewrite, and when it left",
      );
    } finally {
      style.remove();
      stop();
    }
  });

  test("a sheet with a rule that starts anywhere else is announced with no scope", async () => {
    /** @type {(ReadonlySet<string> | null)[]} */
    const heard = [];
    const stop = watchDocumentStyles((scope) => heard.push(scope));
    /** @type {HTMLStyleElement[]} */
    const styles = [];
    try {
      for (const text of [
        ".kb { color: red; } body .kb { color: blue; }",
        ".kb { animation: spin 1s; } @keyframes spin { to { opacity: 0; } }",
        ":not(.kb) { color: red; }",
        // A quoted bracket hides the comma before `.b` from a reader that
        // counts brackets, which would scope this to `a` alone.
        '.a[data-label="("], .b { color: red; }',
      ]) {
        const style = document.createElement("style");
        style.innerHTML = text;
        document.head.appendChild(style);
        styles.push(style);
        await flush();
      }
      assert.deepEqual(heard, [null, null, null, null]);
    } finally {
      for (const style of styles) {
        style.remove();
      }
      stop();
    }
  });

  test("a selector starts from the class its first compound names", () => {
    assert.equal(leadingClass(".a"), "a");
    assert.equal(leadingClass("div.a:hover > .b"), "a");
    assert.equal(leadingClass(".a + .b ~ c"), "a");
    assert.equal(leadingClass(".class_x1-2[data-xr-active]::before"), "class_x1-2");
    assert.equal(leadingClass("[data-k].a"), "a");
    assert.equal(leadingClass("div .a"), null, "the class is on a descendant");
    assert.equal(leadingClass(":not(.a)"), null, "inside a pseudo-class");
    assert.equal(leadingClass(":is(.a, .b)"), null);
    assert.equal(leadingClass(".kbé"), null, "a name that goes on past ASCII is not read");
    assert.equal(leadingClass(".a.b#c"), "a");
    assert.equal(leadingClass("*"), null);
  });

  test("a sheet that arrives and leaves in one flush styled nothing", async () => {
    // A component that mounts and fails in the same tick subscribes and
    // unsubscribes its classes before the observer reports either. No style
    // was ever worked out from the sheet, so nothing restyles.
    /** @type {(ReadonlySet<string> | null)[]} */
    const heard = [];
    const stop = watchDocumentStyles((scope) => heard.push(scope));
    try {
      const style = document.createElement("style");
      style.innerHTML = ".gone { color: red; }";
      document.head.appendChild(style);
      style.remove();
      await flush();
      assert.deepEqual(
        heard.map((scope) => scope && [...scope]),
        [[]],
      );
    } finally {
      stop();
    }
  });

  test("followUserActions rewrites the rules with no panel, and keeps them for one", () => {
    // A page whose elements the browser draws into a texture sets the hover
    // flag itself, with no panel watching the styles.
    const style = document.createElement("style");
    style.innerHTML = ".fu { color: rgb(0, 0, 0); } .fu:hover { color: rgb(255, 0, 0); }";
    document.head.appendChild(style);
    const element = document.createElement("div");
    element.className = "fu";
    element.setAttribute("data-xr-hover", "");
    document.body.appendChild(element);
    const sheet = style.sheet;
    assert.ok(sheet);
    const rule = /** @type {CSSStyleRule} */ (sheet.cssRules[1]);
    const stopFollowing = followUserActions();
    let stopPanel = () => {};
    try {
      assert.equal(window.getComputedStyle(element).color, "rgb(255, 0, 0)");
      stopPanel = watchDocumentStyles(() => {});
      stopFollowing();
      assert.equal(rule.selectorText, ".fu:is(:hover, [data-xr-hover])", "a panel still watches");
      stopPanel();
      assert.equal(rule.selectorText, ".fu:hover", "the page gets its own rule back");
    } finally {
      stopFollowing();
      stopPanel();
      element.remove();
      style.remove();
      forgetComputedStyles();
    }
  });

  test("a page's :hover rule answers the hover flag while a panel watches", async () => {
    const style = document.createElement("style");
    style.innerHTML = ".hv { color: rgb(0, 0, 0); } .hv:hover { color: rgb(255, 0, 0); }";
    document.head.appendChild(style);
    const element = document.createElement("div");
    element.className = "hv";
    element.setAttribute("data-xr-hover", "");
    document.body.appendChild(element);
    const sheet = style.sheet;
    assert.ok(sheet);
    const rule = /** @type {CSSStyleRule} */ (sheet.cssRules[1]);
    const watcher = watch();
    let stopped = false;
    try {
      assert.equal(window.getComputedStyle(element).color, "rgb(255, 0, 0)");
      // The rewrite is the panel's own doing, not an edit to announce.
      await flush();
      assert.equal(watcher.count(), 0);
      watcher.stop();
      stopped = true;
      assert.equal(rule.selectorText, ".hv:hover", "the page gets its own rule back");
      forgetComputedStyles();
      assert.equal(window.getComputedStyle(element).color, "rgb(0, 0, 0)");
    } finally {
      if (!stopped) {
        watcher.stop();
      }
      element.remove();
      style.remove();
    }
  });

  test("a sheet that arrives later has its :hover rules rewritten, and says what they style", async () => {
    /** @type {(ReadonlySet<string> | null)[]} */
    const heard = [];
    const stop = watchDocumentStyles((scope) => heard.push(scope));
    const element = document.createElement("div");
    element.className = "late";
    element.setAttribute("data-xr-active", "");
    document.body.appendChild(element);
    const style = document.createElement("style");
    try {
      style.innerHTML = ".late:active { color: rgb(0, 128, 0); }";
      document.head.appendChild(style);
      await flush();
      assert.equal(window.getComputedStyle(element).color, "rgb(0, 128, 0)");
      assert.deepEqual(
        heard.map((scope) => scope && [...scope]),
        [["late"]],
      );
      // A library that rewrites its sheet gets new rules, rewritten too.
      style.innerHTML = ".late:active { color: rgb(0, 0, 255); }";
      await flush();
      assert.equal(window.getComputedStyle(element).color, "rgb(0, 0, 255)");
    } finally {
      stop();
      element.remove();
      style.remove();
    }
  });

  test("a justdom stylesheet's :hover rule stays rewritten as its signal changes", async () => {
    const color = Signal.of("rgb(255, 0, 0)");
    /** @type {string[]} */
    const names = [];
    const subscription =
      stylesheet`.${CLASS_NAME}:hover { color: ${toObservable(color)}; }`.subscribe((name) =>
        names.push(name),
      );
    const element = document.createElement("div");
    element.className = names[0];
    element.setAttribute("data-xr-hover", "");
    document.body.appendChild(element);
    const watcher = watch();
    try {
      assert.equal(window.getComputedStyle(element).color, "rgb(255, 0, 0)");
      // justdom writes the new text into the same <style>, which gives it a
      // new sheet, with a :hover rule the panel has not rewritten yet.
      color.set("rgb(0, 0, 255)");
      await flush();
      forgetComputedStyles();
      assert.equal(window.getComputedStyle(element).color, "rgb(0, 0, 255)");
      assert.equal(watcher.count(), 1, "the edit is announced, once");
    } finally {
      watcher.stop();
      subscription.unsubscribe();
      element.remove();
    }
  });

  test("theming mode does not take the rewrite for an edit", async () => {
    const style = document.createElement("style");
    style.innerHTML = ".tm:hover { color: red; }";
    document.head.appendChild(style);
    const watcher = watch();
    const stopTheming = enableThemingMode({ interval: 5 });
    try {
      await new Promise((resolve) => setTimeout(resolve, 30));
      assert.equal(watcher.count(), 0);
      // A rule added through the CSSOM is rewritten at the next read.
      const sheet = style.sheet;
      assert.ok(sheet);
      sheet.insertRule(".tm2:hover { color: blue; }", 1);
      await new Promise((resolve) => setTimeout(resolve, 30));
      assert.equal(watcher.count(), 1);
      assert.equal(
        /** @type {CSSStyleRule} */ (sheet.cssRules[1]).selectorText,
        ".tm2:is(:hover, [data-xr-hover])",
      );
    } finally {
      stopTheming();
      watcher.stop();
      style.remove();
    }
  });
});

/**
 * Stand `sheets` in for the document's adopted sheets while `fn` runs.
 *
 * @param {unknown[]} sheets
 * @param {() => void} fn
 * @returns {void}
 */
function withAdopted(sheets, fn) {
  const adopted = Object.getOwnPropertyDescriptor(document, "adoptedStyleSheets");
  Object.defineProperty(document, "adoptedStyleSheets", { configurable: true, value: sheets });
  try {
    fn();
  } finally {
    if (adopted) {
      Object.defineProperty(document, "adoptedStyleSheets", adopted);
    } else {
      delete (/** @type {any} */ (document).adoptedStyleSheets);
    }
  }
}

/**
 * @returns {string[] | null}
 */
function reach() {
  const names = getSiblingReach();
  return names && [...names].sort();
}

/**
 * A `matchMedia` whose lists flip when told to, since jsdom has none, and a
 * `requestAnimationFrame` whose frame comes when the flips are done. A flip
 * dispatches each list's `change` in a task of its own, as a browser does
 * in its rendering step, which then runs the frame callbacks.
 *
 * @returns {{ listening: () => string[], flip: (part: string) => Promise<void>, restore: () => void }}
 */
function fakeMatchMedia() {
  /** @type {FrameRequestCallback[]} */
  let frames = [];
  Object.defineProperty(globalThis, "requestAnimationFrame", {
    value: (/** @type {FrameRequestCallback} */ callback) => frames.push(callback),
    configurable: true,
    writable: true,
  });
  /** @type {Map<string, EventTarget & { media: string, matches: boolean, listeners: number }>} */
  const lists = new Map();
  Object.defineProperty(globalThis, "matchMedia", {
    value: (/** @type {string} */ media) => {
      const list = Object.assign(new window.EventTarget(), { media, matches: false, listeners: 0 });
      const add = list.addEventListener.bind(list);
      const remove = list.removeEventListener.bind(list);
      list.addEventListener = (type, listener) => {
        list.listeners += 1;
        add(type, listener);
      };
      list.removeEventListener = (type, listener) => {
        list.listeners -= 1;
        remove(type, listener);
      };
      lists.set(media, list);
      return list;
    },
    configurable: true,
    writable: true,
  });
  return {
    listening: () =>
      [...lists.values()]
        .filter((list) => list.listeners > 0)
        .map((list) => list.media)
        .sort(),
    flip: async (part) => {
      for (const list of lists.values()) {
        if (list.media.includes(part)) {
          await flush();
          list.matches = !list.matches;
          list.dispatchEvent(new window.Event("change"));
        }
      }
      await flush();
      const due = frames;
      frames = [];
      for (const callback of due) {
        callback(0);
      }
    },
    restore: () => {
      // @ts-expect-error -- putting the environment back as jsdom left it.
      delete globalThis.matchMedia;
      // @ts-expect-error -- the same.
      delete globalThis.requestAnimationFrame;
    },
  };
}

describe("watchDocumentStyles, for media conditions", () => {
  const COLOR_SCHEME = "(prefers-color-scheme: dark)";

  test("a condition that flips is announced with the classes under it", async () => {
    // The colour scheme switched, or the window resized across a
    // breakpoint: no rule changed, and which ones apply did.
    const media = fakeMatchMedia();
    const style = document.createElement("style");
    style.innerHTML = "@media (min-width: 600px) { .kbm_wide { color: red; } }";
    document.head.appendChild(style);
    /** @type {(ReadonlySet<string> | null)[]} */
    const heard = [];
    const stop = watchDocumentStyles((scope) => heard.push(scope));
    try {
      await media.flip("600px");
      await flush();
      await media.flip("600px");
      await flush();
      assert.deepEqual(
        heard.map((scope) => scope && [...scope]),
        [["kbm_wide"], ["kbm_wide"]],
      );
    } finally {
      stop();
      style.remove();
      media.restore();
    }
  });

  test("flips in one rendering step are one announcement, scoped by every rule under them", async () => {
    const media = fakeMatchMedia();
    const style = document.createElement("style");
    style.innerHTML =
      "@media (min-width: 600px) { .kbm_a { color: red; } }" +
      " @media (min-width: 900px) { .kbm_b { color: red; } }" +
      " @media (prefers-color-scheme: dark) { body { color: white; } }";
    document.head.appendChild(style);
    /** @type {(ReadonlySet<string> | null)[]} */
    const heard = [];
    const stop = watchDocumentStyles((scope) => heard.push(scope));
    try {
      await media.flip("min-width");
      await flush();
      await media.flip("dark");
      await flush();
      assert.deepEqual(
        heard.map((scope) => scope && [...scope].sort()),
        [["kbm_a", "kbm_b"], null],
        "one for the resize, and a whole restyle for a rule from a tag",
      );
    } finally {
      stop();
      style.remove();
      media.restore();
    }
  });

  test("a sheet's own media, and a condition nested in another rule, are followed", async () => {
    const media = fakeMatchMedia();
    const sheetWide = document.createElement("style");
    sheetWide.setAttribute("media", "print");
    sheetWide.innerHTML = ".kbm_c { color: red; }";
    const nested = document.createElement("style");
    nested.innerHTML =
      "@supports (display: grid) { @media (hover: none) { .kbm_d { color: red; } } }";
    document.head.append(sheetWide, nested);
    // A browser reflects the attribute into the sheet's media list, and
    // jsdom leaves the list out.
    Object.defineProperty(sheetWide.sheet, "media", { value: { mediaText: "print" } });
    /** @type {(ReadonlySet<string> | null)[]} */
    const heard = [];
    const stop = watchDocumentStyles((scope) => heard.push(scope));
    try {
      assert.deepEqual(media.listening(), [
        "(hover: none)",
        "(prefers-color-scheme: dark)",
        "print",
      ]);
      await media.flip("print");
      await flush();
      await media.flip("hover");
      await flush();
      assert.deepEqual(
        heard.map((scope) => scope && [...scope]),
        [null, ["kbm_d"]],
        "a whole sheet's condition names no class",
      );
    } finally {
      stop();
      sheetWide.remove();
      nested.remove();
      media.restore();
    }
  });

  test("the colour scheme is followed with no rule naming it, and restyles everything", async () => {
    // `light-dark()`, `color-scheme` and `Canvas` answer the scheme from a
    // rule whose text never names it.
    const media = fakeMatchMedia();
    const style = document.createElement("style");
    style.innerHTML = ".kbm_f { color: red; }";
    document.head.appendChild(style);
    /** @type {(ReadonlySet<string> | null)[]} */
    const heard = [];
    const stop = watchDocumentStyles((scope) => heard.push(scope));
    try {
      await media.flip("prefers-color-scheme");
      assert.deepEqual(heard, [null]);
    } finally {
      stop();
      style.remove();
      media.restore();
    }
  });

  test("a condition is followed while a rule names it and a panel watches", async () => {
    const media = fakeMatchMedia();
    const style = document.createElement("style");
    style.innerHTML = "@media (min-width: 600px) { .kbm_e { color: red; } }";
    /** @type {(ReadonlySet<string> | null)[]} */
    const heard = [];
    const stop = watchDocumentStyles((scope) => heard.push(scope));
    try {
      assert.deepEqual(media.listening(), [COLOR_SCHEME], "nothing names one yet");
      document.head.appendChild(style);
      await flush();
      assert.deepEqual(
        media.listening(),
        ["(min-width: 600px)", COLOR_SCHEME],
        "a sheet arrived with one",
      );
      style.innerHTML = ".kbm_e { color: red; }";
      await flush();
      assert.deepEqual(media.listening(), [COLOR_SCHEME], "and its rule was rewritten without it");
      style.innerHTML = "@media (min-width: 600px) { .kbm_e { color: red; } }";
      await flush();
      stop();
      assert.deepEqual(media.listening(), [], "the last panel stopped watching");
      heard.length = 0;
      await media.flip("600px");
      await flush();
      assert.deepEqual(heard, [], "so a flip after that is not heard");
    } finally {
      stop();
      style.remove();
      media.restore();
    }
  });
});

describe("getSiblingReach", () => {
  test("every attribute reaches the siblings while no panel watches", () => {
    assert.equal(getSiblingReach(), null);
  });

  test("names what the document's sibling rules select on, and nothing else", async () => {
    const watcher = watch();
    const style = document.createElement("style");
    try {
      assert.deepEqual(reach(), []);

      style.innerHTML = ".row { color: red; } .row[data-on] > .label { color: blue; }";
      document.head.appendChild(style);
      await flush();
      assert.deepEqual(reach(), [], "no sibling combinator, so nothing reaches a sibling");

      style.innerHTML = ".row[data-on] + .row { color: blue; }";
      await flush();
      assert.deepEqual(reach(), ["class", "data-on"]);
    } finally {
      style.remove();
      watcher.stop();
    }
  });

  test("a rule inserted through the CSSOM, which nothing announces, is read", () => {
    const watcher = watch();
    const style = document.createElement("style");
    style.innerHTML = ".row { color: red; }";
    document.head.appendChild(style);
    try {
      assert.deepEqual(reach(), []);
      /** @type {CSSStyleSheet} */ (style.sheet).insertRule("[data-open] ~ .panel { color: red; }");
      assert.deepEqual(reach(), ["class", "data-open"]);
    } finally {
      style.remove();
      watcher.stop();
    }
  });

  test("a rule nested in another, or inside :has(), reaches through its names", () => {
    const watcher = watch();
    try {
      // jsdom parses no nesting, so the sheet is one as Chromium reads it.
      withAdopted(
        [
          {
            cssRules: [
              { selectorText: ".list", cssRules: [{ selectorText: "& [data-x] ~ li" }] },
              { selectorText: ".a:has(+ [data-y])" },
              { selectorText: "input:checked + label, .plain" },
            ],
          },
        ],
        () => {
          assert.deepEqual(reach(), ["checked", "class", "data-x", "data-xr-checked", "data-y"]);
        },
      );
    } finally {
      watcher.stop();
    }
  });

  for (const [name, layered] of [
    ["", false],
    [" behind an `@layer` statement", true],
  ]) {
    test(`a \`<style>\` whose import${name} lands after it was read is read again on its load`, async () => {
      const watcher = watch();
      const style = document.createElement("style");
      style.textContent = "@import url('data:text/css,'); .row { color: red; }";
      document.head.appendChild(style);
      await flush();
      const sheet = /** @type {CSSStyleSheet} */ (style.sheet);
      if (layered) {
        // jsdom drops `@layer` statements, so the sheet the load reads is
        // given one in front of its import, as Tailwind's output has.
        const rules = [{ nameList: ["theme", "base"] }, ...sheet.cssRules];
        Object.defineProperty(style, "sheet", { value: { cssRules: rules } });
      }
      try {
        assert.deepEqual(reach(), []);
        // The import 's rules arriving, which moves no count of the sheet's own.
        const imported = /** @type {CSSImportRule} */ (sheet.cssRules[0]).styleSheet;
        assert.ok(imported);
        imported.insertRule("[data-open] ~ li { color: red; }", 0);
        style.dispatchEvent(new window.Event("load"));
        assert.deepEqual(reach(), ["data-open"]);
      } finally {
        style.remove();
        watcher.stop();
      }
    });
  }

  test("a sheet that cannot be read is tried once until the next announcement", async () => {
    const watcher = watch();
    const style = document.createElement("style");
    let tries = 0;
    const unreadable = {
      get cssRules() {
        tries += 1;
        throw new DOMException("cross-origin", "SecurityError");
      },
    };
    try {
      withAdopted([unreadable], () => {
        assert.equal(getSiblingReach(), null);
        const after = tries;
        assert.equal(getSiblingReach(), null);
        assert.equal(tries, after, "a second read throws nothing");
      });
      // An announcement, after which every sheet is tried again: a
      // same-origin `<link>` that threw while it loaded is readable now.
      style.textContent = ".row { color: red; }";
      document.head.appendChild(style);
      await flush();
      const before = tries;
      withAdopted([unreadable], () => {
        assert.equal(getSiblingReach(), null);
      });
      assert.ok(tries > before);
    } finally {
      style.remove();
      watcher.stop();
    }
  });

  test("a sheet whose rules cannot be read, or a pseudo-class with no name, reaches all", () => {
    const watcher = watch();
    try {
      const unreadable = {
        get cssRules() {
          throw new DOMException("cross-origin", "SecurityError");
        },
      };
      withAdopted([unreadable], () => {
        assert.equal(getSiblingReach(), null);
      });
      withAdopted([{ cssRules: [{ selectorText: "input:disabled + label" }] }], () => {
        assert.equal(getSiblingReach(), null);
      });
    } finally {
      watcher.stop();
    }
  });
});

describe("getStructuralReach", () => {
  // The moved child every case asks about: a row of a list.
  const list = document.createElement("div");
  list.className = "list";
  const row = document.createElement("div");
  row.className = "row";
  list.append(row);
  const reachOfRow = () => structuralReachOf(getStructuralReach(), row);

  test("a moved child restyles its subtree while no panel watches", () => {
    assert.equal(reachOfRow(), "subtree");
  });

  /**
   * @param {string} css
   * @returns {Promise<"own" | "subtree">}
   */
  async function reachWith(css) {
    const watcher = watch();
    const style = document.createElement("style");
    style.textContent = css;
    document.head.appendChild(style);
    await flush();
    try {
      return reachOfRow();
    } finally {
      style.remove();
      watcher.stop();
    }
  }

  test("a stripe that only paints the row restyles the row alone", async () => {
    assert.equal(await reachWith(".row { color: red; }"), "own", "no position rule at all");
    assert.equal(
      await reachWith(".list > .row:nth-child(even) { background-color: rgb(1, 2, 3); }"),
      "own",
    );
    assert.equal(await reachWith(".row:first-child { border-top-color: transparent; }"), "own");
    assert.equal(await reachWith(".row ~ .row:hover { background-color: red; }"), "own");
  });

  test("a stripe that inherits, lays out, or picks a descendant restyles the subtree", async () => {
    for (const css of [
      ".row:nth-child(odd) { color: red; }",
      ".row:last-child { font-weight: 700; }",
      ".row:nth-child(even) .ts { background-color: red; }",
      ".row + .row { margin-top: 4px; }",
      ".row:nth-child(even) { --tint: red; }",
      '.row:nth-child(even)::before { content: "x"; }',
    ]) {
      assert.equal(await reachWith(css), "subtree", css);
    }
  });

  test("a value that reads the row's place counts as a position test", async () => {
    assert.equal(
      await reachWith(".row { background-color: hsl(calc(sibling-index() * 30) 50% 50%); }"),
      "own",
      "a place that only paints the row",
    );
    for (const css of [
      ".row { z-index: calc(2 - sibling-index()); }",
      ".list > .row { width: calc(100% / sibling-count()); }",
      ".row { --hue: sibling-index(); }",
      ".row::before { width: calc(sibling-index() * 1px); }",
      ".row { background-color: hsl(sibling-index() 50% 50%); } .ts { background-color: inherit; }",
    ]) {
      assert.equal(await reachWith(css), "subtree", css);
    }
    assert.equal(
      await reachWith(".row { color: red; } .bar { z-index: sibling-index(); }"),
      "own",
      "a bar's place is no row's",
    );
  });

  test("a summary in a details, or an inline place, restyles the subtree whatever the sheets say", async () => {
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    details.append(summary);
    const watcher = watch();
    try {
      assert.equal(structuralReachOf(getStructuralReach(), summary), "subtree");
      assert.equal(structuralReachOf(getStructuralReach(), row), "own");
      const placed = document.createElement("p");
      placed.setAttribute("style", "position: relative; z-index: calc(3 - sibling-index())");
      assert.equal(structuralReachOf(getStructuralReach(), placed), "subtree", "inline");
    } finally {
      watcher.stop();
    }
  });

  test("a wide rule restyles the subtree only of a child it could be about", async () => {
    const bar = document.createElement("div");
    bar.className = "bar";
    const css =
      ".row:nth-child(even) { background-color: red; } .chart .bar:nth-child(2) .label { color: red; }";
    const watcher = watch();
    const style = document.createElement("style");
    style.textContent = css;
    document.head.appendChild(style);
    await flush();
    try {
      assert.equal(reachOfRow(), "own", "a log row is no chart bar");
      assert.equal(
        structuralReachOf(getStructuralReach(), bar),
        "subtree",
        "a bar picks its label by position",
      );
    } finally {
      style.remove();
      watcher.stop();
    }
    for (const other of [
      "li:nth-child(odd)::marker { color: red; }",
      "input:checked + label { font-weight: 700; }",
    ]) {
      assert.equal(
        await reachWith(`.row:nth-child(even) { background-color: red; } ${other}`),
        "own",
        other,
      );
    }
    assert.equal(
      await reachWith(
        ".row:nth-child(even) { background-color: red; } :nth-child(2) { color: red; }",
      ),
      "subtree",
      "a position test any element can be the subject of",
    );
  });

  test("a position test or sibling combinator inside a pseudo-class's argument reaches every child", async () => {
    for (const css of [
      ":is(.row + .row) .ts { color: red; }",
      ":where(.row ~ .row) > .ts { color: red; }",
      ".list:not(:has(> .row + .row + .row)) .ts { color: red; }",
      ".ts:is(.row:nth-child(even) *) { color: red; }",
      ".ts:not(.row:nth-child(even) .ts) { color: red; }",
    ]) {
      assert.equal(await reachWith(css), "subtree", css);
    }
    // Nesting, which jsdom cannot parse: `.row + .row { .ts { … } }` and
    // `.row + .row { & { … } }` resolve to `:is(.row + .row) …`.
    const watcher = watch();
    try {
      for (const [index, nested] of [".ts", "&"].entries()) {
        withAdopted(
          [
            ...Array.from({ length: index }, () => ({ cssRules: [] })),
            {
              cssRules: [
                {
                  selectorText: ".row + .row",
                  style: block({}),
                  cssRules: [{ selectorText: nested, style: block({ color: "red" }) }],
                },
              ],
            },
          ],
          () => assert.equal(reachOfRow(), "subtree", nested),
        );
      }
    } finally {
      watcher.stop();
    }
  });

  test("a position test inside :has() restyles every child's subtree", async () => {
    assert.equal(await reachWith(".panel:has(> .bar:first-child) { color: red; }"), "subtree");
    assert.equal(await reachWith(".panel:has(.bar + .bar) { color: red; }"), "subtree");
    assert.equal(await reachWith(".panel:has(.bar) { color: red; }"), "own");
  });

  test("a rule that inherits a stripe's property explicitly restyles the subtree", async () => {
    const stripe = ".row:nth-child(even) { background-color: red; }";
    assert.equal(
      await reachWith(`${stripe} .row > span { background-color: inherit; }`),
      "subtree",
    );
    assert.equal(
      await reachWith(`${stripe} .row > span { border-top-color: inherit; }`),
      "own",
      "an inherit of a property no stripe sets",
    );
    assert.equal(await reachWith(`${stripe} .row > span { all: inherit; }`), "subtree");
    const border = ".row:nth-child(even) { border-top-color: red; }";
    for (const inherit of [
      "border-block-start-color: inherit",
      "border-inline-start-color: inherit",
      "border-block-color: inherit",
      "border-color: inherit",
      "border: inherit",
    ]) {
      assert.equal(
        await reachWith(`${border} .row > span { ${inherit}; }`),
        "subtree",
        `a shorthand or logical name: ${inherit}`,
      );
    }
    assert.equal(
      await reachWith(`${border} .row > span { color: inherit; }`),
      "own",
      "an inherit of a name with another first word",
    );
  });

  /**
   * A declaration block as the CSSOM gives one, for sheets jsdom cannot
   * parse.
   *
   * @param {Record<string, string>} declarations
   */
  const block = (declarations, cssText = "") => {
    const names = Object.keys(declarations);
    return Object.assign([...names], {
      getPropertyValue: (/** @type {string} */ name) => declarations[name] ?? "",
      cssText,
    });
  };

  test("a shorthand that holds a var() is read off the rule's text", () => {
    // As Chromium hands it over: the longhands named, each reading empty
    // until the `var()` is substituted.
    const pending = (/** @type {string} */ text, /** @type {string[]} */ names) =>
      block(Object.fromEntries(names.map((name) => [name, ""])), text);
    const watcher = watch();
    try {
      for (const [index, [selectorText, style, also]] of /** @type {const} */ ([
        [
          ".row",
          pending("border: calc(sibling-index() * 1px) solid var(--c);", [
            "border-top-width",
            "border-top-style",
            "border-top-color",
          ]),
          null,
        ],
        [
          ".row:nth-child(even)",
          block({ "background-color": "red" }),
          {
            selectorText: ".ts",
            style: pending("background: var(--x, inherit);", ["background-color"]),
          },
        ],
      ]).entries()) {
        withAdopted(
          [
            ...Array.from({ length: index + 3 }, () => ({ cssRules: [] })),
            { cssRules: [{ selectorText, style }, ...(also ? [also] : [])] },
          ],
          () => assert.equal(reachOfRow(), "subtree", selectorText),
        );
      }
    } finally {
      watcher.stop();
    }
  });

  test("declarations nested in an at-rule are held to their rule's checks", () => {
    const watcher = watch();
    try {
      for (const [index, kind] of ["media", "supports"].entries()) {
        withAdopted(
          [
            // Empty sheets give each case its own shape, so that the reach
            // is read again rather than taken from the cache.
            ...Array.from({ length: index }, () => ({ cssRules: [] })),
            {
              cssRules: [
                {
                  selectorText: ".row:nth-child(even)",
                  style: block({ "background-color": "red" }),
                  cssRules: [
                    { conditionText: kind, cssRules: [{ style: block({ color: "red" }) }] },
                  ],
                },
              ],
            },
          ],
          () => assert.equal(reachOfRow(), "subtree", kind),
        );
      }
    } finally {
      watcher.stop();
    }
  });

  test("a position test in an @scope root or limit restyles the subtree", () => {
    const watcher = watch();
    try {
      const scopes = [
        { start: ".row:nth-child(even)" },
        { start: ".list", end: ".row:first-child" },
      ];
      for (const [index, scope] of scopes.entries()) {
        withAdopted(
          [
            // Empty sheets give each case its own shape, so that the reach
            // is read again rather than taken from the cache.
            ...Array.from({ length: index }, () => ({ cssRules: [] })),
            {
              cssRules: [
                {
                  ...scope,
                  cssRules: [
                    { selectorText: ":scope", style: block({ "background-color": "red" }) },
                  ],
                },
              ],
            },
          ],
          () => assert.equal(reachOfRow(), "subtree", JSON.stringify(scope)),
        );
      }
      withAdopted(
        [
          ...Array.from({ length: scopes.length }, () => ({ cssRules: [] })),
          {
            cssRules: [
              {
                start: ".list",
                cssRules: [{ selectorText: ".ts", style: block({ color: "red" }) }],
              },
            ],
          },
        ],
        () => assert.equal(reachOfRow(), "own", "a scope with no position test"),
      );
    } finally {
      watcher.stop();
    }
  });

  test("SVG paint that inherits, and an inherit behind var(), restyle the subtree", async () => {
    for (const property of ["fill", "stroke", "stroke-width", "fill-opacity"]) {
      assert.equal(
        await reachWith(`.row:nth-child(even) { ${property}: red; }`),
        "subtree",
        property,
      );
    }
    const watcher = watch();
    try {
      withAdopted(
        [
          {
            cssRules: [
              { selectorText: ".row:nth-child(even)", style: block({ "background-color": "red" }) },
              { selectorText: ".ts", style: block({ "background-color": "var(--nope, inherit)" }) },
            ],
          },
        ],
        () => assert.equal(reachOfRow(), "subtree"),
      );
    } finally {
      watcher.stop();
    }
  });

  test("a pseudo-element elsewhere in the sheet leaves the stripe narrow", async () => {
    assert.equal(
      await reachWith(
        ".row:nth-child(even) { background-color: red; } input::placeholder { color: gray; } .index li::marker { color: red; }",
      ),
      "own",
    );
  });

  test("a rule inserted through the CSSOM is read at the next ask", () => {
    const watcher = watch();
    const style = document.createElement("style");
    style.textContent = ".row:nth-child(even) { background-color: red; }";
    document.head.appendChild(style);
    try {
      assert.equal(reachOfRow(), "own");
      /** @type {CSSStyleSheet} */ (style.sheet).insertRule(".row:nth-child(odd) { color: red; }");
      assert.equal(reachOfRow(), "subtree");
    } finally {
      style.remove();
      watcher.stop();
    }
  });

  test("a sheet whose rules cannot be read restyles the subtree", () => {
    const watcher = watch();
    try {
      const unreadable = {
        get cssRules() {
          throw new DOMException("cross-origin", "SecurityError");
        },
      };
      withAdopted([unreadable], () => {
        assert.equal(reachOfRow(), "subtree");
      });
    } finally {
      watcher.stop();
    }
  });
});

describe("rulesMention", () => {
  test("finds a name as the DOM spells it, through escapes and case", () => {
    const style = document.createElement("style");
    style.textContent = ".md\\:Flex { color: red; } [Data-Kb-Theme] p { width: var(--kb-width); }";
    document.head.appendChild(style);
    const stop = watchDocumentStyles(() => {});
    try {
      assert.ok(rulesMention(".md:flex"), "an escaped class");
      assert.ok(rulesMention("[data-kb-theme"), "an attribute in any case");
      assert.ok(rulesMention("--kb-width"), "a custom property in a var()");
      assert.ok(!rulesMention(".kb-unnamed"), "a class no rule names");
      assert.ok(!rulesMention("--kb-unread"), "a property no rule reads");
    } finally {
      stop();
      style.remove();
    }
  });

  test("reads the rules again when one is inserted", () => {
    const style = document.createElement("style");
    style.textContent = "p { color: red; }";
    document.head.appendChild(style);
    const stop = watchDocumentStyles(() => {});
    try {
      assert.ok(!rulesMention(".kb-later"), "before");
      /** @type {CSSStyleSheet} */ (style.sheet).insertRule(".kb-later { color: blue; }");
      assert.ok(rulesMention(".kb-later"), "after");
    } finally {
      stop();
      style.remove();
    }
  });

  test("says yes to everything while a sheet cannot be read, or no panel watches", () => {
    const style = document.createElement("style");
    style.textContent = "p { color: red; }";
    document.head.appendChild(style);
    assert.ok(rulesMention(".kb-unnamed"), "with no panel watching");
    const stop = watchDocumentStyles(() => {});
    try {
      assert.ok(!rulesMention(".kb-unnamed"), "readable");
      // A cross-origin sheet with no CORS throws for its rules.
      const other = document.createElement("style");
      other.textContent = "a { color: red; }";
      document.head.appendChild(other);
      Object.defineProperty(other.sheet, "cssRules", {
        configurable: true,
        get: () => {
          throw new DOMException("cross-origin", "SecurityError");
        },
      });
      try {
        assert.ok(rulesMention(".kb-unnamed"), "unreadable");
      } finally {
        other.remove();
      }
    } finally {
      stop();
      style.remove();
    }
  });
});
