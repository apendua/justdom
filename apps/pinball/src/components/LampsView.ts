import * as THREE from "three";
import { $, children, useFrame } from "justdom-three";
import { component, onCleanup } from "justdom-signal";
import { DEGREES } from "../machine/geometry.ts";
import type { BallPose, Table } from "../physics/table.ts";
import type { Lights } from "../style/lights.ts";
import type { Trail } from "../style/trail.ts";
import { lampColors } from "../style/print.ts";
import { lampHole, lampOutline } from "../style/shapes.ts";
import type { Decor, Lamp, LampShape } from "../style/types.ts";

/**
 * A table's lamps, lit, and the light the ball carries, its glow and its
 * tail, on the playfield in `TableView`'s frame.
 *
 * The art under them already has every lamp printed unlit. Over it, each
 * lamp shape is one instanced mesh cut from the outline the art printed, and
 * a soft glow round every lamp is one more. Each instance's colour is the
 * lamp's lit colour times its level from `Lights`, added to what is under
 * it, so a lamp at level 0 adds nothing. Once a frame only those colours and
 * the ball's glow move, with the ball onto a deck too, and the tail, one ribbon
 * whose points and shades `trail` rewrites each frame; nothing is allocated.
 * The tail is one colour, let through by its shade, and its theme says whether
 * it is added to what is under it, as the lamps are, or laid over it
 * (`Tail.blend`).
 */

/** How far over the playfield the lit lamps lie, in centimetres. */
const LIFT = 0.05;

/** How far a lamp's glow reaches, as a share of the lamp's size. */
const GLOW_REACH = 2.4;

/** How bright a lamp's glow is, as a share of the lamp. */
const GLOW = 0.45;

/** How far the ball's own glow reaches, in centimetres. */
const BALL_GLOW_REACH = 6;

/** How bright the ball's glow is. */
const BALL_GLOW = 0.35;

/** How far over the playfield the tail lies: over the lamps, under the ball. */
const TAIL_LIFT = 0.1;

/**
 * The order the see-through parts are drawn in: the lamps, then a deck over
 * them, then the light the ball carries, which can be on the deck, and then
 * the shade under the ball and the deck's flippers, which that light would
 * otherwise wash out.
 */
export const DECK_ORDER = 1;
const OVER_DECK = 2;
export const SHADE_ORDER = 3;

/**
 * The glass goes over all of those, over what a theme has turning
 * (`TurningView`), and over the backglass and the deck of buttons, since a high
 * pane stands in front of the buttons. A panel in the world draws in a slot of
 * about a million orders and leaves its depth behind it, so one in front of the
 * glass still hides it. This is past those panels' slots, and short of 2e8,
 * where the overlays start: the menu is one, and draws over the glass wherever
 * it stands.
 */
export const GLASS_ORDER = 5e7;

/** A disc of light fading from the middle to nothing at the edge. */
function glowTexture(): THREE.Texture {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (context) {
    const gradient = context.createRadialGradient(
      size / 2,
      size / 2,
      0,
      size / 2,
      size / 2,
      size / 2,
    );
    gradient.addColorStop(0, "rgba(255,255,255,1)");
    gradient.addColorStop(0.35, "rgba(255,255,255,0.35)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, size, size);
  }
  return new THREE.CanvasTexture(canvas);
}

/** What lies over the playfield: drawn after it, and never hiding a part. */
export function overlay(options: THREE.MeshBasicMaterialParameters): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    ...options,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -4,
  });
}

/** Light added over the playfield. */
function addedLight(map: THREE.Texture | null): THREE.MeshBasicMaterial {
  return overlay({ map, blending: THREE.AdditiveBlending });
}

/** The mesh a lamp lights: a letter's lamp is a round one. */
function meshShape(lamp: Lamp): LampShape {
  return lamp.shape === "letter" ? "circle" : lamp.shape;
}

/** A lamp shape, one unit across, lying on the playfield. */
export function lampGeometry(shape: LampShape): THREE.BufferGeometry {
  const outline = new THREE.Shape(lampOutline(shape).map(([x, y]) => new THREE.Vector2(x, y)));
  const hole = lampHole(shape);
  if (hole) {
    outline.holes.push(new THREE.Path(hole.map(([x, y]) => new THREE.Vector2(x, y))));
  }
  // The drawing's (x, y) is the physics' (x, -z).
  return new THREE.ShapeGeometry(outline).rotateX(-Math.PI / 2);
}

/**
 * The tail as a ribbon of quads, two points a place along it, the points and
 * colours left for each frame to write. The colours are white, let through by
 * their fourth part.
 */
function ribbonGeometry(places: number): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array(places * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage),
  );
  geometry.setAttribute(
    "color",
    new THREE.BufferAttribute(new Float32Array(places * 2 * 4).fill(1), 4).setUsage(
      THREE.DynamicDrawUsage,
    ),
  );
  const index: number[] = [];
  for (let k = 0; k < places - 1; k++) {
    const a = 2 * k;
    index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  geometry.setIndex(index);
  return geometry;
}

