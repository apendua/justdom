import * as THREE from "three";
import { children, dom, getScene, render } from "justdom-three";
import { svgElements } from "justdom-three/svg";
import { effectsOnly, useEffects } from "justdom-signal";
import { createPanelHandles } from "../../../packages/three/src/elements/panelHandles.js";
import {
  InteractionContext,
  InteractionManager,
} from "../../../packages/three/src/interactions.js";
import { RendererContext } from "../../../packages/three/src/scene.js";
import { placeAndScale } from "../../../packages/three/src/elements/place.js";
import { createLoadingFrame } from "../../../packages/three/src/elements/portal/loadingFrame.js";
import { createUpdateIndicator } from "../../../packages/three/src/elements/portal/updateIndicator.js";
import {
  Curve,
  curveAbove,
  CURVE_VERTEX_GLSL,
} from "../../../packages/three/src/elements/curve.js";
import { createGhost } from "../../../packages/three/src/elements/input/dragAndDrop.js";
import { takeSnapshot } from "../../../packages/three/src/elements/input/ghostSnapshot.js";

/**
 * @import {LeafOptions} from 'justdom-three';
 * @import {PortalOptions} from '../../../packages/three/src/elements/portal/portal.js';
 */

// Served to the page by the tests' dev server.

/** The photograph's sides. */
const WIDTH = 1000;
const HEIGHT = 500;

/** The panel's sides, in its own px, a centimetre each. */
const PANEL = { width: 400, height: 200 };

/** The curve's radius in metres: a quarter turn across the panel. */
const RADIUS = PANEL.width / 100 / (Math.PI / 2);

/**
 * How far a leaf has turned, as a test can send it to the page.
 *
 * @typedef {{ hinge: "left" | "right", angle: number, edgeAngle: number, lift?: number }} Turn
 */

/**
 * @param {Turn} turn
 * @returns {LeafOptions}
 */
const leafOf = ({ hinge, angle, edgeAngle, lift }) => ({
  shape: "leaf",
  hinge,
  angle: () => angle,
  edgeAngle: () => edgeAngle,
  lift,
});

/**
 * The shader's bend and `Curve.bend`, on the same points, and how far each
 * says the panel has turned there.
 *
 * @param {number} width The panel's, in px.
 * @param {number | Turn} shape The radius asked for, in px, or a leaf's turn.
 * @param {number[]} points Three numbers a point.
 * @returns {{ shader: number[], script: number[], shaderTurns: number[], scriptTurns: number[] }}
 *   Three numbers a point, and the sine and cosine of each turn.
 */
