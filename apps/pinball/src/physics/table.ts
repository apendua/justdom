// Reached by file rather than by package name: the package declares "module"
// but no "main", which the browser build resolves and a plain node resolution,
// such as the one under the tests, does not.
import RAPIER from "@dimforge/rapier3d/rapier.js";
import type { Disc, Flipper, Machine, OnLevel, Point } from "../machine/types.ts";
import {
  allFlippers,
  alongLine,
  deckPoints,
  DEGREES,
  facesBall,
  FLOOR_THICKNESS,
  flipperBladePoints,
  GATE_THICKNESS,
  type GateLine,
  gateLine,
  layAlong,
  RAIL_RADIUS,
  railHeight,
  postHeight,
  railRuns,
  slab,
  slingshotFace,
  type SlingshotFace,
  slingshotPoints,
  STAND_UP_HEIGHT,
  STAND_UP_THICKNESS,
  type TrackLine,
  trackLine,
  WALL_THICKNESS,
  wallPose,
} from "../machine/geometry.ts";

/**
 * A machine under Rapier.
 *
 * The world is in centimetres, as the drawing is, with the drawing laid flat
 * on the x/z plane: a point `[x, y]` of the drawing is `(x, h, -y)` here, `h`
 * being height off the playfield. The slope is in gravity rather than in the
 * geometry, leaning down the table by the machine's `tilt`, which is the same
 * ball on the same table as building it tilted and is far simpler to author
 * against. The scene tilts what it draws by the same angle.
 *
 * Nothing here is reactive or knows about three.js. The scene reads the ball
 * and the flippers off it once a frame, and the game and the feedback (the
 * sounds and the controllers' rumble) read the events a step reports. Only
 * the ball is dynamic: the flippers are kinematic bodies posed by angle
 * every step, so Rapier works their speed into the contact, and everything
 * else is fixed. A pop bumper and a slingshot's face kick the ball by
 * setting its speed once the step that touched them is over.
 *
 * A slingshot's kick runs across steps, by these rules. A contact between the
 * ball and a slingshot starts when Rapier reports it started and ends when
 * Rapier reports it stopped, or when the ball is put down by hand (`dropBall`,
 * `placeBall`), which ends every pair (`Hit`). While a contact lasts, every
 * step asks whether the ball is in front of the face (`facesBall`), so a touch
 * that starts on a corner and rolls onto the face is kicked when it gets there.
 * A contact kicks at most once: the kick sends the ball off, and if something
 * holds it against the face instead, it is not kicked again until it has left
 * and touched anew, or been put down, which re-arms every slingshot. In front
 * of the face means between its ends and no further off it than touching plus
 * `FACE_MARGIN`, judged where the ball was as the step started: that is where
 * Rapier found the contact, however fast the ball then left. So a contact
 * Rapier failed to end cannot kick a ball from afar, and a fast ball leaving a
 * corner is not kicked for passing in front of the face.
 *
 * A flap (`Gate`) is shut or open, by two rules, asked before every step of
 * where the ball's middle is:
 *
 * - Clear of the flap, further from the nearest point of it than the ball and
 *   half the flap's thickness reach, the side the ball is on decides. It is
 *   shut to a ball on the side `pass` points to, and open to one on the other.
 *   The side is that of the flap's whole line, past its ends too, so a ball
 *   that comes round an end finds the flap as one that comes at its middle
 *   does.
 * - Any nearer, partway through or against the flap, it stays as it was. So
 *   a ball going through is not caught by a flap shutting on it and may
 *   still roll back, and one resting on a shut flap stays on it.
 *
 * The ball put down by hand opens every flap first, and the rules go on from
 * there. One put down across a flap is partway through it.
 *
 * A track carries the ball along its line, by these rules, rather than by
 * Rapier's contacts with its rods. Rapier meets a chain of rods one piece at a
 * time and sees the end of the next one coming, which at the speed of a shot
 * knocks the ball about between the rods and stops it halfway up.
 *
 * - **It goes in** when its middle crosses either end of the track inwards,
 *   no further from the end's middle than `MOUTH_ACROSS` and `MOUTH_UP`, and
 *   keeps the speed it has along the track. The rails of the level it comes
 *   from are what steer it there. Off the middle, it is brought onto the line
 *   over the first `MOUTH_SETTLE` centimetres.
 * - **Inside**, it rolls: the slope and the climb pull it as they pull a
 *   rolling ball, the rods drag on it a little, and it meets nothing else. One
 *   that runs out of speed on the way up rolls back.
 * - **It comes out** past either end with the speed it has, in the air if
 *   there is no level there. Out at the last point after going in at the
 *   first is a hit of kind `track`, and so is the other way through one that is
 *   `bothWays`. Out at the end it came in at is none.
 * - **Put down by hand**, it is in no track.
 *
 * On a table with a deck the glass is as high over the deck as it is over the
 * playfield of one without, so over the playfield a hopping ball would clear
 * the walls. A second glass, the cover, lies over the playfield at the height
 * of its parts. It is there to a ball that has come down under it, until that
 * ball goes into a track, and not to one in a track, on a deck or on its way
 * down from either.
 *
 * A target (`Target`) is something on the playfield that is not a part of the
 * machine, a coin or a drone (`game/Pickups.ts`), and has no collider. After
 * each step the ball meets every live target it overlaps, seen from above,
 * unless the ball is raised (`ballRaised`): off the playfield on a deck or in a
 * track. That is a hit of the target's kind, it is live no more, and one with
 * a kick kicks the ball away from its middle as a bumper does.
 *
 * A disc (`Disc`) is a floor of its own, level with the playfield's and turning.
 * While the ball's middle is over one the disc is under it and the playfield is
 * not, and otherwise the playfield is, so there is no edge between the two to
 * trip on. What the disc does to the ball is friction alone, which Rapier works
 * out from how fast the disc's surface goes under it.
 *
 * A flap is lifted (`gateLifted`) while the ball is in its way and it is
 * open, and on the flap's level rather than over it or under it. That is for
 * the drawing, and the physics does not read it.
 */

/** Earth's, in centimetres a second squared. */
export const GRAVITY = 981;

/**
 * The fixed step, in seconds. A flipper tip crosses about a centimetre in one
 * of these at full swing, well under the ball, and the ball itself at its
 * fastest crosses less than its own radius; 120 Hz left the tip jumping two
 * centimetres a step.
 */
export const STEP = 1 / 240;

/**
 * The most steps one frame may run. A frame that lost a tenth of a second
 * gets the whole tenth; one that lost more gets a slowed table rather than a
 * frame spent catching up on a frame spent catching up.
 */
const MAX_STEPS = 24;

/** The longest a frame counts for, in seconds: what `MAX_STEPS` comes to. */
export const MAX_FRAME = MAX_STEPS * STEP;

