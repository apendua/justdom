import * as THREE from "three";
import { getPaintLayer } from "./elevation.js";
import { isGenerated } from "../pseudoElements.js";

/**
 * @import {PaintNode} from './elevation.js';
 */

/*
 * The tree a panel drawn in paint order orders its layers with: a binary
 * space partition over their planes, in the panel's frame, as Chromium's
 * compositor orders a `preserve-3d` context (`cc/trees/bsp_tree.cc`). The
 * renderer's panels are ordered among themselves by one too, over their
 * roots' planes in world space (`sortPanels` in `layerOrder.js`), which
 * gives it its own tie and its own distance for coplanar. By these rules:
 *
 * - Splitters are chosen parent first: of the polygons left, the ones nested
 *   in the fewest layers, then of those the one that splits the fewest
 *   others, and of equal ones the first added, which is tree order.
 * - Two layers are coplanar when every corner of one is within `COPLANAR`
 *   px of the other's plane. They share a node and draw in paint order
 *   (`comparePaintOrder`), or the tie the tree was made with.
 * - A polygon that crosses a splitter's plane is cut in two along it, and
 *   each piece carries the plane and the side it keeps, a half-plane its
 *   draw tests. The two pieces of one cut keep `>= 0` and `< 0` of one
 *   plane, so no point is drawn twice and none is lost.
 * - A tree made `onlyWhereMet`, the renderer's tree of panels, cuts a
 *   polygon only where it meets the splitter: when the line it crosses the
 *   splitter's plane along misses the splitter's polygon, the polygon goes
 *   whole to the side its middle is on, and does not count as a split when
 *   the splitter is chosen. Unless it meets another polygon of the set not
 *   wholly on that side (`#meetsAcross`): then it is cut, so that the part
 *   of it across the plane is ordered against that one. Two panels apart
 *   are then ordered by where their middles are, and only panels that pass
 *   through each other are cut. Inside a panel every crossing is cut, as
 *   Chromium cuts it.
 * - The walk visits the pieces from back to front for a viewpoint: at each
 *   node the side the viewpoint is not on, then the node's own pieces, then
 *   the side it is on.
 *
 * Built when a layer appears, goes or moves, and walked every frame. Nothing
 * is allocated once the pools hold what the panel needs: polygons, their
 * points and their half-planes come back to the pools at each build, and
 * the pools only grow.
 */

/** How far apart, in px, two planes may be and still share a node. */
export const COPLANAR = 0.01;

/**
 * A layer's border box in the panel's frame, or a piece of one: a convex
 * polygon, the plane it lies in, and the half-planes that cut it out of its
 * layer.
 */
export class Polygon {
  /** @type {PaintNode} */
  layer = /** @type {PaintNode} */ (/** @type {unknown} */ (null));
  /** How many layers the layer is nested in. */
  depth = 0;
  /** The order the polygon was added in, for ties. */
  index = 0;
  /** The node it ended in, once the tree is built. */
  node = -1;
  /** Its place in the last walk that visited it (`layerOrder.js`). */
  place = -1;
  /** @type {THREE.Vector3[]} */
  points = [];
  count = 0;
  plane = new THREE.Plane();
  /**
   * The planes of the splits that cut it out of its layer, each the plane
   * of the splitter, which the splitter's polygon owns.
   *
   * @type {THREE.Plane[]}
   */
  halfPlanes = [];
  /**
   * For each of `halfPlanes`, the side kept: 1 for the points at or in
   * front of the plane, -1 for those behind it.
   *
   * @type {number[]}
   */
  sides = [];
  /**
   * For each of `halfPlanes`, the node of its splitter, so that two pieces
   * can tell whether they test the same half-planes (`sameHalfPlanes`).
   *
   * @type {number[]}
   */
  splitters = [];

  /**
   * @param {number} n
   * @returns {THREE.Vector3}
   */
  point(n) {
    while (this.points.length <= n) {
      this.points.push(new THREE.Vector3());
    }
    return this.points[n];
  }
}

/**
 * A node of the tree: a plane, the pieces that lie in it in paint order,
 * and the nodes in front of it and behind it.
 */
class TreeNode {
  /** @type {THREE.Plane} */
  plane = /** @type {THREE.Plane} */ (/** @type {unknown} */ (null));
  /** @type {Polygon[]} */
  pieces = [];
  /** @type {TreeNode | null} */
  front = null;
  /** @type {TreeNode | null} */
  back = null;
}

/**
 * What a node is painted inside of: a pseudo-element's element, or an
 * element's parent.
 *
 * @param {PaintNode} node
 * @returns {PaintNode | null}
 */
