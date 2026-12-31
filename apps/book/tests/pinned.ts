/**
 * The atlas, held at any fraction of a turn: `pin(2.4)` leaves the third leaf
 * four tenths of the way over, for a picture of it (`shoot.mjs`). It draws
 * the book with the function that `book()` wraps, which no app can import.
 */
import { Signal } from "justdom-signal";
import { installEmulator } from "justdom-xr/offer";
import { hardcover } from "justdom-book";
import { drawBook } from "../../../packages/book/src/drawBook.js";
import { leavesOf, readPages } from "../../../packages/book/src/pages.js";
import { Turning } from "../../../packages/book/src/turning.js";
import { fillAtlas } from "../src/atlas";
import { start } from "../src/xr";
import "../src/index.css";

const markup = await (await fetch(`${import.meta.env.BASE_URL}index.html`)).text();
const atlas = new DOMParser()
  .parseFromString(markup, "text/html")
  .querySelector<HTMLElement>("#atlas")!;
document.body.append(document.adoptNode(atlas));
fillAtlas(atlas);

const sides = new URLSearchParams(location.search).get("sides") === "single" ? "single" : "double";
const { pages, count } = readPages(atlas);
const turning = new Turning({
  leaves: leavesOf(count, sides),
  pages,
  opening: Signal.of(0),
  turnTime: hardcover.turnTime,
});

declare global {
  interface Window {
    pin: (turned: number) => void;
  }
}

window.pin = (turned) => {
  // At rest beside the position, so that both of its spreads are mounted, and
  // nothing moves the leaves from there.
  turning.open(Math.round(turned));
  turning.endSession();
  turning.turned = turned;
};

await installEmulator({});
start((ctx, placement) => drawBook(ctx, turning, placement, hardcover));
