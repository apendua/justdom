import { batch, store } from "justdom-signal";
import type { Actions } from "../input/actions.ts";
import type { Controls } from "./controls.ts";
import type { Phase } from "./Game.ts";

/**
 * The menu's rules, apart from the panel that draws it (`components/Menu.ts`).
 *
 * The menu is open whenever no game is being played: as the app starts, with
 * a game over, and with a game ended from it. Closed therefore means playing,
 * and open with a game still on means paused.
 *
 * A pause does two things:
 *
 * - **It stops the clock.** The ball, its tail, the flippers where they are in
 *   their swing and every lamp on the playfield stay as they are, and go on
 *   from there afterwards. `cabinet.ts` does this, by `paused`. What a theme
 *   has turning stops too, by the same `paused`, in `TurningView.ts`, since a
 *   CSS animation turns it and not the loop.
 * - **It drops every hold**, as it opens the menu. A plunger being pulled goes
 *   back without a shot and its charge is lost, and a raised flipper falls
 *   once the clock runs again.
 *
 * The inputs, for the menu open and closed:
 *
 * - **A flipper, the plunger or a nudge** reaches the cabinet while the menu is
 *   closed and is nothing while it is open. A button held across the pause has
 *   to be let go and pressed again.
 * - **New game** starts one, from the first ball, and closes the menu. While a
 *   game is paused it carries on with that one instead, so the key that
 *   starts a game never throws one away from behind the menu. `restart` is the
 *   way to do that.
 * - **Menu** opens it on its first tab, and closes it if there is a paused
 *   game to go back to. With no game on it only goes to the first tab. Unless
 *   it closes, it is back in its place, wherever the player had moved it.
 */

export type MenuTab = "game" | "settings" | "controls";

/** What the menu needs of the cabinet standing now. */
export interface MenuTarget {
  game: { readonly state: { readonly phase: Phase }; start(): void; end(): void };
  controls: Controls;
}

export interface MenuState {
  open: boolean;
  tab: MenuTab;
}

export class Menu implements Actions {
  readonly state: MenuState = store<MenuState>({ open: true, tab: "game" });

  /** `place` puts the menu back in its place, if the player has moved it. */
  constructor(
    private readonly target: () => MenuTarget,
    private readonly place: () => void,
  ) {}

  /** Whether a game stands still behind the menu. */
  get paused(): boolean {
    return this.state.open && this.playing;
  }

  private get playing(): boolean {
    const { phase } = this.target().game.state;
    return phase === "ready" || phase === "live";
  }

  flipper: Actions["flipper"] = (side, held, by) => {
    if (!this.state.open) {
      this.target().controls.flipper(side, held, by);
    }
  };

  plunger: Actions["plunger"] = (action, by) => {
    if (!this.state.open) {
      this.target().controls.plunger(action, by);
    }
  };

  nudge: Actions["nudge"] = (way) => {
    if (!this.state.open) {
      this.target().controls.nudge(way);
    }
  };

  newGame(): void {
    if (this.paused) {
      this.state.open = false;
    } else {
      this.restart();
    }
  }

  menu(): void {
    if (this.paused) {
      this.state.open = false;
    } else {
      this.show();
    }
  }

  /** Start a game afresh, whether or not one is on. */
  restart(): void {
    batch(() => {
      this.target().game.start();
      this.state.open = false;
    });
  }

  /** Give the game up and choose what to play next. */
  endGame(): void {
    batch(() => {
      this.target().game.end();
      this.state.tab = "game";
    });
  }

  /**
   * Open on the first tab, in its place, letting go of whatever the player
   * holds.
   */
  show(): void {
    batch(() => {
      this.place();
      this.target().controls.letGo();
      this.state.open = true;
      this.state.tab = "game";
    });
  }
}
