import * as THREE from "three";
import { effects, onCleanup, Signal } from "justdom-signal";
import {
  $,
  children,
  dom,
  InteractionContext,
  interactions,
  keyedList,
  useFrame,
} from "justdom-three";
import { BentSheet, LeafArc } from "./bentSheet.js";
import { createStrip, edge, Hands } from "./edges.js";
import { blurField, holdSize, loadLazyImages, warnIfTooLong } from "./pageElement.js";
import { hingeHeight, leafAngles, slopesAt, stackHeight } from "./turn.js";

/**
 * @import { EntityEffect, Source } from "justdom-signal";
 * @import { Component, XREventMap } from "justdom-three";
 * @import { Face } from "./pages.js";
 * @import { BookPreset } from "./presets.js";
 * @import { LeafAngles, Slope } from "./turn.js";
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
 * How far above a side's top leaf the guard ends and the strip lies: both over
 * the page there, and the strip over the guard. Close to the page, so that a
 * slanted ray meets the strip where it would meet the page.
 */
const GUARD_GAP = 2 * GAP;
const STRIP_GAP = 3 * GAP;
/** How far the paper blocks keep from the spine, so that they never meet. */
const INSET = 0.0006;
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

/** How a cover lies. @type {Slope} */
const LEVEL = { lift: 0, tilt: 0 };

