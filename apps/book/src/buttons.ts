/**
 * Make a row for buttons at the foot of every right-hand page, one for each
 * pair of pages that lies open. The story ends on a left-hand page with only
 * the back cover beside it, so that one has a row of its own.
 *
 * @returns The rows, each with the number of the page that it is on.
 */
export function addButtonRows(book: HTMLElement): Map<HTMLElement, number> {
  const sections = [...book.children];
  return new Map(
    [...book.querySelectorAll(".page.right, .page:has(.end)")].map((page) => {
      const row = document.createElement("div");
      row.className = "buttons";
      page.append(row);
      return [row, sections.indexOf(page.parentElement!)];
    }),
  );
}
