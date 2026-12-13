import { describe, expect, it } from "vitest";
import {
  clampSlide,
  fitScale,
  hashForSlide,
  slideForClick,
  slideForKey,
  slideFromHash,
} from "./deck";

describe("clampSlide", () => {
  it("keeps an index inside the deck", () => {
    expect(clampSlide(-1, 11)).toBe(0);
    expect(clampSlide(4, 11)).toBe(4);
    expect(clampSlide(11, 11)).toBe(10);
  });
});

describe("slideFromHash", () => {
  it("counts from 1 in the address", () => {
    expect(slideFromHash("#1", 11)).toBe(0);
    expect(slideFromHash("#3", 11)).toBe(2);
  });

  it("opens on the first slide for a hash that names none", () => {
    expect(slideFromHash("", 11)).toBe(0);
    expect(slideFromHash("#cover", 11)).toBe(0);
    expect(slideFromHash("#2x", 11)).toBe(0);
  });

  it("opens on the last slide for a number past it", () => {
    expect(slideFromHash("#40", 11)).toBe(10);
    expect(slideFromHash("#0", 11)).toBe(0);
  });

  it("reads back what hashForSlide writes", () => {
    for (let index = 0; index < 11; index += 1) {
      expect(slideFromHash(hashForSlide(index), 11)).toBe(index);
    }
  });
});

describe("slideForKey", () => {
  it("steps forward and back, and stops at either end", () => {
    expect(slideForKey("ArrowRight", 3, 11)).toBe(4);
    expect(slideForKey("PageDown", 3, 11)).toBe(4);
    expect(slideForKey(" ", 10, 11)).toBe(10);
    expect(slideForKey("ArrowLeft", 3, 11)).toBe(2);
    expect(slideForKey("PageUp", 0, 11)).toBe(0);
  });

  it("jumps to either end", () => {
    expect(slideForKey("Home", 6, 11)).toBe(0);
    expect(slideForKey("End", 6, 11)).toBe(10);
  });

  it("leaves other keys alone", () => {
    expect(slideForKey("a", 3, 11)).toBeNull();
    expect(slideForKey("Enter", 3, 11)).toBeNull();
  });
});

describe("slideForClick", () => {
  it("goes back from the left half and on from the right", () => {
    expect(slideForClick(100, 3, 11)).toBe(2);
    expect(slideForClick(959, 3, 11)).toBe(2);
    expect(slideForClick(960, 3, 11)).toBe(4);
    expect(slideForClick(1800, 3, 11)).toBe(4);
  });

  it("stops at either end", () => {
    expect(slideForClick(100, 0, 11)).toBe(0);
    expect(slideForClick(1800, 10, 11)).toBe(10);
  });
});

describe("fitScale", () => {
  it("fits by the side that runs out first", () => {
    expect(fitScale(1920, 1080)).toBe(1);
    expect(fitScale(960, 1080)).toBe(0.5);
    expect(fitScale(3840, 1080)).toBe(1);
  });
});
