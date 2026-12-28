import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  $,
  children,
  cursors,
  getCamera,
  getScene,
  getXRSession,
  RendererContext,
  size,
  useFrame,
} from "justdom-three";
import {
  Derived,
  effects,
  effectsOnly,
  fromObservable,
  on,
  onCleanup,
  set,
  useEffect,
  useEffects,
} from "justdom-signal";
import { createDiagnostics, useDiagnostics } from "justdom-three-ui";
import { enterSession, xrSession } from "justdom-xr/session";
import { Backdrop } from "justdom-xr/scene";
import { cabinetLoop, createCabinet } from "./cabinet.ts";
import Backglass from "./components/Backglass.ts";
import Deck from "./components/Deck.ts";
import MenuPanel from "./components/Menu.ts";
import { MENU_WIDTH } from "./components/styles.ts";
import TableView from "./components/TableView.ts";
import { Menu } from "./game/menu.ts";
import { ControllerInput } from "./input/controllers.ts";
import { bindKeys } from "./input/keyboard.ts";
import { TABLES } from "./machine/tables.ts";
import { palette } from "./palette.ts";
import {
  backglassAt,
  deckAt,
  DECK_TILT,
  MENU_AT,
  MENU_TURN,
  PAGE_CAMERA_PITCH,
  pageCameraAt,
  TABLE_AT,
} from "./placement.ts";
import { createSettings } from "./settings.ts";
import { createSounds } from "./sounds.ts";

/**
 * The scene: the chosen machine on its cabinet in front of the player, the
 * backglass standing past its far end, the deck of buttons on its near edge,
 * and the menu in front of it all while no ball is being played.
 *
 * The cabinet (`cabinet.ts`) is everything built from a machine, and it is
 * derived from the table setting: choosing another table disposes one cabinet
 * and builds the next, with no game on. What is not a machine's stays: the
 * settings, the sounds, the menu, the panels, the keys and the controllers.
 * The panels read the cabinet standing now.
 *
 * The three panels stay mounted for the app's life, and the menu and the deck
 * take turns by their groups' `visible`, which takes a panel out of the draw
 * and out of the rays' way. A panel is built over several frames, so one
 * mounted as it is asked for would come up late over a game just paused.
 */
