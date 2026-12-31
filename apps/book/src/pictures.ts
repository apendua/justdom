import type { Signal } from "justdom-signal";
import type { BookTurnEvent } from "justdom-book";

const FILES = import.meta.glob<string>("./pictures/*.svg", {
  eager: true,
  query: "?raw",
  import: "default",
});

/**
 * Put the drawing that each `data-picture` names in it, inline, so that the
 * stylesheet can move its parts.
 */
export function placePictures(book: HTMLElement): void {
  for (const place of book.querySelectorAll<HTMLElement>("[data-picture]")) {
    const svg = FILES[`./pictures/${place.dataset.picture}.svg`];
    if (!svg) {
      throw new Error(`There is no pictures/${place.dataset.picture}.svg`);
    }
    place.innerHTML = svg;
  }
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
 * book keeps the pages on either side ready, and a picture that moves there
 * would be drawn again every frame for nobody. The stylesheet does the
 * pausing, by the attributes set here.
 *
 * @returns Stops it, and lets every picture move again.
 */
export function playOpenPictures(book: HTMLElement, opening: Signal<number>): () => void {
  const openings = openingsOf(book);
  const show = (at: number | null) => {
    openings.forEach((of, page) => page.toggleAttribute("data-open", of === at));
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
