import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { chartCeiling, createFrameMeter } from "./frameMeter.js";

/**
 * @import {Averages, FrameCosts, Reading, Sample} from './frameMeter.js';
 */

/**
 * Draws frames at a steady rate, the way a display that is keeping up would.
 *
 * @param {import('./frameMeter.js').FrameMeter} meter
 * @param {number} fps
 * @param {number} ms How long to keep it up for.
 * @param {number} [from] The timestamp to start at.
 * @returns {number} The timestamp of the last frame drawn.
 */
function run(meter, fps, ms, from = 0) {
  const step = 1000 / fps;
  let time = from;
  const until = from + ms;
  meter.frame(time);
  while (time + step <= until) {
    time += step;
    meter.frame(time);
  }
  return time;
}

describe("createFrameMeter", () => {
  test("reads the rate the frames actually arrived at", () => {
    /** @type {number[]} */
    const readouts = [];
    const meter = createFrameMeter({ onReadout: ({ fps }) => readouts.push(fps) });

    run(meter, 90, 6000);

    assert.ok(readouts.length >= 2, "two-second readings over six seconds");
    for (const fps of readouts) {
      assert.ok(Math.abs(fps - 90) < 1, `expected about 90, got ${fps}`);
    }
  });

  test("says nothing on the first frame, having nothing to divide by yet", () => {
    /** @type {number[]} */
    const readouts = [];
    const meter = createFrameMeter({ onReadout: ({ fps }) => readouts.push(fps) });

    meter.frame(1000);

    assert.deepEqual(readouts, []);
  });

  test("the chart keeps the last minute and drops what falls off the back", () => {
    /** @type {number[]} */
    let latest = [];
    const meter = createFrameMeter({
      sampleCount: 3,
      sampleMs: 1000,
      onSample: (history) => {
        latest = history.map((bar) => bar.fps);
      },
    });

    // Four seconds of it, into a chart three bars wide.
    run(meter, 60, 4000);

    assert.equal(latest.length, 3, "the oldest bar is dropped rather than the newest refused");
    for (const fps of latest) {
      assert.ok(Math.abs(fps - 60) < 1, `expected about 60, got ${fps}`);
    }
  });

  test("a session that stops being drawn reports the frames it got, not the ones the clock says", () => {
    /** @type {number[]} */
    const readouts = [];
    const meter = createFrameMeter({ onReadout: ({ fps }) => readouts.push(fps) });

    // One frame, then five seconds of nothing — the headset put down — then
    // the frame that comes back.
    meter.frame(0);
    meter.frame(5000);

    assert.equal(readouts.length, 1);
    assert.ok(
      readouts[0] < 1,
      `a five second gap is well under one frame a second: ${readouts[0]}`,
    );
  });

  test("counts against the frame timestamps rather than against wall time", () => {
    /** @type {number[]} */
    const readouts = [];
    const meter = createFrameMeter({ onReadout: ({ fps }) => readouts.push(fps) });

    // A session whose clock starts at some arbitrary point, which is what a
    // frame callback's timestamp is.
    run(meter, 72, 2500, 123456.789);

    assert.ok(readouts.length >= 1);
    assert.ok(Math.abs(readouts[0] - 72) < 1, `expected about 72, got ${readouts[0]}`);
  });
});

