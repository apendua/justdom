/**
 * The panels' dress. Every colour comes from `palette.ts`, and the panels are
 * printed as the playfield is: night blue, with lamps for what is on.
 *
 * Sizes are in pixels, which are millimetres on the panels as they are placed.
 * Nothing to read is under 15px and nothing to press is under 46. What moves
 * is moved by `transform`, and hover changes colour alone, which is what a
 * panel follows without measuring anything again
 * (justdom.dev/guide/panel-css).
 */
import { CLASS_NAME, stylesheet } from "justdom-core";
import { palette } from "../palette.ts";

/** The system's own font, so that no font file has to load. */
const FONT = 'system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

/** The smallest a ray should be asked to hit. */
const TARGET = "46px";

export const BACKGLASS_WIDTH = 600;
export const MENU_BUTTON_WIDTH = 150;
const DECK_WIDTH = 560;
export const MENU_WIDTH = 680;
/** The menu is one height on every tab, so that changing tab moves nothing. */
const MENU_HEIGHT = 520;

export const panel = stylesheet`
  .${CLASS_NAME} {
    box-sizing: border-box;
    font-family: ${FONT};
    font-weight: 500;
    font-size: 16px;
    line-height: 1.35;
    background: ${palette.panel};
    border: 2px solid ${palette.panelEdge};
    border-radius: 18px;
    color: ${palette.panelText};
  }
`;

/** The slanted amber capitals the table's own name is printed in. */
export const wordmark = stylesheet`
  .${CLASS_NAME} {
    font-size: 27px;
    font-weight: 800;
    font-style: italic;
    line-height: 1.2;
    text-transform: uppercase;
    color: ${palette.score};
  }
`;

/** A button; `data-kind="primary"` is the one a screen is there for. */
export const button = stylesheet`
  .${CLASS_NAME} {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: ${TARGET};
    margin: 0;
    padding: 8px 14px;
    font-family: inherit;
    font-size: 17px;
    font-weight: 600;
    text-align: center;
    background: ${palette.button};
    border: 2px solid ${palette.buttonEdge};
    border-radius: 12px;
    color: ${palette.buttonText};
    cursor: pointer;
    user-select: none;
  }

  .${CLASS_NAME}:hover {
    background: ${palette.buttonHover};
  }

  .${CLASS_NAME}[data-kind="primary"] {
    min-height: 60px;
    font-size: 21px;
    font-weight: 700;
    background: ${palette.primary};
    border-color: ${palette.primaryEdge};
    color: ${palette.primaryText};
  }

  .${CLASS_NAME}[data-kind="primary"]:hover {
    background: ${palette.primaryHover};
  }
`;

/**
 * A lamp, as on the playfield: dark, or lit amber, or the cap's red for the
 * one that is being played. It says which of several things is on.
 */
export const lamp = stylesheet`
  .${CLASS_NAME} {
    box-sizing: border-box;
    flex: 0 0 auto;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: ${palette.unlit};
  }

  .${CLASS_NAME}[data-lit="on"] {
    background: ${palette.score};
  }

  .${CLASS_NAME}[data-lit="now"] {
    background: ${palette.primary};
  }
`;

/* The menu. */

export const menu = stylesheet`
  .${CLASS_NAME} {
    position: relative;
    display: flex;
    width: ${MENU_WIDTH}px;
    height: ${MENU_HEIGHT}px;
    overflow: hidden;
  }
`;

/** In the menu's top right corner, level with the heading of every tab. */
export const closeButton = stylesheet`
  .${CLASS_NAME}.${CLASS_NAME} {
    position: absolute;
    top: 12px;
    right: 14px;
    width: ${TARGET};
    padding: 0;
    font-size: 28px;
    line-height: 1;
  }
`;

export const rail = stylesheet`
  .${CLASS_NAME} {
    box-sizing: border-box;
    flex: 0 0 186px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 20px 14px;
    background: ${palette.well};
  }
`;

export const railTitle = stylesheet`
  .${CLASS_NAME} {
    padding: 0 8px 14px;
  }
`;

export const railTab = stylesheet`
  .${CLASS_NAME} {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 50px;
    margin: 0;
    padding: 0 12px;
    font-family: inherit;
    font-size: 17px;
    font-weight: 600;
    text-align: left;
    background: transparent;
    border: 0;
    border-radius: 12px;
    color: ${palette.panelLabel};
    cursor: pointer;
    user-select: none;
  }

  .${CLASS_NAME}:hover {
    background: ${palette.button};
    color: ${palette.panelText};
  }

  .${CLASS_NAME}[aria-selected="true"] {
    background: ${palette.button};
    color: ${palette.panelText};
  }
`;

/** Pushes what follows it in a column to the bottom. */
export const spacer = stylesheet`
  .${CLASS_NAME} {
    flex: 1 1 auto;
  }
`;

export const page = stylesheet`
  .${CLASS_NAME} {
    box-sizing: border-box;
    flex: 1 1 0;
    min-width: 0;
    height: 100%;
    display: flex;
    flex-direction: column;
    padding: 22px 24px 24px;
  }
`;

