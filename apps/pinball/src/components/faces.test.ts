import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { novaMachine } from "../machine/nova.ts";
import { layCapFace, slingshotTop } from "./faces.ts";

/** The place in the pictures' file at a vertex, in cells across and down. */
const cellAt = (geometry: THREE.BufferGeometry, i: number) => {
  const { uv } = geometry.attributes;
  return [uv.getX(i) * 3, (1 - uv.getY(i)) * 2];
};

describe("the pictures on the parts", () => {
  it("lays each cap's face inside its own cell, its top up the table", () => {
    for (let face = 0; face < 4; face++) {
      const cap = new THREE.CylinderGeometry(3, 3, 1, 32);
      layCapFace(cap, 3, face);
      const { position, normal } = cap.attributes;
      const [column, row] = [face % 2, face >> 1];
      for (let i = 0; i < position.count; i++) {
        if (normal.getY(i) < 0.5) {
          continue;
        }
        const [across, down] = cellAt(cap, i);
        expect(Math.hypot(across - column - 0.5, down - row - 0.5)).toBeLessThan(0.5);
        // Up the table is towards -z, and up the picture too.
        expect(down - row - 0.5).toBeCloseTo((0.47 * position.getZ(i)) / 3);
      }
    }
  });

  it("puts the same corners of the face on both slingshots, seen from above", () => {
    const tops = novaMachine.slingshots.map((slingshot) => slingshotTop(slingshot, 3.4));
    expect(cellAt(tops[0], 1)).toEqual(cellAt(tops[1], 1));
    for (const top of tops) {
      const [a, b, c] = [0, 1, 2].map((k) =>
        new THREE.Vector3().fromBufferAttribute(top.attributes.position, top.index!.getX(k)),
      );
      expect(b.sub(a).cross(c.sub(a)).y).toBeGreaterThan(0);
    }
  });
});
