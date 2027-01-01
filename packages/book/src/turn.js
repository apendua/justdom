/**
 * The arithmetic of a turning leaf. Angles are in radians: 0 is the leaf flat
 * on the right, pi flat on the left. The arc between the two angles is
 * `leafPoint` in `justdom-three`.
 */

/**
 * @typedef {object} LeafAngles
 * @property {number} spine How far the leaf has turned at its hinge.
 * @property {number} edge And at its free edge.
 */

/**
 * How the binding holds the leaves of one side. All leaves and both covers are
 * bound along one seam, which is as high as the higher side, so the lower side
 * hangs from it: its cover is lifted at the spine and slopes down to where it
 * lies at its free edge, and its leaves lie on that slope.
 *
 * @typedef {object} Slope
 * @property {number} lift How far the side is lifted at the spine.
 * @property {number} tilt How steeply it slopes down from there, in radians.
 */

/**
 * How an open page is bent over the slope of its side: it comes up out of the
 * gutter between the two sides and arches over to its free edge. Both sides
 * have the same arch.
 *
 * @typedef {object} Arch
 * @property {number} dip How far below its height at the free edge a page is
 *   at the spine.
 * @property {number} spine How steeply it rises there, in radians.
 * @property {number} edge And at its free edge, where it may come down.
 */

/**
 * @typedef {object} Shape
 * @property {Slope} right
 * @property {Slope} left
 * @property {Arch} arch
 */

/** A book that lies level and flat. @returns {Shape} */
export const createShape = () => ({
  right: { lift: 0, tilt: 0 },
  left: { lift: 0, tilt: 0 },
  arch: { dip: 0, spine: 0, edge: 0 },
});

/**
 * How deep the gutter is at the most, as a share of the paper on the side that
 * has less of it.
 */
const DEEPEST_DIP = 0.6;

/**
 * The shape of both sides. While a leaf is in the air it goes evenly from what
 * it was to what it will be.
 *
 * @param {number} turned How many leaves have turned.
 * @param {number} leafCount
 * @param {{ width: number, paperThickness: number, boardThickness: number, arch: number }} preset
 * @param {Shape} target Written with the shape.
 * @returns {Shape} `target`.
 */
export function shapeAt(turned, leafCount, preset, target) {
  const { width, boardThickness } = preset;
  const right = pileHeight(leafCount - turned, preset);
  const left = pileHeight(turned, preset);
  const seam = Math.max(right, left);
  target.right.lift = seam - right;
  target.left.lift = seam - left;
  target.right.tilt = Math.asin(Math.min(1, target.right.lift / width));
  target.left.tilt = Math.asin(Math.min(1, target.left.lift / width));

  // A closed book has no arch. It grows as the cover opens.
  const bend = preset.arch * Math.max(0, Math.min(1, turned, leafCount - turned));
  const half = bend / 2;
  const chord = half > 0 ? (width * Math.sin(half)) / half : width;
  // No deeper than where the page is level at its free edge.
  const dip = Math.min(
    DEEPEST_DIP * Math.max(0, Math.min(right, left) - boardThickness),
    chord * Math.sin(half),
  );
  const rise = Math.asin(dip / chord);
  target.arch.dip = dip;
  target.arch.spine = rise + half;
  target.arch.edge = rise - half;
  return target;
}

/**
 * How thick a cover and the paper on it are, for a count of leaves that need
 * not be whole.
 *
 * @param {number} count
 * @param {{ paperThickness: number, boardThickness: number }} preset
 * @returns {number}
 */
function pileHeight(count, { paperThickness, boardThickness }) {
  return count < 1 ? count * boardThickness : boardThickness + (count - 1) * paperThickness;
}

/**
 * The two angles a leaf is bent between when it has turned by `progress`.
 * Both stay between 0 and pi, so a leaf never dips under the page it leaves
 * or the one it lands on.
 *
 * @param {number} progress From 0, on the right, to 1, on the left.
 *   Held between the two.
 * @param {number} softness How far the free edge leads the spine.
 * @param {LeafAngles} target Written with the angles.
 * @returns {LeafAngles} `target`.
 */
export function leafAngles(progress, softness, target) {
  const p = Math.min(1, Math.max(0, progress));
  target.spine = Math.PI * p ** (1 + softness);
  target.edge = Math.PI * (1 - (1 - p) ** (1 + softness));
  return target;
}

/**
 * From one angle to another, and exactly the other at the end.
 *
 * @param {number} from
 * @param {number} to
 * @param {number} share
 */
const between = (from, to, share) => (share === 1 ? to : from + (to - from) * share);

/**
 * `leafAngles` in an open book: from how the leaf lies on the right, near 0, to
 * how it lies on the left, near pi.
 *
 * @param {number} progress
 * @param {number} softness
 * @param {Shape} shape The book's.
 * @param {Arch} arch The leaf's: the book's, or that of a cover, which is flat.
 * @param {LeafAngles} target Written with the angles.
 * @returns {LeafAngles} `target`.
 */
export function openAngles(progress, softness, { right, left }, arch, target) {
  const landed = Math.PI + left.tilt;
  leafAngles(progress, softness, target);
  target.spine = between(arch.spine - right.tilt, landed - arch.spine, target.spine / Math.PI);
  target.edge = between(arch.edge - right.tilt, landed - arch.edge, target.edge / Math.PI);
  return target;
}

/**
 * How far a leaf has turned when its free edge is held over `x`.
 *
 * @param {number} x
 * @param {number} width
 * @returns {number}
 */
export function progressAt(x, width) {
  return Math.acos(Math.min(1, Math.max(-1, x / width))) / Math.PI;
}

/**
 * How high a leaf's hinge is, from where it lay on the right to where it
 * lands on the left. While the leaf leans over a side, its hinge is never
 * below that side's pages, or they would show through it by the spine: so it
 * is level with the higher side as it passes upright.
 *
 * @param {number} spine The angle of the leaf at its hinge.
 * @param {number} right The height it lies at on the right.
 * @param {number} left
 * @returns {number}
 */
export function hingeHeight(spine, right, left) {
  const high = Math.max(right, left);
  const upright = (2 * spine) / Math.PI;
  return upright < 1 ? right + (high - right) * upright : high + (left - high) * (upright - 1);
}

/**
 * How thick a pile of leaves is that a leaf lies on: a cover at the bottom,
 * and paper on it. Nothing under a leaf is no height.
 *
 * @param {number} count How many leaves are under it.
 * @param {{ paperThickness: number, boardThickness: number }} preset
 * @returns {number}
 */
export function stackHeight(count, { paperThickness, boardThickness }) {
  return count > 0 ? boardThickness + (count - 1) * paperThickness : 0;
}
