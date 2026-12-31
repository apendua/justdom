/**
 * What a book is made of: its pages, the leaves they are printed on, and which
 * of them are drawn.
 *
 * A spread is what lies open with a given number of leaves on the left: the
 * back of the last of those, and the front of the next leaf. Spread 0 is the
 * front cover alone.
 */

/**
 * A page's number, from 1, or a cover's name.
 *
 * @typedef {number | "cover" | "back-cover"} PageKey
 */

/**
 * @typedef {object} Leaf
 * @property {boolean} board Whether it is a cover.
 * @property {PageKey | null} front The page on its front, null for blank.
 * @property {PageKey | null} back
 */

/**
 * One side of a leaf with the element that is drawn on it.
 *
 * @typedef {object} Face
 * @property {number} leaf
 * @property {"front" | "back"} side
 * @property {PageKey} page
 * @property {HTMLElement} element
 */

/** The most faces that are mounted while the book turns. */
const MOST_FACES = 10;

/**
 * Read a book's markup: which element is which page, and how many pages there
 * are. Pages are numbered by their place, and the covers are not counted.
 *
 * @param {HTMLElement} root
 */
export function readPages(root) {
  /** @type {Map<PageKey, HTMLElement>} */
  const pages = new Map();
  let count = 0;
  for (const child of root.children) {
    if (!(child instanceof HTMLElement)) {
      continue;
    }
    const role = child.dataset.book;
    if (role === "cover" || role === "back-cover") {
      pages.set(role, child);
    } else {
      count += 1;
      pages.set(count, child);
    }
  }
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
 * Every face that has an element, in reading order. A page that is not in the
 * document has none.
 *
 * @param {readonly Leaf[]} leaves
 * @param {ReadonlyMap<PageKey, HTMLElement>} pages
 * @returns {Face[]}
 */
export function facesOf(leaves, pages) {
  /** @type {Face[]} */
  const faces = [];
  leaves.forEach((sides, leaf) => {
    for (const side of /** @type {const} */ (["front", "back"])) {
      const page = sides[side];
      const element = page === null ? undefined : pages.get(page);
      if (page !== null && element) {
        faces.push({ leaf, side, page, element });
      }
    }
  });
  return faces;
}

/**
 * The spread a face is seen in.
 *
 * @param {Face} face
 * @returns {number}
 */
export const spreadOf = ({ leaf, side }) => (side === "front" ? leaf : leaf + 1);

/**
 * The faces to have mounted while the book is at rest, the most wanted first:
 * the open spread, and once all of it has loaded the spreads beside it, first
 * the one in the direction of the last turn. A neighbour that is mounted
 * already stays without waiting.
 *
 * @param {readonly Face[]} faces
 * @param {ReadonlySet<HTMLElement>} mounted
 * @param {ReadonlySet<HTMLElement>} loaded
 * @param {number} opening
 * @param {number} direction 1 or -1.
 * @returns {Face[]}
 */
export function facesAtRest(faces, mounted, loaded, opening, direction) {
  const open = faces.filter((face) => spreadOf(face) === opening);
  const ready = open.every(({ element }) => loaded.has(element));
  const beside = [opening + direction, opening - direction].flatMap((spread) =>
    faces.filter((face) => spreadOf(face) === spread && (ready || mounted.has(face.element))),
  );
  return [...open, ...beside];
}

/**
 * The faces to have mounted while the book turns: those that are mounted
 * already, and those of the spreads the turn needs. One that will not be seen
 * before the turn ends stays too, since unmounting it would cost the turn a
 * frame, until there are more than ten. Then those go first, and after them
 * the furthest from the view.
 *
 * @param {readonly Face[]} faces
 * @param {ReadonlySet<HTMLElement>} mounted
 * @param {{ first: number, last: number }} needed The first and the last
 *   spread the turn needs. Their faces are never dropped.
 * @param {number} turned
 * @param {number} goal
 * @returns {Face[]}
 */
export function facesInTurn(faces, mounted, needed, turned, goal) {
  const isNeeded = (/** @type {Face} */ face) =>
    spreadOf(face) >= needed.first && spreadOf(face) <= needed.last;
  const kept = faces.filter((face) => isNeeded(face) || mounted.has(face.element));
  if (kept.length <= MOST_FACES) {
    return kept;
  }
  // A leaf in the air shows the spread it leaves and the one it goes to.
  const first = Math.floor(turned);
  const last = Math.ceil(turned);
  const distance = (/** @type {Face} */ face) =>
    Math.max(0, first - spreadOf(face), spreadOf(face) - last);
  const isPassed = (/** @type {Face} */ face) =>
    spreadOf(face) < Math.min(first, goal) || spreadOf(face) > Math.max(last, goal);
  const dropped = new Set(
    kept
      .filter((face) => !isNeeded(face))
      .sort((a, b) => Number(isPassed(b)) - Number(isPassed(a)) || distance(b) - distance(a))
      .slice(0, kept.length - MOST_FACES),
  );
  return kept.filter((face) => !dropped.has(face));
}