describe("createFrameMeter, with the frames' costs", () => {
  /**
   * What the scene's frame timing would hold: one record, written over in
   * place every frame, as `justdom-three` writes it.
   *
   * @returns {FrameCosts}
   */
  function costs() {
    return {
      cpuMs: 0,
      mirrorMs: 0,
      instrumentMs: 0,
      inputMs: 0,
      appMs: 0,
      drawMs: 0,
      draws: 0,
      mirrorDraws: 0,
      gpuMs: NaN,
      gpuFrames: 0,
    };
  }

  test("reads the mean CPU time in four parts, less the readout's own", () => {
    /** @type {Reading[]} */
    const readings = [];
    const meter = createFrameMeter({ onReadout: (reading) => readings.push(reading) });
    const record = costs();
    for (let frame = 0; frame <= 210; frame += 1) {
      // Alternating 4 and 8 ms frames: a quarter of each the mirror's, half
      // a millisecond each of input, app and the readout, and 1 ms drawing.
      record.cpuMs = frame % 2 ? 8 : 4;
      record.mirrorMs = record.cpuMs / 4;
      record.inputMs = 0.5;
      record.appMs = 0.5;
      record.instrumentMs = 0.5;
      record.drawMs = 1;
      record.draws = frame;
      record.mirrorDraws = 6;
      meter.frame(frame * 10, record);
    }
    assert.ok(readings.length >= 1);
    const [first] = readings;
    assert.equal(first.cpuMs, 5.5, "less the readout's own");
    assert.equal(first.mirrorMs, 1.5);
    assert.equal(first.drawMs, 1);
    assert.equal(first.callbacksMs, 1, "input and app together");
    assert.equal(first.instrumentMs, 0.5);
    assert.equal(first.otherMs, 2, "what is left once the rest and the readout are taken off");
    assert.equal(first.gpuMs, null, "no GPU time came back");
    assert.equal(first.draws, 200, "the last frame's count, not a mean");
    assert.equal(first.mirrorDraws, 6);
  });

  test("the parts of a bar add up to its CPU time, and its worst leaves the readout out", () => {
    /** @type {readonly Sample[]} */
    let history = [];
    const meter = createFrameMeter({
      onSample: (latest) => {
        history = latest;
      },
    });
    const record = costs();
    for (let frame = 0; frame <= 200; frame += 1) {
      record.cpuMs = 5 + (frame % 3);
      record.mirrorMs = 1;
      record.drawMs = 2;
      record.appMs = frame % 3;
      record.instrumentMs = 0.25;
      if (frame === 100) {
        // The frame the readout commits in: 12 ms, 9 of them the readout's.
        // Goes red with the worst taken over the whole CPU time.
        record.cpuMs = 12;
        record.instrumentMs = 9;
        record.appMs = 0;
      }
      meter.frame(frame * 10, record);
    }
    const [bar] = history;
    const sum =
      /** @type {number} */ (bar.mirrorMs) +
      /** @type {number} */ (bar.drawMs) +
      /** @type {number} */ (bar.callbacksMs) +
      /** @type {number} */ (bar.otherMs);
    assert.ok(Math.abs(sum - /** @type {number} */ (bar.cpuMs)) < 1e-9, `${sum}`);
    assert.equal(bar.cpuWorstMs, 6.75, "the scene's slowest frame, 7 ms less the readout's");
  });

  test("leaves the loop's own part at nought rather than under it", () => {
    /** @type {Reading[]} */
    const readings = [];
    const meter = createFrameMeter({ onReadout: (reading) => readings.push(reading) });
    const record = costs();
    record.cpuMs = 3;
    record.drawMs = 3.001;
    for (let frame = 0; frame <= 210; frame += 1) {
      meter.frame(frame * 10, record);
    }
    assert.equal(readings[0].otherMs, 0);
  });

  test("takes a GPU time only when a new one has come back", () => {
    // The record keeps the last GPU time until the next arrives; read every
    // frame, one slow result would be counted once a frame until then.
    /** @type {Reading[]} */
    const readings = [];
    const meter = createFrameMeter({ onReadout: (reading) => readings.push(reading) });
    const record = costs();
    meter.frame(0, record);
    record.gpuMs = 12;
    record.gpuFrames = 1;
    meter.frame(10, record);
    record.gpuMs = 4;
    record.gpuFrames = 2;
    for (let frame = 2; frame <= 210; frame += 1) {
      meter.frame(frame * 10, record);
    }
    assert.equal(readings[0].gpuMs, 8, "12 once and 4 once, however many frames saw the 4");
  });

  test("a bar keeps its slowest frame beside its mean", () => {
    /** @type {readonly Sample[]} */
    let history = [];
    const meter = createFrameMeter({
      onSample: (latest) => {
        history = latest;
      },
    });
    const record = costs();
    for (let frame = 0; frame <= 200; frame += 1) {
      record.cpuMs = frame === 50 ? 30 : 5;
      meter.frame(frame * 10, record);
    }
    assert.equal(history.length, 1);
    assert.equal(history[0].cpuWorstMs, 30);
    assert.ok(/** @type {number} */ (history[0].cpuMs) < 6, "the mean all but hides it");
  });

  test("averages over the window: mean, spread and worst", () => {
    /** @type {Averages | null} */
    let averages = null;
    const meter = createFrameMeter({
      averageMs: 10000,
      onAverages: (latest) => {
        averages = latest;
      },
    });
    const record = costs();
    // Ten seconds at 10 ms a frame and 2 ms of CPU, which fall out of the
    // window, then fifteen of alternating 10 and 20 ms frames with 4 and 6 ms
    // of CPU.
    let time = 0;
    meter.frame(time, record);
    for (let frame = 1; time < 10000; frame += 1) {
      time += 10;
      record.cpuMs = 2;
      meter.frame(time, record);
    }
    for (let frame = 0; time < 25000; frame += 1) {
      time += frame % 2 ? 20 : 10;
      record.cpuMs = frame % 2 ? 6 : 4;
      meter.frame(time, record);
    }
    const result = /** @type {Averages | null} */ (averages);
    assert.ok(result);
    assert.ok(Math.abs(result.seconds - 10) < 0.1, `a ten second window, not ${result.seconds}`);
    const cpu = /** @type {import('./frameMeter.js').Spread} */ (result.cpu);
    assert.ok(Math.abs(cpu.mean - 5) < 0.01, `only the last ten seconds: ${cpu.mean}`);
    assert.ok(Math.abs(cpu.sd - 1) < 0.01, `4 and 6 are one either side of 5: ${cpu.sd}`);
    assert.equal(cpu.worst, 6);
    // 666 frames in ten seconds, each at 100 or 50 fps.
    assert.ok(Math.abs(result.fps.mean - 66.7) < 0.5, `frames over time: ${result.fps.mean}`);
    assert.ok(
      Math.abs(result.fps.sd - 25) < 0.5,
      `100 and 50 are 25 either side: ${result.fps.sd}`,
    );
    assert.equal(result.fps.worst, 50);
    assert.equal(result.gpu, null);
    assert.equal(/** @type {import('./frameMeter.js').Spread} */ (result.other).mean, cpu.mean);
  });

  test("reads the text account each frame and its longest pieces each period, clearing it", () => {
    /** @type {Averages | null} */
    let averages = null;
    const meter = createFrameMeter({
      onAverages: (latest) => {
        averages = latest;
      },
    });
    const text = { drawMs: 50, uploadMs: 50, longestDrawMs: 50, longestUploadMs: 50 };
    meter.frame(0, null, text);
    assert.deepEqual(
      text,
      { drawMs: 0, uploadMs: 0, longestDrawMs: 0, longestUploadMs: 0 },
      "what was there before the meter is left out",
    );
    // Four seconds at 10 ms a frame: every other frame draws 1 ms and
    // uploads 0.5, with a piece of 3 ms drawn once in each period.
    for (let frame = 1; frame <= 400; frame += 1) {
      if (frame % 2) {
        text.drawMs += 1;
        text.uploadMs += 0.5;
        text.longestDrawMs = Math.max(text.longestDrawMs, 1);
        text.longestUploadMs = Math.max(text.longestUploadMs, 0.5);
      }
      if (frame === 100) {
        text.drawMs += 3;
        text.longestDrawMs = 3;
      }
      meter.frame(frame * 10, null, text);
      assert.equal(text.drawMs, 0, "the sums are cleared every frame");
    }
    const result = /** @type {import('./frameMeter.js').TextAverages} */ (
      /** @type {Averages | null} */ (averages)?.text
    );
    assert.ok(result);
    const prep = /** @type {import('./frameMeter.js').Spread} */ (result.prep);
    assert.ok(Math.abs(prep.mean - (200 * 1.5 + 3) / 400) < 1e-9, `${prep.mean}`);
    assert.equal(prep.worst, 3);
    const upload = /** @type {import('./frameMeter.js').Spread} */ (result.upload);
    assert.equal(upload.mean, 0.25, "half a millisecond every other frame");
    const longestDraw = /** @type {import('./frameMeter.js').Spread} */ (result.longestDraw);
    assert.equal(longestDraw.worst, 3, "the minute's longest piece");
    assert.equal(longestDraw.mean, 2, "one period's 3 and the next one's 1");
    assert.equal(/** @type {import('./frameMeter.js').Spread} */ (result.longestUpload).worst, 0.5);
  });

  test("has no text averages for frames that came without the account", () => {
    /** @type {Averages | null} */
    let averages = null;
    const meter = createFrameMeter({
      onAverages: (latest) => {
        averages = latest;
      },
    });
    run(meter, 60, 3000);
    assert.equal(/** @type {Averages | null} */ (averages)?.text, null);
  });
});

describe("chartCeiling", () => {
  test("snaps a reading to the rate the display is evidently running at", () => {
    assert.equal(chartCeiling(0), 60);
    assert.equal(chartCeiling(59.4), 60);
    assert.equal(chartCeiling(71.6), 72);
    assert.equal(chartCeiling(89.8), 90);
    assert.equal(chartCeiling(119.2), 120);
  });

  test("a reading just over a known rate is that rate, not the next one up", () => {
    // Averages land a little either side of the truth; a 72 Hz headset must
    // not spend the session being charted against 80.
    assert.equal(chartCeiling(72.4), 72);
    assert.equal(chartCeiling(90.6), 90);
  });

  test("something past the known rates is rounded rather than pinned", () => {
    assert.equal(chartCeiling(240), 240);
    assert.equal(chartCeiling(163), 170);
  });
});
