import { describe, expect, it } from "vitest";
import { recorder } from "../test/fakes.ts";
import { bindKeys, KEYS, keyLabels } from "./keyboard.ts";

function key(target: EventTarget, type: "keydown" | "keyup", code: string, repeat = false) {
  target.dispatchEvent(new KeyboardEvent(type, { code, repeat, cancelable: true }));
}

describe("the keys", () => {
  it("hold a flipper for as long as the key is down, once, as the key", () => {
    const actions = recorder();
    const target = new EventTarget();
    bindKeys(actions, target);
    key(target, "keydown", "ShiftLeft");
    key(target, "keydown", "ShiftLeft", true);
    key(target, "keyup", "ShiftLeft");
    key(target, "keyup", "ShiftLeft");
    expect(actions.calls).toEqual(["flipper 0 true by ShiftLeft", "flipper 0 false by ShiftLeft"]);
  });

  it("pull and shoot the plunger, and start a game on the press alone", () => {
    const actions = recorder();
    const target = new EventTarget();
    bindKeys(actions, target);
    key(target, "keydown", "Space");
    key(target, "keyup", "Space");
    key(target, "keydown", "KeyN");
    key(target, "keyup", "KeyN");
    expect(actions.calls).toEqual(["plunger pull by Space", "plunger shoot by Space", "new game"]);
  });

  it("open the menu on the press alone", () => {
    const actions = recorder();
    const target = new EventTarget();
    bindKeys(actions, target);
    for (const code of KEYS.menu) {
      key(target, "keydown", code);
      key(target, "keyup", code);
    }
    expect(actions.calls).toEqual(["menu", "menu"]);
  });

  it("drop what is held when the window loses focus", () => {
    const actions = recorder();
    const target = new EventTarget();
    bindKeys(actions, target);
    key(target, "keydown", "ShiftLeft");
    key(target, "keydown", "Space");
    target.dispatchEvent(new Event("blur"));
    expect(actions.calls).toEqual([
      "flipper 0 true by ShiftLeft",
      "plunger pull by Space",
      "flipper 0 false by ShiftLeft",
      "plunger drop by Space",
    ]);
    // Back on the page, the next press counts as a press.
    key(target, "keydown", "ShiftLeft");
    expect(actions.calls.at(-1)).toBe("flipper 0 true by ShiftLeft");
  });

  it("leave other keys to the page", () => {
    const actions = recorder();
    const target = new EventTarget();
    bindKeys(actions, target);
    const event = new KeyboardEvent("keydown", { code: "KeyW", cancelable: true });
    target.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(actions.calls).toEqual([]);
  });

  it("stop listening when unbound", () => {
    const actions = recorder();
    const target = new EventTarget();
    const unbind = bindKeys(actions, target);
    unbind();
    key(target, "keydown", "ShiftRight");
    expect(actions.calls).toEqual([]);
  });

  it("are named for the guide", () => {
    expect(keyLabels(KEYS.newGame)).toBe("Enter, N");
    expect(keyLabels(KEYS.left)).toBe("Left Shift, Z");
  });

  it("nudge the table once for each press", () => {
    const actions = recorder();
    const target = new EventTarget();
    bindKeys(actions, target);
    for (const code of [...KEYS.nudgeLeft, ...KEYS.nudgeUp, ...KEYS.nudgeRight]) {
      key(target, "keydown", code);
      key(target, "keydown", code, true);
      key(target, "keyup", code);
    }
    expect(actions.calls).toEqual(["nudge left", "nudge up", "nudge right"]);
  });
});
