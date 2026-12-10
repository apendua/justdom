import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { decodeLzw, GifComposer, gifSource, parseGif } from "./gifFrames.js";

/**
 * A 6 by 10 GIF written by hand, with every code a literal (a clear code
 * every 254), so that each case below is in it on purpose:
 *
 * - frame 0, interlaced: row r is palette colour 1 + r % 5;
 * - frame 1: a 2 by 2 blue square at (1, 1), "restore to background";
 * - frame 2: a 3 by 3 yellow ring at (2, 5) with a transparent centre,
 *   "restore to previous";
 * - frame 3: one green pixel at (0, 9).
 *
 * Delays 5, 7, 8 and 9 hundredths, and a NETSCAPE count of 3. Chromium's
 * `ImageDecoder` composes the same four frames pixel for pixel.
 */
const HAND_WRITTEN = Buffer.from(
  "R0lGODlhBgAKAPcAAAAAAP8AAAD/AAAA////AAljxwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEDAAAh+QQEBQAAACwAAAAABgAKAEAIRgADBAgQIEAAAgQIECBAoECBAgUKFBgwYMCAAQMECBAgQIAAAQIECBAggAABAgQIEAgQIECAAAEGDBgwYMCAAgUKFChQICAAIfkECAcAAAAsAQABAAIAAgAACAcABwwYMCAgACH5BA0IAAAALAIABQADAAMAAAgNAAkQIEAAAAECBAgEBAAh+QQECQAAACwAAAkAAQABAAAIBAAFBAQAOw==",
  "base64",
);

/**
 * 20 by 17, three frames of random colours from PIL, so that the LZW
 * stream grows its code size; "restore to previous", two transparent
 * indices, and a count of 2. Each frame's FNV-1a hash below is of the
 * RGBA that Chromium's `ImageDecoder` also gives.
 */
const NOISE = Buffer.from(
  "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" +
    "",
  "base64",
);

/** Colours of the hand-written GIF's palette, RGBA. */
const RED = [255, 0, 0, 255];
const GREEN = [0, 255, 0, 255];
const BLUE = [0, 0, 255, 255];
const YELLOW = [255, 255, 0, 255];
const CLEAR = [0, 0, 0, 0];
/** Row r of frame 0. */
const ROW = [RED, GREEN, BLUE, YELLOW, [9, 99, 199, 255]];

/**
 * @typedef {{ data: Uint8ClampedArray, width: number, height: number, close(): void }} Raw
 */

/** Keeps a copy of the composed RGBA rather than making a bitmap. */
const raw = async (
  /** @type {{ data: Uint8ClampedArray, width: number, height: number }} */ image,
) =>
  /** @type {TexImageSource & { close(): void }} */ (
    /** @type {unknown} */ ({
      data: image.data.slice(),
      width: image.width,
      height: image.height,
      close() {},
    })
  );

/**
 * @param {Buffer} bytes
 * @returns {import('./animatedImage.js').FrameSource}
 */
function source(bytes) {
  const opened = gifSource(new Uint8Array(bytes), raw);
  assert.ok(opened);
  return opened;
}

/**
 * @param {import('./animatedImage.js').FrameSource} frames
 * @param {number} index
 * @returns {Promise<Raw>}
 */
async function frame(frames, index) {
  return /** @type {Raw} */ (/** @type {unknown} */ ((await frames.decode(index)).image));
}

/**
 * @param {Raw} image
 * @param {number} x
 * @param {number} y
 * @returns {number[]}
 */
function pixel(image, x, y) {
  const at = (y * image.width + x) * 4;
  return [...image.data.subarray(at, at + 4)];
}

/**
 * @param {Uint8ClampedArray} data
 * @returns {string}
 */
function fnv(data) {
  let hash = 2166136261;
  for (const value of data) {
    hash = Math.imul(hash ^ value, 16777619) >>> 0;
  }
  return hash.toString(16);
}

/**
 * Where each graphic control block starts.
 *
 * @param {Uint8Array} bytes
 * @returns {number[]}
 */
function graphicControls(bytes) {
  const starts = [];
  for (let at = 0; at + 2 < bytes.length; at += 1) {
    if (bytes[at] === 0x21 && bytes[at + 1] === 0xf9 && bytes[at + 2] === 4) {
      starts.push(at);
    }
  }
  return starts;
}

