/**
 * The colours every table shares: the panels', the ball's, the coins', the
 * drones' and the pointer's.
 * What a table's playfield and parts are coloured in is its theme's
 * (`style/themes.ts`).
 *
 * The panels are night blue, with lamps for their lights: amber for what is
 * lit, and a lit red for the one button to press. They keep these colours in
 * every theme, so that what they say reads the same over any table.
 */
export const palette = {
  ball: "#f0f2f5",
  coin: "#ffc53d",
  /** Dark in the middle and light round the rotors, to show on any theme. */
  drone: "#262a38",
  droneGuard: "#f0f2f8",
  droneRotor: "#7d8bb0",
  droneEye: "#ff2d3f",
  droneSpark: "#ff8a2b",
  pointer: "#4bd3ff",

  panel: "#0f1233",
  panelEdge: "#3a4596",
  panelText: "#f4f2ff",
  panelLabel: "#a3abdb",
  well: "#171b4a",
  wellEdge: "#2a3170",
  score: "#ffd27a",
  /** A lamp that is out, and a slider's groove. */
  unlit: "#3c3a55",
  button: "#232a6a",
  buttonEdge: "#4450b0",
  buttonHover: "#313a8c",
  buttonText: "#f4f2ff",
  primary: "#ff6a3d",
  primaryEdge: "#ff9a6d",
  primaryHover: "#ff8a5d",
  primaryText: "#1a0c08",
};
