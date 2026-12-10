import * as THREE from "three";
import { XRControllerModelFactory } from "three/examples/jsm/webxr/XRControllerModelFactory.js";
import { XRHandModelFactory } from "three/examples/jsm/webxr/XRHandModelFactory.js";
import { $, getXRSession, when } from "justdom-three";
import { addDependency, component, effects, onCleanup, Stream } from "justdom-signal";
import { backdropShown } from "./session.js";

/**
 * @import { Component } from "justdom-three";
 * @import { Source, Subscribable } from "justdom-signal";
 */

/**
 * What the backdrop hands three to draw: one triangle that is never drawn.
 * Its draw range is empty, so three gets as far as the mesh's
 * `onBeforeRender` and stops there.
 */
const backdropGeometry = new THREE.BufferGeometry();
backdropGeometry.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(9), 3));
backdropGeometry.setDrawRange(0, 0);

/**
 * What a session is set against unless the room is asked for: one colour,
 * all the way round, taken down by the page's passthrough switch
 * (`backdropShown`).
 *
 * `scene.background` cannot do this alone. In an `alpha-blend` session three
 * clears the frame to transparent whatever the background says, so that
 * the passthrough shows, which is the point of AR and the opposite of a
 * backdrop. The backdrop clears it again, opaque, before anything else is
 * drawn: a mesh with nothing to draw, first in the scene's order, whose
 * `onBeforeRender` clears the colour buffer of the view three is about to
 * draw. A scene sets its `background` to the same colour for a VR session,
 * where three honours it.
 *
 * It used to be a sphere round the viewer, which shaded every pixel of the
 * view once more before the scene was drawn over it, and in an emulated
 * session in software GL that was about two fifths of a frame. A clear
 * writes the same colour without shading anything.
 *
 * Each eye is cleared alone, scissored to the viewport three gives the
 * eye's camera, since three draws the left eye before the right into the
 * one framebuffer, and an unscissored clear for the right would wipe the
 * left. A camera with no viewport (a multiview session, or a page's own
 * render) has its whole target cleared. The depth buffer is not touched.
 *
 * @type {(color: THREE.ColorRepresentation) => Source<Component>}
 */
export const Backdrop = component(
  /** @param {THREE.ColorRepresentation} color */
  (color) => {
    // One per mount, since the colour is the caller's, and let go with it.
    // Never drawn: three needs a material to put the mesh in its order.
    const material = new THREE.MeshBasicMaterial({ color, colorWrite: false, depthWrite: false });
    onCleanup(() => material.dispose());
    return $(new THREE.Mesh(backdropGeometry, material), [
      effects((o) => {
        o.renderOrder = -1;
        o.frustumCulled = false;
        o.visible = backdropShown();
        o.onBeforeRender = clearBackdrop;
      }),
    ]);
  },
);

/** The backdrop's colour as the frame stores it; reused, so nothing allocates. */
const backdropRGB = { r: 0, g: 0, b: 0 };

/**
 * `onBeforeRender` of the backdrop's mesh: clears the colour of the view
 * `camera` is drawn into to the mesh's colour, opaque. The colour is
 * converted to the renderer's output colour space, which is how three
 * writes every other colour into the frame.
 *
 * @this {THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>}
 * @param {THREE.WebGLRenderer} renderer
 * @param {THREE.Scene} _scene
 * @param {THREE.Camera & { viewport?: THREE.Vector4 }} camera
 */
function clearBackdrop(renderer, _scene, camera) {
  const { state } = renderer;
  const gl = renderer.getContext();
  this.material.color.getRGB(backdropRGB, renderer.outputColorSpace);
  state.buffers.color.setMask(true);
  // Opaque, so premultiplying the alpha would change nothing.
  state.buffers.color.setClear(backdropRGB.r, backdropRGB.g, backdropRGB.b, 1, false);
  // An app that scissors its own render keeps its scissor, and the clear
  // stays inside it.
  const scissor = camera.viewport !== undefined && !renderer.getScissorTest();
  if (scissor) {
    state.setScissorTest(true);
    state.scissor(/** @type {THREE.Vector4} */ (camera.viewport));
  }
  gl.clear(gl.COLOR_BUFFER_BIT);
  if (scissor) {
    state.setScissorTest(false);
  }
}

