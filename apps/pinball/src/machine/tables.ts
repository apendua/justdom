import { cascadeMachine } from "./cascade.ts";
import { crownMachine } from "./crown.ts";
import { deltaMachine } from "./delta.ts";
import { formMachine } from "./form.ts";
import { meridianMachine } from "./meridian.ts";
import { novaMachine } from "./nova.ts";
import { summitMachine } from "./summit.ts";
import type { Machine } from "./types.ts";

/**
 * The tables the app can stand in front of the player, by the id the
 * settings name them by. The menu lists them in this order and the app opens
 * on the first. The menu and the backglass call each by its machine's name.
 */
export const TABLES = {
  crown: crownMachine,
  delta: deltaMachine,
  cascade: cascadeMachine,
  summit: summitMachine,
  nova: novaMachine,
  form: formMachine,
  meridian: meridianMachine,
} as const satisfies Record<string, Machine>;

export type TableId = keyof typeof TABLES;

/** What each table is like to play, in a line, for the menu's cards. */
export const TABLE_NOTES: Record<TableId, string> = {
  crown: "Top lanes, two orbits",
  delta: "Five narrow channels",
  cascade: "A tumble of posts",
  summit: "A climb to a deck",
  nova: "Targets to light",
  form: "A hook and a long ramp",
  meridian: "A turning clock face",
};

/** Every table's id, in the order `TABLES` lists them. */
export const TABLE_IDS = Object.keys(TABLES) as TableId[];

/** The table the app opens on. */
export const FIRST_TABLE: TableId = TABLE_IDS[0];
