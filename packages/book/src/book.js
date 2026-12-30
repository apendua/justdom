import * as THREE from "three";
import { effects, observable, onCleanup, Signal } from "justdom-signal";
import { $, children, dom, interactions, keyedList, useFrame } from "justdom-three";
import { leavesOf, readPages, wantedFaces } from "./pages.js";
import { hardcover } from "./presets.js";
import { hingeHeight, leafAngles, leafPoint, progressAt } from "./turn.js";

/**
 * @import { EntityEffect, Source } from "justdom-signal";
 * @import { Component, XREventMap } from "justdom-three";
 * @import { BookPreset } from "./presets.js";
 */

/**
 * @typedef {object} BookOptions
 * @property {BookPreset} [preset]
 * @property {"single" | "double"} [sides]
 * @property {Signal<number>} [opening] How many leaves lie on the left.
 */

/** A centimetre a px, as `dom()` places a panel. */
const PANEL_SCALE = 0.01;
/** How far above its paper a page is drawn, in metres. */
const GAP = 0.0003;
/** How far the paper blocks keep from the spine, so that they never meet. */
const INSET = 0.0006;
/**
 * Past every world panel's slot, and short of the strips of a draggable one,
 * which draw at 1e8.
 */
const SHADE_ORDER = 9e7;
/** How many columns the paper of a turning leaf is bent in. */
const COLUMNS = 64;
/** The share of a page's width, at its outer edge, that turns it. */
const EDGE_SHARE = 0.12;
/** A press let go sooner than this, in ms, turns the page. */
const TAP_MS = 300;

/** @param {number} u */
const ease = (u) => (u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) ** 2);

/**
 * A sheet of paper that `pose` bends: its corners in columns, shaded by how
 * far each has turned away from lying flat.
 *
 * @param {number} width
 * @param {number} height
 * @param {string} colour
 */
function createSheet(width, height, colour) {
  const geometry = new THREE.PlaneGeometry(1, 1, COLUMNS, 1);
  const position = geometry.getAttribute("position");
  const shade = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3);
  geometry.setAttribute("color", shade);
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({ color: colour, vertexColors: true, side: THREE.DoubleSide }),
  );
  mesh.frustumCulled = false;
  return {
    mesh,
    /** @param {{ spine: number, edge: number }} angles */
    pose(angles) {
      for (let column = 0; column <= COLUMNS; column += 1) {
        const { x, z, angle } = leafPoint((column / COLUMNS) * width, width, angles);
        const light = 1 - 0.3 * Math.sin(angle);
        for (const row of [0, 1]) {
          const at = column + row * (COLUMNS + 1);
          position.setXYZ(at, x, row ? -height / 2 : height / 2, z);
          shade.setXYZ(at, light, light, light);
        }
      }
      position.needsUpdate = true;
      shade.needsUpdate = true;
    },
  };
}

/**
 * The shadow on one side of a turning leaf, laid over the page there, since a
 * page may have a background of its own.
 *
 * @param {number} width
 * @param {number} height
 * @param {number} lift How far above the leaf's middle it lies, below it when
 *   negative.
 */
function createShade(width, height, lift) {
  const geometry = new THREE.PlaneGeometry(1, 1, COLUMNS, 1);
  const position = geometry.getAttribute("position");
  const shade = new THREE.BufferAttribute(new Float32Array(position.count * 4), 4);
  geometry.setAttribute("color", shade);
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      side: lift > 0 ? THREE.FrontSide : THREE.BackSide,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = SHADE_ORDER;
  return {
    mesh,
    /** @param {{ spine: number, edge: number }} angles */
    pose(angles) {
      for (let column = 0; column <= COLUMNS; column += 1) {
        const { x, z, angle } = leafPoint((column / COLUMNS) * width, width, angles);
        for (const row of [0, 1]) {
          const at = column + row * (COLUMNS + 1);
          position.setXYZ(
            at,
            x - lift * Math.sin(angle),
            row ? -height / 2 : height / 2,
            z + lift * Math.cos(angle),
          );
          shade.setXYZW(at, 0.08, 0.05, 0.02, 0.32 * Math.sin(angle));
        }
      }
      position.needsUpdate = true;
      shade.needsUpdate = true;
    },
  };
}

