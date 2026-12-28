import { $, attr, children, on, set, style, text } from "justdom-core";
import { knobAngle, knobDrag, type KnobRange, snapKnob } from "./knobTurn.ts";
import { button, dial, dialFace, dialMark, knob, knobName, knobValue, row } from "./styles.ts";

interface KnobProps {
  name: string;
  range: KnobRange;
  /** The value as the readout says it. */
  format: (value: number) => string;
  get: () => number;
  set: (value: number) => void;
}

/**
 * A knob: its name, a dial that turns with its value, the value in words,
 * and a step down and a step up. The dial is turned by dragging it, up for
 * more and down for less, by the pointer that pressed it (`knobDrag`'s
 * rule): a ray or the mouse takes hold of it, and the panel sends that
 * pointer's moves to it wherever the pointer goes until it lets go. The
 * steps are for a ray that would rather press than drag.
 */
export function Knob({ name, range, format, get, set: put }: KnobProps) {
  const drag = knobDrag(get, put, range);
  const step = (by: number) => () => put(snapKnob(get() + by * range.step, range));
  return $("div", [
    set("className", knob),
    children(
      $("div", [set("className", knobName), children(text`${name}`)]),
      $("div", [
        set("className", dial),
        attr({
          role: "slider",
          "aria-label": name,
          "aria-valuemin": range.min,
          "aria-valuemax": range.max,
        }),
        attr("aria-valuenow", () => get()),
        attr("aria-valuetext", () => format(get())),
        on("pointerdown", (event) => {
          if (drag.down(event)) {
            (event.currentTarget as Element).setPointerCapture(event.pointerId);
          }
        }),
        on("pointermove", drag.move),
        on("pointerup", drag.end),
        on("pointercancel", drag.end),
        on("lostpointercapture", drag.end),
        children(
          $("div", [
            set("className", dialFace),
            style("transform", () => `rotate(${knobAngle(get(), range)}deg)`),
            children($("div", [set("className", dialMark)])),
          ]),
        ),
      ]),
      $("div", [set("className", knobValue), children(text`${() => format(get())}`)]),
      $("div", [
        set("className", row),
        children(
          $("div", [set("className", button), on("click", step(-1)), children(text`−`)]),
          $("div", [set("className", button), on("click", step(1)), children(text`+`)]),
        ),
      ]),
    ),
  ]);
}
