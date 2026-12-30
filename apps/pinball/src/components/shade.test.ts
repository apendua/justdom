import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { Occlusion } from "../style/occlusion.ts";
import { MovingShade, shadeFoot } from "./shade.ts";

describe("a part darkened at its foot", () => {
  /** The colours of a box's lowest and highest points, darkened in turn. */
  const ends = (...occlusions: number[]) => {
    const box = new THREE.BoxGeometry(1, 4, 1);
    return occlusions.map((occlusion) => {
      shadeFoot(box, occlusion);
      const position = box.getAttribute("position");
      const colour = box.getAttribute("color");
      const at = (up: boolean) =>
        Array.from({ length: position.count }, (_, i) => i)
          .filter((i) => position.getY(i) > 0 === up)
          .map((i) => colour.getX(i));
      return { foot: at(false), top: at(true) };
    });
  };

  it("is darkest at the foot and its own colour at the top", () => {
    const [{ foot, top }] = ends(2);
    expect(new Set(foot)).toEqual(new Set([0.25]));
    expect(new Set(top)).toEqual(new Set([1]));
  });

  it("is darkened afresh, and not at all at 0", () => {
    const [, again, none] = ends(2, 1, 0);
    expect(new Set(again.foot)).toEqual(new Set([0.5]));
    expect(new Set(none.foot)).toEqual(new Set([1]));
  });

  it("is sent to the graphics card each time", () => {
    const box = new THREE.BoxGeometry(1, 4, 1);
    shadeFoot(box, 2);
    const colour = box.getAttribute("color") as THREE.BufferAttribute;
    const { version } = colour;
    shadeFoot(box, 1);
    expect(box.getAttribute("color")).toBe(colour);
    expect(colour.version).toBeGreaterThan(version);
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
    const { mesh } = new MovingShade(map);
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

  it("is clear until it is drawn, and drawn again as dark as it is told", () => {
    const shade = new MovingShade(map);
    const { image } = shade.mesh.material.map as THREE.DataTexture;
    const opacities = () => [...(image.data ?? [])].filter((_, i) => i % 4 === 3);
    expect(opacities()).toEqual([0, 0, 0, 0]);
    const { version } = shade.mesh.material.map as THREE.Texture;
    shade.draw(1);
    expect(opacities()).toEqual([255, 0, 0, 0]);
    expect(shade.mesh.material.map?.version).toBeGreaterThan(version);
    shade.draw(0);
    expect(opacities()).toEqual([0, 0, 0, 0]);
  });

  it("frees its texture with the rest", () => {
    const shade = new MovingShade(map);
    const { geometry, material } = shade.mesh;
    const freed: string[] = [];
    geometry.addEventListener("dispose", () => freed.push("geometry"));
    material.addEventListener("dispose", () => freed.push("material"));
    material.map?.addEventListener("dispose", () => freed.push("map"));
    shade.dispose();
    expect(freed.sort()).toEqual(["geometry", "map", "material"]);
  });
});
