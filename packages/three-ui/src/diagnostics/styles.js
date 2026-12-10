/**
 * The panel's dressing.
 *
 * Every other panel in this repo is dressed by the app that shows it, because
 * a game's UI has to look like that game. This one is deliberately the
 * exception: it is the same instrument in twelve scenes, it is read at a
 * glance rather than looked at, and an instrument that changed its face
 * between apps would have to be learned twelve times. It is also the one panel
 * that must not draw the eye — so no colour it does not need, no border it
 * could do without, and enough transparency that the room reads straight
 * through it.
 */
import { stylesheet, CLASS_NAME } from "justdom-core";
import { PAGE_HUD_BUTTON, PAGE_HUD_SCALE } from "justdom-three/page";

/**
 * Authored at roughly twice the size it is read at, and scaled back down: text
 * is rasterized at the pixel size the stylesheet asks for, so the larger
 * source is what keeps a 9 mm-tall reading from being a blur. See `UI_SCALE`.
 */
export const CARD_WIDTH = 300;

/**
 * Panel px to metres, on top of the hundredth the portal already applies. The
 * card comes out 18 cm across, which at the metre it floats at is about the
 * size of a credit card held at arm's length — big enough to read a
 * two-digit number off, small enough to forget about.
 */
export const UI_SCALE = 0.06;

/**
 * Monospaced on purpose, and by generic family rather than by a font this
 * package would have to ship: a proportional 8 next to a proportional 1 makes
 * the reading twitch sideways at every readout, and re-measures the panel
 * each time it does.
 */
const FONT_STACK = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

export const hudCard = stylesheet`
  .${CLASS_NAME} {
    font-family: ${FONT_STACK};
    width: ${CARD_WIDTH}px;
    box-sizing: border-box;
    padding: 14px 16px 12px;
    border: 2px solid rgba(255, 255, 255, 0.22);
    border-radius: 16px;
    /* Faint enough to read the room through and dark enough to read the
       reading against it. Anything thinner than this and the panel it happens
       to be floating over decides whether the number is legible — a lesson
       from the showcase, whose four white cards fill the view. */
    background: rgba(6, 10, 18, 0.62);
    color: rgba(255, 255, 255, 0.88);
  }
`;

export const readingRow = stylesheet`
  .${CLASS_NAME} {
    display: flex;
    align-items: baseline;
    gap: 8px;
  }
`;

/**
 * Wide enough for three digits at this size, so that 9 fps and 120 fps put the
 * unit in the same place. A reading that moved its own label would re-lay-out
 * the panel at every readout.
 */
export const reading = stylesheet`
  .${CLASS_NAME} {
    flex: 0 0 auto;
    width: 92px;
    text-align: right;
    font-size: 44px;
    line-height: 1;
    letter-spacing: -0.02em;
  }
`;

export const unit = stylesheet`
  .${CLASS_NAME} {
    flex: 1 1 auto;
    font-size: 16px;
    letter-spacing: 0.18em;
    text-transform: uppercase;
    color: rgba(255, 255, 255, 0.62);
  }
`;

export const chart = stylesheet`
  .${CLASS_NAME} {
    display: flex;
    align-items: flex-end;
    gap: 2px;
    height: 52px;
    margin-top: 12px;
    border-bottom: 2px solid rgba(255, 255, 255, 0.18);
  }
`;

/**
 * Every bar is full height and squashed to the reading it stands for, rather
 * than being given a height of its own: a transform is a matrix write, where a
 * height is a re-measure of the whole panel — thirty of them, every two
 * seconds, for a panel whose only job is to tell you what is slowing the scene
 * down.
 */
export const bar = stylesheet`
  .${CLASS_NAME} {
    flex: 1 1 0;
    height: 100%;
    border-radius: 2px 2px 0 0;
    transform-origin: bottom center;
    transform: scaleY(0);
  }
`;

export const caption = stylesheet`
  .${CLASS_NAME} {
    margin-top: 8px;
    font-size: 15px;
    letter-spacing: 0.08em;
    color: rgba(255, 255, 255, 0.55);
  }
`;

/**
 * The text readings, at the foot of the CPU/GPU view: a line each for
 * drawing and uploading, large enough to read in a headset, where the
 * caption's size is not.
 */
export const work = stylesheet`
  .${CLASS_NAME} {
    margin-top: 2px;
    font-size: 24px;
    line-height: 1.15;
    color: rgba(255, 255, 255, 0.82);
  }
`;

