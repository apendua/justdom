/**
 * A test page: an atlas of forty pages, the last 34 of which are written only
 * when the book asks for them. It has two buttons that turn the book, and a
 * line that says where it is open, which `xr-check.mjs` reads.
 */
import { Signal } from "justdom-signal";
import type { BookPageNeededEvent } from "justdom-book";
import { installEmulator } from "justdom-xr/offer";
import { pageOf, writePage } from "./atlas-pages";
import "./atlas.css";

const get = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const atlas = get("atlas");

/** How long a page takes to arrive, in ms, as if it were fetched. */
const DELAY = 300;
const loading = new Set<number>();
atlas.addEventListener("bookpageneeded", (event) => {
  const { page } = (event as BookPageNeededEvent).detail;
  // It is asked for again if the reader turns away and back in the meantime.
  if (!loading.has(page)) {
    loading.add(page);
    setTimeout(() => {
      loading.delete(page);
      writePage(atlas, page);
    }, DELAY);
  }
});

const count = get("count");
let presses = 0;
count.addEventListener("click", () => {
  presses += 1;
  count.textContent = `Pressed ${presses} times`;
});

/** `?sides=single` prints a page a leaf, its back left blank. */
const sides = new URLSearchParams(location.search).get("sides") === "single" ? "single" : "double";
const opening = Signal.of(0);

// The book corrects an opening past either end, but only while a session has
// it up.
const pages = Number(atlas.dataset.bookPages);
const last = (sides === "double" ? Math.ceil(pages / 2) : pages) + 2;
const turn = (by: number) => opening.set(Math.min(last, Math.max(0, opening.get() + by)));
get("previous").addEventListener("click", () => turn(-1));
get("next").addEventListener("click", () => turn(1));
// The page may not exist yet, and then a link to it would do nothing.
get("to-rhine").addEventListener("click", () => {
  const page = pageOf("Rhine");
  opening.set(sides === "double" ? Math.floor(page / 2) + 1 : page);
});

let starts = 0;
let ends = 0;
const state = get("state");
const show = () => {
  state.textContent = `opening ${opening.get()}, ${starts} started, ${ends} ended`;
};
atlas.addEventListener("bookturnstart", () => {
  starts += 1;
  show();
});
atlas.addEventListener("bookturnend", () => {
  ends += 1;
  show();
});
opening.subscribe({ next: show });
show();

installEmulator({ touch: {} })
  .then(() => Promise.all([import("../src/xr"), import("justdom-book")]))
  .then(([xr, { book }]) =>
    xr.start((ctx, placement) => book(ctx, atlas, placement, { opening, sides })),
  )
  .catch((err) => console.error("Could not start the book:", err));
