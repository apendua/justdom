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
 * How often the big numbers and the averages are re-read, in milliseconds.
 * The same as a bar, so that the readout, the bar and the averages land in
 * the same frame and the panel changes at most once every two seconds: each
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
 * time of the frame, the panels' and the instruments' shares of it, and the
 * latest GPU time with a count that moves when a new one arrives.
 *
 * @typedef {object} FrameCosts
 * @property {number} cpuMs
 * @property {number} panelsMs
 * @property {number} instrumentMs
 * @property {number} gpuMs
 * @property {number} gpuFrames
 */

/**
 * The big numbers, as means over the last `readoutMs`. A time is null when
 * the frames came with no costs, and the GPU's when no GPU time came back.
 *
 * @typedef {object} Reading
 * @property {number} fps
 * @property {number | null} cpuMs
 * @property {number | null} panelsMs The panels' part of `cpuMs`.
 * @property {number | null} sceneMs The rest of `cpuMs`, less the
 *   instruments' part.
 * @property {number | null} instrumentMs The instruments' own part.
 * @property {number | null} gpuMs
 */

/**
 * One bar of the chart: means over `sampleMs`, and the slowest single frame
 * in it, which a mean over two seconds would otherwise average away.
 *
 * @typedef {object} Sample
 * @property {number} fps
 * @property {number | null} cpuMs
 * @property {number | null} cpuWorstMs
 * @property {number | null} panelsMs
 * @property {number | null} gpuMs
 * @property {number | null} gpuWorstMs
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
 * @property {Spread | null} panels
 * @property {Spread | null} scene
 * @property {Spread | null} gpu
 * @property {number | null} instrumentMs The instruments' mean.
 */

/**
 * @typedef {object} FrameMeterOptions
 * @property {(reading: Reading) => void} [onReadout] Once every `readoutMs`.
 * @property {(history: readonly Sample[]) => void} [onSample] The chart,
 *   once every `sampleMs`: oldest bar first, at most `sampleCount` of them.
 * @property {(averages: Averages) => void} [onAverages] Once every
 *   `readoutMs`, with the readout.
 * @property {number} [readoutMs]
 * @property {number} [sampleMs]
 * @property {number} [sampleCount]
 * @property {number} [averageMs]
 */

/**
 * @typedef {object} FrameMeter
 * @property {(time: number, costs?: FrameCosts | null) => void} frame Call
 *   once per drawn frame, with the timestamp the frame callback was given
 *   and, where the scene measures them, the costs of the frame before.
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
 * The last `capacity` values with the times they were taken, for the
 * averages, which a running sum cannot give: the window slides, and what
 * falls off its back has to be known to be taken off.
 */
class Ring {
  /** @param {number} capacity */
  constructor(capacity) {
    this.times = new Float64Array(capacity);
    this.values = new Float64Array(capacity);
    this.head = 0;
    this.size = 0;
  }

  /**
   * @param {number} time
   * @param {number} value
   */
  push(time, value) {
    this.times[this.head] = time;
    this.values[this.head] = value;
    this.head = (this.head + 1) % this.times.length;
    if (this.size < this.times.length) {
      this.size += 1;
    }
  }

