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
import { NavTools } from "./NavTools";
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

/**
 * How long a slide that was on show stays, over the next one, while it
 * leaves. `src/index.css` times the leaving by `--leave`, which is this.
 */
const LEAVE_MS = 400;

/** The slide that is leaving, or -1 when none is. */
const leaving = Signal.of(-1);
let leaveTimer: ReturnType<typeof setTimeout> | undefined;

/** The animations a slide's boxes come on with, on the page and in a session. */
const ENTRANCES = new Set(["rise", "emerge"]);

/** Whether any box of `slide` is still coming on, or waiting to. */
const entering = (slide: HTMLElement) =>
  slide
    .getAnimations({ subtree: true })
    .some(
      (a) =>
        a instanceof CSSAnimation && ENTRANCES.has(a.animationName) && a.playState === "running",
    );

/**
 * Put slide `index` on show, and keep the one before it for `LEAVE_MS` as
 * it leaves. The rules:
 *
 * - Only the last slide on show leaves. A step taken while one is still
 *   leaving takes that one down at once.
 * - A slide whose boxes are still coming on does not leave: it is taken
 *   down at once. Its leaving would swap their entrance for the sink and
 *   show them, for a moment, at full depth and opacity before it fades.
 *   Clicking through the slides at speed so changes them outright.
 */
const go = (index: number) => {
  const from = current.get();
  if (index === from) {
    return;
  }
  clearTimeout(leaveTimer);
  leaving.set(entering(slides[from]) ? -1 : from);
  current.set(index);
  leaveTimer = setTimeout(() => leaving.set(-1), LEAVE_MS);
};

const show = (index: number) => {
  go(index);
  history.replaceState(history.state, "", hashForSlide(index));
};

addEventListener("hashchange", () => go(slideFromHash(location.hash, count)));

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
  style("--leave", () => `${LEAVE_MS}ms`),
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
  just(slide, [
    set("hidden", () => current.get() !== index && leaving.get() !== index),
    attr("data-leaving", () => (leaving.get() === index ? "" : undefined)),
  ]).subscribe({ error: fail });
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
    ...NavTools(() => hashForSlide(current.get())),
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
