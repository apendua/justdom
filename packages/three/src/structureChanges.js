/**
 * Who hears that an object was mounted or unmounted under them, so a
 * panel's hit index can tell when the meshes under its container may have
 * changed without its batch rebuilding (`hitIndex.js`).
 *
 * justdom's own mount (`toComponent` in `operators.js`) calls
 * `noteStructureChange` with the parent on every mount and unmount. That
 * walks up from the parent to the nearest container that watches, and
 * tells it alone: a mount in one panel leaves every other panel's list as
 * it was. A subtree built before it is attached tells no one, and is
 * heard of when its root is mounted under a watched container. Code in
 * this package that adds a mesh a ray can hit under a panel with three's
 * own `add`, outside a mount, calls `noteStructureChange` itself.
 */

/** @type {WeakMap<import('three').Object3D, () => void>} */
const watchers = new WeakMap();

/**
 * Call `onChange` whenever an object is mounted or unmounted under
 * `container`, and not under a container nearer to it that watches.
 *
 * @param {import('three').Object3D} container
 * @param {() => void} onChange
 * @returns {void}
 */
export function watchStructure(container, onChange) {
  watchers.set(container, onChange);
}

/**
 * Say that an object was added to `parent`, or taken off it.
 *
 * @param {import('three').Object3D} parent
 * @returns {void}
 */
export function noteStructureChange(parent) {
  for (
    let node = /** @type {import('three').Object3D | null} */ (parent);
    node;
    node = node.parent
  ) {
    const onChange = watchers.get(node);
    if (onChange) {
      onChange();
      return;
    }
  }
}
