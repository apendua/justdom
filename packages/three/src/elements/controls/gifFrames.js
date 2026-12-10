import { cappedSize, frameDuration } from "./animatedImage.js";

/**
 * @import {FrameSource} from './animatedImage.js';
 */

/**
 * A GIF's frames decoded in script, for a browser without `ImageDecoder`
 * (Safari before 27.3, and every Safari on iOS so far). Loaded only there,
 * and only once a GIF turns up, by `openGifFrames` in `image.js`.
 *
 * The rules, before any case:
 *
 * - **GIF only.** An animated WebP or APNG still draws its first frame in
 *   such a browser: their decoders are much larger than this one.
 * - **The file is parsed once.** Opening fetches the bytes (the browser's
 *   cache answers, as for `ImageDecoder`) and reads every block, keeping
 *   each frame's compressed data. A frame is decompressed when it is asked
 *   for.
 * - **Frames are composed in order, one per decode.** A GIF frame paints
 *   a rectangle over what the frames before it left, so the source keeps
 *   the canvas and the index it shows. It says it is `sequential`, so the
 *   animation never skips it and asks for the frame after the one it
 *   showed, and a source opened again from frame 0: each decode paints one
 *   frame, or after the last clears the canvas and paints the first. Asked
 *   for any other frame (a test), it paints the ones between, or starts
 *   again from a clear canvas.
 * - **The file is read leniently, the frames strictly.** A file missing
 *   its trailer, cut short or with stray bytes after its frames keeps the
 *   frames it has; a frame whose stream is cut or invalid paints the
 *   pixels it reached. Disposal 4 is read as 3, as old encoders meant it,
 *   and a first frame larger than the screen sizes the canvas, as in
 *   Chromium.
 * - **Disposal is followed.** After a frame, "restore to background" clears
 *   its rectangle to transparent, as browsers do, and "restore to previous"
 *   puts back what was under it. A frame's transparent index leaves the
 *   pixels below it.
 * - **Timing and loops as `ImageDecoder` gives them.** A frame's delay is in
 *   hundredths, and one of 10 ms or less counts as 100 ms (`frameDuration`).
 *   The NETSCAPE (or ANIMEXTS) block's count of 0 loops forever, a count of
 *   N repeats N times, and a file without one plays once.
 * - **The same upload as the decoder's frames.** Each frame becomes an
 *   `ImageBitmap`, flipped and with straight alpha, under the same pixel
 *   cap (`cappedSize`).
 */

/**
 * One frame as the file stores it.
 *
 * @typedef {object} GifFrame
 * @property {number} left
 * @property {number} top
 * @property {number} width
 * @property {number} height
 * @property {boolean} interlaced
 * @property {Uint8Array} palette RGB triples.
 * @property {number} transparent The transparent index, or -1.
 * @property {number} disposal 0 to 3.
 * @property {number} delay In hundredths of a second.
 * @property {number} minCodeSize
 * @property {Uint8Array} data The LZW stream, its sub-blocks joined.
 */

/**
 * A parsed GIF.
 *
 * @typedef {object} ParsedGif
 * @property {number} width
 * @property {number} height
 * @property {GifFrame[]} frames
 * @property {number} repetitionCount As `ImageDecoder` reports it.
 */

/**
 * Raw RGBA pixels of one composed frame, top row first.
 *
 * @typedef {object} RgbaImage
 * @property {Uint8ClampedArray<ArrayBuffer>} data
 * @property {number} width
 * @property {number} height
 */

/** Thrown when the data ends inside a block. */
class EndOfData extends Error {}

/**
 * Read a GIF's blocks. Throws on a file that is not a GIF, or one that ends
 * before its first frame. Past that it is lenient, as browsers are: the
 * frames read before a missing trailer, a cut or stray bytes are kept, and
 * a frame whose data is cut keeps what it has.
 *
 * @param {Uint8Array} bytes
 * @returns {ParsedGif}
 */