/**
 * Lay a part of one side along the slope of its leaves. Its ends stay upright,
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
  const { boards, blocks, seam, spine, paper, shades, guards, strips } = parts;
  const arc = new LeafArc(width);
  const hands = new Hands(turning, parts.group, width);

  /** @type {DrawnFace[]} */
  const drawn = [];
  /** Scratch for `anglesOf`. @type {LeafAngles} */
  const angles = { spine: 0, edge: 0 };
  /** How the paper hangs from the seam on each side, as `place` last found. */
  const slopes = { right: { lift: 0, tilt: 0 }, left: { lift: 0, tilt: 0 } };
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
  const rightOf = (leaf) => (isBoard(leaf) ? LEVEL : slopes.right);
  /** @param {number} leaf */
  const leftOf = (leaf) => (isBoard(leaf) ? LEVEL : slopes.left);

  /**
   * The angles of a leaf between its two sides, 0 where it lies on the right
   * and pi where it lies on the left, however the sides slope. Good until the
   * next call.
   *
   * @param {number} leaf
   */
  const anglesOf = (leaf) =>
    leafAngles(turning.turned - leaf, isBoard(leaf) ? 0 : preset.softness, angles);

  /**
   * How high the middle of a leaf's sheet is at its hinge.
   *
   * @param {number} leaf
   * @param {number} spineAngle The leaf's.
   */
  const heightOf = (leaf, spineAngle) =>
    hingeHeight(
      spineAngle,
      stackHeight(turning.leafCount - 1 - leaf, preset) + rightOf(leaf).lift,
      stackHeight(leaf, preset) + leftOf(leaf).lift,
    ) +
    thicknessOf(leaf) / 2;

  const placeBoards = () => {
    const last = turning.leafCount - 1;
    for (let i = 0; i < 2; i += 1) {
      const leaf = i === 0 ? 0 : last;
      const { spine: angle } = anglesOf(leaf);
      boards[i].position.z = heightOf(leaf, angle);
      boards[i].rotation.y = -angle;
    }
    const low = Math.min(boards[0].position.z, boards[1].position.z);
    const high = Math.max(boards[0].position.z, boards[1].position.z);
    spine.position.z = (low + high) / 2;
    spine.scale.z = high - low + boardThickness;
  };

  const placePaper = () => {
    const { turned, leafCount } = turning;
    const last = leafCount - 1;
    // The leaves that lie on each side, the covers left out.
    const onRight = last - Math.max(1, Math.ceil(turned));
    const onLeft = Math.min(last, Math.floor(turned)) - 1;
    let bound = 0;
    for (let i = 0; i < 2; i += 1) {
      const count = i === 0 ? onRight : onLeft;
      blocks[i].visible = count > 0;
      if (count > 0) {
        const { lift, tilt } = i === 0 ? slopes.right : slopes.left;
        slant(blocks[i], i === 0 ? 1 : -1, tilt, boardThickness + lift, count * paperThickness);
        bound = Math.max(bound, lift + count * paperThickness);
      }
    }
    seam.visible = bound > 0;
    if (bound > 0) {
      seam.scale.z = bound;
    }

    const leaf = Math.floor(turned);
    const inAir = turned !== leaf && !isBoard(leaf);
    paper.mesh.visible = inAir;
    shades[0].mesh.visible = inAir;
    shades[1].mesh.visible = inAir;
    if (inAir) {
      const bend = anglesOf(leaf);
      const z = heightOf(leaf, bend.spine);
      // From one slope to the other, instead of from 0 to pi.
      const { tilt } = slopes.right;
      const share = (Math.PI + tilt + slopes.left.tilt) / Math.PI;
      bend.spine = bend.spine * share - tilt;
      bend.edge = bend.edge * share - tilt;
      paper.mesh.position.z = z;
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
    // turns from there: a panel takes rays only where its own angles are 0.
    const way = isFront ? 1 : -1;
    const { tilt } = isFront ? rightOf(leaf) : leftOf(leaf);
    const share = (Math.PI + rightOf(leaf).tilt + leftOf(leaf).tilt) / Math.PI;
    entry.angle = (isFront ? angle : Math.PI - angle) * share;
    entry.edgeAngle = (isFront ? edge : Math.PI - edge) * share;
    entry.group.rotation.y = way * tilt;
    entry.group.position.x = (way * width * Math.cos(tilt)) / 2;
    entry.group.position.z = heightOf(leaf, angle) - (width * Math.sin(tilt)) / 2;
    // Not while the leaf that lies on it is flat.
    entry.group.visible = isFront
      ? turned < leaf + 1 && (leaf === 0 || turned > leaf - 1)
      : turned > leaf && (leaf === leafCount - 1 || turned < leaf + 2);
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
      const { lift, tilt } = count === 0 ? LEVEL : i === 0 ? rightOf(top) : leftOf(top);
      slant(guards[i], way, tilt, lift, height + GUARD_GAP);
      slant(strips[i], way, tilt, lift + height + STRIP_GAP, 1);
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
    slopesAt(turned, leafCount, preset, slopes);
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
      $(blocks[0]),
      $(blocks[1]),
      $(seam),
      $(paper.mesh),
      $(shades[0].mesh),
      $(shades[1].mesh),
      // A panel that is bent takes no rays, so without this a press would go
      // through the turning leaf to the page under it.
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
  const boardMaterial = new THREE.MeshBasicMaterial({ color: preset.board });
  const topMaterial = new THREE.MeshBasicMaterial({ color: preset.paper });
  const sideMaterial = new THREE.MeshBasicMaterial({
    color: new THREE.Color(preset.paper).multiplyScalar(0.7),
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

  // From z = 0 up, so that a scale is a height.
  const blockGeometry = new THREE.BoxGeometry(width - INSET, height, 1).translate(0, 0, 0.5);
  const blockSides = [
    ...[sideMaterial, sideMaterial, sideMaterial, sideMaterial],
    ...[topMaterial, topMaterial],
  ];
  const blocks = [1, -1].map((way) => {
    const block = new THREE.Mesh(blockGeometry, blockSides);
    block.name = way > 0 ? "book-right-block" : "book-left-block";
    block.position.set((way * (width + INSET)) / 2, 0, boardThickness);
    return block;
  });

  // What the leaves are bound to, in the gap between the blocks.
  const seam = new THREE.Mesh(
    new THREE.BoxGeometry(2 * INSET, height, 1).translate(0, 0, 0.5),
    sideMaterial,
  );
  seam.name = "book-seam";
  seam.position.z = boardThickness;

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
    tint: { flat: [1, 1, 1, 1], upright: [0.7, 0.7, 0.7, 1] },
  });
  paper.mesh.name = "book-paper";

  // A sheet over each side of the leaf, since a page may have a background of
  // its own, which hides anything painted on the paper.
  const shades = [1, -1].map((way) => {
    const shade = new BentSheet({
      width,
      height,
      lift: way * (paperThickness / 2 + SHADE_GAP),
      material: new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        side: way > 0 ? THREE.FrontSide : THREE.BackSide,
      }),
      tint: { flat: [0.08, 0.05, 0.02, 0], upright: [0.08, 0.05, 0.02, 0.32] },
    });
    shade.mesh.name = way > 0 ? "book-front-shade" : "book-back-shade";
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
    guards,
    strips,
    dispose() {
      boardGeometry.dispose();
      blockGeometry.dispose();
      seam.geometry.dispose();
      spine.geometry.dispose();
      boardMaterial.dispose();
      topMaterial.dispose();
      sideMaterial.dispose();
      guardGeometry.dispose();
      guardMaterial.dispose();
      paper.dispose();
      for (const strip of strips) {
        strip.geometry.dispose();
        strip.material.dispose();
      }
      for (const shade of shades) {
        shade.dispose();
      }
    },
  };
}
