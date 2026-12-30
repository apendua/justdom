import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { Occlusion } from "../style/occlusion.ts";
import { disposeShade, shadeFoot, shadeMesh } from "./shade.ts";

describe("a part darkened at its foot", () => {
  it("is darkest at the foot and its own colour at the top", () => {
    const box = shadeFoot(new THREE.BoxGeometry(1, 4, 1), 2);
    const position = box.getAttribute("position");
    const colour = box.getAttribute("color");
    for (let i = 0; i < position.count; i++) {
      expect(colour.getX(i)).toBeCloseTo(position.getY(i) > 0 ? 1 : 0.25);
    }
  });
});

describe("a moving part's shade as a mesh", () => {
  const map: Occlusion = {
    min: [-1, -2],
    max: [5, 4],
    columns: 2,
    rows: 2,
    hidden: new Float32Array([1, 0, 0, 0]),
  };

  it("lies over the map's box in the physics' frame, its lowest y nearest", () => {
    const mesh = shadeMesh(map, 1);
    mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox ?? new THREE.Box3();
    expect([box.min.x, box.max.x]).toEqual([-1, 5]);
    expect(box.min.z).toBeCloseTo(-4);
    expect(box.max.z).toBeCloseTo(2);
    // The texture's first row is where the drawing's y is lowest.
    const { geometry } = mesh;
    const [position, uv] = [geometry.getAttribute("position"), geometry.getAttribute("uv")];
    for (let i = 0; i < position.count; i++) {
      expect(uv.getY(i)).toBe(position.getZ(i) > 0 ? 0 : 1);
    }
  });

  it("frees its texture with the rest", () => {
    const mesh = shadeMesh(map, 1);
    const freed: string[] = [];
    mesh.geometry.addEventListener("dispose", () => freed.push("geometry"));
    mesh.material.addEventListener("dispose", () => freed.push("material"));
    mesh.material.map?.addEventListener("dispose", () => freed.push("map"));
    disposeShade(mesh);
    expect(freed.sort()).toEqual(["geometry", "map", "material"]);
  });
});
