import { $, attr, children, on, set, style, text } from "justdom-core";
import { Signal, just } from "justdom-signal";
import { offerHeadset } from "justdom-xr/offer";
import { xrSession } from "justdom-xr/session";
import {
  SLIDE_WIDTH,
  fitScale,
  hashForSlide,
  slideForClick,
  slideForKey,
  slideFromHash,
} from "./deck";
import { HeadsetDoor, door } from "./HeadsetDoor";
import "./index.css";

const deck = document.querySelector<HTMLElement>("#deck");
const nav = document.querySelector<HTMLElement>("#nav");
const doorway = document.querySelector<HTMLElement>("#door");
if (!deck || !nav || !doorway) {
  throw new Error("The deck's markup is missing");
}

const slides = Array.from(deck.querySelectorAll<HTMLElement>(":scope > section"));
const count = slides.length;

/** The slide on show, from 0. The address says which, from 1. */
const current = Signal.of(slideFromHash(location.hash, count));

const show = (index: number) => {
  current.set(index);
  history.replaceState(history.state, "", hashForSlide(index));
};

addEventListener("hashchange", () => current.set(slideFromHash(location.hash, count)));

addEventListener("keydown", (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey) {
    return;
  }
  const next = slideForKey(event.key, current.get(), count);
  if (next !== null) {
    event.preventDefault();
    show(next);
  }
});

/** The whole slide, scaled down or up to the window. */
const scale = Signal.of(fitScale(innerWidth, innerHeight));
addEventListener("resize", () => scale.set(fitScale(innerWidth, innerHeight)));

const fail = (err: unknown) => console.error("Could not mount the deck:", err);

just(deck, [
  style("--fit", () => String(scale.get())),
  // A click on a slide's left half goes back and on its right half moves
  // on, on the page and from a controller's ray in a headset, whose click
  // carries the point it met. The buttons on it stop their own.
  on("click", (event: MouseEvent) => {
    const box = deck.getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * SLIDE_WIDTH;
    show(slideForClick(x, current.get(), count));
  }),
]).subscribe({ error: fail });

// In a session the whole slide is a ray target, which a page element is when
// its cursor says it is clickable.
just(document.body, [attr("data-session", () => (xrSession.get() ? "" : undefined))]).subscribe({
  error: fail,
});

slides.forEach((slide, index) => {
  just(slide, [set("hidden", () => current.get() !== index)]).subscribe({ error: fail });
});

const inDeck = (index: number) => index >= 0 && index < count;

const step = (label: string, title: string, by: number) =>
  $("button", [
    set({ className: "nav-step", type: "button", title }),
    attr({ "aria-label": title }),
    // Not `disabled`, which would make a ray pass through it to the slide.
    attr("aria-disabled", () => String(!inDeck(current.get() + by))),
    on("click", (event: MouseEvent) => {
      event.stopPropagation();
      const to = current.get() + by;
      if (inDeck(to)) {
        show(to);
      }
    }),
    children(text`${label}`),
  ]);

/** The tone of a slide's background, which the counter over it follows. */
const toneOf = (slide: HTMLElement) =>
  slide.classList.contains("dark")
    ? "dark"
    : slide.classList.contains("accent")
      ? "accent"
      : "light";

just(nav, [
  attr("data-tone", () => toneOf(slides[current.get()])),
  children(
    step("‹", "Previous slide", -1),
    $("span", [
      set({ className: "nav-count" }),
      children(text`${() => current.get() + 1} / ${count}`),
    ]),
    step("›", "Next slide", 1),
  ),
]).subscribe({ error: fail });

just(doorway, [children(HeadsetDoor())]).subscribe({ error: fail });

// The headset, for a page that can open a session; three.js is fetched only
// then. Where none can be opened, the cover offers the emulated one.
offerHeadset(() => import("./xr"), { touch: { pitch: 0 } })
  .then((xr) => (xr ? xr.offerXR(deck) : null))
  .then((xrButton) => door.set(xrButton ? { kind: "headset", xrButton } : { kind: "emulator" }))
  .catch((err) => {
    console.error("Could not offer an XR session:", err);
  });
