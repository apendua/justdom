import { describe, expect, it } from "vitest";
import type { StandUp } from "../machine/types.ts";
import { BANK_BONUS, BANK_FLASH, Banks } from "./Banks.ts";

const target = (bank: number): StandUp => ({ from: [0, 0], to: [2, 0], bank, score: 50 });

/** Two banks, the first of three targets and the second of two. */
const twoBanks = () => new Banks([0, 0, 0, 1, 1].map(target));

const levels = (banks: Banks) => {
  banks.tick(0);
  return [...banks.levels];
};

describe("the banks of targets", () => {
  it("lights a target that is hit, and pays nothing extra for it", () => {
    const banks = twoBanks();
    expect(banks.hit(1)).toBe(0);
    expect(levels(banks)).toEqual([0, 1, 0, 0, 0]);
  });

  it("pays the bonus once, for the last target of a bank, however often one is hit", () => {
    const banks = twoBanks();
    expect([0, 0, 1, 1, 0].map((i) => banks.hit(i))).toEqual([0, 0, 0, 0, 0]);
    expect(banks.hit(2)).toBe(BANK_BONUS);
    // While it flashes it lights nothing, and pays nothing.
    expect([0, 1, 2].map((i) => banks.hit(i))).toEqual([0, 0, 0]);
  });

  it("flashes a finished bank and puts it out, ready to be lit again", () => {
    const banks = twoBanks();
    [3, 0, 1, 2].forEach((i) => banks.hit(i));
    const seen = new Set<number>();
    for (let t = 0; t < BANK_FLASH - 0.05; t += 0.02) {
      banks.tick(0.02);
      seen.add(banks.levels[0]);
      expect(banks.levels[3], "the other bank").toBe(1);
    }
    expect(seen.size).toBe(2);
    banks.tick(0.1);
    expect([...banks.levels]).toEqual([0, 0, 0, 1, 0]);
    expect([0, 1, 2].map((i) => banks.hit(i))).toEqual([0, 0, BANK_BONUS]);
  });

  it("puts every target out when it is reset", () => {
    const banks = twoBanks();
    [0, 1, 2, 3].forEach((i) => banks.hit(i));
    banks.reset();
    expect(levels(banks)).toEqual([0, 0, 0, 0, 0]);
    expect(banks.hit(4)).toBe(0);
  });
});