export const heading = stylesheet`
  .${CLASS_NAME} {
    font-size: 24px;
    font-weight: 700;
    line-height: 1.25;
    margin-bottom: 14px;
  }
`;

/** Things side by side, each an equal share of the width. */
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

export const tableCard = stylesheet`
  .${CLASS_NAME} {
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    justify-content: flex-start;
    align-items: stretch;
    margin: 0;
    padding: 6px;
    font-family: inherit;
    text-align: left;
    background: ${palette.well};
    border: 2px solid ${palette.wellEdge};
    border-radius: 14px;
    color: ${palette.panelText};
    cursor: pointer;
    user-select: none;
  }

  .${CLASS_NAME}:hover {
    background: ${palette.button};
  }

  .${CLASS_NAME}[aria-checked="true"] {
    background: ${palette.button};
    border-color: ${palette.score};
  }
`;

export const tablePicture = stylesheet`
  .${CLASS_NAME} {
    display: block;
    width: 100%;
    height: 120px;
    object-fit: cover;
    border-radius: 8px;
  }
`;

export const tableName = stylesheet`
  .${CLASS_NAME} {
    padding: 8px 0 0;
    font-size: 16px;
    font-weight: 700;
  }
`;

export const tableNote = stylesheet`
  .${CLASS_NAME} {
    padding: 2px 0 4px;
    font-size: 13px;
    color: ${palette.panelLabel};
  }
`;

/** Over a second choice on a page. */
export const subheading = stylesheet`
  .${CLASS_NAME} {
    margin: 10px 0 8px;
    font-size: 17px;
    font-weight: 700;
  }
`;

export const themeButton = stylesheet`
  .${CLASS_NAME} {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 2px;
    min-height: ${TARGET};
    margin: 0;
    padding: 0 2px;
    font-family: inherit;
    font-size: 14px;
    font-weight: 600;
    background: ${palette.well};
    border: 2px solid ${palette.wellEdge};
    border-radius: 12px;
    color: ${palette.panelText};
    cursor: pointer;
    user-select: none;
  }

  .${CLASS_NAME}:hover {
    background: ${palette.button};
  }

  .${CLASS_NAME}[aria-checked="true"] {
    background: ${palette.button};
    border-color: ${palette.score};
  }
`;

/** One of a theme's colours on its button. */
export const swatch = stylesheet`
  .${CLASS_NAME} {
    flex: 0 0 auto;
    width: 6px;
    height: 20px;
    border-radius: 3px;
  }
`;

export const themeName = stylesheet`
  .${CLASS_NAME} {
    margin-left: 4px;
  }
`;

/** The score of the game behind the menu, or of the one just over. */
export const menuScore = stylesheet`
  .${CLASS_NAME} {
    font-size: 76px;
    font-weight: 800;
    line-height: 1.1;
    color: ${palette.score};
  }
`;

export const quiet = stylesheet`
  .${CLASS_NAME} {
    font-size: 17px;
    color: ${palette.panelLabel};
  }
`;

/** Buttons one under another. */
export const stack = stylesheet`
  .${CLASS_NAME} {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 12px;
  }
`;

/* Settings. */

/**
 * As close together as lets all of the Settings tab, a session's two switches
 * included, into `MENU_HEIGHT`.
 */
export const setting = stylesheet`
  .${CLASS_NAME} {
    display: flex;
    align-items: center;
    gap: 14px;
    min-height: 52px;
  }
`;

export const settingName = stylesheet`
  .${CLASS_NAME} {
    flex: 0 0 112px;
    font-size: 17px;
    font-weight: 600;
  }
`;

export const settingValue = stylesheet`
  .${CLASS_NAME} {
    flex: 0 0 58px;
    font-size: 17px;
    font-weight: 600;
    text-align: right;
    color: ${palette.score};
  }
`;

/**
 * The part of a slider a pointer takes hold of: taller than the track drawn
 * in it, to be a target a ray can hit.
 */
export const track = stylesheet`
  .${CLASS_NAME} {
    position: relative;
    flex: 1 1 0;
    min-width: 0;
    height: ${TARGET};
    margin: 0 13px;
    cursor: pointer;
    user-select: none;
    touch-action: none;
  }
`;

export const trackGroove = stylesheet`
  .${CLASS_NAME} {
    position: absolute;
    top: 18px;
    left: 0;
    right: 0;
    height: 10px;
    background: ${palette.unlit};
  }
`;

/**
 * What fills a groove, stretched from its left end by `transform`. Stretched
 * rather than slid in, since a panel clips a transformed box where its layout
 * put it and moves the clip with the box
 * (justdom.dev/api/three/css#clipping-and-scrolling).
 */
export const trackFill = stylesheet`
  .${CLASS_NAME} {
    width: 100%;
    height: 100%;
    background: ${palette.score};
    transform-origin: 0 50%;
  }
`;

/**
 * As wide as the track, so that sliding it by a share of its own width puts
 * the thumb at its left end at that share of the track.
 */
export const trackRunner = stylesheet`
  .${CLASS_NAME} {
    position: absolute;
    top: 10px;
    left: 0;
    width: 100%;
    height: 26px;
  }
`;

