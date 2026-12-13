import { XRDevice, XRSession, metaQuest3 } from "iwer";
import { DevUI, useKeyMapStore } from "@iwer/devui";
import { pageHud } from "justdom-three/page";
import { shadowClearStateQueries } from "./clearState.js";

/**
 * Keys to move the emulated controllers to, by hand and by the DevUI's name
 * for what the key does (`thumbstick-up`, `trigger`, `squeeze`, `pose` and
 * so on), as `KeyboardEvent.code`s.
 *
 * @typedef {Partial<Record<"left" | "right", Record<string, string>>>} KeyMap
 */

/**
 * @typedef {object} EmulatorOptions
 * @property {boolean} [devUI] Whether to install the dev UI: the headset and
 *   controller panels drawn over the scene. On for a person driving the
 *   app by hand, off for a script that sets the poses itself or
 *   photographs the scene and wants nothing else in the frame. Without it
 *   both controllers start turned away from the scene, so that no ray
 *   reaches anything until the script aims one.
 * @property {KeyMap} [keyMap] Keys to move the dev UI's controllers to. Its
 *   default keymap drives them from WASD, the arrow keys and Q/E/R, so a
 *   game that listens to those keys on a desktop gets each press twice in
 *   the dev UI's play mode: once as its own binding and once as an emulated
 *   thumbstick or button. Ignored without the dev UI.
 */

/**
 * Install an emulated Quest 3 in an ordinary browser, for an app loaded
 * with `?emulator`, and return it.
 *
 * The emulated headset is also left on `window.xrDevice`. It is the only
 * handle a script has on where the viewer is standing and what the
 * controllers are doing, which is how the apps are exercised in a headless
 * browser. It is reachable only from a page that asked for the emulator in
 * the first place, which is the same bargain the dev UI strikes.
 *
 * @param {EmulatorOptions} [options]
 * @returns {XRDevice}
 */
export function install({ devUI = true, keyMap } = {}) {
  console.log("Installing emulator");
  shadowClearStateQueries([window.WebGLRenderingContext, window.WebGL2RenderingContext]);
  const xrDevice = new XRDevice(metaQuest3);
  // Desktop browsers have a navigator.xr of their own that supports nothing,
  // and IWER steps aside for it unless told not to; the whole point of asking
  // for the emulator is to have it stand in for that.
  xrDevice.installRuntime({ forceInstall: true });
  hideFrameRate();
  if (devUI) {
    xrDevice.installDevUI(DevUI);
    offerPageHud();
    const { bindKey } = useKeyMapStore.getState();
    for (const handedness of /** @type {const} */ (["left", "right"])) {
      for (const [action, code] of Object.entries(keyMap?.[handedness] ?? {})) {
        bindKey(handedness, action, code);
      }
    }
  } else {
    turnAway(xrDevice);
  }
  /** @type {Window & { xrDevice?: XRDevice }} */ (window).xrDevice = xrDevice;
  return xrDevice;
}

/**
 * Give a HUD a place on the page (`pageHud`), for the dev UI: the top left
 * corner of the window, which is the one its own panels leave free (its
 * toolbar is along the top in the middle and the controllers' panels are in
 * the bottom corners). Over IWER's canvas, which it stands at 999. Without
 * the dev UI there is none, so a script's screenshot of the page has the
 * scene and nothing else.
 */
export function offerPageHud() {
  const slot = document.createElement("div");
  slot.style.cssText =
    "position:fixed;top:16px;left:16px;z-index:1000;display:flex;flex-direction:column;" +
    "align-items:flex-start;gap:8px;pointer-events:none";
  document.body.append(slot);
  pageHud.set(slot);
}

/**
 * Turn both controllers half round, about the vertical, from where IWER
 * rests them: in front of the head and pointing ahead, with their rays on
 * whatever the scene puts there. A script aims one hand at a time, and a
 * hand it has not aimed would otherwise go on pointing at a panel, so the
 * page would hear two pointers in every step and the other hand's moves
 * could undo what the script checks.
 *
 * @param {XRDevice} xrDevice
 */
function turnAway(xrDevice) {
  for (const controller of Object.values(xrDevice.controllers)) {
    controller.quaternion.set(0, 1, 0, 0);
  }
}

/**
 * Keep the emulated session from saying what rate it runs at. IWER's
 * `XRSession.frameRate` is the emulated device's nominal rate, 120 once
 * `requestFrameRate` has asked for the fastest, but IWER draws its frames on
 * the window's `requestAnimationFrame`, at the monitor's rate. A reader that
 * takes the session at its word, as the diagnostics readout does, would chart
 * a 60 Hz monitor keeping up as a session dropping half its frames. Without
 * the property it measures the rate from the frames instead, as it does on any
 * runtime that does not report one. `supportedFrameRates` and
 * `updateTargetFrameRate` stay, so asking for a rate still works.
 */
export function hideFrameRate() {
  Object.defineProperty(XRSession.prototype, "frameRate", {
    get: () => undefined,
    configurable: true,
    enumerable: false,
  });
}