/** How fast a flipper swings, in degrees a second, raised and let go. */
export const FLIPPER_RISE = 3000;
export const FLIPPER_FALL = 1200;

/** Steel on lacquered wood: what keeps a shot carrying up the table. */
const BALL_FRICTION = 0.25;

/**
 * How much of its speed the ball keeps off each surface, square to it. The
 * ball has none of its own and every surface takes the higher of the two
 * (`bouncy`), so the number a surface states here is the one the ball gets.
 * That is what lets the walls' bounce be turned all the way down: with the
 * ball's own restitution in the mix, no wall could take the ball below it.
 * The walls' is the Wall bounce setting's (`setWallBounce`).
 */
const BUMPER_RESTITUTION = 0.35;
const FLIPPER_RESTITUTION = 0.375;
/** The playfield and the glass: a ball dropping onto either hops a little. */
const BOARD_RESTITUTION = 0.175;
/**
 * Rubber: a post gives back most of what hits it, and so do a slingshot's
 * sides, the face included until its kick takes over.
 */
const RUBBER_RESTITUTION = 0.9;
/**
 * How far past touching its face a ball may be, as the step that reports
 * the touch starts, and still be kicked: room for Rapier's contact
 * distance and rounding, and no more, in centimetres.
 */
const FACE_MARGIN = 0.5;

/** A stand-up target: a plastic plate on a leaf spring. */
const STAND_UP_RESTITUTION = 0.45;

/** A disc's surface grips more than the playfield's lacquer. */
const DISC_FRICTION = 1;

/** Steel: a rail gives back little and lets the ball slide along it. */
const RAIL_RESTITUTION = 0.2;
const RAIL_FRICTION = 0.1;

/**
 * How much of the slope's pull speeds up a ball rolling along a track: the
 * rest turns it, as with any solid ball that rolls without slipping.
 */
const ROLLING = 5 / 7;

/**
 * What share of its speed a track's rods take off a rolling ball, a second. A
 * share, so that it is nothing to a ball that has stopped: a steady drag held
 * one at the crest of a climb, where the slope pulls less than that.
 */
const TRACK_DRAG = 0.06;

/**
 * How far from the middle of a track's end a ball may cross it and be let in,
 * as shares of the ball's radius: across the track, and up or down.
 */
const MOUTH_ACROSS = 1.1;
const MOUTH_UP = 0.8;

/** How far along a track a ball let in off its middle takes to reach it. */
const MOUTH_SETTLE = 6;

/**
 * What the walls give back until the setting is changed: what the ball got from
 * them before they could be.
 */
export const DEFAULT_WALL_BOUNCE = 0.175;

/** A collider whose restitution is the one the ball gets off it. */
function bouncy(desc: RAPIER.ColliderDesc, restitution: number): RAPIER.ColliderDesc {
  return desc
    .setRestitution(restitution)
    .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Max);
}

export type Side = 0 | 1;

/** Which way a player shoves the cabinet: to a side, or up the table. */
export type Nudge = "left" | "right" | "up";

/**
 * What each nudge adds to the ball's velocity across the drawing, in
 * centimetres a second (`Table.nudge`). Against the slope's pull of about a
 * metre a second every second, a nudge to a side carries a ball coming down
 * the middle onto a flipper, if it is given in time, and one up the table
 * holds the ball back for a moment. Neither is a shot.
 */
export const NUDGES: Readonly<Record<Nudge, Point>> = {
  left: [-40, 0],
  right: [40, 0],
  up: [0, 50],
};

/** A coin or a drone for the ball to meet (the header's rules). */
export interface Target {
  readonly kind: "coin" | "drone";
  /** Where its middle is in the drawing. Whoever owns it may move it. */
  readonly at: [number, number];
  readonly radius: number;
  readonly score: number;
  /** How fast it sends the ball off, in centimetres a second, or 0 for not. */
  readonly kick: number;
  /** Whether the ball can meet it. The table clears it as the ball does. */
  live: boolean;
}

/**
 * A contact begun and not yet reported (see `Hit`), of any part but a
 * bumper or a slingshot's face:
 * what it would report, the collider to measure it on, the larger impact of
 * its steps so far, and whether a step has pushed.
 */
interface Contact {
  kind: "post" | "standUp" | "flipper" | "wall" | "rail" | "gate" | "slingshotSide";
  index: number;
  score: number;
  collider: RAPIER.Collider;
  impact: number;
  pushed: boolean;
}

/**
 * The ball meeting a part of the table, reported once per meeting.
 *
 * Rapier starts a contact when the ball comes within reach of a part, a few
 * millimetres before it touches, and the contact pushes nothing until the ball
 * arrives, which for a slow ball can be several steps later. So a post, a
 * stand-up target, a wall, a rail, a flap, a flipper or a slingshot contact
 * waits before it is reported, by these rules:
 *
 * - **It starts** waiting when Rapier starts the pair.
 * - **Each step** measures it. The step after the first one that pushed
 *   reports it, with the larger of the two steps' impulses, since one
 *   meeting can be split across them, and ends the wait. That step can fall
 *   in the next frame.
 * - **Leaving reach** without having pushed ends the wait with no hit. A
 *   contact that stays in reach waits for as long as it does, however long
 *   that is, since Rapier starts the pair only once; each step of the wait
 *   measures it, which costs a manifold, so a ball rolling along a wall
 *   within reach of it pays that every step.
 * - **The ball put somewhere by hand** (`dropBall`, `placeBall`) ends every
 *   wait with no hit, since the meeting it was part of did not happen, and
 *   ends Rapier's pairs with it: the ball's collider is made anew, so the
 *   next step starts a pair with whatever the ball is then in reach of, and
 *   that pair waits and reports by the rules above, as on a fresh table.
 * - **A swing up** of the contact's flipper takes the meeting over (below):
 *   the step the swing reports its hit ends that flipper's waits.
 * - **A slingshot's kick** takes the meeting over the same way: the step its
 *   face kicks (the header's rules) ends that slingshot's waits, so a kick
 *   is one hit and not a kick and a thud.
 *
 * A slingshot contact that waits and reports is a `slingshotSide`: the
 * ball met its rubber and was not kicked, a side or a corner, or the face
 * before the ball was in front of it.
 *
 * A bumper is reported on the step its contact starts, since that is when
 * it kicks and scores, and a slingshot on the step its face kicks. Neither
 * has an `impact`: each fires at full however the ball came.
 *
 * A flipper's hit is also reported once per swing up: every swing up,
 * wherever it starts, begins having struck nothing, and the first step of it
 * that finds the ball on the blade reports a hit there and then. That is a
 * flipped ball that never left the blade, which Rapier does not report as a
 * new contact. A flipper contact that starts, or a flipper hit reported by
 * any rule, while its flipper swings up counts as that swing's strike, so
 * one flip is never reported twice.
 */
