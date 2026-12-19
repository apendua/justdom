/**
 * A layer for meshes that only stop rays: a box or a text run that its
 * panel's batch draws, whose own material draws nothing.
 *
 * Three's renderer tests every mesh it walks against the camera's layers
 * before anything else, and a mesh that fails the test costs nothing more
 * that frame. A mesh that passes it is tested against the frustum,
 * projected for depth sorting and has its geometry brought up to date
 * (`objects.update`) every frame, only for its invisible material to leave
 * it out of the draw. On the Desk that is most of the meshes in the scene.
 * A mesh on this layer alone is skipped by the cameras, an XR session's
 * included, and the hit test still meets it: inside a panel the panel's
 * hit index tests it (`hitIndex.js`), and outside one the manager's walk
 * casts at it (`intersectVisible`). The renderer goes on walking its
 * children, which the layer test does not stop.
 *
 * The highest of three's 32 layers, far from 0, where everything starts,
 * and from 1 and 2, which an XR session's eyes use. An app should leave it
 * free. The library owns the layers of a panel's box and text run meshes:
 * it moves each between this layer and layer 0 as its batch takes it or
 * hands it back, so a layer an app gave one of them does not last.
 */
export const RAY_ONLY_LAYER = 31;

/**
 * Put `object` on the ray-only layer alone, or back on the default layer
 * alone.
 *
 * @param {import('three').Object3D} object
 * @param {boolean} rayOnly
 * @returns {void}
 */
export function setRayOnly(object, rayOnly) {
  object.layers.set(rayOnly ? RAY_ONLY_LAYER : 0);
}
