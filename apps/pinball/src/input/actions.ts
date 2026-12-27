import type { Side } from "../physics/table.ts";

/**
 * What a player can do, whichever way they do it: the keys, the controllers
 * and the panel's buttons all drive this one interface, and the app answers
 * it with the table and the game.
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
  newGame(): void;
}

/**
 * An `Actions` that hands every call to the one `target` gives at the time of
 * the call, and drops it when there is none. The app's inputs speak through
 * one of these to the table standing now, so they outlive a change of table.
 * A hold taken on one target and let go after the change is let go into the
 * next, which never saw it taken. By `game/controls.ts`'s rule the new
 * table's flipper is then lowered, which it already is, and the plunger's
 * `shoot` from an input that never had it is nothing, so the new table
 * neither raises a flipper nor shoots.
 */
export function forwardActions(target: () => Actions | undefined): Actions {
  return {
    flipper: (side, held, by) => target()?.flipper(side, held, by),
    plunger: (action, by) => target()?.plunger(action, by),
    newGame: () => target()?.newGame(),
  };
}
