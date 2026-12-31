import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import * as THREE from "three";
import { Derived } from "justdom-signal";
import { $, children, RendererContext } from "justdom-three";
import { setupJsdom } from "@apendua/jsdom-env";
import { Backdrop, clientRect, inputModels, sessionCanvas, whilePresenting } from "./scene.js";
import { backdropColor } from "./session.js";

/**
 * As much of a renderer as the session helpers read: a canvas, and an `xr`
 * that says which session it has and announces one starting and ending.
 */
function fakeRenderer() {
  /** @type {object | null} */
  let session = null;
  /** @type {THREE.EventDispatcher<{ sessionstart: {}; sessionend: {} }>} */
  const events = new THREE.EventDispatcher();
  const xr = Object.assign(events, { getSession: () => session });
  Object.defineProperty(xr, "isPresenting", { get: () => session !== null });
  return {
    renderer: /** @type {THREE.WebGLRenderer} */ (
      /** @type {unknown} */ ({ domElement: document.createElement("canvas"), xr })
    ),
    start: () => {
      session = {};
      xr.dispatchEvent({ type: "sessionstart" });
    },
    end: () => {
      session = null;
      xr.dispatchEvent({ type: "sessionend" });
    },
  };
}

describe("sessionCanvas", () => {
  beforeEach(() => {
    setupJsdom();
  });

  it("puts the canvas over the page, and shows it only while a session runs", () => {
    const { renderer, start, end } = fakeRenderer();
    const canvas = renderer.domElement;
    sessionCanvas(renderer);
    assert.equal(canvas.parentElement, document.body);
    assert.equal(canvas.style.position, "fixed");
    assert.equal(canvas.style.zIndex, "1");
    assert.equal(canvas.style.display, "none");

    start();
    assert.equal(canvas.style.display, "block");
    end();
    assert.equal(canvas.style.display, "none");
  });

  it("stands where the page says, and shows at once in a session already running", () => {
    const { renderer, start } = fakeRenderer();
    start();
    sessionCanvas(renderer, { zIndex: 60 });
    assert.equal(renderer.domElement.style.zIndex, "60");
    assert.equal(renderer.domElement.style.display, "block");
  });

  it("takes the canvas out and stops listening when it is undone", () => {
    const { renderer, start } = fakeRenderer();
    const canvas = renderer.domElement;
    const undo = sessionCanvas(renderer);
    undo();
    assert.equal(canvas.parentElement, null);
    start();
    assert.equal(canvas.style.display, "none");
  });
});

describe("whilePresenting", () => {
  it("mounts what it renders for each session, and takes it down as the session ends", () => {
    const { renderer, start, end } = fakeRenderer();
    const ctx = RendererContext.set({}, renderer);
    const parent = new THREE.Group();
    let rendered = 0;
    /** @type {(() => void) | undefined} */
    let remove;
    const subscription = whilePresenting(ctx, () => {
      rendered += 1;
      return $(new THREE.Object3D());
    }).subscribe((component) => {
      remove = component.addTo(parent);
    });
    assert.equal(parent.children.length, 0);
    assert.equal(rendered, 0);

    start();
    assert.equal(parent.children.length, 1);
    const first = parent.children[0];
    end();
    assert.equal(parent.children.length, 0);

    start();
    assert.equal(rendered, 2);
    assert.notEqual(parent.children[0], first, "a new object for the new session");

    remove?.();
    subscription.unsubscribe();
    assert.equal(parent.children.length, 0);
  });
});

