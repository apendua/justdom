import { component, emit, type Op, store } from "justdom-signal";
import { $, attr, children, on, renderText, set, style, text } from "justdom-core";
import { shareOf, sliderDrag, type SliderRange, snap } from "./sliderDrag.ts";
import {
  button,
  setting,
  settingName,
  settingValue,
  stepButton,
  track,
  trackFill,
  trackGroove,
  trackRunner,
  trackThumb,
} from "./styles.ts";

interface SliderProps {
  value: number;
}

interface SliderEvents {
  change: number;
}

/**
 * One setting: its name, a step down, a track to press or drag along, a step
 * up, and the value as `format` says it. The track is held by the pointer
 * that pressed it (`sliderDrag`'s rule): a ray or the mouse takes hold of it,
 * and the panel sends that pointer's moves to it wherever the pointer goes
 * until it lets go. It says what was chosen in a `change`, and shows whatever
 * `value` its parent then gives it.
 */
export const Slider = component(
  (
    name: string,
    range: SliderRange,
    format: (value: number) => string,
    operators: Op<SliderProps, SliderEvents>,
  ) => {
    const props = store<SliderProps, SliderEvents>({ value: range.min }, operators);
    const choose = (value: number) => emit(props, "change", value);
    const drag = sliderDrag(choose, range);
    const share = () => shareOf(props.value, range);
    const trackOf = (event: PointerEvent) =>
      (event.currentTarget as Element).getBoundingClientRect();
    const step = (label: string, by: number, mark: string) =>
      $("button", [
        set("className", renderText`${button} ${stepButton}`),
        attr({ type: "button", "aria-label": `${label} ${name}` }),
        on("click", () => choose(snap(props.value + by * range.step, range))),
        children(text`${mark}`),
      ]);

    return $("div", [
      set("className", setting),
      children(
        $("div", [set("className", settingName), children(text`${name}`)]),
        step("Less", -1, "−"),
        $("div", [
          set("className", track),
          attr({
            role: "slider",
            "aria-label": name,
            "aria-valuemin": range.min,
            "aria-valuemax": range.max,
          }),
          attr("aria-valuenow", () => props.value),
          attr("aria-valuetext", () => format(props.value)),
          on("pointerdown", (event) => {
            if (drag.down(event, trackOf(event))) {
              (event.currentTarget as Element).setPointerCapture(event.pointerId);
            }
          }),
          on("pointermove", (event) => drag.move(event, trackOf(event))),
          on("pointerup", drag.end),
          on("pointercancel", drag.end),
          on("lostpointercapture", drag.end),
          children(
            $("div", [
              set("className", trackGroove),
              children(
                $("div", [
                  set("className", trackFill),
                  style("transform", () => `scaleX(${share()})`),
                ]),
              ),
            ]),
            $("div", [
              set("className", trackRunner),
              style("transform", () => `translateX(${share() * 100}%)`),
              children($("div", [set("className", trackThumb)])),
            ]),
          ),
        ]),
        step("More", 1, "+"),
        $("div", [set("className", settingValue), children(text`${() => format(props.value)}`)]),
      ),
    ]);
  },
);
