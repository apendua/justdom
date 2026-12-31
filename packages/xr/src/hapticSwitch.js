/*
 * Adapted from `hapticDrag` in ios-haptics 3.4.0
 * (https://github.com/tijnjh/ios-haptics), under its MIT license:
 *
 * MIT License Copyright (c) 2025 tijn
 *
 * Permission is hereby granted, free of charge, to any person obtaining a
 * copy of this software and associated documentation files (the
 * "Software"), to deal in the Software without restriction, including
 * without limitation the rights to use, copy, modify, merge, publish,
 * distribute, sublicense, and/or sell copies of the Software, and to permit
 * persons to whom the Software is furnished to do so, subject to the
 * following conditions:
 *
 * The above copyright notice and this permission notice (including the next
 * paragraph) shall be included in all copies or substantial portions of the
 * Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
 * FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
 * DEALINGS IN THE SOFTWARE.
 *
 * What differs from the original: it lays the switch wherever the browser
 * knows `<input switch>` and not only where the user agent names an iPhone,
 * since the emulated headset replaces `navigator.userAgent` before the touch
 * layer is built; the switch's `input` and `change` stay off the page as its
 * `click` does; and nothing takes it down again, as the layer lives as long
 * as the page.
 */

/** How long a touch must be on the switch before Safari will flip it. */
const SETTLE_MS = 225;

/** The switch's two places: its left half or its right half under the finger. */
const LEFT_HALF = "-14%";
const RIGHT_HALF = "-286%";

/**
 * A tick in the middle of a touch on iOS, which has no `navigator.vibrate`.
 * A native switch, near invisible and four times as wide as `host`, is laid
 * over it, so a touch on `host` starts on the switch. `tick` shifts the
 * switch sideways under the finger, and at the finger's next move Safari's
 * own tracking sees it on the switch's other half, flips it and ticks. A
 * finger that stays dead still after `tick` gets no tick: on an iPhone,
 * Safari tracks the switch only as the touch moves. A tick asked for in the
 * first `SETTLE_MS` of the touch waits until then; one with no touch on the
 * switch, or after a second finger has landed, does nothing. Where the
 * browser has no `<input switch>`, nothing is laid and `tick` does nothing.
 *
 * @param {HTMLElement} host
 * @returns {{ tick: () => void }}
 */
export function hapticSwitch(host) {
  const input = document.createElement("input");
  input.type = "checkbox";
  input.setAttribute("switch", "");
  if (!("switch" in input) || input.switch !== true) {
    return { tick: () => {} };
  }
  for (const type of ["click", "input", "change"]) {
    input.addEventListener(type, (event) => event.stopPropagation());
  }
  input.tabIndex = -1;
  input.style.cssText =
    `position:absolute;margin:0;top:0;left:${LEFT_HALF};width:400%;height:100%;` +
    "direction:ltr;pointer-events:auto;touch-action:none";
  const clip = document.createElement("div");
  clip.dataset.hapticSwitch = "";
  clip.setAttribute("aria-hidden", "true");
  clip.style.cssText = "position:absolute;inset:0;overflow:clip;pointer-events:none;opacity:0.01";
  clip.append(input);
  host.append(clip);

  /** The touch on the switch, aborted when it ends or is called off. */
  /** @type {AbortController | undefined} */
  let touch;
  let touchedAt = 0;
  let onRight = false;
  let flipped = false;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let waiting;
  let frame = 0;

  /** @param {boolean} right */
  const place = (right) => {
    onRight = right;
    input.style.left = right ? RIGHT_HALF : LEFT_HALF;
  };
  const callOff = () => {
    touch?.abort();
    touch = undefined;
    clearTimeout(waiting);
    waiting = undefined;
  };
  const flip = () => {
    waiting = undefined;
    if (touch) {
      place(!onRight);
      // Lays the switch out at its new place before Safari next tracks it.
      input.getBoundingClientRect();
      flipped = true;
    }
  };

  /** @param {TouchEvent} event */
  const start = (event) => {
    if (!event.isTrusted || event.touches.length !== 1) {
      return;
    }
    callOff();
    cancelAnimationFrame(frame);
    // Taken off and put back, so Safari starts tracking it afresh.
    input.removeAttribute("switch");
    input.setAttribute("switch", "");
    place(input.checked);
    touchedAt = performance.now();
    flipped = false;
    touch = new AbortController();
    const options = { signal: touch.signal, capture: true, passive: true };
    document.addEventListener("touchstart", callOff, options);
    document.addEventListener("visibilitychange", callOff, options);
    window.addEventListener("blur", callOff, options);
  };
  /** @param {TouchEvent} event */
  const end = (event) => {
    if (!touch || !flipped || event.type === "touchcancel" || event.touches.length) {
      // No tick: keep the lift from toggling the switch.
      if (event.cancelable) {
        event.preventDefault();
      }
      input.removeAttribute("switch");
    }
    callOff();
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      input.setAttribute("switch", "");
      place(input.checked);
    });
  };
  input.addEventListener("touchstart", start, { passive: true });
  input.addEventListener("touchend", end, { passive: false });
  input.addEventListener("touchcancel", end, { passive: false });

  return {
    tick() {
      if (!touch || waiting !== undefined) {
        return;
      }
      const wait = SETTLE_MS - (performance.now() - touchedAt);
      if (wait > 0) {
        waiting = setTimeout(flip, wait);
      } else {
        flip();
      }
    },
  };
}