export function bendBoth(width, shape, points) {
  const curve = new Curve(new THREE.Object3D(), typeof shape === "number" ? shape : leafOf(shape));
  curve.resize(width);
  curve.follow();
  const gl = /** @type {WebGL2RenderingContext} */ (
    document.createElement("canvas").getContext("webgl2")
  );
  const program = gl.createProgram();
  for (const [type, source] of /** @type {const} */ ([
    [
      gl.VERTEX_SHADER,
      `#version 300 es
      #define varying out
      uniform mat4 viewMatrix;
      uniform vec3 cameraPosition;
      in vec3 at;
      out vec3 bent;
      out vec2 turn;
      ${CURVE_VERTEX_GLSL}
      void main() {
        bent = curveBend(vec4(at, 1.0)).xyz;
        turn = curveTurn(at.x) * vec2(0.0, 1.0);
        gl_Position = vec4(0.0);
      }`,
    ],
    [gl.FRAGMENT_SHADER, "#version 300 es\nvoid main() {}"],
  ])) {
    const shader = /** @type {WebGLShader} */ (gl.createShader(type));
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader) ?? "no log");
    }
    gl.attachShader(program, shader);
  }
  gl.transformFeedbackVaryings(program, ["bent", "turn"], gl.INTERLEAVED_ATTRIBS);
  gl.linkProgram(program);
  gl.useProgram(program);
  const { x, y } = curve.uniforms.uCurve.value;
  gl.uniform2f(gl.getUniformLocation(program, "uCurve"), x, y);
  const leaf = curve.uniforms.uLeaf.value.toArray();
  gl.uniform4fv(gl.getUniformLocation(program, "uLeaf"), leaf);
  const at = gl.getAttribLocation(program, "at");
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(at);
  gl.vertexAttribPointer(at, 3, gl.FLOAT, false, 0, 0);
  gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, gl.createBuffer());
  const count = points.length / 3;
  gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, count * 5 * 4, gl.STREAM_READ);
  gl.enable(gl.RASTERIZER_DISCARD);
  gl.beginTransformFeedback(gl.POINTS);
  gl.drawArrays(gl.POINTS, 0, count);
  gl.endTransformFeedback();
  const drawn = new Float32Array(count * 5);
  gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, drawn);

  /** @type {number[]} */
  const shader = [];
  /** @type {number[]} */
  const shaderTurns = [];
  /** @type {number[]} */
  const script = [];
  /** @type {number[]} */
  const scriptTurns = [];
  const point = new THREE.Vector3();
  for (let i = 0; i < points.length; i += 3) {
    const from = (i / 3) * 5;
    shader.push(...drawn.subarray(from, from + 3));
    shaderTurns.push(...drawn.subarray(from + 3, from + 5));
    const turn = curve.angleAt(points[i]);
    script.push(...curve.bend(point.fromArray(points, i)).toArray());
    scriptTurns.push(Math.sin(turn), Math.cos(turn));
  }
  return { shader, script, shaderTurns, scriptTurns };
}

/**
 * What the panel shows: each piece in a colour of its own, 6 px high, so
 * that a piece drawn straight where the panel is bent is off its place. The
 * points are where it is on the flat panel, in px, its ends among them.
 *
 * @type {{ name: string, color: number[], points: number[][], html: (color: string) => string }[]}
 */