describe("Backdrop", () => {
  /**
   * @typedef {object} FakeOptions
   * @property {boolean} [pageScissor] The page's scissor test on its canvas.
   * @property {THREE.Vector4} [pageBox] The page's scissor box, in CSS px.
   * @property {number} [pixelRatio]
   * @property {THREE.WebGLRenderTarget | null} [target] The target bound.
   * @property {THREE.PerspectiveCamera[]} [eyes] The session's eyes, as
   *   three's `xr.getCamera().cameras` lists them.
   */

  /**
   * A renderer with the target it has bound and its render count, both
   * changed by the test as three would change them.
   *
   * @typedef {THREE.WebGLRenderer & { bound: THREE.WebGLRenderTarget | null }} FakeRenderer
   */

  /**
   * The backdrop's mesh, mounted under a group, and a renderer that records
   * the GL state its `onBeforeRender` sets.
   *
   * @param {FakeOptions} [options]
   */
  function mountWithRenderer({
    pageScissor = false,
    pageBox = new THREE.Vector4(0, 0, 100, 100),
    pixelRatio = 1,
    target = null,
    eyes = [],
  } = {}) {
    const group = new THREE.Group();
    const mounted = $(group, [children(Backdrop("#0b0f17"))]).subscribe({});
    const mesh = /** @type {THREE.Mesh} */ (group.children[0]);
    /** @type {unknown[][]} */
    const calls = [];
    const record =
      (/** @type {string} */ name) =>
      (/** @type {unknown[]} */ ...args) =>
        calls.push([name, ...args]);
    const renderer = /** @type {FakeRenderer} */ (
      /** @type {unknown} */ ({
        bound: target,
        info: { render: { frame: 1 } },
        xr: { getCamera: () => ({ cameras: eyes }) },
        outputColorSpace: THREE.SRGBColorSpace,
        /** @this {{ bound: THREE.WebGLRenderTarget | null }} */
        getRenderTarget() {
          return this.bound;
        },
        getScissorTest: () => pageScissor,
        getScissor: (/** @type {THREE.Vector4} */ v) => v.copy(pageBox),
        getPixelRatio: () => pixelRatio,
        getClearAlpha: () => 0,
        setClearAlpha: record("setClearAlpha"),
        getContext: () => ({ COLOR_BUFFER_BIT: 0x4000, clear: record("clear") }),
        state: {
          buffers: { color: { setMask: record("setMask"), setClear: record("setClear") } },
          setScissorTest: record("setScissorTest"),
          scissor: (/** @type {THREE.Vector4} */ v) => calls.push(["scissor", v.toArray()]),
        },
      })
    );
    return { mesh, renderer, calls, mounted };
  }

  /**
   * Call the mesh's `onBeforeRender` as three does for `camera`.
   *
   * @param {THREE.Mesh} mesh
   * @param {THREE.WebGLRenderer} renderer
   * @param {THREE.Camera} camera
   */
  const beforeRender = (mesh, renderer, camera) =>
    mesh.onBeforeRender(
      renderer,
      new THREE.Scene(),
      camera,
      mesh.geometry,
      /** @type {THREE.Material} */ (mesh.material),
      new THREE.Group(),
    );

  /** @param {number} x @param {number} width */
  const eye = (x, width) =>
    Object.assign(new THREE.PerspectiveCamera(), {
      viewport: new THREE.Vector4(x, 0, width, 1920),
    });

  /** The calls made, but for the clear colour's values. @param {unknown[][]} calls */
  const steps = (calls) => calls.filter(([name]) => name !== "setClear");

  /** The clear colour set, as bytes. @param {unknown[][]} calls */
  const clearBytes = (calls) =>
    /** @type {number[]} */ (calls.find(([name]) => name === "setClear"))
      .slice(1, 5)
      .map((v) => Math.round(/** @type {number} */ (v) * 255));

  it("tells the page its colour while it is mounted", () => {
    const mounted = $(new THREE.Group(), [children(Backdrop("#39414f"))]).subscribe({});
    assert.equal(backdropColor.peek(), "rgb(57,65,79)");
    mounted.unsubscribe();
    assert.equal(backdropColor.peek(), null);
  });

  it("tells the page the colour of one still up as another of the same colour goes", () => {
    const mount = () => $(new THREE.Group(), [children(Backdrop("#39414f"))]).subscribe({});
    const first = mount();
    const second = mount();
    first.unsubscribe();
    assert.equal(backdropColor.peek(), "rgb(57,65,79)");
    second.unsubscribe();
    assert.equal(backdropColor.peek(), null);

    const under = $(new THREE.Group(), [children(Backdrop("#000001"))]).subscribe({});
    mount().unsubscribe();
    assert.equal(backdropColor.peek(), "rgb(0,0,1)");
    under.unsubscribe();
  });

  it("draws nothing itself", () => {
    const { mesh, mounted } = mountWithRenderer();
    assert.equal(mesh.geometry.drawRange.count, 0);
    assert.equal(mesh.renderOrder, -1);
    mounted.unsubscribe();
  });

  it("clears an eye's view to its colour, opaque, and puts the clear colour back", () => {
    const { mesh, renderer, calls, mounted } = mountWithRenderer();
    beforeRender(mesh, renderer, eye(1832, 1832));
    // #0b0f17 written as the bytes it is, not as its linear values.
    assert.deepEqual(clearBytes(calls), [0x0b, 0x0f, 0x17, 255]);
    assert.deepEqual(steps(calls), [
      ["setMask", true],
      ["setScissorTest", true],
      ["scissor", [1832, 0, 1832, 1920]],
      ["clear", 0x4000],
      ["scissor", [0, 0, 100, 100]],
      ["setScissorTest", false],
      ["setClearAlpha", 0],
    ]);
    mounted.unsubscribe();
  });

  it("clears the target in force for a camera with no viewport", () => {
    const { mesh, renderer, calls, mounted } = mountWithRenderer();
    beforeRender(mesh, renderer, new THREE.PerspectiveCamera());
    assert.deepEqual(
      steps(calls).map(([name]) => name),
      ["setMask", "clear", "setClearAlpha"],
    );
    mounted.unsubscribe();
  });

  it("cuts an eye's clear to the page's scissor, and puts that scissor back", () => {
    // A scissor over both 100 px eyes on a canvas at a pixel ratio of 2.
    const { mesh, renderer, calls, mounted } = mountWithRenderer({
      pageScissor: true,
      pageBox: new THREE.Vector4(10, 0, 95, 960),
      pixelRatio: 2,
    });
    beforeRender(mesh, renderer, eye(100, 100));
    assert.deepEqual(steps(calls), [
      ["setMask", true],
      ["setScissorTest", true],
      ["scissor", [100, 0, 100, 1920]],
      ["clear", 0x4000],
      ["scissor", [20, 0, 190, 1920]],
      ["setScissorTest", true],
      ["setClearAlpha", 0],
    ]);
    mounted.unsubscribe();
  });

  /** A session's target, two eyes of 1832 px side by side. */
  const sessionTarget = () => {
    const session = Object.assign(new THREE.WebGLRenderTarget(3664, 1920), {
      isXRRenderTarget: true,
    });
    session.texture.colorSpace = THREE.SRGBColorSpace;
    return session;
  };

  it("clears a session's target whole at the first eye, and nothing at the later", () => {
    const eyes = [eye(0, 1832), eye(1832, 1832)];
    // The page's flag says nothing about the session's target.
    const { mesh, renderer, calls, mounted } = mountWithRenderer({
      pageScissor: true,
      target: sessionTarget(),
      eyes,
    });
    beforeRender(mesh, renderer, eyes[0]);
    assert.deepEqual(clearBytes(calls), [0x0b, 0x0f, 0x17, 255]);
    assert.deepEqual(steps(calls), [
      ["setMask", true],
      ["clear", 0x4000],
      ["setClearAlpha", 0],
    ]);
    calls.length = 0;
    beforeRender(mesh, renderer, eyes[1]);
    assert.deepEqual(calls, []);
    // A second render into the target clears it again.
    renderer.info.render.frame++;
    beforeRender(mesh, renderer, eyes[0]);
    assert.deepEqual(
      steps(calls).map(([name]) => name),
      ["setMask", "clear", "setClearAlpha"],
    );
    mounted.unsubscribe();
  });

  it("clears nothing at the later eye after a render nested between the eyes", () => {
    // A Reflector, or any hook that renders, between the eyes.
    const eyes = [eye(0, 1832), eye(1832, 1832)];
    const session = sessionTarget();
    const { mesh, renderer, calls, mounted } = mountWithRenderer({ target: session, eyes });
    beforeRender(mesh, renderer, eyes[0]);
    renderer.info.render.frame++;
    renderer.bound = new THREE.WebGLRenderTarget(8, 8);
    beforeRender(mesh, renderer, new THREE.PerspectiveCamera());
    renderer.bound = session;
    calls.length = 0;
    beforeRender(mesh, renderer, eyes[1]);
    assert.deepEqual(calls, []);
    mounted.unsubscribe();
  });

  it("clears the transmission pass's target between the eyes", () => {
    const eyes = [eye(0, 1832), eye(1832, 1832)];
    const session = sessionTarget();
    const transmission = new THREE.WebGLRenderTarget(64, 64);
    const { mesh, renderer, calls, mounted } = mountWithRenderer({ target: transmission, eyes });
    // Three's order for one render: each eye's transmission pass, then the eye.
    beforeRender(mesh, renderer, eyes[0]);
    renderer.bound = session;
    beforeRender(mesh, renderer, eyes[0]);
    renderer.bound = transmission;
    beforeRender(mesh, renderer, eyes[1]);
    renderer.bound = session;
    beforeRender(mesh, renderer, eyes[1]);
    // The transmission target both times and the session's once.
    assert.equal(calls.filter(([name]) => name === "clear").length, 3);
    mounted.unsubscribe();
  });

  it("scissors a camera that is not one of the session's eyes", () => {
    const { mesh, renderer, calls, mounted } = mountWithRenderer({
      target: sessionTarget(),
      eyes: [eye(0, 1832), eye(1832, 1832)],
    });
    beforeRender(mesh, renderer, eye(1832, 1832));
    assert.deepEqual(
      steps(calls).map(([name]) => name),
      [
        "setMask",
        "setScissorTest",
        "scissor",
        "clear",
        "scissor",
        "setScissorTest",
        "setClearAlpha",
      ],
    );
    mounted.unsubscribe();
  });

  it("scissors each eye of a session's target that has its own scissor on", () => {
    const session = sessionTarget();
    session.scissorTest = true;
    session.scissor.set(100, 0, 3464, 1920);
    const eyes = [eye(0, 1832), eye(1832, 1832)];
    const { mesh, renderer, calls, mounted } = mountWithRenderer({ target: session, eyes });
    beforeRender(mesh, renderer, eyes[0]);
    beforeRender(mesh, renderer, eyes[1]);
    assert.deepEqual(steps(calls), [
      ["setMask", true],
      ["setScissorTest", true],
      ["scissor", [100, 0, 1732, 1920]],
      ["clear", 0x4000],
      ["scissor", [100, 0, 3464, 1920]],
      ["setScissorTest", true],
      ["setClearAlpha", 0],
      ["setMask", true],
      ["setScissorTest", true],
      ["scissor", [1832, 0, 1732, 1920]],
      ["clear", 0x4000],
      ["scissor", [100, 0, 3464, 1920]],
      ["setScissorTest", true],
      ["setClearAlpha", 0],
    ]);
    mounted.unsubscribe();
  });

  it("writes its colour in the working space into any other target", () => {
    // Three's transmission pass, or a page's own render into a target.
    const { mesh, renderer, calls, mounted } = mountWithRenderer({
      target: new THREE.WebGLRenderTarget(64, 64),
    });
    beforeRender(mesh, renderer, new THREE.PerspectiveCamera());
    const linear = new THREE.Color("#0b0f17");
    assert.deepEqual(
      clearBytes(calls),
      [linear.r, linear.g, linear.b, 1].map((v) => Math.round(v * 255)),
    );
    mounted.unsubscribe();
  });

  it("lets its material go when it is taken down", () => {
    /** @type {THREE.Material[]} */
    const disposed = [];
    const dispose = THREE.MeshBasicMaterial.prototype.dispose;
    THREE.MeshBasicMaterial.prototype.dispose = function () {
      disposed.push(this);
      dispose.call(this);
    };
    try {
      const mounted = Backdrop("#1e2430").subscribe({});
      assert.equal(disposed.length, 0);
      mounted.unsubscribe();
      assert.equal(disposed.length, 1);
    } finally {
      THREE.MeshBasicMaterial.prototype.dispose = dispose;
    }
  });
});

