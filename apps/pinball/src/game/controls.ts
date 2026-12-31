import type { Holder, PlungerAction } from "../input/actions.ts";
import type { Nudge, Side } from "../physics/table.ts";
import type { Game } from "./Game.ts";

/** What the inputs do to one cabinet, once the menu has let them through. */
export interface Controls {
  flipper(side: Side, held: boolean, by: Holder): void;
  plunger(action: PlungerAction, by: Holder): void;
  nudge(way: Nudge): void;
  /** Lower the flippers, drop the plunger and forget who held them. */
  letGo(): void;
}

/**
 * A cabinet's `Controls`: what the inputs' holds do to the table and the game.
 * One rule for every control, stated here before its cases.
 *
 * A control is held by a set of holders, each input naming itself on every
 * hold. A flipper is raised while its set is not empty and lowered when it
 * empties; it does not matter which inputs are in it.
 *
 * The plunger's set is the inputs holding the pull the game is charging, so
 * it exists only while the game is pulling:
 *
 * - A `pull` while the game is not pulling asks the game. If the game takes
 *   it, the set starts with that input; if the game refuses it (the ball is
 *   out of the lane), nothing is held and nothing is remembered.
 * - A `pull` while the game is pulling joins the set.
 * - A `shoot` or a `drop` from an input in the set takes it out. The last
 *   `shoot` lets the game go, which shoots; the last `drop` cancels the
 *   charge and shoots nothing. From an input not in the set, either is
 *   nothing: it never had the plunger.
 * - When the game ends a pull itself, on a drain or a new game, the set is
 *   forgotten with it: the next `pull` from any input starts afresh, and a
 *   `shoot` from a former holder is nothing.
 *
 * A nudge is not held. It goes to the game, and one that tilts the table
 * empties both flippers' sets. While the table is tilted a hold on a flipper
 * is nothing, so a button held as the next ball comes has to be let go and
 * pressed again.
 *
 * `letGo` empties every set at once, as if each holder's hold had been lost,
 * which is what the menu opening does. A release that comes later, from an
 * input that held something then, is from an input in no set.
 *
 * So a grip resting closed while the ball is out never blocks the keys, two
 * grips shoot on the last to open, a key let go while a grip is closed
 * shoots nothing, and a session ending with a charged plunger drops the
 * charge rather than shooting into a game nobody is watching.
 */
export function createControls(
  game: Game,
  table: { setFlipper(side: Side, raised: boolean): void },
): Controls {
  const flippers: [Set<Holder>, Set<Holder>] = [new Set(), new Set()];
  const plunger = new Set<Holder>();
  const lowerFlippers = () => {
    flippers.forEach((holders, side) => {
      holders.clear();
      table.setFlipper(side as Side, false);
    });
  };
  return {
    flipper(side, held, by) {
      const holders = flippers[side];
      if (held && !game.state.tilted) {
        holders.add(by);
      } else {
        holders.delete(by);
      }
      table.setFlipper(side, holders.size > 0);
    },
    plunger(action, by) {
      if (!game.state.pulling) {
        plunger.clear();
      }
      switch (action) {
        case "pull":
          if (!game.state.pulling) {
            game.pull();
          }
          if (game.state.pulling) {
            plunger.add(by);
          }
          return;
        case "shoot":
          if (plunger.delete(by) && plunger.size === 0) {
            game.release();
          }
          return;
        case "drop":
          if (plunger.delete(by) && plunger.size === 0) {
            game.cancelPull();
          }
          return;
      }
    },
    nudge(way) {
      game.nudge(way);
      if (game.state.tilted) {
        lowerFlippers();
      }
    },
    letGo() {
      lowerFlippers();
      plunger.clear();
      game.cancelPull();
    },
  };
}
