/**
 * The readout on the page, for an emulated session: the HUD's own card,
 * opened and closed by a chip that sits with the emulator's buttons.
 */
import { Signal } from "justdom-signal";
import { $, children, on, set, style, text, when } from "justdom-core";
import { SAMPLE_COUNT } from "./frameMeter.js";
import { card, chartBar, fpsColour, fpsText } from "./panel.js";
import {
  chip,
  chipCaret,
  chipChart,
  chipReading,
  chipUnit,
  pageCard,
  pageReadout,
} from "./styles.js";

/**
 * @import {Mountable} from 'justdom-core';
 * @import {Source} from 'justdom-signal';
 * @import {DiagnosticsControls} from './diagnostics.js';
 */

/** Where the page keeps whether the card is open, across reloads. */
export const OPEN_KEY = "justdom-diagnostics-open";

/** How many of the chart's newest bars the chip shows. */
export const CHIP_BARS = 12;

/**
 * Whether the card is open under the chip. The page's alone: the headset's
 * HUD has no chip, and the app's switch (`DiagnosticsControls.visible`)
 * still shows and hides the chip and the card together. One for the page
 * rather than one per scene, so a second session, or a reload, opens the
 * readout as the last one left it. Read from storage the first time a chip
 * is drawn, and closed where storage is missing or refused.
 *
 * @type {Signal<boolean> | null}
 */
let open = null;

/** @returns {Signal<boolean>} */
function openState() {
  if (!open) {
    let stored = null;
    try {
      stored = globalThis.localStorage?.getItem(OPEN_KEY) ?? null;
    } catch {
      // A page whose storage is blocked keeps the card closed.
    }
    open = Signal.of(stored === "1");
  }
  return open;
}

/**
 * @param {boolean} next
 */
function setOpen(next) {
  openState().set(next);
  try {
    globalThis.localStorage?.setItem(OPEN_KEY, next ? "1" : "0");
  } catch {
    // Remembered for this page only.
  }
}

/**
 * The chip: the frame rate in its band's colour, the chart's newest
 * `CHIP_BARS` bars (the last 24 seconds), and which way a tap will go.
 *
 * @param {DiagnosticsControls} controls
 * @returns {Source<Mountable>}
 */
function readoutChip(controls) {
  const isOpen = openState();
  return $("button", [
    set("className", chip),
    // A press leaves the keyboard where it was. A focused chip would take
    // the next Space or Enter as another press, and in the desktop emulator
    // those keys are the app's.
    on("mousedown", (event) => {
      event.preventDefault();
    }),
    on("click", () => {
      setOpen(!isOpen.get());
    }),
    children(
      $("span", [
        set("className", chipReading),
        style("color", () => fpsColour(controls)),
        children(text`${() => fpsText(controls)}`),
      ]),
      $("span", [set("className", chipUnit), children(text`FPS`)]),
      $("span", [
        set("className", chipChart),
        children(
          ...Array.from({ length: CHIP_BARS }, (_, i) =>
            chartBar(controls, SAMPLE_COUNT - CHIP_BARS + i),
          ),
        ),
      ]),
      $("span", [set("className", chipCaret), children(text`${() => (isOpen.get() ? "▲" : "▼")}`)]),
    ),
  ]);
}

/**
 * The readout as a page shows it, in the place an emulator offers
 * (`pageHud`): the chip, and the HUD's card under it while it is open. The
 * card is the very one the HUD projects (`card`), reading the same controls,
 * so it switches views, colours and counts exactly as the HUD does.
 *
 * @param {DiagnosticsControls} controls
 * @returns {Source<Mountable>}
 */
export function PageReadout(controls) {
  return $("div", [
    set("className", pageReadout),
    children(
      readoutChip(controls),
      when(
        () => openState().get(),
        () => $("div", [set("className", pageCard), children(card(controls))]),
      ),
    ),
  ]);
}
