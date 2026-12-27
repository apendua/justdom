/** The handlers a button held by pointers is wired to. */
export interface PointerHold {
  down(event: PointerEvent): void;
  up(event: PointerEvent): void;
  lost(event: PointerEvent): void;
}

/**
 * A button held by each pointer that pressed it, for as long as that pointer
 * is on it: a press holds, a release lets go, and a pointer taken away
 * mid-press, as a ray that leaves the panel or a press that becomes a drag
 * is, loses its hold. Each pointer holds as itself, so in a session a second
 * ray passing over a held button takes nothing from the first, and a release
 * or a loss from a pointer that never pressed is nothing. `onHeld` is told
 * whether any pointer holds the button, for the button to light by.
 *
 * Apart from a component so that the rule can be run without a panel.
 */
export function pointerHold(
  press: (by: number) => void,
  release: (by: number, lost: boolean) => void,
  onHeld: (held: boolean) => void,
): PointerHold {
  const pointers = new Set<number>();
  const letGo = (lost: boolean) => (event: PointerEvent) => {
    if (!pointers.delete(event.pointerId)) {
      return;
    }
    onHeld(pointers.size > 0);
    release(event.pointerId, lost);
  };
  return {
    down(event) {
      pointers.add(event.pointerId);
      onHeld(true);
      press(event.pointerId);
    },
    up: letGo(false),
    lost: letGo(true),
  };
}
