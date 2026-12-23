/**
 * The region content is confined to by the ancestors that hide their
 * overflow: a rectangle with a corner radius each, in the same axis-aligned,
 * y-down pixel space everything else inside a portal is expressed in. Which
 * space a particular box is in depends on where it came from — the mirror
 * answers in the element's own frame (`getLocalClipBox`) or the clip owner's
 * (`getInteriorClipBox`), and `toLocalClipBox` moves one between frames.
 *
 * @typedef {object} ClipBox
 * @property {number} left
 * @property {number} top
 * @property {number} right
 * @property {number} bottom
 * @property {number} topLeft Corner radius, as the padding box of whichever
 *   ancestor binds that corner rounds it.
 * @property {number} topRight
 * @property {number} bottomRight
 * @property {number} bottomLeft
 */

/**
 * Far enough outside any conceivable panel to mean "not clipped at all", and
 * still an ordinary number. `Infinity` would read better, but this ends up in
 * a float uniform, and a driver storing it as mediump is free to turn it into
 * something that no longer compares the way it should.
 */
export const UNBOUNDED = 1e6;

/** @type {ClipBox} */
export const UNCLIPPED = {
  left: -UNBOUNDED,
  top: -UNBOUNDED,
  right: UNBOUNDED,
  bottom: UNBOUNDED,
  topLeft: 0,
  topRight: 0,
  bottomRight: 0,
  bottomLeft: 0,
};

/**
 * The region two clip boxes both allow.
 *
 * Edges are the easy half: everything in a portal is axis aligned, so the
 * intersection of two clip rectangles is another one, and nesting a scroller
 * inside a clipped panel costs nothing — the shader still sees a single box.
 *
 * Corners are the interesting half. A corner is only round if one box binds
 * *both* of the edges meeting there; where the two boxes each bind one edge,
 * they cross, and the corner they leave behind is square. Two rounded
 * rectangles can of course overlap in a shape no rounded rectangle describes,
 * and this is where that is approximated — always by rounding less, never by
 * drawing outside both boxes.
 *
 * @param {ClipBox} a
 * @param {ClipBox} b
 * @returns {ClipBox}
 */
export function intersectClipBoxes(a, b) {
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  const right = Math.min(a.right, b.right);
  const bottom = Math.min(a.bottom, b.bottom);
  /**
   * @param {"left" | "right"} x
   * @param {"top" | "bottom"} y
   * @param {number} edgeX
   * @param {number} edgeY
   * @param {"topLeft" | "topRight" | "bottomRight" | "bottomLeft"} corner
   * @returns {number}
   */
  const radius = (x, y, edgeX, edgeY, corner) => {
    const bindsA = a[x] === edgeX && a[y] === edgeY;
    const bindsB = b[x] === edgeX && b[y] === edgeY;
    if (bindsA && bindsB) {
      return Math.max(a[corner], b[corner]);
    }
    if (bindsA) {
      return a[corner];
    }
    if (bindsB) {
      return b[corner];
    }
    return 0;
  };
  return {
    left,
    top,
    right,
    bottom,
    topLeft: radius("left", "top", left, top, "topLeft"),
    topRight: radius("right", "top", right, top, "topRight"),
    bottomRight: radius("right", "bottom", right, bottom, "bottomRight"),
    bottomLeft: radius("left", "bottom", left, bottom, "bottomLeft"),
  };
}

/**
 * The same box, read in the coordinates of something whose origin sits at
 * (x, y).
 *
 * @param {ClipBox} box
 * @param {number} x
 * @param {number} y
 * @returns {ClipBox}
 */
export function toLocalClipBox(box, x, y) {
  return {
    ...box,
    left: box.left - x,
    top: box.top - y,
    right: box.right - x,
    bottom: box.bottom - y,
  };
}

/**
 * @param {ClipBox} box
 * @returns {boolean}
 */
export function isEmptyClipBox(box) {
  return box.right <= box.left || box.bottom <= box.top;
}

/**
 * Whether anything of a box of this size, placed at the origin, survives the
 * clip. This is the question behind both hiding an object and taking it out of
 * the raycast set, so it is asked in the element's own coordinates.
 *
 * Corners are ignored: an element overlapping nothing but the rounded-away
 * sliver of a corner is not worth a second geometric opinion, and answering
 * "shown" there costs one draw of nothing.
 *
 * @param {ClipBox} box
 * @param {number} width
 * @param {number} height
 * @returns {boolean}
 */
export function clipBoxShows(box, width, height) {
  return !(box.right <= 0 || box.bottom <= 0 || box.left >= width || box.top >= height);
}

/**
 * @param {ClipBox} a
 * @param {ClipBox} b
 * @returns {boolean}
 */
export function clipBoxEqual(a, b) {
  return (
    a.left === b.left &&
    a.top === b.top &&
    a.right === b.right &&
    a.bottom === b.bottom &&
    a.topLeft === b.topLeft &&
    a.topRight === b.topRight &&
    a.bottomRight === b.bottomRight &&
    a.bottomLeft === b.bottomLeft
  );
}

/**
 * Whether a point in a clip box's frame is inside the box, its rounded
 * corners included: the distance the clip patch measures, at or below
 * zero. The cast (`clipRaycast`) and the scan that hit-tests elements
 * (`hitElement` in `input/dragAndDrop.js`) both ask this, so a ray is cut
 * where the drawing is.
 *
 * @param {ClipBox} box
 * @param {number} x
 * @param {number} y
 * @returns {boolean}
 */
export function clipBoxContains(box, x, y) {
  const halfX = 0.5 * (box.right - box.left);
  const halfY = 0.5 * (box.bottom - box.top);
  const px = x - 0.5 * (box.left + box.right);
  const py = y - 0.5 * (box.top + box.bottom);
  let r =
    px < 0 ? (py < 0 ? box.topLeft : box.bottomLeft) : py < 0 ? box.topRight : box.bottomRight;
  r = Math.min(r, halfX, halfY);
  const dx = Math.abs(px) - halfX + r;
  const dy = Math.abs(py) - halfY + r;
  const distance = Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
  return distance <= 0;
}