export function parseGif(bytes) {
  let at = 0;
  const need = (/** @type {number} */ count) => {
    if (at + count > bytes.length) {
      throw new EndOfData("the GIF ends early");
    }
  };
  const byte = () => {
    need(1);
    return bytes[at++];
  };
  const word = () => {
    need(2);
    const value = bytes[at] | (bytes[at + 1] << 8);
    at += 2;
    return value;
  };
  const take = (/** @type {number} */ count) => {
    need(count);
    const part = bytes.subarray(at, at + count);
    at += count;
    return part;
  };
  /** Read data sub-blocks up to their terminator or the end, joined. */
  const subBlocks = () => {
    /** @type {Uint8Array[]} */
    const parts = [];
    let total = 0;
    while (at < bytes.length) {
      const size = bytes[at++];
      if (size === 0) {
        break;
      }
      const part = bytes.subarray(at, Math.min(at + size, bytes.length));
      at += part.length;
      parts.push(part);
      total += part.length;
    }
    const joined = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) {
      joined.set(part, offset);
      offset += part.length;
    }
    return joined;
  };

  const signature = String.fromCharCode(...take(6));
  if (signature !== "GIF87a" && signature !== "GIF89a") {
    throw new Error("not a GIF");
  }
  let width = word();
  let height = word();
  const packed = byte();
  byte(); // background colour index: browsers clear to transparent instead
  byte(); // pixel aspect ratio
  const globalPalette = packed & 0x80 ? take(3 << ((packed & 7) + 1)) : new Uint8Array(0);

  /** @type {GifFrame[]} */
  const frames = [];
  let repetitionCount = 0;
  let transparent = -1;
  let disposal = 0;
  let delay = 0;
  try {
    while (at < bytes.length) {
      const introducer = byte();
      if (introducer === 0x3b) {
        break;
      }
      if (introducer === 0x21) {
        const label = byte();
        if (label === 0xf9) {
          const block = subBlocks();
          if (block.length >= 4) {
            disposal = (block[0] >> 2) & 7;
            delay = block[1] | (block[2] << 8);
            transparent = block[0] & 1 ? block[3] : -1;
          }
        } else if (label === 0xff) {
          // The identifier is the first sub-block, the data the ones after.
          const size = byte();
          const identifier = String.fromCharCode(...take(size));
          const data = subBlocks();
          if (LOOP_BLOCKS.has(identifier) && data.length >= 3 && data[0] === 1) {
            const count = data[1] | (data[2] << 8);
            repetitionCount = count === 0 ? Infinity : count;
          }
        } else {
          subBlocks();
        }
        continue;
      }
      if (introducer !== 0x2c) {
        // Stray bytes after the frames: what was read stands.
        break;
      }
      let left = word();
      let top = word();
      const frameWidth = word();
      const frameHeight = word();
      const flags = byte();
      const palette = flags & 0x80 ? take(3 << ((flags & 7) + 1)) : globalPalette;
      const minCodeSize = byte();
      if (
        frames.length === 0 &&
        (width === 0 || height === 0 || left + frameWidth > width || top + frameHeight > height)
      ) {
        // A first frame the screen cannot hold sizes the canvas instead,
        // at the origin, as Chromium's decoder does.
        width = frameWidth;
        height = frameHeight;
        left = 0;
        top = 0;
      }
      frames.push({
        left,
        top,
        width: frameWidth,
        height: frameHeight,
        interlaced: (flags & 0x40) !== 0,
        palette,
        transparent,
        // 4 is how old encoders wrote "restore to previous".
        disposal: disposal === 4 ? 3 : disposal,
        delay,
        minCodeSize,
        data: subBlocks(),
      });
      transparent = -1;
      disposal = 0;
      delay = 0;
    }
  } catch (error) {
    if (!(error instanceof EndOfData) || frames.length === 0) {
      throw error;
    }
  }
  return { width, height, frames, repetitionCount };
}

/** The application blocks that carry a loop count. */
const LOOP_BLOCKS = new Set(["NETSCAPE2.0", "ANIMEXTS1.0"]);

