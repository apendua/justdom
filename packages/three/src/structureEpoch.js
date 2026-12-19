/**
 * A count of the objects mounted and unmounted through justdom's own
 * `children` and `$` (`toComponent` in `operators.js`), so a panel's hit
 * index can tell when the meshes under it may have changed without its
 * batch rebuilding (`hitIndex.js`).
 *
 * One count for the whole page, as `matrixEpoch.js` keeps for matrices: a
 * mount in one panel makes every panel's index collect its list again at
 * its next cast. Code in this package that adds a mesh a ray can hit under
 * a panel with three's own `add`, outside a mount, calls
 * `noteStructureChange` itself.
 */

let epoch = 0;

/**
 * Say that an object was added to a parent, or taken off one.
 *
 * @returns {void}
 */
export function noteStructureChange() {
  epoch += 1;
}

/**
 * The count `noteStructureChange` has reached.
 *
 * @returns {number}
 */
export function structureEpoch() {
  return epoch;
}
