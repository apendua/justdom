/** A place where a page ends, and whether it is inside a block. */
interface Cut {
  node: Node;
  offset: number;
  inside: boolean;
}

/** The fewest lines of a paragraph to leave at the foot or the head of a page. */
const TOGETHER = 2;

/**
 * Where the line of `block` whose top is at `y` begins.
 *
 * @returns The place before its first character, outside any element that
 *   starts with it, so that none is left empty at the end of the page before.
 */
function startOfLine(block: Element, y: number): Omit<Cut, "inside"> {
  const range = document.createRange();
  const middle = ({ top, bottom }: DOMRect) => (top + bottom) / 2;
  const texts = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  for (let text = texts.nextNode() as Text | null; text; text = texts.nextNode() as Text | null) {
    const { length } = text;
    /** Whether the character, or the first after it that is drawn, is above the line. */
    const isAbove = (at: number) => {
      for (let i = at; i < length; i += 1) {
        range.setStart(text!, i);
        range.setEnd(text!, i + 1);
        const rects = range.getClientRects();
        if (rects.length > 0) {
          return middle(rects[rects.length - 1]) < y;
        }
      }
      return true;
    };
    range.selectNodeContents(text);
    if ([...range.getClientRects()].every((rect) => middle(rect) < y)) {
      continue;
    }
    let low = 0;
    let high = length - 1;
    while (low < high) {
      const at = (low + high) >> 1;
      if (isAbove(at)) {
        low = at + 1;
      } else {
        high = at;
      }
    }
    let node: Node = text;
    let offset = low;
    while (offset === 0 && node.parentNode && node !== block) {
      const parent: Node = node.parentNode;
      offset = [...parent.childNodes].indexOf(node as ChildNode);
      node = parent;
    }
    return { node, offset };
  }
  throw new Error("A page would begin after the end of its paragraph");
}

/**
 * Cut a text that runs on into pieces no taller than `height`, the way a
 * printer fills pages: between two lines, and never with a single line of a
 * paragraph left behind or carried over.
 *
 * The text has to be in the document, laid out as wide as on a page, and with
 * its fonts loaded. Its children are blocks of text, each with one line height
 * in px for all of its lines. They are taken out of it.
 *
 * @param height In px.
 * @returns The pieces in order. One that begins inside a block begins with the
 *   rest of it, which has the class `continued` and no id.
 */
export function cutIntoPages(text: HTMLElement, height: number): DocumentFragment[] {
  // All is measured before anything moves, so the text is laid out once.
  const cuts: Cut[] = [];
  let top: number | null = null;
  for (const block of text.children) {
    const box = block.getBoundingClientRect();
    const lineHeight = parseFloat(getComputedStyle(block).lineHeight);
    const lines = Math.round(box.height / lineHeight);
    top ??= box.top;
    for (let first = 0; ;) {
      // Half a px for rounding.
      const fit = Math.floor((top + height - box.top + 0.5) / lineHeight);
      if (fit >= lines) {
        break;
      }
      let line = Math.min(fit, lines - TOGETHER);
      if (line - first < TOGETHER) {
        line = first;
      }
      const start = box.top + line * lineHeight;
      if (start <= top) {
        throw new Error("A page is too short for the text");
      }
      top = start;
      cuts.push(
        line === 0
          ? { node: text, offset: [...text.childNodes].indexOf(block), inside: false }
          : { ...startOfLine(block, start), inside: true },
      );
      first = line;
    }
  }

  // From the end, since taking a piece out moves what follows it.
  const pieces: DocumentFragment[] = [];
  const range = document.createRange();
  for (const { node, offset, inside } of cuts.reverse()) {
    range.selectNodeContents(text);
    range.setStart(node, offset);
    const piece = range.extractContents();
    if (inside) {
      piece.firstElementChild!.removeAttribute("id");
      piece.firstElementChild!.classList.add("continued");
    }
    pieces.unshift(piece);
  }
  range.selectNodeContents(text);
  pieces.unshift(range.extractContents());
  return pieces;
}
