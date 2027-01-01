/**
 * What a book looks like and how its leaves move, as plain data. Lengths are
 * in metres, except `page`, which is the CSS px a page is laid out in.
 *
 * @typedef {object} BookPreset
 * @property {{ width: number, height: number }} page The size of a page, in px.
 * @property {number} width How wide a page is in the scene, in metres.
 * @property {number} paperThickness Of one leaf.
 * @property {string} paper The paper's colour.
 * @property {number} boardThickness Of a cover.
 * @property {number} overhang How far a cover reaches past the pages.
 * @property {string} board The covers' colour.
 * @property {number} softness How far the free edge of a turning leaf leads
 *   its spine, from 0, a stiff leaf, to about 1.
 * @property {number} arch How far an open page bends between the spine and its
 *   free edge, in radians, from 0, flat, to about 0.3.
 * @property {number} edgeShare How much of a page's width, along its outer
 *   edge, is the strip that turns it when pressed or pulled, from 0 to 1.
 * @property {number} turnTime How long one leaf takes to turn, in seconds.
 */

/** @type {BookPreset} */
export const hardcover = {
  page: { width: 480, height: 680 },
  width: 0.2,
  paperThickness: 0.0004,
  paper: "#f6f0e2",
  boardThickness: 0.003,
  overhang: 0.004,
  board: "#6b2f2a",
  softness: 0.7,
  arch: 0.16,
  edgeShare: 0.24,
  turnTime: 0.9,
};
