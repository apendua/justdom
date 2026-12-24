/**
 * What a test of the mirror, or of a package built on it, reaches and no
 * page does: the switches that reset or guard the mirror's module state
 * between tests, a few reads a test asserts on directly, and what stands a
 * page up under jsdom.
 */

// What a node holds, as signals: its style, its box, where it sits and its text's lines.
export { guardLayoutStylesForTests } from "./elements/mirror/styleReads.js";
export { getContentPosition, getObjectPosition } from "./elements/mirror/geometryReads.js";
export { resetMeasuringRangeForTests, tracksCharacterEdges } from "./elements/mirror/textLayout.js";

// What a change to the page reaches: the rules a mutation and a style sheet are read by.
export { generatedHost, splitSelectorList } from "./elements/css/styleRules.js";

// What changes with no mutation: animations, an ancestor's attributes, and the rendering
// step a page loses in a headset.
export {
  announceScrollsForTests,
  resetRenderingUpdatesForTests,
} from "./elements/renderingUpdates.js";

// What stands a page up for a test: a clock, events, frames, a staged root.
export { clientRect } from "./testing/clientRect.js";
export { fakeClock } from "./testing/clock.js";
export { forgetComputedStyles } from "./testing/computedStyles.js";
export { countEvaluations, countMarking } from "./testing/evaluations.js";
export { syntheticEvent } from "./testing/events.js";
export { PAST_THE_TIMEOUT, fakeFrames, renderingStep } from "./testing/frames.js";
export { observedMirror } from "./testing/observedMirror.js";
export { stagedRoot } from "./testing/stagedRoot.js";

// The scan a package runs over its own sources for a cache kept per node.
export { unmarkedNodeMaps } from "./testing/nodeMaps.js";
