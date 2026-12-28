/**
 * A slider's rules, apart from its panel so that a test can run them: where a
 * value lands on the slider's range, where a point on the track is on it, and
 * which pointer holds the drag (`sliderDrag`).
 */

export interface SliderRange {
  min: number;
  max: number;
  /** The smallest change a slider makes; every value it settles on is a step. */
  step: number;
}

/** `value` on the range: inside it, on a step. */
export function snap(value: number, { min, max, step }: SliderRange): number {
  const clamped = Math.min(Math.max(value, min), max);
  const steps = Math.round((clamped - min) / step);
  // Rounded off, so that steps of a tenth add up to a tenth and not to
  // 0.30000000000000004, which a readout would show.
  return Number((min + steps * step).toFixed(6));
}

/** How far along the range `value` is, from 0 to 1. */
export function shareOf(value: number, { min, max }: SliderRange): number {
  return (value - min) / (max - min);
}

/** Where the track runs, in the px a pointer event's `clientX` is in. */
export interface Track {
  left: number;
  width: number;
}

/** The value under `x` on the track: an end's, past that end. */
export function valueAt(x: number, { left, width }: Track, range: SliderRange): number {
  return snap(range.min + ((x - left) / width) * (range.max - range.min), range);
}

/** What a slider's drag reads off a pointer event. */
export interface SliderPointer {
  pointerId: number;
  clientX: number;
}

export interface SliderDrag {
  /** A pointer pressed the track; whether it took hold of the slider. */
  down(event: SliderPointer, track: Track): boolean;
  move(event: SliderPointer, track: Track): void;
  /** A pointer let go, was cancelled or lost its capture. */
  end(event: SliderPointer): void;
}

/**
 * A slider set by pressing its track and dragging along it, held by the
 * pointer that pressed it. That pointer keeps the slider until it lets go, is
 * cancelled, or loses its capture, and only its moves set it: a second
 * pointer pressing the track meanwhile takes nothing from the first, as a
 * second ray passing over a held button takes nothing from the first
 * (`pointerHold`), and its moves and its release are nothing. Once the slider
 * is let go, any pointer can take hold of it again.
 */
export function sliderDrag(put: (value: number) => void, range: SliderRange): SliderDrag {
  let held: number | null = null;
  return {
    down(event, track) {
      if (held !== null) {
        return false;
      }
      held = event.pointerId;
      put(valueAt(event.clientX, track, range));
      return true;
    },
    move(event, track) {
      if (held === event.pointerId) {
        put(valueAt(event.clientX, track, range));
      }
    },
    end(event) {
      if (held === event.pointerId) {
        held = null;
      }
    },
  };
}
