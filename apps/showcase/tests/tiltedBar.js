import * as THREE from "three";
import { createUpdateIndicator } from "../../../packages/three/src/elements/portal/updateIndicator.js";

/**
 * Draw the `bar` look on a panel that leans by `lean` radians, a pixel to
 * the panel's px. Served to the page by the tests' dev server.
 *
 * @param {number} lean
 * @returns {number[]} Where the middle of the bar is in each column of
 *   pixels, clear of the panel's corner and of where the fill ends.
 */
export function drawTiltedBar(lean) {
  const size = 480;
  const renderer = new THREE.WebGLRenderer({ preserveDrawingBuffer: true });
  renderer.setSize(size, size, false);
  const indicator = createUpdateIndicator(
    { look: "bar", color: "white", width: 6, radius: 16, delay: 0 },
    () => ({ style: null, marked: true, width: 400 }),
  );
  indicator.layout(400, 300, new THREE.Matrix4());
  indicator.begin(0, null, 0, 1);
  for (let now = 0; now <= 1000; now += 10) {
    indicator.tick(now);
  }
  // A panel's own frame has its y down and its corner at the origin.
  const panel = new THREE.Group();
  panel.add(indicator.object);
  panel.scale.set(1, -1, 1);
  panel.rotation.z = lean;
  panel.position.set(-200, 160, 0);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("black");
  scene.add(panel);
  const half = size / 2;
  renderer.render(scene, new THREE.OrthographicCamera(-half, half, half, -half, -10, 10));
  const gl = renderer.getContext();
  const pixels = new Uint8Array(size * size * 4);
  gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  renderer.dispose();
  /** @type {number[]} */
  const middles = [];
  for (let x = 80; x < 280; x += 1) {
    let light = 0;
    let moment = 0;
    for (let y = 0; y < size; y += 1) {
      const value = pixels[(y * size + x) * 4] ?? 0;
      light += value;
      moment += value * y;
    }
    middles.push(moment / light);
  }
  return middles;
}
