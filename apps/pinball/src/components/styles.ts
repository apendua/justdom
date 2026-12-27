/**
 * The panels' dress. Solid colours, borders, corner radii and text, because
 * that is what a projected panel draws; a rule under a title is `border: 0`
 * with one side put back, since a panel reads one border colour for the box.
 * Sizes are in pixels, which are millimetres on the panels as they are
 * placed: nothing to read is under 14px and nothing to press is under 46.
 * apps/marblerun's styles explain both at length.
 */
import type { DropdownClasses } from "justdom-three-ui";
import { fontFace, renderText, stylesheet, CLASS_NAME } from "justdom-core";
import titleFontFile from "@apendua.dev/media/fonts/ZenDots-Regular.ttf";
import bodyFontFile from "@apendua.dev/media/fonts/Quicksand-wght.ttf";
import { palette } from "../palette.ts";

export const titleFont = fontFace(titleFontFile);
export const bodyFont = fontFace(bodyFontFile, { fontWeight: "300 700" });

/** The smallest a ray should be asked to hit. */
const TARGET = "46px";

export const BACKGLASS_WIDTH = 440;
export const CONTROLS_WIDTH = 320;

export const card = stylesheet`
  .${CLASS_NAME} {
    box-sizing: border-box;
    font-family: '${bodyFont}';
    font-weight: 500;
    font-size: 15px;
    background: ${palette.panel};
    border: 2px solid ${palette.panelEdge};
    border-radius: 14px;
    padding: 14px;
    color: ${palette.panelText};
  }
`;

export const backglass = stylesheet`
  .${CLASS_NAME} {
    width: ${BACKGLASS_WIDTH}px;
    text-align: center;
  }
`;

export const controls = stylesheet`
  .${CLASS_NAME} {
    width: ${CONTROLS_WIDTH}px;
  }
`;

export const title = stylesheet`
  .${CLASS_NAME} {
    font-family: '${titleFont}';
    text-transform: uppercase;
    letter-spacing: 0.18em;
    font-size: 26px;
    color: ${palette.score};
    padding: 4px 0 2px;
  }
`;

export const subtitle = stylesheet`
  .${CLASS_NAME} {
    font-size: 13px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: ${palette.panelLabel};
    border: 0 solid ${palette.wellEdge};
    border-bottom-width: 2px;
    padding: 0 0 10px;
    margin-bottom: 12px;
  }
`;

/** The score, in the machined face, as a backglass would light it. */
export const score = stylesheet`
  .${CLASS_NAME} {
    font-family: '${titleFont}';
    font-size: 48px;
    line-height: 1.1;
    letter-spacing: 0.06em;
    color: ${palette.score};
    background: ${palette.well};
    border: 1px solid ${palette.wellEdge};
    border-radius: 10px;
    padding: 10px 12px;
  }
`;

export const readouts = stylesheet`
  .${CLASS_NAME} {
    display: flex;
    gap: 10px;
    margin-top: 10px;
  }

  .${CLASS_NAME} > * {
    flex: 1 1 0;
    min-width: 0;
  }
`;

export const readout = stylesheet`
  .${CLASS_NAME} {
    background: ${palette.well};
    border: 1px solid ${palette.wellEdge};
    border-radius: 10px;
    padding: 8px 10px;
  }
`;

export const readoutLabel = stylesheet`
  .${CLASS_NAME} {
    font-size: 12px;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: ${palette.panelLabel};
  }
`;

export const readoutValue = stylesheet`
  .${CLASS_NAME} {
    font-size: 20px;
    font-weight: 700;
    color: ${palette.panelText};
  }
`;

export const status = stylesheet`
  .${CLASS_NAME} {
    margin-top: 12px;
    font-size: 16px;
    font-weight: 600;
    color: ${palette.panelText};
  }
`;