const App = effectsOnly((ctx: WeakKey) => {
  // Off until the player asks for it in the settings, since it hangs over the
  // menu and the far end of the table.
  const diagnostics = createDiagnostics({ place: "above", visible: false });
  const settings = createSettings();
  // The ears ride the camera, which is where the head is on the page and in
  // a session alike.
  const listener = new THREE.AudioListener();
  const sounds = createSounds(listener, () => settings.volume);
  const cabinet = new Derived(() => createCabinet(TABLES[settings.table], sounds, settings));
  // Held open here, for the app's life, so that every reader gets the same one.
  useEffect(() => {
    cabinet.get();
  });

  const menu = new Menu(() => cabinet.peek());
  const controllers = new ControllerInput(menu);
  const viewport = fromObservable(size(ctx));
  const game = () => cabinet.get().game.state;

  // The group the menu hangs in, which its edges carry. The player can move
  // the menu for as long as it is open in a session. It is back in its place
  // each time it opens and as a session starts or ends, so one left behind
  // the player is never lost. The page's camera does not turn to follow it,
  // so there it goes back as soon as it is put down.
  const menuStand = new THREE.Group();
  const placeMenu = () => {
    menuStand.position.set(...MENU_AT);
    menuStand.rotation.set(...MENU_TURN);
  };
  const onPutDown = () => {
    if (!xrSession.peek()) {
      placeMenu();
    }
  };

  useEffects(getScene(ctx), [
    effects((scene) => {
      // For a VR session, where three honours it, and for the page; the
      // backdrop below is for AR, where it does not.
      scene.background = new THREE.Color(palette.backdrop);
      // What the ball reflects. A bearing is a picture of its surroundings,
      // and in passthrough the scene cannot see the room, so it is handed
      // three's stock one.
      const pmrem = new THREE.PMREMGenerator(RendererContext.get(ctx));
      const environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = environment;
      onCleanup(() => {
        scene.environment = null;
        environment.dispose();
        pmrem.dispose();
      });
    }),
    effects(() => {
      const session = getXRSession(ctx);
      enterSession(session);
      if (session) {
        useDiagnostics(ctx, diagnostics);
        useFrame(ctx, () => {
          controllers.poll(session);
        });
        // A button down as the session ends would otherwise stay down on the
        // page and be let go as the next session starts.
        onCleanup(() => controllers.release());
      } else {
        // On the page the camera stands where a head would and looks down at
        // the table; a session overwrites it every frame it presents, and
        // this puts it back when one ends.
        const camera = getCamera(ctx);
        const { width, height } = viewport.get();
        camera.position.set(...pageCameraAt(width / height, MENU_WIDTH));
        camera.rotation.set(PAGE_CAMERA_PITCH, 0, 0);
      }
    }),
    effects(() => {
      onCleanup(bindKeys(menu));
    }),
    effects(() => {
      useEffects(getCamera(ctx), [children($(listener))]);
    }),
    // How the table plays, handed to it whenever a setting is changed.
    effects(() => {
      cabinet.get().table.setSpeed(settings.speed);
    }),
    effects(() => {
      cabinet.get().table.setWallBounce(settings.wallBounce);
    }),
    effects(() => {
      const standing = cabinet.get();
      const loop = cabinetLoop(
        standing,
        () => menu.paused,
        () => xrSession.peek(),
      );
      useFrame(ctx, (time) => {
        const { phase } = standing.game.state;
        loop(time);
        if (phase === "live" && standing.game.state.phase === "over") {
          menu.show();
        }
      });
    }),
    children(
      Backdrop(palette.backdrop),
      cursors(ctx, { color: palette.pointer }),
      // A lamp over the table, a little to the player's right, and the sky
      // over a dark floor for the rest.
      $(new THREE.DirectionalLight(0xfff1dc, 0.9), [
        effects((o) => {
          o.position.set(0.6, 1.2, -0.4);
        }),
      ]),
      $(new THREE.HemisphereLight(0xc8d4e8, 0x201828, 0.55)),
      $(new THREE.Group(), [
        effects((o) => {
          o.position.set(...TABLE_AT);
        }),
        children(TableView(ctx, cabinet, sounds.object)),
      ]),
      $(new THREE.Group(), [
        effects((o) => {
          o.position.set(...backglassAt(cabinet.get().machine));
        }),
        children(
          Backglass(ctx, [
            set({
              get table() {
                return cabinet.get().machine.name;
              },
              get balls() {
                return cabinet.get().machine.balls;
              },
              get phase() {
                return game().phase;
              },
              get score() {
                return game().score;
              },
              get ball() {
                return game().ball;
              },
            }),
          ]),
        ),
      ]),
      $(new THREE.Group(), [
        effects((o) => {
          o.position.set(...deckAt(cabinet.get().machine));
          o.rotation.x = DECK_TILT;
        }),
        set("visible", () => !menu.state.open),
        children(
          Deck(ctx, [
            set("pull", () => game().pull),
            on("flipper", ({ side, held, by }) => menu.flipper(side, held, by)),
            on("plunger", ({ action, by }) => menu.plunger(action, by)),
            on("menu", () => menu.menu()),
          ]),
        ),
      ]),
      $(menuStand, [
        effects(() => {
          getXRSession(ctx);
          if (menu.state.open) {
            placeMenu();
          }
        }),
        set("visible", () => menu.state.open),
        children(
          MenuPanel(ctx, settings, diagnostics, { stand: menuStand, onPutDown }, [
            set({
              get tab() {
                return menu.state.tab;
              },
              get phase() {
                return game().phase;
              },
              get score() {
                return game().score;
              },
              get ball() {
                return game().ball;
              },
              get balls() {
                return cabinet.get().machine.balls;
              },
            }),
            on("choose", (tab) => {
              menu.state.tab = tab;
            }),
            on("play", () => menu.newGame()),
            on("restart", () => menu.restart()),
            on("end", () => menu.endGame()),
          ]),
        ),
      ]),
    ),
  ]);
});

export default App;
