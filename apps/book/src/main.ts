import { Signal } from "justdom-signal";
import { installEmulator } from "justdom-xr/offer";
import { fillAtlas } from "./atlas";
import "./index.css";

const get = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const atlas = get("atlas");
fillAtlas(atlas);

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
const pages = atlas.childElementCount - 2;
const last = (sides === "double" ? Math.ceil(pages / 2) : pages) + 2;
const turn = (by: number) => opening.set(Math.min(last, Math.max(0, opening.get() + by)));
get("previous").addEventListener("click", () => turn(-1));
get("next").addEventListener("click", () => turn(1));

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
  .then(() => Promise.all([import("./xr"), import("justdom-book")]))
  .then(([xr, { book }]) =>
    xr.start((ctx, placement) => book(ctx, atlas, placement, { opening, sides })),
  )
  .catch((err) => console.error("Could not start the book:", err));
