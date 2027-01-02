import * as THREE from "three";
import { effects, onCleanup, Signal } from "justdom-signal";
import {
  $,
  children,
  dom,
  InteractionContext,
  interactions,
  keyedList,
  leafPoint,
  useFrame,
} from "justdom-three";
import { BentSheet, LeafArc, COLUMNS, OPEN_COLUMNS, PaperBlock, UPRIGHT } from "./bentSheet.js";
import { createStrip, edge, Hands } from "./edges.js";
import { blurField, holdSize, loadLazyImages, warnIfTooLong } from "./pageElement.js";
import { createShape, hingeHeight, leafAngles, openAngles, shapeAt, stackHeight } from "./turn.js";

/**
 * @import { EntityEffect, Source } from "justdom-signal";
 * @import { Component, XREventMap } from "justdom-three";
 * @import { Face } from "./pages.js";
 * @import { BookPreset } from "./presets.js";
 * @import { LeafAngles } from "./turn.js";
 * @import { Turning } from "./turning.js";
 */

/** `dom()` draws a px of a panel as a centimetre. */
const PANEL_SCALE = 0.01;
/**
 * How far above its paper a page is drawn, in metres. A panel bends in 16
 * straight strips, whose middles dip towards the paper by less than this.
 */
export const GAP = 0.0003;
/** How far the shadow on a turning leaf lies above its paper: over the page. */
const SHADE_GAP = 3 * GAP;
/**
 * The same on an open page, which hardly bends: under a leaf that has only
 * begun to turn, or is about to land.
 */
const REST_SHADE_GAP = 1.5 * GAP;
/**
 * How far above a side's top leaf the guard ends and the strip lies: both over
 * the page there, and the strip over the guard. Close to the page, so that a
 * slanted ray meets the strip where it would meet the page.
 */
const GUARD_GAP = 2 * GAP;
const STRIP_GAP = 3 * GAP;
/** How wide the seam is, which shows as a hairline between two open pages. */
const SEAM_WIDTH = 0.0008;
/** How dark it is, as a share of the paper's colour: a crease, not a gap. */
const SEAM_SHADE = 0.36;
/**
 * The shadow draws past every world panel's slot, since it lies over a page,
 * and short of the strips of a draggable panel, which draw at 1e8.
 */
const SHADE_ORDER = 9e7;

/**
 * A page that is mounted, with where its panel hangs and the two angles it is
 * bent between, as its own hinge sees them.
 *
 * @typedef {{ face: Face, group: THREE.Object3D, angle: number, edgeAngle: number }} DrawnFace
 */

/** How a cover lies on the slope of its side, and a side with nothing on it. */
const { arch: FLAT, right: LEVEL } = createShape();

/** Scratch for `placeStrip`. */
const _inner = { x: 0, z: 0, angle: 0 };
const _outer = { x: 0, z: 0, angle: 0 };

/**
 * Lay a part of one side along a slope. Its ends stay upright,
 * as those of a pile of leaves do that are all bound at the spine, so this is
 * not a turn, and its `matrix` is written instead of its `rotation`.
 *
 * @param {THREE.Object3D} part One that lies flat, with its middle at
 *   `position.x`.
 * @param {1 | -1} way 1 for the right side, -1 for the left.
 * @param {number} tilt
 * @param {number} bottom How high it starts at the spine.
 * @param {number} thickness What to scale it by, upwards.
 * @returns {void}
 */
function slant(part, way, tilt, bottom, thickness) {
  const sin = way * Math.sin(tilt);
  const cos = Math.cos(tilt);
  const { x } = part.position;
  part.matrixAutoUpdate = false;
  // prettier-ignore
  part.matrix.set(
    cos, 0, 0, x * cos,
    0, 1, 0, 0,
    -sin, 0, thickness, bottom - x * sin,
    0, 0, 0, 1,
  );
  part.matrixWorldNeedsUpdate = true;
}

/** The name of a page's group. @param {Face} face */
const nameOf = ({ page }) => `book-page-${page}`;

/**
 * Draw a book where its state says that its leaves are, and move the state on
 * with the frame's clock.
 *
 * The group's origin is at the bottom of the spine's middle: the pages lie in
 * planes across z, the right-hand ones along +x, and the viewer is up the z
 * axis. All that moves is written by one frame callback, and only in a frame
 * where a leaf has moved or a page was mounted.
 *
 * @param {WeakKey} ctx
 * @param {Turning} turning
 * @param {EntityEffect<THREE.Group>[]} placement
 * @param {BookPreset} preset
 * @returns {Source<Component>}
 */
