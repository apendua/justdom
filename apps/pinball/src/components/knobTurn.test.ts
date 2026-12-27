import { describe, expect, it } from "vitest";
import { dragKnob, KNOB_DRAG, KNOB_SWEEP, knobAngle, knobDrag, snapKnob } from "./knobTurn.ts";

const range = { min: 0.5, max: 1.5, step: 0.1 };

describe("a knob", () => {
  it("settles on a step inside its range", () => {
    expect(snapKnob(0.97, range)).toBe(1);
    expect(snapKnob(0.2, range)).toBe(0.5);
    expect(snapKnob(9, range)).toBe(1.5);
    // Three steps of a tenth from a half are eight tenths, exactly.
    expect(snapKnob(0.5 + 0.1 + 0.1 + 0.1, range)).toBe(0.8);
  });

  it("turns its dial from one stop to the other across the range", () => {
    expect(knobAngle(0.5, range)).toBe(-KNOB_SWEEP);
    expect(knobAngle(1, range)).toBe(0);
    expect(knobAngle(1.5, range)).toBe(KNOB_SWEEP);
  });

  it("turns up when dragged up, the whole range in a drag's length", () => {
    expect(dragKnob(1, -KNOB_DRAG / 2, range)).toBe(1.5);
    expect(dragKnob(1, KNOB_DRAG / 4, range)).toBe(0.8);
    expect(dragKnob(1, KNOB_DRAG * 3, range)).toBe(0.5);
    expect(dragKnob(1, 3, range)).toBe(1);
  });
});

describe("a knob's drag", () => {
  function setUp() {
    let value = 1;
    const drag = knobDrag(
      () => value,
      (next) => {
        value = next;
      },
      range,
    );
    const at = (pointerId: number, clientY: number) => ({ pointerId, clientY });
    return { drag, at, value: () => value };
  }

  it("turns with the pointer that pressed it until it lets go", () => {
    const { drag, at, value } = setUp();
    expect(drag.down(at(1, 100))).toBe(true);
    drag.move(at(1, 100 - KNOB_DRAG / 4));
    expect(value()).toBe(1.3);
    drag.end(at(1, 60));
    drag.move(at(1, 0));
    expect(value()).toBe(1.3);
  });

  it("keeps the first pointer's hold while a second presses, moves and lets go", () => {
    const { drag, at, value } = setUp();
    drag.down(at(1, 100));
    expect(drag.down(at(2, 300))).toBe(false);
    drag.move(at(2, 300 - KNOB_DRAG));
    expect(value()).toBe(1);
    drag.end(at(2, 0));
    drag.move(at(1, 100 - KNOB_DRAG / 2));
    expect(value()).toBe(1.5);
  });

  it("lets go when its pointer ends, after which another pointer may take it", () => {
    // `end` is the one way out, for a release, a cancel and a lost capture
    // alike; which events reach it is `Knob.ts`'s wiring.
    const { drag, at, value } = setUp();
    drag.down(at(1, 100));
    drag.end(at(1, 100));
    drag.move(at(1, 0));
    expect(value()).toBe(1);
    expect(drag.down(at(2, 200))).toBe(true);
    drag.move(at(2, 200 + KNOB_DRAG / 4));
    expect(value()).toBe(0.8);
  });
});
