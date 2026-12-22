import { describe, test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { TEXT_ANISOTROPY } from "../textHelpers.js";
import { place } from "../place.js";
import { paintBatch, panel, run } from "../../test/textRuns.js";
import { instanceVersions } from "../../test/instanceVersions.js";
import { ARRAYS_PER_DRAW } from "./paintBatch.js";

describe("text batch teardown", () => {
  test("the runs of a size share one draw, and it holds them all", () => {
    const p = panel(4);
    p.draws.flush();
    const draws = p.container.children.filter(
      (child) => /** @type {THREE.InstancedMesh} */ (child).isInstancedMesh,
    );
    assert.equal(draws.length, 1);
    assert.equal(/** @type {THREE.InstancedMesh} */ (draws[0]).count, 4);
  });

  test("every mesh a growing draw leaves behind is told it is going", () => {
    // A draw starts with room for 16 instances and doubles from there.
    const p = panel(12);
    p.draws.flush();
    p.watch();
    assert.equal(p.meshes.size, 1);

    p.grow(12);
    p.draws.flush();
    p.watch();
    assert.equal(p.meshes.size, 2, "expected the draw to have been rebuilt bigger");

    const [outgrown, current] = [...p.meshes.keys()];
    assert.equal(p.meshes.get(outgrown), true);
    assert.equal(p.meshes.get(current), false);
    assert.equal(outgrown.parent, null);
    assert.equal(current.parent, p.container);
    assert.equal(current.count, 24);
  });

  test("a draw that grows keeps its material, and disposing the batch lets it go", () => {
    const p = panel(12);
    p.draws.flush();
    p.watch();
    const [first] = p.meshes.keys();
    const material = first.material;
    let disposed = 0;
    /** @type {THREE.Material} */ (material).addEventListener("dispose", () => {
      disposed += 1;
    });

    p.grow(12);
    p.draws.flush();
    p.watch();
    const [, grown] = p.meshes.keys();
    assert.equal(grown.material, material);
    assert.equal(disposed, 0);

    p.draws.dispose();
    assert.equal(disposed, 1);
  });

  test("a draw samples its class's new array once the class grows", () => {
    const p = panel(6);
    p.draws.flush();
    const first = boundTexture(p.container);

    // Twelve runs outgrow the class's array of 8 layers, in the one flush.
    p.grow(6);
    p.draws.flush();
    const grown = boundTexture(p.container);
    assert.notEqual(grown, first);
    assert.ok(grown.image.depth >= 12, `expected the grown array, got ${grown.image.depth} layers`);
  });

  test("disposing the batch tells three about the mesh it was still drawing with", () => {
    const p = panel(4);
    p.draws.flush();
    p.watch();

    p.draws.dispose();
    assert.deepEqual([...p.meshes.values()], [true]);
    assert.equal(
      p.container.children.filter((c) => /** @type {THREE.InstancedMesh} */ (c).isInstancedMesh)
        .length,
      0,
    );
  });

  test("the walk steps over the draw a growth made, not the one it replaced", () => {
    const p = panel(12);
    p.draws.flush();
    p.grow(12);
    p.draws.flush();

    // The set of meshes the walk skips is derived from the live draws on
    // every rebuild, so what it holds is exactly what is parented. Assert the
    // consequence: a further rebuild finds every run, none of them lost behind
    // a mesh that is no longer there.
    p.draws.flush();
    p.batch.invalidate();
    p.draws.flush();
    const draw = /** @type {THREE.InstancedMesh} */ (
      p.container.children.find((c) => /** @type {THREE.InstancedMesh} */ (c).isInstancedMesh)
    );
    assert.equal(draw.count, 24);
  });
});

describe("text batch sampling", () => {
  test("the array a draw samples is mipmapped, and sampled across the foreshortening", () => {
    const p = panel(4);
    p.draws.flush();
    const texture = boundTexture(p.container);
    assert.equal(texture.minFilter, THREE.LinearMipmapLinearFilter);
    assert.equal(texture.magFilter, THREE.LinearFilter);
    assert.equal(texture.generateMipmaps, true);
    // Without this a panel turned away from the viewer is sampled at the
    // level its compressed axis asks for, and blurred by that much along the
    // axis that is not compressed.
    assert.equal(texture.anisotropy, TEXT_ANISOTROPY);
  });
});

describe("text batch draw order", () => {
  test("a draw of runs draws on the integer, so the boxes nested inside its element composite over it", () => {
    const container = new THREE.Group();
    place(container, 0, 0, 0);
    const draws = paintBatch(container);
    const batch = draws.runs;

    const mesh = run(24, 12);
    mesh.renderOrder = 7;
    container.add(mesh);
    batch.add(mesh, { value: new THREE.Vector4(-1e6, -1e6, 1e6, 1e6) });
    draws.flush();

    const draw = /** @type {THREE.InstancedMesh} */ (
      container.children.find((c) => /** @type {THREE.InstancedMesh} */ (c).isInstancedMesh)
    );
    // The boxes of that same order draw at 7.5 — see `BOX_BUCKET_BIAS`.
    assert.equal(draw.renderOrder, 7);
  });

  test("growing a draw does not change where it draws", () => {
    const p = panel(12);
    p.draws.flush();
    const before = /** @type {THREE.InstancedMesh} */ (
      p.container.children.find((c) => /** @type {THREE.InstancedMesh} */ (c).isInstancedMesh)
    );
    assert.equal(before.renderOrder, 0);

    p.grow(12);
    p.draws.flush();
    const after = /** @type {THREE.InstancedMesh} */ (
      p.container.children.find((c) => /** @type {THREE.InstancedMesh} */ (c).isInstancedMesh)
    );
    assert.notEqual(after.id, before.id, "expected the draw to have been rebuilt");
    assert.equal(after.renderOrder, 0);
  });

  // A caption stepped over a box that holds boxes of its own draws after
  // them (`getDrawLevel`), so its run's order moves while its neighbours'
  // stay. The draw lays it after them, or the boxes behind it paint over
  // its glyphs.

  test("a run whose order moves later is laid after its neighbours", () => {
    const { container, batch, draws, meshes } = ordered(3, 7);
    meshes[0].renderOrder = 9;
    batch.invalidate();
    draws.flush();

    assert.deepEqual(laidOut(container), [1, 2, 0]);
  });

  test("a run whose order comes back is laid among its neighbours again", () => {
    const { container, batch, draws, meshes } = ordered(3, 7);
    meshes[0].renderOrder = 9;
    batch.invalidate();
    draws.flush();
    meshes[0].renderOrder = 7;
    batch.invalidate();
    draws.flush();

    assert.deepEqual(laidOut(container), [0, 1, 2]);
  });

  test("a run the batch declines draws itself at its own order", () => {
    // 256 runs fill the size class, and the 257th draws itself.
    const { container } = ordered(257, 9);
    const odd = declined(container);

    assert.equal(odd.length, 1);
    assert.equal(odd[0].renderOrder, 9);
  });
});

/**
 * A panel of `count` runs of one size, all at `order`, flushed. The `i`th
 * run sits `i` px along, which is how `laidOut` tells them apart.
 *
 * @param {number} count
 * @param {number} order
 */
function ordered(count, order) {
  const container = new THREE.Group();
  place(container, 0, 0, 0);
  const draws = paintBatch(container);
  const batch = draws.runs;
  /** @type {THREE.Mesh[]} */
  const meshes = [];
  for (let i = 0; i < count; i++) {
    const mesh = run(24, 12);
    place(mesh, i, 0, 0);
    mesh.renderOrder = order;
    container.add(mesh);
    batch.add(mesh, { value: new THREE.Vector4(-1e6, -1e6, 1e6, 1e6) });
    meshes.push(mesh);
  }
  draws.flush();
  return { container, batch, draws, meshes };
}

/**
 * The runs of the container's one draw, in the order it lays them, each
 * by its place among the runs `ordered` made.
 *
 * @param {THREE.Object3D} container
 * @returns {number[]}
 */
function laidOut(container) {
  const draws = /** @type {THREE.InstancedMesh[]} */ (container.children).filter(
    (c) => c.isInstancedMesh && c.visible && c.count > 0,
  );
  assert.equal(draws.length, 1, "one draw holds every run");
  const matrix = new THREE.Matrix4();
  const at = new THREE.Vector3();
  return Array.from({ length: draws[0].count }, (_, i) => {
    draws[0].getMatrixAt(i, matrix);
    return Math.round(at.setFromMatrixPosition(matrix).x);
  });
}

/**
 * The array texture the container's first draw samples first.
 *
 * @param {THREE.Object3D} container
 */
function boundTexture(container) {
  const draw = /** @type {THREE.InstancedMesh} */ (
    container.children.find((c) => /** @type {THREE.InstancedMesh} */ (c).isInstancedMesh)
  );
  return draw ? /** @type {THREE.ShaderMaterial} */ (draw.material).uniforms.uRuns.value[0] : null;
}

/**
 * The runs a batch has declined, which are the ones drawing themselves.
 *
 * @param {THREE.Object3D} container
 */
function declined(container) {
  return container.children.filter(
    (c) =>
      /** @type {THREE.Mesh} */ (c).isMesh &&
      !(/** @type {THREE.InstancedMesh} */ (c).isInstancedMesh) &&
      /** @type {THREE.Material} */ (/** @type {THREE.Mesh} */ (c).material).visible,
  );
}

/**
 * The runs a batch draws, which are the ones no longer drawing themselves.
 *
 * @param {THREE.Object3D} container
 */
function batched(container) {
  return container.children.filter(
    (c) =>
      /** @type {THREE.Mesh} */ (c).isMesh &&
      !(/** @type {THREE.InstancedMesh} */ (c).isInstancedMesh) &&
      !(/** @type {THREE.Material} */ (/** @type {THREE.Mesh} */ (c).material).visible),
  );
}

describe("text batch array limits", () => {
  test("runs past the layer cap draw themselves instead of failing to allocate", () => {
    // 256 is the cap; one more run of the same size than there are layers.
    const p = panel(257);
    p.draws.flush();

    const draw = /** @type {THREE.InstancedMesh} */ (
      p.container.children.find((c) => /** @type {THREE.InstancedMesh} */ (c).isInstancedMesh)
    );
    assert.equal(draw.count, 256, "expected the batch to take exactly a full array");
    assert.equal(declined(p.container).length, 1, "expected the odd run to draw itself");

    const odd = /** @type {THREE.Mesh} */ (declined(p.container)[0]);
    const camera = new THREE.PerspectiveCamera();
    assert.equal(
      odd.layers.test(camera.layers),
      true,
      "a run that draws itself is seen by the camera",
    );
    assert.equal(
      batched(p.container).some((run) => run.layers.test(camera.layers)),
      false,
      "a run the batch draws is on no layer a camera sees",
    );
  });

  test("a declined run joins the batch once a layer comes free", () => {
    const p = panel(257);
    p.draws.flush();
    const odd = /** @type {THREE.Mesh} */ (declined(p.container)[0]);

    // Any batched run leaving hands its layer back, and `remove` invalidates.
    const leaving = /** @type {THREE.Mesh} */ (batched(p.container)[0]);
    p.batch.remove(leaving);
    // A run handed back, as one that gains a reveal is, draws itself again
    // and is back where the cameras see it.
    const camera = new THREE.PerspectiveCamera();
    assert.equal(leaving.layers.test(camera.layers), true, "the run that left is seen again");
    p.container.remove(leaving);
    p.draws.flush();

    assert.equal(
      /** @type {THREE.Material} */ (odd.material).visible,
      false,
      "expected the declined run to have been taken into the batch",
    );
    assert.equal(declined(p.container).length, 0);
  });

  test("a declined run joins the batch once a run out of the walk gives its layer back", () => {
    // What a row that left an open panel does: out of the walk at the commit,
    // and only then, at its teardown, out of the batch.
    const p = panel(257);
    p.draws.flush();
    const odd = /** @type {THREE.Mesh} */ (declined(p.container)[0]);
    const leaving = /** @type {THREE.Mesh} */ (batched(p.container)[0]);
    p.container.remove(leaving);
    p.batch.invalidate();
    p.draws.flush();
    assert.equal(declined(p.container).length, 1, "still declined: the layer is still held");

    p.batch.remove(leaving);
    p.draws.flush();
    assert.equal(
      /** @type {THREE.Material} */ (odd.material).visible,
      false,
      "expected the declined run to have been taken into the batch",
    );
    assert.equal(declined(p.container).length, 0);
  });

  test("a declined run joins the batch once a drawn run lets go of a held raster", () => {
    // The drawn run lets go with no rebuild of its own, but the run that
    // waits takes the layer only in a walk.
    const p = panel(256);
    p.draws.flush();
    const moving = /** @type {THREE.Mesh} */ (batched(p.container)[0]);
    const old = shownCanvas(moving);
    moving.geometry = run(30, 14).geometry;
    show(moving, countedCanvas(30, 14));
    p.batch.invalidate();
    p.draws.flush();
    p.grow(1);
    p.draws.flush();
    assert.equal(declined(p.container).length, 1, "every layer of the size is held");
    p.batch.forget(moving, old);
    p.draws.flush();
    assert.equal(declined(p.container).length, 0);
  });

  test("the cap is per size, so another size still batches", () => {
    const p = panel(257);
    // A different exact size is a different array with its own 256.
    for (let i = 0; i < 4; i++) {
      const mesh = run(30, 14);
      p.container.add(mesh);
      p.batch.add(mesh, { value: new THREE.Vector4(-1e6, -1e6, 1e6, 1e6) });
    }
    p.draws.flush();

    // Both arrays in the one draw, which samples up to fifteen.
    const draws = /** @type {THREE.InstancedMesh[]} */ (p.container.children).filter(
      (c) => c.isInstancedMesh,
    );
    assert.equal(draws.length, 1);
    assert.equal(draws[0].count, 260);
    assert.equal(shownArrays(p.container).length, 2);
    assert.equal(declined(p.container).length, 1);
  });
});

describe("text batch storage release", () => {
  test("a size class nobody is in gives its array back", () => {
    const p = panel(6);
    p.draws.flush();

    const texture = boundTexture(p.container);
    assert.ok(texture, "expected the draw to be bound to an array");
    let disposed = false;
    texture.addEventListener("dispose", () => {
      disposed = true;
    });

    for (const child of [...p.container.children]) {
      if (
        /** @type {THREE.Mesh} */ (child).isMesh &&
        !(/** @type {THREE.InstancedMesh} */ (child).isInstancedMesh)
      ) {
        p.batch.remove(/** @type {THREE.Mesh} */ (child));
        p.container.remove(child);
      }
    }
    p.draws.flush();

    assert.equal(disposed, true, "expected the emptied class to have dropped its texture");
  });

  test("runs of that size afterwards get a fresh array, and the draw rebinds to it", () => {
    const p = panel(6);
    p.draws.flush();
    const first = boundTexture(p.container);

    for (const child of [...p.container.children]) {
      if (
        /** @type {THREE.Mesh} */ (child).isMesh &&
        !(/** @type {THREE.InstancedMesh} */ (child).isInstancedMesh)
      ) {
        p.batch.remove(/** @type {THREE.Mesh} */ (child));
        p.container.remove(child);
      }
    }
    p.draws.flush();

    p.grow(6);
    p.draws.flush();

    const second = boundTexture(p.container);
    assert.ok(second, "expected a draw again");
    assert.notEqual(second, first, "expected the draw to have rebound to the new array");
    assert.equal(second.image.depth, 8, "a fresh array starts at the minimum, not the old peak");
    const draw = /** @type {THREE.InstancedMesh} */ (
      p.container.children.find((c) => /** @type {THREE.InstancedMesh} */ (c).isInstancedMesh)
    );
    assert.equal(draw.count, 6);
    assert.equal(declined(p.container).length, 0);
  });

  test("a class still holding runs keeps its array", () => {
    const p = panel(6);
    p.draws.flush();
    const texture = boundTexture(p.container);
    let disposed = false;
    texture.addEventListener("dispose", () => {
      disposed = true;
    });

    const one = /** @type {THREE.Mesh} */ (
      p.container.children.find(
        (c) =>
          /** @type {THREE.Mesh} */ (c).isMesh &&
          !(/** @type {THREE.InstancedMesh} */ (c).isInstancedMesh),
      )
    );
    p.batch.remove(one);
    p.container.remove(one);
    p.draws.flush();

    assert.equal(disposed, false);
    assert.equal(boundTexture(p.container), texture);
  });
});

/**
 * A canvas that counts the pixel reads the batch makes of it, which is what
 * copying it into a layer costs.
 *
 * @param {number} width
 * @param {number} height
 */
function countedCanvas(width, height) {
  const canvas = {
    width,
    height,
    reads: 0,
    getContext: () => ({
      getImageData: (
        /** @type {number} */ _x,
        /** @type {number} */ _y,
        /** @type {number} */ w,
        /** @type {number} */ h,
      ) => {
        canvas.reads += 1;
        return { data: new Uint8ClampedArray(w * h * 4) };
      },
    }),
  };
  return canvas;
}

/**
 * Show `canvas` on a run, as `textRun.js` does when its panel changes step:
 * a new texture in the alpha map, and a quad of the same CSS size.
 *
 * @param {THREE.Mesh} mesh
 * @param {ReturnType<typeof countedCanvas>} canvas
 */
function show(mesh, canvas) {
  /** @type {THREE.MeshBasicMaterial} */ (mesh.material).alphaMap = new THREE.Texture(
    /** @type {HTMLCanvasElement} */ (/** @type {unknown} */ (canvas)),
  );
}

/**
 * The canvas a run shows.
 *
 * @param {THREE.Mesh} mesh
 * @returns {HTMLCanvasElement}
 */
function shownCanvas(mesh) {
  const map = /** @type {THREE.Texture} */ (
    /** @type {THREE.MeshBasicMaterial} */ (mesh.material).alphaMap
  );
  return /** @type {HTMLCanvasElement} */ (map.image);
}

/**
 * Every array texture the container's draws with instances in them
 * sample.
 *
 * @param {THREE.Object3D} container
 * @returns {THREE.DataArrayTexture[]}
 */
function shownArrays(container) {
  return /** @type {THREE.InstancedMesh[]} */ (container.children)
    .filter((c) => c.isInstancedMesh && c.count > 0)
    .flatMap((c) => /** @type {THREE.ShaderMaterial} */ (c.material).uniforms.uRuns.value)
    .filter(Boolean);
}

/**
 * Stand in for the renderer having sent every array the container's draws
 * sample, which three reports through `onUpdate` at the end of an upload.
 *
 * @param {THREE.Object3D} container
 */
function sendShown(container) {
  for (const array of shownArrays(container)) {
    array.onUpdate?.(array);
    array.clearLayerUpdates();
  }
}

/**
 * Leave free layers in a class, as runs that came and went do: an
 * array starts one layer deep and doubles, so a test of writing into the
 * array already there needs room in it first.
 *
 * @param {THREE.Object3D} container
 * @param {import("./textBatch.js").TextBatch} batch
 * @param {{ flush(): void }} draws
 * @param {number} count
 * @param {number} [width] The class's, 24 x 12 unless named.
 * @param {number} [height]
 */
function makeRoom(container, batch, draws, count, width = 24, height = 12) {
  const fillers = Array.from({ length: count }, () => run(width, height));
  for (const mesh of fillers) {
    container.add(mesh);
    batch.add(mesh, { value: new THREE.Vector4(-1e6, -1e6, 1e6, 1e6) });
    show(mesh, countedCanvas(width, height));
  }
  draws.flush();
  for (const mesh of fillers.reverse()) {
    batch.remove(mesh);
    container.remove(mesh);
  }
  draws.flush();
}

describe("text batch held steps", () => {
  test("a run gone back to a raster the batch has copies nothing and builds no array", () => {
    const container = new THREE.Group();
    place(container, 0, 0, 0);
    const draws = paintBatch(container);
    const batch = draws.runs;
    const mesh = run(24, 12);
    container.add(mesh);
    batch.add(mesh, { value: new THREE.Vector4(-1e6, -1e6, 1e6, 1e6) });

    // Step 1, then the step above it, then back: two canvases of two sizes.
    const coarse = countedCanvas(24, 12);
    const fine = countedCanvas(34, 17);
    show(mesh, coarse);
    draws.flush();
    const [coarseArray] = shownArrays(container);
    show(mesh, fine);
    batch.invalidate();
    draws.flush();
    const [fineArray] = shownArrays(container);
    assert.notEqual(fineArray, coarseArray);

    let disposed = false;
    coarseArray.addEventListener("dispose", () => {
      disposed = true;
    });
    show(mesh, coarse);
    batch.invalidate();
    draws.flush();

    assert.deepEqual(shownArrays(container), [coarseArray], "drawn from the array it was in");
    assert.equal(coarse.reads, 1, "its pixels were copied once, the first time it was shown");
    assert.equal(fine.reads, 1);
    assert.equal(disposed, false, "the array was neither disposed nor built again");
    assert.equal(/** @type {THREE.Material} */ (mesh.material).visible, false);
  });

  test("a raster the run lets go of gives its layer back, and an emptied class its array", () => {
    const container = new THREE.Group();
    place(container, 0, 0, 0);
    const draws = paintBatch(container);
    const batch = draws.runs;
    const mesh = run(24, 12);
    container.add(mesh);
    batch.add(mesh, { value: new THREE.Vector4(-1e6, -1e6, 1e6, 1e6) });

    const coarse = countedCanvas(24, 12);
    const fine = countedCanvas(34, 17);
    show(mesh, coarse);
    draws.flush();
    const [coarseArray] = shownArrays(container);
    show(mesh, fine);
    batch.invalidate();
    draws.flush();

    let disposed = false;
    coarseArray.addEventListener("dispose", () => {
      disposed = true;
    });
    draws.flush();
    assert.equal(disposed, false, "a held raster keeps its class's array");

    batch.forget(mesh, /** @type {HTMLCanvasElement} */ (/** @type {unknown} */ (coarse)));
    draws.flush();
    assert.equal(disposed, true, "nobody is in the class any more");
    assert.equal(shownArrays(container).length, 1, "and the run is still drawn at its step");
  });

  test("a run that leaves gives back the layer of every raster it had", () => {
    const container = new THREE.Group();
    place(container, 0, 0, 0);
    const draws = paintBatch(container);
    const batch = draws.runs;
    const mesh = run(24, 12);
    container.add(mesh);
    batch.add(mesh, { value: new THREE.Vector4(-1e6, -1e6, 1e6, 1e6) });

    show(mesh, countedCanvas(24, 12));
    draws.flush();
    const [coarseArray] = shownArrays(container);
    show(mesh, countedCanvas(34, 17));
    batch.invalidate();
    draws.flush();
    const [fineArray] = shownArrays(container);

    /** @type {THREE.Texture[]} */
    const disposed = [];
    for (const array of [coarseArray, fineArray]) {
      array.addEventListener("dispose", () => {
        disposed.push(array);
      });
    }
    batch.remove(mesh);
    container.remove(mesh);
    draws.flush();
    assert.equal(disposed.length, 2);
  });
});

describe("text batch prepared steps", () => {
  /**
   * A panel of one run at its shown size, flushed, with an `upload` that
   * records what it was given.
   */
  /** @param {number} [room] Free layers to leave in the run's class. */
  function prepared(room = 0) {
    const container = new THREE.Group();
    place(container, 0, 0, 0);
    const draws = paintBatch(container);
    const batch = draws.runs;
    const mesh = run(24, 12);
    container.add(mesh);
    batch.add(mesh, { value: new THREE.Vector4(-1e6, -1e6, 1e6, 1e6) });
    show(mesh, countedCanvas(24, 12));
    draws.flush();
    if (room > 0) {
      makeRoom(container, batch, draws, room);
    }
    /** @type {THREE.Texture[]} */
    const uploaded = [];
    /** @param {THREE.Texture} texture */
    const upload = (texture) => {
      uploaded.push(texture);
      texture.onUpdate?.(texture);
    };
    sendShown(container);
    return { container, batch, draws, mesh, uploaded, upload };
  }

  test("a staged raster is copied, but no rebuild builds an array for it", () => {
    const p = prepared();
    const fine = countedCanvas(34, 17);
    p.batch.stage(p.mesh, /** @type {HTMLCanvasElement} */ (/** @type {unknown} */ (fine)));
    assert.equal(fine.reads, 1);

    p.batch.invalidate();
    p.draws.flush();
    assert.equal(p.uploaded.length, 0);
    assert.equal(p.batch.commitStaged(Infinity, p.upload), false);
    assert.equal(p.uploaded.length, 1, "built and sent up when the pump asks");
    assert.equal(/** @type {THREE.DataArrayTexture} */ (p.uploaded[0]).image.width, 34);
  });

  test("showing a staged raster after its array went up copies and builds nothing", () => {
    const p = prepared();
    const fine = countedCanvas(34, 17);
    p.batch.stage(p.mesh, /** @type {HTMLCanvasElement} */ (/** @type {unknown} */ (fine)));
    p.batch.commitStaged(Infinity, p.upload);
    const [array] = p.uploaded;
    let disposed = false;
    array.addEventListener("dispose", () => {
      disposed = true;
    });

    show(p.mesh, fine);
    p.batch.invalidate();
    p.draws.flush();
    assert.deepEqual(shownArrays(p.container), [array], "drawn from the array that went up");
    assert.equal(fine.reads, 1);
    assert.equal(disposed, false);
    assert.equal(p.batch.commitStaged(Infinity, p.upload), false);
    assert.equal(p.uploaded.length, 1, "nothing more to send");
  });

  test("a class a shown run changes is built by the rebuild, staged layers and all", () => {
    const p = prepared();
    // Staged at the shown size, so the shown run's class takes it.
    p.batch.stage(
      p.mesh,
      /** @type {HTMLCanvasElement} */ (/** @type {unknown} */ (countedCanvas(24, 12))),
    );
    const other = run(24, 12);
    p.container.add(other);
    p.batch.add(other, { value: new THREE.Vector4(-1e6, -1e6, 1e6, 1e6) });
    show(other, countedCanvas(24, 12));
    p.draws.flush();

    assert.equal(p.batch.commitStaged(Infinity, p.upload), false);
    assert.equal(p.uploaded.length, 0, "the rebuild's array already carries the staged layer");
  });

  test("a draw sampling a class is rebound when the pump builds it a new array", () => {
    const p = prepared();
    const [before] = shownArrays(p.container);
    // Eight more at the shown size: nine layers outgrow the array's eight.
    for (let i = 0; i < 8; i++) {
      p.batch.stage(
        p.mesh,
        /** @type {HTMLCanvasElement} */ (/** @type {unknown} */ (countedCanvas(24, 12))),
      );
    }
    p.batch.commitStaged(Infinity, p.upload);
    const [after] = shownArrays(p.container);
    assert.notEqual(after, before);
    assert.equal(after, p.uploaded[0], "the draw samples the array that replaced the old one");
  });

  test("a staged layer goes up alone, into the array the draw already samples", () => {
    const p = prepared(1);
    const [before] = shownArrays(p.container);
    let disposed = false;
    before.addEventListener("dispose", () => {
      disposed = true;
    });
    p.batch.stage(
      p.mesh,
      /** @type {HTMLCanvasElement} */ (/** @type {unknown} */ (countedCanvas(24, 12))),
    );
    p.batch.commitStaged(Infinity, p.upload);
    assert.deepEqual(p.uploaded, [before], "the array there is the one sent up");
    assert.deepEqual([...before.layerUpdates], [1], "and only the layer written");
    assert.deepEqual(shownArrays(p.container), [before]);
    assert.equal(disposed, false);
  });

  test("the pump counts a class by the layers it would send, not its whole array", () => {
    const p = prepared(1);
    const layerBytes = 24 * 12;
    const other = run(34, 17);
    p.container.add(other);
    p.batch.add(other, { value: new THREE.Vector4(-1e6, -1e6, 1e6, 1e6) });
    show(other, countedCanvas(34, 17));
    p.draws.flush();
    makeRoom(p.container, p.batch, p.draws, 1, 34, 17);
    sendShown(p.container);
    // One layer into each of two classes whose arrays are already up.
    for (const [mesh, width, height] of /** @type {const} */ ([
      [p.mesh, 24, 12],
      [other, 34, 17],
    ])) {
      p.batch.stage(
        mesh,
        /** @type {HTMLCanvasElement} */ (/** @type {unknown} */ (countedCanvas(width, height))),
      );
    }
    assert.equal(
      p.batch.commitStaged(layerBytes + 34 * 17, p.upload),
      false,
      "both layers fit the bytes, though either array would not",
    );
    assert.equal(p.uploaded.length, 2);
  });

  test("a staged raster shown before the pump built its class is built by the rebuild", () => {
    const p = prepared();
    const fine = countedCanvas(34, 17);
    p.batch.stage(p.mesh, /** @type {HTMLCanvasElement} */ (/** @type {unknown} */ (fine)));

    // The panel crossed before the pump's `commitStaged`.
    show(p.mesh, fine);
    p.batch.invalidate();
    p.draws.flush();
    const [array] = shownArrays(p.container);
    assert.ok(array, "the draw samples an array, not nothing");
    assert.equal(array.image.width, 34);
    assert.equal(fine.reads, 1, "built from the copy the stage made");
    assert.equal(p.batch.commitStaged(Infinity, p.upload), false);
    assert.equal(p.uploaded.length, 0, "and nothing is left for the pump");
  });

  test("a staged layer let go of leaves its class nothing to send up", () => {
    const p = prepared();
    // At the shown size, so the class keeps a shown run after the release.
    const fine = /** @type {HTMLCanvasElement} */ (/** @type {unknown} */ (countedCanvas(24, 12)));
    p.batch.stage(p.mesh, fine);
    p.batch.forget(p.mesh, fine);
    p.draws.flush();

    assert.equal(p.batch.commitStaged(Infinity, p.upload), false);
    assert.equal(p.uploaded.length, 0);
  });

  test("the pump sends up a class at a time once past its bytes", () => {
    const p = prepared();
    for (const [width, height] of [
      [34, 17],
      [48, 24],
    ]) {
      p.batch.stage(
        p.mesh,
        /** @type {HTMLCanvasElement} */ (/** @type {unknown} */ (countedCanvas(width, height))),
      );
    }
    assert.equal(p.batch.commitStaged(1, p.upload), true, "one more class to go");
    assert.equal(p.uploaded.length, 1);
    assert.equal(p.batch.commitStaged(1, p.upload), false);
    assert.equal(p.uploaded.length, 2);
  });
});

describe("text batch upload budget", () => {
  test("a class that would take the frame past its bytes waits for the next call", () => {
    const container = new THREE.Group();
    place(container, 0, 0, 0);
    const draws = paintBatch(container);
    const batch = draws.runs;
    const mesh = run(24, 12);
    container.add(mesh);
    batch.add(mesh, { value: new THREE.Vector4(-1e6, -1e6, 1e6, 1e6) });
    show(mesh, countedCanvas(24, 12));
    draws.flush();
    // Two classes of one layer each: 34 * 17 and 48 * 24 bytes.
    for (const [width, height] of [
      [34, 17],
      [48, 24],
    ]) {
      batch.stage(
        mesh,
        /** @type {HTMLCanvasElement} */ (/** @type {unknown} */ (countedCanvas(width, height))),
      );
    }
    let uploads = 0;
    const upload = () => {
      uploads += 1;
    };
    const first = 34 * 17;
    assert.equal(batch.commitStaged(first + 1, upload), true);
    assert.equal(uploads, 1, "the second class would have gone past the bytes");
  });
});

describe("text batch instance uploads", () => {
  test("a rebuild that changed nothing marks no buffer for upload", () => {
    const { container, batch, draws } = panel(3);
    draws.flush();
    const before = instanceVersions(container);
    assert.ok(Object.keys(before).length > 0, "expected a draw");

    batch.invalidate();
    draws.flush();

    assert.deepEqual(instanceVersions(container), before);
  });

  test("a run that shows a new raster marks its layers and nothing else", () => {
    // A clock counting tenths: one run of a panel shows a new raster of the
    // same size, so its instance is drawn from another layer and from
    // nowhere else. Of the draw's buffers only the one carrying the layer,
    // `aGradientGeometry`, changes.
    const { container, batch, draws } = panel(3);
    draws.flush();
    const before = instanceVersions(container);

    const ticking = /** @type {THREE.Mesh} */ (
      container.children.find(
        (child) => !(/** @type {THREE.InstancedMesh} */ (child).isInstancedMesh),
      )
    );
    show(ticking, countedCanvas(24, 12));
    batch.invalidate();
    draws.flush();

    const after = instanceVersions(container);
    const changed = Object.keys(after).filter((key) => after[key] !== before[key]);
    assert.equal(changed.length, 1, `expected the layers alone, got ${changed.join(", ")}`);
    assert.match(changed[0], /:aGradientGeometry$/);
  });
});

describe("text batch layer uploads", () => {
  test("a shown run's new raster goes into the array already there, by its layer", () => {
    const container = new THREE.Group();
    place(container, 0, 0, 0);
    const draws = paintBatch(container);
    const batch = draws.runs;
    const meshes = [run(24, 12), run(24, 12)];
    for (const mesh of meshes) {
      container.add(mesh);
      batch.add(mesh, { value: new THREE.Vector4(-1e6, -1e6, 1e6, 1e6) });
      show(mesh, countedCanvas(24, 12));
    }
    draws.flush();
    makeRoom(container, batch, draws, 2);
    sendShown(container);
    const [before] = shownArrays(container);
    const version = before.version;

    show(meshes[1], countedCanvas(24, 12));
    batch.invalidate();
    draws.flush();
    assert.deepEqual(shownArrays(container), [before], "the same array, not a new one");
    assert.equal(before.layerUpdates.size, 1, "one layer to send");
    assert.ok(before.version > version, "marked for upload");
  });

  test("a class that outgrows its array gets a new one, sent whole", () => {
    const container = new THREE.Group();
    place(container, 0, 0, 0);
    const draws = paintBatch(container);
    const batch = draws.runs;
    /** @param {number} count */
    const add = (count) => {
      for (let i = 0; i < count; i++) {
        const mesh = run(24, 12);
        container.add(mesh);
        batch.add(mesh, { value: new THREE.Vector4(-1e6, -1e6, 1e6, 1e6) });
        show(mesh, countedCanvas(24, 12));
      }
    };
    add(8);
    draws.flush();
    const [before] = shownArrays(container);

    add(1);
    batch.invalidate();
    draws.flush();
    const [after] = shownArrays(container);
    assert.notEqual(after, before);
    assert.equal(after.image.depth, 16);
    assert.equal(after.layerUpdates.size, 0, "a new array goes up whole");
  });

  test("an array not sent up yet is sent whole, carrying every build since", () => {
    const container = new THREE.Group();
    place(container, 0, 0, 0);
    const draws = paintBatch(container);
    const batch = draws.runs;
    const meshes = [run(24, 12), run(24, 12)];
    for (const mesh of meshes) {
      container.add(mesh);
      batch.add(mesh, { value: new THREE.Vector4(-1e6, -1e6, 1e6, 1e6) });
      show(mesh, countedCanvas(24, 12));
    }
    draws.flush();
    makeRoom(container, batch, draws, 4);
    const [array] = shownArrays(container);

    // A second build before any render: a panel the renderer is not
    // drawing, or two rebuilds in a frame.
    show(meshes[1], countedCanvas(24, 12));
    batch.invalidate();
    draws.flush();
    assert.deepEqual(shownArrays(container), [array]);
    assert.equal(array.layerUpdates.size, 0, "no layers named: the first upload is whole");

    sendShown(container);
    show(meshes[0], countedCanvas(24, 12));
    batch.invalidate();
    draws.flush();
    assert.equal(array.layerUpdates.size, 1, "once sent, a change names its layer");
  });

  test("the pump sends a class built but not sent up yet whole", () => {
    const container = new THREE.Group();
    place(container, 0, 0, 0);
    const draws = paintBatch(container);
    const batch = draws.runs;
    const mesh = run(24, 12);
    container.add(mesh);
    batch.add(mesh, { value: new THREE.Vector4(-1e6, -1e6, 1e6, 1e6) });
    show(mesh, countedCanvas(24, 12));
    draws.flush();
    makeRoom(container, batch, draws, 1);
    const [array] = shownArrays(container);
    batch.stage(
      mesh,
      /** @type {HTMLCanvasElement} */ (/** @type {unknown} */ (countedCanvas(24, 12))),
    );

    /** @type {THREE.Texture[]} */
    const uploaded = [];
    // The whole array of two layers, a byte a texel.
    const layerBytes = 24 * 12 * 2;
    assert.equal(
      batch.commitStaged(layerBytes, (texture) => {
        uploaded.push(texture);
      }),
      false,
    );
    assert.deepEqual(uploaded, [array]);
    assert.equal(array.layerUpdates.size, 0, "the whole array, not the staged layer alone");
  });
});

describe("text batch array storage", () => {
  test("an array holds a byte a texel, the mask's green, and starts one layer deep", () => {
    const container = new THREE.Group();
    place(container, 0, 0, 0);
    const draws = paintBatch(container);
    const batch = draws.runs;
    const mesh = run(5, 3);
    container.add(mesh);
    batch.add(mesh, { value: new THREE.Vector4(-1e6, -1e6, 1e6, 1e6) });
    const canvas = countedCanvas(5, 3);
    // Each texel's channels apart, so the one copied shows.
    canvas.getContext = () => ({
      getImageData: (
        /** @type {number} */ _x,
        /** @type {number} */ _y,
        /** @type {number} */ w,
        /** @type {number} */ h,
      ) => ({
        data: Uint8ClampedArray.from({ length: w * h * 4 }, (_, i) => (i % 4) * 10 + (i >> 2)),
      }),
    });
    show(mesh, canvas);
    draws.flush();
    const [array] = shownArrays(container);
    assert.equal(array.format, THREE.RedFormat);
    assert.equal(array.image.depth, 1, "room for the one run");
    assert.equal(array.unpackAlignment, 1, "rows of 5 bytes go up unpadded");
    assert.deepEqual(
      [.../** @type {Uint8Array} */ (array.image.data)],
      Array.from({ length: 15 }, (_, texel) => 10 + texel),
      "the green of each texel",
    );
  });
});

describe("text batch re-raster patches", () => {
  /**
   * Count the rebuilds of `draws` from now on.
   *
   * @param {import("./paintBatch.js").PaintBatch} draws
   */
  function countRebuilds(draws) {
    const counted = { rebuilds: 0 };
    const rebuild = draws.rebuild.bind(draws);
    draws.rebuild = () => {
      counted.rebuilds += 1;
      rebuild();
    };
    return counted;
  }

  /** @param {THREE.Object3D} container */
  function runsOf(container) {
    return /** @type {THREE.Mesh[]} */ (
      container.children.filter(
        (child) => !(/** @type {THREE.InstancedMesh} */ (child).isInstancedMesh),
      )
    );
  }

  /**
   * Give `mesh` a quad of another size, as `textRun.js` does when its
   * raster's size changes.
   *
   * @param {THREE.Mesh} mesh
   * @param {number} width
   * @param {number} height
   */
  function resize(mesh, width, height) {
    mesh.geometry = run(width, height).geometry;
  }

  test("a raster of the same size is written where the run is, with no rebuild", () => {
    // A clock counting tenths, once more, with the batch told what changed.
    const { container, batch, draws } = panel(3);
    draws.flush();
    makeRoom(container, batch, draws, 2);
    const counted = countRebuilds(draws);
    const before = instanceVersions(container);
    const [ticking] = runsOf(container);
    show(ticking, countedCanvas(24, 12));
    batch.reshown(ticking);
    draws.flush();
    assert.equal(counted.rebuilds, 0);
    const after = instanceVersions(container);
    const changed = Object.keys(after).filter((key) => after[key] !== before[key]);
    assert.deepEqual(
      changed.map((key) => key.replace(/^.*:/, "")),
      ["aGradientGeometry"],
    );
  });

  test("a raster of a new size takes a free sampler of its draw, and a rebuild once none is left", () => {
    const { container, batch, draws } = panel(1);
    draws.flush();
    const counted = countRebuilds(draws);
    const [growing] = runsOf(container);
    // The draw samples the first class; each new width adds one, the old
    // ones kept by the rasters the run still holds.
    for (let width = 25; width < 24 + ARRAYS_PER_DRAW; width++) {
      resize(growing, width, 12);
      show(growing, countedCanvas(width, 12));
      batch.reshown(growing);
      draws.flush();
    }
    assert.equal(counted.rebuilds, 0, "every sampler taken without a rebuild");
    resize(growing, 24 + ARRAYS_PER_DRAW, 12);
    show(growing, countedCanvas(24 + ARRAYS_PER_DRAW, 12));
    batch.reshown(growing);
    draws.flush();
    assert.equal(counted.rebuilds, 1, "and the sixteenth class rebuilds");
  });

  test("a run the last walk did not draw is drawn by a rebuild", () => {
    const { container, batch, draws } = panel(1);
    const counted = countRebuilds(draws);
    const [fresh] = runsOf(container);
    show(fresh, countedCanvas(24, 12));
    batch.reshown(fresh);
    draws.flush();
    assert.equal(counted.rebuilds, 1);
  });

  test("a run that lets go of each old width reuses its draw's sampler", () => {
    // A label changing width over and over: each width's class is emptied
    // by the next, and its sampler taken by the one after.
    const { container, batch, draws } = panel(1);
    draws.flush();
    const counted = countRebuilds(draws);
    const [growing] = runsOf(container);
    for (let width = 25; width < 26 + ARRAYS_PER_DRAW; width++) {
      const old = shownCanvas(growing);
      resize(growing, width, 12);
      show(growing, countedCanvas(width, 12));
      batch.reshown(growing);
      batch.forget(growing, old);
      draws.flush();
    }
    assert.equal(counted.rebuilds, 0, "past ARRAYS_PER_DRAW widths with no rebuild");
    assert.equal(shownArrays(container).length, 1, "the draw samples the one class left");
  });

  test("another draw that samples a class the patch grew samples the new array", () => {
    const container = new THREE.Group();
    place(container, 0, 0, 0);
    const draws = paintBatch(container);
    const batch = draws.runs;
    const clip = () => ({ value: new THREE.Vector4(-1e6, -1e6, 1e6, 1e6) });
    const a = run(24, 12);
    a.renderOrder = 0;
    // Draws itself between the two runs, so each run gets a draw of its own.
    const own = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial());
    own.renderOrder = 1;
    const b = run(24, 12);
    b.renderOrder = 2;
    container.add(a, own, b);
    show(a, countedCanvas(24, 12));
    show(b, countedCanvas(24, 12));
    batch.add(a, clip());
    batch.add(b, clip());
    draws.flush();
    const sampled = () =>
      /** @type {THREE.InstancedMesh[]} */ (container.children)
        .filter((c) => c.isInstancedMesh)
        .map((c) => /** @type {THREE.ShaderMaterial} */ (c.material).uniforms.uRuns.value[0]);
    const before = sampled();
    assert.equal(before.length, 2);
    assert.equal(before[0], before[1]);
    // A third raster of the size, with the two shown still held: the class
    // grows from two layers, which makes it a new array and disposes the old.
    const counted = countRebuilds(draws);
    show(a, countedCanvas(24, 12));
    batch.reshown(a);
    draws.flush();
    assert.equal(counted.rebuilds, 0);
    const after = sampled();
    assert.notEqual(after[0], before[0], "the class grew");
    assert.equal(after[1], after[0], "the other draw samples the array the class has now");
  });

  test("a class a drawn run left empty is let go of and no draw samples it", () => {
    const { container, batch, draws } = panel(1);
    draws.flush();
    const [growing] = runsOf(container);
    const old = shownCanvas(growing);
    const [oldArray] = shownArrays(container);
    resize(growing, 30, 12);
    show(growing, countedCanvas(30, 12));
    batch.reshown(growing);
    draws.flush();
    assert.equal(shownArrays(container).length, 2, "the held raster keeps its class sampled");
    let disposed = false;
    oldArray.addEventListener("dispose", () => {
      disposed = true;
    });
    const counted = countRebuilds(draws);
    batch.forget(growing, old);
    draws.flush();
    assert.equal(counted.rebuilds, 0);
    assert.equal(disposed, true);
    assert.equal(shownArrays(container).includes(oldArray), false, "and no draw holds it");
  });

  test("a label that grows in a patch grows its band's ink", () => {
    const { container, batch, draws } = panel(1);
    draws.keepInk(true);
    draws.flush();
    const before = /** @type {THREE.Box3} */ (draws.ink.inkOf(0)).clone();
    draws.ink.marks.length = 0;
    const counted = countRebuilds(draws);
    const [growing] = runsOf(container);
    resize(growing, 240, 12);
    show(growing, countedCanvas(240, 12));
    batch.reshown(growing);
    draws.flush();
    assert.equal(counted.rebuilds, 0);
    const after = /** @type {THREE.Box3} */ (draws.ink.inkOf(0));
    assert.ok(after.max.x > before.max.x, "the ink reaches the wider label");
    assert.deepEqual(draws.ink.marks, [0], "and the band is marked");
  });

  test("a run's hit rectangle follows a raster of another width", () => {
    const { container, batch, draws } = panel(1);
    draws.flush();
    const [growing] = runsOf(container);
    const cast = (/** @type {number} */ x) => {
      container.updateMatrixWorld(true);
      const raycaster = new THREE.Raycaster(
        new THREE.Vector3(x, 1, 5),
        new THREE.Vector3(0, 0, -1),
      );
      /** @type {THREE.Intersection[]} */
      const out = [];
      draws.hits.cast(raycaster, (object) => object === growing, out);
      return out.map((hit) => hit.object);
    };
    assert.deepEqual(cast(30), []);
    const counted = countRebuilds(draws);
    resize(growing, 40, 12);
    show(growing, countedCanvas(40, 12));
    batch.reshown(growing);
    draws.flush();
    assert.equal(counted.rebuilds, 0);
    assert.deepEqual(cast(30), [growing]);
  });
});
