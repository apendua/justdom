/**
 * Marking a batch's instance buffers for upload only when a rebuild changed
 * them.
 *
 * A rebuild walks the whole panel and writes every box or run into its
 * draw again, moved or not, and the draws used to mark every buffer they
 * hold for upload afterwards. So one label changing on a panel, a clock that
 * counts tenths of a second, re-sent every draw the panel has: ten buffers
 * a draw, each a `bufferSubData` and so a round trip to the GPU process,
 * however few bytes it carries.
 *
 * Each buffer is compared instead with a copy of what it held when it was
 * last marked, over the instances the draw draws, and marked only when the
 * two differ. Past the drawn instances nothing is compared: a rebuild writes
 * only the instances it draws, so the rest still hold what they held the
 * last time they were drawn, and the copy has that too.
 *
 * A buffer marked sends only the span from its first changed number to its
 * last (`updateRanges`), so a hover that recolours one box sends one
 * instance of each buffer the recolour changes, rather than the whole
 * buffer. Marks made before the renderer uploads add up to one span that
 * covers them all, and the first mark of a buffer sends all of it. The renderer creates a buffer
 * from the whole array and leaves its spans where they are, so the first
 * change after that sends the whole buffer once more. The span is one
 * object a buffer, kept with it and widened in place, so a mark allocates
 * nothing.
 */

/**
 * @import {BufferAttribute, TypedArray} from 'three';
 */

/**
 * What each buffer held when it was last marked, keyed by the attribute so
 * the copy goes when the draw does.
 *
 * @type {WeakMap<BufferAttribute, TypedArray>}
 */
const marked = new WeakMap();

/**
 * The span of each buffer that its marks since the last upload cover. The
 * renderer empties `updateRanges` when it uploads, so a span not in it is
 * one already sent.
 *
 * @type {WeakMap<BufferAttribute, { start: number, count: number }>}
 */
const spans = new WeakMap();

/**
 * Mark `attribute` for upload if its first `count` instances differ from
 * what it held the last time it was marked, or if it has never been marked,
 * and send only the numbers between the first and the last that changed.
 *
 * @param {BufferAttribute} attribute
 * @param {number} count How many of its instances the draw draws.
 * @returns {void}
 */
export function markChanged(attribute, count) {
  const array = attribute.array;
  const last = marked.get(attribute);
  if (!last) {
    marked.set(attribute, array.slice());
    send(attribute, 0, array.length);
    return;
  }
  const end = Math.min(array.length, count * attribute.itemSize);
  let first = 0;
  while (first < end && array[first] === last[first]) {
    first += 1;
  }
  if (first === end) {
    return;
  }
  let after = end;
  while (array[after - 1] === last[after - 1]) {
    after -= 1;
  }
  for (let i = first; i < after; i++) {
    last[i] = array[i];
  }
  send(attribute, first, after);
}

/**
 * Mark `attribute` for upload, with the numbers from `start` up to `end`
 * added to what it sends.
 *
 * @param {BufferAttribute} attribute
 * @param {number} start
 * @param {number} end
 * @returns {void}
 */
function send(attribute, start, end) {
  let span = spans.get(attribute);
  if (!span) {
    span = { start: 0, count: 0 };
    spans.set(attribute, span);
  }
  const ranges = attribute.updateRanges;
  if (ranges.length === 0) {
    span.start = start;
    span.count = end - start;
    ranges.push(span);
  } else {
    const from = Math.min(span.start, start);
    span.count = Math.max(span.start + span.count, end) - from;
    span.start = from;
  }
  attribute.needsUpdate = true;
}
