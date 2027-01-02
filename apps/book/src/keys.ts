import type { Signal } from "justdom-signal";

/**
 * Have the arrow keys turn the book too, for a session in the emulator.
 *
 * @returns Stops it.
 */
export function followKeys(opening: Signal<number>): () => void {
  const turn = (event: KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (by) {
      // The book corrects an opening past either end.
      opening.set(opening.peek() + by);
    }
  };
  window.addEventListener("keydown", turn);
  return () => window.removeEventListener("keydown", turn);
}
