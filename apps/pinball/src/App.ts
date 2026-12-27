import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  $,
  children,
  cursors,
  getCamera,
  getScene,
  getXRSession,
  mouse,
  RendererContext,
  useFrame,
} from "justdom-three";
import { effects, effectsOnly, onCleanup, Signal, useEffects } from "justdom-signal";
import { createDiagnostics, useDiagnostics } from "justdom-three-ui";
import { enterSession } from "justdom-xr/session";
import { Backdrop } from "justdom-xr/scene";
import { TABLES } from "./machine/tables.ts";
import type { Machine } from "./machine/types.ts";
import { type BallPose, MAX_FRAME, Table } from "./physics/table.ts";
import { Game } from "./game/Game.ts";
import { createControls } from "./game/controls.ts";
import { createSettings, type Settings } from "./settings.ts";
import { forwardActions } from "./input/actions.ts";
import { bindKeys } from "./input/keyboard.ts";
import { ControllerInput } from "./input/controllers.ts";
import TableView, { createLamps } from "./components/TableView.ts";
import Backglass from "./components/Backglass.ts";
import Controls from "./components/Controls.ts";
import { palette } from "./palette.ts";
import { createSounds, type Sounds } from "./sounds.ts";
import { createFeedback } from "./feedback.ts";
import { comet } from "./style/comet.ts";
import { Lights, type LightsInput } from "./style/lights.ts";
import { Trail } from "./style/trail.ts";
import type { Cabinet } from "./cabinet.ts";
import type { Decor } from "./style/types.ts";
import {
  backglassAt,
  CONTROLS_AT,
  CONTROLS_TURN,
  PAGE_CAMERA_PITCH,
  TABLE_AT,
} from "./placement.ts";

/**
 * The scene: the chosen machine on its cabinet in front of the player, the
 * backglass standing past its far end and the control panel floating beside
 * it.
 *
 * Everything built from a machine is the cabinet (`useCabinet`): the table,
 * the game, the style's lights and tail, the noises' and rumble's feedback
 * and the meshes. The panel's table setting chooses the machine, and a new
 * choice disposes the cabinet and builds the next, with a new game in the
 * `off` phase. What is not a machine's stays: the settings, the sounds, the
 * two panels, the keys and the controllers. The panels read the cabinet
 * standing now, and stay mounted across a change, so neither blinks out.
 * The panel's buttons, the keys and the controllers speak to the cabinet's
 * `Actions` through `forwardActions`, which says what a hold taken across a
 * change does. A machine's decor is built once, the first time its table
 * stands, and kept for when the player comes back to it.
 *
 * The cabinet's loop joins its parts. Once a frame it charges the plunger by
 * the time passed, steps the table by the same, and hands the game what the
 * table reports: a hit to score, and to light if it was a bumper or a
 * slingshot, the drain to spend a ball on, and hands `feedback.ts` the same,
 * for the noises and the controllers' rumble. The style's `Lights` take the
 * same with where the ball is, and its `Trail` where the ball is; a frame
 * whose ball the table put somewhere by hand (`Table.placements`), at the
 * drain or for a new game, resets both.
 */
const App = effectsOnly((ctx: WeakKey) => {
  const diagnostics = createDiagnostics({ place: "above" });
  const settings = createSettings();
  // The ears ride the camera, which is where the head is on the page and in
  // a session alike.
  const listener = new THREE.AudioListener();
  const sounds = createSounds(listener, () => settings.volume);
  /** The session presenting, for the controllers' motors; null on the page. */
  let presenting: XRSession | null = null;

  /** The cabinet standing now, or none while one gives way to the next. */
  const current = Signal.of<Cabinet | null>(null);
  const actions = forwardActions(() => current.peek()?.actions);
  const controllers = new ControllerInput(actions);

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
      presenting = session;
      onCleanup(() => {
        presenting = null;
      });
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
        camera.position.set(0, 0, 0);
        camera.rotation.set(PAGE_CAMERA_PITCH, 0, 0);
      }
    }),
    effects(() => {
      onCleanup(bindKeys(actions));
    }),
    effects(() => {
      useEffects(getCamera(ctx), [children($(listener))]);
    }),
    // The cabinet, built afresh whenever the panel chooses another table.
    effects(() => {
      const cabinet = useCabinet(ctx, TABLES[settings.table], settings, sounds, () => presenting);
      current.set(cabinet);
      onCleanup(() => current.set(null));
    }),
    children(
      Backdrop(palette.backdrop),
      mouse(ctx),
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
          const cabinet = current.get();
          if (cabinet) {
            o.position.set(...backglassAt(cabinet.machine));
          }
        }),
        children(Backglass(ctx, () => current.get())),
      ]),
      $(new THREE.Group(), [
        effects((o) => {
          o.position.set(...CONTROLS_AT);
          o.rotation.set(...CONTROLS_TURN);
        }),
        children(
          Controls(ctx, () => current.get()?.game.state.pull ?? 0, actions, settings, diagnostics),
        ),
      ]),
    ),
  ]);
});