export interface Hit {
  kind:
    | "bumper"
    | "post"
    | "flipper"
    | "wall"
    | "rail"
    | "gate"
    | "slingshot"
    | "slingshotSide"
    | "standUp"
    | "track"
    | Target["kind"];
  /**
   * The part's index in its list of the drawing; a flipper's is its side,
   * whichever level it stands on, and a coin's or a drone's is its place in
   * the targets the table was given.
   */
  index: number;
  /**
   * What it scores. Nothing for a flipper, a wall, a rail, a flap or a
   * slingshot's side.
   */
  score: number;
  /**
   * How hard this part met the ball, in centimetres a second, or 0 for a
   * bumper, a slingshot's kick, a track, a coin or a drone: the normal impulse
   * the part's contact gave the ball, over the ball's mass, which is the
   * change it made to the ball's speed square to the part, the speed it came
   * in with and the speed it went out with together. Every hit is measured on
   * its own pair, so a contact in the same step as a harder one elsewhere does
   * not take on its loudness. A ball glancing off a wall changes little; one
   * flipped from rest changes by its whole new speed.
   */
  impact: number;
  /** Where the ball was at the end of the step the hit was reported on. */
  ball: BallPose;
}

/** Which way a flipper set off during a frame's steps, or null for neither. */
export type FlipperMove = "up" | "down" | null;

export interface StepResult {
  hits: Hit[];
  /** The ball crossed the drain line during these steps. */
  drained: boolean;
  /**
   * One per side: "up" when its flippers were raised since the last frame and
   * "down" when they were let go, which is when the coil clacks. One raised and
   * let go again within one frame moved neither way as far as the table
   * says, since it never left its rest.
   */
  flippers: FlipperMove[];
  /**
   * The strength of a shot `launch` fired since the last frame, from 0 to 1,
   * or null for none.
   */
  launched: number | null;
  /** The way of the last `nudge` since the last frame, or null for none. */
  nudged: Nudge | null;
}

export interface BallPose {
  x: number;
  y: number;
  z: number;
}

/**
 * Write into `out` the quaternion turning about +y by `degrees` of the
 * drawing's angle, and return it.
 */
function turnAbout(degrees: number, out: RAPIER.Rotation): RAPIER.Rotation {
  const half = (degrees * DEGREES) / 2;
  out.x = 0;
  out.y = Math.sin(half);
  out.z = 0;
  out.w = Math.cos(half);
  return out;
}

function rotation(): RAPIER.Rotation {
  return { x: 0, y: 0, z: 0, w: 1 };
}

export class Table {
  readonly machine: Machine;
  readonly world: RAPIER.World;
  private readonly ball: RAPIER.RigidBody;
  /** Every flipper, in the order (`allFlippers`) of what is kept for each. */
  private readonly blades: readonly (Flipper & OnLevel)[];
  /** The side each flipper is on, which is the button it answers to. */
  private readonly sides: readonly Side[];
  private readonly flipperBodies: RAPIER.RigidBody[];
  private readonly angles: number[];
  /**
   * One per flipper, written in place each step, so posing a flipper
   * allocates nothing.
   */
  private readonly rotations: RAPIER.Rotation[];
  /** Per side, whether its flippers are raised. */
  private readonly raised: boolean[] = [false, false];
  /** What the last frame's result said each side was, raised or not. */
  private readonly reported: boolean[] = [false, false];
  /** Whether each flipper moved up during the step being run. */
  private readonly rising: boolean[];
  /** Whether each flipper's current swing up has struck the ball already. */
  private readonly struck: boolean[];
  /**
   * What `noteImpulse` found on the pair it was asked about: whether the two
   * touch, and the normal impulse between them.
   */
  private touching = false;
  private reached = false;
  private impulse = 0;
  /**
   * The contacts waiting to push, in the first `contactCount` slots. A slot
   * keeps its object when it empties, so a contact allocates nothing once
   * as many have waited at once.
   */
  private readonly contacts: Contact[] = [];
  private contactCount = 0;
  /**
   * The hits handed out, kept to be handed out again, so that a frame's
   * hits allocate nothing once a frame has had as many.
   */
  private readonly hitPool: Hit[] = [];
  /** Where the ball is at the end of the step being run. */
  private readonly ballAt: BallPose = { x: 0, y: 0, z: 0 };
  private readonly walls: RAPIER.Collider[] = [];
  private readonly flipperColliders: RAPIER.Collider[];
  private ballCollider: RAPIER.Collider;
  /** How fast the table's clock runs against the page's; see `setSpeed`. */
  private speed = 1;
  private readonly bumpers = new Map<number, number>();
  private readonly posts = new Map<number, number>();
  private readonly standUps = new Map<number, number>();
  private readonly wallIndex = new Map<number, number>();
  /** Each rail's runs, by collider, to the rail's index. */
  private readonly railIndex = new Map<number, number>();
  private readonly flipperIndex = new Map<number, number>();
  private readonly gateIndex = new Map<number, number>();
  private readonly gateLines: GateLine[];
  private readonly gateColliders: RAPIER.Collider[] = [];
  /** Per flap, whether it is shut. */
  private readonly shut: boolean[];
  private readonly lines: TrackLine[];
  private readonly floor: RAPIER.Collider;
  private readonly discs: readonly Disc[];
  private readonly discBodies: RAPIER.RigidBody[];
  private readonly discColliders: RAPIER.Collider[] = [];
  /** How far round each disc is, in degrees. */
  private readonly discAngles: number[];
  private readonly discRotation = rotation();
  /** The disc the ball is over, or -1 over none. */
  private overDisc = -1;
  /**
   * On a table of more than one level, the glass over the playfield alone
   * (the header's rules).
   */
  private readonly cover: RAPIER.Collider | null;
  private covered = true;
  /** The track the ball is in, by its index, or -1 in none. */
  private riding = -1;
  /** Which end of it the ball came in at: whether it was the first point. */
  private rodeUp = false;
  /** How far along the track the ball is, and its speed along it. */
  private along = 0;
  private trackSpeed = 0;
  /** How far off the track's line the ball was as it was let in. */
  private readonly offLine: [number, number, number] = [0, 0, 0];
  /** Scratch for what `ride` hands Rapier. */
  private readonly vector = { x: 0, y: 0, z: 0 };
  /** Scratch for `alongLine`. */
  private readonly lineAt: [number, number, number] = [0, 0, 0];
  private readonly lineWay: [number, number, number] = [0, 0, 0];
  private launchedStrength: number | null = null;
  private nudgedWay: Nudge | null = null;
  private readonly events = new RAPIER.EventQueue(true);
  private accumulator = 0;
  private wasDrained = false;
  private readonly result: StepResult = {
    hits: [],
    drained: false,
    flippers: [null, null],
    launched: null,
    nudged: null,
  };
  private readonly slingshots = new Map<number, number>();
  /** One per slingshot, `null` for one left out for being too thin. */
  private readonly faces: (SlingshotFace | null)[];
  /**
   * Per slingshot: whether the ball is in contact with it, and whether this
   * contact has kicked.
   */
  private readonly inContact: boolean[];
  private readonly kicked: boolean[];
  /**
   * The ball's place in the drawing as the step starts, for `facesBall`:
   * where the last step left it, or where it was put down since. Rapier
   * finds a step's contacts at the poses the step starts from, so this is
   * where the ball was when a contact it reports was found.
   */
  private readonly ballPoint: [number, number] = [0, 0];
  private targets: readonly Target[] = [];