function paintParent(node) {
  return isGenerated(node) ? node.element : node.parentElement;
}

/**
 * Whether `node` is painted inside `ancestor`, at any depth.
 *
 * @param {PaintNode} ancestor
 * @param {PaintNode} node
 * @returns {boolean}
 */
function paintsInside(ancestor, node) {
  if (isGenerated(ancestor)) {
    return false;
  }
  const inner = isGenerated(node) ? node.element : node;
  return ancestor === inner ? isGenerated(node) : ancestor.contains(inner);
}

/**
 * Which of two children of one element is first in tree order, negative
 * for `a`: a `::before` before the child nodes and an `::after` after
 * them (`getPaintChildren`).
 *
 * @param {PaintNode} a
 * @param {PaintNode} b
 * @returns {number}
 */
function compareTreeOrder(a, b) {
  /** @param {PaintNode} node */
  const end = (node) => (isGenerated(node) ? (node.kind === "before" ? -1 : 1) : 0);
  const ends = end(a) - end(b);
  if (ends !== 0) {
    return ends;
  }
  const following = /** @type {Element} */ (a).compareDocumentPosition(/** @type {Element} */ (b));
  return following & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
}

/**
 * Which of two layers' roots a page paints first, negative for `a`. Two
 * roots are compared where their paths from the root split, by the two
 * children of their nearest common ancestor that hold them: by
 * `getPaintLayer`, a negative `z-index` before the rest and a positive one
 * after, and tree order within each. A box in the flow counts as the rest:
 * it forms no stacking context, so the roots inside it are painted with
 * the positioned boxes around it, in tree order, not at its own step. A
 * root paints before the layers inside it. A pseudo-element is a child of
 * its element, its first or its last.
 *
 * @param {PaintNode} a
 * @param {PaintNode} b
 * @returns {number}
 */
export function comparePaintOrder(a, b) {
  if (a === b) {
    return 0;
  }
  if (paintsInside(a, b)) {
    return -1;
  }
  if (paintsInside(b, a)) {
    return 1;
  }
  let left = a;
  while (!paintsInside(/** @type {PaintNode} */ (paintParent(left)), b)) {
    left = /** @type {PaintNode} */ (paintParent(left));
  }
  let right = b;
  while (paintParent(right) !== paintParent(left)) {
    right = /** @type {PaintNode} */ (paintParent(right));
  }
  return (getPaintLayer(left) ?? 0) - (getPaintLayer(right) ?? 0) || compareTreeOrder(left, right);
}

/**
 * @param {Polygon} a
 * @param {Polygon} b
 * @returns {number}
 */
function byPaintOrder(a, b) {
  return comparePaintOrder(a.layer, b.layer) || a.index - b.index;
}

/**
 * Whether two pieces test the same half-planes, and so can be drawn by one
 * draw: the same splitters, on the same sides.
 *
 * @param {Polygon} a
 * @param {Polygon} b
 * @returns {boolean}
 */
export function sameHalfPlanes(a, b) {
  if (a.splitters.length !== b.splitters.length) {
    return false;
  }
  for (let i = 0; i < a.splitters.length; i += 1) {
    if (a.splitters[i] !== b.splitters[i] || a.sides[i] !== b.sides[i]) {
      return false;
    }
  }
  return true;
}

/** Scratch for a corner on its way into the panel's frame. */
const corner = new THREE.Vector4();

/** The corners of a unit box, scaled by a layer's size. */
const CORNERS = /** @type {const} */ ([
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
]);

/** Scratch for `#meets` and `middleSide`. */
const segmentStart = new THREE.Vector3();
const segmentEnd = new THREE.Vector3();
const direction = new THREE.Vector3();
const edge = new THREE.Vector3();
const inward = new THREE.Vector3();
const toPoint = new THREE.Vector3();
const middle = new THREE.Vector3();

/**
 * The mean of a polygon's corners, into `out`.
 *
 * @param {Polygon} polygon
 * @param {THREE.Vector3} out
 * @returns {THREE.Vector3}
 */
function middleOf(polygon, out) {
  out.set(0, 0, 0);
  for (let i = 0; i < polygon.count; i += 1) {
    out.add(polygon.points[i]);
  }
  return out.divideScalar(polygon.count);
}

/**
 * How far in front of `plane` a polygon's middle is.
 *
 * @param {Polygon} polygon
 * @param {THREE.Plane} plane
 * @returns {number}
 */
function middleSide(polygon, plane) {
  return plane.distanceToPoint(middleOf(polygon, middle));
}

/**
 * A panel's tree, rebuilt in place.
 */