const PIECES = [
  {
    name: "a box across the panel",
    color: [255, 0, 0],
    points: [
      [3, 13, 0],
      [200, 13, 0],
      [397, 13, 0],
    ],
    html: (color) => piece(0, 10, 400, `background:${color}`),
  },
  {
    name: "a box a transform turned on its side",
    color: [0, 255, 0],
    points: [
      [20, 33, 0],
      [130, 33, 0],
      [240, 33, 0],
    ],
    html: (color) =>
      `<div style="position:absolute;left:127px;top:-87px;width:6px;height:240px;` +
      `transform:rotate(90deg);background:${color}"></div>`,
  },
  {
    // Below the rest, where nothing is drawn over it.
    name: "a box raised towards the viewer",
    color: [0, 0, 255],
    points: [
      [303, 163, -60],
      [350, 163, -60],
      [397, 163, -60],
    ],
    html: (color) => piece(300, 160, 100, `background:${color};transform:translateZ(60px)`),
  },
  {
    name: "a picture",
    color: [255, 255, 0],
    points: [
      [3, 73, 0],
      [200, 73, 0],
      [397, 73, 0],
    ],
    html: (color) => `<img src="${picture(color)}" style="${at(0, 70, 400)}">`,
  },
  {
    name: "a lit box",
    color: [255, 0, 255],
    points: [
      [3, 93, 0],
      [200, 93, 0],
      [397, 93, 0],
    ],
    html: (color) => `<div data-xr-lit style="${at(0, 90, 400)};background:${color}"></div>`,
  },
  {
    name: "a lit box a transform turned on its side",
    color: [0, 128, 255],
    points: [
      [20, 53, 0],
      [130, 53, 0],
      [240, 53, 0],
    ],
    html: (color) =>
      `<div data-xr-lit style="position:absolute;left:127px;top:-67px;width:6px;height:240px;` +
      `transform:rotate(90deg);background:${color}"></div>`,
  },
  {
    name: "a picture in an SVG, turned on its side",
    color: [0, 255, 255],
    points: [
      [3, 113, 0],
      [200, 113, 0],
      [397, 113, 0],
    ],
    html: (color) =>
      `<svg style="position:absolute;left:0;top:105px" width="400" height="16">` +
      `<image href="${picture(color)}" width="6" height="400" preserveAspectRatio="none"` +
      ` transform="translate(0 11) rotate(-90)"/></svg>`,
  },
  {
    name: "a shape in an SVG, at the panel's edge",
    color: [128, 0, 255],
    points: [
      [391, 25, 0],
      [398, 25, 0],
    ],
    html: (color) =>
      `<svg style="position:absolute;left:0;top:20px" width="400" height="10">` +
      `<rect x="388" y="1" width="12" height="8" fill="${color}"/></svg>`,
  },
  {
    name: "a shape in an SVG, as wide as the panel",
    color: [0, 128, 128],
    points: [
      [3, 180, 0],
      [100, 180, 0],
      [200, 180, 0],
      [397, 180, 0],
    ],
    html: (color) =>
      `<svg style="position:absolute;left:0;top:175px" width="400" height="10">` +
      `<rect y="2" width="400" height="6" fill="${color}"/></svg>`,
  },
  {
    name: "a stroke in an SVG, turned on its side",
    color: [128, 128, 0],
    points: [
      [3, 192, 0],
      [100, 192, 0],
      [200, 192, 0],
      [397, 192, 0],
    ],
    html: (color) =>
      `<svg style="position:absolute;left:0;top:185px" width="400" height="14">` +
      `<g transform="translate(0 7) rotate(-90)"><path d="M0 0V400" stroke="${color}"` +
      ` stroke-width="6"/></g></svg>`,
  },
  {
    name: "a run of text",
    color: [128, 255, 0],
    points: [
      [10, 135, 0],
      [200, 135, 0],
      [390, 135, 0],
    ],
    html: (color) => blocks(127, `color:${color}`),
  },
  {
    // Its shadow is baked into its raster, which keeps it out of the batch.
    name: "a run of text that draws itself",
    color: [255, 128, 0],
    points: [
      [10, 149, 0],
      [200, 149, 0],
      [390, 149, 0],
    ],
    html: (color) => blocks(141, `color:${color};text-shadow:0 0 1px ${color}`),
  },
];

/**
 * @param {number} left
 * @param {number} top
 * @param {number} width
 */
function at(left, top, width) {
  return `position:absolute;left:${left}px;top:${top}px;width:${width}px;height:6px`;
}

/**
 * @param {number} left
 * @param {number} top
 * @param {number} width
 * @param {string} style
 */
function piece(left, top, width, style) {
  return `<div style="${at(left, top, width)};${style}"></div>`;
}

/**
 * A line of a font's full blocks, which fill it from end to end.
 *
 * @param {number} top
 * @param {string} style
 */
function blocks(top, style) {
  return (
    `<div style="position:absolute;left:0;top:${top}px;width:400px;height:16px;overflow:hidden;` +
    `font:8px/16px monospace;white-space:nowrap;${style}">${"\u2588".repeat(120)}</div>`
  );
}

/**
 * A picture of one colour.
 *
 * @param {string} color
 * @returns {string}
 */
function picture(color) {
  const canvas = document.createElement("canvas");
  canvas.width = 8;
  canvas.height = 8;
  const context = /** @type {CanvasRenderingContext2D} */ (canvas.getContext("2d"));
  context.fillStyle = color;
  context.fillRect(0, 0, 8, 8);
  return canvas.toDataURL();
}

/**
 * Mount the pieces as a panel, bent, flat or as a leaf, and wait until it has
 * them.
 *
 * @param {boolean | Turn} curved
 * @param {string} [ownBox] The style of the panel's root, for a panel that
 *   draws its box too.
 */
