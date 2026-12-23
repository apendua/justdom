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

/** Whether no inline style on the way up to `host` hides the element. */
function isShown(element: Element, host: Element): boolean {
  for (let node: Element | null = element; node && node !== host; node = node.parentElement) {
    if ((node as HTMLElement).style.display === "none") return false;
  }
  return true;
}

/** Whether a person can see `text`: some innermost element holding it is shown. */
function shows(host: Element, text: string): boolean {
  return [...host.querySelectorAll("*")]
    .filter((element) => element.children.length === 0 && element.textContent?.includes(text))
    .some((element) => isShown(element, host));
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

/** Something each view's setting and legend show, and no other view's do. */
const OWN = {
  category: ["Point at an element to read it", "Noble gas"],
  phase: ["Room", "Liquid"],
  electronegativity: ["Pauling's scale", "Not measured"],
  discovery: ["Mendeleev, 1869", "of 118 known in"],
} as const;

it("shows the setting and the legend of the view that is on, and no other's", () => {
  const { state, host } = mount();
  for (const { id } of MODES) {
    state.mode = id;
    for (const [mode, texts] of Object.entries(OWN)) {
      for (const text of texts) {
        expect(shows(host, text), `${text} in the ${id} view`).toBe(mode === id);
      }
    }
  }
});
