import * as THREE from "three";
import { describe, expect, it, onTestFinished } from "vitest";
import { children } from "justdom-core";
import { just, Signal } from "justdom-signal";
import { decorOf } from "../cabinet.ts";
import { slab } from "../machine/geometry.ts";
import { TABLES } from "../machine/tables.ts";
import type { Machine, Point } from "../machine/types.ts";
import { covers, createField } from "../style/field.ts";
import { RING_INNER } from "../style/shapes.ts";
import type { Turning } from "../style/types.ts";
import { maskGeometry, turningPicture } from "./TurningView.ts";

/** What turns on a machine in Tulip, which has something that does. */
function sailsOf(machine: Machine): Turning {
  const { turning } = decorOf(machine, "tulip");
  if (!turning) {
    throw new Error("Tulip has nothing turning");
  }
  return turning;
}

describe("what turns on the playfield", () => {
  it("stands still while the game is paused, and only then", () => {
    const turning = sailsOf(TABLES.crown);
    const paused = new Signal(false);
    const page = document.createElement("div");
    const mounted = just(page, [children(turningPicture(turning, () => paused.get()))]).subscribe({
      error: (error) => {
        throw error;
      },
    });
    onTestFinished(() => mounted.unsubscribe());
    const path = page.querySelector("path");
    expect(path?.getAttribute("d")).toBe(turning.path);
    expect(path?.hasAttribute("data-paused")).toBe(false);
    paused.set(true);
    expect(path?.hasAttribute("data-paused")).toBe(true);
    paused.set(false);
    expect(path?.hasAttribute("data-paused")).toBe(false);
  });
});

describe.each(Object.values(TABLES))("the mask over the $name table", (machine) => {
  const { lamps } = decorOf(machine, "tulip");
  const mask = new THREE.Mesh(maskGeometry(machine, lamps), new THREE.MeshBasicMaterial());
  const down = new THREE.Vector3(0, -1, 0);
  const masked = ([x, y]: Point) =>
    new THREE.Raycaster(new THREE.Vector3(x, 1, -y), down).intersectObject(mask).length > 0;

  it("covers every lamp", () => {
    for (const { at, size, shape } of lamps) {
      const from = shape === "ring" ? (size * (1 + RING_INNER)) / 2 : 0;
      expect(masked([at[0] + from, at[1]]), `${shape} at ${at}`).toBe(true);
    }
  });

  it("ends at the slab's edge, and hides nothing past it", () => {
    const { min, max } = slab(machine);
    const box = new THREE.Box3().setFromObject(mask);
    expect([box.min.x, box.max.x]).toEqual([min[0], max[0]]);
    expect([-box.max.z, -box.min.z]).toEqual([min[1], max[1]]);
  });

  it("covers the shade, and leaves the field between the lamps open", () => {
    const field = createField(machine);
    // In the corner over the arc, and on the middle line over the drain.
    const corner: Point = [-machine.width / 2 + 1, machine.length - 1];
    expect(covers(field, corner)).toBe(false);
    expect(masked(corner)).toBe(true);
    const open: Point = [5, 25];
    expect(covers(field, open)).toBe(true);
    expect(masked(open)).toBe(false);
  });
});
