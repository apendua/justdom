import * as THREE from "three";
import { effects, effectsOnly, useEffects, type EntityEffect, type Source } from "justdom-signal";
import {
  $,
  children,
  createXRButton,
  cursors,
  getScene,
  getXRSession,
  render,
  type Component,
} from "justdom-three";
import { svgElements } from "justdom-three/svg";
import { Backdrop, inputModels, sessionCanvas, whilePresenting } from "justdom-xr/scene";
import { enterSession } from "justdom-xr/session";

/** Draws a book, placed by the effects it is given. */
export type DrawBook = (ctx: WeakKey, placement: EntityEffect<THREE.Group>[]) => Source<Component>;

/** Below the eyes and leaning towards them, as a book held in the lap. */
const inFront = effects((book: THREE.Group) => {
  book.position.set(0, -0.12, -0.5);
  book.rotation.x = -0.5;
});

const Scene = (draw: DrawBook) =>
  effectsOnly((ctx: WeakKey) => {
    useEffects(getScene(ctx), [
      effects((scene) => {
        scene.background = new THREE.Color("#39414f");
      }),
      // The backdrop stands only while the page knows of a session.
      effects(() => enterSession(getXRSession(ctx))),
      children(
        Backdrop("#39414f"),
        // For the controllers. The book is unlit.
        $(new THREE.AmbientLight(0xffffff, 3)),
        whilePresenting(ctx, () => draw(ctx, [inFront])),
        cursors(ctx, { color: "#ff5533" }),
      ),
    ]);
  });

/** Offer a session with the book in it, by a button on the page. */
export function start(draw: DrawBook): void {
  render(Scene(draw), {
    ...inputModels(),
    presentingOnly: true,
    portalPlugins: [svgElements()],
  }).subscribe({
    next: (renderer) => {
      sessionCanvas(renderer);
      createXRButton(renderer).then((button) => document.body.appendChild(button));
    },
    error: (err) => console.error("Could not start the scene:", err),
  });
}
