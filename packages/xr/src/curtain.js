import { backdropColor } from "./session.js";

/**
 * How far past the window the curtain reaches above and below, in CSS
 * pixels: more than Safari's status bar and bottom bar cover on any iPhone.
 */
const OVERHANG_PX = 200;

/** The scene's colour until a `Backdrop` says, black as an empty frame is. */
const NO_BACKDROP = "#000";

/**
 * What the page shows round an emulated session on a phone, in place of the
 * page itself: the backdrop's one colour.
 *
 * Since iOS 26, Safari draws the page behind its status bar and its floating
 * bottom bar, and cuts everything `position: fixed` at the window's edges,
 * between the two bars. The session's canvas is fixed, so it stops there,
 * and nothing fixed can reach further, however tall
 * (https://developer.apple.com/forums/thread/800798). What scrolls with the
 * page does get drawn there. So the curtain is an `absolute` box, taller than
 * the window at both ends, under the canvas and over the page, which follows
 * the scroll. Before the start of the document there is nothing for a box to
 * cover, and there Safari shows the page's own colour, which it takes from
 * the body, or from the root if the body has none. So both take the colour
 * too.
 *
 * The page stays laid out and as it was under it, since the scene's panels
 * are drawn from it.
 *
 * @returns {{ show: () => void, hide: () => void }}
 */
export function pageCurtain() {
  const root = document.documentElement;
  const painted = [root, document.body];
  const element = document.createElement("div");
  element.dataset.xrCurtain = "";
  // Under IWER's canvas, which it stands at 999. It takes a touch on the
  // bars' strips, which would otherwise scroll the page or press a link.
  element.style.cssText =
    `position:absolute;left:0;width:100%;height:calc(100vh + ${2 * OVERHANG_PX}px);` +
    "z-index:998;touch-action:none";

  const paint = () => {
    const color = backdropColor.peek() ?? NO_BACKDROP;
    element.style.backgroundColor = color;
    for (const { style } of painted) {
      style.backgroundColor = color;
    }
  };
  const follow = () => {
    element.style.top = `${window.scrollY - OVERHANG_PX}px`;
  };
  /** @type {(() => void) | null} */
  let undo = null;

  return {
    show() {
      if (undo) {
        return;
      }
      const own = painted.map(({ style }) => {
        const { backgroundColor, backgroundImage } = style;
        style.backgroundImage = "none";
        return () => Object.assign(style, { backgroundColor, backgroundImage });
      });
      // A subscriber hears the changes, not the colour there is already.
      const colored = backdropColor.subscribe({ next: paint });
      paint();
      follow();
      window.addEventListener("scroll", follow, { passive: true });
      // In the root rather than the body, whose own position or margin would
      // move it.
      root.append(element);
      undo = () => {
        colored.unsubscribe();
        window.removeEventListener("scroll", follow);
        element.remove();
        own.forEach((restore) => restore());
      };
    },
    hide() {
      undo?.();
      undo = null;
    },
  };
}
