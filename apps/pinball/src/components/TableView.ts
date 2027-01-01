import * as THREE from "three";
import { ConvexGeometry } from "three/examples/jsm/geometries/ConvexGeometry.js";
import { $, children, useFrame } from "justdom-three";
import { component, type Derived, effects, onCleanup } from "justdom-signal";
import type { Cabinet } from "../cabinet.ts";
import {
  allFlippers,
  bumperShape,
  deckPoints,
  DEGREES,
  FLOOR_THICKNESS,
  flipperBladePoints,
  GATE_THICKNESS,
  gateLine,
  layAlong,
  postHeight,
  RAIL_RADIUS,
  railHeight,
  railRuns,
  slab,
  slingshotFace,
  slingshotPoints,
  STAND_UP_HEIGHT,
  STAND_UP_THICKNESS,
  WALL_THICKNESS,
  wallPose,
} from "../machine/geometry.ts";
import type { Accented, Gate, Machine, Point, Post } from "../machine/types.ts";
import { palette } from "../palette.ts";
import type { Settings } from "../settings.ts";
import {
  ballOcclusion,
  ballSpread,
  bladeOcclusion,
  levelUnder,
  type Occlusion,
  type OcclusionBake,
  occlusionOf,
} from "../style/occlusion.ts";
import { DECK_OPACITY } from "../style/preview.ts";
import { bumperFace } from "../style/print.ts";
import type { Decor, LampColors } from "../style/types.ts";
import Ornaments from "./Ornaments.ts";
import { layCapFace, slingshotTop } from "./faces.ts";
import Glass from "./Glass.ts";
import LampsView, { DECK_ORDER, SHADE_ORDER } from "./LampsView.ts";
import PickupsView from "./PickupsView.ts";
import { drawShade, MovingShade, SHADE_LIFT, shadeFoot } from "./shade.ts";
import { chuteGeometry, trackGeometry } from "./trackGeometry.ts";

/**
 * The machine, drawn.
 *
 * Everything standing on the playfield is built once from the drawing, with the
 * same measurements the physics took off it (`machine/geometry.ts`), and then
 * only the ball, the flippers and the flaps move: once a frame their poses are
 * read off the table into meshes already there, with nothing allocated on the
 * way.
 *
 * Every colour but the ball's is the theme's (`decor.theme`). The playfield's
 * top is the theme's printed art (`decor.art`), drawn once
 * into a texture, and `LampsView` lights the lamps over it and draws
 * the ball's tail.
 *
 * The parts shade the playfield round them (`style/occlusion.ts`). What stands
 * still is worked out over the first frames and painted into the art's
 * texture, so it costs nothing to draw after that. A flipper and the ball each
 * carry a soft shade of their own over it.
 *
 * The group is the physics' frame, tilted by the machine's slope and scaled
 * from centimetres to metres, so a position read off a Rapier body goes
 * straight into a mesh's position.
 */

/** How long a lamp stays lit after a hit, in seconds. */
const LAMP_TIME = 0.16;

/**
 * A rail's standoffs, the pins it stands on at each of its points, as a
 * share of the rod's radius. Thinner than the rod and under it, so a ball
 * against the rod never reaches one, and the physics leaves them out.
 */
const STANDOFF_SHARE = 0.6;

/**
 * A flap as it is drawn: a plate hung by its top edge this high over the
 * level it is on, `GATE_DROP` deep. It swings up by `GATE_SWING` for the ball,
 * which puts its lower edge over the ball, and closes most of the way in
 * `GATE_TIME` seconds. The physics opens and shuts it at once
 * (`physics/table.ts`), and the swing is only drawn.
 */
const GATE_TOP = 3.1;
const GATE_DROP = 2.6;
const GATE_SWING = 85 * DEGREES;
const GATE_TIME = 0.08;

/**
 * How brightly a cap or a slingshot with a picture on it glows with no hit, so
 * that the picture shows in its own colours, and how brightly for a hit.
 */