export async function mountPieces(curved, ownBox) {
  const page = document.createElement("div");
  page.style.cssText = `position:absolute;left:0;top:0;width:${PANEL.width}px;height:${PANEL.height}px;${ownBox ?? ""}`;
  page.innerHTML = PIECES.map(({ color, html }) => html(`rgb(${color})`)).join("");
  document.body.append(page);
  await Promise.all([...page.querySelectorAll("img")].map((img) => img.decode()));

  const panel = new THREE.Group();
  /** @type {THREE.Scene | null} */
  let scene = null;
  const App = effectsOnly((/** @type {WeakKey} */ ctx) => {
    scene = getScene(ctx);
    // As bright as a colour is: the lit box's light is a share of pi.
    scene.add(new THREE.AmbientLight(0xffffff, Math.PI), panel);
    /** @type {PortalOptions["curve"]} */
    const curve =
      typeof curved === "object"
        ? leafOf(curved)
        : curved
          ? { shape: "cylinder", radius: RADIUS }
          : undefined;
    const options = {
      loadingFrame: /** @type {const} */ (false),
      plugins: [svgElements()],
      curve,
      ownBox: ownBox !== undefined,
    };
    useEffects(panel, [children(dom(ctx, page, [], options))]);
  });
  /** @type {THREE.WebGLRenderer} */
  const renderer = await new Promise((resolve) => {
    render(App).subscribe(resolve);
  });
  while (page.matches("[data-xr-loading], [data-xr-busy]") || panel.children.length === 0) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
  // The pictures reach the panel as they load, which marks nothing.
  await new Promise((resolve) => setTimeout(resolve, 500));

  const bend = new Curve(
    new THREE.Object3D(),
    typeof curved === "object" ? leafOf(curved) : RADIUS * 100,
  );
  bend.resize(PANEL.width);
  bend.follow();

  /**
   * @param {number[]} point On the flat panel.
   * @returns {THREE.Vector3} Where in the room it is drawn.
   */
  const placed = (point) => {
    const at = new THREE.Vector3().fromArray(point);
    if (curved) {
      bend.bend(at);
    }
    return new THREE.Vector3(
      (at.x - PANEL.width / 2) / 100,
      (PANEL.height / 2 - at.y) / 100,
      -at.z / 100,
    ).add(panel.position);
  };

  return {
    renderer,
    /** @type {THREE.Scene} */
    scene: /** @type {THREE.Scene} */ (/** @type {unknown} */ (scene)),
    panel,
    placed,

    /**
     * @param {number[]} from
     * @param {THREE.Vector3} [at] What it looks at, the panel's place unless
     *   given.
     */
    photograph: (from, at = panel.position) =>
      photograph(renderer, /** @type {THREE.Scene} */ (scene), from, at),
  };
}

/**
 * Photograph a scene from a point of the room. From above the panel, a piece
 * that is off the curve is off its place; from level with it, it would hide
 * behind the ones that are not.
 *
 * @param {THREE.WebGLRenderer} renderer
 * @param {THREE.Scene} scene
 * @param {number[]} from
 * @param {THREE.Vector3} [at] What it looks at.
 * @returns {(point: THREE.Vector3) => number[]} The colour drawn where the
 *   camera sees a point of the room, 0 to 255 a channel.
 */
function photograph(renderer, scene, from, at = new THREE.Vector3()) {
  const target = new THREE.WebGLRenderTarget(WIDTH, HEIGHT);
  const camera = new THREE.PerspectiveCamera(80, WIDTH / HEIGHT, 0.05, 20);
  camera.position.fromArray(from);
  camera.lookAt(at);
  camera.updateMatrixWorld();
  const pixels = new Uint8Array(WIDTH * HEIGHT * 4);
  renderer.setRenderTarget(target);
  renderer.setClearColor(0x000000, 1);
  renderer.clear();
  renderer.render(scene, camera);
  renderer.readRenderTargetPixels(target, 0, 0, WIDTH, HEIGHT, pixels);
  renderer.setRenderTarget(null);
  target.dispose();
  return (point) => {
    const seen = point.clone().project(camera);
    const x = Math.floor(((seen.x + 1) / 2) * WIDTH);
    const y = Math.floor(((seen.y + 1) / 2) * HEIGHT);
    return [...pixels.subarray((y * WIDTH + x) * 4, (y * WIDTH + x) * 4 + 3)];
  };
}