export class LayerTree {
  /** How far apart two planes may be and still share a node. */
  #coplanar;
  /** The order of the polygons that share a node. */
  #tie;
  /** Whether a polygon is cut only where it meets the splitter. */
  #onlyWhereMet;
  /** @type {Polygon[]} */
  #pool = [];
  #used = 0;
  /** @type {TreeNode[]} */
  #nodePool = [];
  #nodesUsed = 0;
  /** The polygons added since `begin`, one a layer. @type {Polygon[]} */
  #added = [];
  /** Scratch sets for the build, reused. @type {Polygon[][]} */
  #sets = [];
  #setsUsed = 0;
  /** @type {number[]} */
  #distances = [];
  /** @type {TreeNode | null} */
  root = null;
  /** Every piece, once built, in no particular order. @type {Polygon[]} */
  pieces = [];
  /** How many nodes the tree has. */
  nodes = 0;

  /**
   * @param {object} [options]
   * @param {number} [options.coplanar] How far apart, in the tree's units,
   *   two planes may be and still share a node: `COPLANAR` px by default.
   * @param {(a: Polygon, b: Polygon) => number} [options.tie] The order of
   *   the polygons in one node: paint order by default.
   * @param {boolean} [options.onlyWhereMet] Cut a polygon only where it
   *   meets the splitter's polygon, not wherever it crosses its plane.
   */
  constructor({ coplanar = COPLANAR, tie = byPaintOrder, onlyWhereMet = false } = {}) {
    this.#coplanar = coplanar;
    this.#tie = tie;
    this.#onlyWhereMet = onlyWhereMet;
  }

  /**
   * Start a build, as `begin` does, and let go of every layer the pools
   * hold, for a tree that outlives what it ordered.
   */
  release() {
    this.begin();
    for (const polygon of this.#pool) {
      polygon.layer = /** @type {PaintNode} */ (/** @type {unknown} */ (null));
    }
  }

  /** Start a build: every polygon and node goes back to its pool. */
  begin() {
    this.#used = 0;
    this.#nodesUsed = 0;
    this.#setsUsed = 0;
    this.#added.length = 0;
    this.pieces.length = 0;
    this.root = null;
    this.nodes = 0;
  }

  /**
   * Add a layer: its border box, `width` by `height` px, through `matrix`,
   * from its own frame into the panel's. Leaves out a box with no area, or
   * one that a perspective takes to or behind the eye, and says so.
   *
   * @param {PaintNode} layer
   * @param {number} depth How many layers it is nested in.
   * @param {THREE.Matrix4} matrix
   * @param {number} width
   * @param {number} height
   * @returns {boolean}
   */
  add(layer, depth, matrix, width, height) {
    if (!(width > 0 && height > 0)) {
      return false;
    }
    const polygon = this.#acquire();
    polygon.layer = layer;
    polygon.depth = depth;
    polygon.index = this.#added.length;
    for (let i = 0; i < CORNERS.length; i += 1) {
      corner.set(CORNERS[i][0] * width, CORNERS[i][1] * height, 0, 1).applyMatrix4(matrix);
      if (corner.w <= 0) {
        this.#used -= 1;
        return false;
      }
      polygon.point(i).set(corner.x / corner.w, corner.y / corner.w, corner.z / corner.w);
    }
    polygon.count = CORNERS.length;
    const [a, b, , d] = polygon.points;
    polygon.plane.setFromCoplanarPoints(a, b, d);
    this.#added.push(polygon);
    return true;
  }

  /** Build the tree over what was added. */
  build() {
    const set = this.#set();
    for (const polygon of this.#added) {
      set.push(polygon);
    }
    this.root = this.#build(set);
  }

  /**
   * Visit every piece from back to front, as seen from `viewpoint`, in the
   * panel's frame.
   *
   * @param {THREE.Vector3} viewpoint
   * @param {(piece: Polygon) => void} visit
   */
  walk(viewpoint, visit) {
    walkNode(this.root, viewpoint, visit);
  }

