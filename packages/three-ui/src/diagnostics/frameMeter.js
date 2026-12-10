/**
 * Counting frames and what they cost, and nothing else. No three.js, no DOM
 * and no signals here, so the arithmetic that decides what the panel says
 * can be tested against a made-up clock rather than against a headset.
 *
 * Nothing here allocates per frame. A frame writes into running sums and
 * into ring buffers made up front; objects are made only for what is handed
 * out, once every two seconds.
 */

/** How much time each bar of the chart stands for, in milliseconds. */
export const SAMPLE_MS = 2000;

/**
 * How often the big numbers and the averages are re-read, in milliseconds:
 * with every bar, since the meter has one period for all three. They land in
 * the same frame, so the panel changes at most once every two seconds; each
 * change re-lays-out the panel and re-rasterizes its text on the headset the
 * readout is measuring.
 */
export const READOUT_MS = SAMPLE_MS;

/** How many bars there are. Thirty of two seconds is the last minute. */
export const SAMPLE_COUNT = 30;

/** How far back the averages look, in milliseconds. */
export const AVERAGE_MS = 60000;

/**
 * The fastest rate the averages keep a whole window of. A display faster
 * than this has its averages over a shorter window, which `Averages.seconds`
 * says.
 */
const MAX_RATE = 150;

/**
 * The rates a headset or a monitor actually runs at. The chart is drawn
 * against one of them rather than against the highest reading seen, so that a
 * bar's height means "this fraction of what the display can do" — full height
 * is the display keeping up, and a dip is a dip against a scale that does not
 * move under it.
 */
const REFRESH_RATES = [60, 72, 80, 90, 120, 144];

/**
 * Which of those a peak reading belongs to. A reading is a measured average
 * and lands a little under the true rate as often as a little over, so the
 * bracket is generous by a frame; anything past the last known rate is rounded
 * up to a round number instead of being pinned to it.
 *
 * @param {number} peak The highest frame rate seen so far.
 * @returns {number}
 */
export function chartCeiling(peak) {
  for (const rate of REFRESH_RATES) {
    if (peak <= rate + 1) {
      return rate;
    }
  }
  return Math.ceil(peak / 10) * 10;
}

/**
 * What one frame cost, as `justdom-three`'s `FrameTiming` keeps it: the CPU
 * time of the frame and what went on it, the draws it made, and the latest
 * GPU time with a count that moves when a new one arrives.
 *
 * @typedef {object} FrameCosts
 * @property {number} cpuMs
 * @property {number} mirrorMs
 * @property {number} instrumentMs
 * @property {number} inputMs
 * @property {number} appMs
 * @property {number} drawMs
 * @property {number} draws
 * @property {number} mirrorDraws
 * @property {number} gpuMs
 * @property {number} gpuFrames
 */

/**
 * The CPU's time, less the instruments' own, in four parts that add up to
 * it: the panels' mirror work, `renderer.render()`, the frame callbacks
 * (rays and what follows them, and the app's own), and what is left (the
 * loop's own work). Means over a stretch of frames, or null where the
 * frames came with no costs.
 *
 * @typedef {object} CpuParts
 * @property {number | null} mirrorMs
 * @property {number | null} drawMs
 * @property {number | null} callbacksMs
 * @property {number | null} otherMs
 */

/**
 * The big numbers, as means over the last `sampleMs`, the same frames as the
 * newest bar. A time is null when the frames came with no costs, and the
 * GPU's when no GPU time came back. `cpuMs` is the CPU time less the
 * instruments' own, `instrumentMs`, so it is the sum of the four parts; the
 * same holds for the bars and the averages.
 *
 * @typedef {CpuParts & {
 *   fps: number,
 *   cpuMs: number | null,
 *   instrumentMs: number | null,
 *   gpuMs: number | null,
 *   draws: number | null,
 *   mirrorDraws: number | null,
 * }} Reading `draws` and `mirrorDraws` are the last frame's.
 */

/**
 * One bar of the chart: means over `sampleMs`, and the slowest single frame
 * in it, which a mean over two seconds would otherwise average away.
 *
 * @typedef {CpuParts & {
 *   fps: number,
 *   cpuMs: number | null,
 *   cpuWorstMs: number | null,
 *   gpuMs: number | null,
 *   gpuWorstMs: number | null,
 * }} Sample
 */

/**
 * A measure over the averaging window: the mean, the standard deviation of
 * the single frames' values around it, and the worst frame.
 *
 * @typedef {object} Spread
 * @property {number} mean
 * @property {number} sd
 * @property {number} worst
 */

