import { render, createXRButton } from "justdom-three";
import { svgElements } from "justdom-three/svg";
import { followOutlinesQuery, followThemingQuery } from "justdom-xr/theming";
import { installEmulator } from "justdom-xr/offer";
import { inputModels } from "justdom-xr/scene";
import "./index.css";
import App from "./App.ts";
import { KEYS } from "./input/keyboard.ts";
import { PAGE_FOV } from "./placement.ts";

const root = document.querySelector<HTMLDivElement>("#root");
if (!root) {
  throw new Error("Root element not found");
}

const query = new URLSearchParams(location.search);
followThemingQuery(query);
followOutlinesQuery(query);

/**
 * The keyboard's controls, as the buttons along the bottom of a phone's touch
 * layer: the layer sends the keys themselves (`input/keyboard.ts`), so a
 * button does what its key does. The flippers and the plunger are held, as
 * the keys are, and an arrow nudges the table that way. They stand in the
 * deck's own order. The menu has none: its button is beside the backglass, and
 * a phone held upright has room for no more here. A tap on the scene pulls the
 * right controller's trigger, and so flips the right flipper, the same as the
 * key, or presses what it lands on, such as that button or, in the menu, the
 * one that starts a game.
 */
const TOUCH = {
  buttons: [
    { label: "◀", code: KEYS.nudgeLeft[0] },
    { label: "Left", code: KEYS.left[0], hold: true },
    { label: "Plunger", code: KEYS.plunger[0], hold: true },
    { label: "▲", code: KEYS.nudgeUp[0] },
    { label: "Right", code: KEYS.right[0], hold: true },
    { label: "▶", code: KEYS.nudgeRight[0] },
  ],
};

// Available in production builds too, so the deployed game can be played
// from an ordinary browser: `?emulator` puts an emulated Quest 3 in the tab,
// and `?touch`, or `?emulator` on a phone, puts the touch layer in front of
// it. Each is a chunk of its own, fetched only when it is asked for, and one
// that cannot be fetched is logged rather than thrown, so the game mounts
// regardless.
installEmulator({ touch: TOUCH }).then(() => {
  render(App, {
    ...inputModels(),
    camera: { fov: PAGE_FOV },
    pointer: true,
    // What turns on a playfield is an `<svg>` (`TurningView.ts`), which a
    // panel draws only through this plugin.
    portalPlugins: [svgElements()],
  }).subscribe({
    next: (renderer) => {
      createXRButton(renderer, {
        ar: { optionalFeatures: ["hand-tracking"] },
        vr: { optionalFeatures: ["hand-tracking"] },
      }).then((button) => {
        root.replaceChildren(renderer.domElement, button);
      });
    },
    error: (err) => {
      console.error("Could not start the scene:", err);
    },
  });
});
