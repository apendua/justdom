import { describe, expect, it } from "vitest";
import { FIRST_TABLE, TABLE_IDS, TABLES } from "./tables.ts";

describe("the tables", () => {
  it("lists the Crown table first and opens on it", () => {
    expect(TABLE_IDS).toEqual(["crown", "delta", "cascade", "summit", "nova"]);
    expect(FIRST_TABLE).toBe("crown");
  });

  it("names every table apart, as the menu lists them by name", () => {
    const names = TABLE_IDS.map((id) => TABLES[id].name);
    expect(new Set(names).size).toBe(names.length);
  });
});
