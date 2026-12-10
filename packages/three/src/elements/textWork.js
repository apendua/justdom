import { holdCount } from "../frameTiming.js";
import { sceneService } from "../sceneServices.js";

/**
 * What the prepare pumps of a scene's panels spend getting text ready for
 * the step it is shown at next (`createTextPreparer`), for an instrument to
 * show.
 *
 * The rules:
 *
 * - Nothing is kept unless somebody holds `measure`. The account is made
 *   when a panel's pump first asks for it, and while nobody holds it a pump
 *   checks one flag and adds nothing. A pump reads the clock once more for
 *   a run that hands back a texture, held or not, to split the drawing from
 *   the upload.
 * - The first holder starts the four figures at zero. What a pump added
 *   before the last holder let go, and nobody read, is from a stretch the
 *   new holder did not see, so it is dropped rather than shown as recent.
 * - Work comes in two kinds of piece, drawing a run on its canvas and
 *   uploading a texture or the staged arrays. Drawing is all a worker could
 *   take off the frame; uploading has to stay on the thread that owns the
 *   GL context.
 * - `drawMs` and `uploadMs` are what the pumps spent in all since they were
 *   last set to zero, and `longestDrawMs` and `longestUploadMs` the longest
 *   single piece. A pump stops between pieces when the frame's time is up
 *   and cannot stop inside one, so the longest piece is what a frame can
 *   lose to text, whatever the budget.
 * - The pumps only raise the four. Whoever reads the account sets them back
 *   to zero, so it has one reader: with two, each would miss what the other
 *   cleared.
 * - An upload's time is how long the calls took to return on this thread.
 *   What the GPU process then does with the pixels, the copy and the
 *   mipmaps, is not in it and can land in a later frame, so a small reading
 *   does not say that uploads are cheap.
 *
 * @typedef {object} TextWork
 * @property {boolean} measuring Whether anybody holds `measure`.
 * @property {() => () => void} measure Keep the account until the returned
 *   function is called. Held by more than one caller, it stops with the
 *   last of them.
 * @property {number} drawMs Milliseconds spent drawing runs.
 * @property {number} uploadMs Milliseconds spent uploading.
 * @property {number} longestDrawMs The longest one run took to draw.
 * @property {number} longestUploadMs The longest one upload took.
 */

/** @returns {TextWork} */
const createTextWork = () => {
  /** @type {TextWork} */
  const work = {
    measuring: false,
    measure: holdCount((holders) => {
      if (holders > 0 && !work.measuring) {
        work.drawMs = 0;
        work.uploadMs = 0;
        work.longestDrawMs = 0;
        work.longestUploadMs = 0;
      }
      work.measuring = holders > 0;
    }),
    drawMs: 0,
    uploadMs: 0,
    longestDrawMs: 0,
    longestUploadMs: 0,
  };
  return work;
};

/**
 * The account of the scene `ctx` is under, and null outside a scene, where
 * a panel's pump keeps none.
 *
 * @param {WeakKey} ctx
 * @returns {TextWork | null}
 */
export function textWork(ctx) {
  return sceneService(ctx, createTextWork);
}