const LampsView = component(
  (ctx: WeakKey, decor: Decor, lights: Lights, trail: Trail, table: Table) => {
    const { lamps, theme } = decor;
    const { ballRadius } = table.machine;
    const glowMap = glowTexture();
    const lampMaterial = addedLight(null);
    const glowMaterial = addedLight(glowMap);
    const ballMaterial = addedLight(glowMap);
    ballMaterial.color.set(theme.glow).multiplyScalar(BALL_GLOW);
    const plane = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);

    // One mesh per shape on the table, and where each lamp is in its mesh.
    const shapes = [...new Set(lamps.map(meshShape))];
    const geometries = shapes.map(lampGeometry);
    const meshes = shapes.map(
      (shape, i) =>
        new THREE.InstancedMesh(
          geometries[i],
          lampMaterial,
          lamps.filter((lamp) => meshShape(lamp) === shape).length,
        ),
    );
    const glows = new THREE.InstancedMesh(plane, glowMaterial, lamps.length);
    const slot = lamps.map(() => ({ mesh: meshes[0], instance: 0 }));
    const filled = meshes.map(() => 0);
    const lit = lamps.map((lamp) => new THREE.Color(lampColors(theme, lamp).lit));
    const place = new THREE.Object3D();
    const dark = new THREE.Color(0);
    lamps.forEach((lamp, i) => {
      const m = shapes.indexOf(meshShape(lamp));
      slot[i] = { mesh: meshes[m], instance: filled[m]++ };
      place.position.set(lamp.at[0], LIFT, -lamp.at[1]);
      place.rotation.set(0, lamp.angle * DEGREES, 0);
      place.scale.setScalar(lamp.size);
      place.updateMatrix();
      meshes[m].setMatrixAt(slot[i].instance, place.matrix);
      meshes[m].setColorAt(slot[i].instance, dark);
      place.scale.setScalar(lamp.size * GLOW_REACH);
      place.updateMatrix();
      glows.setMatrixAt(i, place.matrix);
      glows.setColorAt(i, dark);
    });
    const ballGlow = new THREE.Mesh(plane, ballMaterial);
    ballGlow.scale.setScalar(BALL_GLOW_REACH);

    const tailMaterial = overlay({
      color: theme.tail.color,
      vertexColors: true,
      blending: theme.tail.blend === "light" ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    const ribbon = ribbonGeometry(theme.tail.length);
    const tailMesh = new THREE.Mesh(ribbon, tailMaterial);
    // Over a deck's tint, which is drawn after the lamps under it.
    ballGlow.renderOrder = OVER_DECK;
    tailMesh.renderOrder = OVER_DECK;
    // Its points move every frame, so the box three would cull it by does not
    // hold; the ribbon is always on the table.
    tailMesh.frustumCulled = false;

    onCleanup(() => {
      for (const geometry of [...geometries, plane, ribbon]) {
        geometry.dispose();
      }
      for (const material of [lampMaterial, glowMaterial, ballMaterial, tailMaterial]) {
        material.dispose();
      }
      glowMap.dispose();
      for (const mesh of [...meshes, glows]) {
        mesh.dispose();
      }
    });

    const colour = new THREE.Color();
    const ball: BallPose = { x: 0, y: 0, z: 0 };
    useFrame(ctx, () => {
      const { levels } = lights;
      for (let i = 0; i < lamps.length; i++) {
        colour.copy(lit[i]).multiplyScalar(levels[i]);
        slot[i].mesh.setColorAt(slot[i].instance, colour);
        glows.setColorAt(i, colour.multiplyScalar(GLOW));
      }
      for (const mesh of meshes) {
        if (mesh.instanceColor) {
          mesh.instanceColor.needsUpdate = true;
        }
      }
      if (glows.instanceColor) {
        glows.instanceColor.needsUpdate = true;
      }
      table.readBall(ball);
      ballGlow.position.set(ball.x, Math.max(0, ball.y - ballRadius) + LIFT, ball.z);
      const position = ribbon.getAttribute("position") as THREE.BufferAttribute;
      const colours = ribbon.getAttribute("color") as THREE.BufferAttribute;
      const points = trail.ribbon;
      for (let p = 0; p < trail.shade.length; p++) {
        position.setXYZ(p, points[p * 2], trail.heights[p >> 1] + TAIL_LIFT, -points[p * 2 + 1]);
        colours.setW(p, trail.shade[p]);
      }
      position.needsUpdate = true;
      colours.needsUpdate = true;
    });

    return $(new THREE.Group(), [
      children(...meshes.map((mesh) => $(mesh)), $(glows), $(ballGlow), $(tailMesh)),
    ]);
  },
);

export default LampsView;
