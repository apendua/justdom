/// <reference types="justdom-signal/dom" preserve="true" />
export { dropdown } from "./dropdown.js";
export { isNumericField, keyboard, MOBILE_LAYOUT, NUMERIC_LAYOUT } from "./keyboard.js";
export { KEY_REPEAT_DELAY, KEY_REPEAT_INTERVAL, keyRepeat } from "./keyRepeat.js";
export { scrollable } from "./scrollable.js";
export {
  AVERAGE_MS,
  chartCeiling,
  createDiagnostics,
  createFrameMeter,
  DIAGNOSTICS_VIEWS,
  diagnosticsButton,
  READOUT_MS,
  SAMPLE_COUNT,
  SAMPLE_MS,
  useDiagnostics,
} from "./diagnostics/index.js";

/**
 * @template T
 * @typedef {import('./dropdown.js').DropdownOption<T>} DropdownOption
 */

/**
 * @template T
 * @typedef {import('./dropdown.js').DropdownProps<T>} DropdownProps
 */

/**
 * @typedef {import('./dropdown.js').DropdownClasses} DropdownClasses
 */

/**
 * @typedef {import('./keyboard.js').KeyboardKey} KeyboardKey
 */

/**
 * @typedef {import('./keyboard.js').KeyboardLayout} KeyboardLayout
 */

/**
 * @typedef {import('./keyboard.js').KeyboardModifier} KeyboardModifier
 */

/**
 * @typedef {import('./keyboard.js').KeyboardClasses} KeyboardClasses
 */

/**
 * @typedef {import('./keyboard.js').KeyboardProps} KeyboardProps
 */

/**
 * @typedef {import('./keyboard.js').KeyPress} KeyPress
 */

/**
 * @typedef {import('./keyRepeat.js').KeyRepeat} KeyRepeat
 */

/**
 * @typedef {import('./keyRepeat.js').KeyRepeatOptions} KeyRepeatOptions
 */

/**
 * @typedef {import('./scrollable.js').ScrollableClasses} ScrollableClasses
 */

/**
 * @typedef {import('./scrollable.js').ScrollableProps} ScrollableProps
 */

/**
 * @typedef {import('./diagnostics/diagnostics.js').DiagnosticsControls} DiagnosticsControls
 */

/**
 * @typedef {import('./diagnostics/diagnostics.js').DiagnosticsOptions} DiagnosticsOptions
 */

/**
 * @typedef {import('./diagnostics/frameMeter.js').FrameMeter} FrameMeter
 */

/**
 * @typedef {import('./diagnostics/frameMeter.js').FrameMeterOptions} FrameMeterOptions
 */

/**
 * @typedef {import('./diagnostics/diagnostics.js').DiagnosticsView} DiagnosticsView
 */

/**
 * @typedef {import('./diagnostics/diagnostics.js').DiagnosticsPlace} DiagnosticsPlace
 */

/**
 * @typedef {import('./diagnostics/frameMeter.js').Reading} Reading
 */

/**
 * @typedef {import('./diagnostics/frameMeter.js').Sample} Sample
 */

/**
 * @typedef {import('./diagnostics/frameMeter.js').Averages} Averages
 */

/**
 * @typedef {import('./diagnostics/frameMeter.js').Spread} Spread
 */

/**
 * @typedef {import('./diagnostics/frameMeter.js').FrameCosts} FrameCosts
 */
