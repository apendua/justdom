import { describe, expect, it } from "vitest";
import { TABLES } from "../machine/tables.ts";
import { GLASS_LIFT } from "./Glass.ts";
import { drawnPostHeight } from "./TableView.ts";

describe("a post's drawn top", () => {
  it.each(Object.values(TABLES))(
    "is over the walls' tops and under the glass on $name",
    (machine) => {
      for (const post of machine.posts) {
        const top = drawnPostHeight(machine, post);
        // At one height, the top of a post on a wall's end flickers against it.
        expect(top - machine.partHeight, `the post at ${post.at}`).toBeGreaterThan(0.02);
        expect(top, `the post at ${post.at}`).toBeLessThan(machine.glassHeight + GLASS_LIFT - 0.02);
      }
    },
  );
});
