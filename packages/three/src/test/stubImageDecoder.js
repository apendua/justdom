/**
 * `ImageDecoder` and `fetch` stood in for, for the animated picture suites:
 * jsdom has neither, and decodes no pictures.
 */

/**
 * Stand in for `ImageDecoder` and `fetch`: every URL is a picture of
 * `durations.length` frames, animated when there is more than one.
 *
 * @param {number[]} durations In ms.
 * @param {object} [options]
 * @param {number} [options.repetitionCount]
 * @param {number} [options.size] Each frame's width and height.
 * @param {boolean} [options.truncated] Whether the file is cut short, so
 *   that `completed` rejects.
 */
export function stubDecoder(
  durations,
  { repetitionCount = Infinity, size = 4, truncated = false } = {},
) {
  const saved = { ImageDecoder: globalThis.ImageDecoder, fetch: globalThis.fetch };
  /** @type {{ closed: boolean }[]} */
  const decoders = [];
  /** @type {{ index: number, closed: boolean }[]} Every frame decoded. */
  const frames = [];
  class FakeDecoder {
    /** @param {string} type */
    static async isTypeSupported(type) {
      return type === "image/gif";
    }
    constructor() {
      const track = {
        animated: durations.length > 1,
        frameCount: durations.length,
        repetitionCount,
      };
      this.tracks = { ready: Promise.resolve(), selectedTrack: track };
      this.completed = truncated ? Promise.reject(new Error("truncated")) : Promise.resolve();
      this.closed = false;
      decoders.push(this);
    }
    /** @param {{ frameIndex: number }} options */
    async decode({ frameIndex }) {
      const image = {
        index: frameIndex,
        closed: false,
        displayWidth: size,
        displayHeight: size,
        duration: durations[frameIndex] * 1000,
        close() {
          image.closed = true;
        },
      };
      frames.push(image);
      return { image };
    }
    close() {
      this.closed = true;
    }
  }
  globalThis.ImageDecoder = /** @type {typeof ImageDecoder} */ (
    /** @type {unknown} */ (FakeDecoder)
  );
  globalThis.fetch = async () =>
    /** @type {Response} */ (
      /** @type {unknown} */ ({
        ok: true,
        headers: new Map([["content-type", "image/gif"]]),
        body: { cancel: async () => {} },
      })
    );
  return {
    decoders,
    frames,
    restore: () => {
      globalThis.ImageDecoder = saved.ImageDecoder;
      globalThis.fetch = saved.fetch;
    },
  };
}
