import * as THREE from "three";
import { ConvexGeometry } from "three/examples/jsm/geometries/ConvexGeometry.js";
import { $, children, useFrame } from "justdom-three";
import { component, effects, onCleanup } from "justdom-signal";
import {
  bumperShape,
  DEGREES,
  FLOOR_THICKNESS,
  flipperBladePoints,
  layAlong,
  RAIL_RADIUS,
  railHeight,
  railRuns,
  slab,
  slingshotFace,
  slingshotPoints,
  WALL_THICKNESS,
  wallPose,
} from "../machine/geometry.ts";
import type { Machine } from "../machine/types.ts";
import type { Table } from "../physics/table.ts";
import { palette } from "../palette.ts";
import type { Lights } from "../style/lights.ts";
import type { Trail } from "../style/trail.ts";
import type { Decor } from "../style/types.ts";
import LampsView from "./LampsView.ts";

/**
 * The machine, drawn.
 *
 * Everything standing on the playfield is built once from the drawing, with
 * the same measurements the physics took off it (`machine/geometry.ts`), and
 * then only the ball and the flippers move: once a frame their poses are read
 * off the table into meshes already there, with nothing allocated on the way.
 *
 * The playfield's top is the style's printed art (`decor.art`), drawn once
 * into a texture, and `LampsView` lights the style's lamps over it and draws
 * the ball's tail.
 *
 * The group is the physics' frame, tilted by the machine's slope and scaled
 * from centimetres to metres, so a position read off a Rapier body goes
 * straight into a mesh's position.
 */

/** How long a lamp stays lit after a hit, in milliseconds. */
const LAMP_MS = 160;

/**
 * A rail's standoffs, the pins it stands on at each of its points, as a
 * share of the rod's radius. Thinner than the rod and under it, so a ball
 * against the rod never reaches one, and the physics leaves them out.
 */
const STANDOFF_SHARE = 0.6;

/** One kind of part's lamps, one each: lit by a hit, for a moment. */
export class Lamps {
  private readonly until: number[];

  constructor(count: number) {
    this.until = new Array<number>(count).fill(0);
  }

  flash(index: number, now: number): void {
    this.until[index] = now + LAMP_MS;
  }

