/// <reference types="justdom-signal/dom" preserve="true" />
/**
 * The part of this package a page uses with no scene to hand: asking which
 * panel an element is mirrored into, scrolling an element the way a panel
 * scrolls one, and the attributes a panel marks elements with: the field the
 * keyboard types into, and the controls a ray is on and is pressing, and
 * `followUserActions`, for a page that sets those flags with no panel, and
 * `pageHud`, the place an emulator offers on the page for a HUD. Nothing
 * here imports three.js, so a widget that a page shows, and a portal may
 * mirror, can ask these questions without the page's own bundle carrying a
 * renderer it never makes. `index.js` exports the same for a scene.
 */
export {
  ACTIVE_ATTRIBUTE,
  FOCUS_ATTRIBUTE,
  HOVER_ATTRIBUTE,
  KEY_ATTRIBUTE,
  getPortalRoot,
  isRayOnKey,
} from "./elements/portal/portalRoot.js";
export { followUserActions } from "./elements/css/documentStyles.js";
export { scrollElementBy, scrollElementByHand } from "./elements/renderingUpdates.js";
export { pageHud, PAGE_HUD_BUTTON, PAGE_HUD_SCALE } from "./pageHud.js";
