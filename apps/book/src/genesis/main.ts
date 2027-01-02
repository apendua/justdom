import { effects, onCleanup, Signal } from "justdom-signal";
import { installEmulator } from "justdom-xr/offer";
import { cutIntoPages } from "../cutIntoPages";
import { fitPages } from "../fitPages";
import { followKeys } from "../keys";
import "../story.css";
import "./genesis.css";

/** How tall the text on a page is, in px: 21 lines. */
const TEXT_HEIGHT = 567;

/** In metres, half the usual: with that, 114 leaves would be 46 mm thick. */
const PAPER_THICKNESS = 0.0002;

const pages = document.querySelector<HTMLElement>("#book")!;
const text = document.querySelector<HTMLElement>("#text")!;

/** Where the book is open. It stays there from one session to the next. */
const opening = Signal.of(0);

/** Put the pages of the text in its place. */
function printText(): void {
  /** How many pages stand before the text, the cover left out. */
  let number = [...pages.children].indexOf(text) - 1;
  let chapter = "";
  const sheets = cutIntoPages(text, TEXT_HEIGHT).map((piece) => {
    number += 1;
    const begun = [...piece.querySelectorAll(".cap")].map((cap) => cap.textContent!);
    // The chapter that the page opens in is over if another begins at its top.
    const first = piece.firstElementChild!.id ? begun[0] : chapter;
    chapter = begun[begun.length - 1] ?? chapter;

    const sheet = document.createElement("section");
    sheet.innerHTML = `<div class="page ${number % 2 ? "right" : "left"}">
      <div class="running">Genesis ${first === chapter ? chapter : `${first}–${chapter}`}</div>
      <div class="text"></div>
      <footer>${number}</footer>
    </div>`;
    sheet.querySelector(".text")!.append(piece);
    return sheet;
  });
  text.replaceWith(...sheets);
}

/** What runs for as long as a session has the book up. */
const whileUp = effects(() => {
  pages.toggleAttribute("data-in-session", true);
  onCleanup(() => pages.removeAttribute("data-in-session"));
  onCleanup(followKeys(opening));
});

Promise.all([
  installEmulator({ touch: {} }),
  // Where a line ends goes by the type, so it is loaded before the text is cut.
  document.fonts.load('20px "EB Garamond"'),
  document.fonts.load('italic 20px "EB Garamond"'),
  document.fonts.load('30px "Uncial Antiqua"'),
])
  .then(() => {
    printText();
    fitPages(pages);
    return Promise.all([import("../xr"), import("../holdInHand"), import("justdom-book")]);
  })
  .then(([xr, { holdInHand }, { book, hardcover }]) => {
    const preset = { ...hardcover, paperThickness: PAPER_THICKNESS };
    // Two pages a leaf, and a cover on each side of them.
    const leafCount = Math.ceil((pages.children.length - 2) / 2) + 2;
    xr.start((ctx, placement) =>
      book(ctx, pages, [...placement, whileUp, holdInHand(ctx, { opening, leafCount, preset })], {
        opening,
        preset,
      }),
    );
  })
  .catch((err) => console.error("Could not start the book:", err));
