import * as THREE from "three";
import { $, children } from "justdom-three";
import { component, effects, onCleanup } from "justdom-signal";
import { slab } from "../machine/geometry.ts";
import type { Machine } from "../machine/types.ts";
import { GLASS_ORDER } from "./LampsView.ts";

/**
 * The glass over the table, in `TableView`'s frame: a pane over the slab at
 * the height the physics has its own (`Machine.glassHeight`).
 *
 * The pane is drawn for what it reflects. The room the ball reflects
 * (`scene.environment`) will not do for it. That is a picture of a room taken
 * from one point and blurred, so off a flat pane it is a haze with no depth.
 * The shader has a room of its own instead: a ceiling with two rows of lamps
 * running away from the player. Each pixel follows its line of sight off the
 * pane to that ceiling, so the lamps lie deep behind the glass, slide over the
 * table as the head moves, and sit apart in the two eyes as a reflection does.
 * It takes no texture and no second render of the scene.
 *
 * The rows pass to either side of the head, so to a player standing at the
 * table their reflections run up its two sides and leave the middle clear.
 *
 * How much of the ceiling shows is Fresnel's: little looking down through the
 * pane, more towards its far end. The pane hides as much of the table as it
 * reflects, which is what lets a lamp show over a pale playfield too.
 *
 * It stands on a steel pin at each corner, since on a table with a deck it is
 * well clear of the walls.
 */

/** Just over the parts that reach the glass, in centimetres. */
export const GLASS_LIFT = 0.1;

const vertexShader = /* glsl */ `
  varying vec3 vWorld;
  varying vec2 vPane;
  varying vec3 vUp;
  uniform vec2 halfSize;

  void main() {
    vPane = uv * 2.0 * halfSize - halfSize;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vUp = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

// Lengths are metres in the room, but for the pane's own, which are in
// centimetres. Colours are written as the screen takes them, with no tone
// mapping and no conversion to its colour space.
const fragmentShader = /* glsl */ `
  varying vec3 vWorld;
  varying vec2 vPane;
  varying vec3 vUp;
  uniform vec2 halfSize;
  uniform float shine;

  // The ceiling's height over the head, and on it the middle of each row of
  // lamps to either side, half a lamp's width and length, and how far apart
  // the lamps of a row are.
  const float CEILING = 1.5;
  const float ROW = 0.72;
  const vec2 LAMP = vec2(0.16, 0.85);
  const float SPACING = 2.1;
  // The two tubes in each lamp, to either side of its middle.
  const float TUBE = 0.075;

  const vec3 LAMP_COLOR = vec3(1.0, 0.97, 0.9);
  const vec3 CEILING_COLOR = vec3(0.5, 0.56, 0.66);
  const vec3 EDGE_COLOR = vec3(0.72, 0.92, 0.88);

  void main() {
    // Float glass is not quite flat, which bends a straight reflection a
    // little.
    vec2 wave = 0.0035 * vec2(
      sin(vPane.y * 0.11 + vPane.x * 0.05),
      sin(vPane.x * 0.13 - vPane.y * 0.04)
    );
    vec3 n = normalize(vUp + vec3(wave.x, 0.0, wave.y));
    vec3 sight = normalize(vWorld - cameraPosition);
    float facing = abs(dot(sight, n));
    // Schlick's Fresnel, off the pane's two faces.
    float fresnel = 0.08 + 0.92 * pow(1.0 - facing, 5.0);

    vec3 ray = reflect(sight, n);
    float up = max(ray.y, 0.02);
    vec2 at = vWorld.xz + ray.xz * (CEILING - vWorld.y) / up;
    float across = abs(abs(at.x) - ROW);
    float along = abs(mod(at.y, SPACING) - 0.5 * SPACING);
    vec2 off = vec2(across, along) - LAMP;
    float lamp = (1.0 - smoothstep(-0.04, 0.04, off.x)) * (1.0 - smoothstep(-0.1, 0.06, off.y));
    float tube = lamp * (1.0 - smoothstep(0.015, 0.06, abs(across - TUBE)));
    // The ceiling is lit round each row.
    float spill = exp(-3.5 * max(off.x, 0.0));
    // The lamps fade with distance along the ceiling.
    float near = exp(-0.22 * length(at - vWorld.xz));

    float light = near * (0.9 * lamp + 2.0 * tube + 0.4 * spill);
    float hidden = min(shine * fresnel * (0.6 + light), 0.6);
    vec3 color = mix(CEILING_COLOR, LAMP_COLOR, lamp) * hidden;

    // The pane's cut edge, which catches the light all along it.
    vec2 inside = halfSize - abs(vPane);
    float edge = min(shine, 1.0) * (1.0 - smoothstep(0.15, 0.45, min(inside.x, inside.y)));
    float alpha = mix(hidden, 0.4, edge);
    gl_FragColor = vec4(mix(color, EDGE_COLOR * 0.4, edge), alpha);
  }
`;

/** The pins that hold the pane up, one at each of its corners. */
const PIN_RADIUS = 0.35;

/**
 * How much stronger than glass the reflection is with the setting at full. The
 * setting starts halfway, which is what the glass itself reflects.
 */
const FULL_SHINE = 2;

/**
 * `steel` is the table's own, which the pins are made of. `level` is the Glass
 * setting, from 0 to 1. At 0 neither the pane nor the pins are drawn.
 */
const Glass = component(
  (_ctx: WeakKey, machine: Machine, steel: THREE.Material, level: () => number) => {
    const { min, max } = slab(machine);
    const spanX = max[0] - min[0];
    const spanY = max[1] - min[1];
    const geometry = new THREE.PlaneGeometry(spanX, spanY).rotateX(-Math.PI / 2);
    const material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        halfSize: { value: new THREE.Vector2(spanX / 2, spanY / 2) },
        shine: { value: FULL_SHINE },
      },
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
    });
    const height = machine.glassHeight + GLASS_LIFT;
    const pinGeometry = new THREE.CylinderGeometry(PIN_RADIUS, PIN_RADIUS, height, 12);
    onCleanup(() => {
      geometry.dispose();
      pinGeometry.dispose();
      material.dispose();
    });
    const pane = new THREE.Mesh(geometry, material);
    pane.name = "glass";
    pane.position.set((min[0] + max[0]) / 2, height, -(min[1] + max[1]) / 2);
    pane.renderOrder = GLASS_ORDER;
    const pins = [min[0] + PIN_RADIUS, max[0] - PIN_RADIUS].flatMap((x) =>
      [min[1] + PIN_RADIUS, max[1] - PIN_RADIUS].map((y) => {
        const pin = new THREE.Mesh(pinGeometry, steel);
        pin.position.set(x, height / 2, -y);
        return pin;
      }),
    );
    return $(new THREE.Group(), [
      effects((o) => {
        o.visible = level() > 0;
        material.uniforms.shine.value = FULL_SHINE * level();
      }),
      children(...pins.map((pin) => $(pin)), $(pane)),
    ]);
  },
);

export default Glass;