/**
 * The averages over the last `averageMs`. For the frame rate the mean is
 * frames over time, the spread is of each frame's own rate (a thousand over
 * its interval) and the worst is the slowest frame's. For a time the worst
 * is the longest.
 *
 * @typedef {object} Averages
 * @property {number} seconds How much time the window covers: less than
 *   `averageMs` early in a session, or past `MAX_RATE` frames a second.
 * @property {number} frames
 * @property {Spread} fps
 * @property {Spread | null} cpu
 * @property {Spread | null} mirror
 * @property {Spread | null} draw
 * @property {Spread | null} callbacks
 * @property {Spread | null} input
 * @property {Spread | null} app
 * @property {Spread | null} other
 * @property {Spread | null} gpu
 * @property {number | null} instrumentMs The instruments' mean.
 * @property {TextAverages | null} text What getting text ready cost, or
 *   null where the frames came with no text account.
 */

/**
 * The text account the meter reads and clears, as `justdom-three`'s
 * `textWork(ctx)` keeps it: what the panels' prepare pumps spent drawing
 * runs and uploading them since it was last cleared, and the longest
 * single piece of each kind.
 *
 * @typedef {object} TextAccount
 * @property {number} drawMs
 * @property {number} uploadMs
 * @property {number} longestDrawMs
 * @property {number} longestUploadMs
 */

/**
 * Text over the averaging window: per frame, what the pumps spent in all
 * (`prep`) and its two kinds; per `sampleMs`, the longest single piece of
 * each kind, whose worst is the longest of the window.
 *
 * @typedef {object} TextAverages
 * @property {Spread | null} prep
 * @property {Spread | null} draw
 * @property {Spread | null} upload
 * @property {Spread | null} longestDraw
 * @property {Spread | null} longestUpload
 */

/**
 * @typedef {object} FrameMeterOptions
 * @property {(reading: Reading) => void} [onReadout] Once every `sampleMs`.
 * @property {(history: readonly Sample[]) => void} [onSample] The chart,
 *   in the same frame: oldest bar first, at most `sampleCount` of them.
 * @property {(averages: Averages) => void} [onAverages] In the same frame
 *   again.
 * @property {number} [sampleMs] The one period all three are handed out at.
 * @property {number} [sampleCount]
 * @property {number} [averageMs]
 */

/**
 * @typedef {object} FrameMeter
 * @property {(time: number, costs?: FrameCosts | null,
 *   text?: TextAccount | null) => void} frame Call once per drawn frame,
 *   with the timestamp the frame callback was given and, where the scene
 *   measures them, the costs of the frame before and the text account. The
 *   meter is the text account's one reader: it takes the sums each frame
 *   and the longest pieces at each period, and sets each back to zero.
 */

/**
 * Running sums over a stretch of frames, for a mean and a worst.
 */
class Tally {
  count = 0;
  sum = 0;
  worst = 0;

  /** @param {number} value */
  add(value) {
    this.count += 1;
    this.sum += value;
    if (value > this.worst) {
      this.worst = value;
    }
  }

  /** @returns {number | null} */
  mean() {
    return this.count > 0 ? this.sum / this.count : null;
  }

  /** @returns {number | null} */
  max() {
    return this.count > 0 ? this.worst : null;
  }

  reset() {
    this.count = 0;
    this.sum = 0;
    this.worst = 0;
  }
}

/**
 * The last `capacity` frames' values with the times they were taken, for
 * the averages, which a running sum cannot give: the window slides, and
 * what falls off its back has to be known to be taken off. A frame's values
 * share one time, so each is a column of the same ring.
 */
class Ring {
  /**
   * @param {number} capacity
   * @param {number} [columns]
   */
  constructor(capacity, columns = 1) {
    this.times = new Float64Array(capacity);
    /** @type {Float64Array[]} */
    this.columns = Array.from({ length: columns }, () => new Float64Array(capacity));
    this.head = 0;
    this.size = 0;
  }

  /**
   * Makes room for a frame taken at `time`, and says where its values go in
   * each column.
   *
   * @param {number} time
   * @returns {number}
   */
  push(time) {
    const index = this.head;
    this.times[index] = time;
    this.head = (index + 1) % this.times.length;
    if (this.size < this.times.length) {
      this.size += 1;
    }
    return index;
  }

  /**
   * One column's values taken at or after `since`: mean, spread and largest.
   *
   * @param {number} since
   * @param {number} [column]
   * @returns {Spread | null}
   */
  spread(since, column = 0) {
    const capacity = this.times.length;
    const values = this.columns[column];
    let count = 0;
    let sum = 0;
    let squares = 0;
    let worst = 0;
    for (let k = 1; k <= this.size; k += 1) {
      const index = (this.head - k + capacity) % capacity;
      if (this.times[index] < since) {
        break;
      }
      const value = values[index];
      count += 1;
      sum += value;
      squares += value * value;
      if (value > worst) {
        worst = value;
      }
    }
    if (count === 0) {
      return null;
    }
    const mean = sum / count;
    return { mean, sd: Math.sqrt(Math.max(0, squares / count - mean * mean)), worst };
  }