/** Each machine's decor, built the first time its table stands. */
const decors = new WeakMap<Machine, Decor>();

function decorOf(machine: Machine): Decor {
  let decor = decors.get(machine);
  if (!decor) {
    decor = comet(machine);
    decors.set(machine, decor);
  }
  return decor;
}

/**
 * Build everything that is a machine's into the scene, for as long as the
 * effect calling this lasts: the table and its game, the loop that steps
 * them, and the table drawn.
 */
function useCabinet(
  ctx: WeakKey,
  machine: Machine,
  settings: Settings,
  sounds: Sounds,
  presenting: () => XRSession | null,
): Cabinet {
  const table = new Table(machine);
  onCleanup(() => table.dispose());
  const game = new Game(table, machine.balls);
  const actions = createControls(game, table);
  const lamps = createLamps(machine);
  const decor = decorOf(machine);
  const lights = new Lights(decor.lamps, machine.ballRadius);
  const trail = decor.tail ? new Trail(decor.tail, machine.ballRadius) : null;
  const feedback = createFeedback(machine, sounds, settings);

  useEffects(getScene(ctx), [
    // The knobs, handed to the table whenever one is turned.
    effects(() => {
      table.setSpeed(settings.speed);
    }),
    effects(() => {
      table.setWallBounce(settings.wallBounce);
    }),
    effects(() => {
      let last: number | undefined;
      const ball: BallPose = { x: 0, y: 0, z: 0 };
      const ballAt: [number, number] = [0, 0];
      // One input for the lights, written each frame, so nothing is
      // allocated for them.
      const toLights: LightsInput = {
        dt: 0,
        ball: ballAt,
        live: false,
        hits: [],
        placed: false,
        flippers: [null, null],
      };
      let placements = table.placements;
      useFrame(ctx, (time) => {
        // The first frame has no length, and a frame after a long pause, the
        // tab hidden say, counts for no more than the table will step.
        const dt = last === undefined ? 0 : Math.min((time - last) / 1000, MAX_FRAME);
        last = time;
        game.tick(dt);
        const result = table.step(dt);
        for (const hit of result.hits) {
          game.hit(hit.score);
          if (hit.kind === "bumper" || hit.kind === "slingshot") {
            lamps[hit.kind].flash(hit.index, time);
          }
        }
        if (result.drained) {
          game.drained();
        }
        feedback.frame(result, presenting());
        table.readBall(ball);
        ballAt[0] = ball.x;
        ballAt[1] = -ball.z;
        // The drain and a new game both put the ball back by hand, in this
        // frame or between the last one and this.
        const placed = table.placements !== placements;
        placements = table.placements;
        toLights.dt = dt;
        toLights.live = game.state.phase === "live";
        toLights.hits = result.hits;
        toLights.placed = placed;
        toLights.flippers = result.flippers;
        lights.frame(toLights);
        if (placed) {
          trail?.reset();
        }
        trail?.frame(ballAt, dt);
      });
    }),
    children(
      $(new THREE.Group(), [
        effects((o) => {
          o.position.set(...TABLE_AT);
        }),
        children(TableView(ctx, table, decor, lights, trail, lamps, sounds.object)),
      ]),
    ),
  ]);
  return { machine, game, actions };
}

export default App;