/**
 * Gives the renderer's canvas to the session: it is put in the page, over
 * everything at `zIndex`, and shown only while a session is presenting.
 *
 * A headset shows the page nothing while presenting, and the page has its
 * own DOM to show the rest of the time, so a scene rendered with
 * `presentingOnly` has no use for its canvas between sessions. Under the
 * emulator the session is drawn on the canvas, so the canvas covers the page
 * for as long as one runs, which is what makes an emulated session
 * watchable.
 *
 * Call it with the renderer `render()` emits. What it returns takes the
 * canvas out again and stops listening.
 *
 * @param {THREE.WebGLRenderer} renderer
 * @param {{ zIndex?: number }} [options] Where the canvas stands among the
 *   page's own layers. 1 unless the page has layers above that.
 * @returns {() => void}
 */
export function sessionCanvas(renderer, { zIndex = 1 } = {}) {
  const canvas = renderer.domElement;
  canvas.style.position = "fixed";
  canvas.style.inset = "0";
  canvas.style.zIndex = String(zIndex);
  canvas.style.display = renderer.xr.isPresenting ? "block" : "none";
  document.body.appendChild(canvas);
  const show = () => {
    canvas.style.display = "block";
  };
  const hide = () => {
    canvas.style.display = "none";
  };
  renderer.xr.addEventListener("sessionstart", show);
  renderer.xr.addEventListener("sessionend", hide);
  return () => {
    renderer.xr.removeEventListener("sessionstart", show);
    renderer.xr.removeEventListener("sessionend", hide);
    canvas.remove();
  };
}

/**
 * Mounts what `render()` makes for as long as a session is presenting, and
 * takes it down when the session ends. Each session gets its own: `render`
 * runs again as the next one starts.
 *
 * For a panel, mostly. Between sessions the page is all anyone sees, and a
 * portal kept up behind it would go on mirroring every hover on the page
 * into a scene nobody is looking at.
 *
 * @param {WeakKey} ctx
 * @param {() => Subscribable<Component>} render
 * @returns {Source<Component>}
 */
export function whilePresenting(ctx, render) {
  return when(() => getXRSession(ctx), render);
}

/**
 * The models `render()` draws for the controllers and the tracked hands,
 * spread into `render()`'s options. Both factories fetch the WebXR input
 * profiles when a controller or hand connects. With no argument they fetch
 * them from three's default, the jsDelivr CDN, so a headset with no network
 * draws neither.
 *
 * `profiles` names a copy of that tree the app serves itself, such as
 * `` `${import.meta.env.BASE_URL}profiles` ``, resolved against the page's
 * address. The models then come from the app's own origin, and a headset
 * with no network draws them if the app's service worker precaches the
 * `.glb` and `.json` files under it. The tree has the layout of
 * `@webxr-input-profiles/assets`' `dist/profiles`.
 *
 * @param {string} [profiles]
 * @returns {{
 *   createControllerModel: (grip: THREE.XRGripSpace) => THREE.Object3D,
 *   createHandModel: (hand: THREE.XRHandSpace) => THREE.Object3D,
 * }}
 */
export function inputModels(profiles) {
  const controllers = new XRControllerModelFactory();
  const hands = new XRHandModelFactory();
  if (profiles !== undefined) {
    const path = new URL(profiles, location.href).href.replace(/\/$/, "");
    // The two paths are spelled differently on purpose: the controller
    // factory joins `/profilesList.json` onto its own, and the hand model
    // joins `<handedness>.glb` onto its own with no separator.
    controllers.setPath(path);
    hands.setPath(`${path}/generic-hand/`);
  }
  return {
    createControllerModel: (grip) => controllers.createControllerModel(grip),
    createHandModel: (hand) => hands.createHandModel(hand, "mesh"),
  };
}

/**
 * One stream of resizes per element, kept so that a reader that runs again
 * on a resize finds the stream it already holds, rather than a new one
 * whose new observer reports the element's size as it starts observing,
 * which would run the reader again, for ever.
 *
 * @type {WeakMap<Element, Stream<ResizeObserverEntry[]>>}
 */
const resizes = new WeakMap();

/**
 * The element's client rect, read again whenever its size changes: called
 * inside a computation, such as a panel's `effects`, it runs that again on
 * each resize. A window resize that refits the page reaches a panel this
 * way, so a scale worked out from the rect follows the element's new size
 * during a session rather than keeping the one it had as the session
 * started.
 *
 * @param {Element} element
 * @returns {DOMRect}
 */
export function clientRect(element) {
  let stream = resizes.get(element);
  if (!stream) {
    stream = new Stream((subscriber) => {
      const observer = new ResizeObserver((entries) => subscriber.next(entries));
      observer.observe(element, { box: "border-box" });
      return () => observer.disconnect();
    });
    resizes.set(element, stream);
  }
  addDependency(stream);
  return element.getBoundingClientRect();
}
