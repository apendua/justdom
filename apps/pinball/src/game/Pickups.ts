import { swingTop } from "../machine/geometry.ts";
import type { Point } from "../machine/types.ts";
import type { Target } from "../physics/table.ts";
import { cellAt, cellMiddle, type Field } from "../style/field.ts";
import type { Phase } from "./Game.ts";

/**
 * What turns up on the playfield during a game and is not part of the machine:
 * coins, which the ball picks up by rolling over them, and drones, which fly
 * to and fro over a short line and are destroyed by the ball hitting them.
 *
 * There is a fixed number of slots for each kind (`KINDS`), so nothing is
 * built while a game runs. A slot is in one of four states:
 *
 * - `empty`: nothing there.
 * - `out`: on the table, for the ball to meet.
 * - `taken`: the ball has met it. It plays its end for `TAKEN` seconds, then
 *   the slot is `empty`.
 * - `leaving`: its stay ran out, or the game it belonged to is gone. It shrinks
 *   away over `LEAVING` seconds, then the slot is `empty`.
 *
 * The rules, asked once a frame after the table has stepped:
 *
 * - **One appears** when its kind's wait runs out. The wait counts only in
 *   `live` and only while the kind has an empty slot, and is drawn again from
 *   the kind's range each time one appears. The first of a game waits as long
 *   as any other.
 * - **It appears** at a random place the ball can get to (`field.ts`), with
 *   room for all of it, above the flippers' swing, out of the plunger lane and
 *   the arc over it, clear of everything else that is out, and not within
 *   `BALL_ROOM` of the ball, wherever on its line it is. When `TRIES` draws
 *   find no such place, it draws again on the next frame.
 * - **A stay** counts down in `live` alone, so what is out as a ball drains is
 *   there for the next one.
 * - **The ball meeting one** is the table's to say (`Target`): it scores and
 *   kicks there, and the target is no longer live, which is what makes a slot
 *   `taken`.
 * - **Everything leaves**, and the waits are drawn again, while there is no
 *   game (`off` and `over`) and before a game's first shot (`ready` on ball
 *   1), which a new game started mid-ball goes through.
 * - **A kind the player has turned off** in the settings is treated the same
 *   way in every phase: what is out of it leaves, and none appears. Turned on
 *   again, its first waits as long as any other.
 * - **A tilted table** has the waits and the stays stand still, as `ready` does
 *   between two balls, and the ball rolls through what is out without meeting
 *   it (`cabinet.ts`), since nothing scores. So what is out is there for the
 *   next ball.
 * - **Paused**, a frame has no length, so nothing here moves. One told to leave
 *   then can no longer be met, and shrinks away once the game goes on.
 *
 * The time is the page's, as the lamps' is, whatever the Ball speed setting.
 * They are the playfield's: none appears on a deck. A frame allocates nothing,
 * but for one that looks for a place.
 */

/** How long a taken one plays its end, and one that leaves shrinks. */
export const TAKEN = 0.6;
export const LEAVING = 0.3;

/** How near the ball one may appear, in centimetres. */
export const BALL_ROOM = 9;

/** The least room between one and a part, or between two, in centimetres. */
const GAP = 0.4;

/** How far over the flippers' swing the lowest place is, in centimetres. */
export const OVER_FLIPPERS = 4;

/** The furthest a drone flies from its middle, and its top speed there. */
const PATROL = 6;
const PATROL_SPEED = 9;

/** How many places a frame draws before it gives up until the next. */
const TRIES = 12;

export const KINDS = {
  coin: { count: 4, radius: 1.6, score: 200, kick: 0, stay: 15, wait: [2, 4], patrol: 0 },
  drone: {
    count: 2,
    radius: 2.5,
    score: 500,
    kick: 120,
    stay: 30,
    wait: [6, 12],
    patrol: PATROL,
  },
} as const;

export type PickupKind = keyof typeof KINDS;

const KIND_NAMES = Object.keys(KINDS) as PickupKind[];

export interface Pickup {
  readonly target: Target;
  state: "empty" | "out" | "taken" | "leaving";
  /** How long it has been in its state, in seconds. */
  time: number;
  /** How much of its stay is left, in seconds of `live`. */
  left: number;
  /** The middle of a drone's line, the way along it and how far it goes. */
  readonly home: [number, number];
  readonly way: [number, number];
  reach: number;
}

export class Pickups {
  readonly slots: readonly Pickup[];
  /** What the table is given to meet the ball with, in the slots' order. */
  readonly targets: readonly Target[];
  /** Per kind, the field's cells one can appear in. */
  readonly places: Record<PickupKind, readonly number[]>;
  private readonly wait: Record<PickupKind, number> = { coin: 0, drone: 0 };
  /** The lowest a target's middle may be, up the table. */
  private readonly lowest: number;
  /** Scratch for a place being looked at. */
  private readonly spot: [number, number] = [0, 0];

  constructor(
    private readonly field: Field,
    /** Whether the player wants a kind, asked every frame. */
    private readonly wanted: (kind: PickupKind) => boolean,
    private readonly random: () => number = Math.random,
  ) {
    this.slots = KIND_NAMES.flatMap((kind) => {
      const { count, radius, score, kick } = KINDS[kind];
      return Array.from({ length: count }, (): Pickup => ({
        target: { kind, at: [0, 0], radius, score, kick, live: false },
        state: "empty",
        time: 0,
        left: 0,
        home: [0, 0],
        way: [1, 0],
        reach: 0,
      }));
    });
    this.lowest = swingTop(field.machine) + OVER_FLIPPERS;
    this.targets = this.slots.map(({ target }) => target);
    this.places = { coin: this.placesFor("coin"), drone: this.placesFor("drone") };
    for (const kind of KIND_NAMES) {
      this.wait[kind] = this.drawWait(kind);
    }
  }

