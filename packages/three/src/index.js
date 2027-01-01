/// <reference types="justdom-signal/dom" preserve="true" />
/// <reference path="./types/three.d.ts" preserve="true" />
export { children, fragment, copy, Nothing, $, layoutEffects } from "./operators.js";
export { list, keyedList, when, branch } from "./core.js";
export { render } from "./render.js";
export {
  useFrame,
  size,
  getCamera,
  CameraContext,
  getScene,
  getXRSession,
  controllers,
  RendererContext,
  runFrame,
} from "./scene.js";
export {
  InteractionContext,
  InteractionManager,
  interactions,
  setLocalMatrix,
  setWorldMatrix,
} from "./interactions.js";
export { place, placeAndScale } from "./elements/place.js";
export { cursors, pointers } from "./pointers.js";
export { mouse, followMouse } from "./mouse.js";
export { isHandOnDraggable } from "./draggables.js";
export { isHandOnKey } from "./keys.js";
export { HOLD_MS, SLOP_PX, PITCH_LIMIT, MIN_FOVY } from "./limits.js";
export { dom } from "./dom.js";
export { createBakery } from "./bakery.js";
export { drag } from "./drag.js";
export {
  carry,
  carryHandle,
  yawOf,
  levelPose,
  beginCarry,
  beginFreeCarry,
  carriedPose,
  applyLevelPose,
} from "./carry.js";
export { createPortal } from "./elements/portal/portal.js";
export { HUD_PANEL_ORDER, OVERLAY_PANEL_ORDER } from "./drawOrder.js";
export {
  ACTIVE_ATTRIBUTE,
  enableThemingMode,
  FOCUS_ATTRIBUTE,
  followUserActions,
  getPortalRoot,
  HOVER_ATTRIBUTE,
  isRenderingSuspended,
  KEY_ATTRIBUTE,
  sampleRenderingUpdates,
  scrollElementBy,
} from "justdom-mirror";
export { enableOutlinesMode, outlinesReport } from "./elements/dev/outlines.js";
export { isTextInput, typeIntoInput } from "./elements/input/typing.js";
export { PREVIEW_ATTRIBUTE } from "./elements/input/keyboardPreview.js";
export { PanelOptionsContext, PortalPluginsContext } from "./panelContexts.js";
export { withPanelOptions } from "./elements/panelOptions.js";
export { HAPTIC_FLAVORS, playHaptic, playHapticAll } from "./elements/input/haptics.js";
export { leafPoint } from "./elements/curve.js";
export { box, LIT_ATTRIBUTE } from "./elements/controls/div.js";
export { setLitMaterial } from "./elements/paint/litBox.js";
export { getContentGroup } from "./elements/contentGroup.js";
export { makeReveal, solveCut } from "./elements/reveal.js";
export {
  createPortalScheduler,
  PortalSchedulerContext,
} from "./elements/portal/portalScheduler.js";
export { createFrameShareBudget } from "./frameShare.js";
export { frameTimingOf, GPU_QUERY_COUNT } from "./frameTiming.js";
export { textWork } from "./elements/textWork.js";
export { createXRButton, requestFrameRate, suppressSessionOffers } from "./xr.js";
export { createSessionButton, createUnsupportedButton } from "./button.js";
export { anchorToViewer } from "./anchor.js";
export { installCrashPanel, CRASH_PANEL_ID } from "./crash.js";
export { pageHud, PAGE_HUD_BUTTON, PAGE_HUD_SCALE } from "./pageHud.js";
export { showPointing } from "./pointing.js";
export {
  canDrawHtmlInCanvas,
  createElementTexture,
  drawInCanvas,
  htmlTextureMaterial,
  paintedElement,
} from "./htmlTexture.js";

/**
 * @template {object} T
 * @typedef {import('./core.js').WritableProps<T>} WritableProps
 */

/**
 * @template {object} T
 * @typedef {import('./core.js').CopyableProps<T>} CopyableProps
 */

