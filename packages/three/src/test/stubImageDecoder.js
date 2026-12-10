/**
 * `ImageDecoder` and `fetch` stood in for, for the animated picture suites:
 * jsdom has neither, and decodes no pictures.
 */

/**
 * Stand in for `ImageDecoder` and `fetch`: every URL is a picture of
 * `durations.length` frames, animated when there is more than one.
 *
 * @param {number[]} durations In ms.
 */
export function stubDecoder(durations) {
  const saved = { ImageDecoder: globalThis.ImageDecoder, fetch: globalThis.fetch };
  /** @type {{ closed: boolean }[]} */
  const decoders = [];
  class FakeDecoder {
    /** @param {string} type */
    static async isTypeSupported(type) {
      return type === "image/gif";
    }
    constructor() {
      const track = {
        animated: durations.length > 1,
        frameCount: durations.length,
        repetitionCount: Infinity,
      };
      this.tracks = { ready: Promise.resolve(), selectedTrack: track };
      this.completed = Promise.resolve();
      this.closed = false;
      decoders.push(this);
    }
    /** @param {{ frameIndex: number }} options */
    async decode({ frameIndex }) {
      return {
        image: {
          index: frameIndex,
          displayWidth: 4,
          displayHeight: 4,
          duration: durations[frameIndex] * 1000,
          close() {},
        },
      };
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
    restore: () => {
      globalThis.ImageDecoder = saved.ImageDecoder;
      globalThis.fetch = saved.fetch;
    },
  };
}
