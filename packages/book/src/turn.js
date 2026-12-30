/**
 * The arithmetic of a turning leaf. Angles are in radians: 0 is the leaf flat
 * on the right, pi flat on the left.
 */

/**
 * The two angles a leaf is bent between when it has turned by `progress`.
 * Both stay between 0 and pi, so a leaf never dips under the page it leaves
 * or the one it lands on.
 *
 * @param {number} progress From 0, on the right, to 1, on the left.
 * @param {number} softness How far the free edge leads the spine.
 * @returns {{ spine: number, edge: number }}
 */
export function leafAngles(progress, softness) {
  const p = Math.min(1, Math.max(0, progress));
  return {
    spine: Math.PI * p ** (1 + softness),
    edge: Math.PI * (1 - (1 - p) ** (1 + softness)),
  };
}

/**
 * Where a point of the leaf is, seen from the foot of the book with the
 * spine at the origin: along the spine's right, and up from the page.
 *
 * @param {number} along How far from the spine the point is on the paper.
 * @param {number} width The leaf's.
 * @param {{ spine: number, edge: number }} angles
 * @returns {{ x: number, z: number, angle: number }}
 */
export function leafPoint(along, width, { spine, edge }) {
  const half = (0.5 * (edge - spine) * along) / width;
  const chord = along * (Math.abs(half) < 1e-6 ? 1 : Math.sin(half) / half);
  return {
    x: chord * Math.cos(spine + half),
    z: chord * Math.sin(spine + half),
    angle: spine + 2 * half,
  };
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
