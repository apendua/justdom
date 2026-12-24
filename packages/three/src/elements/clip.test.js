import { describe, test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  applyClip,
  applyReveal,
  clipRadiiUniform,
  clipRaycast,
  IDENTITY_CLIP_MATRIX,
  SQUARE_CLIP_CORNERS,
  UNMOVED_VERTICES,
  writeClip,
} from "./clip.js";

/**
 * @param {number} left
 * @param {number} top
 * @param {number} right
 * @param {number} bottom
 * @param {number} [radius] The same radius on all four corners.
 * @returns {import('justdom-mirror').ClipBox}
 */
function box(left, top, right, bottom, radius = 0) {
  return {
    left,
    top,
    right,
    bottom,
    topLeft: radius,
    topRight: radius,
    bottomRight: radius,
    bottomLeft: radius,
  };
}

describe("clipRaycast", () => {
  /**
   * A 100x40 quad in the portal's coordinates: origin top left, y down, which
   * is how everything below a portal is laid out.
   */
  function setup() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array([0, 0, 0, 100, 0, 0, 0, 40, 0, 100, 40, 0]), 3),
    );
    geometry.setIndex([0, 1, 2, 2, 1, 3]);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    mesh.updateMatrixWorld(true);
    return mesh;
  }

  /**
   * @param {THREE.Object3D} object
   * @param {number} x
   * @param {number} y
   */
  function hitsAt(object, x, y) {
    const raycaster = new THREE.Raycaster(new THREE.Vector3(x, y, 10), new THREE.Vector3(0, 0, -1));
    return raycaster.intersectObject(object).length;
  }

  test("without a clip the whole quad is hit", () => {
    const mesh = setup();
    assert.equal(hitsAt(mesh, 20, 20), 1);
    assert.equal(hitsAt(mesh, 20, 5), 1);
  });

  test("hits outside the box are dropped, hits inside survive", () => {
    const mesh = setup();
    // The top 10px of this button have scrolled out from under its scroller.
    let clip = box(0, 10, 100, 40);
    clipRaycast(mesh, () => clip);

    assert.equal(hitsAt(mesh, 20, 20), 1, "the visible part is still clickable");
    assert.equal(hitsAt(mesh, 20, 5), 0, "the part scrolled out of view is not");

    // Scrolling on: the same mesh, a different window, no re-wrapping.
    clip = box(0, 0, 100, 8);
    assert.equal(hitsAt(mesh, 20, 20), 0);
    assert.equal(hitsAt(mesh, 20, 5), 1);
  });

  test("the box can be read in another object's coordinates", () => {
    // What an element's quad actually is: a unit square scaled to its size, so
    // its own coordinates run 0..1 and the clip has to be read one level up.
    const frame = new THREE.Object3D();
    const mesh = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
    );
    mesh.geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]), 3),
    );
    mesh.geometry.setIndex([0, 1, 2, 2, 1, 3]);
    mesh.scale.set(100, 40, 1);
    frame.add(mesh);
    frame.updateMatrixWorld(true);

    clipRaycast(mesh, () => box(0, 10, 100, 40), frame);
    assert.equal(hitsAt(frame, 20, 20), 1);
    assert.equal(hitsAt(frame, 20, 5), 0);
  });

  test("the box can be read through a matrix, as the clip patch reads it", () => {
    // An SVG shape's vertices are in its user space and the box is in the
    // root's frame, and the matrix the material carries maps one to the
    // other. Here user space is drawn at twice the size, offset by 10px.
    const mesh = setup();
    const matrix = { value: new THREE.Matrix3().set(2, 0, 10, 0, 2, 10, 0, 0, 1) };
    clipRaycast(mesh, () => box(0, 0, 100, 50), mesh, matrix);
    // (20, 15) in user space is (50, 40) in the box's frame, inside it.
    assert.equal(hitsAt(mesh, 20, 15), 1);
    // (20, 25) is (50, 60), below the box, though inside it in user space.
    assert.equal(hitsAt(mesh, 20, 25), 0);

    // Read at every cast, so a matrix written later is the one that counts.
    matrix.value.identity();
    assert.equal(hitsAt(mesh, 20, 25), 1);
  });

  test("a rounded corner drops the hits outside its arc", () => {
    // A row in a list whose corners are rounded by 20px: the drawing is
    // cut along the arc, and so is the ray.
    const mesh = setup();
    clipRaycast(mesh, () => box(0, 0, 100, 40, 20));
    assert.equal(hitsAt(mesh, 2, 2), 0, "outside the top left arc");
    assert.equal(hitsAt(mesh, 98, 38), 0, "outside the bottom right arc");
    assert.equal(hitsAt(mesh, 8, 8), 1, "inside the arc");
    assert.equal(hitsAt(mesh, 50, 1), 1, "on the straight edge between corners");
  });

  test("hits already in the list are left alone", () => {
    const mesh = setup();
    clipRaycast(mesh, () => box(0, 10, 100, 40));
    const intersects = [/** @type {any} */ ({ distance: 0, object: mesh })];
    const raycaster = new THREE.Raycaster(
      new THREE.Vector3(20, 5, 10),
      new THREE.Vector3(0, 0, -1),
    );
    mesh.raycast(raycaster, intersects);
    assert.equal(intersects.length, 1, "somebody else's hit is not this filter's business");
  });
});

