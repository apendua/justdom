/**
 * The atlas, or the story with `?book=story`, held at any fraction of a turn:
 * `pin(2.4)` leaves the third leaf four tenths of the way over, for a picture
 * of it (`shoot.mjs`). It draws the book with the function that `book()`
 * wraps, which no app can import.
 */
import { Signal } from "justdom-signal";
import { installEmulator } from "justdom-xr/offer";
import { hardcover } from "justdom-book";
import { drawBook } from "../../../packages/book/src/drawBook.js";
import { leavesOf, readPages } from "../../../packages/book/src/pages.js";
import { Turning } from "../../../packages/book/src/turning.js";
import { fillAtlas } from "./atlas-pages";
import { placePictures } from "../src/pictures";
import { start } from "../src/xr";

const query = new URLSearchParams(location.search);
const isStory = query.get("book") === "story";
const sides = query.get("sides") === "single" ? "single" : "double";

const file = isStory ? "index.html" : "tests/atlas.html";
const markup = await (await fetch(`${import.meta.env.BASE_URL}${file}`)).text();
const source = new DOMParser()
  .parseFromString(markup, "text/html")
  .querySelector<HTMLElement>(isStory ? "#book" : "#atlas")!;
document.body.append(document.adoptNode(source));
if (isStory) {
  placePictures(source);
  await import("../src/story.css");
} else {
  fillAtlas(source);
  await import("./atlas.css");
}

const { pages, count } = readPages(source);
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