export const panelTitle = stylesheet`
  .${CLASS_NAME} {
    font-family: '${titleFont}';
    text-transform: uppercase;
    letter-spacing: 0.15em;
    font-size: 13px;
    color: ${palette.pointer};
    border: 0 solid ${palette.wellEdge};
    border-bottom-width: 2px;
    padding: 0 2px 9px;
    margin: 14px 0 11px;
  }

  .${CLASS_NAME}:first-child {
    margin-top: 0;
  }
`;

export const button = stylesheet`
  .${CLASS_NAME} {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: ${TARGET};
    background: ${palette.button};
    border: 2px solid ${palette.buttonEdge};
    text-align: center;
    font-size: 16px;
    font-weight: 600;
    letter-spacing: 0.03em;
    padding: 8px 12px;
    margin: 8px 0 0;
    border-radius: 12px;
    color: ${palette.buttonText};
    cursor: pointer;
    user-select: none;
  }

  .${CLASS_NAME}:hover, .${CLASS_NAME}[data-xr-hover] {
    background: ${palette.buttonHover};
  }
`;

/** The one filled button: the game starts here. */
export const primaryButton = stylesheet`
  .${CLASS_NAME} {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: ${TARGET};
    background: ${palette.primary};
    border: 2px solid ${palette.primaryEdge};
    text-align: center;
    font-size: 16px;
    font-weight: 700;
    letter-spacing: 0.03em;
    padding: 8px 12px;
    margin: 8px 0 0;
    border-radius: 12px;
    color: ${palette.primaryText};
    cursor: pointer;
    user-select: none;
  }

  .${CLASS_NAME}:hover, .${CLASS_NAME}[data-xr-hover] {
    background: ${palette.primaryHover};
  }
`;

/**
 * A button that is held rather than pressed: a flipper button, the plunger.
 * It lights while it is down, from the page's own `:active` or from the flag
 * a ray sets, so a held flipper reads as held.
 */
export const holdButton = stylesheet`
  .${CLASS_NAME} {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: ${TARGET};
    background: ${palette.button};
    border: 2px solid ${palette.buttonEdge};
    text-align: center;
    font-size: 16px;
    font-weight: 600;
    letter-spacing: 0.03em;
    padding: 8px 12px;
    margin: 8px 0 0;
    border-radius: 12px;
    color: ${palette.buttonText};
    cursor: pointer;
    user-select: none;
    touch-action: none;
  }

  .${CLASS_NAME}:hover, .${CLASS_NAME}[data-xr-hover] {
    background: ${palette.buttonHover};
  }

  .${CLASS_NAME}[data-held] {
    background: ${palette.buttonHeld};
    border-color: ${palette.primaryEdge};
    color: ${palette.primaryText};
  }
`;

export const row = stylesheet`
  .${CLASS_NAME} {
    display: flex;
    align-items: stretch;
    gap: 8px;
  }

  .${CLASS_NAME} > * {
    flex: 1 1 0;
    min-width: 0;
  }
`;

/** The plunger's charge, as a bar under its button. */
export const gauge = stylesheet`
  .${CLASS_NAME} {
    height: 8px;
    margin-top: 6px;
    background: ${palette.well};
    border: 1px solid ${palette.wellEdge};
    border-radius: 999px;
    overflow: hidden;
  }
`;

export const gaugeFill = stylesheet`
  .${CLASS_NAME} {
    height: 100%;
    background: ${palette.score};
    border-radius: 999px;
  }
`;

export const guideRow = stylesheet`
  .${CLASS_NAME} {
    display: flex;
    align-items: baseline;
    gap: 10px;
    background: ${palette.well};
    border: 1px solid ${palette.wellEdge};
    border-radius: 10px;
    padding: 8px 10px;
    margin-top: 7px;
  }

  .${CLASS_NAME}:first-child {
    margin-top: 0;
  }
`;

export const guideKey = stylesheet`
  .${CLASS_NAME} {
    flex: 0 0 96px;
    font-size: 12px;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: ${palette.pointer};
  }
`;

export const guideText = stylesheet`
  .${CLASS_NAME} {
    flex: 1 1 auto;
    font-size: 14px;
    line-height: 1.3;
    color: ${palette.panelText};
  }
`;

