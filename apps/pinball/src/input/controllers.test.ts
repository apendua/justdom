import { describe, expect, it } from "vitest";
import { createControls } from "../game/controls.ts";
import { Game } from "../game/Game.ts";
import { fakeTable, recorder } from "../test/fakes.ts";
import { ControllerInput } from "./controllers.ts";

/** A controller with its trigger, grip and two face buttons, all up. */
function controller(handedness: XRHandedness) {
  const buttons = [false, false, false, false, false, false];
  const source = {
    handedness,
    gamepad: { buttons: buttons.map((pressed) => ({ pressed })), axes: [0, 0, 0, 0] },
    toString: () => handedness,
  };
  const press = (index: number, pressed: boolean) => {
    source.gamepad.buttons[index].pressed = pressed;
  };
  return {
    source: source as unknown as XRInputSource,
    trigger: (pressed: boolean) => press(0, pressed),
    grip: (pressed: boolean) => press(1, pressed),
    face: (pressed: boolean) => press(4, pressed),
    upperFace: (pressed: boolean) => press(5, pressed),
    stick: (x: number, y: number) => {
      source.gamepad.axes = [0, 0, x, y];
    },
  };
}

function session(...sources: XRInputSource[]): XRSession {
  return { inputSources: sources } as unknown as XRSession;
}

/** Every ray clear of the deck, as while playing by the triggers alone. */
const offButtons = () => false;

describe("the controllers", () => {
  it("report a trigger on the frame it changes, for the hand's side, as the source", () => {
    const actions = recorder();
    const input = new ControllerInput(actions, offButtons);
    const right = controller("right");
    const xr = session(right.source);
    input.poll(xr);
    right.trigger(true);
    input.poll(xr);
    input.poll(xr);
    right.trigger(false);
    input.poll(xr);
    expect(actions.calls).toEqual(["flipper 1 true by right", "flipper 1 false by right"]);
  });

  it("flip nothing with a trigger that presses a button, until it is pulled again", () => {
    const actions = recorder();
    const left = controller("left");
    const right = controller("right");
    let aimed: XRInputSource | null = right.source;
    const input = new ControllerInput(actions, (source) => source === aimed);
    const xr = session(left.source, right.source);
    input.poll(xr);
    right.trigger(true);
    left.trigger(true);
    input.poll(xr);
    // The other hand's trigger is still its flipper.
    expect(actions.calls).toEqual(["flipper 0 true by left"]);
    // The ray slides off the button with the trigger still down.
    aimed = null;
    input.poll(xr);
    right.trigger(false);
    input.poll(xr);
    expect(actions.calls).toHaveLength(1);
    right.trigger(true);
    input.poll(xr);
    expect(actions.calls.slice(1)).toEqual(["flipper 1 true by right"]);
  });

  it("lower a flipper whose ray came onto a button while it was up", () => {
    const actions = recorder();
    const right = controller("right");
    let aimed = false;
    const input = new ControllerInput(actions, () => aimed);
    const xr = session(right.source);
    right.trigger(true);
    input.poll(xr);
    aimed = true;
    input.poll(xr);
    right.trigger(false);
    input.poll(xr);
    expect(actions.calls).toEqual(["flipper 1 true by right", "flipper 1 false by right"]);
  });

  it("pull on a grip closing and shoot on it opening", () => {
    const actions = recorder();
    const input = new ControllerInput(actions, offButtons);
    const left = controller("left");
    const xr = session(left.source);
    left.grip(true);
    input.poll(xr);
    left.grip(false);
    input.poll(xr);
    expect(actions.calls).toEqual(["plunger pull by left", "plunger shoot by left"]);
  });

  it("start a game on the face button's press alone", () => {
    const actions = recorder();
    const input = new ControllerInput(actions, offButtons);
    const left = controller("left");
    const xr = session(left.source);
    left.face(true);
    input.poll(xr);
    input.poll(xr);
    left.face(false);
    input.poll(xr);
    expect(actions.calls).toEqual(["new game"]);
  });

  it("drop what a source held when it goes", () => {
    const actions = recorder();
    const input = new ControllerInput(actions, offButtons);
    const left = controller("left");
    const right = controller("right");
    left.trigger(true);
    right.grip(true);
    input.poll(session(left.source, right.source));
    expect(actions.calls).toEqual(["flipper 0 true by left", "plunger pull by right"]);
    // Both go to sleep: the left with its trigger down, the right mid-pull.
    input.poll(session());
    expect(actions.calls.slice(2)).toEqual(["flipper 0 false by left", "plunger drop by right"]);
  });

  it("drop everything when the session ends, and start the next from nothing", () => {
    const actions = recorder();
    const input = new ControllerInput(actions, offButtons);
    const right = controller("right");
    right.grip(true);
    right.trigger(true);
    input.poll(session(right.source));
    input.release();
    expect(actions.calls).toEqual([
      "flipper 1 true by right",
      "plunger pull by right",
      "flipper 1 false by right",
      "plunger drop by right",
    ]);
    // A new session with a new controller, nothing down: nothing is said.
    input.poll(session(controller("right").source));
    expect(actions.calls).toHaveLength(4);
  });

  it("shoot on the last grip to open, through the app's own controls", () => {
    // The app's wiring, not a recorder: the rule that one grip opening does
    // not shoot while the other is closed lives in `createControls`.
    const table = fakeTable();
    const game = new Game(table, 3, () => 0);
    game.start();
    table.calls.length = 0;
    const input = new ControllerInput(createControls(game, table), offButtons);
    const left = controller("left");
    const right = controller("right");
    const xr = session(left.source, right.source);
    left.grip(true);
    input.poll(xr);
    right.grip(true);
    input.poll(xr);
    left.grip(false);
    input.poll(xr);
    expect(game.state.pulling).toBe(true);
    expect(table.calls).toEqual([]);
    right.grip(false);
    input.poll(xr);
    expect(game.state.pulling).toBe(false);
    expect(table.calls[0]).toMatch(/^launch/);
  });

  it("open the menu once for a press of the upper face button", () => {
    const actions = recorder();
    const input = new ControllerInput(actions, offButtons);
    const left = controller("left");
    const xr = session(left.source);
    left.upperFace(true);
    input.poll(xr);
    input.poll(xr);
    expect(actions.calls).toEqual(["menu"]);
  });

  it("nudge once for each flick of a thumbstick, the way it is pushed", () => {
    const actions = recorder();
    const input = new ControllerInput(actions, offButtons);
    const left = controller("left");
    const xr = session(left.source);
    const push = (x: number, y: number) => {
      left.stick(x, y);
      input.poll(xr);
    };
    push(0.5, 0);
    expect(actions.calls).toEqual([]);
    push(-0.9, 0.2);
    push(-1, 0);
    // Not back at rest yet, so this is the same push.
    push(-0.5, 0);
    push(-1, 0);
    expect(actions.calls).toEqual(["nudge left"]);
    push(0, 0);
    push(0.8, 0);
    push(0, 0);
    push(0.1, -0.9);
    push(0, 0);
    push(0, 0.9);
    expect(actions.calls).toEqual(["nudge left", "nudge right", "nudge up"]);
  });
});
