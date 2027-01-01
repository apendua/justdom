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
