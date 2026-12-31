import type { Nudge, Side } from "../physics/table.ts";

/**
 * What a player can do, whichever way they do it: the keys, the controllers
 * and the buttons on the cabinet all drive this one interface, and
 * `game/menu.ts` answers it.
 *
 * A flipper and the plunger are held, and several inputs can hold one at
 * once, so each input names itself as `by` on every hold: a key by its code,
 * a controller by its source, a ray or the mouse by its pointer. What is
 * done with the holders is `game/controls.ts`'s rule.
 */
export type Holder = object | string | number;

/**
 * What an input does to the plunger: `pull` takes hold of it, `shoot` lets
 * go, and `drop` is a hold lost rather than let go, as a key's is when the
 * window loses focus or a controller's when it goes, which must not shoot.
 */
export type PlungerAction = "pull" | "shoot" | "drop";

export interface Actions {
  /** A flipper's button went down or came up for `by`. */
  flipper(side: Side, held: boolean, by: Holder): void;
  plunger(action: PlungerAction, by: Holder): void;
  /** Shove the cabinet, once for each press. */
  nudge(way: Nudge): void;
  /** Start a game, or carry on with one that is paused. */
  newGame(): void;
  /** Open the menu, which pauses a game, or close it again. */
  menu(): void;
}
