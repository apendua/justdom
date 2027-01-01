import { onCleanup } from "justdom-signal";
import { createLamps, type TableLamps } from "./components/TableView.ts";
import { createFeedback, type Feedback } from "./feedback.ts";
import { Banks } from "./game/Banks.ts";
import { type Controls, createControls } from "./game/controls.ts";
import { Game } from "./game/Game.ts";
import { Pickups } from "./game/Pickups.ts";
import type { Machine } from "./machine/types.ts";
import { type BallPose, MAX_FRAME, Table, type Target } from "./physics/table.ts";
import { PlungerRod } from "./plunger.ts";
import type { Settings } from "./settings.ts";
import { Shake } from "./shake.ts";
import type { Sounds } from "./sounds.ts";
import { Lights, type LightsInput } from "./style/lights.ts";
import { dress, type ThemeId, THEMES } from "./style/themes.ts";
import { Trail } from "./style/trail.ts";
import type { Decor } from "./style/types.ts";

/**
 * Everything built from one machine and theme but its meshes: the table under
 * Rapier, the game and its controls, the coins and drones that turn up, the
 * playfield's lights and tail, and the noises' and rumble's feedback.
 * `TableView` draws it.
 */
export interface Cabinet {
  machine: Machine;
  decor: Decor;
  table: Table;
  game: Game;
  controls: Controls;
  pickups: Pickups;
  banks: Banks;
  lamps: TableLamps;
  lights: Lights;
  trail: Trail;
  feedback: Feedback;
  /** The cabinet's own movement under a nudge, which `TableView` draws. */
  shake: Shake;
  /** Where the plunger's rod stands, which `TableView` draws. */
  rod: PlungerRod;
}

/** What a tilted table has for the ball to meet. */
const NO_TARGETS: readonly Target[] = [];

/** Each machine's decor in each theme, built the first time it is asked for. */
const decors = new WeakMap<Machine, Partial<Record<ThemeId, Decor>>>();

export function decorOf(machine: Machine, theme: ThemeId): Decor {
  let dressed = decors.get(machine);
  if (!dressed) {
    dressed = {};
    decors.set(machine, dressed);
  }
  return (dressed[theme] ??= dress(machine, THEMES[theme]));
}

/**
 * Build a machine's cabinet in a theme, for as long as the computation
 * calling this stands.
 */
export function createCabinet(
  machine: Machine,
  theme: ThemeId,
  sounds: Sounds,
  settings: Settings,
): Cabinet {
  const table = new Table(machine);
  onCleanup(() => table.dispose());
  const game = new Game(table, machine.balls);
  const decor = decorOf(machine, theme);
  const pickups = new Pickups(decor.field, (kind) =>
    kind === "coin" ? settings.coins : settings.drones,
  );
  return {
    machine,
    decor,
    table,
    game,
    controls: createControls(game, table),
    pickups,
    banks: new Banks(machine.standUps),
    lamps: createLamps(machine),
    lights: new Lights(decor.lamps, machine.ballRadius),
    trail: new Trail(decor.theme.tail, machine.ballRadius),
    feedback: createFeedback(machine, sounds, settings),
    shake: new Shake(),
    rod: new PlungerRod(),
  };
}

/**
 * The cabinet's loop, to call once a frame with the frame's time in ms. It
 * charges the plunger by the time passed, steps the table by the same, and
 * hands the game what the table reports: a hit to score, and to light if it
 * was a bumper or a slingshot, and the drain to spend a ball on. `feedback.ts`
 * takes the same, for the noises and the controllers' rumble, and is told of a
 * tilt on the frame after the nudge that caused it. A nudge moves the `Shake`,
 * and the charge and the shot move the plunger's rod.
 * The coins and drones (`game/Pickups.ts`) go on after it, by the game's phase,
 * and the table has none for the ball to meet while it is tilted. The `Lights`
 * take it with where the ball is, and its `Trail` where the ball is; a frame
 * whose ball the table put somewhere by hand (`Table.placements`), at the
 * drain or for a new game, resets both.
 *
 * While `paused` says so no time passes, by the pause's rule in
 * `game/menu.ts`: every count here goes by the frame's `dt`, which is 0.
 */
export function cabinetLoop(
  { machine, table, game, pickups, banks, lamps, lights, trail, feedback, shake, rod }: Cabinet,
  paused: () => boolean,
  presenting: () => XRSession | null,
): (time: number) => void {
  let last: number | undefined;
  const ball: BallPose = { x: 0, y: 0, z: 0 };
  const ballAt: [number, number] = [0, 0];
  // One input for the lights, written each frame, so nothing is allocated for
  // them.
  const toLights: LightsInput = {
    dt: 0,
    ball: ballAt,
    raised: false,
    live: false,
    tilted: false,
    hits: [],
    placed: false,
    targets: banks.levels,
    flippers: [null, null],
  };
  let placements = table.placements;
  // A cabinet stands untilted when its loop is built. Reading that off the
  // game's state here would have the effect that builds the loop build another
  // at every tilt, and the new one would miss it.
  let tilted = false;
  return (time) => {
    // The first frame has no length, and a frame after a long pause, the tab
    // hidden say, counts for no more than the table will step.
    const dt = last === undefined || paused() ? 0 : Math.min((time - last) / 1000, MAX_FRAME);
    last = time;
    game.tick(dt);
    lamps.bumper.tick(dt);
    lamps.slingshot.tick(dt);
    table.setTargets(game.state.tilted ? NO_TARGETS : pickups.targets);
    const result = table.step(dt);
    for (const hit of result.hits) {
      game.hit(hit.score);
      if (hit.kind === "bumper" || hit.kind === "slingshot") {
        lamps[hit.kind].flash(hit.index);
      } else if (hit.kind === "standUp" && game.state.phase === "live" && !game.state.tilted) {
        const bonus = banks.hit(hit.index);
        if (bonus > 0) {
          game.hit(bonus);
          feedback.bank(hit.index, presenting());
        }
      }
    }
    if (result.drained) {
      game.drained();
    }
    feedback.frame(result, presenting());
    if (game.state.tilted !== tilted) {
      tilted = !tilted;
      if (tilted) {
        banks.reset();
        feedback.tilt(presenting());
      }
    }
    if (result.nudged) {
      shake.push(result.nudged);
    }
    shake.tick(dt);
    rod.tick(dt, game.state.pulling ? game.state.pull : null, result.launched);
    table.readBall(ball);
    ballAt[0] = ball.x;
    ballAt[1] = -ball.z;
    pickups.frame(dt, game.state.phase, game.state.ball, ballAt, game.state.tilted);
    // The drain and a new game both put the ball back by hand, in this frame
    // or between the last one and this.
    const placed = table.placements !== placements;
    placements = table.placements;
    if (placed) {
      banks.reset();
    }
    banks.tick(dt);
    toLights.dt = dt;
    toLights.raised = table.ballRaised();
    toLights.live = game.state.phase === "live" && !game.state.tilted;
    toLights.tilted = game.state.tilted;
    toLights.hits = result.hits;
    toLights.placed = placed;
    toLights.flippers = result.flippers;
    lights.frame(toLights);
    if (placed) {
      trail.reset();
    }
    trail.frame(ballAt, dt, Math.max(0, ball.y - machine.ballRadius));
  };
}
