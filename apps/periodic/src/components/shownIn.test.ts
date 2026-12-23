import { expect, it, onTestFinished } from "vitest";
import { children } from "justdom-core";
import { just } from "justdom-signal";
import { MODES } from "../looks";
import { createTableState } from "../store/TableState";
import { Controls } from "./Controls";
import { Legend } from "./Legend";

/** The controls and the legend, mounted on one table's state. */
function mount() {
  const state = createTableState();
  const host = document.createElement("div");
  const subscription = just(host, [children(Controls(state), Legend(state))]).subscribe({
    error: (err) => {
      throw err;
    },
  });
  onTestFinished(() => subscription.unsubscribe());
  return { state, host };
}

/** The labels of the buttons a person can see, by what an inline style hides. */
function shownButtons(host: Element): string[] {
  return [...host.querySelectorAll("button")]
    .filter((button) => {
      for (
        let node: HTMLElement | null = button;
        node && node !== host;
        node = node.parentElement
      ) {
        if (node.style.display === "none") return false;
      }
      return true;
    })
    .map((button) => button.textContent ?? "");
}

it("changes view without taking any element down or building one", () => {
  const { state, host } = mount();
  const changes: MutationRecord[] = [];
  const observer = new MutationObserver((records) => changes.push(...records));
  observer.observe(host, { childList: true, subtree: true });
  for (const { id } of [...MODES, ...MODES]) {
    state.mode = id;
  }
  changes.push(...observer.takeRecords());
  observer.disconnect();
  expect(changes.filter((record) => record.type === "childList")).toEqual([]);
});

it("shows the setting and the legend of the view that is on, and no other's", () => {
  const { state, host } = mount();
  state.mode = "discovery";
  expect(shownButtons(host)).toContain("Mendeleev, 1869");
  expect(shownButtons(host)).not.toContain("Room");
  expect(host.textContent).toContain("of 118 known in");
  state.mode = "phase";
  expect(shownButtons(host)).toContain("Room");
  expect(shownButtons(host)).not.toContain("Mendeleev, 1869");
  state.mode = "category";
  expect(shownButtons(host)).not.toContain("Room");
  expect(shownButtons(host)).not.toContain("Mendeleev, 1869");
});