  /**
   * The frame rate over the intervals taken at or after `since`, this ring
   * holding intervals in milliseconds.
   *
   * @param {number} since
   * @returns {{ spread: Spread; frames: number; seconds: number } | null}
   */
  rate(since) {
    const capacity = this.times.length;
    const intervals = this.columns[0];
    let frames = 0;
    let elapsed = 0;
    let sum = 0;
    let squares = 0;
    let longest = 0;
    for (let k = 1; k <= this.size; k += 1) {
      const index = (this.head - k + capacity) % capacity;
      if (this.times[index] < since) {
        break;
      }
      const interval = intervals[index];
      const rate = 1000 / interval;
      frames += 1;
      elapsed += interval;
      sum += rate;
      squares += rate * rate;
      if (interval > longest) {
        longest = interval;
      }
    }
    if (frames === 0) {
      return null;
    }
    const each = sum / frames;
    return {
      spread: {
        mean: (1000 * frames) / elapsed,
        sd: Math.sqrt(Math.max(0, squares / frames - each * each)),
        worst: 1000 / longest,
      },
      frames,
      seconds: elapsed / 1000,
    };
  }
}

/**
 * The parts a frame's CPU time is kept in, as the columns of the costs ring
 * and the period's tallies.
 */
const PARTS = /** @type {const} */ ([
  "cpu",
  "mirror",
  "draw",
  "callbacks",
  "input",
  "app",
  "other",
  "instrument",
]);
const CPU = 0;
const MIRROR = 1;
const DRAW = 2;
const CALLBACKS = 3;
const INPUT = 4;
const APP = 5;
const OTHER = 6;
const INSTRUMENT = 7;

/**
 * A frame counter with one period, at which it hands out the reading, the
 * chart with a new bar and the averages over a longer window, all three in
 * the same frame.
 *
 * All of it is counted between the timestamps the frame callbacks carry
 * rather than against a timer of its own, so a session that stops being
 * drawn — the headset taken off, the tab hidden — reports the frames it
 * actually got rather than the ones a wall clock says it should have had.
 *
 * @param {FrameMeterOptions} [options]
 * @returns {FrameMeter}
 */