  constructor(machine: Machine) {
    this.machine = machine;
    const tilt = machine.tilt * DEGREES;
    this.world = new RAPIER.World({
      x: 0,
      y: -GRAVITY * Math.cos(tilt),
      z: GRAVITY * Math.sin(tilt),
    });
    // Centimetres, so that Rapier's own tolerances, which are set for a
    // world in metres, come out a hundredth of what they would.
    this.world.lengthUnit = 100;
    this.world.timestep = STEP;

    const fixed = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const box = slab(machine);
    const spanX = box.max[0] - box.min[0];
    const spanY = box.max[1] - box.min[1];
    const centreX = (box.min[0] + box.max[0]) / 2;
    const centreZ = -(box.min[1] + box.max[1]) / 2;
    const floor = RAPIER.ColliderDesc.cuboid(spanX / 2, FLOOR_THICKNESS / 2, spanY / 2)
      .setTranslation(centreX, -FLOOR_THICKNESS / 2, centreZ)
      .setFriction(BALL_FRICTION);
    this.floor = this.world.createCollider(bouncy(floor, BOARD_RESTITUTION), fixed);
    // The glass, which keeps a ball that hops from leaving the table.
    const glassAt = (height: number) => {
      const glass = RAPIER.ColliderDesc.cuboid(spanX / 2, 0.5, spanY / 2).setTranslation(
        centreX,
        height + 0.5,
        centreZ,
      );
      return this.world.createCollider(bouncy(glass, BOARD_RESTITUTION), fixed);
    };
    glassAt(machine.glassHeight);
    this.cover = machine.glassHeight > machine.partHeight ? glassAt(machine.partHeight) : null;
    for (const wall of machine.walls) {
      const { centre, length, angle } = wallPose(wall);
      const desc = RAPIER.ColliderDesc.cuboid(
        length / 2,
        machine.partHeight / 2,
        WALL_THICKNESS / 2,
      )
        .setTranslation(centre[0], machine.partHeight / 2, -centre[1])
        .setRotation(turnAbout(angle / DEGREES, rotation()))
        .setFriction(0.2);
      const collider = this.world.createCollider(bouncy(desc, DEFAULT_WALL_BOUNCE), fixed);
      this.wallIndex.set(collider.handle, this.walls.length);
      this.walls.push(collider);
    }
    for (const [index, bumper] of machine.bumpers.entries()) {
      const desc = RAPIER.ColliderDesc.cylinder(
        machine.partHeight / 2,
        bumper.radius,
      ).setTranslation(bumper.at[0], (bumper.base ?? 0) + machine.partHeight / 2, -bumper.at[1]);
      const collider = this.world.createCollider(bouncy(desc, BUMPER_RESTITUTION), fixed);
      this.bumpers.set(collider.handle, index);
    }
    for (const [index, post] of machine.posts.entries()) {
      const height = postHeight(machine, post);
      const desc = RAPIER.ColliderDesc.cylinder(height / 2, post.radius).setTranslation(
        post.at[0],
        height / 2,
        -post.at[1],
      );
      const collider = this.world.createCollider(bouncy(desc, RUBBER_RESTITUTION), fixed);
      this.posts.set(collider.handle, index);
    }
    for (const [index, standUp] of machine.standUps.entries()) {
      const { centre, length, angle } = wallPose(standUp);
      const desc = RAPIER.ColliderDesc.cuboid(
        length / 2,
        STAND_UP_HEIGHT / 2,
        STAND_UP_THICKNESS / 2,
      )
        .setTranslation(centre[0], STAND_UP_HEIGHT / 2, -centre[1])
        .setRotation(turnAbout(angle / DEGREES, rotation()))
        .setFriction(0.2);
      const collider = this.world.createCollider(bouncy(desc, STAND_UP_RESTITUTION), fixed);
      this.standUps.set(collider.handle, index);
    }
    this.faces = machine.slingshots.map(slingshotFace);
    this.inContact = machine.slingshots.map(() => false);
    this.kicked = machine.slingshots.map(() => false);
    for (const [index, slingshot] of machine.slingshots.entries()) {
      // A slingshot too thin to have a face is left out, here and in the
      // scene alike; its corners are a designer's to drag, so it is not an
      // error. One with a face is thick enough to have a hull.
      if (!this.faces[index]) {
        continue;
      }
      const hull = RAPIER.ColliderDesc.convexHull(slingshotPoints(machine, slingshot));
      if (!hull) {
        throw new Error(`Slingshot ${index} has a face and no convex hull`);
      }
      const collider = this.world.createCollider(bouncy(hull, RUBBER_RESTITUTION), fixed);
      this.slingshots.set(collider.handle, index);
    }
    for (const [index, rail] of machine.rails.entries()) {
      for (const { centre, length, angle } of railRuns(rail)) {
        const desc = RAPIER.ColliderDesc.capsule(length / 2, RAIL_RADIUS)
          .setTranslation(centre[0], (rail.base ?? 0) + railHeight(machine), -centre[1])
          .setRotation(layAlong(angle))
          .setFriction(RAIL_FRICTION);
        const collider = this.world.createCollider(bouncy(desc, RAIL_RESTITUTION), fixed);
        this.railIndex.set(collider.handle, index);
      }
    }
    this.lines = machine.tracks.map(trackLine);
    // A deck's plate is a floor, which is not a hit.
    for (const [index, deck] of machine.decks.entries()) {
      const hull = RAPIER.ColliderDesc.convexHull(deckPoints(deck));
      if (!hull) {
        throw new Error(`Deck ${index} has no convex hull`);
      }
      this.world.createCollider(bouncy(hull.setFriction(BALL_FRICTION), BOARD_RESTITUTION), fixed);
    }
    this.discs = machine.discs ?? [];
    this.discAngles = this.discs.map(() => 0);
    this.discBodies = this.discs.map(({ at, radius }) => {
      const body = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(
          at[0],
          -FLOOR_THICKNESS / 2,
          -at[1],
        ),
      );
      // Wider than the disc, so that a ball at its edge is not at the collider's.
      const desc = RAPIER.ColliderDesc.cylinder(FLOOR_THICKNESS / 2, radius + machine.ballRadius)
        .setFriction(DISC_FRICTION)
        .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Max)
        .setEnabled(false);
      this.discColliders.push(this.world.createCollider(bouncy(desc, BOARD_RESTITUTION), body));
      return body;
    });
    this.gateLines = machine.gates.map(gateLine);
    this.shut = machine.gates.map(() => false);
    for (const [index, gate] of machine.gates.entries()) {
      const { centre, length, angle } = wallPose(gate);
      const desc = RAPIER.ColliderDesc.cuboid(
        length / 2,
        machine.partHeight / 2,
        GATE_THICKNESS / 2,
      )
        .setTranslation(centre[0], (gate.base ?? 0) + machine.partHeight / 2, -centre[1])
        .setRotation(turnAbout(angle / DEGREES, rotation()))
        .setFriction(RAIL_FRICTION)
        .setEnabled(false);
      const collider = this.world.createCollider(bouncy(desc, RAIL_RESTITUTION), fixed);
      this.gateIndex.set(collider.handle, index);
      this.gateColliders.push(collider);
    }

    this.blades = allFlippers(machine);
    this.sides = [0, 1, ...machine.upperFlippers.map(({ side }) => side)];
    this.rising = this.blades.map(() => false);
    this.struck = this.blades.map(() => false);
    this.angles = this.blades.map((flipper) => flipper.rest);
    this.rotations = this.blades.map(() => rotation());
    this.flipperColliders = [];
    this.flipperBodies = this.blades.map((flipper, index) => {
      const body = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.kinematicPositionBased()
          .setTranslation(flipper.pivot[0], flipper.base ?? 0, -flipper.pivot[1])
          .setRotation(turnAbout(this.angles[index], this.rotations[index])),
      );
      const hull = RAPIER.ColliderDesc.convexHull(flipperBladePoints(flipper));
      if (!hull) {
        throw new Error(`The blade of flipper ${index} has no convex hull`);
      }
      const collider = this.world.createCollider(
        bouncy(hull, FLIPPER_RESTITUTION).setFriction(0.3),
        body,
      );
      this.flipperIndex.set(collider.handle, index);
      this.flipperColliders.push(collider);
      return body;
    });

    this.ball = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setCcdEnabled(true));
    this.ball.setAngularDamping(0.05);
    this.ballCollider = this.createBallCollider();
    this.poseBall(machine.plunger.rest, [0, 0]);
  }

  /**
   * How many times the ball has been put somewhere by hand, by `placeBall`
   * or `dropBall`, since the table was built. A frame that sees it change
   * knows the ball did not roll to where it is: the drain put it back, or a
   * new game did.
   */
  get placements(): number {
    return this.placementCount;
  }

  private placementCount = 0;

  /** Put the ball at rest where the plunger holds it. */
  placeBall(): void {
    this.dropBall(this.machine.plunger.rest);
  }

  /**
   * Put the ball on the playfield at a point of the drawing, moving at
   * `velocity` centimetres a second across it, or at rest.
   */
  dropBall(at: Point, velocity: Point = [0, 0]): void {
    this.poseBall(at, velocity);
    this.placementCount++;
    this.riding = -1;
    this.renewBall(true);
    for (let i = 0; i < this.shut.length; i++) {
      this.setShut(i, false);
    }
  }

  /**
   * End every meeting the ball is part of, for a ball that is put somewhere
   * by hand or goes into or out of a track: none of them happens now (`Hit`).
   * Rapier keeps a pair, and the impulse it last pushed with, across a move,
   * so the ball's collider is made anew: every pair it had ends, and the next
   * step starts a pair with whatever the ball is in reach of. One that does
   * not meet the parts (`meets`) starts none.
   */
  private renewBall(meets: boolean): void {
    this.world.removeCollider(this.ballCollider, false);
    this.ballCollider = this.createBallCollider();
    if (!meets) {
      this.ballCollider.setCollisionGroups(0);
    }
    this.contactCount = 0;
    // The slingshots' contacts end with the pairs, and the ball starts
    // afresh: whatever it is put against may kick, the slingshot it has just
    // kicked off included, since the next step starts its contact anew.
    this.inContact.fill(false);
    this.kicked.fill(false);
  }

  /** Set the ball on the playfield at `[x, y]`, moving at `velocity`. */
  private poseBall([x, y]: Point, velocity: Point): void {
    this.ball.setTranslation({ x, y: this.machine.ballRadius, z: -y }, true);
    this.ball.setLinvel({ x: velocity[0], y: 0, z: -velocity[1] }, true);
    this.ball.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.ballPoint[0] = x;
    this.ballPoint[1] = y;
    this.wasDrained = false;
  }

  /** The ball's collider, with no restitution of its own (`bouncy`). */
  private createBallCollider(): RAPIER.Collider {
    return this.world.createCollider(
      RAPIER.ColliderDesc.ball(this.machine.ballRadius)
        .setFriction(BALL_FRICTION)
        .setRestitution(0)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
      this.ball,
    );
  }

  /** Shoot the ball up the lane, at `strength` of the plunger's full speed. */
  launch(strength: number): void {
    const clamped = Math.min(Math.max(strength, 0), 1);
    this.ball.setLinvel({ x: 0, y: 0, z: -this.machine.plunger.maxSpeed * clamped }, true);
    this.launchedStrength = clamped;
  }

  /**
   * Shove the cabinet: the ball's velocity changes by `NUDGES[way]`, all at
   * once, so it goes the way the shove does, as a ball does that a shoved wall
   * or flipper pushes along. A real cabinet leaves a ball that touches nothing
   * behind; here that ball is moved too, or most nudges would do nothing. One
   * in a track is held between its rods and rolls on as it was: `ride` gives it
   * the track's own speed on the next step, whatever it is given here.
   */
  nudge(way: Nudge): void {
    this.nudgedWay = way;
    const [x, y] = NUDGES[way];
    const v = this.ball.linvel();
    this.ball.setLinvel({ x: v.x + x, y: v.y, z: v.z - y }, true);
  }

  /**
   * Whether the ball is in the plunger lane, which is what the plunger can
   * reach: a ball's width either side of the plunger's rest and below the
   * lane's top, where it opens onto the playfield. Both come off the plunger
   * rather than off any wall, since a machine draws its lane however it
   * likes and the ball waits where the plunger is.
   */
  ballInLane(): boolean {
    const { x, z } = this.ball.translation();
    const { rest, laneTop } = this.machine.plunger;
    return Math.abs(x - rest[0]) < this.machine.ballRadius * 2 && -z < laneTop;
  }

  /**
   * Run the table's clock at `speed` times the page's: everything on the
   * table, the ball and the flippers' swing alike, goes that much faster or
   * slower, as a film does. The plunger's charge is the player's own and
   * stays on the page's clock. A frame still steps at most `MAX_FRAME` of
   * the table's time.
   */
  setSpeed(speed: number): void {
    this.speed = speed;
  }

  /**
   * How much of its speed, square to a wall, the ball keeps off it: from 0,
   * where it keeps none and stays against the wall, sliding along it if it
   * came in at an angle, to 1, where it keeps all of it.
   */
  setWallBounce(bounce: number): void {
    for (const wall of this.walls) {
      wall.setRestitution(bounce);
    }
  }

  /** Give the ball `targets` to meet, in place of any it had. */
  setTargets(targets: readonly Target[]): void {
    this.targets = targets;
  }

  /** Raise every flipper on `side`, on the playfield and on a deck. */
  setFlipper(side: Side, raised: boolean): void {
    this.raised[side] = raised;
  }

  /**
   * A flipper's angle, in the drawing's degrees: the playfield's by their
   * sides, and the decks' after them, in the drawing's order.
   */
  flipperAngle(index: number): number {
    return this.angles[index];
  }

  /** Read the ball's position into `out`, in this world's frame. */
  readBall(out: BallPose): BallPose {
    const t = this.ball.translation();
    out.x = t.x;
    out.y = t.y;
    out.z = t.z;
    return out;
  }

  /** Read the ball's rotation into `out`. */
  readBallRotation(out: { x: number; y: number; z: number; w: number }): void {
    const r = this.ball.rotation();
    out.x = r.x;
    out.y = r.y;
    out.z = r.z;
    out.w = r.w;
  }

  /**
   * Advance the table by `dt` seconds, in fixed steps, and say what happened
   * in them. The result is one object reused across calls, so a caller that
   * wants to keep it copies it.
   */
  step(dt: number): StepResult {
    this.result.hits.length = 0;
    this.result.drained = false;
    this.result.launched = this.launchedStrength;
    this.launchedStrength = null;
    this.result.nudged = this.nudgedWay;
    this.nudgedWay = null;
    for (let i = 0; i < this.raised.length; i++) {
      const raised = this.raised[i];
      this.result.flippers[i] = raised === this.reported[i] ? null : raised ? "up" : "down";
      this.reported[i] = raised;
    }
    this.accumulator = Math.min(this.accumulator + dt * this.speed, MAX_FRAME);
    while (this.accumulator >= STEP) {
      this.accumulator -= STEP;
      this.substep();
    }
    return this.result;
  }

  private substep(): void {
    // Indexed loops, rotations written in place and hits from a pool: this
    // runs a few times a frame. What it still allocates is Rapier's: its
    // `translation()` builds a vector each call, and a contact pair it is
    // asked about builds a manifold, which happens on each step a contact
    // waits to push and on the steps of a swing up until it strikes.
    const { blades, sides } = this;
    for (let i = 0; i < blades.length; i++) {
      const raised = this.raised[sides[i]];
      const from = this.angles[i];
      this.angles[i] = swing(from, blades[i], raised);
      const rising = raised && this.angles[i] !== from;
      if (rising && !this.rising[i]) {
        // A swing up begins, from rest or from partway down, and has struck
        // nothing yet.
        this.struck[i] = false;
      }
      this.rising[i] = rising;
      this.flipperBodies[i].setNextKinematicRotation(turnAbout(this.angles[i], this.rotations[i]));
    }
    this.turnGates();
    this.turnDiscs();
    // Under the cover once it fits, and then until it goes into a track.
    if (this.cover && !this.covered && this.riding < 0) {
      const { ballRadius, partHeight } = this.machine;
      if (this.ball.translation().y + ballRadius <= partHeight) {
        this.covered = true;
        this.cover.setEnabled(true);
      }
    }
    this.world.step(this.events);
    if (this.riding >= 0) {
      this.ride();
    }
    const t = this.ball.translation();
    this.ballAt.x = t.x;
    this.ballAt.y = t.y;
    this.ballAt.z = t.z;
    // Only noted here: the callback runs inside Rapier, which refuses a call
    // back into itself while it does, so each contact is measured, and the
    // ball kicked, once it returns.
    const first = this.result.hits.length;
    this.events.drainCollisionEvents(this.noteCollision);
    this.settleContacts();
    for (let i = 0; i < blades.length; i++) {
      // A ball resting on a flipper as it swings up was met before the swing
      // and raises no event of its own, so the swing asks.
      if (this.rising[i] && !this.struck[i]) {
        this.measure(this.flipperColliders[i]);
        if (this.touching) {
          this.struck[i] = true;
          this.addHit("flipper", sides[i], 0).impact = this.impulse / this.ball.mass();
          this.dropContacts("flipper", i);
        }
      }
    }
    for (let i = first; i < this.result.hits.length; i++) {
      const hit = this.result.hits[i];
      if (hit.kind === "bumper") {
        const bumper = this.machine.bumpers[hit.index];
        this.kick(this.ballAt.x - bumper.at[0], -this.ballAt.z - bumper.at[1], bumper.kick);
      }
    }
    // A slingshot is a hit only where its face meets the ball, once a
    // contact; its other sides are plain rubber. The face is judged where
    // the ball was as the step started, where Rapier found the contact,
    // whatever the speed.
    for (let i = 0; i < this.faces.length; i++) {
      const face = this.faces[i];
      if (!face || !this.inContact[i] || this.kicked[i]) {
        continue;
      }
      if (facesBall(face, this.ballPoint, this.machine.ballRadius + FACE_MARGIN)) {
        this.kicked[i] = true;
        const { kick, score } = this.machine.slingshots[i];
        this.addHit("slingshot", i, score);
        this.dropContacts("slingshotSide", i);
        this.kick(face.out[0], face.out[1], kick);
      }
    }
    this.meetTargets();
    if (this.riding < 0) {
      this.enterTracks();
    }
    const drained = -this.ballAt.z < this.machine.drain;
    if (drained && !this.wasDrained) {
      this.result.drained = true;
    }
    this.wasDrained = drained;
    // Where the next step starts from, with no read of its own.
    this.ballPoint[0] = this.ballAt.x;
    this.ballPoint[1] = -this.ballAt.z;
  }

  /** Meet every live target the ball is over (the header's rules). */
  private meetTargets(): void {
    if (this.targets.length === 0 || this.ballRaised()) {
      return;
    }
    for (let i = 0; i < this.targets.length; i++) {
      const target = this.targets[i];
      const dx = this.ballAt.x - target.at[0];
      const dy = -this.ballAt.z - target.at[1];
      if (!target.live || Math.hypot(dx, dy) >= this.machine.ballRadius + target.radius) {
        continue;
      }
      target.live = false;
      this.addHit(target.kind, i, target.score);
      if (target.kick > 0) {
        this.kick(dx, dy, target.kick);
      }
    }
  }

  /** How far the ball's middle is square to flap `i`, to its through side. */
  private through(i: number): number {
    const { from, through } = this.gateLines[i];
    return (this.ballPoint[0] - from[0]) * through[0] + (this.ballPoint[1] - from[1]) * through[1];
  }

  /** How far past an end of flap `i` the ball's middle is, or 0 alongside. */
  private pastEnd(i: number): number {
    const { from, along, length } = this.gateLines[i];
    const at = (this.ballPoint[0] - from[0]) * along[0] + (this.ballPoint[1] - from[1]) * along[1];
    return Math.max(0, -at, at - length);
  }

  /** Shut and open the flaps for the step about to run (the header's rules). */
  private turnGates(): void {
    const reach = this.machine.ballRadius + GATE_THICKNESS / 2;
    for (let i = 0; i < this.shut.length; i++) {
      const through = this.through(i);
      if (Math.hypot(through, this.pastEnd(i)) > reach) {
        this.setShut(i, through > 0);
      }
    }
  }

  /** Turn the discs a step, and put the ball on the one it is over, if any. */
  private turnDiscs(): void {
    let over = -1;
    for (let i = 0; i < this.discs.length; i++) {
      const { at, radius, speed } = this.discs[i];
      this.discAngles[i] = (this.discAngles[i] + speed * STEP) % 360;
      this.discBodies[i].setNextKinematicRotation(turnAbout(this.discAngles[i], this.discRotation));
      if (Math.hypot(this.ballPoint[0] - at[0], this.ballPoint[1] - at[1]) < radius) {
        over = i;
      }
    }
    if (over !== this.overDisc) {
      this.overDisc = over;
      this.floor.setEnabled(over < 0);
      for (let i = 0; i < this.discColliders.length; i++) {
        this.discColliders[i].setEnabled(i === over);
      }
    }
  }

  /** How far round disc `index` is, in degrees of the drawing. */
  discAngle(index: number): number {
    return this.discAngles[index];
  }

  private setShut(i: number, shut: boolean): void {
    if (this.shut[i] !== shut) {
      this.shut[i] = shut;
      this.gateColliders[i].setEnabled(shut);
    }
  }

  /**
   * Whether the ball is over the playfield rather than on it: in a track, or
   * higher than the playfield's parts, as on a deck.
   */
  ballRaised(): boolean {
    return this.riding >= 0 || this.ballAt.y > this.machine.partHeight;
  }

  /**
   * Let the ball into a track whose end it has just crossed on its way in (the
   * header's rules). It keeps the speed it has along the track.
   */
  private enterTracks(): void {
    const { ballRadius } = this.machine;
    const { ballAt, ballPoint, lineAt, lineWay, offLine } = this;
    for (let i = 0; i < this.lines.length; i++) {
      const line = this.lines[i];
      for (let e = 0; e < 2; e++) {
        const first = e === 0;
        const place = first ? 0 : line.points.length - 1;
        const end = line.points[place];
        const way = line.ways[place];
        const up = ballAt.y - ballRadius - end[2];
        if (Math.abs(up) > MOUTH_UP * ballRadius) {
          continue;
        }
        // The way in, across the table, and how far past the end the ball's
        // middle was as the step started and is now.
        const level = Math.hypot(way[0], way[1]) * (first ? 1 : -1);
        const inX = way[0] / level;
        const inY = way[1] / level;
        const x = ballAt.x - end[0];
        const y = -ballAt.z - end[1];
        const before = (ballPoint[0] - end[0]) * inX + (ballPoint[1] - end[1]) * inY;
        const now = x * inX + y * inY;
        if (before >= 0 || now < 0 || Math.abs(x * inY - y * inX) > MOUTH_ACROSS * ballRadius) {
          continue;
        }
        const v = this.ball.linvel();
        this.riding = i;
        this.rodeUp = first;
        this.along = first ? now : line.length - now;
        this.trackSpeed = v.x * way[0] - v.z * way[1] + v.y * way[2];
        alongLine(line, this.along, lineAt, lineWay);
        offLine[0] = ballAt.x - lineAt[0];
        offLine[1] = -ballAt.z - lineAt[1];
        offLine[2] = up;
        this.renewBall(false);
        this.covered = false;
        this.cover?.setEnabled(false);
        return;
      }
    }
  }

  /**
   * Take the ball one step along the track it is in, and let it go past
   * either end (the header's rules).
   */
  private ride(): void {
    const { tilt, ballRadius, tracks } = this.machine;
    const { lineAt: at, lineWay: way, offLine } = this;
    const line = this.lines[this.riding];
    alongLine(line, this.along, at, way);
    const pull =
      -GRAVITY * ROLLING * (Math.cos(tilt * DEGREES) * way[2] + Math.sin(tilt * DEGREES) * way[1]);
    this.trackSpeed += (pull - TRACK_DRAG * this.trackSpeed) * STEP;
    this.along += this.trackSpeed * STEP;
    alongLine(line, this.along, at, way);
    // Eased onto the line over its first stretch, from where it was let in.
    const inside = this.rodeUp ? this.along : line.length - this.along;
    const off = Math.min(1, Math.max(0, 1 - inside / MOUTH_SETTLE));
    const { vector } = this;
    vector.x = at[0] + offLine[0] * off;
    vector.y = at[2] + offLine[2] * off + ballRadius;
    vector.z = -(at[1] + offLine[1] * off);
    this.ball.setTranslation(vector, true);
    const v = this.trackSpeed;
    vector.x = way[0] * v;
    vector.y = way[2] * v;
    vector.z = -way[1] * v;
    this.ball.setLinvel(vector, true);
    // Rolling: about the line across the table square to the track.
    const spin = v / ballRadius;
    vector.x = -way[1] * spin;
    vector.y = 0;
    vector.z = -way[0] * spin;
    this.ball.setAngvel(vector, true);
    if (this.along >= 0 && this.along <= line.length) {
      return;
    }
    const last = this.along > line.length;
    const track = this.riding;
    this.riding = -1;
    this.renewBall(true);
    if (last === this.rodeUp && (last || tracks[track].bothWays)) {
      const t = this.ball.translation();
      this.ballAt.x = t.x;
      this.ballAt.y = t.y;
      this.ballAt.z = t.z;
      this.addHit("track", track, tracks[track].score);
    }
  }

  /** Whether flap `i` is held up by the ball, on its way through it. */
  gateLifted(i: number): boolean {
    const { ballRadius, gates } = this.machine;
    const { base } = gates[i];
    return (
      !this.shut[i] &&
      (base ? this.ballAt.y > base : !this.ballRaised()) &&
      this.through(i) > -ballRadius - GATE_THICKNESS &&
      this.pastEnd(i) < ballRadius
    );
  }

  /**
   * Measure every contact waiting to push, the ones begun this step among
   * them, by `Hit`'s rules: one that pushed on an earlier step is reported
   * now with the larger impact of the two; one that pushes now waits a step
   * more; one that has left reach without pushing is dropped.
   */
  private settleContacts(): void {
    for (let i = this.contactCount - 1; i >= 0; i--) {
      const contact = this.contacts[i];
      this.measure(contact.collider);
      const impact = this.impulse / this.ball.mass();
      if (contact.pushed) {
        const flipper = contact.kind === "flipper";
        const index = flipper ? this.sides[contact.index] : contact.index;
        this.addHit(contact.kind, index, contact.score).impact = Math.max(contact.impact, impact);
        if (flipper && this.rising[contact.index]) {
          // The swing's strike, which its own check must not report again.
          this.struck[contact.index] = true;
        }
        this.dropContact(i);
      } else if (impact > 0) {
        contact.impact = impact;
        contact.pushed = true;
      } else if (!this.reached) {
        this.dropContact(i);
      }
    }
  }

  private openContact(
    kind: Contact["kind"],
    index: number,
    score: number,
    collider: RAPIER.Collider,
  ): void {
    let contact = this.contacts[this.contactCount];
    if (!contact) {
      contact = { kind, index, score, collider, impact: 0, pushed: false };
      this.contacts.push(contact);
    }
    contact.kind = kind;
    contact.index = index;
    contact.score = score;
    contact.collider = collider;
    contact.impact = 0;
    contact.pushed = false;
    this.contactCount += 1;
  }

  /**
   * End the waits of part `index`'s contacts of `kind`, whose meeting was
   * reported another way: a flipper's by its swing, a slingshot's by its
   * kick.
   */
  private dropContacts(kind: Contact["kind"], index: number): void {
    for (let i = this.contactCount - 1; i >= 0; i--) {
      const contact = this.contacts[i];
      if (contact.kind === kind && contact.index === index) {
        this.dropContact(i);
      }
    }
  }

  /** Empty slot `i`, moving the last waiting contact into it. */
  private dropContact(i: number): void {
    const last = this.contactCount - 1;
    const dropped = this.contacts[i];
    this.contacts[i] = this.contacts[last];
    this.contacts[last] = dropped;
    this.contactCount = last;
  }

  /**
   * Find whether the ball is within reach of `collider`, into `reached`,
   * whether it touches it, into `touching`, and the normal impulse the last
   * step put between them, into `impulse`.
   */
  private measure(collider: RAPIER.Collider): void {
    this.reached = false;
    this.touching = false;
    this.impulse = 0;
    this.world.contactPair(this.ballCollider, collider, this.noteImpulse);
  }

  private readonly noteImpulse = (manifold: RAPIER.TempContactManifold): void => {
    if (manifold.numContacts() > 0) {
      this.reached = true;
    }
    if (manifold.numSolverContacts() > 0) {
      this.touching = true;
    }
    for (let i = 0; i < manifold.numContacts(); i++) {
      this.impulse += manifold.contactImpulse(i);
    }
  };

  /**
   * The next hit of the frame, from the pool, with the ball where it is at
   * the end of the step being run and its impact still to be measured.
   */
  private addHit(kind: Hit["kind"], index: number, score: number): Hit {
    const { hits } = this.result;
    let hit = this.hitPool[hits.length];
    if (!hit) {
      hit = { kind, index, score, impact: 0, ball: { x: 0, y: 0, z: 0 } };
      this.hitPool.push(hit);
    }
    hit.kind = kind;
    hit.index = index;
    hit.score = score;
    hit.impact = 0;
    hit.ball.x = this.ballAt.x;
    hit.ball.y = this.ballAt.y;
    hit.ball.z = this.ballAt.z;
    hits.push(hit);
    return hit;
  }

  private readonly noteCollision = (a: number, b: number, started: boolean): void => {
    const ball = this.ballCollider.handle;
    // A pair of the collider `dropBall` replaced can still report its end;
    // it is not this ball's.
    if (a !== ball && b !== ball) {
      return;
    }
    const other = a === ball ? b : a;
    // A slingshot's contact is followed to its end (the header's rules), so
    // its stop matters as well as its start.
    const slingshot = this.slingshots.get(other);
    if (slingshot !== undefined) {
      this.inContact[slingshot] = started;
      if (started) {
        this.kicked[slingshot] = false;
        this.openContact("slingshotSide", slingshot, 0, this.world.getCollider(other));
      }
      return;
    }
    if (!started) {
      return;
    }
    const bumper = this.bumpers.get(other);
    const post = this.posts.get(other);
    const standUp = this.standUps.get(other);
    const flipper = this.flipperIndex.get(other);
    const wall = this.wallIndex.get(other);
    const rail = this.railIndex.get(other);
    const gate = this.gateIndex.get(other);
    if (bumper !== undefined) {
      this.addHit("bumper", bumper, this.machine.bumpers[bumper].score);
    } else if (post !== undefined) {
      const { score } = this.machine.posts[post];
      this.openContact("post", post, score, this.world.getCollider(other));
    } else if (standUp !== undefined) {
      const { score } = this.machine.standUps[standUp];
      this.openContact("standUp", standUp, score, this.world.getCollider(other));
    } else if (flipper !== undefined) {
      if (this.rising[flipper]) {
        this.struck[flipper] = true;
      }
      this.openContact("flipper", flipper, 0, this.world.getCollider(other));
    } else if (wall !== undefined) {
      this.openContact("wall", wall, 0, this.world.getCollider(other));
    } else if (rail !== undefined) {
      this.openContact("rail", rail, 0, this.world.getCollider(other));
    } else if (gate !== undefined) {
      this.openContact("gate", gate, 0, this.world.getCollider(other));
    }
    // Anything else is the playfield or the glass, which is not a hit.
  };

  /**
   * A kick, a pop bumper's, a slingshot's or a drone's: the ball leaves along
   * `[x, y]` of the drawing at `kick`, keeping whatever it had across that
   * line. A bumper and a drone kick along the line from their centre, a
   * slingshot square to its face.
   */
  private kick(x: number, y: number, kick: number): void {
    const v = this.ball.linvel();
    const n = Math.hypot(x, y) || 1;
    const nx = x / n;
    const nz = -y / n;
    const along = v.x * nx + v.z * nz;
    this.ball.setLinvel(
      { x: v.x - along * nx + kick * nx, y: v.y, z: v.z - along * nz + kick * nz },
      true,
    );
  }

  dispose(): void {
    this.events.free();
    this.world.free();
  }
}

/**
 * Where a flipper is one step after `angle`: on its way to `raised` or back
 * to `rest`, at the speed each way has, and never past either.
 */
export function swing(angle: number, flipper: Flipper, raised: boolean): number {
  const target = raised ? flipper.raised : flipper.rest;
  const rate = (raised ? FLIPPER_RISE : FLIPPER_FALL) * STEP;
  if (Math.abs(target - angle) <= rate) {
    return target;
  }
  return angle + Math.sign(target - angle) * rate;
}
