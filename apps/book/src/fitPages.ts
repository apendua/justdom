/** The width of a page of the book, and the least room to leave beside it, in px. */
const PAGE = 480;
const MARGIN = 8;

/**
 * Have the pages shrink to the width of a screen that is narrower than one of
 * them, a phone's, and keep their look. The stylesheet does it with `zoom`,
 * and only outside a session.
 */
export function fitPages(book: HTMLElement): void {
  const fit = () => {
    const room = document.documentElement.clientWidth - 2 * MARGIN;
    book.style.setProperty("--page-zoom", String(Math.min(1, room / PAGE)));
  };
  fit();
  window.addEventListener("resize", fit);
}