describe("inputModels", () => {
  /** @type {string[]} */
  let fetched = [];
  const realFetch = globalThis.fetch;

  beforeEach(() => {
    fetched = [];
    // Records what is asked for, and answers nothing, as a headset with no
    // network would.
    globalThis.fetch = async (input) => {
      fetched.push(input instanceof Request ? input.url : String(input));
      throw new TypeError("Failed to fetch");
    };
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    delete (/** @type {any} */ (globalThis).location);
  });

  /** Let the promise callbacks queued so far run. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  it("asks for a controller's model from three's default CDN", async () => {
    const { createControllerModel } = inputModels();
    const grip = /** @type {THREE.XRGripSpace} */ (new THREE.Group());
    createControllerModel(grip);
    // three warns that the fetch failed, which is the point here.
    const warn = console.warn;
    console.warn = () => {};
    grip.dispatchEvent(
      /** @type {any} */ ({
        type: "connected",
        data: {
          targetRayMode: "tracked-pointer",
          handedness: "right",
          profiles: ["meta-quest-touch-plus"],
          gamepad: {},
        },
      }),
    );
    await settle();
    console.warn = warn;
    assert.deepEqual(fetched, [
      "https://cdn.jsdelivr.net/npm/@webxr-input-profiles/assets@1.0/dist/profiles/profilesList.json",
    ]);
  });

  it("and a tracked hand's from the same tree", async () => {
    const { createHandModel } = inputModels();
    const hand = /** @type {THREE.XRHandSpace} */ (new THREE.Group());
    createHandModel(hand);
    hand.dispatchEvent(
      /** @type {any} */ ({ type: "connected", data: { handedness: "left", hand: {} } }),
    );
    await settle();
    assert.deepEqual(fetched, [
      "https://cdn.jsdelivr.net/npm/@webxr-input-profiles/assets@1.0/dist/profiles/generic-hand/left.glb",
    ]);
  });

  it("asks for a controller's model from the app's own profiles when named", async () => {
    Object.defineProperty(globalThis, "location", {
      configurable: true,
      value: { href: "https://example.test/apps/euclid/?emulator" },
    });
    const { createControllerModel } = inputModels("/apps/euclid/profiles");
    const grip = /** @type {THREE.XRGripSpace} */ (new THREE.Group());
    createControllerModel(grip);
    const warn = console.warn;
    console.warn = () => {};
    grip.dispatchEvent(
      /** @type {any} */ ({
        type: "connected",
        data: {
          targetRayMode: "tracked-pointer",
          handedness: "right",
          profiles: ["meta-quest-touch-plus"],
          gamepad: {},
        },
      }),
    );
    await settle();
    console.warn = warn;
    assert.deepEqual(fetched, ["https://example.test/apps/euclid/profiles/profilesList.json"]);
  });

  it("and a tracked hand's from the same tree, with or without a trailing slash", async () => {
    Object.defineProperty(globalThis, "location", {
      configurable: true,
      value: { href: "https://example.test/apps/euclid/?emulator" },
    });
    for (const profiles of ["profiles", "profiles/"]) {
      fetched = [];
      const { createHandModel } = inputModels(profiles);
      const hand = /** @type {THREE.XRHandSpace} */ (new THREE.Group());
      createHandModel(hand);
      hand.dispatchEvent(
        /** @type {any} */ ({ type: "connected", data: { handedness: "left", hand: {} } }),
      );
      await settle();
      assert.deepEqual(fetched, [
        "https://example.test/apps/euclid/profiles/generic-hand/left.glb",
      ]);
    }
  });
});

