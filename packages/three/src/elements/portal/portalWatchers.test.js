/**
 * What a panel does when the page under it changes, as `portalWatchers.js`
 * does it: mutations, scroll, animations, and the restyles that attributes
 * and stylesheets cause.
 */

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { Derived, Effect, Signal, toObservable, UpdateChannel, withChannel } from "justdom-signal";
import { $, attr, children, className, stylesheet, text } from "justdom-core";
import { InteractionContext, InteractionManager } from "../../interactions.js";
import { BUSY_ATTRIBUTE, LOADING_ATTRIBUTE } from "../mirror/mutationRules.js";
import { getComputedStyleCached, getTransformStyle } from "../mirror/styleReads.js";
import { resetMeasuringRangeForTests } from "../mirror/textLayout.js";
import { getPortalRoot } from "./portalRoot.js";
import { objectNodes } from "../../drawOrder.js";
import { installRange } from "../../test/textRange.js";
import { syntheticEvent } from "../../test/events.js";

/**
 * @import {TextWork} from '../textWork.js';
 */

import { enableOutlinesMode, outlinesReport } from "../dev/outlines.js";
import { CameraContext, onCastFrame, RendererContext, runLateFrame } from "../../scene.js";
import { placeAndScale } from "../place.js";
import { flushBatches } from "./portalWatchers.js";
import { KEEP_INK, REBUILD } from "../paint/paintPlan.js";
import { paintBatch } from "../../test/textRuns.js";
import { createSceneHost } from "../../sceneServices.js";
import { textWork } from "../textWork.js";
import { stubCanvas } from "../../test/stubCanvas.js";
import {
  createPortal,
  drain,
  flushFrame,
  nextMacrotask,
  paintEveryBox,
  pump,
  settle,
} from "../../test/portalHarness.js";
import { isRevealNode, makeReveal } from "../reveal.js";
import {
  announceScrollsForTests,
  resetRenderingUpdatesForTests,
  scrollElementBy,
  scrollElementByHand,
} from "../renderingUpdates.js";