  /**
   * @param {Polygon[]} set
   * @returns {TreeNode | null}
   */
  #build(set) {
    if (set.length === 0) {
      return null;
    }
    let shallowest = Infinity;
    for (const polygon of set) {
      shallowest = Math.min(shallowest, polygon.depth);
    }
    let splitter = set[0];
    let fewest = Infinity;
    for (const candidate of set) {
      if (candidate.depth !== shallowest) {
        continue;
      }
      let splits = 0;
      for (const other of set) {
        if (other !== candidate && this.#cuts(other, candidate)) {
          splits += 1;
        }
      }
      if (splits < fewest || (splits === fewest && candidate.index < splitter.index)) {
        fewest = splits;
        splitter = candidate;
      }
    }
    const node = this.#acquireNode();
    const id = this.nodes;
    this.nodes += 1;
    node.plane = splitter.plane;
    const front = this.#set();
    const back = this.#set();
    for (const polygon of set) {
      if (polygon === splitter) {
        this.#keep(node, polygon, id);
        continue;
      }
      const side = this.#side(polygon, splitter.plane);
      if (side === 0) {
        this.#keep(node, polygon, id);
      } else if (side === 1) {
        front.push(polygon);
      } else if (side === -1) {
        back.push(polygon);
      } else if (
        this.#onlyWhereMet &&
        !this.#meets(polygon, splitter) &&
        !this.#meetsAcross(polygon, splitter, set)
      ) {
        (middleSide(polygon, splitter.plane) >= 0 ? front : back).push(polygon);
      } else {
        if (this.#onlyWhereMet) {
          // `#meetsAcross` left other polygons' distances.
          this.#side(polygon, splitter.plane);
        }
        const [ahead, behind] = this.#split(polygon, splitter.plane, id);
        front.push(ahead);
        back.push(behind);
      }
    }
    node.pieces.sort(this.#tie);
    node.front = this.#build(front);
    node.back = this.#build(back);
    return node;
  }

