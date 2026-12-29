import { describe, test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { Curve } from "../curve.js";
import { cameraFor, NO_SNAPSHOTS, snapshotsFor, takeSnapshot } from "./ghostSnapshot.js";
import { stubGlRenderer } from "../../test/stubGl.js";
import { createLitRectMaterial } from "../paint/sdfRect.js";

/**
 * An element's object as a panel places one: in px, top-left origin, y
 * down, under a container turned half a turn about x and scaled to a
 * millimetre a px, and here also turned and moved, as a panel in a room is.
 */
function frame() {
  const room = new THREE.Group();
  room.position.set(0.3, 1.4, -0.6);
  room.rotation.set(0, 0.7, 0);
  const container = new THREE.Group();
  container.rotation.set(Math.PI, 0, 0);
  container.scale.setScalar(0.001);
  const element = new THREE.Object3D();
  element.position.set(40, 120, -4);
  room.add(container);
  container.add(element);
  room.updateMatrixWorld(true);
  return element;
}

/**
 * A renderer that records what is done to it, for a test with no WebGL.
 */
function recordingRenderer() {
  const previousTarget = new THREE.WebGLRenderTarget(1, 1);
  /** @type {unknown[][]} */
  const calls = [];
  let target = previousTarget;
  let clearColor = new THREE.Color(0x123456);
  let clearAlpha = 0.5;
  const renderer = {
    isWebGLRenderer: true,
    getContext: () => ({ isContextLost: () => false }),
    xr: { enabled: true },
    getRenderTarget: () => target,
    /** @param {THREE.WebGLRenderTarget} next */
    setRenderTarget: (next) => {
      target = next;
    },
    /** @param {THREE.Color} into */
    getClearColor: (into) => into.copy(clearColor),
    getClearAlpha: () => clearAlpha,
    /**
     * @param {THREE.ColorRepresentation} color
     * @param {number} alpha
     */
    setClearColor: (color, alpha) => {
      clearColor = new THREE.Color(color);
      clearAlpha = alpha;
    },
    clear: () => calls.push(["clear", target, clearAlpha]),
    /**
     * @param {THREE.Object3D} scene
     * @param {THREE.Camera} camera
     */
    render: (scene, camera) => calls.push(["render", scene, camera, target, renderer.xr.enabled]),
    /**
     * @param {THREE.Object3D} scene
     * @param {THREE.Camera} camera
     */
    compile: (scene, camera) => {
      calls.push(["compile", scene, camera, target, renderer.xr.enabled]);
      return materialsOf(scene);
    },
    /**
     * Three's own, as of 0.185 (`WebGLRenderer.js`): `compile`, then a
     * poll every 10 ms of each material's program until all are linked. A
     * material disposed before that has no program, and the poll throws
     * from its timer, which no `catch` on the promise reaches; recorded in
     * `thrown` here rather than thrown.
     *
     * @param {THREE.Object3D} scene
     * @param {THREE.Camera} camera
     */
    compileAsync: (scene, camera) => {
      const materials = renderer.compile(scene, camera);
      return new Promise((resolve) => {
        setTimeout(() => {
          for (const material of materials) {
            if (disposed.has(material)) {
              thrown.push(new TypeError("Cannot read properties of undefined (reading 'isReady')"));
            }
          }
          resolve(scene);
        }, 10);
      });
    },
  };
  /** @type {Set<THREE.Material>} */
  const disposed = new Set();
  /** @type {Error[]} */
  const thrown = [];
  /** @param {THREE.Object3D} scene */
  const materialsOf = (scene) => {
    /** @type {Set<THREE.Material>} */
    const materials = new Set();
    scene.traverse((object) => {
      const material = /** @type {THREE.Mesh} */ (object).material;
      if (material instanceof THREE.Material) {
        materials.add(material);
        material.addEventListener("dispose", () => disposed.add(material));
      }
    });
    return materials;
  };
  return {
    renderer: /** @type {THREE.WebGLRenderer} */ (/** @type {unknown} */ (renderer)),
    thrown,
    calls,
    previousTarget,
    state: () => ({ target, clearColor: clearColor.getHex(), clearAlpha, xr: renderer.xr.enabled }),
  };
}

describe("cameraFor", () => {
  test("frames the box exactly, the way round the panel shows it", () => {
    // Three takes the scale out of a camera's view matrix, so a frustum in
    // the panel's px would be a thousand times too big here.
    const element = frame();
    const box = { x: -8, y: -10, width: 352, height: 40 };
    const camera = cameraFor(element, box);
    /**
     * @param {number} x
     * @param {number} y
     */
    const project = (x, y) =>
      element
        .localToWorld(new THREE.Vector3(x, y, 0))
        .project(camera)
        .toArray()
        .slice(0, 2)
        .map((n) => Math.round(n * 1000) / 1000);
    assert.deepEqual(project(box.x, box.y), [-1, 1], "the top left corner, top left");
    assert.deepEqual(project(box.x + box.width, box.y + box.height), [1, -1]);
  });
});

describe("takeSnapshot", () => {
  test("renders the panel once into a target, and puts the renderer back", () => {
    const { renderer, calls, previousTarget, state } = recordingRenderer();
    const panel = new THREE.Group();
    const target = takeSnapshot(renderer, panel, frame(), { x: 0, y: 0, width: 100, height: 40 });
    assert.ok(target);
    assert.equal(target.width, 200, "two texels a px");
    const render = calls.find(([name]) => name === "render");
    assert.ok(render);
    assert.equal(render[1], panel, "the panel on its own");
    assert.equal(render[3], target, "into the target");
    assert.equal(render[4], false, "with the headset's eyes off");
    assert.deepEqual(calls.find(([name]) => name === "clear")?.[2], 0, "on a transparent clear");
    assert.deepEqual(state(), {
      target: previousTarget,
      clearColor: 0x123456,
      clearAlpha: 0.5,
      xr: true,
    });
  });

  test("pictures a curved panel flat, and leaves it bent", () => {
    const element = frame();
    const panel = /** @type {THREE.Object3D} */ (element.parent);
    const curve = new Curve(panel, 500);
    curve.resize(400);
    const { renderer } = recordingRenderer();
    const { value } = curve.uniforms.uCurve;
    /** @type {number[]} */
    const radii = [];
    renderer.render = () => {
      radii.push(value.y);
      throw new Error("lost");
    };
    const box = { x: 0, y: 0, width: 100, height: 50 };
    assert.throws(() => takeSnapshot(/** @type {any} */ (renderer), panel, element, box));
    assert.deepEqual(radii, [0]);
    assert.equal(value.y, 500);
  });

  test("puts the renderer back when the render throws", () => {
    const { renderer, previousTarget, state } = recordingRenderer();
    renderer.render = () => {
      throw new Error("lost context");
    };
    assert.throws(() =>
      takeSnapshot(renderer, new THREE.Group(), frame(), { x: 0, y: 0, width: 10, height: 10 }),
    );
    assert.deepEqual(state(), {
      target: previousTarget,
      clearColor: 0x123456,
      clearAlpha: 0.5,
      xr: true,
    });
  });

  test("takes nothing of an empty box", () => {
    const { renderer, calls } = recordingRenderer();
    assert.equal(
      takeSnapshot(renderer, new THREE.Group(), frame(), { x: 0, y: 0, width: 0, height: 10 }),
      null,
    );
    assert.equal(calls.length, 0);
  });

  test("keeps a long box within the largest picture", () => {
    const { renderer } = recordingRenderer();
    const target = takeSnapshot(renderer, new THREE.Group(), frame(), {
      x: 0,
      y: 0,
      width: 2048,
      height: 64,
    });
    assert.equal(target?.width, 1024);
    assert.equal(target?.height, 32);
  });
});

describe("snapshotsFor", () => {
  test("takes no pictures without a WebGL renderer", () => {
    assert.equal(snapshotsFor(null), NO_SNAPSHOTS);
    // What a test stands in for a renderer, and a renderer of another kind.
    assert.equal(snapshotsFor({}), NO_SNAPSHOTS);
  });

  test("compiles a panel's programs as a snapshot would draw them", () => {
    const { renderer, calls, previousTarget, state } = recordingRenderer();
    const snapshots = snapshotsFor(renderer);
    const panel = new THREE.Group();
    snapshots.prepare(panel);
    const compiles = calls.filter(([name]) => name === "compile");
    assert.equal(compiles.length, 1);
    assert.equal(compiles[0][1], panel);
    assert.ok(compiles[0][3] instanceof THREE.WebGLRenderTarget, "into a target, as a snapshot");
    assert.notEqual(compiles[0][3], previousTarget);
    assert.equal(compiles[0][4], false, "with the headset's eyes off");
    assert.deepEqual(state(), {
      target: previousTarget,
      clearColor: 0x123456,
      clearAlpha: 0.5,
      xr: true,
    });
    // At every press, for what the panel has come to draw since its last.
    snapshots.prepare(panel);
    assert.equal(calls.filter(([name]) => name === "compile").length, 2);
  });

  test("draws and compiles a panel with a lit box in the scene's lights", () => {
    const { renderer, calls } = recordingRenderer();
    const scene = new THREE.Scene();
    const sun = new THREE.DirectionalLight(0xffffff, 2);
    sun.position.set(1, 2, 3);
    sun.target.position.set(0, -1, 0);
    sun.castShadow = true;
    scene.add(sun, sun.target, new THREE.AmbientLight(0x404040));
    const hidden = new THREE.PointLight();
    hidden.visible = false;
    scene.add(hidden);
    const element = frame();
    const panel = /** @type {THREE.Object3D} */ (element.parent);
    scene.add(/** @type {THREE.Object3D} */ (panel.parent));
    scene.updateMatrixWorld(true);
    /** @type {{ kind: string, castShadow: boolean, at: THREE.Vector3, aim?: THREE.Vector3 }[][]} */
    const passes = [];
    const record = () => {
      panel.updateMatrixWorld(true);
      passes.push(
        panel.children
          .filter((child) => /** @type {THREE.Light} */ (child).isLight)
          .map((child) => {
            const light = /** @type {THREE.DirectionalLight} */ (child);
            return {
              kind: light.type,
              castShadow: light.castShadow,
              at: new THREE.Vector3().setFromMatrixPosition(light.matrixWorld),
              aim:
                light.target && new THREE.Vector3().setFromMatrixPosition(light.target.matrixWorld),
            };
          }),
      );
    };
    const { render, compile } = renderer;
    renderer.render = (object, camera) => {
      record();
      render(object, camera);
    };
    renderer.compile = (object, camera) => {
      record();
      return compile(object, camera);
    };

    const box = { x: 0, y: 0, width: 10, height: 10 };
    // A panel without a lit box is drawn as before, alone.
    snapshotsFor(renderer).prepare(panel);
    takeSnapshot(renderer, panel, element, box)?.dispose();
    assert.deepEqual(passes.splice(0), [[], []]);

    element.add(new THREE.Mesh(new THREE.BufferGeometry(), createLitRectMaterial()));
    snapshotsFor(renderer).prepare(panel);
    takeSnapshot(renderer, panel, element, box)?.dispose();
    assert.equal(calls.filter(([name]) => name === "compile" || name === "render").length, 4);
    for (const pass of passes) {
      assert.deepEqual(
        pass.map(({ kind }) => kind),
        ["DirectionalLight", "AmbientLight"],
        "the lights the scene shows",
      );
      const [standIn] = pass;
      assert.equal(standIn.castShadow, false);
      assert.ok(standIn.at.distanceTo(new THREE.Vector3(1, 2, 3)) < 1e-9, "where the sun is");
      assert.ok(standIn.aim?.equals(new THREE.Vector3(0, -1, 0)), "aimed where it aims");
    }
    assert.equal(
      panel.children.filter((child) => /** @type {THREE.Light} */ (child).isLight).length,
      0,
      "and gone after",
    );
  });

  test("a material disposed while its programs link throws nothing", async () => {
    // Desk, on the Beige Box: the keyboard open, a press on the corkboard
    // prepares the panel's programs, and the keyboard closes and disposes
    // its materials before they have linked.
    const { renderer, thrown } = recordingRenderer();
    const panel = new THREE.Group();
    const key = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial());
    panel.add(key);
    snapshotsFor(renderer).prepare(panel);
    key.material.dispose();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepEqual(thrown, []);
  });

  test("takes pictures with the renderer it was given", () => {
    const { renderer, calls } = recordingRenderer();
    const panel = new THREE.Group();
    const target = snapshotsFor(renderer).take(panel, frame(), {
      x: 0,
      y: 0,
      width: 10,
      height: 10,
    });
    assert.ok(target);
    assert.equal(calls.find(([name]) => name === "render")?.[1], panel);
  });

  test("prepares nothing and takes no picture while the context is lost", () => {
    // A press with the mouse or a finger prepares from the DOM's
    // `pointerdown`, outside any frame, where WebKit's null shader would
    // reach `shaderSource` and the window's `error` event.
    const { renderer, counts, loseContext, restoreContext } = stubGlRenderer();
    const snapshots = snapshotsFor(renderer);
    const panel = new THREE.Group();
    panel.add(new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial()));
    loseContext();
    snapshots.prepare(panel);
    const box = { x: 0, y: 0, width: 10, height: 10 };
    assert.equal(snapshots.take(panel, frame(), box), null);
    assert.equal(counts.programs, 0);
    restoreContext();
    snapshots.prepare(panel);
    assert.equal(counts.programs, 1);
    assert.ok(snapshots.take(panel, frame(), box));
  });
});
