import { expect, it, onTestFinished } from "vitest";
import { children } from "justdom-core";
import { just } from "justdom-signal";
import { xrSession } from "justdom-xr/session";
import { ELEMENTS } from "../data/elements";
import { createTableState } from "../store/TableState";
import { Inspector } from "./Inspector";

it("draws the Bohr model on the page and leaves it out of a session", () => {
  const state = createTableState();
  const host = document.createElement("div");
  const subscription = just(host, [children(Inspector(state))]).subscribe({
    error: (err) => {
      throw err;
    },
  });
  onTestFinished(() => {
    subscription.unsubscribe();
    xrSession.set(null);
  });
  const rings = () => host.querySelectorAll("[style*='animation-duration']").length;
  const iron = ELEMENTS.find((element) => element.symbol === "Fe");
  if (!iron) throw new Error("no iron");
  state.pinned = iron.number;
  expect(rings()).toBe(iron.shells.length);

  xrSession.set({} as XRSession);
  expect(rings()).toBe(0);
  expect(host.textContent).toContain("Iron");

  xrSession.set(null);
  expect(rings()).toBe(iron.shells.length);
});