const FACE_GLOW = 0.12;
const FACE_LIT = 1.1;

/** How far under the tops of the walls round it a plastic lies. */
const PLASTIC_DROP = 0.12;

/** How far over a slingshot its face lies. */
const FACE_LIFT = 0.03;

/**
 * How far a post is drawn over the walls, in centimetres. Delta's posts and
 * most of Nova's stand on the end of a wall, and with their tops at one height
 * the two flicker through each other. The drawn glass is higher still
 * (`GLASS_LIFT`).
 */
const POST_LIFT = 0.05;

/**
 * How tall a post is drawn: as the physics has it, and a little over the walls
 * if it is as tall as they are. One under a deck still ends at the deck.
 */
export function drawnPostHeight(machine: Machine, post: Post): number {
  const height = postHeight(machine, post);
  return height === machine.partHeight ? height + POST_LIFT : height;
}

/** How far over the playfield a disc is drawn, under the lamps and the shades. */
const DISC_LIFT = 0.01;

/** How brightly a lit stand-up target glows. */
const TARGET_GLOW = 1.1;

/**
 * One kind of part's lamps, one each: lit by a hit, for a moment of the time
 * `tick` is told has passed, which is none while the game is paused.
 */
export class Lamps {
  /** How many seconds each lamp has left. */
  private readonly left: number[];

  constructor(count: number) {
    this.left = new Array<number>(count).fill(0);
  }

  flash(index: number): void {
    this.left[index] = LAMP_TIME;
  }

  tick(dt: number): void {
    for (let i = 0; i < this.left.length; i++) {
      this.left[i] = Math.max(0, this.left[i] - dt);
    }
  }

  lit(index: number): boolean {
    return this.left[index] > 0;
  }
}

/** The lamps of the parts that light: a bumper's cap and a slingshot. */
export interface TableLamps {
  bumper: Lamps;
  slingshot: Lamps;
}

export function createLamps(machine: Machine): TableLamps {
  return {
    bumper: new Lamps(machine.bumpers.length),
    slingshot: new Lamps(machine.slingshots.length),
  };
}

/**
 * Which way about its own line a flap swings to let the ball through: its
 * lower edge goes the way the ball does.
 */
function gateSwing(gate: Gate): 1 | -1 {
  const { along, through } = gateLine(gate);
  // Turned by a positive angle about the flap's line, an edge hanging down
  // goes to the left of the line as the drawing shows it.
  return along[0] * through[1] - along[1] * through[0] > 0 ? 1 : -1;
}

/** The convex hull of a cloud of points laid out as `x, y, z` triples. */
function hull(points: Float32Array): ConvexGeometry {
  const vectors: THREE.Vector3[] = [];
  for (let i = 0; i < points.length; i += 3) {
    vectors.push(new THREE.Vector3(points[i], points[i + 1], points[i + 2]));
  }
  return new ConvexGeometry(vectors);
}

function lambert(color: string): THREE.MeshLambertMaterial {
  return new THREE.MeshLambertMaterial({ color });
}

/** The same for a part darkened at its foot (`shadeFoot`). */
function shadedLambert(color: string): THREE.MeshLambertMaterial {
  return new THREE.MeshLambertMaterial({ color, vertexColors: true });
}

/**
 * A plastic, `height` over the playfield, with the places in the printed art's
 * texture that are straight under it.
 */
function plasticGeometry(
  corners: readonly Point[],
  height: number,
  { min, max }: ReturnType<typeof slab>,
): THREE.BufferGeometry {
  const geometry = new THREE.ShapeGeometry(
    new THREE.Shape(corners.map(([x, y]) => new THREE.Vector2(x, y))),
  );
  const { position, uv } = geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    uv.setXY(
      i,
      (position.getX(i) - min[0]) / (max[0] - min[0]),
      (position.getY(i) - min[1]) / (max[1] - min[1]),
    );
  }
  // The drawing's (x, y) is the physics' (x, -z).
  return geometry.rotateX(-Math.PI / 2).translate(0, height, 0);
}