export const trackThumb = stylesheet`
  .${CLASS_NAME} {
    box-sizing: border-box;
    width: 26px;
    height: 26px;
    margin-left: -13px;
    border-radius: 50%;
    background: ${palette.panelText};
    border: 4px solid ${palette.score};
  }
`;

/** The step down and the step up at a slider's ends. */
export const stepButton = stylesheet`
  .${CLASS_NAME}.${CLASS_NAME} {
    flex: 0 0 ${TARGET};
    padding: 0;
    font-size: 22px;
  }
`;

export const switches = stylesheet`
  .${CLASS_NAME} {
    display: flex;
    gap: 12px;
    margin-top: 10px;
  }
`;

export const switchButton = stylesheet`
  .${CLASS_NAME}.${CLASS_NAME} {
    flex: 1 1 0;
    min-width: 0;
    justify-content: flex-start;
    gap: 12px;
  }

  .${CLASS_NAME}[aria-disabled="true"] {
    cursor: default;
    color: ${palette.panelLabel};
  }
`;

/* How to play. */

export const guide = stylesheet`
  .${CLASS_NAME} {
    display: flex;
    padding: 8px 0;
    border: 0 solid ${palette.wellEdge};
    border-bottom-width: 1px;
  }

  .${CLASS_NAME} > * {
    flex: 1 1 0;
    min-width: 0;
  }

  .${CLASS_NAME}[data-head] {
    font-size: 15px;
    color: ${palette.panelLabel};
    padding-top: 0;
  }
`;

export const guideInput = stylesheet`
  .${CLASS_NAME} {
    color: ${palette.score};
  }
`;

export const guideNote = stylesheet`
  .${CLASS_NAME} {
    margin-top: 14px;
    color: ${palette.panelLabel};
  }
`;

/* The backglass. */

export const backglass = stylesheet`
  .${CLASS_NAME} {
    width: ${BACKGLASS_WIDTH}px;
    padding: 20px 28px 22px;
  }
`;

/** The way to the menu, beside the backglass and read from as far away. */
export const menuButton = stylesheet`
  .${CLASS_NAME}.${CLASS_NAME} {
    width: ${MENU_BUTTON_WIDTH}px;
    height: 130px;
    padding: 0;
    font-family: ${FONT};
    font-size: 38px;
    border-radius: 18px;
  }
`;

/** One thing at the left of a line and another at its right. */
export const ends = stylesheet`
  .${CLASS_NAME} {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }
`;

export const score = stylesheet`
  .${CLASS_NAME} {
    font-size: 108px;
    font-weight: 800;
    line-height: 1.15;
    text-align: right;
    white-space: nowrap;
    color: ${palette.score};
  }
`;

/** The digits the score has not reached. */
export const scoreUnlit = stylesheet`
  .${CLASS_NAME} {
    color: ${palette.wellEdge};
  }
`;

export const status = stylesheet`
  .${CLASS_NAME} {
    font-size: 26px;
    font-weight: 600;
  }
`;

export const ballLamps = stylesheet`
  .${CLASS_NAME} {
    display: flex;
    gap: 10px;
  }
`;

export const ballLamp = stylesheet`
  .${CLASS_NAME}.${CLASS_NAME} {
    width: 24px;
    height: 24px;
  }
`;

/* The deck. */

export const deck = stylesheet`
  .${CLASS_NAME} {
    display: flex;
    align-items: stretch;
    gap: 10px;
    width: ${DECK_WIDTH}px;
    padding: 10px;
  }
`;

/**
 * A button that is held rather than pressed. It lights while anyone holds it,
 * by the attribute its component writes, since a second ray may be holding it
 * after the first has gone. `data-narrow` is one with an arrow for a label.
 */
export const holdButton = stylesheet`
  .${CLASS_NAME}.${CLASS_NAME} {
    position: relative;
    flex: 1 1 0;
    min-width: 0;
    min-height: 58px;
    padding: 0;
    overflow: hidden;
    touch-action: none;
  }

  .${CLASS_NAME}.${CLASS_NAME}[data-narrow] {
    flex: 0 0 62px;
  }

  .${CLASS_NAME}[data-held] {
    background: ${palette.primary};
    border-color: ${palette.primaryEdge};
    color: ${palette.primaryText};
  }
`;

/** The plunger's charge, along the foot of its button. */
export const gauge = stylesheet`
  .${CLASS_NAME} {
    position: absolute;
    left: 14px;
    right: 14px;
    bottom: 5px;
    height: 6px;
  }
`;

/**
 * A piece of the playfield's art that turns (`TurningView.ts`), once in every
 * `--turn`, and stands still while the game is paused.
 */
export const turning = stylesheet`
  @keyframes ${CLASS_NAME}-turn {
    to {
      transform: rotate(360deg);
    }
  }

  .${CLASS_NAME} {
    animation: ${CLASS_NAME}-turn var(--turn) linear infinite;
  }

  .${CLASS_NAME}[data-paused] {
    animation-play-state: paused;
  }
`;
