import { describe, test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { stubGlRenderer } from "../test/stubGl.js";
import { panel } from "../test/textRuns.js";
import { createDepthQuad } from "./blocker.js";
import { applyClip, applyReveal } from "./clip.js";
import {
  bendCopy,
  bendMaterial,
  bendMesh,
  createStrip,
  Curve,
  CURVE_COLUMNS,
  stripGeometry,
  writeStrip,
} from "./curve.js";
import { createLitRectMaterial, createRectMaterial } from "./paint/sdfRect.js";
import { createUpdateIndicator } from "./portal/updateIndicator.js";
import { createMarkMaterial } from "./textHelpers.js";

/**
 * @param {number} width
 * @param {number} radius
 */
function curveOver(width, radius) {
  const container = new THREE.Group();
  const curve = new Curve(container, radius);
  curve.resize(width);
  return { container, curve };
}

/**
 * @param {THREE.Vector3} actual
 * @param {number[]} expected
 */
function assertAt(actual, expected) {
  const apart = actual.distanceTo(new THREE.Vector3().fromArray(expected));
  assert.ok(apart < 1e-9, `${actual.toArray()} against ${expected}`);
}

/**
 * The shader text of every material a panel draws with, as three compiles
 * it.
 *
 * @param {Curve | null} curve
 * @returns {Record<string, string>}
 */
function shadersOf(curve) {
  const { container, draws } = panel(1);
  draws.flush();
  const clip = { value: new THREE.Vector4() };
  const clipped = createMarkMaterial();
  applyClip(clipped, clip);
  const revealed = createMarkMaterial();
  applyReveal(revealed, clip, { value: new THREE.Vector4() });
  const surface = () => ({ style: null, marked: true, width: 1 });
  /** @type {THREE.InstancedMesh | undefined} */
  let batch;
  container.traverse((object) => {
    batch ??= object instanceof THREE.InstancedMesh ? object : undefined;
  });
  assert.ok(batch);
  /** @type {Record<string, THREE.Material>} */
  const materials = {
    batch: /** @type {THREE.Material} */ (batch.material),
    box: createRectMaterial(),
    lit: createLitRectMaterial(),
    indicator: createUpdateIndicator({}, surface).object.material,
    depth: createDepthQuad().material,
    clipped,
    revealed,
  };
  /** @type {Record<string, string>} */
  const texts = {};
  for (const [name, material] of Object.entries(materials)) {
    if (curve) {
      bendMaterial(material, curve);
    }
    const own = material instanceof THREE.ShaderMaterial ? material : THREE.ShaderLib.basic;
    const shader = {
      uniforms: { ...own.uniforms },
      vertexShader: own.vertexShader,
      fragmentShader: own.fragmentShader,
    };
    material.onBeforeCompile(/** @type {never} */ (shader), /** @type {never} */ (null));
    const text = `${shader.vertexShader}\n${shader.fragmentShader}`;
    const defined = material.defines !== undefined && "CURVED" in material.defines;
    texts[name] = defined ? text : text.replace(/^#ifdef CURVED\n[^]*?^#endif$/gm, "");
    assert.equal("uCurve" in shader.uniforms, curve !== null, `${name}'s uniforms`);
  }
  return texts;
}

describe("the curve", () => {
  test("bends the edges towards the viewer and leaves the middle", () => {
    // Half a turn: the edges are level with the axis, one radius nearer.
    const { curve } = curveOver(100 * Math.PI, 100);
    const middle = 50 * Math.PI;
    assertAt(curve.bend(new THREE.Vector3(middle, 30, 0)), [middle, 30, 0]);
    assertAt(curve.bend(new THREE.Vector3(0, 30, 0)), [middle - 100, 30, -100]);
    assertAt(curve.bend(new THREE.Vector3(100 * Math.PI, 0, 0)), [middle + 100, 0, -100]);
    // Raised, it is nearer the axis.
    assertAt(curve.bend(new THREE.Vector3(0, 0, -40)), [middle - 60, 0, -100]);
  });

  test("unbends what it bent", () => {
    const { curve } = curveOver(1240, 789);
    for (const x of [0, 300, 620, 1240]) {
      for (const z of [0, -200, 45]) {
        const point = new THREE.Vector3(x, 12, z);
        assertAt(curve.unbend(curve.bend(point.clone())), point.toArray());
      }
    }
  });

  test("covers no more than half a turn, whatever radius was asked for", () => {
    const { curve } = curveOver(314, 10);
    assertAt(curve.bend(new THREE.Vector3(0, 0, 0)), [157 - 314 / Math.PI, 0, -314 / Math.PI]);
    // And takes the radius asked for again once the panel is narrow enough.
    curve.resize(10);
    assert.equal(curve.uniforms.uCurve.value.y, 10);
  });

  test("keeps a layer raised past the axis short of it", () => {
    const { curve } = curveOver(100, 100);
    assertAt(curve.bend(new THREE.Vector3(50, 0, -300)), [50, 0, -90]);
  });

  test("follows the container before a bent mesh draws", () => {
    const { renderer } = stubGlRenderer();
    const { container, curve } = curveOver(100, 100);
    const mesh = new THREE.Mesh(stripGeometry, createRectMaterial());
    bendMesh(mesh, mesh.material, curve);
    assert.equal(mesh.frustumCulled, false);
    const scene = new THREE.Scene();
    scene.add(container.add(mesh));
    container.position.set(3, 4, 5);
    renderer.render(scene, new THREE.PerspectiveCamera());
    assert.deepEqual(curve.uniforms.uCurveToWorld.value, container.matrixWorld);
    const { elements } = curve.uniforms.uCurveFromWorld.value;
    assert.deepEqual([...elements.slice(12, 15)], [-3, -4, -5]);
  });

  test("links a program of its own, once for every curved panel", () => {
    const { renderer, counts } = stubGlRenderer();
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    const flat = new THREE.Mesh(stripGeometry, createRectMaterial());
    scene.add(flat);
    renderer.render(scene, camera);
    assert.equal(counts.programs, 1);
    for (let panels = 0; panels < 2; panels += 1) {
      const mesh = new THREE.Mesh(stripGeometry, createRectMaterial());
      const depth = createDepthQuad(curveOver(100, 100).curve);
      bendMesh(mesh, mesh.material, curveOver(100, 100).curve);
      scene.add(mesh, depth);
      renderer.render(scene, camera);
      mesh.material.dispose();
      depth.material.dispose();
      scene.remove(mesh, depth);
    }
    assert.deepEqual([counts.programs, counts.programsFreed], [3, 0]);
  });

  test("is not held by the material that keeps a mark's program linked", () => {
    const { curve } = curveOver(100, 100);
    const mark = createMarkMaterial();
    applyClip(mark, { value: new THREE.Vector4() });
    bendMaterial(mark, curve, { strip: true });
    /** @type {THREE.Material[]} */
    const drawn = [];
    const renderer = {
      properties: {},
      getRenderTarget: () => null,
      renderBufferDirect: (/** @type {unknown[]} */ ...args) => {
        drawn.push(/** @type {THREE.Material} */ (args[3]));
      },
    };
    const args = [renderer, new THREE.Scene(), new THREE.Camera(), stripGeometry, null, null];
    mark.onBeforeRender(.../** @type {Parameters<typeof mark.onBeforeRender>} */ (args));
    const [keeper] = drawn;
    assert.ok(keeper);
    // A cut piece's copy (`copyMaterial` in `layerCut.js`) has the patch the
    // same way, and draws on the panel.
    const copy = mark.clone();
    copy.onBeforeCompile = mark.onBeforeCompile;
    bendCopy(copy, mark);
    const { vertexShader, fragmentShader } = THREE.ShaderLib.basic;
    /** @type {{ uniforms: Record<string, unknown> }[]} */
    const shaders = [mark, copy, keeper].map((material) => {
      const shader = { uniforms: {}, vertexShader, fragmentShader };
      material.onBeforeCompile(/** @type {never} */ (shader), /** @type {never} */ (null));
      return shader;
    });
    assert.equal(shaders[0]?.uniforms.uCurveToWorld, curve.uniforms.uCurveToWorld);
    assert.equal(shaders[1]?.uniforms.uCurveToWorld, curve.uniforms.uCurveToWorld);
    assert.ok(shaders[2]?.uniforms.uCurveToWorld);
    assert.notEqual(shaders[2].uniforms.uCurveToWorld, curve.uniforms.uCurveToWorld);
  });
});

describe("a copy made outside the panel", () => {
  test("compiles with the hook it took over, bent, and with a curve of its own", () => {
    const { curve } = curveOver(100, 100);
    const box = bendMaterial(new THREE.MeshBasicMaterial(), curve);
    // What a warm-up that compiles the scene's recipes ahead of time does:
    // the material cloned, and its hook and cache key taken over by hand,
    // with no `bendCopy`, which it knows nothing of.
    const copy = box.clone();
    copy.onBeforeCompile = box.onBeforeCompile;
    copy.customProgramCacheKey = box.customProgramCacheKey;
    const { vertexShader, fragmentShader } = THREE.ShaderLib.basic;
    /** @type {{ uniforms: Record<string, unknown>, vertexShader: string, fragmentShader: string }} */
    const shader = { uniforms: {}, vertexShader, fragmentShader };
    copy.onBeforeCompile(/** @type {never} */ (shader), /** @type {never} */ (null));
    assert.match(shader.vertexShader, /curveView\(/);
    assert.ok(shader.uniforms.uCurveToWorld);
    assert.notEqual(shader.uniforms.uCurveToWorld, curve.uniforms.uCurveToWorld);
    assert.equal(copy.customProgramCacheKey(), box.customProgramCacheKey());
  });
});

describe("what a flat panel compiles", () => {
  test("has nothing of the curve in it, and a curved one's has", () => {
    for (const [name, text] of Object.entries(shadersOf(null))) {
      assert.doesNotMatch(text, /uCurve|vCurve|curve[A-Z]|CURVED/, name);
    }
    for (const [name, text] of Object.entries(shadersOf(curveOver(100, 100).curve))) {
      assert.match(text, /curveBend\(/, name);
      assert.match(text, /curveInside\(\);/, name);
    }
  });
});

describe("a strip", () => {
  test("covers its rectangle in columns, and as rows when swapped", () => {
    const strip = createStrip();
    writeStrip(strip, 10, 20, 90, 60, 0, 1, 1, 0);
    const last = 2 * CURVE_COLUMNS + 1;
    /** @param {string} name @param {number} vertex */
    const at = (name, vertex) => {
      const { array, itemSize } = strip.getAttribute(name);
      return [...array.slice(vertex * itemSize, (vertex + 1) * itemSize)];
    };
    assert.equal(strip.getAttribute("position").count, last + 1);
    // The second vertex: one column along the top, or one row down the left.
    assert.deepEqual(at("position", 1), [10 + 80 / CURVE_COLUMNS, 20, 0]);
    assert.deepEqual(at("uv", 1), [1 / CURVE_COLUMNS, 1]);
    assert.deepEqual(at("curveTurnedPosition", 1), [10, 20 + 40 / CURVE_COLUMNS, 80, 40]);
    assert.deepEqual(at("curveTurnedUv", 1), [0, 1 - 1 / CURVE_COLUMNS]);
    assert.deepEqual(at("position", last), [90, 60, 0]);
    assert.deepEqual(at("curveTurnedPosition", last), [90, 60, 80, 40]);
  });
});
