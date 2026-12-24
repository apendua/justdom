/// <reference types="justdom-signal/dom" preserve="true" />
/**
 * What a page with no scene uses of the mirror: the flags a ray sets on the
 * page's elements, the rules that answer them as `:hover` and `:focus` are
 * answered, and the scrolls a hand makes. `justdom-three/page` exports these
 * names from here, so that a page importing them loads these few modules
 * and not everything the main entry reaches.
 */

// What a change to the page reaches: the rules a mutation and a style sheet are read by.
export { followUserActions } from "./elements/css/documentStyles.js";

// What changes with no mutation: animations, an ancestor's attributes, and the rendering
// step a page loses in a headset.
export { scrollElementBy, scrollElementByHand } from "./elements/renderingUpdates.js";

// Small pieces the above share with what draws the page.
export {
  ACTIVE_ATTRIBUTE,
  FOCUS_ATTRIBUTE,
  HOVER_ATTRIBUTE,
  KEY_ATTRIBUTE,
  getPortalRoot,
  isRayOnKey,
} from "./elements/portal/portalRoot.js";
