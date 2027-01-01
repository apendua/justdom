import type { ControllerHandle } from "justdom-three";

/**
 * Whether the deck of buttons is out on the cabinet's near edge.
 *
 * On the page it is, whenever the menu is not. In a session the controllers do
 * all that its buttons do, so it is put away, unless the player's bare hands
 * are tracked: a pinch is a trigger, but a hand has no grip to pull the
 * plunger with, and without the deck it could not start a ball.
 */
export function deckIsOut(
  menuOpen: boolean,
  inSession: boolean,
  hands: readonly Pick<ControllerHandle, "tracked">[],
): boolean {
  return !menuOpen && (!inSession || hands.some(({ tracked }) => tracked() === "hand"));
}
