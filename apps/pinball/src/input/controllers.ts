import type { Actions } from "./actions.ts";

/**
 * The controllers, read off their gamepads once a frame: the trigger of the
 * hand on each side is that side's flipper, a grip is the plunger, and the
 * lower face button (A or X) starts a game and the upper one (B or Y) opens
 * the menu. Each is reported on the frame it changes and not again, so a
 * trigger held across a hundred frames is one press and one release.
 *
 * The trigger is also what a ray presses a button with. A trigger pulled with
 * its hand's ray on one of the deck's buttons (`onButton`) is that button's
 * press and moves no flipper, until it is let go and pulled again: otherwise
 * the right hand pressing Left, or Plunger, would flip the right flipper too.
 * Where the ray goes while the trigger is held changes nothing.
 *
 * A source can go while a button is down, when a controller sleeps or loses
 * tracking or the hands take over from it, and it then sends no release of
 * its own: what it held is dropped for it, on the first poll it is missing
 * from, a flipper lowered and a grip's pull dropped rather than shot. A
 * session that ends is the same for every source at once, and `release()`,
 * called as it ends, drops everything held, so that the page and the next
 * session start from nothing. Each source holds as itself.
 *
 * The poll runs in the headset's frame loop and allocates nothing but in
 * `onButton`, which is asked once for each press of a trigger: a source's
 * buttons are written into the one record kept for it, and the records are
 * walked with `forEach` rather than an iterator.
 */

/** The buttons, by their place in a WebXR gamepad's `buttons`. */
const TRIGGER = 0;
const GRIP = 1;
const FACE = 4;
const UPPER_FACE = 5;

interface Pressed {
  trigger: boolean;
  /** Whether the trigger's press raised the flipper, for its release to lower. */
  flipping: boolean;
  grip: boolean;
  face: boolean;
  upperFace: boolean;
  /** The poll that last found the source. */
  seen: number;
}

export class ControllerInput {
  private readonly pressed = new Map<XRInputSource, Pressed>();
  private frame = 0;

  /** `onButton` says whether a source's ray is on a button it would press. */
  constructor(
    private readonly actions: Actions,
    private readonly onButton: (source: XRInputSource) => boolean,
  ) {}

  poll(session: XRSession): void {
    this.frame += 1;
    const sources = session.inputSources;
    for (let i = 0; i < sources.length; i++) {
      const source = sources[i];
      const buttons = source.gamepad?.buttons;
      if (!buttons) {
        continue;
      }
      let state = this.pressed.get(source);
      if (!state) {
        state = {
          trigger: false,
          flipping: false,
          grip: false,
          face: false,
          upperFace: false,
          seen: 0,
        };
        this.pressed.set(source, state);
      }
      state.seen = this.frame;
      this.update(
        source,
        state,
        buttons[TRIGGER]?.pressed ?? false,
        buttons[GRIP]?.pressed ?? false,
        buttons[FACE]?.pressed ?? false,
        buttons[UPPER_FACE]?.pressed ?? false,
      );
    }
    this.pressed.forEach(this.letGoIfGone);
  }

  /** Let go of everything every source holds, and forget the sources. */
  release(): void {
    this.frame += 1;
    this.pressed.forEach(this.letGoIfGone);
  }

  private readonly letGoIfGone = (state: Pressed, source: XRInputSource): void => {
    if (state.seen !== this.frame) {
      this.update(source, state, false, false, false, false, true);
      this.pressed.delete(source);
    }
  };

  /**
   * Take the buttons as the source's, acting on what changed; `lost` when
   * the source has gone rather than let go.
   */
  private update(
    source: XRInputSource,
    state: Pressed,
    trigger: boolean,
    grip: boolean,
    face: boolean,
    upperFace: boolean,
    lost = false,
  ): void {
    if (trigger !== state.trigger && source.handedness !== "none") {
      const flipping = trigger && !this.onButton(source);
      if (flipping !== state.flipping) {
        this.actions.flipper(source.handedness === "left" ? 0 : 1, flipping, source);
        state.flipping = flipping;
      }
    }
    if (grip !== state.grip) {
      this.actions.plunger(grip ? "pull" : lost ? "drop" : "shoot", source);
    }
    if (face && !state.face) {
      this.actions.newGame();
    }
    if (upperFace && !state.upperFace) {
      this.actions.menu();
    }
    state.trigger = trigger;
    state.grip = grip;
    state.face = face;
    state.upperFace = upperFace;
  }
}