  lit(index: number, now: number): boolean {
    return now < this.until[index];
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

/** How wide the printed art is drawn, in pixels. */
const ART_WIDTH = 1024;

/**
 * The printed art as a texture over the slab, `aspect` times as tall as it
 * is wide. The SVG is drawn once, when the browser has read it; until then
 * the texture is the decor's edge colour.
 */
function artTexture({ art, edge }: Decor, aspect: number): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = ART_WIDTH;
  canvas.height = Math.round(ART_WIDTH * aspect);
  const context = canvas.getContext("2d");
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  if (!context) {
    return texture;
  }
  context.fillStyle = edge;
  context.fillRect(0, 0, canvas.width, canvas.height);
  const url = URL.createObjectURL(new Blob([art], { type: "image/svg+xml" }));
  const image = new Image();
  image.onload = () => {
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    texture.needsUpdate = true;
    URL.revokeObjectURL(url);
  };
  image.onerror = () => URL.revokeObjectURL(url);
  image.src = url;
  return texture;
}

/**
 * `sounds` is the object holding the machine's voices, which goes in the
 * group so that a position read off the table is where a sound is heard.
 */
const TableView = component(
  (
    ctx: WeakKey,
    table: Table,
    decor: Decor,
    lights: Lights,
    trail: Trail | null,
    lamps: TableLamps,
    sounds: THREE.Object3D,
  ) => {
    const { machine } = table;
    const box = slab(machine);
    const spanX = box.max[0] - box.min[0];
    const spanY = box.max[1] - box.min[1];
    const centreX = (box.min[0] + box.max[0]) / 2;
    const centreZ = -(box.min[1] + box.max[1]) / 2;

    const print = artTexture(decor, spanY / spanX);
    onCleanup(() => print.dispose());
    const materials = {
      print: new THREE.MeshLambertMaterial({ map: print }),
      slabSide: lambert(decor.edge),
      cabinet: lambert(palette.cabinet),
      wall: lambert(palette.wall),
      rubber: lambert(palette.rubber),
      flipper: lambert(palette.flipper),
      skirt: lambert(palette.bumperSkirt),
      rail: new THREE.MeshStandardMaterial({
        color: palette.rail,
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
    const caps = machine.bumpers.map(
      () =>
        new THREE.MeshStandardMaterial({
          color: palette.bumperCap,
          emissive: palette.lampLit,
          emissiveIntensity: 0,
          roughness: 0.4,
        }),
    );
    // One per slingshot, lit by its own kicks.
    const slings = machine.slingshots.map(
      () =>
        new THREE.MeshStandardMaterial({
          color: palette.slingshot,
          emissive: palette.lampLit,
          emissiveIntensity: 0,
          roughness: 0.5,
        }),
    );
    const geometries: THREE.BufferGeometry[] = [];
    const keep = <T extends THREE.BufferGeometry>(geometry: T): T => {
      geometries.push(geometry);
      return geometry;
    };
    onCleanup(() => {
      for (const material of [...Object.values(materials), ...caps, ...slings]) {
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
    const flipperMeshes = machine.flippers.map((flipper) => {
      const mesh = new THREE.Mesh(keep(hull(flipperBladePoints(flipper))), materials.flipper);
      mesh.position.set(flipper.pivot[0], 0, -flipper.pivot[1]);
      mesh.rotation.y = flipper.rest * DEGREES;
      return mesh;
    });
    const capMeshes = machine.bumpers.map((bumper, index) => {
      const { capRadius, capHeight, capCentre } = bumperShape(machine, bumper);
      const mesh = new THREE.Mesh(
        keep(new THREE.CylinderGeometry(capRadius, capRadius, capHeight, 32)),
        caps[index],
      );
      mesh.position.set(bumper.at[0], capCentre, -bumper.at[1]);
      return mesh;
    });

    const pose = { x: 0, y: 0, z: 0 };
    const rotation = { x: 0, y: 0, z: 0, w: 1 };
    useFrame(ctx, (time) => {
      table.readBall(pose);
      ballMesh.position.set(pose.x, pose.y, pose.z);
      table.readBallRotation(rotation);
      ballMesh.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);
      for (let i = 0; i < flipperMeshes.length; i++) {
        flipperMeshes[i].rotation.y = table.flipperAngle(i as 0 | 1) * DEGREES;
      }
      for (let i = 0; i < caps.length; i++) {
        caps[i].emissiveIntensity = lamps.bumper.lit(i, time) ? 1.4 : 0;
      }
      for (let i = 0; i < slings.length; i++) {
        slings[i].emissiveIntensity = lamps.slingshot.lit(i, time) ? 1.2 : 0;
      }
    });

    const wallGeometry = keep(new THREE.BoxGeometry(1, machine.glassHeight, WALL_THICKNESS));
    const rodHeight = railHeight(machine);
    const standoffGeometry = keep(
      new THREE.CylinderGeometry(
        RAIL_RADIUS * STANDOFF_SHARE,
        RAIL_RADIUS * STANDOFF_SHARE,
        rodHeight,
        8,
      ),
    );

    return $(new THREE.Group(), [
      effects((o) => {
        o.rotation.x = machine.tilt * DEGREES;
        o.scale.setScalar(0.01);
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
          return $(new THREE.Mesh(wallGeometry, materials.wall), [
            effects((o) => {
              o.position.set(centre[0], machine.glassHeight / 2, -centre[1]);
              o.rotation.y = angle;
              o.scale.x = length;
            }),
          ]);
        }),
        ...machine.bumpers.map((bumper) => {
          const { skirtHeight } = bumperShape(machine, bumper);
          return $(
            new THREE.Mesh(
              keep(new THREE.CylinderGeometry(bumper.radius, bumper.radius, skirtHeight, 32)),
              materials.skirt,
            ),
            [
              effects((o) => {
                o.position.set(bumper.at[0], skirtHeight / 2, -bumper.at[1]);
              }),
            ],
          );
        }),
        ...capMeshes.map((mesh) => $(mesh)),
        ...machine.posts.map((post) =>
          $(
            new THREE.Mesh(
              keep(new THREE.CylinderGeometry(post.radius, post.radius, machine.glassHeight, 16)),
              materials.rubber,
            ),
            [
              effects((o) => {
                o.position.set(post.at[0], machine.glassHeight / 2, -post.at[1]);
              }),
            ],
          ),
        ),
        // A slingshot too thin to have a face is left out, as the physics
        // leaves it out: both go by `slingshotFace`.
        ...machine.slingshots.flatMap((slingshot, index) =>
          slingshotFace(slingshot)
            ? [$(new THREE.Mesh(keep(hull(slingshotPoints(machine, slingshot))), slings[index]))]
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
                  o.position.set(centre[0], rodHeight, -centre[1]);
                  const q = layAlong(angle);
                  o.quaternion.set(q.x, q.y, q.z, q.w);
                }),
              ],
            ),
          ),
          ...rail.points.map((point) =>
            $(new THREE.Mesh(standoffGeometry, materials.rail), [
              effects((o) => {
                o.position.set(point[0], rodHeight / 2, -point[1]);
              }),
            ]),
          ),
        ]),
        LampsView(ctx, decor, lights, trail, table),
        ...flipperMeshes.map((mesh) => $(mesh)),
        $(ballMesh),
        $(sounds),
      ),
    ]);
  },
);

export default TableView;
