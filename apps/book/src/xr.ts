import * as THREE from "three";
import { effects, effectsOnly, Signal, useEffects } from "justdom-signal";
import { book } from "justdom-book";
import { $, children, createXRButton, cursors, getScene, render } from "justdom-three";
import { svgElements } from "justdom-three/svg";
import { Backdrop, inputModels, sessionCanvas, whilePresenting } from "justdom-xr/scene";

export const opening = Signal.of(0);

/** `?sides=single` shows a page a leaf, its back left blank. */
const sides = new URLSearchParams(location.search).get("sides") === "single" ? "single" : "double";

const Scene = (atlas: HTMLElement) =>
  effectsOnly((ctx: WeakKey) => {
    useEffects(getScene(ctx), [
      effects((scene) => {
        scene.background = new THREE.Color("#39414f");
      }),
      children(
        Backdrop("#39414f"),
        $(new THREE.AmbientLight(0xffffff, 3)),
        whilePresenting(ctx, () =>
          book(
            ctx,
            atlas,
            [
              effects((o) => {
                o.position.set(0, -0.12, -0.5);
                o.rotation.x = -0.5;
              }),
            ],
            { opening, sides },
          ),
        ),
        cursors(ctx, { color: "#ff5533" }),
      ),
    ]);
  });

export function start(atlas: HTMLElement): void {
  render(Scene(atlas), {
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

(window as any).bookOpening = opening;
