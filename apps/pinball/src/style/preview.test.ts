import { describe, expect, it } from "vitest";
import { decorOf } from "../cabinet.ts";
import { slab } from "../machine/geometry.ts";
import { TABLES } from "../machine/tables.ts";
import { THEME_IDS } from "./themes.ts";
import { tablePreview } from "./preview.ts";

describe("a table's preview", () => {
  const pictures = Object.values(TABLES).flatMap((machine) =>
    THEME_IDS.map((theme) => ({ machine, theme, name: machine.name })),
  );
  it.each(pictures)(
    "is a whole picture of $name in $theme with its bumpers on it",
    ({ machine, theme }) => {
      const url = tablePreview(machine, decorOf(machine, theme));
      const svg = decodeURIComponent(url.slice("data:image/svg+xml,".length));
      const picture = new DOMParser().parseFromString(svg, "image/svg+xml");
      expect(picture.querySelector("parsererror")).toBeNull();
      const discs = [...picture.querySelectorAll("svg > circle")].map((disc) =>
        ["cx", "cy", "r"].map((name) => Number(disc.getAttribute(name))),
      );
      const { turning } = decorOf(machine, theme);
      if (turning) {
        // Under the shade and the lamps, as they are on the table.
        const [sails, shade] = [`path[d="${turning.path}"]`, "g[filter]"].map((part) =>
          picture.querySelector(part),
        );
        expect(sails?.compareDocumentPosition(shade!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      }
      for (const { at, radius } of machine.bumpers) {
        expect(discs).toContainEqual([at[0], -at[1], radius]);
      }
      const decks = [...picture.querySelectorAll("svg > polygon[fill-opacity]")];
      expect(decks).toHaveLength(machine.decks.length);
      // A flap on a deck is drawn over the deck's tint, and any other under it.
      const shapes = [...picture.documentElement.children];
      for (const { from, to, base } of machine.gates) {
        const points = [from, to].map(([x, y]) => `${x} ${-y}`).join(" ");
        const flap = shapes.findIndex((shape) => shape.getAttribute("points") === points);
        expect(flap).toBeGreaterThan(-1);
        for (const deck of decks) {
          expect(flap > shapes.indexOf(deck)).toBe(Boolean(base));
        }
      }
    },
  );

  it("carries a theme's picture in it, covering the slab from its near end", () => {
    const machine = TABLES.nova;
    const url = tablePreview(machine, decorOf(machine, "orbit"));
    const svg = decodeURIComponent(url.slice("data:image/svg+xml,".length));
    const picture = new DOMParser().parseFromString(svg, "image/svg+xml");
    const under = picture.documentElement.firstElementChild!;
    expect(under.tagName).toBe("image");
    // An SVG drawn as an image loads no file, so it has to be in the document.
    expect(under.getAttribute("href")).toMatch(/^data:image\/webp;base64,/);
    const { min, max } = slab(machine);
    expect(["x", "y", "width", "height"].map((name) => Number(under.getAttribute(name)))).toEqual([
      min[0],
      -max[1],
      max[0] - min[0],
      max[1] - min[1],
    ]);
    expect(under.getAttribute("preserveAspectRatio")).toBe("xMidYMax slice");
  });
});
