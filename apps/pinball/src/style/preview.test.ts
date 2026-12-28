import { describe, expect, it } from "vitest";
import { decorOf } from "../cabinet.ts";
import { TABLES } from "../machine/tables.ts";
import { tablePreview } from "./preview.ts";

describe("a table's preview", () => {
  it.each(Object.values(TABLES))(
    "is a whole picture of $name with its bumpers on it",
    (machine) => {
      const url = tablePreview(machine, decorOf(machine));
      const svg = decodeURIComponent(url.slice("data:image/svg+xml,".length));
      const picture = new DOMParser().parseFromString(svg, "image/svg+xml");
      expect(picture.querySelector("parsererror")).toBeNull();
      const discs = [...picture.querySelectorAll("svg > circle")].map((disc) =>
        ["cx", "cy", "r"].map((name) => Number(disc.getAttribute(name))),
      );
      for (const { at, radius } of machine.bumpers) {
        expect(discs).toContainEqual([at[0], -at[1], radius]);
      }
    },
  );
});
