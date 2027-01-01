/// <reference types="justdom-signal/dom" preserve="true" />
/**
 * The part of this package a page uses with no scene to hand: asking which
 * panel an element is mirrored into, scrolling an element the way a panel
 * scrolls one, and the attributes a panel marks elements with: the field the
 * keyboard types into, and the controls a ray is on and is pressing, and
 * `followUserActions`, for a page that sets those flags with no panel, and
 * `pageHud`, the place an emulator offers on the page for a HUD, and
 * `showPointing`, which one clears to hide the beams and the cursors, and
 * `isHandOnKey`, for a layer that plays the hands, with `keyHands`, the
 * panels' answers it asks, for a test of such a layer to answer in place of
 * a panel, and `isHandOnDraggable` with `draggableHands`, the same for what
 * `drag()` picks up. Nothing here imports three.js, so a widget that a page
 * shows, and a portal may mirror, can ask these questions without the
 * page's own bundle carrying a renderer it never makes. `index.js` exports the same for a
 * scene, but for `keyHands` and `draggableHands`.
 */
export {
  ACTIVE_ATTRIBUTE,
  FOCUS_ATTRIBUTE,
  followUserActions,
  getPortalRoot,
  HOVER_ATTRIBUTE,
  KEY_ATTRIBUTE,
  scrollElementBy,
  scrollElementByHand,
} from "justdom-mirror/page";
export { draggableHands, isHandOnDraggable } from "./draggables.js";
export { isHandOnKey, keyHands } from "./keys.js";
export { pageHud, PAGE_HUD_BUTTON, PAGE_HUD_SCALE } from "./pageHud.js";
export { showPointing } from "./pointing.js";
