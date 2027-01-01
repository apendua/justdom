import * as THREE from "three";
import {
  InteractionContext,
  InteractionManager,
  PanelOptionsContext,
  RendererContext,
  runFrame,
} from "justdom-three";

/**
 * @import { Subscribable } from "justdom-signal";
 * @import { Component, PanelOptions } from "justdom-three";
 */

const FRAME = 1000 / 90;

/**
 * A book's markup in the document: covers and `count` pages, each an empty
 * element with a background unless `content` puts something in it.
 *
 * @param {number} count
 * @param {(page: number) => string} [content]
 */
export function markup(count, content = () => "") {
  const source = document.createElement("div");
  source.innerHTML = [
    `<section data-book="cover"></section>`,
    ...Array.from({ length: count }, (_, i) => `<section>${content(i + 1)}</section>`),
    `<section data-book="back-cover"></section>`,
  ].join("");
  document.body.append(source);
  const children = /** @type {HTMLElement[]} */ ([...source.children]);
  return { source, page: (/** @type {number} */ number) => children[number], children };
}

/**
 * A scene with no renderer but its events and its frames, which the test
 * runs, and one hand.
 *
 * @param {PanelOptions} [panelOptions]
 */
export function testScene(panelOptions) {
  const xr = new THREE.EventDispatcher();
  const renderer = /** @type {THREE.WebGLRenderer} */ (/** @type {unknown} */ ({ xr }));
  const manager = new InteractionManager();
  let ctx = InteractionContext.set(RendererContext.set({}, renderer), manager);
  if (panelOptions) {
    ctx = PanelOptionsContext.set(ctx, panelOptions);
  }
  const root = new THREE.Scene();

  const hand = /** @type {THREE.XRTargetRaySpace} */ (
    /** @type {unknown} */ (new THREE.Object3D())
  );
  /** @type {Set<XRFrameRequestCallback>} */
  const casts = new Set();
  manager
    .addController(hand, (cast) => {
      casts.add(cast);
      return () => casts.delete(cast);
    })
    .subscribe({});

  const noFrame = /** @type {XRFrame} */ (/** @type {unknown} */ ({}));
  let now = 1000;

  const self = {
    ctx,
    xr,
    root,
    /** Run a frame, `ms` after the last one. */
    frame(ms = FRAME) {
      now += ms;
      runFrame(renderer, now, noFrame);
      root.updateMatrixWorld();
      for (const cast of casts) cast(now, noFrame);
    },
    /** Run frames that take no time until panels have had time to load. */
    async settle() {
      for (let i = 0; i < 40; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        self.frame(0);
      }
    },
    /** Run frames for a while. @param {number} ms */
    run(ms) {
      for (let passed = 0; passed < ms; passed += FRAME) self.frame();
    },
    /**
     * Mount a component in the scene. What it returns takes it out.
     *
     * @param {Subscribable<Component>} component
     */
    mount(component) {
      /** @type {(() => void) | undefined} */
      let remove;
      const subscription = component.subscribe({
        next: (value) => {
          remove = value.addTo(root);
        },
        error: (err) => {
          throw err;
        },
      });
      return () => {
        remove?.();
        subscription.unsubscribe();
      };
    },
    /** Point the hand straight down at a place. @param {number} x @param {number} y */
    aim(x, y) {
      hand.position.set(x, y, 1);
      hand.updateMatrixWorld(true);
      hand.dispatchEvent(/** @type {never} */ ({ type: "move" }));
      self.frame(0);
    },
    /** @param {"selectstart" | "selectend"} type */
    trigger(type) {
      hand.dispatchEvent(/** @type {never} */ ({ type, data: null }));
    },
    press() {
      self.trigger("selectstart");
      self.trigger("selectend");
    },
    /** @param {string} name */
    part(name) {
      const found = root.getObjectByName(name);
      if (!(found instanceof THREE.Mesh)) throw new Error(`There is no ${name}`);
      return found;
    },
  };
  return self;
}
