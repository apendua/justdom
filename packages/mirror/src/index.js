/// <reference types="justdom-signal/dom" preserve="true" />
/**
 * A page's DOM as justdom signals: a node's computed style, its box, where
 * it sits and its text's lines, each a read that runs again when the page
 * changes what it answered.
 *
 * The package draws nothing and imports nothing of three.js. It is the half
 * of `justdom-three` that follows the page, and `justdom-three` is its one
 * user today: what is exported here is what that package's modules import,
 * and it changes with them. A page with no scene takes what it needs from
 * `justdom-mirror/page`, and a test from `justdom-mirror/testing`.
 */

// The mirror: what is told of every change to the page, and tells what follows it.
export { DomMirror, createMirror } from "./elements/mirror.js";

// What a node holds, as signals: its style, its box, where it sits and its text's lines.
export { nodeDerived } from "./elements/mirror/records.js";
export { nodeCache } from "./elements/mirror/nodeCaches.js";
export {
  getAttributeCached,
  getAttributeNamesCached,
  getCheckedCached,
  getChildNodes,
  getComputedStyleCached,
  getLayoutStyleCached,
  getOpacity,
  getParentElement,
  getTextDataCached,
  getTransformStyle,
  hasTransform,
  hidesVisibility,
  isPortalRoot,
  isTransformed,
  isVisibilityHidden,
} from "./elements/mirror/styleReads.js";
export {
  CLIPS,
  LIST_ITEM,
  OVERLAY,
  clipsOverflow,
  getBorderBoxSize,
  getReflowContext,
  getScrollOffset,
  getStyleFeatures,
  hasBackgroundUrl,
  movesAgainstScroll,
  untransformedOffset,
} from "./elements/mirror/geometryReads.js";
export {
  getBoxOffset,
  getInteriorClipBox,
  getLocalClipBox,
} from "./elements/mirror/placementReads.js";
export {
  counterpart,
  getFirstLine,
  getTextLayout,
  measureGeneratedBox,
  trackCharacterEdges,
  withMeasuringRange,
} from "./elements/mirror/textLayout.js";
export { createMeasurementClone, describeStillStyle } from "./elements/mirror/measurementClones.js";
export {
  describeElement,
  frameFor,
  getPanelFrame,
  measureClientRect,
  probePanelFrame,
  watchPageGeometry,
} from "./elements/panelFrame.js";
export { preservesWhitespace, textLinesEqual } from "./elements/textLines.js";
export {
  UNBOUNDED,
  UNCLIPPED,
  clipBoxContains,
  clipBoxEqual,
  clipBoxShows,
  intersectClipBoxes,
  toLocalClipBox,
} from "./elements/clipBox.js";

// What a change to the page reaches: the rules a mutation and a style sheet are read by.
export {
  BUSY_ATTRIBUTE,
  LOADING_ATTRIBUTE,
  OBSERVER_OPTIONS,
  isBookkeepingMutation,
} from "./elements/mirror/mutationRules.js";
export {
  enableThemingMode,
  followUserActions,
  getGeneratedSelectors,
  watchDocumentStyles,
} from "./elements/css/documentStyles.js";

// What changes with no mutation: animations, an ancestor's attributes, and the rendering
// step a page loses in a headset.
export { createAnimationClock } from "./elements/portal/animationClock.js";
export { watchAncestorAnimations } from "./elements/portal/ancestorAnimations.js";
export { watchAncestorAttributes } from "./elements/portal/ancestorAttributes.js";
export {
  isHandScroll,
  isRenderingSuspended,
  sampleRenderingUpdates,
  scrollElementBy,
  scrollElementByHand,
} from "./elements/renderingUpdates.js";

// Small pieces the above share with what draws the page.
export {
  ACTIVE_ATTRIBUTE,
  CHECKED_ATTRIBUTE,
  ELEMENT_FLAGS,
  FOCUS_ATTRIBUTE,
  HOVER_ATTRIBUTE,
  KEY_ATTRIBUTE,
  PORTAL_ATTRIBUTE,
  getPortalRoot,
  isRayOnKey,
} from "./elements/portal/portalRoot.js";
export { holdShared, shadowAccessor } from "./elements/shadowAccessor.js";
export {
  SVG_NAMESPACE,
  findSvgElement,
  isSvgElement,
  isSvgRoot,
  readBBox,
} from "./elements/svgNodes.js";
export { matrixScratch, readMatrix, readNumber, scanned } from "./elements/css/cssNumbers.js";
export {
  emptyTally,
  isProbing,
  probeRecalculation,
  setProbing,
  takeTallies,
  unprobed,
} from "./elements/dev/outlineProbe.js";

// The types in the signatures above.
/** @typedef {import("./elements/mirror/geometryReads.js").BorderBoxSize} BorderBoxSize */
/** @typedef {import("./elements/mirror/textLayout.js").ClientBox} ClientBox */
/** @typedef {import("./elements/mirror/textLayout.js").GeneratedLayout} GeneratedLayout */
/** @typedef {import("./elements/mirror/textLayout.js").TextBounds} TextBounds */
/** @typedef {import("./elements/panelFrame.js").PanelFrame} PanelFrame */
/** @typedef {import("./elements/textLines.js").RevealLayout} RevealLayout */
/** @typedef {import("./elements/textLines.js").RevealLine} RevealLine */
/** @typedef {import("./elements/textLines.js").TextLine} TextLine */
/** @typedef {import("./elements/clipBox.js").ClipBox} ClipBox */
/** @typedef {import("./elements/portal/animationClock.js").MutationBatch} MutationBatch */
/** @typedef {import("./elements/dev/outlineProbe.js").Tally} Tally */