describe("createPortal", () => {
  test("mirroring a change asks for the rays to be cast again", async () => {
    const manager = new InteractionManager();
    let updates = 0;
    const originalUpdate = manager.updateIntersections.bind(manager);
    manager.updateIntersections = () => {
      updates += 1;
      originalUpdate();
    };
    const ctx = InteractionContext.set({}, manager);

    const portal = createPortal(ctx);
    portal.addTo(new THREE.Group());

    /** @type {import("justdom-core").Mountable | undefined} */
    let mountable;
    const tree = $("div", [children($("div", [attr("style", () => "cursor: pointer")]))]);
    const subscription = tree.subscribe((value) => {
      mountable = value;
    });
    assert.ok(mountable);
    portal.mount(mountable);

    await settle(portal);

    // A hand pointing at the button that opened a menu is not moving, and the
    // hit is only recomputed when it does — so a menu appearing underneath it
    // would go unnoticed until the player twitched.
    assert.ok(updates > 0, "the mirrored mutation invalidated the hits");

    subscription.unsubscribe();
    portal.disconnect();
  });

  /**
   * A panel holding a list in a scroller, mounted and settled, with the
   * scroller's offset in the test's hands: jsdom does not scroll.
   *
   * @param {InteractionManager} manager
   * @param {{ frames?: boolean }} [options] `frames: false` builds the panel
   *   with no `requestAnimationFrame`, so it has no channel and no pump.
   */
  async function mountScroller(manager, { frames = true } = {}) {
    const ctx = InteractionContext.set({}, manager);
    const raf = globalThis.requestAnimationFrame;
    if (!frames) {
      Reflect.deleteProperty(globalThis, "requestAnimationFrame");
    }
    let portal;
    try {
      portal = createPortal(ctx);
    } finally {
      globalThis.requestAnimationFrame = raf;
    }
    const parent = new THREE.Group();
    portal.addTo(parent);

    /** @type {import("justdom-core").Mountable | undefined} */
    let mountable;
    const tree = $("div", [
      children(
        $("div", [
          attr("class", () => "list"),
          attr("style", () => "overflow: hidden"),
          children($("div"), $("div"), $("div")),
        ]),
      ),
    ]);
    const subscription = tree.subscribe((value) => {
      mountable = value;
    });
    assert.ok(mountable);
    portal.mount(mountable);

    if (frames) {
      await settle(portal);
    } else {
      await nextMacrotask();
    }

    const containers = document.querySelectorAll("[data-xr-portal]");
    const container = containers[containers.length - 1];
    const scroller = /** @type {HTMLElement} */ (container.querySelector(".list"));
    assert.ok(scroller);
    let scrollTop = 0;
    Object.defineProperty(scroller, "scrollTop", {
      configurable: true,
      get: () => scrollTop,
      set: (value) => {
        scrollTop = Math.max(0, Math.min(value, 300));
      },
    });

    // containerObject carries the blocker mesh and the root element's
    // object; each element object carries its content group first, then its
    // own quad.
    const containerObject = parent.children[0];
    const rootObject = containerObject.children.find((child) => !(child instanceof THREE.Mesh));
    assert.ok(rootObject);
    const scrollerObject = /** @type {THREE.Object3D} */ (rootObject.children[0].children[0]);
    const contentGroup = scrollerObject.children[0];
    assert.equal(contentGroup.children.length, 3, "the rows ride in the content group");
    assert.deepEqual([contentGroup.position.x, contentGroup.position.y], [0, 0]);
    return {
      portal,
      scroller,
      contentGroup,
      done() {
        subscription.unsubscribe();
        portal.disconnect();
      },
    };
  }

  test("a hand's scroll is one translation of the content group, and measures nothing", async () => {
    const { scroller, contentGroup, done } = await mountScroller(new InteractionManager());

    // The regression this pins down: scrolling used to re-measure the
    // scroller's whole subtree, a cost linear in the length of the list.
    // Now the stored geometry is scroll-invariant, so a scroll reads nothing
    // back from the DOM — it is one signal write and one translation.
    // Off `window`, because that is where jsdom keeps the constructor — the
    // `Element` global is not defined under the test setup.
    const originalGetRect = window.Element.prototype.getBoundingClientRect;
    const originalCreateRange = document.createRange.bind(document);
    let rectReads = 0;
    let rangeMeasurements = 0;
    window.Element.prototype.getBoundingClientRect = function () {
      rectReads += 1;
      return originalGetRect.call(this);
    };
    // One range serves every measurement now, so a measurement is a node
    // being selected on it, not a range being made.
    resetMeasuringRangeForTests();
    document.createRange = () => {
      const range = originalCreateRange();
      const select = range.selectNodeContents.bind(range);
      range.selectNodeContents = (node) => {
        rangeMeasurements += 1;
        select(node);
      };
      return range;
    };
    announceScrollsForTests(true);
    try {
      scrollElementByHand(scroller, 0, 40);
      // A hand's scroll settles in the event that carried it: the content
      // group has moved before the handler returns, and so has everything
      // else the offset decides — clipping, culling — because the scroll
      // flushes the panel's channel rather than waiting for the pump.
      // Content that slid this frame with clipping catching up over the
      // next several is the tear that makes a scroller unusable, and no
      // budget is worth it.
      assert.deepEqual(
        [contentGroup.position.x, contentGroup.position.y],
        [0, -40],
        "the content slides by exactly the offset, synchronously",
      );
      assert.equal(rectReads, 0, "no rects are read back");
      assert.equal(rangeMeasurements, 0, "no text is re-measured");
    } finally {
      window.Element.prototype.getBoundingClientRect = originalGetRect;
      document.createRange = originalCreateRange;
      resetMeasuringRangeForTests();
      resetRenderingUpdatesForTests();
    }

    done();
  });

  test("a script's scroll lands at the panel's next commit, and the rays follow it", async () => {
    const manager = new InteractionManager();
    const { portal, scroller, contentGroup, done } = await mountScroller(manager);
    let updates = 0;
    const originalUpdate = manager.updateIntersections.bind(manager);
    manager.updateIntersections = () => {
      updates += 1;
      originalUpdate();
    };

    announceScrollsForTests(true);
    try {
      // A log keeping its newest row in view, while a headset has the
      // display. Settling it in the event would draw, inside the script's
      // own task, everything the panel's channel holds: the labels other
      // timers queued since the last commit.
      scrollElementBy(scroller, 0, 40);
      assert.deepEqual(
        [contentGroup.position.x, contentGroup.position.y],
        [0, 0],
        "nothing is flushed inside the event",
      );
      assert.equal(updates, 0, "nor are the rays cast before the content moved");

      await settle(portal);
      assert.deepEqual(
        [contentGroup.position.x, contentGroup.position.y],
        [0, -40],
        "the pump commits the offset",
      );
      assert.ok(updates > 0, "and casts the rays again over the moved content");
    } finally {
      resetRenderingUpdatesForTests();
    }

    done();
  });

  test("a script's scroll on a panel with no frames lands at once, and the rays follow it", async () => {
    const manager = new InteractionManager();
    const { scroller, contentGroup, done } = await mountScroller(manager, { frames: false });
    let updates = 0;
    const originalUpdate = manager.updateIntersections.bind(manager);
    manager.updateIntersections = () => {
      updates += 1;
      originalUpdate();
    };

    announceScrollsForTests(true);
    try {
      // No pump will commit it or recast the rays later, so the event does
      // both, as it does for a hand's.
      scrollElementBy(scroller, 0, 40);
      assert.deepEqual([contentGroup.position.x, contentGroup.position.y], [0, -40]);
      assert.equal(updates, 1, "the rays are cast again over the moved content");
    } finally {
      resetRenderingUpdatesForTests();
    }

    done();
  });

  test("an animation of nothing inherited restyles the element, not what is on it", async () => {
    // The clock and the mirror each have tests of their own for this; what
    // this one pins is the wire between them. A card turning under a
    // transform re-reads the card's transform and neither style; a
    // background fading restyles the card and not the label on it; a colour
    // transition, which the label inherits, restyles both.
    const manager = new InteractionManager();
    const ctx = InteractionContext.set({}, manager);
    const portal = createPortal(ctx);
    portal.addTo(new THREE.Group());
    /** @type {import("justdom-core").Mountable | undefined} */
    let mountable;
    const subscription = $("div", [children($("div", []))]).subscribe((value) => {
      mountable = value;
    });
    assert.ok(mountable);
    portal.mount(mountable);
    await settle(portal);

    const containers = document.querySelectorAll("[data-xr-portal]");
    const card = /** @type {HTMLElement} */ (containers[containers.length - 1].firstElementChild);
    const label = /** @type {HTMLElement} */ (card.firstElementChild);
    // Where a card is mid-turn: a transform of its own, and none on the
    // label. The clock compares the two to rule out a label that inherits
    // the transform explicitly, and two unset values would compare equal.
    card.style.transform = "matrix(0.996, 0.087, -0.087, 0.996, 0, 0)";
    // And a background of its own, which the label does not share, for the
    // same reason.
    card.style.backgroundColor = "rgb(10, 20, 30)";
    await pump();
    // The turn as the browser reports it frame by frame. jsdom has no
    // transitions, and writing the style would be a mutation.
    let turn = 0;
    const getComputedStyle = window.getComputedStyle;
    window.getComputedStyle = (element, pseudoElement) => {
      const style = getComputedStyle.call(window, element, pseudoElement);
      if (element !== card) {
        return style;
      }
      return new Proxy(style, {
        get(target, key) {
          if (key === "transform") {
            return `matrix(0.996, 0.087, -0.087, 0.996, ${turn}, 0)`;
          }
          const value = Reflect.get(target, key);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
    };
    const reads = { transform: 0, card: 0, label: 0 };
    const holders = [
      new Effect(() => {
        reads.transform += 1;
        getTransformStyle(card);
      }),
      new Effect(() => {
        reads.card += 1;
        getComputedStyleCached(card);
      }),
      new Effect(() => {
        reads.label += 1;
        getComputedStyleCached(label);
      }),
    ];
    assert.deepEqual(reads, { transform: 1, card: 1, label: 1 });

    /** @param {string} type @param {string} propertyName */
    const transition = (type, propertyName) =>
      card.dispatchEvent(syntheticEvent(type, { propertyName }));

    try {
      transition("transitionrun", "transform");
      turn = 1;
      await pump();
      assert.ok(reads.transform > 1, "the card's transform is read again while it turns");
      assert.equal(reads.card, 1, "the rest of the card's style is not");
      assert.equal(reads.label, 1, "nor the label's on it");
      transition("transitionend", "transform");
      await pump();

      transition("transitionrun", "background-color");
      await pump();
      assert.ok(reads.card > 1, "the card restyles while its background fades");
      assert.equal(reads.label, 1, "the label on it does not");
      transition("transitionend", "background-color");
      await pump();

      const before = reads.label;
      transition("transitionrun", "color");
      await pump();
      assert.ok(reads.label > before, "a colour reaches the label, which inherits it");
    } finally {
      // Ended whichever way the test went, or the clock goes on asking for
      // frames every test after this one would have to flush.
      transition("transitionend", "transform");
      transition("transitionend", "background-color");
      transition("transitionend", "color");
      await pump();
      window.getComputedStyle = getComputedStyle;
      holders.forEach((effect) => effect.dispose());
      subscription.unsubscribe();
      portal.disconnect();
    }
  });

  test("re-writing an attribute with the value it already has invalidates nothing", async () => {
    // The hover handlers write `data-xr-*` back on every pointer event, and
    // the observer reports every write. The mirror compares against the
    // record's oldValue, so only the first write — the actual change — costs
    // a restyle.
    const manager = new InteractionManager();
    const ctx = InteractionContext.set({}, manager);
    const portal = createPortal(ctx);
    portal.addTo(new THREE.Group());

    /** @type {import("justdom-core").Mountable | undefined} */
    let mountable;
    const tree = $("div", [children($("div", [attr("id", () => "hovered")]))]);
    const subscription = tree.subscribe((value) => {
      mountable = value;
    });
    assert.ok(mountable);
    portal.mount(mountable);

    await settle(portal);

    const element = /** @type {HTMLElement} */ (document.getElementById("hovered"));
    assert.ok(element);

    let reads = 0;
    // In a channel of the same order as the portal's, because the style
    // cache it reads belongs to the panel's channel — a default-channel
    // reader of panel state is a backwards edge, and `Derived` would
    // rightly warn about it.
    const observing = new UpdateChannel({ name: "observing", order: 1 });
    const dependent = withChannel(
      observing,
      () =>
        new Derived(() => {
          reads += 1;
          return getComputedStyleCached(element).cursor;
        }),
    );
    const dependentSubscription = dependent.subscribe({ next: () => dependent.get() });
    dependent.get();
    assert.equal(reads, 1);

    element.dataset.xrHover = "true";
    await pump();
    assert.equal(reads, 2, "the first write is a change");

    element.dataset.xrHover = "true";
    await pump();
    assert.equal(reads, 2, "the second is not");

    dependentSubscription.unsubscribe();
    subscription.unsubscribe();
    portal.disconnect();
  });

  test("an attribute the app's own stylesheet selects on restyles the element", async () => {
    // A button greyed out through `[data-off]`: an attribute no part of the
    // portal knows the name of, written after the mount.
    const style = document.createElement("style");
    style.textContent = "#switch[data-off] { cursor: not-allowed; }";
    document.head.appendChild(style);
    const manager = new InteractionManager();
    const ctx = InteractionContext.set({}, manager);
    const portal = createPortal(ctx);
    portal.addTo(new THREE.Group());

    /** @type {import("justdom-core").Mountable | undefined} */
    let mountable;
    const tree = $("div", [children($("div", [attr("id", () => "switch")]))]);
    const subscription = tree.subscribe((value) => {
      mountable = value;
    });
    assert.ok(mountable);
    portal.mount(mountable);

    await settle(portal);

    const element = /** @type {HTMLElement} */ (document.getElementById("switch"));
    assert.ok(element);
    const observing = new UpdateChannel({ name: "observing", order: 1 });
    const dependent = withChannel(
      observing,
      () => new Derived(() => getComputedStyleCached(element).cursor),
    );
    const dependentSubscription = dependent.subscribe({ next: () => dependent.get() });
    assert.notEqual(dependent.get(), "not-allowed");

    element.setAttribute("data-off", "");
    await pump();
    assert.equal(dependent.get(), "not-allowed", "switched off");

    element.removeAttribute("data-off");
    await pump();
    assert.notEqual(dependent.get(), "not-allowed", "and on again");

    dependentSubscription.unsubscribe();
    subscription.unsubscribe();
    portal.disconnect();
    style.remove();
  });

  test("the portal's loading and busy flags on its container restyle nothing", async () => {
    // The container is above every element in the panel, so an author's
    // attribute there would restyle all of them. The portal writes the
    // loading flag twice a mount and the busy flag twice an animation, and
    // no stylesheet is meant to select on either.
    const manager = new InteractionManager();
    const ctx = InteractionContext.set({}, manager);
    const portal = createPortal(ctx);
    portal.addTo(new THREE.Group());

    /** @type {import("justdom-core").Mountable | undefined} */
    let mountable;
    const tree = $("div", [children($("div", [attr("id", () => "inside")]))]);
    const subscription = tree.subscribe((value) => {
      mountable = value;
    });
    assert.ok(mountable);
    portal.mount(mountable);

    await settle(portal);

    const element = /** @type {HTMLElement} */ (document.getElementById("inside"));
    const containerElement = getPortalRoot(element);
    assert.ok(containerElement);

    let reads = 0;
    const observing = new UpdateChannel({ name: "observing", order: 1 });
    const dependent = withChannel(
      observing,
      () =>
        new Derived(() => {
          reads += 1;
          return getComputedStyleCached(element).cursor;
        }),
    );
    const dependentSubscription = dependent.subscribe({ next: () => dependent.get() });
    dependent.get();
    assert.equal(reads, 1);

    for (const flag of [LOADING_ATTRIBUTE, BUSY_ATTRIBUTE]) {
      containerElement.setAttribute(flag, "");
      await pump();
      containerElement.removeAttribute(flag);
      await pump();
      assert.equal(reads, 1, `neither write of ${flag} reached the element`);
    }

    containerElement.setAttribute("data-anything-else", "");
    await pump();
    assert.equal(reads, 2, "where any other attribute there does");

    dependentSubscription.unsubscribe();
    subscription.unsubscribe();
    portal.disconnect();
  });

  test("a sheet for one class restyles the panel that wears it and no other", async () => {
    // A keyboard that opens brings its styling library's sheets with it,
    // each a rule for a class only the keyboard wears. They restyled and
    // re-measured every panel on the page, which in outlines mode is every
    // element going dotted and in a headset a frame missed. Read here
    // through the outlines' counts: the panel that does not wear the class
    // is not read again at all, and the one that does is.
    const manager = new InteractionManager();
    const plainRoot = document.createElement("div");
    const rows = Array.from({ length: 4 }, (_, i) => {
      const row = document.createElement("div");
      row.id = `plain${i}`;
      return row;
    });
    plainRoot.append(...rows);
    const boardRoot = document.createElement("div");
    const dressed = document.createElement("div");
    dressed.id = "dressed";
    dressed.className = "kb_dressed";
    boardRoot.append(dressed);
    document.body.append(plainRoot, boardRoot);
    const plain = createPortal(InteractionContext.set({}, manager), { root: plainRoot });
    const board = createPortal(InteractionContext.set({}, manager), { root: boardRoot });
    plain.addTo(new THREE.Group());
    board.addTo(new THREE.Group());
    await settle(plain);
    await settle(board);
    const off = enableOutlinesMode();
    const style = document.createElement("style");
    try {
      style.innerHTML = ".kb_dressed { padding: 4px; color: rgb(9, 8, 7); }";
      document.head.append(style);
      await drain();
      const report = outlinesReport(Infinity);
      const ids = report.map((row) => row.element.split("#").pop());
      assert.ok(ids.includes("dressed"), `the dressed box was restyled, among ${ids}`);
      for (const row of rows) {
        assert.ok(!ids.includes(row.id), `${row.id} was not read again, among ${ids}`);
      }
    } finally {
      off();
      style.remove();
      await drain();
      plain.disconnect();
      board.disconnect();
      plainRoot.remove();
      boardRoot.remove();
    }
  });

  test("a sheet for a class worn before the panel restyles the whole panel", async () => {
    // `.toolbar ~ div` starts from a class nothing in the panel wears, and
    // still reaches the panel's root, a later sibling of the toolbar, and
    // through inheritance everything in it.
    const toolbar = document.createElement("div");
    toolbar.className = "kb_toolbar";
    const root = document.createElement("div");
    const label = document.createElement("div");
    label.id = "under";
    root.append(label);
    document.body.append(toolbar, root);
    const portal = createPortal(InteractionContext.set({}, new InteractionManager()), { root });
    portal.addTo(new THREE.Group());
    await settle(portal);
    const off = enableOutlinesMode();
    const style = document.createElement("style");
    try {
      style.innerHTML = ".kb_toolbar ~ div { color: rgb(9, 8, 7); }";
      document.head.append(style);
      await drain();
      const ids = outlinesReport(Infinity).map((row) => row.element.split("#").pop());
      assert.ok(ids.includes("under"), `the label under the root was restyled, among ${ids}`);
    } finally {
      off();
      style.remove();
      await drain();
      portal.disconnect();
      root.remove();
      toolbar.remove();
    }
  });

  test("a rule rewritten behind a stable class name restyles the panel", async () => {
    // What a styling library that hands out class names does when the value
    // inside one of its templates changes: it rewrites the rule in the head
    // and leaves the `class` attribute exactly as it was. That is the whole
    // point of the stable name — one attribute across a lifetime of style
    // updates — and it means the panel's own subtree, which is all the
    // observer watches, does not move by so much as a character.
    const manager = new InteractionManager();
    const ctx = InteractionContext.set({}, manager);
    const portal = createPortal(ctx);
    portal.addTo(new THREE.Group());

    const color = Signal.of("rgb(1, 2, 3)");
    const card = className`
      background-color: ${toObservable(color)};
    `;

    /** @type {import("justdom-core").Mountable | undefined} */
    let mountable;
    const tree = $("div", [children($("div", [attr("id", () => "card"), attr("class", card)]))]);
    const subscription = tree.subscribe((value) => {
      mountable = value;
    });
    assert.ok(mountable);
    portal.mount(mountable);

    await settle(portal);

    const element = /** @type {HTMLElement} */ (document.getElementById("card"));
    assert.ok(element);
    const classBefore = element.getAttribute("class");

    let reads = 0;
    const observing = new UpdateChannel({ name: "observing", order: 1 });
    const dependent = withChannel(
      observing,
      () =>
        new Derived(() => {
          reads += 1;
          return getComputedStyleCached(element).backgroundColor;
        }),
    );
    const dependentSubscription = dependent.subscribe({ next: () => dependent.get() });
    assert.equal(dependent.get(), "rgb(1, 2, 3)");
    assert.equal(reads, 1);

    color.set("rgb(4, 5, 6)");
    await pump();

    assert.equal(
      element.getAttribute("class"),
      classBefore,
      "the class attribute is not what changed",
    );
    assert.equal(dependent.get(), "rgb(4, 5, 6)", "the panel wears the colour the rule now says");
    assert.equal(reads, 2, "and read it once more, not once per element in the head");

    dependentSubscription.unsubscribe();
    subscription.unsubscribe();
    portal.disconnect();
  });

  test("a head mutation that is not a stylesheet restyles nothing", async () => {
    // The head is a busy place — a title, a meta tag, a preload hint — and a
    // whole-panel restyle is far too expensive to spend on any of them.
    const manager = new InteractionManager();
    const ctx = InteractionContext.set({}, manager);
    const portal = createPortal(ctx);
    portal.addTo(new THREE.Group());

    /** @type {import("justdom-core").Mountable | undefined} */
    let mountable;
    const tree = $("div", [children($("div", [attr("id", () => "plain")]))]);
    const subscription = tree.subscribe((value) => {
      mountable = value;
    });
    assert.ok(mountable);
    portal.mount(mountable);

    await settle(portal);

    const element = /** @type {HTMLElement} */ (document.getElementById("plain"));
    assert.ok(element);

    let reads = 0;
    const observing = new UpdateChannel({ name: "observing", order: 1 });
    const dependent = withChannel(
      observing,
      () =>
        new Derived(() => {
          reads += 1;
          return getComputedStyleCached(element).backgroundColor;
        }),
    );
    const dependentSubscription = dependent.subscribe({ next: () => dependent.get() });
    dependent.get();
    assert.equal(reads, 1);

    const meta = document.createElement("meta");
    meta.setAttribute("name", "description");
    document.head.appendChild(meta);
    await pump();
    assert.equal(reads, 1, "a meta tag says nothing about how the panel looks");

    meta.remove();
    dependentSubscription.unsubscribe();
    subscription.unsubscribe();
    portal.disconnect();
  });

  test("a stylesheet arriving after the panel, and leaving again, both reach it", async () => {
    // The other half of the same event, and the other tag: `stylesheet`
    // writes whole rules rather than the body of one, and a sheet of them
    // can be mounted and unmounted while the panel it dresses stands still.
    // A component whose styles are subscribed alongside it is exactly that
    // on the way in. `justdom-core` keeps a sheet in the head once it is
    // there, so the way out is the page taking the `<style>` out itself.
    const manager = new InteractionManager();
    const ctx = InteractionContext.set({}, manager);
    const portal = createPortal(ctx);
    portal.addTo(new THREE.Group());

    /** @type {import("justdom-core").Mountable | undefined} */
    let mountable;
    const tree = $("div", [
      children($("div", [attr("id", () => "late"), attr("class", () => "late")])),
    ]);
    const subscription = tree.subscribe((value) => {
      mountable = value;
    });
    assert.ok(mountable);
    portal.mount(mountable);

    await settle(portal);

    const element = /** @type {HTMLElement} */ (document.getElementById("late"));
    assert.ok(element);

    const observing = new UpdateChannel({ name: "observing", order: 1 });
    const dependent = withChannel(
      observing,
      () => new Derived(() => getComputedStyleCached(element).backgroundColor),
    );
    const dependentSubscription = dependent.subscribe({ next: () => dependent.get() });
    assert.equal(dependent.get(), "rgba(0, 0, 0, 0)", "nothing dresses it yet");

    const sheet = stylesheet`
      .late {
        background-color: rgb(7, 8, 9);
      }
    `;
    const sheetSubscription = sheet.subscribe(() => {});
    await pump();
    assert.equal(dependent.get(), "rgb(7, 8, 9)", "the sheet landed on a panel already standing");

    sheetSubscription.unsubscribe();
    const kept = Array.from(document.head.querySelectorAll("style")).find((style) =>
      style.textContent?.includes(".late"),
    );
    assert.ok(kept, "the sheet stays in the head with nothing subscribed");
    kept.remove();
    await pump();
    assert.equal(dependent.get(), "rgba(0, 0, 0, 0)", "and the rule left with it");

    dependentSubscription.unsubscribe();
    subscription.unsubscribe();
    portal.disconnect();
  });

  test("a theme class on <html> restyles the panel under it", async () => {
    // A page that themes from the top: one class on `<html>` and rules that
    // descend from it. The class is outside the subtree the portal's
    // observer watches, so the panel went on drawing the old theme.
    const style = document.createElement("style");
    style.textContent = "html.kb_dark #themed { color: rgb(9, 8, 7); }";
    document.head.appendChild(style);
    const root = document.createElement("div");
    const label = document.createElement("div");
    label.id = "themed";
    root.append(label);
    document.body.append(root);
    const portal = createPortal(InteractionContext.set({}, new InteractionManager()), { root });
    portal.addTo(new THREE.Group());
    await settle(portal);
    const observing = new UpdateChannel({ name: "observing", order: 1 });
    const dependent = withChannel(
      observing,
      () => new Derived(() => getComputedStyleCached(label).color),
    );
    const dependentSubscription = dependent.subscribe({ next: () => dependent.get() });
    try {
      assert.notEqual(dependent.get(), "rgb(9, 8, 7)");

      document.documentElement.classList.add("kb_dark");
      await pump();
      assert.equal(dependent.get(), "rgb(9, 8, 7)", "dark");

      document.documentElement.classList.remove("kb_dark");
      await pump();
      assert.notEqual(dependent.get(), "rgb(9, 8, 7)", "and light again");
    } finally {
      document.documentElement.classList.remove("kb_dark");
      dependentSubscription.unsubscribe();
      portal.disconnect();
      root.remove();
      style.remove();
    }
  });

  test("an attribute above the root restyles only when its value changes", async () => {
    // Whatever wraps a page handed over, here a `data-theme` on a wrapper
    // that is not `<body>`. A write of the value it already has is no
    // change.
    const style = document.createElement("style");
    style.textContent = '[data-theme="dark"] #wrapped { color: rgb(1, 2, 3); }';
    document.head.appendChild(style);
    const wrapper = document.createElement("div");
    wrapper.setAttribute("data-theme", "light");
    const root = document.createElement("div");
    const label = document.createElement("div");
    label.id = "wrapped";
    root.append(label);
    wrapper.append(root);
    document.body.append(wrapper);
    const portal = createPortal(InteractionContext.set({}, new InteractionManager()), { root });
    portal.addTo(new THREE.Group());
    await settle(portal);
    const off = enableOutlinesMode();
    const restyled = () => outlinesReport(Infinity).map((row) => row.element.split("#").pop());
    try {
      wrapper.setAttribute("data-theme", "light");
      await drain();
      assert.ok(!restyled().includes("wrapped"), `unchanged, among ${restyled()}`);

      wrapper.setAttribute("data-theme", "dark");
      await drain();
      assert.ok(restyled().includes("wrapped"), `changed, among ${restyled()}`);
    } finally {
      off();
      portal.disconnect();
      wrapper.remove();
      style.remove();
    }
  });

  test("a class or an attribute above the root that no rule names restyles nothing", async () => {
    // A smooth-scrolling library's state class, a data attribute a script
    // keeps for itself: no selector reads them, and each used to cost the
    // whole panel a restyle and a re-measure.
    const style = document.createElement("style");
    style.textContent = "html.kb_named #plain { color: rgb(1, 2, 3); }";
    document.head.appendChild(style);
    const root = document.createElement("div");
    const label = document.createElement("div");
    label.id = "plain";
    root.append(label);
    document.body.append(root);
    const portal = createPortal(InteractionContext.set({}, new InteractionManager()), { root });
    portal.addTo(new THREE.Group());
    await settle(portal);
    const off = enableOutlinesMode();
    const restyled = () => outlinesReport(Infinity).map((row) => row.element.split("#").pop());
    const html = document.documentElement;
    try {
      html.classList.add("kb_unnamed");
      html.setAttribute("data-kb-unnamed", "1");
      await drain();
      assert.ok(!restyled().includes("plain"), `unnamed, among ${restyled()}`);

      html.classList.add("kb_named");
      await drain();
      assert.ok(restyled().includes("plain"), `named, among ${restyled()}`);
    } finally {
      off();
      html.classList.remove("kb_unnamed", "kb_named");
      html.removeAttribute("data-kb-unnamed");
      portal.disconnect();
      root.remove();
      style.remove();
    }
  });

  test("a custom property above the root restyles only where a var() can read it", async () => {
    // A property a page writes on scroll for a script of its own. One a
    // rule reads, or an inline style in the panel, restyles; so does any
    // property that is not a custom one, which the panel inherits.
    const style = document.createElement("style");
    style.textContent = "#custom { width: calc(var(--kb-ruled) * 1px); }";
    document.head.appendChild(style);
    const root = document.createElement("div");
    const label = document.createElement("div");
    label.id = "custom";
    const inline = document.createElement("div");
    inline.setAttribute("style", "height: var(--kb-inline)");
    root.append(label, inline);
    document.body.append(root);
    const portal = createPortal(InteractionContext.set({}, new InteractionManager()), { root });
    portal.addTo(new THREE.Group());
    await settle(portal);
    const off = enableOutlinesMode();
    const restyled = () => outlinesReport(Infinity).map((row) => row.element.split("#").pop());
    const html = document.documentElement;
    try {
      for (const value of ["1", "2", "3"]) {
        html.style.setProperty("--kb-unread", value);
        await drain();
      }
      assert.ok(!restyled().includes("custom"), `unread, among ${restyled()}`);

      for (const [property, value] of [
        ["--kb-ruled", "4"],
        ["--kb-inline", "5px"],
        ["letter-spacing", "1px"],
      ]) {
        off();
        const again = enableOutlinesMode();
        try {
          html.style.setProperty(property, value);
          await drain();
          assert.ok(restyled().includes("custom"), `${property}, among ${restyled()}`);
        } finally {
          again();
        }
      }
    } finally {
      off();
      html.removeAttribute("style");
      portal.disconnect();
      root.remove();
      style.remove();
    }
  });

  test("a class above the root has the clock look for the transition it starts", async () => {
    // In a session no `transitionrun` arrives, so a mutation is the only
    // trace of a transition starting, and a theme switch starts one more
    // often than not. The clock looks after the panel's own mutations, and
    // has to after one above the root as well.
    const style = document.createElement("style");
    style.textContent = "html.kb_dark body { color: rgb(1, 2, 3); }";
    document.head.appendChild(style);
    const root = document.createElement("div");
    root.append(document.createElement("div"));
    document.body.append(root);
    let looks = 0;
    Object.assign(root, {
      getAnimations: () => {
        looks += 1;
        return [];
      },
    });
    const portal = createPortal(InteractionContext.set({}, new InteractionManager()), { root });
    portal.addTo(new THREE.Group());
    await settle(portal);
    try {
      looks = 0;
      document.documentElement.classList.add("kb_dark");
      await pump();
      assert.ok(looks > 0, `the clock looked ${looks} times`);
    } finally {
      document.documentElement.classList.remove("kb_dark");
      portal.disconnect();
      root.remove();
      style.remove();
    }
  });

  test("a transition on <body> that the panel inherits is sampled until it ends", async () => {
    // A theme that fades from above: the class is on `<html>` and the
    // transition on `<body>`, so nothing inside the panel animates. The
    // restyle the class asks for reads the colour the fade starts from,
    // and the panel kept it, since its clock looks only inside the panel.
    const style = document.createElement("style");
    style.textContent = "html.kb_dark body { color: rgb(1, 2, 3); }";
    document.head.appendChild(style);
    const root = document.createElement("div");
    const label = document.createElement("div");
    label.id = "faded";
    root.append(label);
    document.body.append(root);
    let fading = false;
    const fade = {
      playState: "running",
      pending: false,
      effect: { getKeyframes: () => [{ color: "red" }, { color: "blue" }] },
    };
    Object.assign(document.body, { getAnimations: () => (fading ? [fade] : []) });
    // What the fade moves, which jsdom does not animate: the root's size
    // stands in for its colour, read anew on every frame.
    let width = 0;
    Object.defineProperty(root, "offsetWidth", { get: () => (width += 1) });
    const portal = createPortal(InteractionContext.set({}, new InteractionManager()), { root });
    portal.addTo(new THREE.Group());
    await settle(portal);
    const off = enableOutlinesMode();
    // How many times the label's style has been read again.
    const reads = () =>
      outlinesReport(Infinity)
        .filter((row) => row.element.endsWith("#faded"))
        .reduce((sum, row) => sum + row.recalculated + row.unchanged, 0);
    try {
      fading = true;
      document.documentElement.classList.add("kb_dark");
      // The class's own restyle, and the frames that follow it.
      await pump();
      const whileFading = reads();
      await pump();
      assert.ok(reads() > whileFading, `while it fades, ${whileFading} then ${reads()}`);

      fading = false;
      await pump();
      const after = reads();
      await pump();
      assert.equal(reads(), after, "and not after it has ended");
    } finally {
      off();
      document.documentElement.classList.remove("kb_dark");
      Reflect.deleteProperty(document.body, "getAnimations");
      portal.disconnect();
      root.remove();
      style.remove();
    }
  });
  test("on a renderer's frames, a fade above the root is sampled on every frame", async () => {
    // The scheduler lets its frames go when a pump settles and joins again
    // behind the sampler, so the sampler's tick comes first in each frame,
    // and the page may change the panel before every one. Neither is the
    // panel being behind: a light panel builds such work within the frame.
    const style = document.createElement("style");
    style.textContent = "html.kb_dark body { color: rgb(1, 2, 3); }";
    document.head.appendChild(style);
    const root = document.createElement("div");
    const bar = document.createElement("div");
    root.append(document.createElement("div"), bar);
    document.body.append(root);
    let fading = false;
    const fade = {
      playState: "running",
      pending: false,
      effect: { getKeyframes: () => [{ color: "red" }, { color: "blue" }] },
    };
    Object.assign(document.body, { getAnimations: () => (fading ? [fade] : []) });
    // What the fade moves, which jsdom does not animate; and the count of
    // the frames that compared it, which a frame that may sample does.
    let width = 0;
    Object.defineProperty(root, "offsetWidth", { get: () => (width += 1) });
    const renderer = /** @type {any} */ ({});
    // No budget: a slow machine must not leave the pump behind on the bar's
    // work, which would hold the sample back by design and fail the count.
    const portal = createPortal(
      RendererContext.set(InteractionContext.set({}, new InteractionManager()), renderer),
      { root, budget: Infinity },
    );
    portal.addTo(new THREE.Group());
    await settle(portal, renderer);
    try {
      fading = true;
      document.documentElement.classList.add("kb_dark");
      for (let frame = 0; frame < 4; frame++) {
        flushFrame(renderer);
        await nextMacrotask();
      }
      for (const busy of [false, true]) {
        let sampled = 0;
        for (let frame = 0; frame < 12; frame++) {
          if (busy) {
            bar.style.width = `${frame + 1}px`;
          }
          const before = width;
          flushFrame(renderer);
          await nextMacrotask();
          if (width > before) {
            sampled += 1;
          }
        }
        assert.equal(sampled, 12, busy ? "with the page changing the panel" : "alone");
      }
    } finally {
      fading = false;
      document.documentElement.classList.remove("kb_dark");
      Reflect.deleteProperty(document.body, "getAnimations");
      portal.disconnect();
      root.remove();
      style.remove();
    }
  });

  test("a sheet that restyles the panel has the clock look for the transition it starts", async () => {
    // In a session no `transitionrun` arrives, so the clock learns of a
    // transition only by looking. A rule rewritten behind a class the panel
    // wears can start one, as a `className` whose value follows a signal
    // does; a sheet for a class the panel does not wear cannot.
    const root = document.createElement("div");
    const card = document.createElement("div");
    card.className = "kb_tinted";
    root.append(card);
    document.body.append(root);
    let looks = 0;
    Object.assign(root, {
      getAnimations: () => {
        looks += 1;
        return [];
      },
    });
    const style = document.createElement("style");
    style.textContent = ".kb_tinted { color: rgb(1, 2, 3); transition: color 1s; }";
    document.head.append(style);
    const portal = createPortal(InteractionContext.set({}, new InteractionManager()), { root });
    portal.addTo(new THREE.Group());
    await settle(portal);
    const elsewhere = document.createElement("style");
    try {
      looks = 0;
      elsewhere.textContent = ".kb_elsewhere { color: rgb(4, 5, 6); }";
      document.head.append(elsewhere);
      await pump();
      assert.equal(looks, 0, "a sheet the panel's classes do not meet");

      style.textContent = ".kb_tinted { color: rgb(7, 8, 9); transition: color 1s; }";
      await pump();
      assert.ok(looks > 0, `the rewritten rule, looked ${looks} times`);

      // A rule that starts from a tag names no class, and restyles every
      // panel without asking `classRulesChanged`.
      looks = 0;
      elsewhere.textContent = "div { color: rgb(1, 1, 1); transition: color 1s; }";
      await pump();
      assert.ok(looks > 0, `a rule from a tag, looked ${looks} times`);
    } finally {
      portal.disconnect();
      root.remove();
      style.remove();
      elsewhere.remove();
    }
  });
});

describe("a panel's flush after the casts", () => {
  test("a scroll a cast's handler makes is drawn in the frame of the cast", async () => {
    // Goes red without the portal's settle callback: the casts run after
    // the panels' late flushes, so a page's handler of a forwarded
    // `pointermove` that scrolls moves the rows from inside the cast, and
    // the batched rows would draw where they were while the content group
    // has moved. The microtask that would flush them runs after the frame
    // is drawn.
    const style = paintEveryBox();
    const renderer = /** @type {any} */ ({
      xr: { isPresenting: false },
      getDrawingBufferSize: (/** @type {THREE.Vector2} */ target) => target.set(1000, 1000),
      initTexture: () => {},
    });
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
    camera.updateMatrixWorld();
    const ctx = CameraContext.set(
      RendererContext.set(InteractionContext.set({}, new InteractionManager()), renderer),
      camera,
    );
    const portal = createPortal(ctx);
    const parent = new THREE.Group();
    portal.addTo(parent);
    /** @type {import("justdom-core").Mountable | undefined} */
    let mountable;
    const subscription = $("div", [
      children(
        $("div", [
          attr("class", () => "list"),
          attr("style", () => "overflow: hidden"),
          children($("div"), $("div"), $("div")),
        ]),
      ),
    ]).subscribe((value) => {
      mountable = value;
    });
    assert.ok(mountable);
    portal.mount(mountable);
    try {
      await settle(portal, renderer);
      const containers = document.querySelectorAll("[data-xr-portal]");
      const scroller = /** @type {HTMLElement} */ (
        containers[containers.length - 1].querySelector(".list")
      );
      let scrollTop = 0;
      Object.defineProperty(scroller, "scrollTop", {
        configurable: true,
        get: () => scrollTop,
        set: (value) => {
          scrollTop = Math.max(0, Math.min(value, 300));
        },
      });
      runLateFrame(renderer, 0, /** @type {any} */ ({}));
      await nextMacrotask();

      /** @type {THREE.InstancedMesh[]} */
      const draws = [];
      parent.traverse((object) => {
        if (/** @type {THREE.InstancedMesh} */ (object).isInstancedMesh) {
          draws.push(/** @type {THREE.InstancedMesh} */ (object));
        }
      });
      const rows = () =>
        draws.flatMap((draw) =>
          Array.from(
            { length: draw.count },
            (_, index) => draw.instanceMatrix.array[index * 16 + 13],
          ),
        );
      const before = rows();
      assert.ok(before.length >= 4, "the list and its rows are batched");

      announceScrollsForTests(true);
      const stop = onCastFrame(ctx, () => {
        stop();
        scrollElementByHand(scroller, 0, 40);
      });
      runLateFrame(renderer, 0, /** @type {any} */ ({}));

      const after = rows();
      const slid = after.filter((y, index) => Math.abs(y - before[index] + 40) < 1e-6);
      assert.equal(slid.length, 3, "the three rows draw 40 px up in the frame of the cast");
    } finally {
      subscription.unsubscribe();
      portal.disconnect();
      style.remove();
      resetRenderingUpdatesForTests();
    }
  });
});

describe("a panel's text step, measured every frame", () => {
  test("a step the measurement passes into is shown after the pump has sent it up", async () => {
    // Goes red with `flushBatches` measuring without the pump's `ready`:
    // the step is then shown the frame the measurement passes into it, the
    // run is drawn at it under the panel's own budget, and nothing is sent
    // up ahead of the frame that shows it.
    const canvas = stubCanvas();
    const restoreRange = installRange();
    try {
      /** @type {THREE.Texture[]} */
      const uploaded = [];
      // A thousand device pixels across a unit held a unit away, so a
      // panel at a centimetre a px measures ten over its distance.
      const renderer = /** @type {any} */ ({
        xr: { isPresenting: false },
        getDrawingBufferSize: (/** @type {THREE.Vector2} */ target) => target.set(1000, 1000),
        initTexture: (/** @type {THREE.Texture} */ texture) => uploaded.push(texture),
      });
      const camera = new THREE.PerspectiveCamera((2 * Math.atan(0.5) * 180) / Math.PI, 1, 0.1, 100);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      const ctx = CameraContext.set(
        RendererContext.set(InteractionContext.set({}, new InteractionManager()), renderer),
        camera,
      );
      const portal = createPortal(ctx);
      const parent = new THREE.Group();
      // 0.8 device pixels to the px: step 1, and under the share of it
      // that prepares the step above.
      placeAndScale(parent, 0, 0, -12.5, 1, 1, 1);
      portal.addTo(parent);
      /** @type {import("justdom-core").Mountable | undefined} */
      let mountable;
      const subscription = $("div", [children(text`a label`)]).subscribe((value) => {
        mountable = value;
      });
      assert.ok(mountable);
      portal.mount(mountable);
      await settle(portal, renderer);
      // A frame as `render()` runs one: the pumps, and then the late phases,
      // which is where the panel measures.
      const frame = async () => {
        flushFrame(renderer);
        runLateFrame(renderer, 0, /** @type {any} */ ({}));
        await nextMacrotask();
      };
      await frame();

      /** @type {THREE.Mesh | undefined} */
      let run;
      parent.traverse((object) => {
        const mesh = /** @type {THREE.Mesh} */ (object);
        if (mesh.isMesh && /** @type {THREE.MeshBasicMaterial} */ (mesh.material).alphaMap) {
          run = mesh;
        }
      });
      assert.ok(run, "the label is a run");
      const drawnWidth = () =>
        /** @type {THREE.Texture} */ (
          /** @type {THREE.MeshBasicMaterial} */ (/** @type {THREE.Mesh} */ (run).material).alphaMap
        ).image.width;
      const atOne = drawnWidth();
      assert.equal(uploaded.length, 0, "nothing was prepared at rest");

      // The viewer steps up to 9 units away, 1.11 device pixels to the px:
      // past step 1, into 1.41.
      camera.position.z = -3.5;
      camera.updateMatrixWorld();
      let uploadedWhenShown = -1;
      for (let count = 0; count < 20 && uploadedWhenShown < 0; count += 1) {
        await frame();
        if (drawnWidth() > atOne) {
          uploadedWhenShown = uploaded.length;
        }
      }
      assert.ok(uploadedWhenShown >= 0, "the run is shown at the larger step");
      assert.ok(uploadedWhenShown > 0, "and its array went up before it was shown");

      subscription.unsubscribe();
      portal.disconnect();
      await drain();
    } finally {
      restoreRange();
      canvas.restore();
    }
  });
});

describe("a text node swapped for another", () => {
  /**
   * A panel over a page's own card holding a label, and the object the
   * panel maps back to a node, if any.
   */
  /**
   * @param {import("./portal.js").PortalOptions} [options]
   */
  async function labelPanel(options = {}) {
    const restoreRange = installRange();
    const root = document.createElement("div");
    root.innerHTML = `<div><span class="label">12%</span></div>`;
    document.body.appendChild(root);
    const ctx = InteractionContext.set({}, new InteractionManager());
    const portal = createPortal(ctx, { root, ...options });
    const parent = new THREE.Group();
    portal.addTo(parent);
    await settle(portal);
    const label = /** @type {HTMLElement} */ (root.querySelector(".label"));
    return {
      portal,
      root,
      label,
      /** @param {Node} node */
      objectOf(node) {
        /** @type {THREE.Object3D | undefined} */
        let found;
        parent.traverse((object) => {
          if (objectNodes.get(object) === node) {
            found = object;
          }
        });
        return found;
      },
      cleanup() {
        portal.disconnect();
        root.remove();
        restoreRange();
      },
    };
  }

  test("hands the run to the new node rather than building one", async () => {
    // `textContent` replaces the text node on every write, and a dashboard
    // writes its numbers several times a second. Built again, each write
    // was a mesh, a raster and every node of the run's selectors.
    const panel = await labelPanel();
    const first = /** @type {Text} */ (panel.label.firstChild);
    const run = panel.objectOf(first);
    assert.ok(run, "the label's text has a run");

    panel.label.textContent = "13%";
    await settle(panel.portal);
    const second = /** @type {Text} */ (panel.label.firstChild);
    assert.notEqual(second, first);
    assert.equal(panel.objectOf(second), run, "the same run draws the new node");
    assert.equal(panel.objectOf(first), undefined, "and nothing maps to the old one");

    panel.label.textContent = "14%";
    await settle(panel.portal);
    assert.equal(panel.objectOf(/** @type {Text} */ (panel.label.firstChild)), run);
    panel.cleanup();
  });

  test("takes the run down with the element as it would one built for the node", async () => {
    const panel = await labelPanel();
    panel.label.textContent = "13%";
    await settle(panel.portal);
    const text = /** @type {Text} */ (panel.label.firstChild);
    const run = panel.objectOf(text);
    assert.ok(run);
    panel.label.remove();
    await settle(panel.portal);
    assert.equal(objectNodes.get(run), undefined, "let go of with the label");
    assert.equal(panel.objectOf(text), undefined, "and out of the scene");
    panel.cleanup();
  });

  test("builds a run for text that comes with an element", async () => {
    // Only a swap in place is handed over: a text node arriving inside a
    // new element is built with it.
    const panel = await labelPanel();
    const run = panel.objectOf(/** @type {Text} */ (panel.label.firstChild));
    panel.label.innerHTML = "<b>13%</b>";
    await settle(panel.portal);
    const bold = /** @type {HTMLElement} */ (panel.label.firstChild);
    const fresh = panel.objectOf(/** @type {Text} */ (bold.firstChild));
    assert.ok(fresh);
    assert.notEqual(fresh, run);
    panel.cleanup();
  });

  /**
   * Put a `reveal.text` node where the label's text is, as `reveal.js`
   * replaces a mounting's one node.
   *
   * @param {HTMLElement} label
   * @returns {{ node: Text, stop: () => void }}
   */
  function revealIn(label) {
    const first = /** @type {Text} */ (label.firstChild);
    /** @type {import("justdom-core").Mountable | undefined} */
    let mountable;
    const strings = /** @type {TemplateStringsArray} */ (
      /** @type {unknown} */ (Object.assign(["Hello"], { raw: ["Hello"] }))
    );
    const subscription = makeReveal(() => 0)
      .text(strings)
      .subscribe((value) => {
        mountable = value;
      });
    assert.ok(mountable);
    const [node] = mountable.replace([first, first]);
    return { node: /** @type {Text} */ (node), stop: () => subscription.unsubscribe() };
  }

  test("builds a run for a reveal node that takes a plain node's place", async () => {
    // A cut run is built for the node it cuts; a plain run handed one would
    // draw it whole and leave it out of its handle's order.
    const panel = await labelPanel();
    const run = panel.objectOf(/** @type {Text} */ (panel.label.firstChild));
    const reveal = revealIn(panel.label);
    assert.equal(isRevealNode(reveal.node), true);
    await settle(panel.portal);
    const built = panel.objectOf(reveal.node);
    assert.ok(built);
    assert.notEqual(built, run);
    reveal.stop();
    panel.cleanup();
  });

  test("builds a run for a plain node that takes a reveal node's place", async () => {
    const panel = await labelPanel();
    const reveal = revealIn(panel.label);
    await settle(panel.portal);
    const cut = panel.objectOf(reveal.node);
    assert.ok(cut);
    panel.label.textContent = "13%";
    await settle(panel.portal);
    const built = panel.objectOf(/** @type {Text} */ (panel.label.firstChild));
    assert.ok(built);
    assert.notEqual(built, cut);
    reveal.stop();
    panel.cleanup();
  });

  test("places a handed-over run whose old node was waiting for its commit", async () => {
    // A row's text built and not yet placed waits in the panel's pending
    // attachments under its node. Handed over, it waits under the new one,
    // or it is never placed and the text is gone for good. Each `k` stops
    // the mount at another frame, before, during and after the rows build.
    for (let k = 0; k <= 20; k++) {
      const panel = await labelPanel({ budget: 0 });
      const rows = [];
      for (let index = 0; index < 6; index++) {
        const row = document.createElement("p");
        row.textContent = `row ${index}`;
        panel.root.appendChild(row);
        rows.push(row);
      }
      await Promise.resolve();
      for (let frame = 0; frame < k; frame++) {
        flushFrame();
        await Promise.resolve();
      }
      rows[0].textContent = "row zero";
      await drain();
      assert.ok(
        panel.objectOf(/** @type {Text} */ (rows[0].firstChild)),
        `the first row's text is drawn, stopped after ${k} frames`,
      );
      panel.cleanup();
    }
  });
});

describe("a panel's prepare pump and the scene's text account", () => {
  test("a panel under a scene adds what its pump draws to the scene's account", async () => {
    const canvas = stubCanvas();
    const restoreRange = installRange();
    try {
      // A thousand device pixels across a unit held a unit away, so a
      // panel at a centimetre a px measures ten over its distance.
      const renderer = /** @type {any} */ ({
        xr: { isPresenting: false },
        getDrawingBufferSize: (/** @type {THREE.Vector2} */ target) => target.set(1000, 1000),
        initTexture: () => {},
      });
      const camera = new THREE.PerspectiveCamera((2 * Math.atan(0.5) * 180) / Math.PI, 1, 0.1, 100);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      // Under a scene's host, as a panel `render()` mounts is, so the
      // pump has the scene's account to add to.
      const [ctx, driver] = createSceneHost(
        CameraContext.set(
          RendererContext.set(InteractionContext.set({}, new InteractionManager()), renderer),
          camera,
        ),
        renderer,
        {},
      );
      // Kept, as the readout keeps it while it is shown.
      const work = /** @type {TextWork} */ (textWork(ctx));
      const release = work.measure();
      const portal = createPortal(ctx);
      const parent = new THREE.Group();
      // 0.8 device pixels to the px: step 1, under the share of it that
      // prepares the step above.
      placeAndScale(parent, 0, 0, -12.5, 1, 1, 1);
      portal.addTo(parent);
      /** @type {import("justdom-core").Mountable | undefined} */
      let mountable;
      const subscription = $("div", [children(text`a label`)]).subscribe((value) => {
        mountable = value;
      });
      assert.ok(mountable);
      portal.mount(mountable);
      await settle(portal, renderer);
      // A frame as `render()` runs one: the pumps, and then the late phases,
      // which is where the panel measures.
      const frame = async () => {
        flushFrame(renderer);
        runLateFrame(renderer, 0, /** @type {any} */ ({}));
        await nextMacrotask();
      };
      await frame();
      assert.equal(work.longestDrawMs, 0, "nothing prepared at rest");

      // 11.1 units away, 0.9 device pixels to the px: still step 1, and
      // past the share of it that has the pump draw the step above.
      camera.position.z = -1.4;
      camera.updateMatrixWorld();
      for (let count = 0; count < 20 && work.longestDrawMs === 0; count += 1) {
        await frame();
      }
      // Goes red with the panel's pump made without the scene's account.
      assert.ok(work.longestDrawMs > 0, "the scene has how long the run took to draw");

      release();
      subscription.unsubscribe();
      portal.disconnect();
      await drain();
      driver.dispose();
    } finally {
      restoreRange();
      canvas.restore();
    }
  });
});

describe("a panel's walk, answered at the flush", () => {
  test("hands what the walk answers to the batch before it flushes", () => {
    // `flushBatches` is the one place the order's walk reaches the batch.
    // Goes red with the answer dropped: the batch keeps no ink while
    // another panel crosses, and lays nothing again for a base that moved.
    const renderer = /** @type {any} */ ({ xr: { isPresenting: false } });
    const camera = new THREE.PerspectiveCamera();
    const ctx = CameraContext.set(RendererContext.set({}, renderer), camera);
    const batch = paintBatch(new THREE.Group());
    let rebuilt = 0;
    const rebuild = batch.rebuild.bind(batch);
    batch.rebuild = () => {
      rebuilt += 1;
      rebuild();
    };
    let answer = KEEP_INK;
    let cuts = 0;
    const layerOrder = {
      frame: () => answer,
      cut: () => {
        cuts += 1;
      },
    };
    const state = /** @type {import("./portalState.js").PortalState} */ (
      /** @type {unknown} */ ({ ctx, paintBatch: batch, layerOrder })
    );
    flushBatches(state, 1);
    assert.ok(batch.ink.kept, "ink kept while the walk says a panel crosses");
    assert.equal(rebuilt, 1, "and laid by this frame's flush");
    answer = 0;
    flushBatches(state, 2);
    assert.ok(!batch.ink.kept, "and dropped once none does");
    assert.equal(rebuilt, 1, "with nothing laid again");
    answer = REBUILD;
    flushBatches(state, 3);
    assert.equal(rebuilt, 2, "a base that moved lays the draws again");
    assert.equal(cuts, 3, "the cut follows every flush");
  });
});