/** Load a picture, or nothing if it cannot be. */
function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = url;
  });
}

/** How wide the printed art is drawn, in pixels. */
const ART_WIDTH = 1024;

/**
 * How long a frame spends on the playfield's shade until it is done, in ms. It
 * stops at the end of the row it is on.
 */
const BAKE_TIME = 2;

/**
 * The printed art as a texture over the machine's slab, with the parts' shade
 * laid over it. A theme's picture goes under its SVG. The plastics are drawn
 * over the shade, from the picture or in the walls' colour, since they cover
 * what is under them and their own mesh takes this texture. The browser reads
 * the pictures and the shade is worked out over some frames (`frame`),
 * whichever is done first; until the art is read the texture is the theme's
 * shade colour. The art is kept without the shade, so that the shade can be
 * drawn again darker or lighter (`occlusion`).
 */
class PrintedArt {
  readonly texture: THREE.CanvasTexture;
  private readonly context: CanvasRenderingContext2D | null;
  private readonly art: HTMLCanvasElement;
  private readonly bake: OcclusionBake;
  /** The theme's picture, once it is loaded. */
  private picture: HTMLImageElement | null = null;
  /** How dark the shade is to be drawn, as `Theme.occlusion` has it. */
  private occlusion = 0;
  /** Whether the texture is behind the art, the shade or how dark that is. */
  private stale = true;

  constructor(
    private readonly machine: Machine,
    private readonly decor: Decor,
  ) {
    const { art, theme } = decor;
    const { min, max } = slab(machine);
    const canvas = document.createElement("canvas");
    canvas.width = ART_WIDTH;
    canvas.height = Math.round((ART_WIDTH * (max[1] - min[1])) / (max[0] - min[0]));
    this.art = document.createElement("canvas");
    this.art.width = canvas.width;
    this.art.height = canvas.height;
    this.bake = occlusionOf(machine);
    this.context = canvas.getContext("2d");
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
    const plain = this.art.getContext("2d");
    if (plain) {
      plain.fillStyle = theme.shade.color;
      plain.fillRect(0, 0, canvas.width, canvas.height);
    }
    const url = URL.createObjectURL(new Blob([art], { type: "image/svg+xml" }));
    const { picture } = theme;
    void Promise.all([picture ? loadImage(picture.url) : null, loadImage(url)]).then(
      ([under, over]) => {
        URL.revokeObjectURL(url);
        this.picture = under;
        if (under && plain) {
          this.lay(plain, under);
        }
        if (over) {
          plain?.drawImage(over, 0, 0, canvas.width, canvas.height);
        }
        this.stale = true;
      },
    );
  }

  /** Cover a canvas with a picture in its own shape, from the near end. */
  private lay(context: CanvasRenderingContext2D, picture: HTMLImageElement): void {
    const { width, height } = this.art;
    const scale = Math.max(width / picture.width, height / picture.height);
    const [w, h] = [picture.width * scale, picture.height * scale];
    context.drawImage(picture, (width - w) / 2, height - h, w, h);
  }

  /** Say how dark the shade is, which the next frame draws. */
  shade(occlusion: number): void {
    this.occlusion = occlusion;
    this.stale = true;
  }

  /**
   * Once a frame: work on the shade for `BAKE_TIME` until it is done, and paint
   * the texture if anything in it has changed, however many times it did.
   */
  frame(): void {
    if (!this.bake.done) {
      const end = performance.now() + BAKE_TIME;
      while (!this.bake.done && performance.now() < end) {
        this.bake.step();
      }
      this.stale ||= this.bake.done;
    }
    if (this.stale) {
      this.stale = false;
      this.paint();
    }
  }

  private paint(): void {
    const { context, art, bake, occlusion } = this;
    if (!context) {
      return;
    }
    context.drawImage(art, 0, 0);
    if (bake.done) {
      drawShade(context, bake.map, occlusion);
    }
    this.paintPlastics(context);
    this.texture.needsUpdate = true;
  }