  /**
   * Go on by `dt` seconds, with the game in `phase` on its ball number `turn`
   * and the ball's middle at `ball`, on a table that is `tilted` or not.
   */
  frame(dt: number, phase: Phase, turn: number, ball: Point, tilted = false): void {
    const live = phase === "live" && !tilted;
    const none = phase === "off" || phase === "over" || (phase === "ready" && turn === 1);
    for (const slot of this.slots) {
      this.advance(slot, dt, live, none || !this.wanted(slot.target.kind));
    }
    for (const kind of KIND_NAMES) {
      if (none || !this.wanted(kind)) {
        this.wait[kind] = this.drawWait(kind);
      } else if (live && dt > 0) {
        const slot = this.emptySlot(kind);
        if (!slot) {
          continue;
        }
        this.wait[kind] -= dt;
        if (this.wait[kind] <= 0 && this.place(slot, ball)) {
          this.wait[kind] = this.drawWait(kind);
        }
      }
    }
  }

  private advance(slot: Pickup, dt: number, live: boolean, gone: boolean): void {
    if (slot.state === "empty") {
      return;
    }
    slot.time += dt;
    if (slot.state === "out") {
      if (live) {
        slot.left -= dt;
      }
      if (!slot.target.live) {
        this.turn(slot, "taken");
      } else if (gone || slot.left <= 0) {
        this.turn(slot, "leaving");
      } else {
        this.fly(slot);
      }
    } else if (slot.time >= (slot.state === "taken" ? TAKEN : LEAVING)) {
      this.turn(slot, "empty");
    }
  }

  private turn(slot: Pickup, state: Pickup["state"]): void {
    slot.state = state;
    slot.time = 0;
    slot.target.live = state === "out";
  }

  /** Put a target where its line has it by now. */
  private fly({ target, home, way, reach, time }: Pickup): void {
    const off = reach > 0 ? reach * Math.sin((time * PATROL_SPEED) / reach) : 0;
    target.at[0] = home[0] + way[0] * off;
    target.at[1] = home[1] + way[1] * off;
  }

  private emptySlot(kind: PickupKind): Pickup | null {
    for (const slot of this.slots) {
      if (slot.target.kind === kind && slot.state === "empty") {
        return slot;
      }
    }
    return null;
  }

  /** Bring `slot` out at a place drawn at random, if a draw finds one. */
  private place(slot: Pickup, ball: Point): boolean {
    const { kind, radius } = slot.target;
    const places = this.places[kind];
    if (places.length === 0) {
      return false;
    }
    for (let i = 0; i < TRIES; i++) {
      const cell = places[Math.min(places.length - 1, Math.floor(this.random() * places.length))];
      const [x, y] = cellMiddle(this.field, cell);
      const angle = this.random() * 2 * Math.PI;
      slot.home[0] = x;
      slot.home[1] = y;
      slot.way[0] = Math.cos(angle);
      slot.way[1] = Math.sin(angle);
      slot.reach = this.room(slot, KINDS[kind].patrol);
      const clear =
        Math.hypot(ball[0] - x, ball[1] - y) >= BALL_ROOM + slot.reach &&
        this.slots.every(
          (other) =>
            other.state === "empty" ||
            Math.hypot(other.home[0] - x, other.home[1] - y) >=
              other.reach + slot.reach + other.target.radius + radius + GAP,
        );
      if (clear) {
        this.turn(slot, "out");
        slot.left = KINDS[kind].stay;
        this.fly(slot);
        return true;
      }
    }
    return false;
  }

  /** How far both ways along its line a target has room, up to `most`. */
  private room({ target, home, way }: Pickup, most: number): number {
    const step = 0.5;
    let reach = 0;
    while (reach + step <= most) {
      for (const side of [1, -1]) {
        this.spot[0] = home[0] + way[0] * (reach + step) * side;
        this.spot[1] = home[1] + way[1] * (reach + step) * side;
        const cell = cellAt(this.field, this.spot);
        if (cell < 0 || !this.fits(cell, target.radius)) {
          return reach;
        }
      }
      reach += step;
    }
    return reach;
  }

  private placesFor(kind: PickupKind): number[] {
    const places: number[] = [];
    for (let cell = 0; cell < this.field.reach.length; cell++) {
      if (this.fits(cell, KINDS[kind].radius)) {
        places.push(cell);
      }
    }
    return places;
  }

  /** Whether a target of `radius` may be in `cell` (the header's rules). */
  private fits(cell: number, radius: number): boolean {
    const { machine, clearance, reach } = this.field;
    if (!reach[cell] || clearance[cell] < radius + GAP) {
      return false;
    }
    const [x, y] = cellMiddle(this.field, cell);
    return y >= this.lowest && x + radius < machine.plunger.rest[0] - 2 * machine.ballRadius;
  }

  private drawWait(kind: PickupKind): number {
    const [least, most] = KINDS[kind].wait;
    return least + (most - least) * this.random();
  }
}
