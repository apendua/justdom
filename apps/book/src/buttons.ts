/**
 * Make a row for buttons at the foot of every page that has text.
 *
 * @returns The rows, each with the number of the page that it is on.
 */
export function addButtonRows(book: HTMLElement): Map<HTMLElement, number> {
  const sections = [...book.children];
  return new Map(
    [...book.querySelectorAll(".page:has(div[lang])")].map((page) => {
      const row = document.createElement("div");
      row.className = "buttons";
      page.append(row);
      return [row, sections.indexOf(page.parentElement!)];
    }),
  );
}