/** Where the photographs are taken from: above the axis, and behind. */
const ABOVE = [0, 1.6, 2.2];
const BEHIND = [0, 1.6, -3];

/** @param {number[]} color A target is not encoded, so half is not 128. */
const drawnAs = (color) => color.map((channel) => (channel === 128 ? 55 : channel));

/**
 * @param {number[]} drawn
 * @param {number[]} color
 */
const isNear = (drawn, color) =>
  drawnAs(color).every((channel, i) => Math.abs(channel - (drawn[i] ?? 0)) < 40);

/**
 * Which points of the pieces are not the colour they should be.
 *
 * @param {(point: number[]) => number[]} colorAt By the point on the flat
 *   panel.
 * @returns {string[]}
 */
const pointsOff = (colorAt) =>
  PIECES.flatMap(({ name, color, points }) =>
    points
      .filter((point) => !isNear(colorAt(point), color))
      .map((point) => `${name} at ${point}: ${colorAt(point)}`),
  );

/**
 * Which points of which pieces are not drawn where the panel puts them.
 *
 * @param {boolean | Turn} curved
 * @param {number[]} [moved] How far the panel is moved after its first draw.
 * @returns {Promise<string[]>}
 */
export async function misplaced(curved, moved) {
  const { panel, photograph, placed } = await mountPieces(curved);
  if (moved) {
    photograph(ABOVE);
    panel.position.fromArray(moved);
  }
  const colorAt = photograph(ABOVE);
  return pointsOff((point) => colorAt(placed(point)));
}

/** Points of the panel that no piece covers, and the corners among them. */
const BARE = [
  [3, 84, 0],
  [130, 84, 0],
  [270, 84, 0],
  [397, 84, 0],
  [330, 45, 0],
];
const CORNERS = [
  [2, 2, 0],
  [398, 2, 0],
];

/**
 * Which points are off on a panel that draws its root's own box: pieces that
 * are not drawn over it, bare points that do not show its colour, and
 * corners it does not round.
 *
 * @param {boolean | Turn} curved
 * @param {string} background The box's, all of one colour.
 * @param {number[]} color
 * @returns {Promise<string[]>}
 */
export async function ownBoxMisplaced(curved, background, color) {
  const { photograph, placed } = await mountPieces(
    curved,
    `background:${background};border-radius:12px`,
  );
  const colorAt = photograph(ABOVE);
  const drawn = (/** @type {number[]} */ point) => colorAt(placed(point));
  return [
    ...pointsOff(drawn),
    ...BARE.filter((point) => !isNear(drawn(point), color)).map(
      (point) => `the box at ${point}: ${drawn(point)}`,
    ),
    ...CORNERS.filter((point) => !isNear(drawn(point), [0, 0, 0])).map(
      (point) => `a corner at ${point}: ${drawn(point)}`,
    ),
  ];
}

/**
 * Which pieces show from two metres in front of the panel's middle, wherever
 * it has turned to, and from two metres behind it.
 *
 * @param {Turn} turn
 * @returns {Promise<{ front: string[], back: string[] }>}
 */
