// Reached by file rather than by package name: the package declares "module"
// but no "main", which the browser build resolves and a plain node resolution,
// such as the one under the tests, does not.
import RAPIER from "@dimforge/rapier3d/rapier.js";
import type { Flipper, Machine, Point } from "../machine/types.ts";
import {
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
  railRuns,
  slab,
  slingshotFace,
  type SlingshotFace,
  slingshotPoints,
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
 * A flap (`Gate`) is shut or open, by these rules, asked before every step of
 * where the ball's middle is: how far from the flap's line, whose through
 * side is the one `pass` points to, and whether alongside the flap or past an
 * end of it. Clear of something is further from it than the ball and half the
 * flap's thickness reach.
 *
 * Alongside the flap, where the ball can go through it:
 *
 * - On the through side, clear of the line, it shuts. The ball cannot come
 *   back through.
 * - On the other side, it opens.
 * - Otherwise, partway through or against the flap, it stays as it was. So
 *   a ball going through is not caught by a flap shutting on it and may
 *   still roll back, and one resting on a shut flap stays on it.
 *
 * Past an end of it, where the ball can only go round it:
 *
 * - On the other side, clear of the line, it opens.
 * - Otherwise it shuts once the ball is clear of the end. So a ball that
 *   comes round an end close by, as over the top of the lane's divider,
 *   finds it shut and is not taken for one partway through.
 * - Touching the end, it stays as it was, so that it never shuts on a ball.
 *
 * And wherever the ball is:
 *
 * - The ball put down by hand opens every flap first, and the next step's
 *   asking shuts those it stands clear of. One put down across a flap is
 *   partway through it.
 *
 * A flap is lifted (`gateLifted`) while the ball is in its way and it is
 * open. That is for the drawing, and the physics does not read it.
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

/** Steel: a rail gives back little and lets the ball slide along it. */
const RAIL_RESTITUTION = 0.2;
const RAIL_FRICTION = 0.1;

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

/**
 * A contact begun and not yet reported (see `Hit`), of any part but a
 * bumper or a slingshot's face:
 * what it would report, the collider to measure it on, the larger impact of
 * its steps so far, and whether a step has pushed.
 */
interface Contact {
  kind: "post" | "flipper" | "wall" | "rail" | "gate" | "slingshotSide";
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
 * arrives, which for a slow ball can be several steps later. So a post, a wall,
 * a rail, a flap, a flipper or a slingshot contact waits before it is reported,
 * by these rules:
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
  kind: "bumper" | "post" | "flipper" | "wall" | "rail" | "gate" | "slingshot" | "slingshotSide";
  /** The part's index in its list of the drawing; a flipper's is its side. */
  index: number;
  /**
   * What it scores. Nothing for a flipper, a wall, a rail, a flap or a
   * slingshot's side.
   */
  score: number;
  /**
   * How hard this part met the ball, in centimetres a second, or 0 for a bumper
   * or a slingshot's kick: the normal impulse the part's contact gave the ball,
   * over the ball's mass, which is the change it made to the ball's speed
   * square to the part, the speed it came in with and the speed it went out
   * with together. Every hit is measured on its own pair, so a contact in the
   * same step as a harder one elsewhere does not take on its loudness. A ball
   * glancing off a wall changes little; one flipped from rest changes by its
   * whole new speed.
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
   * One per flipper: "up" when it was raised since the last frame and "down"
   * when it was let go, which is when its coil clacks. A flipper raised and
   * let go again within one frame moved neither way as far as the table
   * says, since it never left its rest.
   */
  flippers: FlipperMove[];
  /**
   * The strength of a shot `launch` fired since the last frame, from 0 to 1,
   * or null for none.
   */
  launched: number | null;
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
  private readonly flipperBodies: RAPIER.RigidBody[];
  private readonly angles: number[];
  /**
   * One per flipper, written in place each step, so posing a flipper
   * allocates nothing.
   */
  private readonly rotations: RAPIER.Rotation[];
  private readonly raised: boolean[] = [false, false];
  /** What the last frame's result said each flipper was, raised or not. */
  private readonly reported: boolean[] = [false, false];
  /** Whether each flipper moved up during the step being run. */
  private readonly rising: boolean[] = [false, false];
  /** Whether each flipper's current swing up has struck the ball already. */
  private readonly struck: boolean[] = [false, false];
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
  private readonly wallIndex = new Map<number, number>();
  /** Each rail's runs, by collider, to the rail's index. */
  private readonly railIndex = new Map<number, number>();
  private readonly flipperIndex = new Map<number, Side>();
  private readonly gateIndex = new Map<number, number>();
  private readonly gateLines: GateLine[];
  private readonly gateColliders: RAPIER.Collider[] = [];
  /** Per flap, whether it is shut. */
  private readonly shut: boolean[];
  private launchedStrength: number | null = null;
  private readonly events = new RAPIER.EventQueue(true);
  private accumulator = 0;
  private wasDrained = false;
  private readonly result: StepResult = {
    hits: [],
    drained: false,
    flippers: [null, null],
    launched: null,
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
    this.world.createCollider(bouncy(floor, BOARD_RESTITUTION), fixed);
    // The glass, which nothing should reach; it is there so that nothing
    // which does leaves the table.
    const glass = RAPIER.ColliderDesc.cuboid(spanX / 2, 0.5, spanY / 2).setTranslation(
      centreX,
      machine.glassHeight + 0.5,
      centreZ,
    );
    this.world.createCollider(bouncy(glass, BOARD_RESTITUTION), fixed);
    for (const wall of machine.walls) {
      const { centre, length, angle } = wallPose(wall);
      const desc = RAPIER.ColliderDesc.cuboid(
        length / 2,
        machine.glassHeight / 2,
        WALL_THICKNESS / 2,
      )
        .setTranslation(centre[0], machine.glassHeight / 2, -centre[1])
        .setRotation(turnAbout(angle / DEGREES, rotation()))
        .setFriction(0.2);
      const collider = this.world.createCollider(bouncy(desc, DEFAULT_WALL_BOUNCE), fixed);
      this.wallIndex.set(collider.handle, this.walls.length);
      this.walls.push(collider);
    }
    for (const [index, bumper] of machine.bumpers.entries()) {
      const desc = RAPIER.ColliderDesc.cylinder(
        machine.glassHeight / 2,
        bumper.radius,
      ).setTranslation(bumper.at[0], machine.glassHeight / 2, -bumper.at[1]);
      const collider = this.world.createCollider(bouncy(desc, BUMPER_RESTITUTION), fixed);
      this.bumpers.set(collider.handle, index);
    }
    for (const [index, post] of machine.posts.entries()) {
      const desc = RAPIER.ColliderDesc.cylinder(
        machine.glassHeight / 2,
        post.radius,
      ).setTranslation(post.at[0], machine.glassHeight / 2, -post.at[1]);
      const collider = this.world.createCollider(bouncy(desc, RUBBER_RESTITUTION), fixed);
      this.posts.set(collider.handle, index);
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
          .setTranslation(centre[0], railHeight(machine), -centre[1])
          .setRotation(layAlong(angle))
          .setFriction(RAIL_FRICTION);
        const collider = this.world.createCollider(bouncy(desc, RAIL_RESTITUTION), fixed);
        this.railIndex.set(collider.handle, index);
      }
    }
    this.gateLines = machine.gates.map(gateLine);
    this.shut = machine.gates.map(() => false);
    for (const [index, gate] of machine.gates.entries()) {
      const { centre, length, angle } = wallPose(gate);
      const desc = RAPIER.ColliderDesc.cuboid(
        length / 2,
        machine.glassHeight / 2,
        GATE_THICKNESS / 2,
      )
        .setTranslation(centre[0], machine.glassHeight / 2, -centre[1])
        .setRotation(turnAbout(angle / DEGREES, rotation()))
        .setFriction(RAIL_FRICTION)
        .setEnabled(false);
      const collider = this.world.createCollider(bouncy(desc, RAIL_RESTITUTION), fixed);
      this.gateIndex.set(collider.handle, index);
      this.gateColliders.push(collider);
    }

    this.angles = machine.flippers.map((flipper) => flipper.rest);
    this.rotations = machine.flippers.map(() => rotation());
    this.flipperColliders = [];
    this.flipperBodies = machine.flippers.map((flipper, index) => {
      const body = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.kinematicPositionBased()
          .setTranslation(flipper.pivot[0], 0, -flipper.pivot[1])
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
      this.flipperIndex.set(collider.handle, index as Side);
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
    // Moved by hand, so no meeting the ball was part of happens now (`Hit`).
    // Rapier keeps a pair, and the impulse it last pushed with, across a
    // move, so the ball's collider is made anew: every pair it had ends, and
    // the next step starts a pair with whatever the ball is in reach of.
    this.world.removeCollider(this.ballCollider, false);
    this.ballCollider = this.createBallCollider();
    this.contactCount = 0;
    // The slingshots' contacts end with the pairs, and a ball put down
    // starts afresh: whatever it is put against may kick, the slingshot it
    // has just kicked off included, since the next step starts its contact
    // anew.
    this.inContact.fill(false);
    this.kicked.fill(false);
    for (let i = 0; i < this.shut.length; i++) {
      this.setShut(i, false);
    }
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

  setFlipper(side: Side, raised: boolean): void {
    this.raised[side] = raised;
  }

  /** The flipper's angle, in the drawing's degrees. */
  flipperAngle(side: Side): number {
    return this.angles[side];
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
    const { flippers } = this.machine;
    for (let i = 0; i < flippers.length; i++) {
      const from = this.angles[i];
      this.angles[i] = swing(from, flippers[i], this.raised[i]);
      const rising = this.raised[i] && this.angles[i] !== from;
      if (rising && !this.rising[i]) {
        // A swing up begins, from rest or from partway down, and has struck
        // nothing yet.
        this.struck[i] = false;
      }
      this.rising[i] = rising;
      this.flipperBodies[i].setNextKinematicRotation(turnAbout(this.angles[i], this.rotations[i]));
    }
    this.turnGates();
    this.world.step(this.events);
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
    for (let i = 0; i < flippers.length; i++) {
      // A ball resting on a flipper as it swings up was met before the swing
      // and raises no event of its own, so the swing asks.
      if (this.rising[i] && !this.struck[i]) {
        this.measure(this.flipperColliders[i]);
        if (this.touching) {
          this.struck[i] = true;
          this.addHit("flipper", i, 0).impact = this.impulse / this.ball.mass();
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
    const drained = -this.ballAt.z < this.machine.drain;
    if (drained && !this.wasDrained) {
      this.result.drained = true;
    }
    this.wasDrained = drained;
    // Where the next step starts from, with no read of its own.
    this.ballPoint[0] = this.ballAt.x;
    this.ballPoint[1] = -this.ballAt.z;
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
    const clear = this.machine.ballRadius + GATE_THICKNESS / 2;
    for (let i = 0; i < this.shut.length; i++) {
      const through = this.through(i);
      const past = this.pastEnd(i);
      if (through < (past > 0 ? -clear : 0)) {
        this.setShut(i, false);
      } else if (Math.hypot(through, past) > clear) {
        this.setShut(i, true);
      }
    }
  }

  private setShut(i: number, shut: boolean): void {
    if (this.shut[i] !== shut) {
      this.shut[i] = shut;
      this.gateColliders[i].setEnabled(shut);
    }
  }

  /** Whether flap `i` is held up by the ball, on its way through it. */
  gateLifted(i: number): boolean {
    const { ballRadius } = this.machine;
    return (
      !this.shut[i] &&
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
        this.addHit(contact.kind, contact.index, contact.score).impact = Math.max(
          contact.impact,
          impact,
        );
        if (contact.kind === "flipper" && this.rising[contact.index]) {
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
    const flipper = this.flipperIndex.get(other);
    const wall = this.wallIndex.get(other);
    const rail = this.railIndex.get(other);
    const gate = this.gateIndex.get(other);
    if (bumper !== undefined) {
      this.addHit("bumper", bumper, this.machine.bumpers[bumper].score);
    } else if (post !== undefined) {
      const { score } = this.machine.posts[post];
      this.openContact("post", post, score, this.world.getCollider(other));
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
   * A kick, a pop bumper's or a slingshot's: the ball leaves along `[x, y]`
   * of the drawing at `kick`, keeping whatever it had across that line. A
   * bumper kicks along the line from its centre, a slingshot square to its
   * face.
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
