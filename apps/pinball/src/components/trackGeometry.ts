import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { TRACK_HOOP, TRACK_ROD, trackHoops, trackLine, trackRods } from "../machine/geometry.ts";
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

/** Which of a track's line's points its chute starts at: none is past the end. */
function chuteStart(track: Track): number {
  const { points } = trackLine(track);
  const { chuteFrom } = track;
  return chuteFrom === undefined ? points.length : points.indexOf(track.points[chuteFrom]);
}

/** The chute's section, across the track and up from its line. */
const CHUTE: readonly (readonly [across: number, up: number])[] = [
  [-2.1, 2.1],
  [-2.1, -0.35],
  [2.1, -0.35],
  [2.1, 2.1],
  [1.8, 2.1],
  [1.8, -0.05],
  [-1.8, -0.05],
  [-1.8, 2.1],
];

/** The solid stretch of a track, or null for one that is rods all the way. */
export function chuteGeometry(track: Track): THREE.BufferGeometry | null {
  const line = trackLine(track);
  const points = line.points.slice(chuteStart(track));
  const ways = line.ways.slice(chuteStart(track));
  if (points.length < 2) {
    return null;
  }
  const at = (i: number, k: number): [number, number, number] => {
    const [x, y, h] = points[i];
    const [wx, wy] = ways[i];
    const level = Math.hypot(wx, wy);
    const [across, up] = CHUTE[k % CHUTE.length];
    return [x - (wy / level) * across, h + up, -(y + (wx / level) * across)];
  };
  const corners: number[] = [];
  const quad = (...[a, b, c, d]: [number, number, number][]) =>
    corners.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (let i = 1; i < points.length; i++) {
    for (let k = 0; k < CHUTE.length; k++) {
      quad(at(i - 1, k), at(i - 1, k + 1), at(i, k + 1), at(i, k));
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(corners, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** A track as one mesh's geometry: its rods and the hoops that join them. */
export function trackGeometry(machine: Machine, track: Track): THREE.BufferGeometry {
  const start = chuteStart(track);
  const { points: line } = trackLine(track);
  // A hoop goes with the rods if the line's nearest point to it does.
  const onRods = ([x, y]: RaisedPoint) => {
    const off = line.map((p) => Math.hypot(p[0] - x, p[1] - y));
    return off.indexOf(Math.min(...off)) < start;
  };
  const pieces = [
    ...trackRods(machine, track).flatMap((points) => rod(points.slice(0, start + 1), TRACK_ROD)),
    ...trackHoops(machine, track)
      .filter((points) => onRods(points[points.length >> 1]))
      .flatMap((points) => rod(points, TRACK_HOOP)),
  ];
  const merged = mergeGeometries(pieces);
  for (const piece of pieces) {
    piece.dispose();
  }
  return merged;
}