describe("clientRect", () => {
  /** @type {Set<(entries: ResizeObserverEntry[]) => void>} */
  const observing = new Set();

  beforeEach(() => {
    globalThis.ResizeObserver = /** @type {any} */ (
      class {
        /** @param {(entries: ResizeObserverEntry[]) => void} callback */
        constructor(callback) {
          this.callback = callback;
        }
        observe() {
          observing.add(this.callback);
        }
        disconnect() {
          observing.delete(this.callback);
        }
      }
    );
  });
  afterEach(() => {
    observing.clear();
    // @ts-expect-error Node has none, and the test put one there.
    delete globalThis.ResizeObserver;
  });

  /** An element whose rect is whatever `size` says when it is read. */
  function element() {
    const size = { width: 400, height: 300 };
    const rect = () => /** @type {DOMRect} */ ({ ...size, left: 0, top: 0 });
    return { size, element: /** @type {Element} */ ({ getBoundingClientRect: rect }) };
  }

  /** Tell every observer its element was resized. */
  const resized = () => {
    for (const callback of observing) {
      callback([]);
    }
  };

  it("is read again when the element is resized", () => {
    const { size, element: board } = element();
    let reads = 0;
    const width = new Derived(() => {
      reads += 1;
      return clientRect(board).width;
    });
    const watching = width.subscribe({});
    assert.equal(width.get(), 400);
    size.width = 600;
    resized();
    assert.equal(width.get(), 600);
    assert.equal(reads, 2);
    watching.unsubscribe();
  });

  it("stops observing the element once nothing reads it", () => {
    const { element: board } = element();
    const width = new Derived(() => clientRect(board).width);
    const watching = width.subscribe({});
    width.get();
    assert.equal(observing.size, 1);
    watching.unsubscribe();
    assert.equal(observing.size, 0);
  });

  it("keeps observing the element through the reads a resize causes", () => {
    const { element: board } = element();
    const width = new Derived(() => clientRect(board).width);
    const watching = width.subscribe({});
    width.get();
    const [observer] = observing;
    resized();
    width.get();
    // The same observer, not a new one per read: a new one would report the
    // element's size on its first observation, and that would be read as a
    // resize and run the reader again, for ever.
    assert.deepEqual([...observing], [observer]);
    watching.unsubscribe();
  });
});