/** The height of the two charts the timings view stacks, in panel px. */
export const SMALL_CHART_HEIGHT = 34;

/**
 * The switch along the bottom, which names the three views and marks the one
 * shown. The one thing on the panel that takes a ray: `cursor: pointer` is
 * what makes it a control on a panel that lets rays through, and the whole
 * strip is one target, so a press anywhere on it steps to the next view
 * rather than asking for an aim at one word in the corner of the eye.
 */
export const switcher = stylesheet`
  .${CLASS_NAME} {
    display: flex;
    gap: 6px;
    margin-top: 10px;
    padding: 4px;
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.06);
    cursor: pointer;
  }
`;

export const switchLabel = stylesheet`
  .${CLASS_NAME} {
    flex: 1 1 0;
    padding: 4px 0;
    border-radius: 7px;
    text-align: center;
    font-size: 14px;
    letter-spacing: 0.14em;
  }
`;

/** A frame time and its unit, a size down from the frame rate's reading. */
export const timeRow = stylesheet`
  .${CLASS_NAME} {
    display: flex;
    align-items: baseline;
    gap: 8px;
  }
`;

/** Wide enough for "12.3" and "n/a" alike, for the reason `reading` is. */
export const timeReading = stylesheet`
  .${CLASS_NAME} {
    flex: 0 0 auto;
    width: 76px;
    text-align: right;
    font-size: 28px;
    line-height: 1;
  }
`;

export const timeUnit = stylesheet`
  .${CLASS_NAME} {
    flex: 1 1 auto;
    font-size: 14px;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: rgba(255, 255, 255, 0.62);
  }
`;

/** The colour of the panels' part of the CPU time, wherever it is shown. */
const PANELS_BLUE = "rgba(120, 170, 255, 0.85)";

/** The panels' part of the CPU time, keyed to the blue of their bars. */
export const timeSplit = stylesheet`
  .${CLASS_NAME} {
    flex: 0 0 auto;
    font-size: 14px;
    color: rgba(255, 255, 255, 0.62);
    border-left: 10px solid ${PANELS_BLUE};
    padding-left: 6px;
  }
`;

/** How thick the worst-frame tick over a timings bar is, in panel px. */
export const TICK_HEIGHT = 2;

export const smallChart = stylesheet`
  .${CLASS_NAME} {
    position: relative;
    display: flex;
    align-items: flex-end;
    gap: 2px;
    height: ${SMALL_CHART_HEIGHT}px;
    margin: 6px 0 10px;
    border-bottom: 2px solid rgba(255, 255, 255, 0.18);
  }
`;

/**
 * The frame budget, at half the chart's height: the chart is two frames
 * tall, so a frame that fits is a bar under the line.
 */
export const budgetLine = stylesheet`
  .${CLASS_NAME} {
    position: absolute;
    left: 0;
    top: 50%;
    width: 100%;
    height: 0;
    border-top: 1px solid rgba(255, 138, 128, 0.7);
  }
`;

/** One bar of a timings chart, its parts stacked from the foot up. */
export const timeSlot = stylesheet`
  .${CLASS_NAME} {
    flex: 1 1 0;
    display: flex;
    flex-direction: column-reverse;
    height: 100%;
  }
`;

const TIME_SEGMENT = `
    flex: 0 0 auto;
    width: 100%;
`;

/** A part of a timings bar, given its height in px. */
export const timeSegment = stylesheet`
  .${CLASS_NAME} {${TIME_SEGMENT}}
`;

/** The panels' part of a CPU bar, in the blue `timeSplit` is keyed to. */
export const panelsSegment = stylesheet`
  .${CLASS_NAME} {${TIME_SEGMENT}
    background: ${PANELS_BLUE};
  }
`;

/** The slowest frame of a bar's two seconds. */
export const timeTick = stylesheet`
  .${CLASS_NAME} {
    flex: 0 0 auto;
    width: 70%;
    height: ${TICK_HEIGHT}px;
    margin: 0 auto;
  }
`;

export const statsHeading = stylesheet`
  .${CLASS_NAME} {
    font-size: 16px;
    letter-spacing: 0.18em;
    text-transform: uppercase;
    color: rgba(255, 255, 255, 0.62);
  }
`;

export const statsRow = stylesheet`
  .${CLASS_NAME} {
    display: flex;
    align-items: baseline;
    padding: 4px 0;
    border-top: 1px solid rgba(255, 255, 255, 0.1);
    font-size: 17px;
  }
`;

