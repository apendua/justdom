import { component, effects, store } from "justdom-signal";
import { dom } from "justdom-three";
import { $, attr, children, on, renderText, set, style, text } from "justdom-core";
import { diagnosticsButton, type DiagnosticsControls, dropdown } from "justdom-three-ui";
import { TABLE_IDS, TABLES } from "../machine/tables.ts";
import type { Actions } from "../input/actions.ts";
import { KEYS, keyLabels } from "../input/keyboard.ts";
import { LEVEL_RANGE, type Settings, SPEED_RANGE, WALL_BOUNCE_RANGE } from "../settings.ts";
import { Knob } from "./Knob.ts";
import { pointerHold } from "./pointerHold.ts";
import {
  button,
  card,
  controls,
  gauge,
  gaugeFill,
  guideKey,
  guideRow,
  guideText,
  holdButton,
  panelTitle,
  primaryButton,
  row,
  tablePicker,
} from "./styles.ts";

type HoldKey = "left" | "right" | "plunger";

/** A knob's setting from 0 to 1, as a whole percentage. */
const percent = (value: number) => `${Math.round(value * 100)}%`;

/**
 * The control panel: a New game button, the plunger and the two flippers as
 * buttons to hold, a picker for which table stands in front of the player,
 * two knobs for how the table plays, two for how loud it is and how hard the
 * controllers rumble, and a guide to the keys and the controller. The buttons
 * are for a ray or a mouse, so the whole game can be played from the panel
 * alone, and they say when they are down. `pull` is how far the standing
 * table's plunger is pulled, from 0 to 1, read reactively.
 */
const Controls = component(
  (
    ctx: WeakKey,
    pull: () => number,
    actions: Actions,
    settings: Settings,
    diagnostics: DiagnosticsControls,
  ) => {
    const held = store<Record<HoldKey, boolean>>({ left: false, right: false, plunger: false });

    /**
     * A button held by pointers, `pointerHold`'s rule, lit while any holds
     * it.
     */
    const hold = (
      key: HoldKey,
      label: string,
      press: (by: number) => void,
      release: (by: number, lost: boolean) => void,
    ) => {
      const pointers = pointerHold(press, release, (isHeld) => {
        held[key] = isHeld;
      });
      return $("div", [
        set("className", holdButton),
        attr("data-held", () => (held[key] ? "" : undefined)),
        on("pointerdown", pointers.down),
        on("pointerup", pointers.up),
        on("pointercancel", pointers.lost),
        on("pointerleave", pointers.lost),
        children(text`${label}`),
      ]);
    };

    const guide = (key: string, what: string) =>
      $("div", [
        set("className", guideRow),
        children(
          $("div", [set("className", guideKey), children(text`${key}`)]),
          $("div", [set("className", guideText), children(text`${what}`)]),
        ),
      ]);

    return dom(
      ctx,
      $("div", [
        set("className", renderText`${card} ${controls}`),
        children(
          $("div", [set("className", panelTitle), children(text`Play`)]),
          $("div", [
            set("className", primaryButton),
            on("click", () => actions.newGame()),
            children(text`New game`),
          ]),
          hold(
            "plunger",
            "Plunger: hold, then let go",
            (by) => actions.plunger("pull", by),
            (by, lost) => actions.plunger(lost ? "drop" : "shoot", by),
          ),
          $("div", [
            set("className", gauge),
            children(
              $("div", [
                set("className", gaugeFill),
                style("width", () => `${Math.round(pull() * 100)}%`),
              ]),
            ),
          ]),
          $("div", [
            set("className", row),
            children(
              hold(
                "left",
                "Left flipper",
                (by) => actions.flipper(0, true, by),
                (by) => actions.flipper(0, false, by),
              ),
              hold(
                "right",
                "Right flipper",
                (by) => actions.flipper(1, true, by),
                (by) => actions.flipper(1, false, by),
              ),
            ),
          ]),
          $("div", [set("className", panelTitle), children(text`Table`)]),
          dropdown({
            options: TABLE_IDS.map((id) => ({ value: id, label: TABLES[id].name })),
            selected: () => settings.table,
            onSelect: (id) => {
              settings.table = id;
            },
            classes: tablePicker,
          }),
          $("div", [
            set("className", row),
            children(
              Knob({
                name: "Ball speed",
                range: SPEED_RANGE,
                format: (value) => `${value.toFixed(1)}×`,
                get: () => settings.speed,
                set: (value) => {
                  settings.speed = value;
                },
              }),
              Knob({
                name: "Wall bounce",
                range: WALL_BOUNCE_RANGE,
                // Tenths of a percent, since the steps are two and a half.
                format: (value) => `${Math.round(value * 1000) / 10}%`,
                get: () => settings.wallBounce,
                set: (value) => {
                  settings.wallBounce = value;
                },
              }),
            ),
          ]),
          $("div", [set("className", panelTitle), children(text`Sound`)]),
          $("div", [
            set("className", row),
            children(
              Knob({
                name: "Volume",
                range: LEVEL_RANGE,
                format: percent,
                get: () => settings.volume,
                set: (value) => {
                  settings.volume = value;
                },
              }),
              Knob({
                name: "Rumble",
                range: LEVEL_RANGE,
                format: percent,
                get: () => settings.rumble,
                set: (value) => {
                  settings.rumble = value;
                },
              }),
            ),
          ]),
          $("div", [set("className", panelTitle), children(text`Keys`)]),
          guide(keyLabels(KEYS.left), "Left flipper"),
          guide(keyLabels(KEYS.right), "Right flipper"),
          guide(keyLabels(KEYS.plunger), "Hold to pull the plunger, let go to shoot"),
          guide(keyLabels(KEYS.newGame), "New game"),
          $("div", [set("className", panelTitle), children(text`Controller`)]),
          guide("Triggers", "Left hand's is the left flipper, right hand's the right"),
          guide("Grip", "The plunger, with either hand"),
          guide("A or X", "New game"),
          diagnosticsButton(diagnostics, button),
        ),
      ]),
      [
        effects((o) => {
          // A millimetre a pixel, as the backglass is.
          o.scale.setScalar(0.1);
        }),
      ],
      { draggable: true },
    );
  },
);

export default Controls;
