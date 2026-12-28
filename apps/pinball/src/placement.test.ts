import { describe, expect, it } from "vitest";
import { MENU_AT, PAGE_FOV, pageCameraAt } from "./placement.ts";

/** How much of the menu's plane the page sees across, in mm. */
function across(aspect: number, menuWidth: number): number {
  const camera = pageCameraAt(aspect, menuWidth);
  const distance = Math.hypot(...MENU_AT.map((v, i) => v - camera[i]));
  return 2000 * distance * Math.tan((PAGE_FOV * Math.PI) / 360) * aspect;
}

describe("the page's camera", () => {
  it("stands at the head on a page with room for the menu", () => {
    expect(Math.hypot(...pageCameraAt(1.6, 680))).toBe(0);
  });

  it("steps back on a phone held upright until the menu fits", () => {
    expect(across(390 / 844, 680)).toBeGreaterThan(680);
    expect(across(390 / 844, 680)).toBeLessThan(740);
  });

  it("stands at the head on a page with no width", () => {
    expect(pageCameraAt(0 / 600, 680)).toEqual([0, 0, 0]);
    expect(pageCameraAt(0 / 0, 680)).toEqual([0, 0, 0]);
  });
});