/**
 * @typedef {import('./core.js').XREventMap} XREventMap
 */

/**
 * @typedef {import('./core.js').Component} Component
 */

/**
 * @typedef {import('./core.js').Mountable} Mountable
 */

/**
 * @typedef {import('./scene.js').ControllerHandle} ControllerHandle
 */

/**
 * @typedef {import('./interactions.js').Pointers} Pointers
 */

/**
 * @typedef {import('./elements/portal/portal.js').PortalOptions} PortalOptions
 */

/**
 * @typedef {import('./elements/curve.js').PanelHit} PanelHit
 */

/**
 * @typedef {import('./elements/curve.js').LeafOptions} LeafOptions
 */

/**
 * @typedef {import('./elements/curve.js').LeafPoint} LeafPoint
 */

/**
 * @typedef {import('./drawOrder.js').PanelLayer} PanelLayer
 */

/**
 * @typedef {import('./elements/panelOptions.js').PanelOptions} PanelOptions
 */

/**
 * @typedef {import('./elements/textWork.js').TextWork} TextWork
 */

/**
 * @typedef {import('./elements/input/haptics.js').HapticOptions} HapticOptions
 */

/**
 * @typedef {import('./elements/input/haptics.js').HapticFlavor} HapticFlavor
 */

/**
 * @typedef {import('./elements/input/haptics.js').HapticFlavorName} HapticFlavorName
 */

/**
 * @typedef {import('./elements/input/haptics.js').HapticPulse} HapticPulse
 */

/**
 * @typedef {import('./elements/input/haptics.js').HapticEffect} HapticEffect
 */

/**
 * @typedef {import('./elements/portal/portalKeyboard.js').PortalKeyboardOptions} PortalKeyboardOptions
 */

/**
 * @typedef {import('./elements/portal/portalKeyboard.js').KeyboardTarget} KeyboardTarget
 */

/**
 * @typedef {import('./elements/portal/portalKeyboard.js').KeyboardPlacement} KeyboardPlacement
 */

/**
 * @typedef {import('./elements/input/keyboardPreview.js').KeyboardPreviewOptions} KeyboardPreviewOptions
 */

/**
 * @typedef {import('./elements/input/typing.js').KeyPress} KeyPress
 */

/**
 * @typedef {import('./elements/plugins.js').PortalPlugin} PortalPlugin
 */

/**
 * @typedef {import('./elements/controls/div.js').BoxOptions} BoxOptions
 */

/**
 * @typedef {import('./elements/controls/div.js').BoxSurface} BoxSurface
 */

/**
 * @typedef {import('./elements/reveal.js').Reveal} Reveal
 */

/**
 * @typedef {import('justdom-mirror').RevealLayout} RevealLayout
 */

/**
 * @typedef {import('justdom-mirror').RevealLine} RevealLine
 */

/**
 * @typedef {import('./bakery.js').Bakery} Bakery
 */

/**
 * @typedef {import('./bakery.js').BakeryOptions} BakeryOptions
 */

/**
 * @typedef {import('./bakery.js').Face} Face
 */

/**
 * @typedef {import('./pointers.js').CursorOptions} CursorOptions
 */

/**
 * @typedef {import('./mouse.js').MouseView} MouseView
 */

/**
 * @typedef {import('./mouse.js').PointerOptions} PointerOptions
 */

/**
 * @typedef {import('./drag.js').Drag} Drag
 */

/**
 * @typedef {import('./drag.js').DragOptions} DragOptions
 */

/**
 * @typedef {import('./carry.js').Carry} Carry
 */

/**
 * @typedef {import('./carry.js').CarryOptions} CarryOptions
 */

/**
 * @typedef {import('./carry.js').LevelPose} LevelPose
 */

/**
 * @typedef {import('./carry.js').Grip} Grip
 */

/**
 * @template T
 * @typedef {import('./interactions.js').Reactive<T>} Reactive
 */

/**
 * @typedef {import('./frameTiming.js').FrameTiming} FrameTiming
 */
