import { batch, store } from "justdom-signal";
import type { SliderRange } from "./components/sliderDrag.ts";
import { FIRST_TABLE, type TableId } from "./machine/tables.ts";
import { DEFAULT_WALL_BOUNCE } from "./physics/table.ts";
import { FIRST_THEME, TABLE_THEMES, type ThemeId } from "./style/themes.ts";

/**
 * What the menu sets: which table stands in front of the player and the theme
 * it is dressed in, which `App.ts` builds afresh whenever either changes; how
 * the table plays, the speed its clock runs at and how much the walls give
 * back, which `App.ts` hands to the table whenever they change; how loud the
 * machine is and how hard the controllers rumble, which the sounds and
 * `feedback.ts` read as each one plays; how dark the parts shade the table,
 * which `TableView` draws again whenever it changes; how much the glass over it
 * reflects, which `components/Glass.ts` draws; and whether coins and drones
 * turn up, which `game/Pickups.ts` asks every frame. They last the session and
 * are not saved.
 */
export interface Settings {
  /** The table chosen on the menu, from `machine/tables.ts`. */
  table: TableId;
  /** The theme chosen there, from `style/themes.ts`. */
  theme: ThemeId;
  speed: number;
  wallBounce: number;
  /** The Volume slider: every noise's volume is multiplied by it. */
  volume: number;
  /** The Rumble slider: every pulse's magnitudes are multiplied by it. */
  rumble: number;
  /** The Shading slider: how dark a theme's shade is is multiplied by it. */
  shading: number;
  /** The Glass slider: how much the glass reflects, and at 0 there is none. */
  glass: number;
  /** The Coins and Drones switches: whether each turns up in a game. */
  coins: boolean;
  drones: boolean;
}

/** From half speed to half as fast again, in tenths. */
export const SPEED_RANGE: SliderRange = { min: 0.5, max: 1.5, step: 0.1 };

/**
 * From walls that give back none of the ball's speed to walls that give
 * back all of it, in steps of 2.5%, which the default of 17.5% lies on.
 */
export const WALL_BOUNCE_RANGE: SliderRange = { min: 0, max: 1, step: 0.025 };

/**
 * The Volume, Rumble and Glass sliders': from nothing to full, in tenths. The
 * first two start at full and the glass halfway.
 */
export const LEVEL_RANGE: SliderRange = { min: 0, max: 1, step: 0.1 };

/** From no shade to twice what the theme asks for, in tenths. It starts at 1. */
export const SHADING_RANGE: SliderRange = { min: 0, max: 2, step: 0.1 };

export function createSettings(): Settings {
  return store<Settings>({
    table: FIRST_TABLE,
    theme: FIRST_THEME,
    speed: 1,
    wallBounce: DEFAULT_WALL_BOUNCE,
    volume: 1,
    rumble: 1,
    shading: 1,
    glass: 0.5,
    coins: true,
    drones: true,
  });
}

/**
 * Choose a table, and with it the theme it was drawn with, if it has one. Both
 * at once, so that one cabinet is built for the two.
 */
export function chooseTable(settings: Settings, table: TableId): void {
  batch(() => {
    settings.table = table;
    settings.theme = TABLE_THEMES[table] ?? settings.theme;
  });
}