export async function seenOnLeaf(turn) {
  const { photograph, placed } = await mountPieces(turn);
  const middle = placed([PANEL.width / 2, PANEL.height / 2, 0]);
  const [front, back] = [-200, 200].map((z) => {
    const from = placed([PANEL.width / 2, PANEL.height / 2 - 160, z]);
    const colorAt = photograph(from.toArray(), middle);
    return PIECES.filter(({ points }) =>
      points.some((point) => colorAt(placed(point)).some((channel) => channel > 0)),
    ).map(({ name }) => name);
  });
  return { front, back };
}

/**
 * Which pieces show from behind the panel.
 *
 * @param {boolean} curved
 * @returns {Promise<string[]>}
 */
export async function seenFromBehind(curved) {
  const { photograph, placed } = await mountPieces(curved);
  const colorAt = photograph(BEHIND);
  return PIECES.filter(({ points }) =>
    points.some((point) => colorAt(placed(point)).some((channel) => channel > 0)),
  ).map(({ name }) => name);
}

/**
 * Whether a bead shows through the panel near its left edge. The bead is
 * behind the bent edge and in front of where the flat one would be, and is
 * drawn after the panel.
 *
 * @param {boolean} curved
 * @returns {Promise<boolean>}
 */
export async function showsThrough(curved) {
  const { scene, photograph } = await mountPieces(curved);
  const bead = new THREE.Mesh(
    new THREE.SphereGeometry(0.05),
    new THREE.MeshBasicMaterial({ color: "white", transparent: true }),
  );
  bead.renderOrder = 1e8;
  const bend = new Curve(new THREE.Object3D(), RADIUS * 100);
  bend.resize(PANEL.width);
  // 20 px behind the surface, at a height nothing is drawn at.
  const at = bend.bend(new THREE.Vector3(30, 170, 20));
  bead.position.set((at.x - PANEL.width / 2) / 100, (PANEL.height / 2 - at.y) / 100, -at.z / 100);
  scene.add(bead);
  return photograph(ABOVE)(bead.position).every((channel) => channel > 200);
}

/**
 * What a drag's ghost shows of a curved panel, and where it is drawn: the
 * whole panel is pictured and carried 20 px down it.
 *
 * @returns {Promise<{ pictured: string[], drawn: string[], after: string[] }>}
 *   The points missing from the picture, those the ghost does not draw where
 *   the panel bends them, and those of the panel gone once it was pictured.
 */
export async function ghostMisplaced() {
  const { renderer, scene, panel, placed, photograph } = await mountPieces(true);
  /** @type {THREE.Object3D | undefined} */
  let container;
  panel.traverse((object) => {
    container ??= curveAbove(object) ? object : undefined;
  });
  const { width, height } = PANEL;
  const target = /** @type {THREE.Object3D} */ (container);
  // Lit from straight ahead for the picture, so that a lit box is as bright
  // as its colour only where it faces that way, as all of a flat one does.
  const ahead = new THREE.DirectionalLight(0xffffff, Math.PI);
  ahead.position.set(0, 0, 1);
  const ambient = /** @type {THREE.Object3D} */ (
    scene.children.find((object) => object instanceof THREE.AmbientLight)
  );
  ambient.visible = false;
  scene.add(ahead);
  const snapshot = /** @type {THREE.WebGLRenderTarget} */ (
    takeSnapshot(renderer, target, target, { x: 0, y: 0, width, height })
  );
  ambient.visible = true;
  ahead.removeFromParent();
  const pixel = new Uint8Array(4);
  const pictured = pointsOff(([x, y]) => {
    const texel = [Math.floor((x / width) * snapshot.width), 0];
    texel[1] = Math.floor((1 - y / height) * snapshot.height);
    renderer.readRenderTargetPixels(snapshot, texel[0], texel[1], 1, 1, pixel);
    return [...pixel.subarray(0, 3)];
  });
  const again = photograph(ABOVE);
  const after = pointsOff((point) => again(placed(point)));

  const ghost = createGhost(document.body, width, height, snapshot);
  ghost.bend(curveAbove(target));
  target.add(ghost.mesh);
  placeAndScale(ghost.mesh, 0, 20, -2, width, height, 1);
  // Alone, and at its own strength.
  for (const object of target.children) {
    object.visible = object === ghost.mesh;
  }
  const { material } = /** @type {THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>} */ (
    ghost.mesh
  );
  material.color.set("white");
  material.opacity = 1;
  const ghosted = photograph(ABOVE);
  const drawn = pointsOff(([x, y]) => ghosted(placed([x, y + 20, -2])));
  return { pictured, drawn, after };
}

