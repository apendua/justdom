import type { Signal } from "justdom-signal";
import type { BookTurnEvent } from "justdom-book";

/** The markup of the drawings in `pictures/`, by path. */
const DRAWINGS = import.meta.glob<string>("./pictures/*.svg", {
  eager: true,
  query: "?raw",
  import: "default",
});
/** Where the clips in `pictures/` are served from, by path. */
const CLIPS = import.meta.glob<string>("./pictures/*.mp4", {
  eager: true,
  query: "?url",
  import: "default",
});
/** And the first frame of each. */
const STILLS = import.meta.glob<string>("./pictures/*.webp", {
  eager: true,
  query: "?url",
  import: "default",
});

/** Whether the reader has asked for less motion. */
const lessMotion = matchMedia("(prefers-reduced-motion: reduce)");

/**
 * A clip that runs in a loop. It has no `autoplay`, since a panel starts a
 * clip that has it, also one that is meant to stand still.
 */
function clip(src: string, poster: string | undefined): HTMLVideoElement {
  const video = document.createElement("video");
  video.muted = true;
  video.loop = true;
  video.playsInline = true;
  // A leaf that turns shows the first frame of a clip that has not played.
  video.preload = "auto";
  // For the page, where a browser may refuse to play or to preload.
  if (poster) {
    video.poster = poster;
  }
  video.src = src;
  // The drawings say nothing to a screen reader either.
  video.ariaHidden = "true";
  return video;
}

/**
 * Play the clips that are to move now, and pause the rest. All of them move
 * on the page, and in a session only those on the open pages. None does for a
 * reader who asks for less motion.
 */
function playClips(book: HTMLElement): void {
  const inSession = book.hasAttribute("data-in-session");
  for (const video of book.querySelectorAll("video")) {
    if (!lessMotion.matches && (!inSession || video.closest("[data-open]"))) {
      // Refused in an iPhone's low power mode, and cut short by a pause.
      // Either way the clip shows a still, in a session once it has loaded.
      video.play().catch(() => {});
    } else {
      video.pause();
    }
  }
}

/** Put each picture where the markup names it, a clip or a drawing. */
export function placePictures(book: HTMLElement): void {
  for (const place of book.querySelectorAll<HTMLElement>("[data-picture]")) {
    const path = `./pictures/${place.dataset.picture}`;
    const src = CLIPS[`${path}.mp4`];
    const svg = DRAWINGS[`${path}.svg`];
    if (src) {
      place.replaceChildren(clip(src, STILLS[`${path}.webp`]));
    } else if (svg) {
      place.innerHTML = svg;
    } else {
      throw new Error(`There is no ${path}.mp4 or .svg`);
    }
  }
  playClips(book);
  lessMotion.addEventListener("change", () => playClips(book));
}

/** The opening each child of the book is seen at, with both sides printed. */
function openingsOf(book: HTMLElement): Map<Element, number> {
  const pages = [...book.children];
  const back = pages.length - 1;
  return new Map(
    pages.map((page, i) => [
      page,
      i === 0 ? 0 : i === back ? Math.ceil((back - 1) / 2) + 2 : Math.floor(i / 2) + 1,
    ]),
  );
}

/**
 * Have only the open pages' pictures move, and none while a leaf turns: the
 * book keeps the pages on either side ready, and what moves there would be
 * read again every frame for nobody. The attributes set here say which are
 * open. `playClips` pauses the clips by them, and the stylesheet the drawings.
 *
 * @returns Stops it, and lets every picture move again.
 */
export function playOpenPictures(book: HTMLElement, opening: Signal<number>): () => void {
  const openings = openingsOf(book);
  const show = (at: number | null) => {
    openings.forEach((of, page) => page.toggleAttribute("data-open", of === at));
    playClips(book);
  };
  const start = () => show(null);
  const end = (event: Event) => show((event as BookTurnEvent).detail.opening);
  book.addEventListener("bookturnstart", start);
  book.addEventListener("bookturnend", end);
  book.toggleAttribute("data-in-session", true);
  show(opening.peek());
  return () => {
    book.removeEventListener("bookturnstart", start);
    book.removeEventListener("bookturnend", end);
    book.removeAttribute("data-in-session");
    show(null);
  };
}
