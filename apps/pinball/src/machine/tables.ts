import { cometMachine } from "./comet.ts";
import { demoMachine } from "./demo.ts";
import type { Machine } from "./types.ts";

/**
 * The tables the app can stand in front of the player, by the id the
 * settings name them by. The control panel lists them in this order and the
 * app opens on the first. The panel and the backglass call each by its
 * machine's name.
 */
export const TABLES = {
  comet: cometMachine,
  demo: demoMachine,
} as const satisfies Record<string, Machine>;

export type TableId = keyof typeof TABLES;

/** Every table's id, in the order `TABLES` lists them. */
export const TABLE_IDS = Object.keys(TABLES) as TableId[];

/** The table the app opens on. */
export const FIRST_TABLE: TableId = TABLE_IDS[0];
