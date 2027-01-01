import { effects, onCleanup, Signal, Stream, withComputation } from "justdom-signal";
import { RendererContext } from "justdom-three";
import { drawBook } from "./drawBook.js";
import { followLinks } from "./links.js";
import { leavesOf, readPages } from "./pages.js";
import { hardcover } from "./presets.js";
import { Turning } from "./turning.js";

/**
 * @import * as THREE from "three";
 * @import { EntityEffect, Source } from "justdom-signal";
 * @import { Component } from "justdom-three";
 * @import { BookPreset } from "./presets.js";
 */

/**
 * @typedef {object} BookOptions
 * @property {BookPreset} [preset] What the book looks like and how its leaves
 *   move. `hardcover` by default.
 * @property {"single" | "double"} [sides] Whether a leaf carries a page on
 *   its front only, or one on each side, which is the default.
 * @property {Signal<number>} [opening] Where the book is open, as the number
 *   of leaves that lie on the left: 0 is the front cover, and the count of
 *   leaves, covers included, is the back cover. Write it to turn the book
 *   there. The book writes it too: it holds the opening that the book is at
 *   or is turning to, and a value that is not an opening is corrected.
 */

/**
 * The detail of `bookturnstart`, sent to the book's element when the book
 * leaves rest, with the opening it leaves, and of `bookturnend`, sent when it
 * comes to rest, with the opening it reaches. Neither bubbles.
 *
 * @typedef {CustomEvent<{ opening: number }>} BookTurnEvent
 */

/**
 * Show an element's children as the pages of a book.
 *
 * A child with `data-book="cover"` or `data-book="back-cover"` is that cover,
 * and the others are the pages, numbered by their place. Each is mirrored
 * where it stands by a panel of its own, so it stays live HTML, and its own
 * background is the page's. The children are read when the book is mounted.
 *
 * While a page is drawn, or kept ready beside the open ones, the book sets
 * its width and height to the preset's, and puts back what it had after. It
 * does not clip: content that is too long is drawn past the page's edge, and
 * in development the console names the page. A page that wants clipping puts
 * its content in one child with the page's size and `overflow: clip`.
 *
 * A hand turns a leaf by the outer edge of a side: a press there turns it, and
 * a pull takes it along until it is let go. The strip that does this is as
 * wide as the preset's `edgeShare` says, 12% of the page in `hardcover`, which
 * is 58px of its 480. It lies over the page, so keep links, buttons and fields
 * clear of it: what is under it cannot be pressed in the scene. A side with no
 * leaf left to turn has no strip.
 *
 * A click on a link to an id in one of the pages, such as `<a href="#nile">`,
 * turns the book to that page, and the browser does not scroll. A link to
 * anything else is left alone, and so is one that its `target` or `download`
 * sends elsewhere, and a click whose default was prevented before it reached
 * `source`.
 *
 * While a leaf turns, the pages take no presses, and a field that has the
 * focus loses it. To put away a keyboard that is up for a field of a page, the
 * book sends the page's element a `click` that does not bubble, which a
 * listener on that element hears.
 *
 * @param {WeakKey} ctx
 * @param {HTMLElement} source The element whose children are the pages. It
 *   has to be in the document, laid out.
 * @param {EntityEffect<THREE.Group>[]} [placement] Effects on the book's
 *   group. Its origin is at the middle of the spine, under the book. The
 *   open pages face up its z axis, the right-hand one along +x.
 * @param {BookOptions} [options]
 * @returns {Source<Component>}
 */
export function book(ctx, source, placement = [], options = {}) {
  const { preset = hardcover, sides = "double", opening = Signal.of(0) } = options;

  // Made anew for each mounting, and outside any computation, which would
  // otherwise make the book again when something that it read changes.
  return new Stream((subscriber) =>
    withComputation(null, () => {
      const { pages, count } = readPages(source);
      const send = (/** @type {string} */ name) => (/** @type {number} */ at) => {
        source.dispatchEvent(new CustomEvent(name, { detail: { opening: at } }));
      };
      const turning = new Turning({
        leaves: leavesOf(count, sides),
        pages,
        opening,
        turnTime: preset.turnTime,
        onStart: send("bookturnstart"),
        onEnd: send("bookturnend"),
      });
      const drawing = drawBook(
        ctx,
        turning,
        [
          ...placement,
          effects(() => {
            const to = opening.get();
            withComputation(null, () => turning.open(to));
          }),
          effects(() => {
            onCleanup(followLinks(source, turning));
          }),
          effects(() => {
            const { xr } = RendererContext.get(ctx);
            const end = () => turning.endSession();
            xr.addEventListener("sessionend", end);
            onCleanup(() => xr.removeEventListener("sessionend", end));
          }),
        ],
        preset,
      );
      subscriber.add(
        drawing.subscribe({
          next: (component) => subscriber.next(component),
          error: (err) => subscriber.error(err),
        }),
      );
    }),
  );
}
