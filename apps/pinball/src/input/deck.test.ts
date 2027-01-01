import { describe, expect, it } from "vitest";
import { deckIsOut } from "./deck.ts";

/** The renderer's two slots, by what drives each. */
const slots = (...drivers: ("controller" | "hand" | null)[]) =>
  drivers.map((driver) => ({ tracked: () => driver }));

describe("the deck of buttons", () => {
  it("is out on the page while the menu is closed", () => {
    expect(deckIsOut(false, false, slots(null, null))).toBe(true);
    expect(deckIsOut(true, false, slots(null, null))).toBe(false);
  });

  it("is put away in a session played with controllers", () => {
    expect(deckIsOut(false, true, slots("controller", "controller"))).toBe(false);
    expect(deckIsOut(false, true, slots(null, null))).toBe(false);
  });

  it("is out in a session for a tracked hand, which has no grip", () => {
    expect(deckIsOut(false, true, slots("hand", null))).toBe(true);
    expect(deckIsOut(true, true, slots("hand", "hand"))).toBe(false);
  });
});