describe("the clip patch", () => {
  /**
   * What three hands `onBeforeCompile`: the two chunks the patch looks for,
   * and an empty uniform table it fills in.
   *
   * @param {THREE.Material} material
   */
  function compile(material) {
    const shader = {
      uniforms: /** @type {Record<string, { value: unknown }>} */ ({}),
      vertexShader: "void main() {\n#include <begin_vertex>\n}",
      fragmentShader: "void main() {\n#include <alphatest_fragment>\n}",
    };
    material.onBeforeCompile(/** @type {never} */ (shader), /** @type {never} */ (null));
    return shader;
  }

  /**
   * Whether a vertex at (x, y) in the mesh's own coordinates lands inside
   * the clip box — the vertex shader's `clipMatrix * vec3(position.xy, 1)`
   * and the fragment shader's box test, read off the uniforms the patch
   * installed.
   *
   * @param {Record<string, { value: unknown }>} uniforms
   * @param {number} x
   * @param {number} y
   */
  function inside(uniforms, x, y) {
    const matrix = /** @type {THREE.Matrix3} */ (uniforms.clipMatrix.value);
    const box = /** @type {THREE.Vector4} */ (uniforms.clipBox.value);
    const at = new THREE.Vector3(x, y, 1).applyMatrix3(matrix);
    return at.x >= box.x && at.y >= box.y && at.x <= box.z && at.y <= box.w;
  }

  test("the position is moved by its origin and taken through a matrix before it meets the box", () => {
    const material = new THREE.MeshBasicMaterial();
    applyClip(material, { value: new THREE.Vector4(0, 0, 10, 10) });
    const shader = compile(material);
    assert.match(shader.vertexShader, /uniform mat3 clipMatrix;/);
    assert.match(shader.vertexShader, /uniform vec2 clipOrigin;/);
    assert.match(
      shader.vertexShader,
      /vClipPosition = \(clipMatrix \* vec3\(position\.xy \+ clipOrigin, 1\.0\)\)\.xy;/,
    );
    assert.equal(shader.uniforms.clipOrigin, UNMOVED_VERTICES, "left out, the shared origin");
    assert.match(shader.fragmentShader, /uniform vec4 clipBox;/);
    assert.equal(material.customProgramCacheKey(), "freedom-clip-matrix");
  });

  test("left out, the matrix is the shared identity, and nothing moves", () => {
    const material = new THREE.MeshBasicMaterial();
    applyClip(material, { value: new THREE.Vector4(0, 0, 10, 10) });
    const { uniforms } = compile(material);
    assert.equal(uniforms.clipMatrix, IDENTITY_CLIP_MATRIX);
    assert.ok(IDENTITY_CLIP_MATRIX.value.equals(new THREE.Matrix3()));
    assert.equal(inside(uniforms, 5, 5), true);
    assert.equal(inside(uniforms, 15, 5), false);
  });

  test("a matrix of the caller's moves the clip edge through the mesh", () => {
    // A mesh drawn at twice its size, 20px in: its own x = 5 is the box's
    // x = 30, so a box ending at 25 cuts the mesh at its own x = 2.5.
    const matrix = { value: new THREE.Matrix3() };
    const box = { value: new THREE.Vector4(0, 0, 25, 100) };
    const material = new THREE.MeshBasicMaterial();
    applyClip(material, box, matrix);
    const { uniforms } = compile(material);
    assert.equal(uniforms.clipMatrix, matrix, "the caller's uniform, not a copy");
    assert.equal(inside(uniforms, 5, 0), true, "at the identity, 5 is well inside");

    matrix.value.set(2, 0, 20, 0, 2, 0, 0, 0, 1);
    assert.equal(inside(uniforms, 2, 0), true);
    assert.equal(inside(uniforms, 3, 0), false, "past the edge once the matrix moves it");

    // A rotation: a quarter turn takes the mesh's x axis onto the box's y.
    matrix.value.set(0, -1, 0, 1, 0, 0, 0, 0, 1);
    assert.equal(inside(uniforms, 50, 0), true, "(50, 0) lands at (0, 50)");
    assert.equal(inside(uniforms, 0, 50), false, "(0, 50) lands at (-50, 0)");
  });

  test("the corners are the caller's radii, written with the box", () => {
    const material = new THREE.MeshBasicMaterial();
    const box = { value: new THREE.Vector4() };
    const radii = clipRadiiUniform();
    applyClip(material, box, IDENTITY_CLIP_MATRIX, radii);
    const shader = compile(material);
    assert.equal(shader.uniforms.clipRadii, radii, "the caller's uniform, not a copy");
    assert.match(shader.fragmentShader, /uniform vec4 clipRadii;/);
    writeClip(box, radii, {
      left: 0,
      top: 0,
      right: 100,
      bottom: 50,
      topLeft: 1,
      topRight: 2,
      bottomRight: 3,
      bottomLeft: 4,
    });
    assert.deepEqual(box.value.toArray(), [0, 0, 100, 50]);
    assert.deepEqual(radii.value.toArray(), [1, 2, 3, 4]);
  });

  test("an empty box keeps its negative half, so it draws nothing", () => {
    // A box turned inside out by two clips that miss each other has a
    // negative half. Clamped to zero, the box would shrink to its centre
    // and leave a point there drawn, outside both boxes.
    const material = new THREE.MeshBasicMaterial();
    applyClip(material, { value: new THREE.Vector4(10, 0, 0, 10) });
    const { fragmentShader } = compile(material);
    assert.match(fragmentShader, /vec2 clipHalf = 0\.5 \* \(clipBox\.zw - clipBox\.xy\);/);
  });

  test("left out, the corners are the shared square ones", () => {
    const material = new THREE.MeshBasicMaterial();
    applyClip(material, { value: new THREE.Vector4(0, 0, 10, 10) });
    const { uniforms } = compile(material);
    assert.equal(uniforms.clipRadii, SQUARE_CLIP_CORNERS);
    assert.deepEqual(SQUARE_CLIP_CORNERS.value.toArray(), [0, 0, 0, 0]);
  });

  test("the reveal patch is the clip patch at the identity, plus its cut", () => {
    const material = new THREE.MeshBasicMaterial();
    const clip = { value: new THREE.Vector4(0, 0, 10, 10) };
    applyReveal(material, clip, { value: new THREE.Vector4() });
    const shader = compile(material);
    assert.equal(shader.uniforms.clipMatrix, IDENTITY_CLIP_MATRIX);
    assert.equal(shader.uniforms.clipBox, clip);
    assert.ok(shader.uniforms.revealCut);
    assert.equal(material.customProgramCacheKey(), "freedom-clip-matrix-reveal");
  });
});