  /** Print the plastics, over whatever is under them. */
  private paintPlastics(context: CanvasRenderingContext2D): void {
    const { machine, picture } = this;
    if (machine.plastics.length === 0) {
      return;
    }
    const { min, max } = slab(machine);
    const { width, height } = this.art;
    context.save();
    context.beginPath();
    for (const corners of machine.plastics) {
      corners.forEach(([x, y], i) => {
        const px = ((x - min[0]) / (max[0] - min[0])) * width;
        const py = ((max[1] - y) / (max[1] - min[1])) * height;
        if (i === 0) {
          context.moveTo(px, py);
        } else {
          context.lineTo(px, py);
        }
      });
      context.closePath();
    }
    context.clip();
    if (picture) {
      this.lay(context, picture);
    } else {
      context.fillStyle = this.decor.theme.parts.wall;
      context.fillRect(0, 0, width, height);
    }
    context.restore();
  }
}

/**
 * Draws the cabinet standing now, and draws the next one afresh. `sounds` is
 * the object holding the machine's voices, which goes in the group so that a
 * position read off the table is where a sound is heard. The Shading and Glass
 * settings change what is drawn already, with nothing built afresh.
 */
const TableView = component(
  (
    ctx: WeakKey,
    cabinet: Derived<Cabinet>,
    sounds: THREE.Object3D,
    settings: Readonly<Pick<Settings, "shading" | "glass">>,
  ) => {
    const { machine, decor, table, pickups, banks, lights, trail, lamps, shake } = cabinet.get();
    const { parts, glow, shade, faces, accents, rim } = decor.theme;
    /** The colour of a part that stands out, if the theme has one for it. */
    const accentOf = ({ accent }: Accented) =>
      accent === undefined ? undefined : accents?.[accent];
    const box = slab(machine);
    const spanX = box.max[0] - box.min[0];
    const spanY = box.max[1] - box.min[1];
    const centreX = (box.min[0] + box.max[0]) / 2;
    const centreZ = -(box.min[1] + box.max[1]) / 2;

    const print = new PrintedArt(machine, decor);
    onCleanup(() => print.texture.dispose());
    const materials = {
      print: new THREE.MeshLambertMaterial({ map: print.texture }),
      slabSide: lambert(shade.color),
      cabinet: lambert(parts.cabinet),
      wall: shadedLambert(parts.wall),
      post: shadedLambert(parts.post),
      flipper: shadedLambert(parts.flipper),
      skirt: shadedLambert(parts.skirt),
      gate: lambert(parts.gate),
      // Clear, and tinted, so that the playfield and the ball show through it.
      deck: new THREE.MeshLambertMaterial({
        color: parts.deck,
        transparent: true,
        opacity: DECK_OPACITY,
        depthWrite: false,
      }),
      rail: new THREE.MeshStandardMaterial({
        color: parts.rail,
        metalness: 1,
        roughness: 0.3,
      }),
      ball: new THREE.MeshStandardMaterial({
        color: palette.ball,
        metalness: 1,
        roughness: 0.12,
      }),
    };
    // One per bumper, since each cap lights on its own.
    const capColors = machine.bumpers.map(
      (_, index): LampColors | undefined => faces?.caps[bumperFace(faces, index)],
    );
    const caps = capColors.map(
      (own, index) =>
        new THREE.MeshStandardMaterial({
          color: own?.lit ?? accentOf(machine.bumpers[index]) ?? parts.cap,
          emissive: own?.lit ?? glow,
          emissiveIntensity: 0,
          roughness: 0.4,
        }),
    );
    // With a theme's pictures, one more per cap and per slingshot for its top.
    const facesMap = faces ? new THREE.TextureLoader().load(faces.url) : null;
    if (facesMap) {
      facesMap.colorSpace = THREE.SRGBColorSpace;
      facesMap.anisotropy = 4;
      onCleanup(() => facesMap.dispose());
    }
    const faced = (count: number) =>
      Array.from(
        { length: facesMap ? count : 0 },
        () =>
          new THREE.MeshStandardMaterial({
            map: facesMap,
            emissiveMap: facesMap,
            emissive: "white",
            emissiveIntensity: FACE_GLOW,
            roughness: 0.4,
          }),
      );
    const capFaces = faced(machine.bumpers.length);
    const slingFaces = faced(machine.slingshots.length);
    // One per slingshot, lit by its own kicks.
    const slings = machine.slingshots.map(
      () =>
        new THREE.MeshStandardMaterial({
          color: parts.slingshot,
          vertexColors: true,
          emissive: glow,
          emissiveIntensity: 0,
          roughness: 0.5,
        }),
    );
    // One per stand-up target, as bright as its bank has it.
    const targetPlates = machine.standUps.map(
      (standUp) =>
        new THREE.MeshStandardMaterial({
          color: accentOf(standUp) ?? parts.slingshot,
          vertexColors: true,
          emissive: glow,
          emissiveIntensity: 0,
          roughness: 0.5,
        }),
    );
    const accentWalls = (accents ?? []).map(shadedLambert);
    const chutes = (accents ?? [parts.rail]).map(
      (color) => new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide }),
    );
    const rimMaterial = lambert(rim ?? parts.cabinet);
    const geometries: THREE.BufferGeometry[] = [];
    const keep = <T extends THREE.BufferGeometry>(geometry: T): T => {
      geometries.push(geometry);
      return geometry;
    };
    // The parts that stand on their level, darker at the foot, and the shades
    // the moving ones carry. The group's own effect below shades them all.
    const feet: THREE.BufferGeometry[] = [];
    const standing = <T extends THREE.BufferGeometry>(geometry: T): T => {
      feet.push(geometry);
      return keep(geometry);
    };
    const shades: MovingShade[] = [];
    const carried = (map: Occlusion): MovingShade["mesh"] => {
      const moving = new MovingShade(map);
      shades.push(moving);
      onCleanup(() => moving.dispose());
      return moving.mesh;
    };
    onCleanup(() => {
      for (const material of [
        ...Object.values(materials),
        ...caps,
        ...slings,
        ...targetPlates,
        ...capFaces,
        ...slingFaces,
        ...accentWalls,
        ...chutes,
        rimMaterial,
      ]) {
        material.dispose();
      }
      for (const geometry of geometries) {
        geometry.dispose();
      }
    });

    const ballMesh = new THREE.Mesh(
      keep(new THREE.SphereGeometry(machine.ballRadius, 32, 24)),
      materials.ball,
    );
    const ballShadow = carried(ballOcclusion());
    ballShadow.renderOrder = SHADE_ORDER;
    const flipperMeshes = allFlippers(machine).map((flipper) => {
      const mesh = new THREE.Mesh(standing(hull(flipperBladePoints(flipper))), materials.flipper);
      mesh.position.set(flipper.pivot[0], flipper.base ?? 0, -flipper.pivot[1]);
      mesh.rotation.y = flipper.rest * DEGREES;
      const shadow = carried(bladeOcclusion(flipper));
      shadow.position.y = SHADE_LIFT;
      // One on the playfield is under a deck's tint, and one on a deck over it.
      shadow.renderOrder = flipper.base ? SHADE_ORDER : 0;
      mesh.add(shadow);
      return mesh;
    });
    const capMeshes = machine.bumpers.map((bumper, index) => {
      const { capRadius, capHeight, capCentre } = bumperShape(machine, bumper);
      const geometry = keep(new THREE.CylinderGeometry(capRadius, capRadius, capHeight, 32));
      if (faces) {
        layCapFace(geometry, capRadius, bumperFace(faces, index));
      }
      // A cylinder's side, its top and its bottom each take a material.
      const mesh = new THREE.Mesh(
        geometry,
        faces ? [caps[index], capFaces[index], caps[index]] : caps[index],
      );
      mesh.position.set(bumper.at[0], (bumper.base ?? 0) + capCentre, -bumper.at[1]);
      return mesh;
    });

    // Each disc is the field's own art where it lies, turning.
    const discMeshes = (machine.discs ?? []).map(({ at, radius }) => {
      const geometry = keep(new THREE.CircleGeometry(radius, 64));
      const { position, uv } = geometry.attributes;
      for (let i = 0; i < position.count; i++) {
        uv.setXY(
          i,
          (at[0] + position.getX(i) - box.min[0]) / spanX,
          (at[1] + position.getY(i) - box.min[1]) / spanY,
        );
      }
      const mesh = new THREE.Mesh(geometry.rotateX(-Math.PI / 2), materials.print);
      mesh.position.set(at[0], DISC_LIFT, -at[1]);
      return mesh;
    });

    // Each hangs from a group along its top edge, which is what swings.
    const gateHinges = machine.gates.map((gate) => {
      const { centre, length, angle } = wallPose(gate);
      const mesh = new THREE.Mesh(
        keep(new THREE.BoxGeometry(length, GATE_DROP, GATE_THICKNESS)),
        materials.gate,
      );
      mesh.position.y = -GATE_DROP / 2;
      const hinge = new THREE.Group();
      hinge.add(mesh);
      hinge.position.set(centre[0], (gate.base ?? 0) + GATE_TOP, -centre[1]);
      // Turned about the hinge last, in the flap's own frame, so the swing is
      // `rotation.x` whichever way the flap runs.
      hinge.rotation.order = "YXZ";
      hinge.rotation.y = angle;
      return hinge;
    });
    // The way through each flap, as the sign of its swing.
    const gateSwings = machine.gates.map((gate) => gateSwing(gate) * GATE_SWING);
    let last: number | undefined;

    // The whole table, which a nudge moves along its own slope.
    const whole = new THREE.Group();
    const slopeUp = Math.sin(machine.tilt * DEGREES);
    const slopeAlong = Math.cos(machine.tilt * DEGREES);

    const pose = { x: 0, y: 0, z: 0 };
    const rotation = { x: 0, y: 0, z: 0, w: 1 };
    const ballAt: [number, number] = [0, 0];
    useFrame(ctx, (time) => {
      whole.position.set(shake.x / 100, (shake.y * slopeUp) / 100, (-shake.y * slopeAlong) / 100);
      print.frame();
      table.readBall(pose);
      ballAt[0] = pose.x;
      ballAt[1] = -pose.z;
      const level = levelUnder(machine, ballAt, pose.y - machine.ballRadius);
      const spread = ballSpread(pose.y - level, machine.ballRadius);
      ballShadow.position.set(pose.x, level + SHADE_LIFT, pose.z);
      ballShadow.scale.setScalar(machine.ballRadius * spread);
      ballShadow.material.opacity = 1 / (spread * spread);
      ballMesh.position.set(pose.x, pose.y, pose.z);
      table.readBallRotation(rotation);
      ballMesh.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);
      for (let i = 0; i < flipperMeshes.length; i++) {
        flipperMeshes[i].rotation.y = table.flipperAngle(i) * DEGREES;
      }
      for (let i = 0; i < discMeshes.length; i++) {
        discMeshes[i].rotation.y = table.discAngle(i) * DEGREES;
      }
      const closed = last === undefined ? 1 : 1 - Math.exp(-(time - last) / 1000 / GATE_TIME);
      last = time;
      for (let i = 0; i < gateHinges.length; i++) {
        const { rotation: swung } = gateHinges[i];
        // Up at once, since the ball would otherwise go through it.
        swung.x = table.gateLifted(i) ? gateSwings[i] : swung.x * (1 - closed);
      }
      for (let i = 0; i < caps.length; i++) {
        caps[i].emissiveIntensity = lamps.bumper.lit(i) ? 1.4 : 0;
      }
      for (let i = 0; i < slings.length; i++) {
        slings[i].emissiveIntensity = lamps.slingshot.lit(i) ? 1.2 : 0;
      }
      for (let i = 0; i < capFaces.length; i++) {
        capFaces[i].emissiveIntensity = lamps.bumper.lit(i) ? FACE_LIT : FACE_GLOW;
      }
      for (let i = 0; i < slingFaces.length; i++) {
        slingFaces[i].emissiveIntensity = lamps.slingshot.lit(i) ? FACE_LIT : FACE_GLOW;
      }
      for (let i = 0; i < targetPlates.length; i++) {
        targetPlates[i].emissiveIntensity = TARGET_GLOW * banks.levels[i];
      }
    });

    const wallGeometry = standing(new THREE.BoxGeometry(1, machine.partHeight, WALL_THICKNESS));
    const targetGeometry = standing(new THREE.BoxGeometry(1, STAND_UP_HEIGHT, STAND_UP_THICKNESS));
    const rodHeight = railHeight(machine);
    const standoffGeometry = keep(
      new THREE.CylinderGeometry(
        RAIL_RADIUS * STANDOFF_SHARE,
        RAIL_RADIUS * STANDOFF_SHARE,
        rodHeight,
        8,
      ),
    );

    return $(whole, [
      effects((o) => {
        o.rotation.x = machine.tilt * DEGREES;
        o.scale.setScalar(0.01);
      }),
      effects(() => {
        const occlusion = decor.theme.occlusion * settings.shading;
        print.shade(occlusion);
        for (const geometry of feet) {
          shadeFoot(geometry, occlusion);
        }
        for (const moving of shades) {
          moving.draw(occlusion);
        }
      }),
      children(
        // The playfield, as the slab the physics has under the ball with the
        // art printed on its top face, the third of a box's six, and the
        // cabinet it sits in: a deeper box of the same footprint.
        $(
          new THREE.Mesh(keep(new THREE.BoxGeometry(spanX, FLOOR_THICKNESS, spanY)), [
            materials.slabSide,
            materials.slabSide,
            materials.print,
            materials.slabSide,
            materials.slabSide,
            materials.slabSide,
          ]),
          [
            effects((o) => {
              o.position.set(centreX, -FLOOR_THICKNESS / 2, centreZ);
            }),
          ],
        ),
        $(
          new THREE.Mesh(keep(new THREE.BoxGeometry(spanX + 6, 14, spanY + 6)), materials.cabinet),
          [
            effects((o) => {
              o.position.set(centreX, -FLOOR_THICKNESS - 7, centreZ);
            }),
          ],
        ),
        ...machine.walls.map((wall) => {
          const { centre, length, angle } = wallPose(wall);
          return $(new THREE.Mesh(wallGeometry, accentWalls[wall.accent ?? -1] ?? materials.wall), [
            effects((o) => {
              o.position.set(centre[0], machine.partHeight / 2, -centre[1]);
              o.rotation.y = angle;
              o.scale.x = length;
            }),
          ]);
        }),
        ...machine.plastics.map((corners) =>
          $(
            new THREE.Mesh(
              keep(plasticGeometry(corners, machine.partHeight - PLASTIC_DROP, box)),
              materials.print,
            ),
          ),
        ),
        ...machine.standUps.map((standUp, index) => {
          const { centre, length, angle } = wallPose(standUp);
          return $(new THREE.Mesh(targetGeometry, targetPlates[index]), [
            effects((o) => {
              o.position.set(centre[0], STAND_UP_HEIGHT / 2, -centre[1]);
              o.rotation.y = angle;
              o.scale.x = length;
            }),
          ]);
        }),
        ...machine.bumpers.map((bumper) => {
          const { skirtHeight } = bumperShape(machine, bumper);
          return $(
            new THREE.Mesh(
              standing(new THREE.CylinderGeometry(bumper.radius, bumper.radius, skirtHeight, 32)),
              materials.skirt,
            ),
            [
              effects((o) => {
                o.position.set(bumper.at[0], (bumper.base ?? 0) + skirtHeight / 2, -bumper.at[1]);
              }),
            ],
          );
        }),
        ...capMeshes.map((mesh) => $(mesh)),
        ...machine.posts.map((post) => {
          const height = drawnPostHeight(machine, post);
          return $(
            new THREE.Mesh(
              standing(new THREE.CylinderGeometry(post.radius, post.radius, height, 16)),
              materials.post,
            ),
            [
              effects((o) => {
                o.position.set(post.at[0], height / 2, -post.at[1]);
              }),
            ],
          );
        }),
        // A slingshot too thin to have a face is left out, as the physics
        // leaves it out: both go by `slingshotFace`.
        ...machine.slingshots.flatMap((slingshot, index) =>
          slingshotFace(slingshot)
            ? [
                $(
                  new THREE.Mesh(
                    standing(hull(slingshotPoints(machine, slingshot))),
                    slings[index],
                  ),
                ),
                ...(facesMap
                  ? [
                      $(
                        new THREE.Mesh(
                          keep(slingshotTop(slingshot, machine.partHeight + FACE_LIFT)),
                          slingFaces[index],
                        ),
                      ),
                    ]
                  : []),
              ]
            : [],
        ),
        ...machine.rails.flatMap((rail) => [
          ...railRuns(rail).map(({ centre, length, angle }) =>
            $(
              new THREE.Mesh(
                keep(new THREE.CapsuleGeometry(RAIL_RADIUS, length, 4, 12)),
                materials.rail,
              ),
              [
                effects((o) => {
                  o.position.set(centre[0], (rail.base ?? 0) + rodHeight, -centre[1]);
                  const q = layAlong(angle);
                  o.quaternion.set(q.x, q.y, q.z, q.w);
                }),
              ],
            ),
          ),
          ...rail.points.map((point) =>
            $(new THREE.Mesh(standoffGeometry, materials.rail), [
              effects((o) => {
                o.position.set(point[0], (rail.base ?? 0) + rodHeight / 2, -point[1]);
              }),
            ]),
          ),
        ]),
        ...machine.decks.map((deck) =>
          $(new THREE.Mesh(keep(hull(deckPoints(deck))), materials.deck), [
            effects((o) => {
              o.renderOrder = DECK_ORDER;
            }),
          ]),
        ),
        ...machine.tracks.map((track) =>
          $(new THREE.Mesh(keep(trackGeometry(machine, track)), materials.rail)),
        ),
        ...machine.tracks.flatMap((track) => {
          const chute = chuteGeometry(track);
          return chute
            ? [$(new THREE.Mesh(keep(chute), chutes[track.accent ?? 0] ?? chutes[0]))]
            : [];
        }),
        // The frame stands on the cabinet's edge, up to the glass.
        ...(rim
          ? (
              [
                [box.min[0] - 1.5, centreZ, 3, spanY + 6, machine.glassHeight],
                [box.max[0] + 1.5, centreZ, 3, spanY + 6, machine.glassHeight],
                [centreX, -box.max[1] - 1.5, spanX, 3, machine.partHeight + 1],
                [centreX, -box.min[1] + 1.5, spanX, 3, machine.glassHeight],
              ] as const
            ).map(([x, z, wide, long, tall]) =>
              $(new THREE.Mesh(keep(new THREE.BoxGeometry(wide, tall, long)), rimMaterial), [
                effects((o) => {
                  o.position.set(x, tall / 2 - FLOOR_THICKNESS, z);
                }),
              ]),
            )
          : []),
        ...gateHinges.map((hinge) => $(hinge)),
        ...discMeshes.map((mesh) => $(mesh)),
        Ornaments(ctx, machine, parts.ornament ?? parts.rail),
        LampsView(ctx, decor, lights, trail, table),
        PickupsView(ctx, pickups),
        ...flipperMeshes.map((mesh) => $(mesh)),
        $(ballShadow),
        $(ballMesh),
        Glass(ctx, machine, materials.rail, () => settings.glass),
        $(sounds),
      ),
    ]);
  },
);

export default TableView;