/**
 * The handles' bars of a curved panel, in white, at their middles and near
 * their ends: the points that are not white where the panel's edges are.
 *
 * @returns {string[]}
 */
export function barsMisplaced() {
  const { width, height } = PANEL;
  const renderer = new THREE.WebGLRenderer();
  const curve = new Curve(new THREE.Object3D(), RADIUS * 100);
  curve.resize(width);
  const ctx = RendererContext.set(InteractionContext.set({}, new InteractionManager()), renderer);
  const handles = createPanelHandles(ctx, {}, "world", curve);
  handles.layout(width, height, 0.01);
  handles.setShown(true);
  const scene = new THREE.Scene();
  scene.add(handles.frame);
  for (const side of ["top", "bottom", "left", "right"]) {
    const bar = /** @type {THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>} */ (
      handles.frame.getObjectByName(`panel-handle-${side}-bar`)
    );
    bar.visible = true;
    bar.material.opacity = 1;
  }
  const colorAt = photograph(renderer, scene, ABOVE);
  // The bars run along the middles of strips 14 px wide, 0.4 of a side. The
  // side ones go on straight from the edge, 7 px of it, where the curve is
  // 0.1 px off that.
  return [
    [125, -7],
    [200, -7],
    [275, -7],
    [125, 207],
    [200, 207],
    [275, 207],
    [-7, 65],
    [-7, 135],
    [407, 65],
    [407, 135],
  ].flatMap(([x, y]) => {
    const at = curve.bend(new THREE.Vector3(x, y, 0));
    const color = colorAt(
      new THREE.Vector3((at.x - width / 2) / 100, (height / 2 - at.y) / 100, -at.z / 100),
    );
    return color.every((channel) => channel > 150) ? [] : [`${x}, ${y}: ${color}`];
  });
}

/**
 * The loading frame and the update indicator of a curved panel, each drawn
 * alone with a red border: the points of the top edge that are not red.
 *
 * @returns {string[]}
 */
export function framesMisplaced() {
  const { width, height } = PANEL;
  const renderer = new THREE.WebGLRenderer();
  const container = new THREE.Group();
  container.rotation.x = Math.PI;
  container.scale.setScalar(0.01);
  container.position.set(-width / 200, height / 200, 0);
  const curve = new Curve(container, RADIUS * 100);
  curve.resize(width);
  const source = () => ({ style: null, marked: true, width });

  const frame = createLoadingFrame({ color: "red", borderWidth: 6, radius: 0 }, curve);
  frame.layout(0, 0, width, height);
  frame.show(0, source());
  const options = /** @type {const} */ ({ look: "border", color: "red", width: 6, radius: 0 });
  const indicator = createUpdateIndicator({ ...options, delay: 0 }, source, curve);
  indicator.layout(width, height, new THREE.Matrix4());
  indicator.begin(0, 0, 1);
  indicator.tick(500);
  indicator.tick(1000);

  const scene = new THREE.Scene();
  scene.add(container);
  return [frame.object, indicator.object].flatMap((object) => {
    container.clear();
    container.add(object);
    const colorAt = photograph(renderer, scene, ABOVE);
    return [10, 100, 200, 300, 390].flatMap((x) => {
      const at = curve.bend(new THREE.Vector3(x, 3, 0));
      const [red = 0] = colorAt(container.localToWorld(at));
      return red > 30 ? [] : [`${object.name} at ${x}: ${red}`];
    });
  });
}
