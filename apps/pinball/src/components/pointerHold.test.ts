import { describe, expect, it } from "vitest";
import { pointerHold } from "./pointerHold.ts";

function setUp() {
  const calls: string[] = [];
  const hold = pointerHold(
    (by) => calls.push(`press ${by}`),
    (by, lost) => calls.push(`${lost ? "lost" : "release"} ${by}`),
    (held) => calls.push(`held ${held}`),
  );
  const pointer = (pointerId: number) => ({ pointerId }) as PointerEvent;
  return { calls, hold, pointer };
}

describe("a button held by pointers", () => {
  it("is held by the pointer that pressed it until that pointer lets go", () => {
    const { calls, hold, pointer } = setUp();
    hold.down(pointer(1));
    hold.up(pointer(1));
    expect(calls).toEqual(["held true", "press 1", "held false", "release 1"]);
  });

  it("keeps the first pointer's hold while a second passes over and off", () => {
    const { calls, hold, pointer } = setUp();
    hold.down(pointer(1));
    hold.lost(pointer(2));
    hold.up(pointer(2));
    expect(calls).toEqual(["held true", "press 1"]);
    hold.up(pointer(1));
    expect(calls.slice(2)).toEqual(["held false", "release 1"]);
  });

  it("stays lit until the last of two pointers lets go", () => {
    const { calls, hold, pointer } = setUp();
    hold.down(pointer(1));
    hold.down(pointer(2));
    hold.up(pointer(1));
    expect(calls).toEqual([
      "held true",
      "press 1",
      "held true",
      "press 2",
      "held true",
      "release 1",
    ]);
    hold.lost(pointer(2));
    expect(calls.slice(6)).toEqual(["held false", "lost 2"]);
  });

  it("tells a hold lost from one let go", () => {
    const { calls, hold, pointer } = setUp();
    hold.down(pointer(3));
    hold.lost(pointer(3));
    expect(calls.at(-1)).toBe("lost 3");
  });

  it("loses every hold at once, and hears no release after that", () => {
    const { calls, hold, pointer } = setUp();
    hold.down(pointer(1));
    hold.down(pointer(2));
    hold.letGo();
    expect(calls.slice(4)).toEqual(["held true", "lost 1", "held false", "lost 2"]);
    hold.up(pointer(1));
    hold.letGo();
    expect(calls).toHaveLength(8);
  });
});
