import { Signal } from "justdom-signal";
import { SCREENS, type Screen } from "./placement";

/** How the screen is bent in a session. The menu changes it. */
export const screen = Signal.of<Screen>("Curved");

/** Go on to the next way of bending it, and from the last to the first. */
export function nextScreen(): void {
  const all = Object.keys(SCREENS) as Screen[];
  screen.set(all[(all.indexOf(screen.get()) + 1) % all.length]);
}
