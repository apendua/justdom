/**
 * A knob's rules, apart from its panel so that a test can run them: where a
 * value lands on the knob's range, how far round the dial it is, what a drag
 * does to it, and which pointer holds the drag (`knobDrag`).
 */

export interface KnobRange {
  min: number;
  max: number;
  /** The smallest change a knob makes; every value it settles on is a step. */
  step: number;
}

/** How far either side of upright the dial turns, in degrees. */
export const KNOB_SWEEP = 135;

/** How far a pointer drags, in the panel's px, to turn a knob end to end. */
export const KNOB_DRAG = 160;

/** `value` on the range: inside it, on a step. */
export function snapKnob(value: number, { min, max, step }: KnobRange): number {
  const clamped = Math.min(Math.max(value, min), max);
  const steps = Math.round((clamped - min) / step);
  // Rounded off, so that steps of a tenth add up to a tenth and not to
  // 0.30000000000000004, which a readout would show.
  return Number((min + steps * step).toFixed(6));
}

/**
 * The dial's turn for `value`, in degrees: `-KNOB_SWEEP` at the bottom of
 * the range and `KNOB_SWEEP` at the top.
 */
export function knobAngle(value: number, { min, max }: KnobRange): number {
  return -KNOB_SWEEP + ((value - min) / (max - min)) * 2 * KNOB_SWEEP;
}

/**
 * The value a drag `dy` px down the panel leaves a knob on that started at
 * `from`. Up turns it up, as a fader does, whichever way round the dial is.
 */
export function dragKnob(from: number, dy: number, range: KnobRange): number {
  return snapKnob(from - (dy / KNOB_DRAG) * (range.max - range.min), range);
}

/** What a knob's drag reads off a pointer event. */
export interface KnobPointer {
  pointerId: number;
  clientY: number;
}

export interface KnobDrag {
  /** A pointer pressed the dial; whether it took hold of the knob. */
  down(event: KnobPointer): boolean;
  move(event: KnobPointer): void;
  /** A pointer let go, was cancelled or lost its capture. */
  end(event: KnobPointer): void;
}

/**
 * A knob turned by dragging its dial, held by the pointer that pressed it.
 * That pointer keeps the knob until it lets go, is cancelled, or loses its
 * capture, and only its moves turn it: a second pointer pressing the dial
 * meanwhile takes nothing from the first, as a second ray passing over a
 * held button takes nothing from the first (`pointerHold`), and its moves
 * and its release are nothing. Once the knob is let go, any pointer can take
 * hold of it again.
 */
export function knobDrag(
  get: () => number,
  put: (value: number) => void,
  range: KnobRange,
): KnobDrag {
  let held: { pointerId: number; y: number; from: number } | null = null;
  return {
    down(event) {
      if (held) {
        return false;
      }
      held = { pointerId: event.pointerId, y: event.clientY, from: get() };
      return true;
    },
    move(event) {
      if (held?.pointerId === event.pointerId) {
        put(dragKnob(held.from, event.clientY - held.y, range));
      }
    },
    end(event) {
      if (held?.pointerId === event.pointerId) {
        held = null;
      }
    },
  };
}