/** The column headings, smaller and above the first rule. */
export const statsHead = stylesheet`
  .${CLASS_NAME} {
    display: flex;
    margin-top: 8px;
    padding-bottom: 4px;
    font-size: 12px;
    letter-spacing: 0.14em;
    color: rgba(255, 255, 255, 0.5);
  }
`;

/**
 * Three cells of `STATS_CELL_WIDTH` leave the label column 84 px of the
 * card's 264, room for the widest label, the indented "panels". The label
 * takes what is left rather than what its text asks for, so a label that is
 * too long overflows into its own row and never pushes that row's numbers
 * out of line with the rest.
 */
const STATS_LABEL = `
    flex: 1 1 0;
    min-width: 0;
    white-space: nowrap;
    font-size: 13px;
    letter-spacing: 0.14em;
    color: rgba(255, 255, 255, 0.62);
`;

export const statsLabel = stylesheet`
  .${CLASS_NAME} {${STATS_LABEL}
    text-transform: uppercase;
  }
`;

/** A sub-row's label, the CPU's panels and scene, set in under it. */
export const statsSubLabel = stylesheet`
  .${CLASS_NAME} {${STATS_LABEL}
    padding-left: 10px;
  }
`;

/**
 * Wide enough for a five-character reading, "100.0". A worst frame of a
 * second or more, "1000.0", runs 1.4 px over.
 */
const STATS_CELL_WIDTH = 60;

export const statsCell = stylesheet`
  .${CLASS_NAME} {
    flex: 0 0 auto;
    width: ${STATS_CELL_WIDTH}px;
    text-align: right;
  }
`;

/**
 * What a page shows the readout in, in an emulated session (`PageReadout`):
 * nothing of its own, so the chip and the card are laid out by the place the
 * emulator offers (`pageHud`), one under the other.
 */
export const pageReadout = stylesheet`
  .${CLASS_NAME} {
    display: contents;
  }
`;

/**
 * What the card stands on, on the page. The place it is mounted in lets
 * touches through to the scene where it is empty, so the card takes its own
 * back. The card is see-through, which in a room shows the room and on a
 * phone shows a white panel sharp behind small text, so the page blurs and
 * darkens what is behind it. It is drawn at the scale the place asks for
 * (`PAGE_HUD_SCALE`), which on a phone on its side is smaller, since the
 * full card would not fit under the top row.
 */
export const pageCard = stylesheet`
  .${CLASS_NAME} {
    flex: 0 0 auto;
    pointer-events: auto;
    border-radius: 16px;
    background: rgba(6, 10, 18, 0.4);
    -webkit-backdrop-filter: blur(10px);
    backdrop-filter: blur(10px);
    zoom: var(${PAGE_HUD_SCALE}, 1);
  }
`;

/**
 * The chip that opens and closes the card on the page, dressed as the
 * emulator's own buttons are (`PAGE_HUD_BUTTON`), so it reads as one of
 * them. No wider than the place it is in: in a top row too narrow for all of
 * it, the bars give way first.
 */
export const chip = stylesheet`
  .${CLASS_NAME} {
    ${PAGE_HUD_BUTTON};
    display: flex;
    align-items: center;
    gap: 8px;
    max-width: 100%;
    min-width: 0;
    padding: 0 12px;
    font-family: ${FONT_STACK};
    cursor: pointer;
    pointer-events: auto;
    touch-action: manipulation;
  }
`;

/** The frame rate on the chip, wide enough for three digits, as `reading` is. */
export const chipReading = stylesheet`
  .${CLASS_NAME} {
    flex: 0 0 auto;
    width: 3ch;
    text-align: right;
    font-size: 20px;
    font-weight: 600;
  }
`;

export const chipUnit = stylesheet`
  .${CLASS_NAME} {
    flex: 0 0 auto;
    font-size: 11px;
    letter-spacing: 0.14em;
    color: rgba(255, 255, 255, 0.66);
  }
`;

/** The chart's newest bars, the last 24 seconds, as a sparkline of `bar`s. */
export const chipChart = stylesheet`
  .${CLASS_NAME} {
    flex: 0 1 auto;
    width: 44px;
    min-width: 0;
    overflow: hidden;
    display: flex;
    align-items: flex-end;
    gap: 1px;
    height: 22px;
  }
`;

export const chipCaret = stylesheet`
  .${CLASS_NAME} {
    flex: 0 0 auto;
    font-size: 11px;
    color: rgba(255, 255, 255, 0.66);
  }
`;
