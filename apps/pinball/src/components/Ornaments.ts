import * as THREE from "three";
import { $, children, useFrame } from "justdom-three";
import { component, onCleanup } from "justdom-signal";
import { DEGREES } from "../machine/geometry.ts";
import type { Machine, Ornament } from "../machine/types.ts";

/** What stands on a table for the eye alone (`Ornament`), in `TableView`'s frame. */

const GEAR_THICKNESS = 0.7;
const SPOKES = 6;

/** A toothed wheel with spokes, lying flat with its foot at 0. */
function gearGeometry(radius: number, teeth: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const root = radius - 0.55;
  for (let i = 0; i < teeth; i++) {
    const pitch = (2 * Math.PI) / teeth;
    for (const [share, r] of [
      [0, root],
      [0.25, root],
      [0.35, radius],
      [0.65, radius],
      [0.75, root],
    ]) {
      const a = (i + share) * pitch;
      const [x, y] = [r * Math.cos(a), r * Math.sin(a)];
      if (i === 0 && share === 0) {
        shape.moveTo(x, y);
      } else {
        shape.lineTo(x, y);
      }
    }
  }
  // The holes between the spokes.
  const [inner, outer] = [radius * 0.28, root - 0.7];
  for (let i = 0; i < SPOKES; i++) {
    const from = ((i + 0.14) / SPOKES) * 2 * Math.PI;
    const to = ((i + 0.86) / SPOKES) * 2 * Math.PI;
    const hole = new THREE.Path();
    hole.absarc(0, 0, outer, from, to, false);
    hole.absarc(0, 0, inner, to, from, true);
    shape.holes.push(hole);
  }
  return new THREE.ExtrudeGeometry(shape, {
    depth: GEAR_THICKNESS,
    bevelEnabled: false,
    curveSegments: 10,
  }).rotateX(-Math.PI / 2);
}

function geometryOf(ornament: Ornament): THREE.BufferGeometry {
  return ornament.kind === "gear"
    ? gearGeometry(ornament.radius, ornament.teeth)
    : new THREE.LatheGeometry(
        ornament.profile.map(([r, along]) => new THREE.Vector2(r, along)),
        32,
      );
}

const Ornaments = component((ctx: WeakKey, machine: Machine, color: string) => {
  const ornaments = machine.ornaments ?? [];
  const material = new THREE.MeshStandardMaterial({
    color,
    metalness: 0.85,
    roughness: 0.38,
    side: THREE.DoubleSide,
  });
  const meshes = ornaments.map((ornament) => {
    const mesh = new THREE.Mesh(geometryOf(ornament), material);
    mesh.position.set(ornament.at[0], ornament.base, -ornament.at[1]);
    if (ornament.kind === "turned") {
      const way = (ornament.way ?? 0) * DEGREES;
      // Leaning is a turn about the line across the way it leans.
      const axis = new THREE.Vector3(-Math.sin(way), 0, -Math.cos(way));
      mesh.quaternion.setFromAxisAngle(axis, (ornament.lean ?? 0) * DEGREES);
    }
    return mesh;
  });
  onCleanup(() => {
    material.dispose();
    for (const mesh of meshes) {
      mesh.geometry.dispose();
    }
  });
  useFrame(ctx, (time) => {
    ornaments.forEach((ornament, i) => {
      if (ornament.kind === "gear") {
        meshes[i].rotation.y = ((ornament.speed * time) / 1000) * DEGREES;
      }
    });
  });
  return $(new THREE.Group(), [children(...meshes.map((mesh) => $(mesh)))]);
});

export default Ornaments;
