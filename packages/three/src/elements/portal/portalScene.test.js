/**
 * A panel under a scene `render()` made, which reaches what it shares with
 * the scene's other panels through the scene (`sceneServices.js`): the
 * scheduler that paces it, the keyboard, and the image cache's release.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { $ } from "justdom-core";
import { InteractionContext, InteractionManager } from "../../interactions.js";
import { createPortal } from "./portal.js";
import { portalSchedulerOf } from "./portalScheduler.js";
import { keyboardSlotOf } from "../input/keyboardSlot.js";
import { acquireImage, releaseImage } from "../controls/image.js";
import "../../test/portalHarness.js";
import { testScene } from "../../test/sceneHost.js";
import { frameTimingOf } from "../../frameTiming.js";
import { runFrame } from "../../scene.js";
import { stubCanvas } from "../../test/stubCanvas.js";
import { deferredLoader } from "../../test/deferredLoader.js";

/**
 * A panel of one empty box under the scene's context, as `render()` hands
 * it to the component.
 *
 * @param {WeakKey} sceneCtx
 * @param {import('./portal.js').PortalOptions} [options]
 */
function panel(sceneCtx, options = {}) {
  const ctx = InteractionContext.set(sceneCtx, new InteractionManager());
  const root = document.createElement("div");
  root.appendChild(document.createElement("div"));
  document.body.appendChild(root);
  const portal = createPortal(ctx, { ...options, root });
  return {
    root,
    cleanup() {
      portal.disconnect();
      root.remove();
    },
  };
}

describe("a panel under a render() scene", () => {
  /** @type {ReturnType<typeof stubCanvas>} */
  let canvas;
  before(() => {
    canvas = stubCanvas();
  });
  after(() => {
    canvas.restore();
  });

  test("is paced by the scene's scheduler", async () => {
    const scene = testScene();
    const scheduler = /** @type {import('./portalScheduler.js').PortalScheduler} */ (
      portalSchedulerOf(scene.ctx)
    );
    let scheduled = 0;
    const schedule = scheduler.schedule;
    scheduler.schedule = (pump) => {
      scheduled++;
      schedule(pump);
    };
    const a = panel(scene.ctx);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.ok(scheduled > 0, "the panel's mount waits on the scene's frames");
    a.cleanup();
    scene.driver.dispose();
  });

  test("shares the scene's keyboard with the scene's other panels", () => {
    const scene = testScene();
    const keyboard = { create: () => $("div") };
    const a = panel(scene.ctx, { keyboard });
    const slot = keyboardSlotOf(scene.ctx);
    const host = slot?.host;
    assert.ok(host, "the first panel put its board host in the scene's slot");
    const b = panel(scene.ctx, { keyboard });
    assert.equal(slot?.host, host, "the second panel found it there");
    a.cleanup();
    b.cleanup();
    scene.driver.dispose();
    assert.equal(slot?.host, null, "taken down with the scene");
  });

  test("lets the scene release the idle pictures when it goes", () => {
    const loader = deferredLoader();
    try {
      const scene = testScene();
      acquireImage("/idle.png");
      const idle = loader.loads[0].land(4, 4).disposed;
      releaseImage("/idle.png");
      const a = panel(scene.ctx);
      a.cleanup();
      assert.equal(idle(), 0);
      scene.driver.dispose();
      assert.equal(idle(), 1);
    } finally {
      loader.restore();
    }
  });

  /**
   * Which accounts a panel's work went to, through its mount, a few frames
   * and a change to its content.
   *
   * @param {import('./portal.js').PortalOptions} options
   */
  async function chargedAccounts(options) {
    const scene = testScene();
    const timing = /** @type {import('../../frameTiming.js').FrameTiming} */ (
      frameTimingOf(scene.ctx)
    );
    timing.measure();
    /** @type {Set<string>} */
    const accounts = new Set();
    let charges = 0;
    timing.charge = (account) => {
      accounts.add(account);
      charges += 1;
    };
    const a = panel(scene.ctx, options);
    const frame = /** @type {XRFrame} */ (/** @type {unknown} */ (null));
    for (let time = 0; time < 100; time += 10) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      scene.driver.frame(time);
      runFrame(scene.renderer, time, frame);
      scene.driver.endFrame();
    }
    a.root.appendChild(document.createElement("div"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    a.cleanup();
    scene.driver.dispose();
    return { accounts: [...accounts], charges };
  }

  test("charges its work to the scene's mirror", async () => {
    const { accounts, charges } = await chargedAccounts({});
    assert.ok(charges > 0, "the mount and the observer were measured");
    assert.deepEqual(accounts, ["mirror"]);
  });

  test("charges an instrument's work to the instruments, not the mirror", async () => {
    // Goes red if any of the portal's entry points forgets the option and
    // charges the readout's own work as the scene's mirror.
    const { accounts, charges } = await chargedAccounts({ instrument: true });
    assert.ok(charges > 0);
    assert.deepEqual(accounts, ["instrument"]);
  });
});
