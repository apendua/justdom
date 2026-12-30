/**
 * @typedef {object} Leaf
 * @property {boolean} board Whether it is a cover.
 * @property {number | string | null} front The page on its front, by number,
 *   or a cover's name, or null for blank.
 * @property {number | string | null} back
 */

/**
 * Read a book's markup: which element is which page, and how many there are.
 *
 * @param {HTMLElement} root
 */
export function readPages(root) {
  /** @type {Map<number | string, HTMLElement>} */
  const pages = new Map();
  let next = 1;
  let last = 0;
  for (const child of root.children) {
    if (!(child instanceof HTMLElement)) {
      continue;
    }
    const role = child.dataset.book;
    if (role === "cover" || role === "back-cover") {
      pages.set(role, child);
      continue;
    }
    const number = Number(child.dataset.bookPage ?? next);
    pages.set(number, child);
    last = Math.max(last, number);
    next = number + 1;
  }
  const count = Number(root.dataset.bookPages ?? last);
  return { pages, count };
}

/**
 * The leaves of a book of `count` pages, covers included.
 *
 * @param {number} count
 * @param {"single" | "double"} sides
 * @returns {Leaf[]}
 */
export function leavesOf(count, sides) {
  /** @type {Leaf[]} */
  const leaves = [{ board: true, front: "cover", back: null }];
  const step = sides === "double" ? 2 : 1;
  for (let page = 1; page <= count; page += step) {
    leaves.push({
      board: false,
      front: page,
      back: step === 2 && page < count ? page + 1 : null,
    });
  }
  leaves.push({ board: true, front: null, back: "back-cover" });
  return leaves;
}

/**
 * The faces to keep built while the book is open at `opening`, the most
 * wanted first: the open spread, the next one the way the reader is going,
 * and the one the other way.
 *
 * @param {Leaf[]} leaves
 * @param {number} opening How many leaves lie on the left.
 * @param {1 | -1} direction
 * @returns {{ leaf: number, side: "front" | "back", page: number | string }[]}
 */
export function wantedFaces(leaves, opening, direction) {
  /** @type {{ leaf: number, side: "front" | "back", page: number | string }[]} */
  const faces = [];
  for (const at of [opening, opening + direction, opening - direction]) {
    const left = leaves[at - 1]?.back;
    const right = leaves[at]?.front;
    if (left != null) {
      faces.push({ leaf: at - 1, side: "back", page: left });
    }
    if (right != null) {
      faces.push({ leaf: at, side: "front", page: right });
    }
  }
  return faces;
}
