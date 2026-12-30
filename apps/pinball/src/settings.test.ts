import { describe, expect, it } from "vitest";
import { chooseTable, createSettings } from "./settings.ts";

describe("choosing a table", () => {
  it("puts Nova in the theme it was drawn with, and leaves the theme alone for another", () => {
    const settings = createSettings();
    settings.theme = "ember";
    chooseTable(settings, "crown");
    expect(settings).toMatchObject({ table: "crown", theme: "ember" });
    chooseTable(settings, "nova");
    expect(settings).toMatchObject({ table: "nova", theme: "orbit" });
    settings.theme = "tulip";
    expect(settings).toMatchObject({ table: "nova", theme: "tulip" });
  });
});
