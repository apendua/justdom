import * as THREE from "three";
import { createUpdateIndicator } from "../../../packages/three/src/elements/portal/updateIndicator.js";

/**
 * @import {UpdateIndicatorOptions} from '../../../packages/three/src/elements/portal/updateIndicator.js';
 */

// Served to the page by the tests' dev server.

/** The canvas's side, a pixel to the panel's px. */
const SIZE = 480;

/**
 * Draw an indicator that has been up for a second on a panel of 400 by 300,
 * near the middle of the canvas, and read it back.
 *
 * @param {UpdateIndicatorOptions} options
 * @param {{ lean?: number, behind: string }} scene How far the panel leans,
 *   in radians, and the colour behind it.
 * @returns {(x: number, y: number) => number} How bright a pixel is, by its
 *   red, 0 to 255.
 */
function draw(options, { lean = 0, behind }) {
  const renderer = new THREE.WebGLRenderer({ preserveDrawingBuffer: true });
  renderer.setSize(SIZE, SIZE, false);
  const indicator = createUpdateIndicator({ radius: 16, delay: 0, ...options }, () => ({
    style: null,
    marked: true,
    width: 400,
  }));
  indicator.layout(400, 300, new THREE.Matrix4());
  indicator.begin(0, 0, 1);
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
  scene.background = new THREE.Color(behind);
  scene.add(panel);
  const half = SIZE / 2;
  renderer.render(scene, new THREE.OrthographicCamera(-half, half, half, -half, -10, 10));
  const gl = renderer.getContext();
  const pixels = new Uint8Array(SIZE * SIZE * 4);
  gl.readPixels(0, 0, SIZE, SIZE, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  renderer.dispose();
  return (x, y) => pixels[(y * SIZE + x) * 4] ?? 0;
}

/**
 * Draw the `bar` look on a panel that leans by `lean` radians.
 *
 * @param {number} lean
 * @returns {number[]} Where the middle of the bar is in each column of
 *   pixels, clear of the panel's corner and of where the fill ends.
 */
export function drawTiltedBar(lean) {
  const at = draw({ look: "bar", color: "white", width: 6 }, { lean, behind: "black" });
  /** @type {number[]} */
  const middles = [];
  for (let x = 80; x < 280; x += 1) {
    let light = 0;
    let moment = 0;
    for (let y = 0; y < SIZE; y += 1) {
      const value = at(x, y);
      light += value;
      moment += value * y;
    }
    middles.push(moment / light);
  }
  return middles;
}

/**
 * Dim a panel of one colour.
 *
 * @param {string} behind
 * @returns {{ dimmed: number, clear: number }} How bright the middle of the
 *   panel is, and the colour beside it.
 */
export function drawDimmed(behind) {
  const at = draw({ dimAfter: 0 }, { behind });
  return { dimmed: at(SIZE / 2, SIZE / 2), clear: at(1, 1) };
}