/**
 * Show the children of `source` as the pages of a book.
 *
 * @param {WeakKey} ctx
 * @param {HTMLElement} source
 * @param {EntityEffect<THREE.Group>[]} [placement]
 * @param {BookOptions} [options]
 * @returns {Source<Component>}
 */
export function book(ctx, source, placement = [], options = {}) {
  const { preset = hardcover, sides = "double", opening = Signal.of(0) } = options;
  const { page, width } = preset;
  const unit = width / page.width;
  const height = page.height * unit;
  const { makeInteractive, stopPropagation } = interactions(ctx);

  const markup = Signal.of(readPages(source));
  const direction = Signal.of(/** @type {1 | -1} */ (1));
  const leaves = observable(() => leavesOf(markup.get().count, sides));
  /** @type {ReturnType<typeof leavesOf>} */
  let all = leavesOf(markup.get().count, sides);
  const settled = Signal.of(opening.get());
  /** Where the book is open or turning to: `settled`, for an untracked read. */
  let goalNow = opening.get();

  /** How many leaves have turned, with the turning one's share. */
  let turned = opening.get();
  /** @type {{ from: number, to: number, start: number, time: number } | null} */
  let run = null;
  /** @type {{ controller: THREE.Object3D, leaf: number, since: number, from: number, moved: boolean } | null} */
  let hold = null;

  /** @type {any} */ (globalThis).bookPin = (/** @type {number} */ at) => {
    run = null;
    turned = at;
    goalNow = Math.round(at);
    settled.set(goalNow);
    opening.set(Math.round(at));
  };

  const thickness = (/** @type {number} */ i) =>
    all[i].board ? preset.boardThickness : preset.paperThickness;
  const progressOf = (/** @type {number} */ i) => Math.min(1, Math.max(0, turned - i));
  /** The height a leaf's middle lies at, on the right, on the left or between. */
  const heightOf = (/** @type {number} */ i) => {
    let right = 0;
    let left = 0;
    for (let j = 0; j < all.length; j += 1) {
      if (j > i) right += thickness(j);
      if (j < i) left += thickness(j);
    }
    return hingeHeight(anglesOf(i).spine, right, left) + thickness(i) / 2;
  };
  const anglesOf = (/** @type {number} */ i) =>
    leafAngles(progressOf(i), all[i].board ? 0 : preset.softness);

  const group = new THREE.Group();
  const sheet = createSheet(width, height, preset.paper);
  const shades = [1, -1].map((side) =>
    createShade(width, height, side * (preset.paperThickness / 2 + 3 * GAP)),
  );
  const boardWidth = width + preset.overhang;
  const boards = [0, 1].map(() => {
    const geometry = new THREE.BoxGeometry(
      boardWidth,
      height + 2 * preset.overhang,
      preset.boardThickness,
    ).translate(boardWidth / 2, 0, 0);
    return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: preset.board }));
  });
  const side = new THREE.MeshBasicMaterial({
    color: new THREE.Color(preset.paper).multiplyScalar(0.7),
  });
  const top = new THREE.MeshBasicMaterial({ color: preset.paper });
  const blocks = [1, -1].map((to) => {
    const geometry = new THREE.BoxGeometry(width - INSET, height, 1).translate(
      (to * (width + INSET)) / 2,
      0,
      0.5,
    );
    return new THREE.Mesh(geometry, [side, side, side, side, top, top]);
  });
  const spine = new THREE.Mesh(
    new THREE.BoxGeometry(preset.boardThickness, height + 2 * preset.overhang, 1),
    new THREE.MeshBasicMaterial({ color: preset.board }),
  );

  /** @type {Set<{ leaf: number, side: "front" | "back", group: THREE.Object3D }>} */
  const faces = new Set();

  const goTo = (/** @type {number} */ to) => {
    const goal = Math.min(all.length, Math.max(0, Math.round(to)));
    if (goal !== turned) {
      direction.set(goal > turned ? 1 : -1);
      const count = Math.abs(goal - turned);
      run = {
        from: turned,
        to: goal,
        start: performance.now(),
        time: 1000 * preset.turnTime * Math.min(3, Math.max(0.35, count ** 0.5)),
      };
    }
    goalNow = goal;
    settled.set(goal);
    if (opening.get() !== goal) {
      opening.set(goal);
    }
  };

  const plane = new THREE.Plane();
  const ray = new THREE.Ray();
  const met = new THREE.Vector3();
  const into = new THREE.Matrix4();
  const heldAt = (/** @type {THREE.Object3D} */ controller) => {
    into.copy(group.matrixWorld).invert();
    ray.origin.setFromMatrixPosition(controller.matrixWorld);
    ray.direction.set(0, 0, -1).transformDirection(controller.matrixWorld);
    ray.applyMatrix4(into);
    plane.setComponents(0, 0, 1, -0.25 * width);
    return ray.intersectPlane(plane, met) ? progressAt(met.x, width) : null;
  };

  const place = () => {
    let from = 0;
    for (let i = 0; i < all.length - 1 && progressOf(i) === 1; i += 1) from = i + 1;
    const turning = turned % 1 !== 0 ? Math.floor(turned) : -1;
    const last = all.length - 1;
    for (const [board, i] of /** @type {const} */ ([
      [boards[0], 0],
      [boards[1], last],
    ])) {
      board.position.z = heightOf(i);
      board.rotation.y = -anglesOf(i).spine;
    }
    const paper = preset.paperThickness;
    const left = Math.max(0, Math.min(last - 1, Math.floor(turned) - 1));
    const right = Math.max(0, last - Math.max(1, Math.ceil(turned)));
    blocks[0].visible = right > 0;
    blocks[0].scale.z = Math.max(right * paper, 1e-6);
    blocks[0].position.z = preset.boardThickness;
    blocks[1].visible = left > 0;
    blocks[1].scale.z = Math.max(left * paper, 1e-6);
    blocks[1].position.z = preset.boardThickness;
    const low = Math.min(boards[0].position.z, boards[1].position.z);
    const high = Math.max(boards[0].position.z, boards[1].position.z);
    spine.position.z = (low + high) / 2;
    spine.scale.z = high - low + preset.boardThickness;
    sheet.mesh.visible = turning > 0 && turning < last;
    if (sheet.mesh.visible) {
      sheet.mesh.position.z = heightOf(turning);
      sheet.pose(anglesOf(turning));
    }
    for (const { mesh, pose } of shades) {
      mesh.visible = sheet.mesh.visible;
      if (mesh.visible) {
        mesh.position.z = heightOf(turning);
        pose(anglesOf(turning));
      }
    }
    for (const face of faces) {
      const { leaf, side } = face;
      if (leaf >= all.length) {
        face.group.visible = false;
        continue;
      }
      face.group.visible =
        side === "front"
          ? progressOf(leaf) < 1 && (leaf === 0 || progressOf(leaf - 1) > 0)
          : progressOf(leaf) > 0 && (leaf === last || progressOf(leaf + 1) < 1);
      face.group.position.z = heightOf(leaf);
    }
  };

  const tick = () => {
    if (hold) {
      const p = heldAt(hold.controller);
      if (p !== null) {
        hold.moved ||= Math.abs(p - hold.from) > 0.06;
        if (hold.moved) {
          const goal = hold.leaf + Math.min(0.999, Math.max(0.001, p));
          turned += (goal - turned) * 0.35;
        }
      }
    } else if (run) {
      const u = Math.min(1, (performance.now() - run.start) / run.time);
      turned = u === 1 ? run.to : run.from + (run.to - run.from) * ease(u);
      if (u === 1) {
        run = null;
      }
    }
    place();
  };

  /** @param {1 | -1} way */
  const edge = (way) => {
    /** @type {THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial, XREventMap>} */
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(width * EDGE_SHARE, height),
      new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide }),
    );
    mesh.name = way > 0 ? "book-next" : "book-previous";
    mesh.position.x = way * width * (1 - EDGE_SHARE / 2);
    return $(mesh, [
      makeInteractive(),
      effects(() => {
        const start = (/** @type {any} */ event) => {
          stopPropagation(event);
          const leaf = way > 0 ? Math.floor(turned) : Math.ceil(turned) - 1;
          if (run || leaf < 0 || leaf >= all.length) {
            return;
          }
          hold = {
            controller: event.controller,
            leaf,
            since: performance.now(),
            from: heldAt(event.controller) ?? 0,
            moved: false,
          };
          direction.set(way);
        };
        const end = (/** @type {any} */ event) => {
          stopPropagation(event);
          if (!hold || hold.controller !== event.controller) {
            return;
          }
          const { leaf, since, moved } = hold;
          hold = null;
          if (moved) {
            goTo(progressOf(leaf) > 0.5 ? leaf + 1 : leaf);
          } else if (performance.now() - since < TAP_MS || !moved) {
            goTo(way > 0 ? leaf + 1 : leaf);
          }
        };
        mesh.addEventListener("selectstart", start);
        mesh.addEventListener("selectend", end);
        onCleanup(() => {
          mesh.removeEventListener("selectstart", start);
          mesh.removeEventListener("selectend", end);
        });
      }),
      effects((o) => {
        useFrame(ctx, () => {
          o.position.z =
            heightOf(
              Math.min(
                all.length - 1,
                Math.max(0, way > 0 ? Math.ceil(turned) : Math.floor(turned) - 1),
              ),
            ) + 0.004;
        });
      }),
    ]);
  };

  const wanted = observable(() => {
    const { pages, count } = markup.get();
    return wantedFaces(leavesOf(count, sides), settled.get(), direction.get()).flatMap((face) => {
      const element = pages.get(face.page);
      return element ? [/** @type {const} */ ([element, face])] : [];
    });
  });

  return $(group, [
    ...placement,
    effects(() => {
      const observer = new MutationObserver(() => {
        const next = readPages(source);
        all = leavesOf(next.count, sides);
        markup.set(next);
      });
      observer.observe(source, {
        childList: true,
        subtree: false,
        attributes: true,
        attributeFilter: ["data-book-pages"],
      });
      const follow = (/** @type {Event} */ event) => {
        const link = event.target instanceof Element && event.target.closest('a[href^="#"]');
        const id = link && link.getAttribute("href")?.slice(1);
        if (!id) {
          return;
        }
        for (const [key, element] of markup.get().pages) {
          if (element.id === id || element.querySelector(`#${CSS.escape(id)}`)) {
            event.preventDefault();
            const leaf = all.findIndex(({ front, back }) => front === key || back === key);
            goTo(all[leaf].front === key ? leaf : leaf + 1);
          }
        }
      };
      source.addEventListener("click", follow);
      onCleanup(() => {
        observer.disconnect();
        source.removeEventListener("click", follow);
      });
    }),
    effects(() => {
      const { count, pages } = markup.get();
      for (const face of wantedFaces(leavesOf(count, sides), settled.get(), direction.get())) {
        if (typeof face.page === "number" && !pages.has(face.page)) {
          source.dispatchEvent(new CustomEvent("bookpageneeded", { detail: { page: face.page } }));
        }
      }
    }),
    effects(() => {
      const to = opening.get();
      if (to !== goalNow) {
        goTo(to);
      }
    }),
    effects(() => {
      useFrame(ctx, tick);
    }),
    children(
      $(sheet.mesh),
      ...shades.map(({ mesh }) => $(mesh)),
      $(spine),
      ...boards.map((board) => $(board)),
      ...blocks.map((block) => $(block)),
      edge(1),
      edge(-1),
      keyedList(/** @type {any} */ (wanted), (face, element) =>
        dom(
          ctx,
          element,
          [
            effects((o) => {
              const entry = { leaf: face.leaf, side: face.side, group: o };
              o.position.x = ((face.side === "front" ? 1 : -1) * width) / 2;
              o.scale.setScalar(unit / PANEL_SCALE);
              faces.add(entry);
              place();
              onCleanup(() => faces.delete(entry));
            }),
          ],
          {
            loadingFrame: false,
            curve: {
              shape: "leaf",
              hinge: face.side === "front" ? "left" : "right",
              angle: () => {
                if (face.leaf >= all.length) return 0;
                const { spine } = anglesOf(face.leaf);
                return face.side === "front" ? spine : Math.PI - spine;
              },
              edgeAngle: () => {
                if (face.leaf >= all.length) return 0;
                const { edge: at } = anglesOf(face.leaf);
                return face.side === "front" ? at : Math.PI - at;
              },
              lift: (thickness(face.leaf) / 2 + GAP) / unit,
            },
          },
        ),
      ),
    ),
  ]);
}
