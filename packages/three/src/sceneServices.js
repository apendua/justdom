/**
 * What a scene made by `render()` keeps for the layers above it.
 *
 * `render()` builds the scene, and the panel layer above it wants things
 * that live as long as the scene: one portal scheduler for every panel,
 * one keyboard, the image cache emptied when the scene goes. `render()`
 * cannot make them, since that would import upward
 * (`src/test/layers.test.js` has the layers). So it hands out a host
 * instead, and the layer above makes what it needs on the host, the first
 * time a panel asks.
 *
 * The rules:
 *
 * - A service is a function that makes one value for a scene. The scene
 *   makes it the first time `sceneService` asks for it under the scene's
 *   context, and hands the same value back after that. The function is the
 *   key, so a service is a function declared once, at the top of a module.
 * - Nothing is made before it is asked for. A scene that mounts no panel
 *   makes no scheduler and loads no image code, and a panel module loaded
 *   after `render()` started (a dynamic import) finds the scene as one
 *   loaded before it would.
 * - `sceneService` outside a scene, as on a plain page or under a test
 *   runner, makes nothing and answers `null`. The caller does without, as
 *   a portal with no scene does.
 * - A service hooks into the scene's end through the host: `onDispose` is
 *   called once when the scene is taken down. A service made after the
 *   scene went is disposed at once.
 * - What the scene knows from its own frames, the share of a frame its
 *   panels may spend, is kept by the host from the scene's first frame,
 *   not by a service from its first ask: a panel mounted into a scene
 *   that has been drawing for a while is paced by the frames before it,
 *   which its own work cannot stretch (`frameShare.js`).
 * - The host's `ctx` is the scene's whole context, the one `render()` hands
 *   to the component, with the renderer, the camera and the controllers in
 *   it. A service reads it when it is made, which is always from a panel
 *   mounted under that context.
 */
import { createProperty } from "justdom-signal";
import { createFrameShareBudget } from "./frameShare.js";

/**
 * @import * as THREE from "three";
 * @import {RenderOptions} from './render.js';
 * @import {FrameTiming} from './frameTiming.js';
 */

/**
 * @typedef {object} SceneHost
 * @property {THREE.WebGLRenderer} renderer
 * @property {RenderOptions} options What `render()` was
 *   given, for a service that takes an option of its own from there.
 * @property {WeakKey} ctx The scene's whole context.
 * @property {() => number} frameBudget The share of the frame its panels
 *   may spend, in milliseconds, from the frames the scene has drawn.
 * @property {(fn: () => void) => void} onDispose
 * @property {FrameTiming | null} timing What the frames cost, once
 *   something has asked (`frameTimingOf`); null until then.
 */

/**
 * @template T
 * @typedef {(host: SceneHost) => T} SceneService
 */

/**
 * @typedef {object} SceneHostDriver
 * @property {(time: number) => void} frame Called at the top of every
 *   frame, with its time.
 * @property {() => void} beginApp Called before the frame callbacks.
 * @property {() => void} endApp Called after them.
 * @property {() => void} beginDraw Called before `renderer.render()`.
 * @property {() => void} endDraw Called after it.
 * @property {() => void} endFrame Called once the frame has drawn.
 * @property {() => void} dispose Runs every service's disposal, once.
 */

/**
 * How many draws of the panels' own materials there have been, counted by
 * the hook each of them has (`keepProgram`) whether or not anything reads
 * it, since an increment is less than the check would be. A scene being
 * measured reads it on each side of `renderer.render()` and keeps the
 * difference as its `mirrorDraws`.
 */
export const panelDraws = { count: 0 };

/** The host of the scene a context is under, or null outside one. */
const SceneHostContext = createProperty(
  /** @returns {(SceneHost & { services: Map<SceneService<unknown>, unknown> }) | null} */
  () => null,
);

/**
 * The hosts of the scenes being drawn, by their renderers.
 *
 * @type {WeakMap<THREE.WebGLRenderer, SceneHost>}
 */
const hostsByRenderer = new WeakMap();

/**
 * The host of the scene `renderer` draws, or null before `render()` has
 * made it or after the scene has gone: for a context made before the host,
 * as `render()`'s own controllers' is.
 *
 * @param {THREE.WebGLRenderer} renderer
 * @returns {SceneHost | null}
 */
export function sceneHostOfRenderer(renderer) {
  return hostsByRenderer.get(renderer) ?? null;
}

/**
 * The host of the scene `ctx` is under, or null outside one.
 *
 * @param {WeakKey} ctx
 * @returns {SceneHost | null}
 */
export function sceneHostOf(ctx) {
  return SceneHostContext.get(ctx);
}

/**
 * The value `service` makes for the scene `ctx` is under, made on the first
 * ask; `null` outside a scene.
 *
 * @template T
 * @param {WeakKey} ctx
 * @param {SceneService<T>} service
 * @returns {T | null}
 */
export function sceneService(ctx, service) {
  const host = SceneHostContext.get(ctx);
  if (!host) {
    return null;
  }
  if (!host.services.has(service)) {
    host.services.set(service, service(host));
  }
  return /** @type {T} */ (host.services.get(service));
}

/**
 * A host for the scene whose context `ctx` is, and that context with the
 * host in it: the one to hand to the component. `render()` calls it last,
 * once everything else is in the context.
 *
 * @param {WeakKey} ctx
 * @param {THREE.WebGLRenderer} renderer
 * @param {RenderOptions} options
 * @returns {[WeakKey, SceneHostDriver]}
 */
export function createSceneHost(ctx, renderer, options) {
  const share = createFrameShareBudget();
  let previous = 0;
  /** @type {Array<() => void>} */
  const disposals = [];
  let disposed = false;
  const host = {
    renderer,
    options,
    /** @type {WeakKey} */
    ctx,
    frameBudget: share.budget,
    /** @type {FrameTiming | null} */
    timing: null,
    /** @param {() => void} fn */
    onDispose(fn) {
      if (disposed) {
        fn();
      } else {
        disposals.push(fn);
      }
    },
    /** @type {Map<SceneService<unknown>, unknown>} */
    services: new Map(),
  };
  host.ctx = SceneHostContext.set(ctx, host);
  hostsByRenderer.set(renderer, host);
  return [
    host.ctx,
    {
      frame(time) {
        if (host.timing?.measuring) {
          host.timing.begin(performance.now());
        }
        if (previous) {
          share.sample(time - previous);
        }
        previous = time;
      },
      beginApp() {
        if (host.timing?.measuring) {
          host.timing.beginApp(performance.now());
        }
      },
      endApp() {
        if (host.timing?.measuring) {
          host.timing.endApp(performance.now());
        }
      },
      beginDraw() {
        if (host.timing?.measuring) {
          host.timing.beginDraw(performance.now(), panelDraws.count);
        }
      },
      endDraw() {
        if (host.timing?.measuring) {
          host.timing.endDraw(
            performance.now(),
            renderer.info?.render.calls ?? 0,
            panelDraws.count,
          );
        }
      },
      endFrame() {
        if (host.timing?.measuring) {
          host.timing.end(performance.now());
        }
      },
      dispose() {
        if (disposed) {
          return;
        }
        disposed = true;
        if (hostsByRenderer.get(renderer) === host) {
          hostsByRenderer.delete(renderer);
        }
        for (const fn of disposals.splice(0)) {
          fn();
        }
      },
    },
  ];
}
