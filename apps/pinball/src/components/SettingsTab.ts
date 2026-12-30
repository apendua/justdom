import { component, on, type Op, set } from "justdom-signal";
import { $, attr, children, renderText, text, when } from "justdom-core";
import type { DiagnosticsControls } from "justdom-three-ui";
import { canPassThrough, passthrough, xrSession } from "justdom-xr/session";
import {
  LEVEL_RANGE,
  type Settings,
  SHADING_RANGE,
  SPEED_RANGE,
  WALL_BOUNCE_RANGE,
} from "../settings.ts";
import { Slider } from "./Slider.ts";
import type { SliderRange } from "./sliderDrag.ts";
import { button, heading, lamp, page, switchButton, switches } from "./styles.ts";

/** The settings whose value is a `Value`. */
type KeysOf<Value> = {
  [Key in keyof Settings]: Settings[Key] extends Value ? Key : never;
}[keyof Settings];

/** The settings a slider sets, and the ones a switch does. */
type Level = KeysOf<number>;
type Choice = KeysOf<boolean>;

/** A share of something, as a whole percentage. */
const percent = (value: number) => `${Math.round(value * 100)}%`;

interface SwitchProps {
  on: boolean;
  disabled: boolean;
}

/** A thing that is on or off, with a lamp that says which. */
const Switch = (label: string, props: Readonly<SwitchProps>, toggle: () => void) =>
  $("button", [
    set("className", renderText`${button} ${switchButton}`),
    attr({ type: "button", role: "switch" }),
    attr("aria-checked", () => String(props.on)),
    attr("aria-disabled", () => (props.disabled ? "true" : undefined)),
    on("click", () => {
      if (!props.disabled) {
        toggle();
      }
    }),
    children(
      $("span", [set("className", lamp), attr("data-lit", () => (props.on ? "on" : undefined))]),
      text`${label}`,
    ),
  ]);

/**
 * How the table plays, how loud it is, how hard it rumbles, how dark its parts
 * shade it, how much its glass reflects and whether coins and drones turn up on
 * it, each taking effect as it
 * is changed. In a session there are two more, for what only a session has: the
 * room behind the table, and the frame rate readout.
 */
const SettingsTab = component((settings: Settings, diagnostics: DiagnosticsControls) => {
  /** What wires a slider to one of the settings. */
  const bound = (key: Level): Op<{ value: number }, { change: number }> => [
    set("value", () => settings[key]),
    on("change", (value) => {
      settings[key] = value;
    }),
  ];
  const slider = (
    name: string,
    key: Level,
    range: SliderRange,
    format: (value: number) => string,
  ) => Slider(name, range, format, bound(key));
  const choice = (name: string, key: Choice) =>
    Switch(
      name,
      {
        get on() {
          return settings[key];
        },
        disabled: false,
      },
      () => {
        settings[key] = !settings[key];
      },
    );

  return $("div", [
    set("className", page),
    children(
      $("div", [set("className", heading), children(text`Settings`)]),
      slider("Ball speed", "speed", SPEED_RANGE, (value) => `${value.toFixed(1)}×`),
      // Tenths of a percent, since the steps are two and a half.
      slider(
        "Wall bounce",
        "wallBounce",
        WALL_BOUNCE_RANGE,
        (value) => `${Math.round(value * 1000) / 10}%`,
      ),
      slider("Volume", "volume", LEVEL_RANGE, percent),
      slider("Rumble", "rumble", LEVEL_RANGE, percent),
      slider("Shading", "shading", SHADING_RANGE, percent),
      slider("Glass", "glass", LEVEL_RANGE, percent),
      $("div", [
        set("className", switches),
        children(choice("Coins", "coins"), choice("Drones", "drones")),
      ]),
      when(
        () => xrSession.get() !== null,
        () =>
          $("div", [
            set("className", switches),
            children(
              Switch(
                "Show my room",
                {
                  get on() {
                    return passthrough.get() && canPassThrough();
                  },
                  get disabled() {
                    return !canPassThrough();
                  },
                },
                () => passthrough.set(!passthrough.get()),
              ),
              Switch(
                "Frame rate",
                {
                  get on() {
                    return diagnostics.visible.get();
                  },
                  disabled: false,
                },
                () => diagnostics.toggle(),
              ),
            ),
          ]),
      ),
    ),
  ]);
});

export default SettingsTab;
