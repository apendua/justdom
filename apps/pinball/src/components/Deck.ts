import { component, effects, emit, on, type Op, set, store, withComputation } from "justdom-signal";
import { $, attr, children, renderText, style, text } from "justdom-core";
import { dom, getXRSession, KEY_ATTRIBUTE } from "justdom-three";
import type { Holder, PlungerAction } from "../input/actions.ts";
import type { Nudge, Side } from "../physics/table.ts";
import { PANEL_SCALE } from "../placement.ts";
import { pointerHold } from "./pointerHold.ts";
import { button, deck, gauge, holdButton, panel, trackFill } from "./styles.ts";

interface DeckProps {
  /** How far the plunger is pulled, from 0 to 1. */
  pull: number;
}

interface DeckEvents {
  flipper: { side: Side; held: boolean; by: Holder };
  plunger: { action: PlungerAction; by: Holder };
  nudge: Nudge;
}

/**
 * The buttons on the cabinet's near edge, in one row: the flippers and the
 * plunger, to hold, and an arrow for each way to nudge the table. A tracked
 * hand has no grip to pull and a phone has no keys, so with these the whole
 * game can be played by a ray, a mouse or a finger. Each finger and each ray
 * holds a button of its own, so both flippers can be up at once. The plunger's
 * button also shows how far it is pulled, whoever is pulling it. An arrow
 * nudges once for each press, as the finger lands.
 */
const Deck = component((ctx: WeakKey, operators: Op<DeckProps, DeckEvents>) => {
  const props = store<DeckProps, DeckEvents>({ pull: 0 }, operators);

  /**
   * A button held by pointers, by `pointerHold`'s rule, and lit while any
   * holds it. `attributes` go on it as well.
   */
  const hold = (
    label: string,
    press: (by: number) => void,
    release: (by: number, lost: boolean) => void,
    attributes: Record<string, string> = {},
    ...inside: Parameters<typeof children>
  ) => {
    const state = store({ held: false });
    const pointers = pointerHold(press, release, (held) => {
      state.held = held;
    });
    return $("button", [
      set("className", renderText`${button} ${holdButton}`),
      // A finger presses a key as it lands and holds it until it lifts, where
      // anything else is tapped as it lifts.
      attr({ type: "button", [KEY_ATTRIBUTE]: "", ...attributes }),
      attr("data-held", () => (state.held ? "" : undefined)),
      on("pointerdown", pointers.down),
      on("pointerup", pointers.up),
      on("pointercancel", pointers.lost),
      on("pointerleave", pointers.lost),
      effects(() => {
        // Run again as a session starts or ends, and by nothing a release reads.
        getXRSession(ctx);
        withComputation(null, pointers.letGo);
      }),
      children(text`${label}`, ...inside),
    ]);
  };

  const flipper = (label: string, side: Side) =>
    hold(
      label,
      (by) => emit(props, "flipper", { side, held: true, by }),
      (by) => emit(props, "flipper", { side, held: false, by }),
    );

  const nudge = (arrow: string, name: string, way: Nudge) =>
    hold(
      arrow,
      () => emit(props, "nudge", way),
      () => {},
      { "data-narrow": "", "aria-label": name },
    );

  return dom(
    ctx,
    $("div", [
      set("className", renderText`${panel} ${deck}`),
      children(
        nudge("◀", "Nudge left", "left"),
        flipper("Left", 0),
        hold(
          "Plunger",
          (by) => emit(props, "plunger", { action: "pull", by }),
          (by, lost) => emit(props, "plunger", { action: lost ? "drop" : "shoot", by }),
          {},
          $("div", [
            set("className", gauge),
            children(
              $("div", [
                set("className", trackFill),
                // A transform, since the plunger moves it every frame.
                style("transform", () => `scaleX(${props.pull})`),
              ]),
            ),
          ]),
        ),
        nudge("▲", "Nudge up the table", "up"),
        flipper("Right", 1),
        nudge("▶", "Nudge right", "right"),
      ),
    ]),
    [
      effects((o) => {
        o.scale.setScalar(PANEL_SCALE);
      }),
    ],
    // Only its buttons take a ray, so a trigger pulled between two of them is
    // still a flipper (`input/aim.ts`).
    { opaqueToRays: false },
  );
});

export default Deck;