  /**
   * @param {TreeNode} node
   * @param {Polygon} polygon
   * @param {number} id
   */
  #keep(node, polygon, id) {
    polygon.node = id;
    node.pieces.push(polygon);
    this.pieces.push(polygon);
  }

  /**
   * Which side of `plane` a polygon is on: 0 in it, 1 in front, -1 behind,
   * and 2 across it.
   *
   * @param {Polygon} polygon
   * @param {THREE.Plane} plane
   * @returns {number}
   */
  #side(polygon, plane) {
    let ahead = false;
    let behind = false;
    for (let i = 0; i < polygon.count; i += 1) {
      const d = plane.distanceToPoint(polygon.points[i]);
      this.#distances[i] = d;
      ahead ||= d > this.#coplanar;
      behind ||= d < -this.#coplanar;
    }
    if (ahead && behind) {
      return 2;
    }
    return ahead ? 1 : behind ? -1 : 0;
  }

  /**
   * Whether `splitter` would cut `polygon` in two.
   *
   * @param {Polygon} polygon
   * @param {Polygon} splitter
   * @returns {boolean}
   */
  #cuts(polygon, splitter) {
    return (
      this.#side(polygon, splitter.plane) === 2 &&
      (!this.#onlyWhereMet || this.#meets(polygon, splitter))
    );
  }

  /**
   * Whether a polygon that crosses the splitter's plane clear of the
   * splitter meets another polygon of the set that is not wholly on the
   * side the polygon's middle is on: one in the splitter's plane, across
   * it, or on its far side. Sent whole to its middle's side, it would be
   * ordered against that one in the wrong subtree, or not at all.
   *
   * @param {Polygon} polygon
   * @param {Polygon} splitter
   * @param {Polygon[]} set
   * @returns {boolean}
   */
  #meetsAcross(polygon, splitter, set) {
    const ahead = middleSide(polygon, splitter.plane) >= 0;
    for (const other of set) {
      if (other === polygon || other === splitter) {
        continue;
      }
      const side = this.#side(other, splitter.plane);
      if (side === (ahead ? 1 : -1)) {
        continue;
      }
      if (this.#side(polygon, other.plane) === 2 && this.#meets(polygon, other)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Whether a polygon that crosses the splitter's plane, by the distances
   * `#side` left, crosses it inside the splitter's polygon: whether the
   * segment it crosses the plane along meets that convex polygon. The
   * segment is clipped to each of the polygon's edges in turn.
   *
   * @param {Polygon} polygon
   * @param {Polygon} splitter
   * @returns {boolean}
   */
  #meets(polygon, splitter) {
    const distances = this.#distances;
    const coplanar = this.#coplanar;
    let ends = 0;
    for (let i = 0; i < polygon.count && ends < 2; i += 1) {
      const j = (i + 1) % polygon.count;
      const da = distances[i];
      const db = distances[j];
      const end = ends === 0 ? segmentStart : segmentEnd;
      if (Math.abs(da) <= coplanar) {
        end.copy(polygon.points[i]);
        ends += 1;
      } else if ((da > coplanar && db < -coplanar) || (da < -coplanar && db > coplanar)) {
        end.copy(polygon.points[i]).lerp(polygon.points[j], da / (da - db));
        ends += 1;
      }
    }
    if (ends < 2) {
      segmentEnd.copy(segmentStart);
    }
    let from = 0;
    let to = 1;
    const n = splitter.count;
    middleOf(splitter, middle);
    direction.subVectors(segmentEnd, segmentStart);
    for (let i = 0; i < n && from <= to; i += 1) {
      const a = splitter.points[i];
      edge.subVectors(splitter.points[(i + 1) % n], a);
      inward.crossVectors(splitter.plane.normal, edge);
      if (inward.dot(toPoint.subVectors(middle, a)) < 0) {
        inward.negate();
      }
      const start = inward.dot(toPoint.subVectors(segmentStart, a)) + coplanar * inward.length();
      const along = inward.dot(direction);
      if (along === 0) {
        if (start < 0) {
          return false;
        }
      } else if (along > 0) {
        from = Math.max(from, -start / along);
      } else {
        to = Math.min(to, -start / along);
      }
    }
    return from <= to;
  }

  /**
   * Cut a polygon that crosses `plane` in two, from the distances `#side`
   * left.
   *
   * @param {Polygon} polygon
   * @param {THREE.Plane} plane
   * @param {number} splitter The splitter's node.
   * @returns {[Polygon, Polygon]}
   */
  #split(polygon, plane, splitter) {
    const front = this.#piece(polygon, plane, 1, splitter);
    const back = this.#piece(polygon, plane, -1, splitter);
    const distances = this.#distances;
    const coplanar = this.#coplanar;
    const n = polygon.count;
    for (let i = 0; i < n; i += 1) {
      const a = polygon.points[i];
      const b = polygon.points[(i + 1) % n];
      const da = distances[i];
      const db = distances[(i + 1) % n];
      if (da >= -coplanar) {
        front.point(front.count++).copy(a);
      }
      if (da <= coplanar) {
        back.point(back.count++).copy(a);
      }
      if ((da > coplanar && db < -coplanar) || (da < -coplanar && db > coplanar)) {
        const t = da / (da - db);
        front.point(front.count++).copy(a).lerp(b, t);
        back.point(back.count++).copy(a).lerp(b, t);
      }
    }
    return [front, back];
  }

  /**
   * A piece of `polygon` on one side of `plane`, with its points still to
   * fill.
   *
   * @param {Polygon} polygon
   * @param {THREE.Plane} plane
   * @param {number} side
   * @param {number} splitter
   * @returns {Polygon}
   */
  #piece(polygon, plane, side, splitter) {
    const piece = this.#acquire();
    piece.layer = polygon.layer;
    piece.depth = polygon.depth;
    piece.index = polygon.index;
    piece.count = 0;
    piece.plane.copy(polygon.plane);
    for (let i = 0; i < polygon.halfPlanes.length; i += 1) {
      piece.halfPlanes.push(polygon.halfPlanes[i]);
      piece.sides.push(polygon.sides[i]);
      piece.splitters.push(polygon.splitters[i]);
    }
    piece.halfPlanes.push(plane);
    piece.sides.push(side);
    piece.splitters.push(splitter);
    return piece;
  }

  /** @returns {Polygon} */
  #acquire() {
    if (this.#used === this.#pool.length) {
      this.#pool.push(new Polygon());
    }
    const polygon = this.#pool[this.#used];
    this.#used += 1;
    polygon.node = -1;
    polygon.count = 0;
    polygon.halfPlanes.length = 0;
    polygon.sides.length = 0;
    polygon.splitters.length = 0;
    return polygon;
  }

  /** @returns {TreeNode} */
  #acquireNode() {
    if (this.#nodesUsed === this.#nodePool.length) {
      this.#nodePool.push(new TreeNode());
    }
    const node = this.#nodePool[this.#nodesUsed];
    this.#nodesUsed += 1;
    node.pieces.length = 0;
    node.front = null;
    node.back = null;
    return node;
  }

  /** @returns {Polygon[]} */
  #set() {
    if (this.#setsUsed === this.#sets.length) {
      this.#sets.push([]);
    }
    const set = this.#sets[this.#setsUsed];
    this.#setsUsed += 1;
    set.length = 0;
    return set;
  }
}

/**
 * @param {TreeNode | null} node
 * @param {THREE.Vector3} viewpoint
 * @param {(piece: Polygon) => void} visit
 */
function walkNode(node, viewpoint, visit) {
  if (!node) {
    return;
  }
  const inFront = node.plane.distanceToPoint(viewpoint) >= 0;
  walkNode(inFront ? node.back : node.front, viewpoint, visit);
  const pieces = node.pieces;
  for (let index = 0; index < pieces.length; index += 1) {
    visit(pieces[index]);
  }
  walkNode(inFront ? node.front : node.back, viewpoint, visit);
}