/**
 * Decompress a frame's LZW stream into at most `count` colour indices. The
 * result is as long as the stream got: one that stops short, or turns
 * invalid (a code not defined yet, a first code that is not a colour, a
 * code size no stream can have), ends there, and the frame's pixels past
 * it are not drawn.
 *
 * @param {Uint8Array} data
 * @param {number} minCodeSize
 * @param {number} count
 * @returns {Uint8Array}
 */
export function decodeLzw(data, minCodeSize, count) {
  const out = new Uint8Array(count);
  if (minCodeSize < 1 || minCodeSize > 11) {
    return out.subarray(0, 0);
  }
  const clear = 1 << minCodeSize;
  const end = clear + 1;
  // Each code is a prefix code and a last byte; a string is read backwards
  // through its prefixes into `stack`. Every prefix is a code defined
  // before the one that names it, so the walk ends.
  const prefix = new Uint16Array(4096);
  const suffix = new Uint8Array(4096);
  const stack = new Uint8Array(4097);
  for (let code = 0; code < clear; code += 1) {
    suffix[code] = code;
  }
  let size = minCodeSize + 1;
  let mask = (1 << size) - 1;
  let next = end + 1;
  let previous = -1;
  let first = 0;
  let bits = 0;
  let buffer = 0;
  let written = 0;
  let at = 0;
  while (written < count) {
    if (bits < size) {
      if (at === data.length) {
        break;
      }
      buffer |= data[at++] << bits;
      bits += 8;
      continue;
    }
    const code = buffer & mask;
    buffer >>>= size;
    bits -= size;
    if (code === clear) {
      size = minCodeSize + 1;
      mask = (1 << size) - 1;
      next = end + 1;
      previous = -1;
      continue;
    }
    if (code === end) {
      break;
    }
    if (previous === -1) {
      if (code > clear) {
        break;
      }
      out[written++] = suffix[code];
      first = suffix[code];
      previous = code;
      continue;
    }
    if (code > next) {
      break;
    }
    let depth = 0;
    let walk = code;
    if (code === next) {
      // The code being defined: the previous string and its own first byte.
      stack[depth++] = first;
      walk = previous;
    }
    while (walk >= clear) {
      stack[depth++] = suffix[walk];
      walk = prefix[walk];
    }
    first = suffix[walk];
    stack[depth++] = first;
    while (depth > 0 && written < count) {
      out[written++] = stack[--depth];
    }
    if (next < 4096) {
      prefix[next] = previous;
      suffix[next] = first;
      next += 1;
      if ((next & mask) === 0 && next < 4096) {
        size += 1;
        mask = (1 << size) - 1;
      }
    }
    previous = code;
  }
  return out.subarray(0, written);
}

/**
 * The rows of an interlaced frame in the order the file stores them.
 *
 * @param {number} height
 * @returns {number[]}
 */
function interlacedRows(height) {
  /** @type {number[]} */
  const rows = [];
  for (const [start, step] of [
    [0, 8],
    [4, 8],
    [2, 4],
    [1, 2],
  ]) {
    for (let row = start; row < height; row += step) {
      rows.push(row);
    }
  }
  return rows;
}

/**
 * Composes a parsed GIF's frames in order onto one canvas. See the rules at
 * the top of this file.
 */
export class GifComposer {
  /** @param {ParsedGif} gif */
  constructor(gif) {
    this.gif = gif;
    /** @type {Uint8ClampedArray<ArrayBuffer>} */
    this.canvas = new Uint8ClampedArray(gif.width * gif.height * 4);
    /** The frame the canvas shows, or -1 for none yet. */
    this.shown = -1;
    /**
     * The canvas before `shown` was painted, kept for its disposal.
     *
     * @type {Uint8ClampedArray<ArrayBuffer> | null}
     */
    this.before = null;
  }

  /**
   * The canvas as frame `index` leaves it. The array is the composer's own
   * and changes with the next call.
   *
   * @param {number} index
   * @returns {RgbaImage}
   */
  compose(index) {
    if (index < this.shown) {
      this.canvas.fill(0);
      this.shown = -1;
      this.before = null;
    }
    while (this.shown < index) {
      if (this.shown >= 0) {
        this.#dispose(this.gif.frames[this.shown]);
      }
      this.shown += 1;
      const frame = this.gif.frames[this.shown];
      this.before = frame.disposal === 3 ? this.canvas.slice() : null;
      this.#paint(frame);
    }
    return { data: this.canvas, width: this.gif.width, height: this.gif.height };
  }