/** A knob, name over dial over reading over its two steps. */
export const knob = stylesheet`
  .${CLASS_NAME} {
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    background: ${palette.well};
    border: 1px solid ${palette.wellEdge};
    border-radius: 12px;
    padding: 10px 10px 2px;
  }
`;

export const knobName = stylesheet`
  .${CLASS_NAME} {
    font-size: 12px;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    text-align: center;
    color: ${palette.panelLabel};
  }
`;

export const knobValue = stylesheet`
  .${CLASS_NAME} {
    font-size: 18px;
    font-weight: 700;
    text-align: center;
    color: ${palette.panelText};
  }
`;

/**
 * The dial: a round face with a mark at its top, turned by a \`transform\`,
 * which a panel takes as a matrix write rather than a new layout. Large
 * enough to be taken hold of with a ray.
 */
export const dial = stylesheet`
  .${CLASS_NAME} {
    position: relative;
    width: 64px;
    height: 64px;
    margin: 8px auto;
    border-radius: 50%;
    background: ${palette.button};
    border: 2px solid ${palette.buttonEdge};
    cursor: pointer;
    user-select: none;
    touch-action: none;
  }

  .${CLASS_NAME}:hover, .${CLASS_NAME}[data-xr-hover] {
    background: ${palette.buttonHover};
  }
`;

export const dialFace = stylesheet`
  .${CLASS_NAME} {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
  }
`;

export const dialMark = stylesheet`
  .${CLASS_NAME} {
    position: absolute;
    top: 5px;
    left: 50%;
    width: 6px;
    height: 18px;
    margin-left: -3px;
    border-radius: 3px;
    background: ${palette.score};
  }
`;

const tableRoot = stylesheet`
  .${CLASS_NAME} {
    position: relative;
    margin: 8px 0 0;
  }
`;

/**
 * The closed table picker: one of the panel's buttons, naming the table
 * standing now, with its caret pushed to the far end. The doubled class
 * outranks `button`'s centring and margin whichever stylesheet comes first.
 */
const tablePickerLayout = stylesheet`
  .${CLASS_NAME}.${CLASS_NAME} {
    justify-content: space-between;
    gap: 8px;
    margin: 0;
    text-align: left;
  }
`;

const tableCaret = stylesheet`
  .${CLASS_NAME} {
    font-size: 14px;
    line-height: 1;
    color: ${palette.panelLabel};
  }
`;

/**
 * Opens downward, over the knobs under it: the picker is near the panel's
 * top, so the list stays on the panel. Absolute, so opening it does not
 * grow the panel and slide it out from under the ray that opened it.
 */
const tableMenu = stylesheet`
  .${CLASS_NAME} {
    box-sizing: border-box;
    position: absolute;
    z-index: 1;
    left: 0;
    right: 0;
    top: 100%;
    margin-top: 6px;
    padding: 4px;
    background: ${palette.panel};
    border: 2px solid ${palette.buttonEdge};
    border-radius: 12px;
  }
`;

const tableOption = stylesheet`
  .${CLASS_NAME} {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    min-height: ${TARGET};
    padding: 0 12px;
    border-radius: 8px;
    font-size: 16px;
    color: ${palette.buttonText};
    cursor: pointer;
    user-select: none;
  }

  .${CLASS_NAME}:hover, .${CLASS_NAME}[data-xr-hover] {
    background: ${palette.buttonHover};
  }
`;

const tableOptionSelected = stylesheet`
  .${CLASS_NAME}.${CLASS_NAME} {
    background: ${palette.button};
    color: ${palette.score};
  }
`;

/** The table picker's dress; the widget is justui's `dropdown`. */
export const tablePicker: DropdownClasses = {
  root: tableRoot,
  trigger: renderText`${button} ${tablePickerLayout}`,
  caret: tableCaret,
  menu: tableMenu,
  option: tableOption,
  optionSelected: tableOptionSelected,
};
