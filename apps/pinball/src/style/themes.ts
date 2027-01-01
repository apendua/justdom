import type { TableId } from "../machine/tables.ts";
import type { Machine } from "../machine/types.ts";
import { comet } from "./comet.ts";
import { coral } from "./coral.ts";
import { ember } from "./ember.ts";
import { createField } from "./field.ts";
import { placeLamps } from "./lamps.ts";
import { orbit } from "./orbit.ts";
import { paintingOf, printArt } from "./print.ts";
import { tulip } from "./tulip.ts";
import type { Decor, Theme } from "./types.ts";

/**
 * The themes a table can be dressed in, by the id the settings name them by.
 * Any of them goes on any table. The menu lists them in this order and the
 * app opens in the first.
 */
export const THEMES = { comet, coral, ember, tulip, orbit } as const satisfies Record<
  string,
  Theme
>;

export type ThemeId = keyof typeof THEMES;

/** Every theme's id, in the order `THEMES` lists them. */
export const THEME_IDS = Object.keys(THEMES) as ThemeId[];

/** The theme the app opens in. */
export const FIRST_THEME: ThemeId = THEME_IDS[0];

/**
 * The theme a table is put in when the player chooses it, for one drawn with
 * its art. The player can then choose any other.
 */
export const TABLE_THEMES: { readonly [id in TableId]?: ThemeId } = { nova: "orbit" };

/** Dress a machine in a theme: place its lamps and print its art. */
export function dress(machine: Machine, theme: Theme): Decor {
  const field = createField(machine);
  const lamps = placeLamps(machine, field, theme.word);
  const painting = paintingOf(machine, field, lamps);
  const art = printArt(painting, theme);
  const turning = theme.turning?.(painting);
  const still = turning ? printArt(painting, theme, turning) : art;
  return { theme, field, lamps, art, turning, still };
}
