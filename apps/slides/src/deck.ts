/**
 * The arithmetic of stepping through a deck, kept apart from the page so it
 * can be tested without one. Slides are counted from 0 here and from 1 in
 * the address and on screen.
 */

/** The size every slide is drawn at, in CSS px. */
export const SLIDE_WIDTH = 1920;
export const SLIDE_HEIGHT = 1080;

/**
 * Keeps `index` inside a deck of `count` slides.
 *
 * @param index Any whole number, out of range included.
 * @param count How many slides there are, at least one.
 */
export function clampSlide(index: number, count: number): number {
  return Math.min(Math.max(index, 0), count - 1);
}

/**
 * The slide an address's hash names: `#3` is the third. Anything else,
 * an empty hash included, is the first.
 */
export function slideFromHash(hash: string, count: number): number {
  const match = /^#(\d+)$/.exec(hash);
  return match ? clampSlide(Number(match[1]) - 1, count) : 0;
}

/** The hash that names slide `index`. */
export function hashForSlide(index: number): string {
  return `#${index + 1}`;
}

/**
 * Where a key press moves the deck, from slide `index` of `count`, or null
 * for a key the deck leaves alone. The keys are a presentation clicker's
 * (Page Up and Page Down) and a keyboard's.
 */
export function slideForKey(key: string, index: number, count: number): number | null {
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
    case "PageDown":
    case " ":
      return clampSlide(index + 1, count);
    case "ArrowLeft":
    case "ArrowUp":
    case "PageUp":
      return clampSlide(index - 1, count);
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

/**
 * Where a click on a slide moves the deck: back from the left half, on from
 * the right, kept inside the deck.
 *
 * @param x Where the click landed, in the slide's px from its left edge.
 */
export function slideForClick(x: number, index: number, count: number): number {
  return clampSlide(x < SLIDE_WIDTH / 2 ? index - 1 : index + 1, count);
}

/**
 * The scale that fits a slide inside a window of `width` by `height` px,
 * whole, with the window's spare length left as bars on two sides.
 */
export function fitScale(width: number, height: number): number {
  return Math.min(width / SLIDE_WIDTH, height / SLIDE_HEIGHT);
}
