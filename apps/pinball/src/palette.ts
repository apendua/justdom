/**
 * Every colour in the app, the table and the panels alike, so the two cannot
 * drift apart. The cabinet is dark wood and black, and the rubber and the
 * lamps are the two reds of a machine: the dull red of the flippers' rubber
 * and the lit red of a bumper cap. The slingshots are white plastic that
 * lights with the caps' lamp colour, and the rails bright steel. The panels
 * are the backglass's own black with the score in the lamp's colour. The
 * playfield is the style's: `comet` holds the colours its art is printed in
 * and its lamps light in.
 */
const lampLit = "#ffd27a";
const bumperCap = "#ff6a3d";
const pointer = "#4bd3ff";

export const palette = {
  /** The dark room a VR session is set against, and the flat page. */
  backdrop: "#0c0a12",

  cabinet: "#1a1420",
  wall: "#3a2d4a",
  rubber: "#b8323a",
  flipper: "#d93a44",
  bumperSkirt: "#2a2234",
  bumperCap,
  /** A lit lamp: a bumper's cap and a slingshot, as a hit lights them. */
  lampLit,
  post: "#d93a44",
  slingshot: "#e8e2ee",
  rail: "#c4c8d0",
  ball: "#f0f2f5",
  pointer,

  panel: "#141020",
  panelEdge: "#3c3454",
  panelText: "#f2eef8",
  panelLabel: "#9f94b8",
  well: "#1e1830",
  wellEdge: "#2c2440",
  score: "#ffb347",
  button: "#2a2240",
  buttonEdge: "#4a3e66",
  buttonHover: "#3a3058",
  buttonText: "#f2eef8",
  buttonHeld: "#ff6a3d",
  primary: "#ff6a3d",
  primaryEdge: "#ff9a6d",
  primaryHover: "#ff8a5d",
  primaryText: "#1a0c08",

  /**
   * The comet style: a night-blue playfield, lighter towards the far end,
   * with its rings, stars and comet printed on it, and lamps in four
   * colours, each printed dark and lit by the frame.
   */
  comet: {
    fieldNear: "#0d1030",
    fieldMid: "#151a46",
    fieldFar: "#1e2560",
    /** Where the ball cannot reach, and the apron under the drain. */
    shade: "#0a0812",
    ring: "#3a4596",
    cluster: "#3b3f9c",
    star: "#c9d2ff",
    tail: "#9fe6ff",
    laneStrip: "#232a6a",
    wordmark: lampLit,
    note: "#a99fc2",
    drainLine: bumperCap,
    /** A letter printed on its unlit lamp. */
    glyph: "#8a7350",
    lit: { amber: lampLit, coral: bumperCap, cyan: pointer, white: "#f4f2ff" },
    unlit: { amber: "#4a3a22", coral: "#4a2420", cyan: "#173a4c", white: "#3a3a52" },
  },
};
