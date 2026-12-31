import * as THREE from "three";

/*
 * The player's hands, kept in front of the overlays that are behind them.
 *
 * A controller's model and a tracked hand's mesh draw with the world, and
 * the overlays' depth clear (`createDepthClear` in `blocker.js`) takes the
 * world's depth before the first overlay panel draws, so an overlay painted
 * over the hand wherever the two met on screen, though the hand was nearer.
 * A menu a metre or more away seldom meets the hand on screen; a keyboard,
 * which a world panel's field opens as an overlay half a metre from the
 * eyes and below them (`boardLayer`), is where the hands are.
 *
 * So the clear that opens the overlays, once it has cleared, draws the
 * hands again into the depth buffer alone: no colour, depth written. The
 * overlay panels after it are depth-tested against that, and where a panel
 * is behind a hand it is not drawn, which leaves the hand the world drew
 * there. Where a panel is in front of the hand, the panel wins, as it
 * would in the world. Where a world object is nearer than the hand, the
 * overlay is still not drawn in the hand's outline, so that object shows
 * through the overlay there. The HUD's clear does not do it: a HUD panel
 * draws over everything, hands included.
 *
 * The hands belong to the scene they hang in (`render.js` adds the grips
 * and hands to it). A clear drawn in another scene, such as a drag's ghost
 * that `takeSnapshot` renders from a panel's container alone, draws no hand.
 *
 * Only the clear of a frame with an overlay up runs, so a scene with none
 * draws nothing more. With one up, each opaque mesh under a controller's
 * grip or a tracked hand that is shown costs one more draw per eye, with a
 * program that writes depth alone. Translucent meshes write no depth and
 * are left out. The beam is drawn after the overlays instead
 * (`RAY_RENDER_ORDER`). Allocates nothing per frame.
 */

/**
 * Writes depth and nothing else. Three works out the program for each mesh
 * from the object as well as the material, so one material serves a
 * skinned hand mesh and a controller's rigid parts alike. Both sides, as
 * the controller models draw: a part whose back face shows is in the
 * world's picture, so it has to be in the depth too.
 *
 * No fog and no tone mapping, though neither would change what it writes.
 * Three gives a material a new program when the scene's fog or the
 * renderer's tone mapping changes under it, unless the material opts out
 * of each, and this one is drawn outside the scene's own draw, where a
 * renderer's `compile` never reaches it. So with either on, the first
 * frame with an overlay up after a scene turned its fog on or off, or the
 * renderer took another tone mapping, linked a program for it inside the
 * frame: tens of milliseconds on a standalone headset. The scene's fog
 * still goes into three's key for a program it does make, so a switch
 * between a controller's rigid parts and a tracked hand's skinned mesh
 * after a fog change can still link once.
 */
const depthOnly = new THREE.MeshBasicMaterial({
  colorWrite: false,
  side: THREE.DoubleSide,
  fog: false,
  toneMapped: false,
});

/** @type {THREE.WebGLRenderer | null} */
let currentRenderer = null;
/** @type {THREE.Scene | null} */
let currentScene = null;
/** @type {THREE.Camera | null} */
let currentCamera = null;

// Three passes null as the geometry group of a whole mesh, which is what
// `renderBufferDirect` takes; the typings call it a `GeometryGroup`.
const wholeMesh = /** @type {THREE.GeometryGroup} */ (/** @type {unknown} */ (null));

/**
 * @param {THREE.Object3D} object
 */
function drawShown(object) {
  if (!object.visible) {
    return;
  }
  if (object instanceof THREE.Mesh && writesDepth(object.material)) {
    const camera = /** @type {THREE.Camera} */ (currentCamera);
    object.modelViewMatrix.multiplyMatrices(camera.matrixWorldInverse, object.matrixWorld);
    object.normalMatrix.getNormalMatrix(object.modelViewMatrix);
    /** @type {THREE.WebGLRenderer} */ (currentRenderer).renderBufferDirect(
      camera,
      /** @type {THREE.Scene} */ (currentScene),
      object.geometry,
      depthOnly,
      object,
      wholeMesh,
    );
  }
  const { children } = object;
  for (let index = 0; index < children.length; index += 1) {
    drawShown(children[index]);
  }
}

/**
 * @param {THREE.Scene} scene
 * @param {THREE.Object3D} space A grip or a hand.
 */
function drawIn(scene, space) {
  if (space.parent === scene) {
    drawShown(space);
  }
}

/**
 * Whether the mesh's own draw writes depth: what drawing it again into the
 * depth buffer stands for. A mesh with several materials counts when its
 * first does.
 *
 * @param {THREE.Material | THREE.Material[]} material
 * @returns {boolean}
 */
function writesDepth(material) {
  const first = Array.isArray(material) ? material[0] : material;
  return !!first && first.visible && first.depthWrite && !first.transparent;
}

/**
 * Draw both hands, controller or tracked, into the depth buffer for
 * `camera`, those of them that hang in `scene`. Called by the overlays'
 * clear right after it clears.
 *
 * @param {THREE.WebGLRenderer} renderer
 * @param {THREE.Scene} scene
 * @param {THREE.Camera} camera An eye.
 */
export function drawInputDepth(renderer, scene, camera) {
  currentRenderer = renderer;
  currentScene = scene;
  currentCamera = camera;
  try {
    for (let index = 0; index < 2; index += 1) {
      drawIn(scene, renderer.xr.getControllerGrip(index));
      drawIn(scene, renderer.xr.getHand(index));
    }
  } finally {
    currentRenderer = null;
    currentScene = null;
    currentCamera = null;
  }
}
