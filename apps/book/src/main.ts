import { effects, onCleanup, Signal } from "justdom-signal";
import { installEmulator } from "justdom-xr/offer";
import { placePictures, playOpenPictures } from "./pictures";
import "./story.css";

const pages = document.querySelector<HTMLElement>("#book")!;
placePictures(pages);

/** Where the book is open. It stays there from one session to the next. */
const opening = Signal.of(0);

/** The arrow keys turn the book too, for a session in the emulator. */
function followKeys(): () => void {
  const turn = (event: KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (by) {
      // The book corrects an opening past either end.
      opening.set(opening.peek() + by);
    }
  };
  window.addEventListener("keydown", turn);
  return () => window.removeEventListener("keydown", turn);
}

/** What runs for as long as a session has the book up. */
const whileUp = effects(() => {
  onCleanup(playOpenPictures(pages, opening));
  onCleanup(followKeys());
});

Promise.all([
  installEmulator({ touch: {} }),
  // The type is loaded before the session, so that no page is drawn twice.
  document.fonts.load('20px "EB Garamond"'),
  document.fonts.load('italic 20px "EB Garamond"'),
  document.fonts.load('30px "Uncial Antiqua"'),
])
  .then(() => Promise.all([import("./xr"), import("justdom-book")]))
  .then(([xr, { book }]) =>
    xr.start((ctx, placement) => book(ctx, pages, [...placement, whileUp], { opening })),
  )
  .catch((err) => console.error("Could not start the book:", err));
