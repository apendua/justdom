import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { TRACK_HOOP, TRACK_ROD, trackHoops, trackRods } from "../machine/geometry.ts";
import type { Machine, RaisedPoint, Track } from "../machine/types.ts";

/** A rod bent along `points`, with a round end at each end of it. */
function rod(points: readonly RaisedPoint[], radius: number): THREE.BufferGeometry[] {
  // The drawing's (x, y) at a height is the physics' (x, height, -y).
  const path = points.map(([x, y, h]) => new THREE.Vector3(x, h, -y));
  const end = ({ x, y, z }: THREE.Vector3) =>
    new THREE.SphereGeometry(radius, 8, 6).translate(x, y, z);
  return [
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path), 2 * points.length, radius, 8),
    end(path[0]),
    end(path[path.length - 1]),
  ];
}

/** A track as one mesh's geometry: its rods and the hoops that join them. */
export function trackGeometry(machine: Machine, track: Track): THREE.BufferGeometry {
  const pieces = [
    ...trackRods(machine, track).flatMap((points) => rod(points, TRACK_ROD)),
    ...trackHoops(machine, track).flatMap((points) => rod(points, TRACK_HOOP)),
  ];
  const merged = mergeGeometries(pieces);
  for (const piece of pieces) {
    piece.dispose();
  }
  return merged;
}
