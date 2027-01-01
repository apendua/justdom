import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  $,
  branch,
  children,
  controllers as hands,
  cursors,
  getCamera,
  getScene,
  getXRSession,
  pointers,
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
import MenuButton from "./components/MenuButton.ts";
import { BACKGLASS_WIDTH, MENU_BUTTON_WIDTH, MENU_WIDTH } from "./components/styles.ts";
import TableView from "./components/TableView.ts";
import { Menu } from "./game/menu.ts";
import { isAimedAt } from "./input/aim.ts";
import { ControllerInput } from "./input/controllers.ts";
import { deckIsOut } from "./input/deck.ts";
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

/** How bright the lamp over the table and the sky are for a dark theme. */
const LAMP = 0.9;
const SKY = 0.55;

/** How far to the right of the backglass's middle the menu's button hangs. */
const MENU_BUTTON_X = (BACKGLASS_WIDTH / 2 + 16 + MENU_BUTTON_WIDTH / 2) / 1000;

/**
 * The scene: the chosen machine on its cabinet in front of the player, the
 * backglass standing past its far end with the menu's button beside it, the
 * deck of buttons on its near edge, and the menu in front of it all while no
 * ball is being played.
 *
 * The cabinet (`cabinet.ts`) is everything built from a machine and a theme,
 * and it is derived from the settings for the two: choosing another of either
 * disposes one cabinet and builds the next, with no game on. The menu offers
 * them only between games. What is not a machine's stays: the
 * settings, the sounds, the menu, the panels, the keys and the controllers.
 * The panels read the cabinet standing now.
 *
 * The panels stay mounted for the app's life. The menu takes turns with the
 * deck and the menu's button by their groups' `visible`, which takes a panel
 * out of the draw and out of the rays' way, and the deck is out of a session
 * too, but for a tracked hand (`input/deck.ts`). A panel is built over several
 * frames, so one mounted as it is asked for would come up late over a game just
 * paused.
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
  const cabinet = new Derived(() =>
    createCabinet(TABLES[settings.table], settings.theme, sounds, settings),
  );
  // Held open here, for the app's life, so that every reader gets the same one.
  useEffect(() => {
    cabinet.get();
  });

  // The group the menu hangs in, which its edges carry. In a session it stays
  // where the player puts it, until a session starts or ends or the menu is
  // asked for again (`Menu.show`), which fetches one left out of sight. The
  // page's camera does not turn to follow it, so there it goes back as soon as
  // it is put down.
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

  const menu = new Menu(() => cabinet.peek(), placeMenu);
  // The groups the deck and the menu's button hang in, whose buttons a trigger
  // presses rather than flips.
  const deckStand = new THREE.Group();
  const menuButtonStand = new THREE.Group();
  const controllers = new ControllerInput(
    menu,
    (source) =>
      isAimedAt(deckStand, source, hands(ctx), pointers(ctx)) ||
      isAimedAt(menuButtonStand, source, hands(ctx), pointers(ctx)),
  );
  const viewport = fromObservable(size(ctx));
  const game = () => cabinet.get().game.state;
  /** The theme the table standing now is dressed in. */
  const theme = () => cabinet.get().decor.theme;

  useEffects(getScene(ctx), [
    effects((scene) => {
      // For a VR session, where three honours it, and for the page; the
      // backdrop below is for AR, where it does not.
      scene.background = new THREE.Color(theme().room);
      scene.environmentIntensity = theme().light;
    }),
    effects((scene) => {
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
      // The page's pointers send no release once a session has started, and
      // the deck they held a button of is put away.
      cabinet.peek().controls.letGo();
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
      branch(
        () => theme().room,
        (color) => Backdrop(color),
      ),
      cursors(ctx, { color: palette.pointer }),
      // A lamp over the table, a little to the player's right, and the sky
      // over a dark floor for the rest.
      $(new THREE.DirectionalLight(0xfff1dc), [
        effects((o) => {
          o.position.set(0.6, 1.2, -0.4);
        }),
        effects((o) => {
          o.intensity = LAMP * theme().light;
        }),
      ]),
      $(new THREE.HemisphereLight(0xc8d4e8, 0x201828), [
        effects((o) => {
          o.intensity = SKY * theme().light;
        }),
      ]),
      $(new THREE.Group(), [
        effects((o) => {
          o.position.set(...TABLE_AT);
        }),
        children(TableView(ctx, cabinet, sounds.object, settings)),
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
              get warned() {
                return game().warned;
              },
              get tilted() {
                return game().tilted;
              },
            }),
          ]),
          $(menuButtonStand, [
            effects((o) => {
              o.position.x = MENU_BUTTON_X;
            }),
            set("visible", () => !menu.state.open),
            children(MenuButton(ctx, [on("menu", () => menu.menu())])),
          ]),
        ),
      ]),
      $(deckStand, [
        effects((o) => {
          o.position.set(...deckAt(cabinet.get().machine));
          o.rotation.x = DECK_TILT;
        }),
        set("visible", () => deckIsOut(menu.state.open, getXRSession(ctx) !== null, hands(ctx))),
        children(
          Deck(ctx, [
            set("pull", () => game().pull),
            on("flipper", ({ side, held, by }) => menu.flipper(side, held, by)),
            on("plunger", ({ action, by }) => menu.plunger(action, by)),
            on("nudge", (way) => menu.nudge(way)),
          ]),
        ),
      ]),
      $(menuStand, [
        effects(() => {
          getXRSession(ctx);
          placeMenu();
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