/**
 * Where each image descriptor of the hand-written GIF starts: just after
 * its graphic control block, which is 8 bytes long.
 *
 * @param {Uint8Array} bytes
 * @returns {number[]}
 */
function gifStarts(bytes) {
  return graphicControls(bytes).map((at) => at + 8);
}

describe("a GIF decoded in script", () => {
  test("its blocks: size, frames, delays, disposal and the loop count", () => {
    const gif = parseGif(new Uint8Array(HAND_WRITTEN));
    assert.equal(gif.width, 6);
    assert.equal(gif.height, 10);
    assert.equal(gif.repetitionCount, 3);
    assert.deepEqual(
      gif.frames.map((f) => [f.left, f.top, f.width, f.height, f.interlaced, f.disposal, f.delay]),
      [
        [0, 0, 6, 10, true, 1, 5],
        [1, 1, 2, 2, false, 2, 7],
        [2, 5, 3, 3, false, 3, 8],
        [0, 9, 1, 1, false, 1, 9],
      ],
    );
  });

  test("an interlaced frame lands on its rows", async () => {
    const image = await frame(source(HAND_WRITTEN), 0);
    for (let y = 0; y < 10; y += 1) {
      assert.deepEqual(pixel(image, 3, y), ROW[y % 5], `row ${y}`);
    }
  });

  test("restore to background clears to transparent; restore to previous puts back", async () => {
    const frames = source(HAND_WRITTEN);
    const one = await frame(frames, 1);
    assert.deepEqual(pixel(one, 1, 1), BLUE);
    assert.deepEqual(pixel(one, 0, 1), ROW[1], "outside the square, frame 0 shows");
    const two = await frame(frames, 2);
    assert.deepEqual(pixel(two, 1, 1), CLEAR, "frame 1's square was cleared");
    assert.deepEqual(pixel(two, 2, 5), YELLOW);
    assert.deepEqual(pixel(two, 3, 6), ROW[1], "the transparent centre leaves what is below");
    const three = await frame(frames, 3);
    assert.deepEqual(pixel(three, 2, 5), ROW[0], "frame 2's ring was taken back");
    assert.deepEqual(pixel(three, 0, 9), GREEN);
    assert.deepEqual(pixel(three, 1, 1), CLEAR);
  });

  test("an earlier frame starts again from a clear canvas; a later one paints those between", async () => {
    const frames = source(HAND_WRITTEN);
    const last = await frame(frames, 3);
    const first = await frame(frames, 0);
    assert.deepEqual(pixel(first, 0, 9), ROW[4], "the loop does not keep frame 3's pixel");
    const skipped = await frame(source(HAND_WRITTEN), 3);
    assert.deepEqual([...skipped.data], [...last.data], "asked for straight away, the same frame");
  });

  test("timing and loops as ImageDecoder gives them", async () => {
    const frames = source(HAND_WRITTEN);
    assert.equal(frames.frameCount, 4);
    assert.equal(frames.repetitionCount, 3);
    assert.equal((await frames.decode(0)).duration, 50);
    assert.equal((await frames.decode(3)).duration, 90);
    const noise = source(NOISE);
    assert.equal(noise.repetitionCount, 2);
  });

  test("a stream that grows its code size decodes as Chromium does", async () => {
    const frames = source(NOISE);
    const hashes = [];
    for (let index = 0; index < 3; index += 1) {
      hashes.push(fnv((await frame(frames, index)).data));
    }
    assert.deepEqual(hashes, ["73f4335d", "9bcc5b7", "69bf6a11"]);
  });

  test("a GIF of one frame has no source; one that is not a GIF throws", () => {
    // GIF89a, 1 by 1, no palette, one frame of one pixel, trailer.
    const still = new Uint8Array([
      0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0, 0, 0, 0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2,
      2, 0x44, 0x01, 0, 0x3b,
    ]);
    assert.equal(gifSource(still, raw), null);
    assert.throws(() => parseGif(new Uint8Array([1, 2, 3, 4, 5, 6])), /not a GIF/);
    assert.throws(() => parseGif(new Uint8Array(HAND_WRITTEN.subarray(0, 200))), /ends early/);
  });

  test("an LZW stream that stops short gives the indices it reached", () => {
    // Clear, literal 1, then nothing: one index of four.
    assert.deepEqual([...decodeLzw(new Uint8Array([0x0c]), 2, 4)], [1]);
  });

  test("a frame cut short paints only the pixels its stream reached", async () => {
    const gif = parseGif(new Uint8Array(HAND_WRITTEN));
    // Frame 1's square is a clear and four 9-bit literals; 4 bytes keep
    // the clear and two of them.
    const square = gif.frames[1];
    square.data = square.data.subarray(0, 4);
    const composer = new GifComposer(gif);
    const image = composer.compose(1);
    const at = (/** @type {number} */ x, /** @type {number} */ y) => {
      const i = (y * image.width + x) * 4;
      return [...image.data.subarray(i, i + 4)];
    };
    assert.deepEqual(at(1, 1), BLUE);
    assert.deepEqual(at(2, 1), BLUE);
    assert.deepEqual(at(1, 2), ROW[2], "not reached: frame 0 shows through");
    assert.deepEqual(at(2, 2), ROW[2]);
  });

  test("an invalid LZW stream ends rather than hangs", () => {
    // A code above the next one to be defined, found by feeding random
    // bytes: it used to leave a prefix chain that loops.
    const found = Buffer.from(
      "2c4c6ecf683d046f0367ff852a39c68512d3d1caba03cdb2b15d4dcd5e1deea0c4",
      "hex",
    );
    assert.ok(decodeLzw(new Uint8Array(found), 4, 100_000).length < 100_000);
    // And a few hundred more random streams, from a fixed seed.
    let seed = 1;
    const random = () => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return seed >>> 16;
    };
    for (let round = 0; round < 400; round += 1) {
      const bytes = new Uint8Array(8 + (random() % 64));
      for (let i = 0; i < bytes.length; i += 1) {
        bytes[i] = random() & 255;
      }
      decodeLzw(bytes, 2 + (random() % 7), 10_000);
    }
    assert.equal(decodeLzw(new Uint8Array([1, 2, 3]), 30, 10).length, 0, "no stream has size 30");
  });

  test("a file without its trailer, cut in a frame or with stray bytes keeps its frames", () => {
    const whole = new Uint8Array(HAND_WRITTEN);
    assert.equal(whole.at(-1), 0x3b);
    assert.equal(parseGif(whole.subarray(0, whole.length - 1)).frames.length, 4);
    const stray = new Uint8Array(whole.length + 3);
    stray.set(whole.subarray(0, whole.length - 1));
    stray.set([0x99, 0x01, 0x02], whole.length - 1);
    assert.equal(parseGif(stray).frames.length, 4);
    // Cut ten bytes into frame 2's data: it keeps what it has.
    const frame2 = gifStarts(whole)[2];
    const cut = parseGif(whole.subarray(0, frame2 + 10 + 11));
    assert.equal(cut.frames.length, 3);
  });

  test("ANIMEXTS1.0 carries the loop count as NETSCAPE2.0 does", () => {
    const bytes = new Uint8Array(HAND_WRITTEN);
    const at = Buffer.from(bytes).indexOf("NETSCAPE2.0");
    bytes.set(new TextEncoder().encode("ANIMEXTS1.0"), at);
    assert.equal(parseGif(bytes).repetitionCount, 3);
  });

  test("disposal 4 is restore to previous", () => {
    const bytes = new Uint8Array(HAND_WRITTEN);
    // The third graphic control block is frame 2's: disposal 3, transparent.
    const control = graphicControls(bytes)[2];
    assert.equal(bytes[control + 3], (3 << 2) | 1);
    bytes[control + 3] = (4 << 2) | 1;
    assert.equal(parseGif(bytes).frames[2].disposal, 3);
  });

  test("a first frame larger than the screen sizes the canvas", () => {
    const bytes = new Uint8Array(HAND_WRITTEN);
    bytes.set([4, 0, 4, 0], 6);
    const gif = parseGif(bytes);
    assert.deepEqual([gif.width, gif.height], [6, 10]);
  });

  test("the source asks to be played in order", () => {
    assert.equal(source(HAND_WRITTEN).sequential, true);
  });
});
