/**
 * Where things stand in a session, in metres from a head at the origin: the
 * session asks for a `local` reference space, which puts the head there
 * when it starts. Kept apart from the scene, in plain numbers.
 */

/**
 * The width the table is laid out at during a session, in px, on any device:
 * a wide window's, so that a phone's session shows the wide table too.
 */
export const SESSION_LAYOUT_WIDTH = 1240;

/** How wide the table stands, whatever width its element was laid out at. */
export const TABLE_WIDTH = 1.5;

/**
 * The table's scale, for a card laid out `width` px wide: a panel is a
 * centimetre a px, and the card is fitted to `TABLE_WIDTH`.
 */
export function tableScale(width: number): number {
  return TABLE_WIDTH / (0.01 * Math.max(1, width));
}

/**
 * How tall the table stands, in metres, for a card laid out `width` by
 * `height` px, at the scale `tableScale` fits it to.
 */
export function tableHeight({ width, height }: { width: number; height: number }): number {
  return 0.01 * tableScale(width) * height;
}

/** The middle of the table: straight ahead, a little under eye level. */
export const TABLE_AT = [0, -0.08, -1.25] as const;

/**
 * How the table is bent: a cylinder about the head, so that all of its
 * eighteen columns are as far away as the middle one. In metres.
 */
export const TABLE_RADIUS = -TABLE_AT[2];

/** The radius of the innermost electron shell, and the step to each next one. */
export const FIRST_SHELL = 0.08;
export const SHELL_STEP = 0.026;

/** The radius of the outermost shell any element has, its seventh. */
export const ATOM_RADIUS = FIRST_SHELL + 6 * SHELL_STEP;

/** How far the atom's outermost shell keeps from the table's lower edge, in metres. */
export const ATOM_GAP = 0.04;

/**
 * The atom of the element the table shows: right under the middle of the
 * table, `tableHeight` metres tall, with room for its seventh shell. The
 * curve keeps the middle column where a flat table would have it, so the
 * atom stands at the table's own depth, under the column the eye meets
 * first.
 */
export function atomAt(tableHeight: number): [number, number, number] {
  return [0, TABLE_AT[1] - tableHeight / 2 - ATOM_GAP - ATOM_RADIUS, TABLE_AT[2]];
}

/**
 * Where the atom sits while a hand holds it, in the space of the hand's
 * ray: just ahead of the controller, along its ray, so it is in the hand
 * rather than on it.
 */
export const HELD_AT = [0, 0, -0.16] as const;

/**
 * How large the atom is in the hand: half the size it stands at, so that
 * a heavy element's seventh shell, 47 cm across at full size, does not
 * fill the view from a hand held close.
 */
export const HELD_SCALE = 0.5;

/** A nucleon's radius. A nucleus of A nucleons is about `cbrt(A)` of them across. */
export const NUCLEON = 0.008;
