/**
 * A layer for meshes that only stop rays: a box or a text run that its
 * panel's batch draws, whose own material draws nothing.
 *
 * Three's renderer tests every mesh it walks against the camera's layers
 * before anything else, and a mesh that fails the test costs nothing more
 * that frame. A mesh that passes it, with `frustumCulled` off as a batched
 * mesh has, is projected for depth sorting and has its geometry brought up
 * to date (`objects.update`) every frame, only for its invisible material
 * to leave it out of the draw. On the Desk that is most of the meshes in
 * the scene. A mesh on this layer alone is skipped by the cameras, an XR
 * session's included, and the hit test still casts at it
 * (`intersectVisible`). The renderer goes on walking its children, which
 * the layer test does not stop.
 *
 * The highest of three's 32 layers, far from 0, where everything starts,
 * and from 1 and 2, which an XR session's eyes use.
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