export function drawBook(ctx, turning, placement, preset) {
  const { page, width, paperThickness, boardThickness } = preset;
  const unit = width / page.width;
  const height = page.height * unit;
  const manager = InteractionContext.get(ctx);
  const { makeInteractive } = interactions(ctx);

  const parts = createParts(preset, width, height);
  const { boards, blocks, seam, spine, paper, shades, restShades, guards, strips } = parts;
  const arc = new LeafArc(width);
  /** Of the open page on each side. */
  const openArcs = [new LeafArc(width, OPEN_COLUMNS), new LeafArc(width, OPEN_COLUMNS)];
  const hands = new Hands(turning, parts.group, width);

  /** @type {DrawnFace[]} */
  const drawn = [];
  /** Scratch for `anglesOf`. @type {LeafAngles} */
  const angles = { spine: 0, edge: 0 };
  /** And for `heightOf`. @type {LeafAngles} */
  const fromRest = { spine: 0, edge: 0 };
  /** How the open book lies, as `place` last found. */
  const shape = createShape();
  const { right, left } = shape;
  /** What `place` last drew. */
  let placedAt = NaN;
  let placedCount = 0;
  let placedGoal = NaN;
  /** Whether a leaf is in the air, or about to be. */
  const moving = Signal.of(false);

  const isBoard = (/** @type {number} */ leaf) => leaf === 0 || leaf === turning.leafCount - 1;
  const thicknessOf = (/** @type {number} */ leaf) =>
    isBoard(leaf) ? boardThickness : paperThickness;

  /** @param {number} leaf */
  const softnessOf = (leaf) => (isBoard(leaf) ? 0 : preset.softness);
  /** @param {number} leaf */
  const archOf = (leaf) => (isBoard(leaf) ? FLAT : shape.arch);

  /**
   * The angles of a leaf that has turned by `progress`. Good until the next
   * call.
   *
   * @param {number} leaf
   * @param {number} progress From 0 to 1.
   */
  const anglesAt = (leaf, progress) =>
    openAngles(progress, softnessOf(leaf), shape, archOf(leaf), angles);
  const anglesOf = (/** @type {number} */ leaf) => anglesAt(leaf, turning.turned - leaf);

  /**
   * How high the middle of a leaf's sheet is at its hinge.
   *
   * @param {number} leaf
   */
  const heightOf = (leaf) =>
    hingeHeight(
      // From its rest, however that is bent.
      leafAngles(turning.turned - leaf, softnessOf(leaf), fromRest).spine,
      stackHeight(turning.leafCount - 1 - leaf, preset) + right.lift,
      stackHeight(leaf, preset) + left.lift,
    ) -
    archOf(leaf).dip +
    thicknessOf(leaf) / 2;

  const placeBoards = () => {
    const last = turning.leafCount - 1;
    for (let i = 0; i < 2; i += 1) {
      const leaf = i === 0 ? 0 : last;
      const { spine: angle } = anglesOf(leaf);
      boards[i].position.z = heightOf(leaf);
      boards[i].rotation.y = -angle;
    }
    const low = Math.min(boards[0].position.z, boards[1].position.z);
    const high = Math.max(boards[0].position.z, boards[1].position.z);
    spine.position.z = (low + high) / 2;
    spine.scale.z = high - low + boardThickness;
  };

  /**
   * How far the paper of a turning leaf is lifted, when the side that faces up
   * has no page on it: to where that page would be. Otherwise the page that is
   * drawn on the leaf under it would show through as the two lie close.
   *
   * @param {number} leaf
   * @param {number} level The cosine of its angle: 1 before it turns, 0
   *   upright, and -1 as it lands.
   */
  const blankRise = (leaf, level) => {
    const up = level > 0 ? "front" : "back";
    for (let i = 0; i < drawn.length; i += 1) {
      const { face } = drawn[i];
      if (face.leaf === leaf && face.side === up) {
        return 0;
      }
    }
    return Math.abs(level) * (paperThickness / 2 + GAP);
  };

  const placePaper = () => {
    const { turned, leafCount } = turning;
    const last = leafCount - 1;
    // The leaves that lie on each side, the covers left out.
    const onRight = last - Math.max(1, Math.ceil(turned));
    const onLeft = Math.min(last, Math.floor(turned)) - 1;
    let lower = Infinity;
    for (let i = 0; i < 2; i += 1) {
      const count = i === 0 ? onRight : onLeft;
      blocks[i].mesh.visible = count > 0;
      restShades[i].mesh.visible = count > 0;
      if (count > 0) {
        // The leaf on top lies as any does before its turn, or after it.
        const open = openArcs[i];
        open.bend(anglesAt(i === 0 ? last - count : count, i));
        const { lift, tilt } = i === 0 ? right : left;
        const thickness = count * paperThickness;
        const top = boardThickness + lift + thickness - shape.arch.dip;
        blocks[i].follow(open, top, thickness, boardThickness + lift, Math.tan(tilt));
        restShades[i].mesh.position.z = top - paperThickness / 2;
        restShades[i].follow(open);
        lower = Math.min(lower, top);
      }
    }
    // A little over the paper, which would else show as a pale line between the
    // two pages.
    seam.visible = onRight > 0 && onLeft > 0;
    if (seam.visible) {
      seam.position.z = lower + GAP / 2;
    }

    const leaf = Math.floor(turned);
    const inAir = turned !== leaf && !isBoard(leaf);
    paper.mesh.visible = inAir;
    shades[0].mesh.visible = inAir;
    shades[1].mesh.visible = inAir;
    if (inAir) {
      const bend = anglesOf(leaf);
      const z = heightOf(leaf);
      paper.mesh.position.z = z + blankRise(leaf, Math.cos(bend.spine));
      arc.bend(bend);
      paper.follow(arc);
      for (let i = 0; i < 2; i += 1) {
        shades[i].mesh.position.z = z;
        shades[i].follow(arc);
      }
    }
  };

  /** @param {DrawnFace} entry */
  const placeFace = (entry) => {
    const { turned, leafCount } = turning;
    const { leaf, side } = entry.face;
    const { spine: angle, edge } = anglesOf(leaf);
    const isFront = side === "front";
    // The panel stands in the slope of the side that its page is read on, and
    // is bent from there.
    const way = isFront ? 1 : -1;
    const { tilt } = isFront ? right : left;
    entry.angle = isFront ? angle + tilt : Math.PI + tilt - angle;
    entry.edgeAngle = isFront ? edge + tilt : Math.PI + tilt - edge;
    entry.group.rotation.y = way * tilt;
    entry.group.position.x = (way * width * Math.cos(tilt)) / 2;
    entry.group.position.z = heightOf(leaf) - (width * Math.sin(tilt)) / 2;
    // Not while the leaf that lies on it is flat.
    entry.group.visible = isFront
      ? turned < leaf + 1 && (leaf === 0 || turned > leaf - 1)
      : turned > leaf && (leaf === leafCount - 1 || turned < leaf + 2);
  };

  /**
   * Lay a strip flat over the outer part of the open page under it, high
   * enough that the page does not arch through it.
   *
   * @param {number} i 0 for the right side, 1 for the left.
   * @param {number} spineAngle The page's, upwards from level.
   * @param {number} edgeAngle
   * @param {number} bottom How high the strip's plane is over the spine, were
   *   it to follow the page there.
   */
  const placeStrip = (i, spineAngle, edgeAngle, bottom) => {
    const along = width * (1 - preset.edgeShare);
    leafPoint(along, width, spineAngle, edgeAngle, _inner);
    leafPoint(width, width, spineAngle, edgeAngle, _outer);
    const fall = Math.atan2(_inner.z - _outer.z, _outer.x - _inner.x);
    // How far the page rises over the line between the strip's two ends.
    const bend = preset.edgeShare * (spineAngle - edgeAngle);
    const rise = (width * preset.edgeShare * Math.tan(bend / 4)) / 2;
    const start = bottom + rise + _inner.z + along * Math.sin(fall);
    slant(strips[i], i === 0 ? 1 : -1, fall, start, 1);
  };

  /** What takes the rays on each side: the guard, and the strip over it. */
  const placeSides = () => {
    const { turned, leafCount } = turning;
    for (let i = 0; i < 2; i += 1) {
      // The leaves that lie on the side, and the one on top.
      const count = i === 0 ? leafCount - Math.ceil(turned) : Math.floor(turned);
      const top = i === 0 ? leafCount - count : count - 1;
      const height = count > 0 ? stackHeight(count - 1, preset) + thicknessOf(top) : 0;
      const way = i === 0 ? 1 : -1;
      const { lift, tilt } = count === 0 ? LEVEL : i === 0 ? right : left;
      const arch = count === 0 ? FLAT : archOf(top);
      const bottom = lift - arch.dip;
      // Level with the page at the spine and at its free edge, and under its
      // arch in between, so that it never stands over the strip.
      slant(guards[i], way, tilt - (arch.spine + arch.edge) / 2, bottom, height + GUARD_GAP);
      placeStrip(i, arch.spine - tilt, arch.edge - tilt, bottom + height + STRIP_GAP);
      const has = turning.canTurn(i === 0 ? 1 : -1);
      if (strips[i].visible !== has) {
        strips[i].visible = has;
        // What a still hand points at has changed.
        manager.updateIntersections();
      }
    }
  };

  const place = () => {
    const { turned, leafCount, goal } = turning;
    // The goal too, since the strips go by it: a leaf that is let go where it
    // lands moves the goal alone.
    if (turned === placedAt && leafCount === placedCount && goal === placedGoal) {
      return;
    }
    if (leafCount !== placedCount) {
      hands.setThickness(stackHeight(leafCount - 1, preset) + boardThickness);
    }
    placedAt = turned;
    placedCount = leafCount;
    placedGoal = goal;
    shapeAt(turned, leafCount, preset, shape);
    placeSides();
    placeBoards();
    placePaper();
    for (let i = 0; i < drawn.length; i += 1) {
      placeFace(drawn[i]);
    }
  };

  /** Take the panels of pages that have other numbers now to their new leaves. */
  const renumber = () => {
    const faces = turning.faces.get();
    for (const entry of drawn) {
      const face = faces.find(({ element }) => element === entry.face.element);
      if (face && face !== entry.face) {
        entry.face = face;
        entry.group.name = nameOf(face);
        placeFace(entry);
      }
    }
  };

  const follow = () => {
    const isMoving = turning.phase !== "rest" || turning.turned % 1 !== 0;
    if (isMoving === moving.peek()) {
      return;
    }
    if (isMoving) {
      for (const { face } of drawn) {
        blurField(face.element);
      }
    }
    moving.set(isMoving);
    // What a still hand points at has changed.
    manager.updateIntersections();
  };

  place();

  return $(parts.group, [
    ...placement,
    effects(() => {
      useFrame(ctx, (time) => {
        hands.follow();
        turning.tick(time);
        place();
        follow();
      });
    }),
    effects(() => {
      onCleanup(parts.dispose);
    }),
    effects(renumber),
    children(
      $(spine),
      $(boards[0]),
      $(boards[1]),
      $(blocks[0].mesh),
      $(blocks[1].mesh),
      $(seam),
      $(paper.mesh),
      $(shades[0].mesh),
      $(shades[1].mesh),
      $(restShades[0].mesh),
      $(restShades[1].mesh),
      // No page takes rays while a leaf turns, so without this a press would go
      // through the book to what is behind it.
      $(guards[0], [makeInteractive(() => moving.get())]),
      $(guards[1], [makeInteractive(() => moving.get())]),
      edge(ctx, strips[0], 1, hands),
      edge(ctx, strips[1], -1, hands),
      // By element, so that a page that is given another number keeps its
      // panel. One that changes side leaves the list in between.
      keyedList(
        () => turning.faces.get().map((face) => /** @type {const} */ ([face.element, face])),
        (face, element) => {
          /** @type {DrawnFace} */
          const entry = { face, group: new THREE.Object3D(), angle: 0, edgeAngle: 0 };
          const { leaf, side } = face;
          const isFront = side === "front";
          return dom(
            ctx,
            element,
            [
              effects(() => {
                onCleanup(holdSize(element, page));
                onCleanup(loadLazyImages(element));
              }),
              effects((group) => {
                entry.group = group;
                group.name = nameOf(face);
                group.scale.setScalar(unit / PANEL_SCALE);
                placeFace(entry);
                drawn.push(entry);
                onCleanup(() => {
                  drawn.splice(drawn.indexOf(entry), 1);
                });
              }),
            ],
            {
              ownBox: true,
              loadingFrame: false,
              onLoadingChanged: () => {
                warnIfTooLong(element);
                turning.load(element);
              },
              curve: {
                shape: "leaf",
                hinge: isFront ? "left" : "right",
                angle: () => entry.angle,
                edgeAngle: () => entry.edgeAngle,
                isAtRest: () => !moving.peek(),
                lift: (thicknessOf(leaf) / 2 + GAP) / unit,
              },
            },
          );
        },
      ),
    ),
  ]);
}