  /**
   * The values taken at or after `since`: mean, spread and largest.
   *
   * @param {number} since
   * @returns {Spread | null}
   */
  spread(since) {
    const capacity = this.times.length;
    let count = 0;
    let sum = 0;
    let squares = 0;
    let worst = 0;
    for (let k = 1; k <= this.size; k += 1) {
      const index = (this.head - k + capacity) % capacity;
      if (this.times[index] < since) {
        break;
      }
      const value = this.values[index];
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
      const interval = this.values[index];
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
 * A frame counter with two speeds, a reading often enough to be worth
 * looking at and a coarser one for the chart, and the averages over a longer
 * window beside them.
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
  readoutMs = READOUT_MS,
  sampleMs = SAMPLE_MS,
  sampleCount = SAMPLE_COUNT,
  averageMs = AVERAGE_MS,
} = {}) {
  /** @type {number | null} */
  let previous = null;
  let readoutSince = 0;
  let sampleSince = 0;
  let readoutFrames = 0;
  let sampleFrames = 0;
  let gpuFrames = 0;
  /** @type {readonly Sample[]} */
  let history = [];

  const readout = {
    cpu: new Tally(),
    panels: new Tally(),
    scene: new Tally(),
    instrument: new Tally(),
    gpu: new Tally(),
  };
  const sample = { cpu: new Tally(), panels: new Tally(), gpu: new Tally() };

  const capacity = Math.ceil((averageMs / 1000) * MAX_RATE) + 1;
  const recent = {
    intervals: new Ring(capacity),
    cpu: new Ring(capacity),
    panels: new Ring(capacity),
    scene: new Ring(capacity),
    instrument: new Ring(capacity),
    gpu: new Ring(capacity),
  };

  /**
   * @param {number} time
   * @param {FrameCosts} costs
   */
  function addCosts(time, costs) {
    const scene = costs.cpuMs - costs.panelsMs - costs.instrumentMs;
    readout.cpu.add(costs.cpuMs);
    readout.panels.add(costs.panelsMs);
    readout.scene.add(scene);
    readout.instrument.add(costs.instrumentMs);
    sample.cpu.add(costs.cpuMs);
    sample.panels.add(costs.panelsMs);
    recent.cpu.push(time, costs.cpuMs);
    recent.panels.push(time, costs.panelsMs);
    recent.scene.push(time, scene);
    recent.instrument.push(time, costs.instrumentMs);
    if (costs.gpuFrames !== gpuFrames) {
      gpuFrames = costs.gpuFrames;
      readout.gpu.add(costs.gpuMs);
      sample.gpu.add(costs.gpuMs);
      recent.gpu.push(time, costs.gpuMs);
    }
  }

  /** @param {number} time */
  function averages(time) {
    const since = time - averageMs;
    const rate = recent.intervals.rate(since);
    if (!rate) {
      return;
    }
    const instrument = recent.instrument.spread(since);
    onAverages?.({
      seconds: rate.seconds,
      frames: rate.frames,
      fps: rate.spread,
      cpu: recent.cpu.spread(since),
      panels: recent.panels.spread(since),
      scene: recent.scene.spread(since),
      gpu: recent.gpu.spread(since),
      instrumentMs: instrument ? instrument.mean : null,
    });
  }

  return {
    frame(time, costs) {
      // The first frame is a starting line, not a frame: there is no interval
      // behind it yet, and counting it would make the first reading an
      // infinity. Nor are there costs yet that belong to a measured frame.
      if (previous === null) {
        previous = time;
        readoutSince = time;
        sampleSince = time;
        if (costs) {
          gpuFrames = costs.gpuFrames;
        }
        return;
      }
      recent.intervals.push(time, time - previous);
      previous = time;
      readoutFrames += 1;
      sampleFrames += 1;
      if (costs) {
        addCosts(time, costs);
      }

      const readoutElapsed = time - readoutSince;
      if (readoutElapsed >= readoutMs) {
        onReadout?.({
          fps: (1000 * readoutFrames) / readoutElapsed,
          cpuMs: readout.cpu.mean(),
          panelsMs: readout.panels.mean(),
          sceneMs: readout.scene.mean(),
          instrumentMs: readout.instrument.mean(),
          gpuMs: readout.gpu.mean(),
        });
        if (onAverages) {
          averages(time);
        }
        readout.cpu.reset();
        readout.panels.reset();
        readout.scene.reset();
        readout.instrument.reset();
        readout.gpu.reset();
        readoutFrames = 0;
        readoutSince = time;
      }

      const sampleElapsed = time - sampleSince;
      if (sampleElapsed >= sampleMs) {
        /** @type {Sample} */
        const bar = {
          fps: (1000 * sampleFrames) / sampleElapsed,
          cpuMs: sample.cpu.mean(),
          cpuWorstMs: sample.cpu.max(),
          panelsMs: sample.panels.mean(),
          gpuMs: sample.gpu.mean(),
          gpuWorstMs: sample.gpu.max(),
        };
        history = [...history, bar].slice(-sampleCount);
        onSample?.(history);
        sample.cpu.reset();
        sample.panels.reset();
        sample.gpu.reset();
        sampleFrames = 0;
        sampleSince = time;
      }
    },
  };
}