  /**
   * Undo what `frame` asks to have undone before the next one is painted.
   *
   * @param {GifFrame} frame
   * @returns {void}
   */
  #dispose(frame) {
    if (frame.disposal === 3 && this.before) {
      this.canvas.set(this.before);
      return;
    }
    if (frame.disposal !== 2) {
      return;
    }
    const { width, height } = this.gif;
    const right = Math.min(width, frame.left + frame.width);
    const bottom = Math.min(height, frame.top + frame.height);
    for (let y = frame.top; y < bottom; y += 1) {
      this.canvas.fill(0, (y * width + frame.left) * 4, (y * width + right) * 4);
    }
  }

  /**
   * @param {GifFrame} frame
   * @returns {void}
   */
  #paint(frame) {
    const indices = decodeLzw(frame.data, frame.minCodeSize, frame.width * frame.height);
    const rows = frame.interlaced ? interlacedRows(frame.height) : null;
    const { width, height } = this.gif;
    const palette = frame.palette;
    const colours = palette.length / 3;
    // A frame cut short paints the rows and pixels its stream reached.
    const reached = indices.length;
    for (let stored = 0; stored * frame.width < reached; stored += 1) {
      const y = frame.top + (rows ? rows[stored] : stored);
      if (y >= height) {
        continue;
      }
      const row = stored * frame.width;
      const stop = Math.min(frame.width, width - frame.left, reached - row);
      for (let x = 0; x < stop; x += 1) {
        const index = indices[row + x];
        if (index === frame.transparent || index >= colours) {
          continue;
        }
        const at = (y * width + frame.left + x) * 4;
        this.canvas[at] = palette[index * 3];
        this.canvas[at + 1] = palette[index * 3 + 1];
        this.canvas[at + 2] = palette[index * 3 + 2];
        this.canvas[at + 3] = 255;
      }
    }
  }
}

/**
 * Turns a composed frame into what a texture uploads: an `ImageBitmap`,
 * flipped and with straight alpha, scaled to `size`. WebGL ignores the
 * pixel store for an `ImageBitmap`, so the flip three asks of every
 * picture is asked here, as for a capped decoder frame.
 *
 * @param {RgbaImage} image
 * @param {{ width: number, height: number }} size
 * @returns {Promise<TexImageSource & { close(): void }>}
 */
function toBitmap(image, size) {
  return createImageBitmap(new ImageData(image.data, image.width, image.height), {
    resizeWidth: size.width,
    resizeHeight: size.height,
    resizeQuality: "medium",
    imageOrientation: "flipY",
    premultiplyAlpha: "none",
  });
}

/**
 * A frame source over a GIF's bytes: null for one with fewer than two
 * frames.
 *
 * @param {Uint8Array} bytes
 * @param {typeof toBitmap} [upload] Turns a composed frame into an image.
 * @returns {FrameSource | null}
 */
export function gifSource(bytes, upload = toBitmap) {
  const gif = parseGif(bytes);
  if (gif.frames.length < 2) {
    return null;
  }
  const composer = new GifComposer(gif);
  const size = cappedSize(gif.width, gif.height);
  return {
    frameCount: gif.frames.length,
    repetitionCount: gif.repetitionCount,
    sequential: true,
    decode: async (index) => {
      const duration = frameDuration(gif.frames[index].delay * 10_000);
      return { image: await upload(composer.compose(index), size), duration };
    },
    close: () => {},
  };
}

/**
 * The frames of a GIF at `url`, decoded in script: null for one with fewer
 * than two frames, and for one that fails to fetch or to parse.
 *
 * @param {string} url
 * @returns {Promise<FrameSource | null>}
 */
export async function fetchGifFrames(url) {
  const response = await fetch(url, { cache: "force-cache" });
  if (!response.ok) {
    await response.body?.cancel();
    return null;
  }
  return gifSource(new Uint8Array(await response.arrayBuffer()));
}
