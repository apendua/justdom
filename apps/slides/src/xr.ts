import { render, createXRButton } from "justdom-three";
import { svgElements } from "justdom-three/svg";
import { inputModels, sessionCanvas } from "justdom-xr/scene";
import Scene from "./Scene";

/**
 * Build the scene that shows `deck` in a headset, and resolve to
 * justdom-three's XR button for it. The button is not put on the page: the
 * cover's own control presses it (`HeadsetDoor`). Loaded by `offerHeadset`
 * only on a platform that can present.
 */
export function offerXR(deck: HTMLElement): Promise<HTMLElement> {
  return new Promise((resolve, reject) => {
    render(Scene(deck), {
      ...inputModels(),
      presentingOnly: true,
      // The headset icon on the cover's control.
      portalPlugins: [svgElements()],
    }).subscribe({
      next: (renderer) => {
        // Shown over the page only while a session runs, which is what
        // makes one under the emulator watchable.
        sessionCanvas(renderer);
        createXRButton(renderer).then(resolve, reject);
      },
      error: reject,
    });
  });
}
