import type { Actions } from "./actions.ts";

/**
 * The keys, for a page without a headset and for the emulator: the two shift
 * keys are the flippers, as they are on every desktop pinball since the
 * nineties, with Z and / for a keyboard where a shift is awkward, space is
 * the plunger, X, B and the full stop nudge the table left, up and right, a
 * thumb's or a finger's reach from the flippers, enter or N starts a game, and
 * escape or P opens the menu. The emulator's dev UI drives its controllers from
 * WASD, the arrows and Q/E/R, so none of those are taken.
 */
export const KEYS = {
  left: ["ShiftLeft", "KeyZ"],
  right: ["ShiftRight", "Slash"],
  plunger: ["Space"],
  nudgeLeft: ["KeyX"],
  nudgeUp: ["KeyB"],
  nudgeRight: ["Period"],
  newGame: ["Enter", "KeyN"],
  menu: ["Escape", "KeyP"],
} as const;

type Code = (typeof KEYS)[keyof typeof KEYS][number];

/** What each key is called on the guide. */
const LABELS: Record<Code, string> = {
  ShiftLeft: "Left Shift",
  KeyZ: "Z",
  ShiftRight: "Right Shift",
  Slash: "/",
  Space: "Space",
  KeyX: "X",
  KeyB: "B",
  Period: "Period",
  Enter: "Enter",
  KeyN: "N",
  Escape: "Esc",
  KeyP: "P",
};

/** The keys of one binding, named for a reader: `Left Shift, Z`. */
export function keyLabels(codes: readonly Code[]): string {
  return codes.map((code) => LABELS[code]).join(", ");
}

/** What happened to a key: pressed, let go, or lost with the focus. */
type Change = "down" | "up" | "lost";

/**
 * Listen on `target` until the returned function is called. A key held when
 * the window loses focus is dropped, since its `keyup` goes to whatever took
 * the focus and never arrives here; each key holds as itself, by its code.
 */
export function bindKeys(actions: Actions, target: EventTarget = window): () => void {
  const held = new Set<string>();
  /** Act on what happened to `code`; whether it is one of ours. */
  const act = (code: string, change: Change): boolean => {
    const down = change === "down";
    if (KEYS.left.some((key) => key === code)) {
      actions.flipper(0, down, code);
    } else if (KEYS.right.some((key) => key === code)) {
      actions.flipper(1, down, code);
    } else if (KEYS.plunger.some((key) => key === code)) {
      actions.plunger(down ? "pull" : change === "up" ? "shoot" : "drop", code);
    } else if (KEYS.nudgeLeft.some((key) => key === code)) {
      if (down) {
        actions.nudge("left");
      }
    } else if (KEYS.nudgeUp.some((key) => key === code)) {
      if (down) {
        actions.nudge("up");
      }
    } else if (KEYS.nudgeRight.some((key) => key === code)) {
      if (down) {
        actions.nudge("right");
      }
    } else if (KEYS.newGame.some((key) => key === code)) {
      if (down) {
        actions.newGame();
      }
    } else if (KEYS.menu.some((key) => key === code)) {
      if (down) {
        actions.menu();
      }
    } else {
      return false;
    }
    return true;
  };
  const onKey = (down: boolean) => (event: Event) => {
    const { code, repeat } = event as KeyboardEvent;
    if (repeat || (down && held.has(code)) || (!down && !held.has(code))) {
      return;
    }
    if (down) {
      held.add(code);
    } else {
      held.delete(code);
    }
    if (act(code, down ? "down" : "up")) {
      event.preventDefault();
    }
  };
  const onKeyDown = onKey(true);
  const onKeyUp = onKey(false);
  const onBlur = () => {
    for (const code of held) {
      act(code, "lost");
    }
    held.clear();
  };
  target.addEventListener("keydown", onKeyDown);
  target.addEventListener("keyup", onKeyUp);
  target.addEventListener("blur", onBlur);
  return () => {
    target.removeEventListener("keydown", onKeyDown);
    target.removeEventListener("keyup", onKeyUp);
    target.removeEventListener("blur", onBlur);
  };
}
