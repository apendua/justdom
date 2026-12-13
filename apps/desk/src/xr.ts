import { render, createXRButton, canDrawHtmlInCanvas, makeReveal } from "justdom-three";
import { followOutlinesQuery, followThemingQuery } from "justdom-xr/theming";
import { inputModels, sessionCanvas } from "justdom-xr/scene";
import Scene from "./components/Scene.js";
import NoteKeyboard from "./components/NoteKeyboard.js";
import type { MountedDesk } from "./desk.js";
import { revealer, type Readable } from "./session.js";
import type { Panels } from "./texture/panels.js";

/**
 * Offer the page a headset: a scene that mirrors the objects of whichever
 * look `desk` holds when a session starts, and justdom-three's Enter button.
 * Loaded by `offerHeadset` from `justdom-xr/offer` only on a platform that
 * can present, so on a laptop the page is the page and nothing else.
 *
 * `?trace` records each session's frames and saves them as it ends
 * (`deskTrace.ts`), under the dev server. `?diag`, with texture panels,
 * puts a readout of the session's features and the canvas's paints in the
 * room (`texture/diagnostics.ts`).
 *
 * `panels` says how the zones reach the room: mirrored object by object
 * (`components/Scene.ts`), or drawn into a texture by the browser
 * (`texture/Scene.ts`), which needs HTML-in-Canvas and is offered only
 * where the browser has it.
 */
export async function offerXR(desk: Readable<MountedDesk>, panels: Panels): Promise<void> {
  const query = new URLSearchParams(location.search);
  followThemingQuery(query);
  followOutlinesQuery(query);
  // What the monitor reveals its listing with in a session. Handed to the
  // page from here, so that the page does not import the mirror itself.
  revealer.set(makeReveal);
  const scene =
    panels === "texture"
      ? await textureScene(desk)
      : await mirrorScene(desk, pinnedTextScale(query));
  if (!scene) {
    return;
  }

  // The controllers' models and not the hands'. A tracked hand points and
  // pinches without a model of its own, so there is none: three's hand
  // models fetch theirs when the hand connects, and one that lands after
  // the hand was replaced hangs in the room (see
  // apps/paperwings-xr/src/hands.ts in apendua.dev).
  const { createControllerModel } = inputModels();

  render(scene.scene, {
    createControllerModel,
    presentingOnly: true,
    ...scene.options,
  }).subscribe({
    next: (renderer) => {
      // The canvas is the session's. Under the emulator the session is drawn
      // on it, so it is put over the page, above the desk's own layers, for
      // as long as one runs.
      sessionCanvas(renderer, { zIndex: 60 });

      if (query.has("trace")) {
        void import("./deskTrace.js").then(({ traceSessions }) =>
          traceSessions(renderer, desk, query.get("trace") === "page"),
        );
      }

      createXRButton(renderer, scene.button).then((button) => {
        document.body.appendChild(button);
      });
    },
    error: (err) => {
      console.error("Could not start the scene:", err);
    },
  });
}

type SceneOptions = Omit<NonNullable<Parameters<typeof render>[1]>, "createControllerModel">;

interface DeskScene {
  scene: Parameters<typeof render>[0];
  options: SceneOptions;
  /** What the Enter button asks the session for, past its own defaults. */
  button?: Parameters<typeof createXRButton>[1];
}

/** The desk mirrored by `justdom-three`, with what its panels need. */
async function mirrorScene(
  desk: Readable<MountedDesk>,
  textScale: number | null,
): Promise<DeskScene> {
  // The charts, the memo and the plant are inline SVG, which a portal draws
  // only with the plugin that does. It is a separate entry point, so it is
  // loaded only once a session can be offered.
  const { svgElements } = await import("justdom-three/svg");
  return {
    scene: Scene(desk),
    options: {
      portalPlugins: [svgElements()],
      panelOptions: {
        // The note field on the board is typed into with a board of its
        // own; the desk's keyboard types on the monitor. Every key is felt
        // as a key, on the desk's keyboard too, which is a panel like any
        // other.
        keyboard: { create: ({ onKey, field }) => NoteKeyboard({ onKey, field }) },
        haptics: { flavor: "key" },
        ...(textScale === null ? {} : { minTextScale: textScale, maxTextScale: textScale }),
      },
    },
  };
}

/**
 * `?textScale=2`: every panel's text drawn once at that scale and never
 * again, wherever the head goes. For telling on a headset what drawing text
 * at a new scale costs from what moving the head costs otherwise. Null when
 * the query does not name a positive number.
 */
function pinnedTextScale(query: URLSearchParams): number | null {
  const scale = Number(query.get("textScale"));
  return scale > 0 ? scale : null;
}

/**
 * The desk drawn into a texture, or nothing where the browser cannot draw
 * HTML into a canvas: the page says so and offers no session. The session
 * asks for `html-in-canvas`, which keeps the canvas's own subtree, the
 * desk, painted while it runs, so that the panels follow the desk. The
 * Quest Browser grants it only with its "WebXR experiments" flag on.
 */
async function textureScene(desk: Readable<MountedDesk>): Promise<DeskScene | null> {
  if (!canDrawHtmlInCanvas()) {
    return null;
  }
  const { TextureScene } = await import("./texture/Scene.js");
  return { scene: TextureScene(desk), options: {}, button: { htmlInCanvas: true } };
}
