import { describe, expect, it } from "vitest";
import { shareOf, sliderDrag, snap, valueAt } from "./sliderDrag.ts";

const range = { min: 0.5, max: 1.5, step: 0.1 };
const track = { left: 100, width: 200 };

describe("a slider", () => {
  it("settles on a step inside its range", () => {
    expect(snap(0.97, range)).toBe(1);
    expect(snap(0.2, range)).toBe(0.5);
    expect(snap(9, range)).toBe(1.5);
    // Three steps of a tenth from a half are eight tenths, exactly.
    expect(snap(0.5 + 0.1 + 0.1 + 0.1, range)).toBe(0.8);
  });

  it("fills from nothing at one end to all of it at the other", () => {
    expect(shareOf(0.5, range)).toBe(0);
    expect(shareOf(1, range)).toBe(0.5);
    expect(shareOf(1.5, range)).toBe(1);
  });

  it("takes the value under the pointer, and an end's past that end", () => {
    expect(valueAt(200, track, range)).toBe(1);
    expect(valueAt(163, track, range)).toBe(0.8);
    expect(valueAt(20, track, range)).toBe(0.5);
    expect(valueAt(900, track, range)).toBe(1.5);
  });
});

describe("a slider's drag", () => {
  function setUp() {
    let value = 1;
    const drag = sliderDrag((next) => {
      value = next;
    }, range);
    const at = (pointerId: number, clientX: number) => ({ pointerId, clientX });
    return { drag, at, value: () => value };
  }

  it("goes to the press and follows its pointer until it lets go", () => {
    const { drag, at, value } = setUp();
    expect(drag.down(at(1, 100), track)).toBe(true);
    expect(value()).toBe(0.5);
    drag.move(at(1, 260), track);
    expect(value()).toBe(1.3);
    drag.end(at(1, 260));
    drag.move(at(1, 100), track);
    expect(value()).toBe(1.3);
  });

  it("keeps the first pointer's hold while a second presses, moves and lets go", () => {
    const { drag, at, value } = setUp();
    drag.down(at(1, 200), track);
    expect(drag.down(at(2, 300), track)).toBe(false);
    drag.move(at(2, 100), track);
    expect(value()).toBe(1);
    drag.end(at(2, 100));
    drag.move(at(1, 300), track);
    expect(value()).toBe(1.5);
  });

  it("lets go when its pointer ends, after which another pointer may take it", () => {
    // `end` is the one way out, for a release, a cancel and a lost capture
    // alike; which events reach it is `Slider.ts`'s wiring.
    const { drag, at, value } = setUp();
    drag.down(at(1, 200), track);
    drag.end(at(1, 200));
    expect(drag.down(at(2, 160), track)).toBe(true);
    expect(value()).toBe(0.8);
  });
});
