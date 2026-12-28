import type { Game } from "./game/Game.ts";
import type { Actions } from "./input/actions.ts";
import type { Machine } from "./machine/types.ts";

/**
 * What the rest of the app reaches of the cabinet standing now: the table
 * the player chose, built by `App.ts` from its machine. The panels read it
 * and the inputs act on it.
 */
export interface Cabinet {
  machine: Machine;
  game: Game;
  actions: Actions;
}
