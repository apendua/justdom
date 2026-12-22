import { describe, test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { Signal, UpdateChannel, withChannel } from "justdom-signal";
import { createMirror } from "../mirror.js";
import { handOverText, text } from "./text.js";
import { TextBatch, TextBatchContext } from "../paint/textBatch.js";
import { holdsStep, stepBelow, TextScaleContext } from "../textScale.js";
import { createTextPreparer, TextPrepareContext } from "../textPrepare.js";
import { createPortalScheduler } from "../portal/portalScheduler.js";
import { installLines, installRange } from "../../test/textRange.js";
import { paintBatch } from "../../test/textRuns.js";

/**
 * @import {PaintBatch} from '../paint/paintBatch.js';
 * @import {TextPreparer} from '../textPrepare.js';
 */

/**
 * The array a draw's one run samples: the sampler its instance names
 * (`writeRun`), which after a raster of another size is not always the
 * first.
 *
 * @param {THREE.InstancedMesh} draw
 * @returns {THREE.DataArrayTexture}
 */
function samplerOf(draw) {
  const slot = -1 - draw.geometry.getAttribute("aSize").getZ(0);
  return /** @type {THREE.ShaderMaterial} */ (draw.material).uniforms.uRuns.value[slot];
}

describe("text visibility", () => {
  test("a run follows its parent's visibility, which a nested element can override", () => {
    const restore = installRange();
    const outer = document.createElement("div");
    outer.style.visibility = "hidden";
    const inner = document.createElement("span");
    outer.append("hidden", inner);
    inner.append("shown");
    document.body.appendChild(outer);
    const mirror = createMirror();
    mirror.adopt(outer);

    try {
      /**
       * @param {Text} node
       */
      const project = (node) => {
        mirror.adopt(node);
        /** @type {THREE.Object3D | undefined} */
        let object;
        const subscription = text({}, node).subscribe({
          next: (value) => {
            object = value;
          },
        });
        assert.ok(object);
        const mesh = object.children[0];
        assert.ok(mesh instanceof THREE.Mesh);
        return { mesh, subscription };
      };
      mirror.adopt(inner);
      const hidden = project(/** @type {Text} */ (outer.firstChild));
      const nested = project(/** @type {Text} */ (inner.firstChild));

      // Inherited: the span says nothing, so its text is hidden with the div's.
      assert.equal(hidden.mesh.visible, false);
      assert.equal(nested.mesh.visible, false);

      inner.style.visibility = "visible";
      mirror.attributeChanged(inner);
      assert.equal(hidden.mesh.visible, false);
      assert.equal(nested.mesh.visible, true, "the span shows its own text again");

      outer.style.visibility = "";
      mirror.attributeChanged(outer);
      assert.equal(hidden.mesh.visible, true);
      assert.equal(nested.mesh.visible, true);

      hidden.subscription.unsubscribe();
      nested.subscription.unsubscribe();
    } finally {
      restore();
      outer.remove();
    }
  });
});

describe("text opacity", () => {
  test("a run is faded by the opacity of every element it is in, and follows it", () => {
    const restore = installRange();
    const outer = document.createElement("div");
    outer.style.opacity = "0.5";
    const inner = document.createElement("span");
    inner.style.opacity = "0.5";
    inner.style.color = "rgb(0, 0, 0)";
    outer.append(inner);
    inner.append("faded");
    document.body.appendChild(outer);
    const mirror = createMirror();
    mirror.adopt(outer);
    mirror.adopt(inner);
    const node = /** @type {Text} */ (inner.firstChild);
    mirror.adopt(node);

    try {
      /** @type {THREE.Object3D | undefined} */
      let object;
      const subscription = text({}, node).subscribe({
        next: (value) => {
          object = value;
        },
      });
      assert.ok(object);
      const mesh = /** @type {THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>} */ (
        object.children[0]
      );
      assert.equal(mesh.material.opacity, 0.25, "both elements fade it, as on a page");

      outer.style.opacity = "";
      mirror.attributeChanged(outer);
      assert.equal(mesh.material.opacity, 0.5, "and the outer one stops fading it");

      subscription.unsubscribe();
    } finally {
      restore();
      outer.remove();
    }
  });

  test("a run with its colours baked in is faded all the same", () => {
    // A shadow turns the mask off: the run's colours are in its texture,
    // and the material carries the fade alone.
    const restore = installRange();
    const outer = document.createElement("div");
    outer.style.opacity = "0.5";
    const inner = document.createElement("span");
    inner.style.opacity = "0.5";
    inner.style.textShadow = "1px 1px 0 rgb(255, 0, 0)";
    outer.append(inner);
    inner.append("shadowed");
    document.body.appendChild(outer);
    const mirror = createMirror();
    mirror.adopt(outer);
    mirror.adopt(inner);
    const node = /** @type {Text} */ (inner.firstChild);
    mirror.adopt(node);

    try {
      /** @type {THREE.Object3D | undefined} */
      let object;
      const subscription = text({}, node).subscribe({
        next: (value) => {
          object = value;
        },
      });
      assert.ok(object);
      const mesh = /** @type {THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>} */ (
        object.children[0]
      );
      assert.equal(mesh.material.alphaMap, null, "baked, not masked");
      assert.equal(mesh.material.opacity, 0.25);
      subscription.unsubscribe();
    } finally {
      restore();
      outer.remove();
    }
  });
});

/**
 * A panel's text scale, moved by hand: it shows `step`, and holds what a
 * panel does, the shown step and the one below it.
 */
function handScale() {
  const published = Signal.of(1);
  let shown = 1;
  /** @type {number | null} */
  let preparing = null;
  return {
    read: () => published.get(),
    holds: (/** @type {number} */ step) => holdsStep(shown, step, preparing),
    /** @param {number} step */
    show(step) {
      shown = step;
      preparing = null;
      published.set(step);
    },
    /** @param {number | null} step */
    prepare(step) {
      preparing = step;
    },
  };
}

/**
 * One text node, projected with `scale` on its context, and what it is
 * drawn with.
 *
 * @param {ReturnType<typeof handScale>} scale
 * @param {{
 *   withBatch?: (container: THREE.Object3D) => PaintBatch,
 *   channel?: UpdateChannel,
 *   withPreparer?: (batch: TextBatch | null) => TextPreparer,
 *   textShadow?: string,
 * }} [options] The panel's one batch, whose text batch it joins, the
 *   channel its effects run in, as a portal's do, the pump that prepares
 *   it, and a shadow, which bakes the run's colours in.
 */
function steppedRun(scale, { withBatch, channel, withPreparer, textShadow = "" } = {}) {
  const restore = installRange();
  const element = document.createElement("span");
  element.style.textShadow = textShadow;
  element.append("label");
  document.body.appendChild(element);
  const mirror = createMirror();
  mirror.adopt(element);
  const node = /** @type {Text} */ (element.firstChild);
  mirror.adopt(node);
  const container = new THREE.Group();
  const draws = withBatch?.(container) ?? null;
  const batch = draws?.runs ?? null;
  /** @type {WeakKey} */
  let ctx = TextScaleContext.set({}, scale);
  if (batch) {
    ctx = TextBatchContext.set(ctx, batch);
  }
  const preparer = withPreparer?.(batch) ?? null;
  if (preparer) {
    ctx = TextPrepareContext.set(ctx, preparer);
  }
  /** @type {THREE.Object3D | undefined} */
  let object;
  const project = () =>
    text(ctx, node).subscribe({
      next: (value) => {
        object = value;
      },
    });
  const subscription = channel ? withChannel(channel, project) : project();
  assert.ok(object);
  container.add(object);
  const mesh = /** @type {THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>} */ (
    object.children[0]
  );
  /** @type {Set<THREE.Texture>} */
  const disposed = new Set();
  /** The texture the run draws, watched for its disposal. */
  const shown = () => {
    const texture = /** @type {THREE.Texture} */ (mesh.material.alphaMap);
    texture.addEventListener("dispose", () => {
      disposed.add(texture);
    });
    return texture;
  };
  return {
    node,
    mirror,
    mesh,
    draws,
    batch,
    preparer,
    container,
    shown,
    disposed,
    done: () => {
      subscription.unsubscribe();
      restore();
      element.remove();
    },
  };
}

describe("a run handed a new node", () => {
  /**
   * Put a new text node saying `words` where the run's node is, as
   * `textContent` does, and hand it to the run.
   *
   * @param {ReturnType<typeof steppedRun>} run
   * @param {Text} node The node the run draws now.
   * @param {string} words
   * @returns {Text}
   */
  function swap(run, node, words) {
    const next = document.createTextNode(words);
    node.replaceWith(next);
    run.mirror.adopt(next);
    const object = /** @type {THREE.Object3D} */ (run.mesh.parent);
    assert.equal(handOverText(object, next), true);
    return next;
  }

  test("draws what the new node says", () => {
    const run = steppedRun(handScale());
    try {
      const before = run.shown();
      const width = before.image.width;
      swap(run, run.node, "another label");
      const after = run.shown();
      assert.notEqual(after, before);
      assert.ok(after.image.width > width, "a longer line drawn");
    } finally {
      run.done();
    }
  });

  test("draws nothing again for a node that says the same", () => {
    // A dashboard writes the same number again as often as a new one.
    const run = steppedRun(handScale());
    try {
      const before = run.shown();
      swap(run, run.node, "label");
      assert.equal(run.shown(), before);
      assert.equal(run.disposed.size, 0);
    } finally {
      run.done();
    }
  });
});

describe("text steps", () => {
  test("a run shows again the raster it kept for the step below, without drawing it", () => {
    const scale = handScale();
    const run = steppedRun(scale);
    try {
      const coarse = run.shown();
      scale.show(Math.SQRT2);
      const fine = run.shown();
      assert.notEqual(fine, coarse);
      assert.equal(run.disposed.size, 0, "1 is the step below 1.41");

      scale.show(1);
      assert.equal(run.shown(), coarse);
      assert.deepEqual([...run.disposed], [fine], "a step above the shown one is not held");
    } finally {
      run.done();
    }
  });

  test("a raster at a step the panel lets go of is disposed", () => {
    const scale = handScale();
    const run = steppedRun(scale);
    try {
      const one = run.shown();
      scale.show(Math.SQRT2);
      const root = run.shown();
      scale.show(2);
      assert.deepEqual([...run.disposed], [one], "1 is two steps under 2");
      scale.show(stepBelow(4) ?? 0);
      assert.deepEqual([...run.disposed], [one, root]);
    } finally {
      run.done();
    }
  });

  test("a change of what the run says drops every raster it held", () => {
    const scale = handScale();
    const run = steppedRun(scale);
    try {
      const coarse = run.shown();
      scale.show(Math.SQRT2);
      const fine = run.shown();

      run.node.data = "another label";
      run.mirror.characterDataChanged(run.node);
      const redrawn = run.shown();
      assert.notEqual(redrawn, fine);
      assert.deepEqual(new Set(run.disposed), new Set([coarse, fine]));

      scale.show(1);
      const again = run.shown();
      assert.notEqual(again, coarse, "the held step is drawn again, from what it says now");
    } finally {
      run.done();
    }
  });

  test("under an atomic channel, a raster let go of is disposed at the commit, not before", () => {
    const scale = handScale();
    const channel = new UpdateChannel({ name: "panel", order: 1, manual: true, atomic: true });
    const run = steppedRun(scale, { channel });
    try {
      const coarse = run.shown();
      scale.show(Math.SQRT2);
      channel.flush();
      const fine = run.shown();

      run.node.data = "another label";
      run.mirror.characterDataChanged(run.node);
      channel.warm();
      assert.equal(run.mesh.material.alphaMap, fine, "the commit has not happened");
      assert.equal(run.disposed.size, 0, "so nothing it may still draw has gone");

      channel.flush();
      assert.notEqual(run.shown(), fine);
      assert.deepEqual(new Set(run.disposed), new Set([coarse, fine]));
    } finally {
      run.done();
    }
  });

  test("a run taken down disposes every raster it kept", () => {
    const scale = handScale();
    const run = steppedRun(scale);
    const coarse = run.shown();
    scale.show(Math.SQRT2);
    const fine = run.shown();
    run.done();
    assert.deepEqual(new Set(run.disposed), new Set([coarse, fine]));
  });

  test("a raster let go of gives back its layer in the batch", () => {
    const scale = handScale();
    /** @type {THREE.Object3D | null} */
    let panel = null;
    const run = steppedRun(scale, {
      withBatch: (container) => {
        panel = container;
        return paintBatch(container);
      },
    });
    /** The array texture the run's draw samples. */
    const array = () => {
      const draw = /** @type {THREE.InstancedMesh | undefined} */ (
        /** @type {THREE.Object3D} */ (panel).children.find(
          (c) => /** @type {THREE.InstancedMesh} */ (c).isInstancedMesh && c.visible,
        )
      );
      assert.ok(draw);
      return samplerOf(draw);
    };
    try {
      const draws = /** @type {PaintBatch} */ (run.draws);
      draws.flush();
      const first = array();
      let released = false;
      first.addEventListener("dispose", () => {
        released = true;
      });
      scale.show(Math.SQRT2);
      draws.flush();
      assert.equal(released, false, "the raster at 1 is held, and so is its layer");
      scale.show(2);
      draws.flush();
      assert.equal(released, true, "no run holds a raster at 1 any more");
    } finally {
      run.done();
    }
  });
});

/**
 * A run on a panel that prepares steps ahead: a batch, a prepare pump paced
 * by a scheduler whose frames the test runs by hand with all the time in the
 * world, and every array the pump sent up.
 *
 * @param {ReturnType<typeof handScale>} scale
 * @param {{
 *   budget?: number,
 *   now?: () => number,
 *   textShadow?: string,
 * }} [options] The frame's budget, and the clock the pump reads its deadline
 *   on, all the time in the world by default; and the run's shadow.
 */
function preparedRun(scale, { budget = Infinity, now = () => 0, textShadow } = {}) {
  /** @type {(() => void) | null} */
  let tick = null;
  const scheduler = createPortalScheduler({
    budget,
    now: () => 0,
    requestFrames: (callback) => {
      tick = callback;
      return () => {
        tick = null;
      };
    },
  });
  /** @type {THREE.Texture[]} */
  const uploaded = [];
  const run = steppedRun(scale, {
    textShadow,
    withBatch: (container) => paintBatch(container),
    withPreparer: (batch) =>
      createTextPreparer({
        scheduler,
        batch: /** @type {TextBatch} */ (batch),
        holds: scale.holds,
        upload: (texture) => {
          uploaded.push(texture);
        },
        now,
      }),
  });
  const draws = /** @type {PaintBatch} */ (run.draws);
  const preparer = /** @type {TextPreparer} */ (run.preparer);
  draws.flush();
  /** The panel's step `step` is prepared, and a frame runs the pump. */
  const prepare = (/** @type {number | null} */ step) => {
    scale.prepare(step);
    preparer.retarget(step);
    /** @type {(() => void) | null} */ (tick)?.();
  };
  /** The array texture the run's visible draw samples. */
  const array = () => {
    const draw = /** @type {THREE.InstancedMesh | undefined} */ (
      run.container.children.find(
        (c) =>
          /** @type {THREE.InstancedMesh} */ (c).isInstancedMesh &&
          /** @type {THREE.InstancedMesh} */ (c).count > 0,
      )
    );
    assert.ok(draw);
    return samplerOf(draw);
  };
  return { run, draws, preparer, prepare, uploaded, array, running: () => tick !== null };
}

/**
 * Count the canvases made while `fn` runs, which is one per raster drawn.
 *
 * @param {() => void} fn
 * @returns {number}
 */
function canvasesMade(fn) {
  const real = document.createElement;
  let made = 0;
  // Counting one tag, restored below.
  document.createElement = (/** @type {string} */ tag, /** @type {unknown} */ options) => {
    if (tag === "canvas") {
      made += 1;
    }
    return real.call(document, tag, /** @type {ElementCreationOptions} */ (options));
  };
  try {
    fn();
  } finally {
    document.createElement = real;
  }
  return made;
}

describe("prepared text steps", () => {
  test("a step prepared ahead is shown at the crossing without drawing, copying or uploading", () => {
    const scale = handScale();
    const p = preparedRun(scale);
    try {
      p.prepare(Math.SQRT2);
      assert.equal(p.uploaded.length, 1, "the prepared step's array went up ahead");
      const [ahead] = p.uploaded;
      let rebuilt = false;
      ahead.addEventListener("dispose", () => {
        rebuilt = true;
      });

      const drawn = canvasesMade(() => {
        scale.show(Math.SQRT2);
        p.preparer.retarget(null);
        p.draws.flush();
      });
      assert.equal(drawn, 0, "the run was drawn at 1.41 already");
      assert.equal(p.array(), ahead, "and drawn from the array that went up");
      assert.equal(rebuilt, false);
      assert.equal(p.uploaded.length, 1);
    } finally {
      p.run.done();
    }
  });

  test("a crossing before the pump sent the arrays up draws from an array built for it", () => {
    const scale = handScale();
    // The pump's clock passes the deadline after the first run it prepares,
    // so it never reaches its upload.
    let time = 0;
    const p = preparedRun(scale, { budget: 1, now: () => time++ });
    try {
      p.prepare(Math.SQRT2);
      assert.equal(p.uploaded.length, 0, "the pump stopped before its upload");

      scale.show(Math.SQRT2);
      p.preparer.retarget(null);
      p.draws.flush();
      const array = p.array();
      assert.ok(array, "the run is drawn from an array, not from nothing");
      assert.equal(
        array.image.width,
        /** @type {THREE.Texture} */ (p.run.mesh.material.alphaMap).image.width,
      );
    } finally {
      p.run.done();
    }
  });

  test("a run with its colours baked in is sent up by the pump itself", () => {
    const scale = handScale();
    const p = preparedRun(scale, { textShadow: "1px 1px 0 rgb(255, 0, 0)" });
    try {
      assert.equal(p.run.mesh.material.alphaMap, null, "baked, so the batch declines it");
      p.prepare(Math.SQRT2);
      assert.equal(p.uploaded.length, 1);
      scale.show(Math.SQRT2);
      assert.equal(p.run.mesh.material.map, p.uploaded[0], "the texture shown is the one sent up");
    } finally {
      p.run.done();
    }
  });

  test("letting the step go stops the pump asking for frames", () => {
    const scale = handScale();
    let time = 0;
    const p = preparedRun(scale, { budget: 1, now: () => time++ });
    try {
      p.prepare(Math.SQRT2);
      assert.equal(p.running(), true, "stopped before its upload, so still waiting");
      p.preparer.retarget(null);
      assert.equal(p.running(), false);
    } finally {
      p.run.done();
    }
  });

  test("a step let go of before the crossing frees what was made for it", () => {
    const scale = handScale();
    const p = preparedRun(scale);
    try {
      const shown = p.run.shown();
      p.prepare(Math.SQRT2);
      const [ahead] = p.uploaded;
      let freed = false;
      ahead.addEventListener("dispose", () => {
        freed = true;
      });

      p.prepare(null);
      p.draws.flush();
      assert.equal(freed, true, "no run holds a layer at 1.41 any more");
      assert.equal(p.run.disposed.has(shown), false, "and the shown raster stays");
      const drawn = canvasesMade(() => {
        scale.show(Math.SQRT2);
      });
      assert.equal(drawn, 1, "so crossing draws it again");
    } finally {
      p.run.done();
    }
  });

  test("a run whose content changes is prepared again from what it says now", () => {
    const scale = handScale();
    const p = preparedRun(scale);
    try {
      p.prepare(Math.SQRT2);
      assert.equal(p.uploaded.length, 1);

      p.run.node.data = "another label";
      p.run.mirror.characterDataChanged(p.run.node);
      p.prepare(Math.SQRT2);
      assert.equal(p.uploaded.length, 2, "queued again, drawn again and sent up again");

      const drawn = canvasesMade(() => {
        scale.show(Math.SQRT2);
      });
      assert.equal(drawn, 0);
    } finally {
      p.run.done();
    }
  });

  test("a step is ready once the pump has drawn and sent up everything for it", () => {
    const scale = handScale();
    // The pump's clock passes the deadline after the first run it prepares,
    // so its upload waits for a second frame.
    let time = 0;
    const p = preparedRun(scale, { budget: 1, now: () => time++ });
    try {
      assert.equal(p.preparer.ready(Math.SQRT2), false, "nothing is being prepared");
      p.prepare(Math.SQRT2);
      assert.equal(p.uploaded.length, 0);
      assert.equal(p.preparer.ready(Math.SQRT2), false, "drawn, and not sent up yet");

      time = 0;
      p.prepare(Math.SQRT2);
      assert.equal(p.uploaded.length, 1);
      assert.equal(p.preparer.ready(Math.SQRT2), true);
      assert.equal(p.preparer.ready(2), false, "another step is not");
      assert.equal(p.running(), false, "and the pump asks for no more frames");
    } finally {
      p.run.done();
    }
  });

  test("a step stops being ready when a run changes, until the pump has been round", () => {
    const scale = handScale();
    const p = preparedRun(scale);
    try {
      p.prepare(Math.SQRT2);
      assert.equal(p.preparer.ready(Math.SQRT2), true);

      p.run.node.data = "another label";
      p.run.mirror.characterDataChanged(p.run.node);
      assert.equal(p.preparer.ready(Math.SQRT2), false);
      p.prepare(Math.SQRT2);
      assert.equal(p.preparer.ready(Math.SQRT2), true);

      p.prepare(null);
      assert.equal(p.preparer.ready(Math.SQRT2), false, "let go of");
    } finally {
      p.run.done();
    }
  });

  test("a step with no run to draw is ready after one frame of the pump", () => {
    /** @type {(() => void) | null} */
    let tick = null;
    const scheduler = createPortalScheduler({
      budget: Infinity,
      now: () => 0,
      requestFrames: (callback) => {
        tick = callback;
        return () => {
          tick = null;
        };
      },
    });
    const preparer = createTextPreparer({
      scheduler,
      batch: new TextBatch(/** @type {PaintBatch} */ ({})),
      holds: () => false,
      upload: () => {},
      now: () => 0,
    });
    preparer.retarget(2);
    assert.equal(preparer.ready(2), false);
    /** @type {(() => void) | null} */ (tick)?.();
    assert.equal(preparer.ready(2), true);
    // Another step is not ready because the last one was.
    preparer.retarget(2 ** 1.5);
    assert.equal(preparer.ready(2 ** 1.5), false);
    preparer.dispose();
  });

  test("the pump keeps its draws and uploads in the scene's account while it is kept", () => {
    // A clock that only the work moves: a run that draws for 3 ms and is
    // staged, one that draws for 2 ms and hands back a texture that takes
    // 6 ms to send up, one that draws for 1 ms and hands back one that
    // takes 1 ms, and 4 ms of building the staged arrays. The longest of
    // each kind is neither the last of its kind nor the sum.
    let time = 0;
    /** @type {(() => void) | null} */
    let tick = null;
    const scheduler = createPortalScheduler({
      budget: Infinity,
      now: () => time,
      requestFrames: (callback) => {
        tick = callback;
        return () => {
          tick = null;
        };
      },
    });
    const large = new THREE.Texture();
    const small = new THREE.Texture();
    const work = {
      measuring: true,
      measure: () => () => {},
      drawMs: 0,
      uploadMs: 0,
      longestDrawMs: 0,
      longestUploadMs: 0,
    };
    const preparer = createTextPreparer({
      scheduler,
      batch: /** @type {TextBatch} */ (
        /** @type {unknown} */ ({
          commitStaged: () => {
            time += 4;
            return false;
          },
        })
      ),
      holds: () => false,
      upload: (texture) => {
        time += texture === large ? 6 : 1;
      },
      work,
      now: () => time,
    });
    const first = {
      prepare: () => {
        time += 3;
        return null;
      },
      release: () => {},
    };
    preparer.register(first);
    preparer.register({
      prepare: () => {
        time += 2;
        return large;
      },
      release: () => {},
    });
    preparer.register({
      prepare: () => {
        time += 1;
        return small;
      },
      release: () => {},
    });
    preparer.retarget(2);
    /** @type {(() => void) | null} */ (tick)?.();

    const { drawMs, uploadMs, longestDrawMs, longestUploadMs } = work;
    assert.deepEqual(
      { drawMs, uploadMs, longestDrawMs, longestUploadMs },
      { drawMs: 6, uploadMs: 11, longestDrawMs: 3, longestUploadMs: 6 },
      "the sums of the pieces, and the longest of each kind",
    );

    // Goes red with the pump adding to an account nobody keeps.
    work.measuring = false;
    work.drawMs = 0;
    preparer.requeue(first);
    /** @type {(() => void) | null} */ (tick)?.();
    assert.equal(work.drawMs, 0, "nothing added once let go");
    preparer.dispose();
  });
});

/**
 * A `pre` of `lines`, projected, and the runs it is drawn by.
 *
 * @param {string[]} lines
 * @param {string} [textShadow]
 */
function linesOfText(lines, textShadow = "") {
  const restore = installLines();
  const element = document.createElement("pre");
  element.style.whiteSpace = "pre";
  element.style.textShadow = textShadow;
  element.append(lines.join("\n"));
  document.body.appendChild(element);
  const mirror = createMirror();
  mirror.adopt(element);
  const node = /** @type {Text} */ (element.firstChild);
  mirror.adopt(node);
  /** @type {THREE.Object3D | undefined} */
  let object;
  const subscription = text({}, node).subscribe({
    next: (value) => {
      object = value;
    },
  });
  assert.ok(object);
  const parent = object;
  /** The runs, top to bottom. */
  const runs = () =>
    /** @type {THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[]} */ (
      parent.children.filter((child) => child instanceof THREE.Mesh)
    ).sort((a, b) => a.position.y - b.position.y);
  return {
    runs,
    /** The texture each run draws, top to bottom. */
    textures: () => runs().map((run) => run.material.alphaMap ?? run.material.map),
    /** @param {string[]} next */
    retype(next) {
      node.data = next.join("\n");
      mirror.characterDataChanged(node);
    },
    done: () => {
      subscription.unsubscribe();
      restore();
      element.remove();
    },
  };
}

/**
 * The clip a run is drawn with, in the run's own frame: what `applyClip`
 * hands the shader, read by compiling a stand-in for one.
 *
 * @param {THREE.Mesh} run
 * @returns {number[]}
 */
function clipOf(run) {
  const shader = /** @type {any} */ ({
    uniforms: {},
    vertexShader: "void main() {\n#include <begin_vertex>\n}",
    fragmentShader: "void main() {\n}",
  });
  /** @type {THREE.Material} */ (run.material).onBeforeCompile(shader, /** @type {any} */ (null));
  return shader.uniforms.clipBox.value.toArray();
}

describe("a text node in bands", () => {
  const FOUR = ["aaaaaaaaaa", "bbbbbbbbbb", "cccccccccc", "dddddddddd"];

  test("lines that cover more than a band are a run each, placed under the node", () => {
    // Goes red with the node drawn as one run: one mesh, 80 px tall.
    const pre = linesOfText(FOUR);
    try {
      assert.deepEqual(
        pre.runs().map((run) => run.position.y),
        [0, 20, 40, 60],
      );
      for (const texture of pre.textures()) {
        const { width, height } = /** @type {HTMLCanvasElement} */ (
          /** @type {THREE.Texture} */ (texture).image
        );
        assert.ok(height < width / 20, `a band of one line, ${width} by ${height}`);
      }
      assert.equal(new Set(pre.textures()).size, 4, "each its own raster");
    } finally {
      pre.done();
    }
  });

  test("a short label is one run at the node's origin, as it was", () => {
    const pre = linesOfText(["label"]);
    try {
      assert.deepEqual(
        pre.runs().map((run) => run.position.y),
        [0],
      );
    } finally {
      pre.done();
    }
  });

  test("retyping one line draws that line's band again and no other", () => {
    const pre = linesOfText(FOUR);
    try {
      const before = pre.textures();
      const meshes = pre.runs();

      pre.retype(["aaaaaaaaaa", "bbbbbbbbbb", "CCCCCCCCCC", "dddddddddd"]);

      const after = pre.textures();
      assert.deepEqual(pre.runs(), meshes, "the runs are the ones that were");
      assert.equal(after[0], before[0]);
      assert.equal(after[1], before[1]);
      assert.notEqual(after[2], before[2], "the retyped line");
      assert.equal(after[3], before[3]);
    } finally {
      pre.done();
    }
  });

  test("a node that loses lines loses their runs, and gets them back with the lines", () => {
    const pre = linesOfText(FOUR);
    try {
      const [first, second] = pre.runs();

      pre.retype(FOUR.slice(0, 2));
      assert.deepEqual(pre.runs(), [first, second], "the first two runs stay");

      pre.retype(FOUR);
      assert.equal(pre.runs().length, 4);
      assert.deepEqual(pre.runs().slice(0, 2), [first, second]);
    } finally {
      pre.done();
    }
  });

  test("a clipped node that moves up and loses lines in one change keeps its first run", async () => {
    // The node starts a line down, under an empty first line, inside a
    // parent that clips it, so each run's clip follows the node's top. One
    // retyping then moves the node up and takes two of its three lines.
    // The clip's change reaches the two runs on their way out before the
    // list of runs takes them away, and they read a band that is gone:
    // goes red, with "Cannot destructure property 'top'", when a run keeps
    // no band for that read.
    const restore = installLines();
    const element = document.createElement("pre");
    element.style.whiteSpace = "pre";
    element.style.overflow = "hidden";
    element.append(["", ...FOUR.slice(0, 3)].join("\n"));
    document.body.appendChild(element);
    const mirror = createMirror();
    mirror.adopt(element);
    const node = /** @type {Text} */ (element.firstChild);
    mirror.adopt(node);
    /** @type {THREE.Object3D | undefined} */
    let object;
    const subscription = text({}, node).subscribe({
      next: (value) => {
        object = value;
      },
    });
    try {
      assert.ok(object);
      assert.equal(object.position.y, 20);
      assert.equal(object.children.length, 3);
      const [first] = object.children;

      node.data = FOUR[0];
      mirror.characterDataChanged(node);
      // An effect that throws is reported a task later.
      await new Promise((resolve) => setImmediate(resolve));

      assert.equal(object.position.y, 0);
      assert.deepEqual(object.children, [first]);
    } finally {
      subscription.unsubscribe();
      restore();
      element.remove();
    }
  });

  test("a band of a shadowed node starts above its line by the shadow's reach", () => {
    // A blur of 5 px and an offset of 2 px upward reach 7 px above a line.
    const pre = linesOfText(FOUR, "0px -2px 5px red");
    try {
      assert.deepEqual(
        pre.runs().map((run) => run.position.y),
        [-7, 13, 33, 53],
      );
    } finally {
      pre.done();
    }
  });

  test("each band is trimmed by the node's clip, read from the band's own origin", () => {
    const pre = linesOfText(FOUR);
    try {
      const clips = pre.runs().map(clipOf);
      assert.equal(clips.length, 4);
      // Nothing clips the node here, so every band's clip is the same
      // unbounded box, moved up by where the band sits.
      for (const [index, clip] of clips.entries()) {
        assert.equal(clip[0], clips[0][0]);
        assert.equal(clip[2], clips[0][2]);
        assert.equal(clip[1], clips[0][1] - index * 20);
        assert.equal(clip[3], clips[0][3] - index * 20);
      }
    } finally {
      pre.done();
    }
  });
});

describe("a batched run's raster", () => {
  test("a run whose colours come to be baked in is sorted into its draw again", () => {
    // A shadow moves the run's raster from the alpha map to the map, which
    // is another program: only a rebuild draws it right, where a raster
    // that changed alone is written where the run is (`reshown`).
    const run = steppedRun(handScale(), { withBatch: (container) => paintBatch(container) });
    try {
      const draws = /** @type {PaintBatch} */ (run.draws);
      draws.flush();
      let rebuilds = 0;
      const rebuild = draws.rebuild.bind(draws);
      draws.rebuild = () => {
        rebuilds += 1;
        rebuild();
      };
      const element = /** @type {HTMLElement} */ (run.node.parentElement);
      element.style.textShadow = "1px 1px 0 rgb(255, 0, 0)";
      run.mirror.attributeChanged(element);
      draws.flush();
      assert.equal(run.mesh.material.alphaMap, null, "baked, not masked");
      assert.equal(rebuilds, 1);
    } finally {
      run.done();
    }
  });
});