export function createFrameMeter({
  onReadout,
  onSample,
  onAverages,
  sampleMs = SAMPLE_MS,
  sampleCount = SAMPLE_COUNT,
  averageMs = AVERAGE_MS,
} = {}) {
  /** @type {number | null} */
  let previous = null;
  let since = 0;
  let count = 0;
  let gpuFrames = 0;
  /** @type {readonly Sample[]} */
  let history = [];

  /** The period's tallies, one per part, in the order of `PARTS`. */
  const period = PARTS.map(() => new Tally());
  const gpuPeriod = new Tally();
  let draws = 0;
  let mirrorDraws = 0;
  let costed = false;
  /** What one frame's parts come to, written in place. */
  const parts = new Float64Array(PARTS.length);

  const capacity = Math.ceil((averageMs / 1000) * MAX_RATE) + 1;
  const recent = {
    intervals: new Ring(capacity),
    costs: new Ring(capacity, PARTS.length),
    gpu: new Ring(capacity),
    // Per frame: the pumps' drawing, uploading and the two together.
    text: new Ring(capacity, 3),
    // Per period: the longest draw and the longest upload.
    longest: new Ring(Math.ceil(averageMs / sampleMs) + 1, 2),
  };
  let textSeen = false;

  /**
   * @param {number} time
   * @param {TextAccount} text
   */
  function addText(time, text) {
    const index = recent.text.push(time);
    recent.text.columns[0][index] = text.drawMs;
    recent.text.columns[1][index] = text.uploadMs;
    recent.text.columns[2][index] = text.drawMs + text.uploadMs;
    text.drawMs = 0;
    text.uploadMs = 0;
    textSeen = true;
  }

  /**
   * @param {number} time
   * @param {FrameCosts} costs
   */
  function addCosts(time, costs) {
    // The scene's own: the readout's time is left out here as in the parts,
    // so a bar and its tick stand on the same base, and the frame the
    // readout commits in is not the one the chart calls the slowest.
    parts[CPU] = costs.cpuMs - costs.instrumentMs;
    parts[MIRROR] = costs.mirrorMs;
    parts[DRAW] = costs.drawMs;
    parts[INPUT] = costs.inputMs;
    parts[APP] = costs.appMs;
    parts[CALLBACKS] = costs.inputMs + costs.appMs;
    parts[INSTRUMENT] = costs.instrumentMs;
    // What the accounts and the phases leave. Clock reads a few
    // microseconds apart can leave it a hair under nought, which a bar
    // cannot show.
    parts[OTHER] = Math.max(0, parts[CPU] - costs.mirrorMs - costs.drawMs - parts[CALLBACKS]);
    const index = recent.costs.push(time);
    for (let part = 0; part < PARTS.length; part += 1) {
      period[part].add(parts[part]);
      recent.costs.columns[part][index] = parts[part];
    }
    draws = costs.draws;
    mirrorDraws = costs.mirrorDraws;
    costed = true;
    if (costs.gpuFrames !== gpuFrames) {
      gpuFrames = costs.gpuFrames;
      gpuPeriod.add(costs.gpuMs);
      recent.gpu.columns[0][recent.gpu.push(time)] = costs.gpuMs;
    }
  }

  /** @param {number} time */
  function averages(time) {
    const since = time - averageMs;
    const rate = recent.intervals.rate(since);
    if (!rate) {
      return;
    }
    const costs = recent.costs;
    const instrument = costs.spread(since, INSTRUMENT);
    const text = recent.text;
    const longest = recent.longest;
    onAverages?.({
      seconds: rate.seconds,
      frames: rate.frames,
      fps: rate.spread,
      cpu: costs.spread(since, CPU),
      mirror: costs.spread(since, MIRROR),
      draw: costs.spread(since, DRAW),
      callbacks: costs.spread(since, CALLBACKS),
      input: costs.spread(since, INPUT),
      app: costs.spread(since, APP),
      other: costs.spread(since, OTHER),
      gpu: recent.gpu.spread(since),
      instrumentMs: instrument ? instrument.mean : null,
      text:
        text.spread(since) === null
          ? null
          : {
              prep: text.spread(since, 2),
              draw: text.spread(since, 0),
              upload: text.spread(since, 1),
              longestDraw: longest.spread(since, 0),
              longestUpload: longest.spread(since, 1),
            },
    });
  }

  return {
    frame(time, costs, text) {
      // The first frame is a starting line, not a frame: there is no interval
      // behind it yet, and counting it would make the first reading an
      // infinity. Nor are there costs yet that belong to a measured frame.
      if (previous === null) {
        previous = time;
        since = time;
        if (costs) {
          gpuFrames = costs.gpuFrames;
        }
        if (text) {
          // What the account holds was done before the meter, over however
          // long.
          text.drawMs = 0;
          text.uploadMs = 0;
          text.longestDrawMs = 0;
          text.longestUploadMs = 0;
        }
        return;
      }
      recent.intervals.columns[0][recent.intervals.push(time)] = time - previous;
      previous = time;
      count += 1;
      if (costs) {
        addCosts(time, costs);
      }
      if (text) {
        addText(time, text);
      }

      const elapsed = time - since;
      if (elapsed < sampleMs) {
        return;
      }
      // One period for the reading, the bar and the averages, so all three
      // are handed out in this frame and a panel showing any of them changes
      // once per period.
      const fps = (1000 * count) / elapsed;
      /** @type {CpuParts} */
      const means = {
        mirrorMs: period[MIRROR].mean(),
        drawMs: period[DRAW].mean(),
        callbacksMs: period[CALLBACKS].mean(),
        otherMs: period[OTHER].mean(),
      };
      onReadout?.({
        fps,
        cpuMs: period[CPU].mean(),
        ...means,
        instrumentMs: period[INSTRUMENT].mean(),
        gpuMs: gpuPeriod.mean(),
        draws: costed ? draws : null,
        mirrorDraws: costed ? mirrorDraws : null,
      });
      /** @type {Sample} */
      const bar = {
        fps,
        cpuMs: period[CPU].mean(),
        cpuWorstMs: period[CPU].max(),
        ...means,
        gpuMs: gpuPeriod.mean(),
        gpuWorstMs: gpuPeriod.max(),
      };
      history = [...history, bar].slice(-sampleCount);
      onSample?.(history);
      if (text && textSeen) {
        const index = recent.longest.push(time);
        recent.longest.columns[0][index] = text.longestDrawMs;
        recent.longest.columns[1][index] = text.longestUploadMs;
        text.longestDrawMs = 0;
        text.longestUploadMs = 0;
      }
      textSeen = false;
      if (onAverages) {
        averages(time);
      }
      for (const tally of period) {
        tally.reset();
      }
      gpuPeriod.reset();
      costed = false;
      count = 0;
      since = time;
    },
  };
}
