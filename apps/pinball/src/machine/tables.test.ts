import { describe, expect, it } from "vitest";
import { cometMachine } from "./comet.ts";
import { demoMachine } from "./demo.ts";
import { FIRST_TABLE, TABLE_IDS, TABLES } from "./tables.ts";

describe("the tables", () => {
  it("lists the Comet table first and opens on it", () => {
    expect(TABLE_IDS).toEqual(["comet", "demo"]);
    expect(FIRST_TABLE).toBe("comet");
    expect(TABLES[FIRST_TABLE]).toBe(cometMachine);
    expect(TABLES.demo).toBe(demoMachine);
  });

  it("names every table apart, as the panel lists them by name", () => {
    const names = TABLE_IDS.map((id) => TABLES[id].name);
    expect(new Set(names).size).toBe(names.length);
  });
});