/**
 * The meshes of a book, its pages left out. A page's own size is `width` by
 * `height`, in metres.
 *
 * @param {BookPreset} preset
 * @param {number} width
 * @param {number} height
 */
function createParts(preset, width, height) {
  const { paperThickness, boardThickness, overhang } = preset;
  // What stands under the gutter is drawn a little deeper than it is, by how
  // steeply it is seen: an upright side seen from straight above would else
  // show through the pages in places.
  const boardMaterial = new THREE.MeshBasicMaterial({
    color: preset.board,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  const seamMaterial = new THREE.MeshBasicMaterial({
    color: new THREE.Color(preset.paper).multiplyScalar(SEAM_SHADE),
  });

  const boardWidth = width + overhang;
  const boardHeight = height + 2 * overhang;
  const boardGeometry = new THREE.BoxGeometry(boardWidth, boardHeight, boardThickness).translate(
    boardWidth / 2,
    0,
    0,
  );
  const boards = [
    new THREE.Mesh(boardGeometry, boardMaterial),
    new THREE.Mesh(boardGeometry, boardMaterial),
  ];
  boards[0].name = "book-front-board";
  boards[1].name = "book-back-board";

  const blockMaterial = new THREE.MeshBasicMaterial({ color: preset.paper, vertexColors: true });
  const blocks = [1, -1].map((way) => {
    const block = new PaperBlock(way > 0 ? 1 : -1, height, blockMaterial);
    block.mesh.name = way > 0 ? "book-right-block" : "book-left-block";
    return block;
  });

  // What is seen of the seam between two pages.
  const seam = new THREE.Mesh(new THREE.PlaneGeometry(SEAM_WIDTH, height), seamMaterial);
  seam.name = "book-seam";

  const spine = new THREE.Mesh(
    new THREE.BoxGeometry(boardThickness, boardHeight, 1),
    boardMaterial,
  );
  spine.name = "book-spine";

  const paper = new BentSheet({
    width,
    height,
    material: new THREE.MeshBasicMaterial({
      color: preset.paper,
      vertexColors: true,
      side: THREE.DoubleSide,
    }),
    tint: { flat: [1, 1, 1, 1], upright: [UPRIGHT, UPRIGHT, UPRIGHT, 1] },
  });
  paper.mesh.name = "book-paper";

  /**
   * A sheet over each side of the leaf, since a page may have a background of
   * its own, which hides anything painted on the paper.
   *
   * @param {number} way 1 for the front, -1 for the back.
   * @param {number} columns
   * @param {number} gap How far above the paper.
   */
  const createShade = (way, columns, gap) =>
    new BentSheet({
      width,
      height,
      columns,
      lift: way * (paperThickness / 2 + gap),
      material: new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        side: way > 0 ? THREE.FrontSide : THREE.BackSide,
      }),
      tint: { flat: [0.08, 0.05, 0.02, 0], upright: [0.08, 0.05, 0.02, 0.32] },
    });
  const shades = [1, -1].map((way) => {
    const shade = createShade(way, COLUMNS, SHADE_GAP);
    shade.mesh.name = way > 0 ? "book-front-shade" : "book-back-shade";
    shade.mesh.renderOrder = SHADE_ORDER;
    return shade;
  });
  // And over the open pages, where they rise out of the gutter.
  const restShades = [1, -1].map((way) => {
    const shade = createShade(way, OPEN_COLUMNS, REST_SHADE_GAP);
    shade.mesh.name = way > 0 ? "book-right-shade" : "book-left-shade";
    shade.mesh.renderOrder = SHADE_ORDER;
    return shade;
  });

  // One a side, as thick as what lies there, so that a ray along the pages
  // meets it too, and a higher side does not stand in the way of the strip on
  // the lower one. They are not drawn, and a ray still meets them.
  const guardGeometry = new THREE.BoxGeometry(width, height, 1).translate(0, 0, 0.5);
  const guardMaterial = new THREE.MeshBasicMaterial({ visible: false });
  const guards = [1, -1].map((way) => {
    /** @type {THREE.Mesh<THREE.BoxGeometry, THREE.MeshBasicMaterial, XREventMap>} */
    const guard = new THREE.Mesh(guardGeometry, guardMaterial);
    guard.name = way > 0 ? "book-right-guard" : "book-left-guard";
    guard.position.x = (way * width) / 2;
    return guard;
  });
  const strips = [createStrip(1, preset), createStrip(-1, preset)];

  const group = new THREE.Group();
  group.name = "book";

  return {
    group,
    boards,
    blocks,
    seam,
    spine,
    paper,
    shades,
    restShades,
    guards,
    strips,
    dispose() {
      boardGeometry.dispose();
      blockMaterial.dispose();
      for (const { mesh } of blocks) {
        mesh.geometry.dispose();
      }
      seam.geometry.dispose();
      spine.geometry.dispose();
      boardMaterial.dispose();
      seamMaterial.dispose();
      guardGeometry.dispose();
      guardMaterial.dispose();
      paper.dispose();
      for (const strip of strips) {
        strip.geometry.dispose();
        strip.material.dispose();
      }
      for (const shade of [...shades, ...restShades]) {
        shade.dispose();
      }
    },
  };
}
