import * as THREE from "three";
import { HOLD_MS, MIN_FOVY, PITCH_LIMIT, SLOP_PX } from "justdom-three/limits";
import {
  isHandOnDraggable,
  isHandOnKey,
  PAGE_HUD_BUTTON,
  PAGE_HUD_SCALE,
  pageHud,
  showPointing,
} from "justdom-three/page";
import { pageCurtain } from "./curtain.js";
import { hapticSwitch } from "./hapticSwitch.js";
import { focusLoupe } from "./loupe.js";
import { loupeFocus, loupeHook, loupeLook, loupeShown } from "./loupeState.js";

// The page's pointer and the touch layer go by the same limits: how far up
// or down a drag tips the view, how far a finger may wander and still tap,
// how long it holds still before it presses, and how far in a pinch zooms. They are
// `justdom-three`'s, and here as well for whoever reads them off the layer.
export { HOLD_MS, MIN_FOVY, PITCH_LIMIT, SLOP_PX };

/** @typedef {import("iwer").XRDevice} XRDevice */

/**
 * A button along the bottom of the screen, standing in for one of the
 * desk's keys.
 *
 * @typedef {object} TouchButton
 * @property {string} label What the button says.
 * @property {string} code The `KeyboardEvent.code` it sends.
 * @property {boolean} [hold] Whether the key stays down while the finger
 *   does, as a held trigger: `keydown` on the touch and `keyup` on the
 *   lift. Without it a touch sends both at once.
 */

/**
 * @typedef {object} TouchOptions
 * @property {TouchButton[]} [buttons] The app's desk keys, as buttons. None
 *   leaves the look, the tap, the long press and the drag, which is all an app needs whose
 *   every control is a panel or a thing in the scene.
 * @property {number} [pitch] Where the head looks as the layer comes up, in
 *   radians above the horizon: `START_PITCH`, down at a table, unless the
 *   app's scene is somewhere else.
 */

/**
 * Where the head looks when the session starts, unless the app says
 * otherwise: down at a table in front of the player. The emulator's own
 * rest pose looks at the horizon.
 */
export const START_PITCH = -0.45;

/**
 * Frames to wait between each step of a press: aim, button down, button
 * up, park. Two is the fewest that has a whole frame of the session between
 * one step and the next, whichever of the two runs first in a frame: the
 * scene casts the ray and a panel takes its hover on that frame, and the
 * press lands on the one after. A tap takes three steps, and one that lands
 * meanwhile waits, so any more and quick taps would fall behind the finger.
 */
export const STEP_FRAMES = 2;

/**
 * How long the phone buzzes, in milliseconds, when a finger held still
 * becomes a hold: the short tick a phone gives a long press, so the player
 * knows the next move drags. Safari on iOS has no `navigator.vibrate`, and
 * there the hold ticks through a native switch instead (`hapticSwitch`); a
 * browser with neither gives none, and the hold's magnifying glass
 * (`LOUPE_PX`) is the only sign there.
 */
export const HOLD_BUZZ_MS = 15;

/**
 * The diameter, in CSS pixels, of the magnifying glass that rises beside a
 * finger as it becomes a hold, on every phone, buzz or none. It shows what
 * the finger covers around the ray, larger (`configureLoupe`): the landing
 * point while the finger is a hold, and the finger once the hold is a drag.
 * It goes as the finger lifts.
 */
export const LOUPE_PX = 150;

/** From the finger to the near edge of the magnifying glass, clear of a thumb. */
const LOUPE_CLEARANCE = 56;

/** Clear air between the magnifying glass and the edge of the screen. */
const LOUPE_MARGIN = 8;

/**
 * Where the top left corner of the magnifying glass goes for a finger at
 * (`x`, `y`) on a screen `width` by `height`: above the finger, or beside it
 * where there is no room above, on the side that has more, and always on
 * the screen.
 *
 * @param {number} x
 * @param {number} y
 * @param {number} width
 * @param {number} height
 */
export function loupePlace(x, y, width, height) {
  /** @param {number} value @param {number} room */
  const within = (value, room) =>
    Math.min(Math.max(value, LOUPE_MARGIN), room - LOUPE_PX - LOUPE_MARGIN);
  const above = y - LOUPE_CLEARANCE - LOUPE_PX;
  if (above >= LOUPE_MARGIN) {
    return { x: within(x - LOUPE_PX / 2, width), y: above };
  }
  const beside = x < width / 2 ? x + LOUPE_CLEARANCE : x - LOUPE_CLEARANCE - LOUPE_PX;
  return { x: within(beside, width), y: within(y - LOUPE_PX / 2, height) };
}

/**
 * The head's turn, as a drag and the phone's tilt set it: the yaw about the
 * vertical, the pitch about the head's own x axis and the roll about its
 * line of sight, in that order (`YXZ`). A finger moved across the screen
 * moves the scene under it by as much: the drag turns the head by the angle
 * the screen shows over that many pixels.
 *
 * Without tilt, `yaw` and `pitch` are the head's turn and the head never
 * rolls. With tilt, the head is the phone's own turn plus `yaw`, `pitch`
 * and `roll`, so it turns, tips and rolls as the phone does, and the phone
 * is a window onto the room. The rules, for each input:
 *
 * - `tilt` with a reading while tilt is off turns it on. That first reading
 *   moves nothing: `yaw`, `pitch` and `roll` take the phone's turn off
 *   themselves, so the head looks where it did, however the phone is held,
 *   and only the phone's movement from there turns it. Later readings set
 *   the turn.
 * - `drag` adds to `yaw` and `pitch` with tilt on or off, so the finger
 *   still turns the head past where the arm will reach.
 * - `untilt` turns tilt off and folds the last reading's yaw and pitch back
 *   into `yaw` and `pitch`, so the head stays where it was, less the roll
 *   since tilt went on, which goes back to nought.
 * - The head's pitch, the phone's and the drag's together, never passes
 *   `PITCH_LIMIT` either way. A drag stops at the limit for the last
 *   reading, so `pitch` never winds up past what the screen shows; a phone
 *   tipped past it holds the view at the limit.
 */
export class Look {
  yaw = 0;

  /** The roll the drag never sets: the first reading's, taken off. */
  #roll = 0;

  /** @type {THREE.Euler | null} The phone's last reading, while tilt is on. */
  #device = null;

  /** @param {number} [pitch] Where the head starts, in radians. */
  constructor(pitch = START_PITCH) {
    this.pitch = pitch;
  }

  /**
   * A finger moved by `dx`, `dy` CSS pixels on a screen that shows
   * `radiansPerPixel` of the view in each one. Right turns the head left,
   * so the scene follows the finger, and down tips it up.
   *
   * @param {number} dx
   * @param {number} dy
   * @param {number} radiansPerPixel
   */
  drag(dx, dy, radiansPerPixel) {
    const tipped = this.#device?.x ?? 0;
    this.yaw += dx * radiansPerPixel;
    this.pitch = THREE.MathUtils.clamp(
      this.pitch + dy * radiansPerPixel,
      -PITCH_LIMIT - tipped,
      PITCH_LIMIT - tipped,
    );
  }

  /**
   * The phone's turn, from `deviceQuaternion`: a new reading.
   *
   * @param {THREE.Quaternion} phone
   */
  tilt(phone) {
    if (!this.#device) {
      this.#device = new THREE.Euler(0, 0, 0, "YXZ").setFromQuaternion(phone);
      this.yaw -= this.#device.y;
      this.pitch -= this.#device.x;
      this.#roll = -this.#device.z;
      return;
    }
    this.#device.setFromQuaternion(phone);
  }

  /** Tilt off, with the head left where the last reading had it. */
  untilt() {
    if (this.#device) {
      this.yaw += this.#device.y;
      this.pitch = THREE.MathUtils.clamp(this.pitch + this.#device.x, -PITCH_LIMIT, PITCH_LIMIT);
      this.#roll = 0;
      this.#device = null;
    }
  }

  /** The head's yaw: which way it faces across the floor. */
  heading() {
    return this.yaw + (this.#device?.y ?? 0);
  }

  /**
   * The turn as a quaternion, written into `out`.
   *
   * @param {THREE.Quaternion} out
   * @returns {THREE.Quaternion}
   */
  quaternion(out) {
    const device = this.#device;
    const pitch = THREE.MathUtils.clamp(this.pitch + (device?.x ?? 0), -PITCH_LIMIT, PITCH_LIMIT);
    return out.setFromEuler(
      scratchEuler.set(pitch, this.heading(), this.#roll + (device?.z ?? 0), "YXZ"),
    );
  }
}

const scratchEuler = new THREE.Euler();

/** A quarter turn back about x: a camera looks out of the phone's back. */
const outOfTheBack = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);
const screenTurn = new THREE.Quaternion();
const zAxis = new THREE.Vector3(0, 0, 1);

/**
 * The turn of a camera looking out of the back of a phone, from a
 * `deviceorientation` reading in degrees and the screen's angle
 * (`screen.orientation.angle`, also in degrees). The reading is the phone's
 * frame in the earth's (`alpha` about the vertical, then `beta` about the
 * phone's x, then `gamma` about its y); a camera looks down its own -z, so a
 * phone lying flat, face up, looks at the floor, and one held upright looks
 * at the horizon. A screen turned sideways turns the camera back by its
 * angle, so the top of the picture is the top of the screen. `alpha`'s zero
 * is wherever the phone's browser put it, which `Look.tilt` takes off.
 * Written into `out`.
 *
 * @param {number} alpha
 * @param {number} beta
 * @param {number} gamma
 * @param {number} screenAngle
 * @param {THREE.Quaternion} out
 * @returns {THREE.Quaternion}
 */
export function deviceQuaternion(alpha, beta, gamma, screenAngle, out) {
  const toRadians = THREE.MathUtils.DEG2RAD;
  out.setFromEuler(
    scratchEuler.set(beta * toRadians, alpha * toRadians, -gamma * toRadians, "YXZ"),
  );
  out.multiply(outOfTheBack);
  return out.multiply(screenTurn.setFromAxisAngle(zAxis, -screenAngle * toRadians));
}

/**
 * The part of the page the session is drawn on.
 *
 * @typedef {Pick<DOMRect, "left" | "top" | "width" | "height">} Viewport
 */

/**
 * The direction, in the head's own space, through the point (`x`, `y`) of
 * the page, for a view drawn on `viewport` with the vertical field of view
 * `fovy`: the ray from the eye through the touched pixel. IWER draws a
 * session with `fovy` over the canvas's height and the canvas's aspect, so
 * this is the inverse of its projection. Written into `out`, which comes
 * back unit length.
 *
 * @param {number} x
 * @param {number} y
 * @param {Viewport} viewport
 * @param {number} fovy
 * @param {THREE.Vector3} out
 * @returns {THREE.Vector3}
 */
export function tapDirection(x, y, viewport, fovy, out) {
  const ndcX = ((x - viewport.left) / viewport.width) * 2 - 1;
  const ndcY = 1 - ((y - viewport.top) / viewport.height) * 2;
  const tan = Math.tan(fovy / 2);
  const aspect = viewport.width / viewport.height;
  return out.set(ndcX * tan * aspect, ndcY * tan, -1).normalize();
}

/**
 * Whether the page has to ask for the phone's orientation, and how: iOS
 * Safari keeps `deviceorientation` events from a page until it calls
 * `DeviceOrientationEvent.requestPermission` from a tap and the player
 * allows it. Chromium has the method too and answers from the site's
 * sensor permissions without asking. A browser without it sends the events
 * as they come.
 *
 * @typedef {{ requestPermission?: () => Promise<"granted" | "denied"> }} OrientationPermission
 */

/**
 * A key pressed or let go on the desk's keyboard, as the app hears it. The
 * buttons go through the desk's own keys rather than calling into the app,
 * so a touch does what the key does and nothing else.
 *
 * @param {"keydown" | "keyup"} type
 * @param {string} code
 */
const sendKey = (type, code) => {
  window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
};

/**
 * Call `then` once `STEP_FRAMES` animation frames have passed.
 *
 * @param {() => void} then
 */
const afterStep = (then) => {
  let count = STEP_FRAMES;
  const tick = () => (count-- > 0 ? requestAnimationFrame(tick) : then());
  tick();
};

/**
 * What a controller is doing for a finger, while it is aimed
 * rather than parked: a tap running its steps, a held finger's aim with no
 * button chosen yet (`button` null), a long press's grip, or a drag's
 * trigger. `rested` says the ray has been where it is aimed for a step, so
 * that a button may go down, and `onRest` is what waits for that. `held`
 * says the button has gone down, `seen` that it has been down for a step,
 * so that the app has seen it and it may come up, and `lifted` that the
 * finger has come up, so a button that goes down after that comes up as
 * soon as it has been seen.
 *
 * @typedef {object} Press
 * @property {Side} side The controller it is on.
 * @property {"trigger" | "squeeze" | null} button
 * @property {boolean} rested
 * @property {(() => void) | null} onRest
 * @property {boolean} held
 * @property {boolean} seen
 * @property {boolean} lifted
 */

/** @typedef {"left" | "right"} Side Which of the controllers. */

/**
 * The finger on the scene, if one is. It is `undecided` from the touch
 * until it is more than `SLOP_PX` from where it landed (a `look`), stayed
 * within that for `HOLD_MS` from when it took the controller (a `hold`)
 * or lifted (a tap), or until a second finger that lands on no key while
 * it is undecided or a look makes the two a `pinch`. A hold becomes
 * a `drag` once it is more than `SLOP_PX` from where it landed, or once
 * the app calls `carryHold`, and its lift before either is a long press. A finger that jitters in place stays
 * within the slop however far it has travelled.
 * `press` is the aim it took as it landed, or once it stopped waiting for
 * the controller, and null while it waits. A finger of a pinch that has ended
 * stays a `pinch`, and does nothing until it lifts.
 *
 * @typedef {object} Finger
 * @property {number} id
 * @property {number} x
 * @property {number} y
 * @property {{ x: number, y: number }} landed Where it touched down: where
 *   a hold aims, and so where a drag and a long press press.
 * @property {number} spread How far from the first finger a second one
 *   landed, for a pinch to zoom from; nought for a first.
 * @property {"undecided" | "look" | "hold" | "drag" | "pinch"} kind
 * @property {ReturnType<typeof setTimeout>} timer
 * @property {Press | null} press
 */

/**
 * Put a phone's touch screen in front of the emulated headset, for
 * `?touch`: a drag turns the head, a tap points the right controller
 * through the tapped spot and pulls its trigger, a finger held still for
 * `HOLD_MS` and then moved drags with the trigger from where it landed,
 * and one held and lifted without moving is a press of the grip. A finger
 * that lands on a key (`KEY_ATTRIBUTE` in `justdom-three`) holds the
 * trigger on it from a step after it lands until it lifts, and a second
 * finger holds a second key with the left controller. Two fingers
 * elsewhere pinch the view in and out. The app's
 * `buttons` go along the bottom, **Tilt**, in the top right corner, turns
 * the head with the phone as well (`Look`), and **Exit**, in the top left,
 * ends the session, since the layer covers the page's own button for it.
 * Between them is the place this layer offers a HUD (`pageHud` in
 * `justdom-three`); a touch on what is mounted there is the page's, not
 * the scene's. The scene draws no beam and no cursor for the controllers
 * (`showPointing` in `justdom-three`), since the finger is the pointer.
 *
 * The layer is up only while a session is, so the page's own buttons, the
 * one that starts the session among them, are tapped as they always are.
 * It learns of the session by wrapping the emulated
 * `navigator.xr.requestSession`, so call this after `install` and before
 * the page asks for one; `offerHeadset` does both for `?touch`.
 *
 * The rules for the finger, the tap, the hold, the drag and the pinch:
 *
 * - One finger on the scene drives one thing, and the buttons never touch
 *   the finger's state. It drives the right controller.
 * - A second finger that lands while the first is down aims the left
 *   controller where it landed, whatever the first is doing, and a step
 *   later it is one of three things. With its ray on a key (`isHandOnKey`)
 *   it holds the left trigger there until it lifts, and drags the ray, as
 *   the first finger does with the right; one that lifted by then still
 *   presses the key, for a step. On no key, with both fingers down and the
 *   first undecided or looking, it starts a pinch, which cancels the first
 *   finger's tap and hold. Otherwise it is ignored: a pinch during a drag
 *   cannot move the dragged thing, as the page's pointer does, since the
 *   thing hangs off the controller and only moving the controller into the
 *   view would move it.
 * - Each finger ends its own press and not the other's. With the first
 *   lifted and the second still on its key, the next finger to land is a
 *   first finger again. A finger that lands while the left controller is
 *   still for a second one that is down is ignored, as there is no third
 *   controller. One that turned out to be on no key, a pinch's or an
 *   ignored one, holds no controller, so a further finger is a second one
 *   beside it: it presses a key it lands on and is otherwise ignored, but
 *   for the pinch it starts if the first is undecided or looking and none
 *   is under way.
 * - A finger that lands aims the right controller through the point it
 *   landed on, from just behind the eye, and presses nothing yet. The ray
 *   rests there while the finger is undecided and while it is a hold,
 *   whatever the finger does within `SLOP_PX`, so a small target under it
 *   stays under it; a tilt keeps the ray on that point of the screen. The
 *   finger becoming a look or a pinch lets go of the aim, and the
 *   controller parks at once.
 * - A step after it lands, a finger still undecided whose ray is on a key
 *   (`isHandOnKey`) is a drag, and the trigger goes down at once where the
 *   ray rests, as a phone's keyboard takes a finger, and comes up as the
 *   finger lifts. It is never a look, a hold or a long press, so a key held
 *   still stays held. A finger lifted before then is a tap.
 * - A hold whose finger then gets more than `SLOP_PX` from where it
 *   landed, or that the app carries with `carryHold`, is a drag: the trigger goes down where the ray rests, and from
 *   a step after, the ray follows the finger until it lifts or the browser
 *   cancels it, which lets the trigger go and parks the controller a step
 *   later. A drag the browser cancels before its trigger has gone down
 *   presses nothing and parks.
 * - A finger that becomes a hold with the controller buzzes the phone
 *   (`HOLD_BUZZ_MS`), or on iOS ticks it through `hapticSwitch`, and puts
 *   up a magnifying glass (`LOUPE_PX`) beside it, showing what is around
 *   its landing point. Once the hold is a drag the glass shows what is
 *   around the finger and follows it, and it goes as the finger lifts, the
 *   browser cancels it or the session ends.
 * - A hold that lifts without moving, and that the app has not carried,
 *   is a long press: the grip goes down
 *   where the ray rests, a step after it comes up, and a step after that
 *   the controller parks. A hold the browser cancels presses nothing and
 *   parks.
 * - A pinch zooms as the page's pointer does: spread the fingers twice as
 *   far apart and what is on the screen is drawn twice as large (the tangent
 *   of half the vertical field of view goes inversely with the spread),
 *   between `MIN_FOVY` and the headset's own, which is the widest. The pinch
 *   ends when either finger lifts, and the one left on the screen does
 *   nothing until it lifts too, though another that lands on a key presses
 *   it. The zoom stays where the pinch left it. A tap's and a hold's ray,
 *   and a look's turn for each pixel, follow the field of view, so they work
 *   the same at any zoom.
 * - A look never presses anything, a hold and a drag never turn the head,
 *   and a pinch does neither.
 * - A button goes down where the ray rests, as soon as the ray has rested
 *   there for a step: at once for a key, a drag and a long press, whose
 *   finger has been down for longer, and for a tap on the lift, or a step
 *   after the finger landed if it lifted sooner. It stays down for a step
 *   at the least, however soon the finger lifts, so the app sees it.
 * - A finger that lands while the last press is still finishing its steps,
 *   its own finger lifted, waits for it, so keys typed quickly one after
 *   another all type. A waiting finger stays undecided however long it
 *   waits, since its `HOLD_MS` clock starts only when it has the
 *   controller, as a landing finger's does. Once the controller parks, the
 *   waiting finger takes it as if it had just landed when it is still on
 *   the screen and undecided, and runs its tap's steps when it has lifted
 *   as one; a look or a pinch it became meanwhile presses nothing. Fingers
 *   that land while others wait queue behind them in the order they
 *   landed. Each controller has a queue of its own.
 * - The session ending hides the layer, lets go of whatever the controllers
 *   hold and parks them at once, forgets the fingers, and zooms back out to
 *   the headset's own field of view.
 *
 * @param {XRDevice} headset
 * @param {TouchOptions} [options]
 */
export function installTouch(headset, { buttons = [], pitch } = {}) {
  // One eye, at the head. IWER draws a session that is not in stereo from
  // its left eye, half the eyes' distance to the left of the head, and a
  // ray from the head would land that far right of the pixel touched.
  headset.ipd = 0;
  // The headset's own field of view, the widest a pinch zooms out to.
  const wide = headset.fovy;
  const look = new Look(pitch);
  const turn = new THREE.Quaternion();
  const direction = new THREE.Vector3();
  const from = new THREE.Vector3();
  const to = new THREE.Vector3();
  const aim = new THREE.Matrix4();
  const up = new THREE.Vector3(0, 1, 0);
  const down = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);

  /** @type {Record<Side, Press | null>} What each controller is aimed for. */
  const presses = { left: null, right: null };
  /** @type {Finger | null} */
  let finger = null;
  /**
   * The finger the left controller is for, from its landing until it lifts
   * or turns out to be on no key: `undecided` until its ray has rested, and
   * a `drag` once it holds a key.
   *
   * @type {Finger | null}
   */
  let second = null;
  /**
   * The fingers that landed while a controller's last press was finishing,
   * in the order they landed, waiting for it, and whether each has lifted
   * as a tap since. Only the last can still be on the screen.
   *
   * @type {Record<Side, { finger: Finger, tapped: boolean }[]>}
   */
  const waiting = { left: [], right: [] };
  /**
   * The second finger of a pinch, while one is under way, and how far it
   * was from the first at the last move.
   *
   * @type {{ id: number, x: number, y: number, spread: number } | null}
   */
  let pinch = null;

  const head = () => from.set(headset.position.x, headset.position.y, headset.position.z);

  /**
   * Both controllers under the head and pointing at the floor, turned with
   * it, so neither model nor ray is ever in the view. One that a press has
   * aimed is left where it is.
   */
  const park = () => {
    for (const side of /** @type {const} */ (["left", "right"])) {
      const controller = headset.controllers[side];
      if (!controller || presses[side]) {
        continue;
      }
      head();
      direction.set(side === "left" ? -0.3 : 0.3, -0.7, 0.25).applyAxisAngle(up, look.heading());
      from.add(direction);
      controller.position.set(from.x, from.y, from.z);
      turn.setFromAxisAngle(up, look.heading()).multiply(down);
      controller.quaternion.set(turn.x, turn.y, turn.z, turn.w);
    }
  };

  /** @returns {Viewport} */
  const viewport = () =>
    headset.appCanvas?.getBoundingClientRect() ?? {
      left: 0,
      top: 0,
      width: innerWidth,
      height: innerHeight,
    };

  /**
   * A controller just behind the eye with its ray through the point
   * (`x`, `y`) of the page, so the ray runs through that pixel and the
   * model is behind the near plane, out of the view.
   *
   * @param {Side} side
   * @param {number} x
   * @param {number} y
   */
  const aimThrough = (side, x, y) => {
    const controller = headset.controllers[side];
    if (!controller) {
      return;
    }
    tapDirection(x, y, viewport(), headset.fovy, direction).applyQuaternion(look.quaternion(turn));
    head().addScaledVector(direction, -0.1);
    aim.lookAt(from, to.copy(from).add(direction), up);
    turn.setFromRotationMatrix(aim);
    controller.position.set(from.x, from.y, from.z);
    controller.quaternion.set(turn.x, turn.y, turn.z, turn.w);
  };

  /**
   * Whether a press is what its controller is doing now.
   *
   * @param {Press | null | undefined} run
   * @returns {run is Press}
   */
  const isAiming = (run) => !!run && presses[run.side] === run;

  /**
   * Where on the screen the ray should run for a finger, if the finger
   * has a controller: a drag's under the finger once its trigger is
   * down, and before that, as for an undecided finger and a hold, where
   * the finger landed.
   *
   * @param {Finger | null} on
   * @returns {{ x: number, y: number } | null}
   */
  const aimedAt = (on) => {
    if (!isAiming(on?.press) || !on || on.kind === "look" || on.kind === "pinch") {
      return null;
    }
    return on.kind === "drag" && on.press?.seen ? on : on.landed;
  };

  /**
   * Put the ray of a finger that has a controller back where it runs on the
   * screen.
   *
   * @param {Finger | null} on
   */
  const reaim = (on) => {
    const at = aimedAt(on);
    if (at && on?.press) {
      aimThrough(on.press.side, at.x, at.y);
    }
  };

  /**
   * The head turned as `look` has it, the controllers parked, and an
   * undecided finger's, a hold's or a drag's ray put back where it runs on
   * the screen, which a tilt would otherwise move it off.
   */
  const applyLook = () => {
    look.quaternion(turn);
    headset.quaternion.set(turn.x, turn.y, turn.z, turn.w);
    park();
    reaim(finger);
    reaim(second);
  };
  applyLook();

  /**
   * One step of `run` later, unless the session has ended or the
   * controller has moved on to another press since.
   *
   * @param {Press} run
   * @param {() => void} then
   */
  const step = (run, then) => afterStep(() => isAiming(run) && then());

  /** @param {Press} run */
  const done = (run) =>
    step(run, () => {
      presses[run.side] = null;
      park();
      resume(run.side);
    });

  /**
   * Aim a controller through (`x`, `y`) for a finger that has landed, with
   * no button chosen yet, unless it is busy.
   *
   * @param {Side} side
   * @param {number} x
   * @param {number} y
   * @returns {Press | null}
   */
  const hold = (side, x, y) => {
    if (presses[side] || !headset.controllers[side]) {
      return null;
    }
    /** @type {Press} */
    const run = {
      side,
      button: null,
      rested: false,
      onRest: null,
      held: false,
      seen: false,
      lifted: false,
    };
    presses[side] = run;
    aimThrough(side, x, y);
    step(run, () => {
      run.rested = true;
      run.onRest?.();
    });
    return run;
  };

  /**
   * Call `then` once the ray has rested for a step where it is aimed: at
   * once if it has already. The last to ask before it has is the one called.
   *
   * @param {Press} run
   * @param {() => void} then
   */
  const whenRested = (run, then) => {
    if (run.rested) {
      then();
    } else {
      run.onRest = then;
    }
  };

  /**
   * Put `button` down where the ray rests, as soon as it has rested: the
   * trigger for a tap, a key or a drag, or the grip for a long press. It
   * stays down until the finger lets go, and for a step at the least.
   *
   * @param {Press} run
   * @param {"trigger" | "squeeze"} button
   */
  const pressDown = (run, button) => {
    run.button = button;
    whenRested(run, () => {
      // Cancelled by the browser before it went down: `letGo` parks it.
      if (!run.button) {
        return;
      }
      headset.controllers[run.side]?.updateButtonValue(run.button, 1);
      run.held = true;
      step(run, () => {
        run.seen = true;
        if (run.lifted) {
          release(run);
          return;
        }
        // Pressed where the ray rested: from here the ray is under the
        // finger, moving or not.
        reaim(finger?.press === run ? finger : second);
      });
    });
  };

  /**
   * The finger is off the screen: what its press has down comes up, and a
   * press with nothing down yet parks. Two cases are left to `pressDown`: a
   * button the app has not yet seen down, and a lift that a button is still
   * going down for.
   *
   * @param {Press} run
   * @param {boolean} cancelled Whether the browser cancelled the finger,
   *   which presses nothing that has not gone down yet.
   */
  const letGo = (run, cancelled) => {
    run.lifted = true;
    if (run.held) {
      if (run.seen) {
        release(run);
      }
    } else if (run.button === null || cancelled) {
      run.button = null;
      done(run);
    }
  };

  /**
   * The finger is a look or a pinch, which press nothing: the aim it took
   * as it landed is let go of, and the controller parks at once, free for
   * the next finger, since nothing went down that the app must see come up.
   *
   * @param {Finger} on
   */
  const unaim = (on) => {
    if (isAiming(on.press)) {
      presses[on.press.side] = null;
      park();
    }
    on.press = null;
  };

  /** @param {Press} run */
  const release = (run) => {
    if (isAiming(run) && run.button) {
      headset.controllers[run.side]?.updateButtonValue(run.button, 0);
      done(run);
    }
  };

  /**
   * A hold becomes a drag: the trigger goes down where the ray rests, and
   * the glass shows the drag. A move past `SLOP_PX` does it, and so does
   * the app's `carryHold`.
   *
   * @param {Finger} held
   */
  const carry = (held) => {
    held.kind = "drag";
    if (isAiming(held.press)) {
      pressDown(held.press, "trigger");
      loupe.drag(held.x, held.y);
    }
  };

  /**
   * Aim for a finger that has landed, or that has waited for the
   * controller, start its `HOLD_MS` clock, and press the key its ray is on
   * once it has rested there, if the finger is still undecided.
   *
   * @param {Finger} landed
   */
  const claim = (landed) => {
    const run = hold("right", landed.landed.x, landed.landed.y);
    landed.press = run;
    landed.timer = setTimeout(() => {
      if (finger === landed && landed.kind === "undecided") {
        landed.kind = "hold";
        if (run) {
          navigator.vibrate?.(HOLD_BUZZ_MS);
          haptic.tick();
          loupe.show(landed.landed.x, landed.landed.y);
        }
      }
    }, HOLD_MS);
    if (!run) {
      return;
    }
    whenRested(run, () => {
      if (finger === landed && landed.kind === "undecided" && isHandOnKey("right")) {
        clearTimeout(landed.timer);
        landed.kind = "drag";
        pressDown(run, "trigger");
      }
    });
  };

  /**
   * Aim the left controller for a second finger, and once the ray has
   * rested press the key it is on. On no key, the finger lets go of the
   * controller, and starts a pinch if it can.
   *
   * @param {Finger} landed
   * @param {boolean} [tapped] Whether it has lifted already.
   */
  const claimSecond = (landed, tapped = false) => {
    const run = hold("left", landed.landed.x, landed.landed.y);
    landed.press = run;
    if (!run) {
      startPinch(landed);
      return;
    }
    run.lifted = tapped;
    whenRested(run, () => {
      if (isHandOnKey("left")) {
        landed.kind = "drag";
        pressDown(run, "trigger");
        return;
      }
      unaim(landed);
      startPinch(landed);
      resume("left");
    });
  };

  /**
   * A second finger on no key: a pinch, if it is still down and the first
   * is undecided or looking, by as much as the two have spread since it
   * landed. It is a second finger no more either way.
   *
   * @param {Finger} on
   */
  const startPinch = (on) => {
    if (second !== on) {
      return;
    }
    second = null;
    if (finger && !pinch && (finger.kind === "undecided" || finger.kind === "look")) {
      clearTimeout(finger.timer);
      unaim(finger);
      finger.kind = "pinch";
      const { id, x, y, spread } = on;
      pinch = { id, x, y, spread };
      zoom();
    }
  };

  /** Zoom by as much as the pinch's fingers have spread since last asked. */
  const zoom = () => {
    if (!pinch || !finger) {
      return;
    }
    const spread = Math.hypot(pinch.x - finger.x, pinch.y - finger.y);
    if (spread > 0 && pinch.spread > 0) {
      const tan = (Math.tan(headset.fovy / 2) * pinch.spread) / spread;
      headset.fovy = THREE.MathUtils.clamp(2 * Math.atan(tan), MIN_FOVY, wide);
    }
    pinch.spread = spread;
  };

  /**
   * A controller is free: the first finger waiting for it takes it, a tap
   * to run its steps, or a finger still on the screen and undecided to
   * aim. One that became anything else meanwhile is dropped, and the next
   * one takes it instead.
   *
   * @param {Side} side
   */
  const resume = (side) => {
    for (let next = waiting[side].shift(); next; next = waiting[side].shift()) {
      const { finger: on, tapped } = next;
      if (side === "left") {
        if (tapped || second === on) {
          claimSecond(on, tapped);
          return;
        }
        continue;
      }
      if (tapped) {
        const run = hold("right", on.landed.x, on.landed.y);
        if (run) {
          run.lifted = true;
          pressDown(run, "trigger");
        }
        return;
      }
      if (finger === on && on.kind === "undecided") {
        claim(on);
        return;
      }
    }
  };

  const layer = document.createElement("div");
  const hud = hudSlot();
  // What a finger on the scene lands on. On iOS `hapticSwitch` lays a
  // native switch, near invisible, over it, so a touch starts on the switch,
  // and `tick` shifts the switch under the finger: at its next move, however
  // small, Safari flips it and ticks, the one tick a page there can give in
  // the middle of a touch.
  // Elsewhere it lays nothing, and `tick` does nothing.
  const surface = document.createElement("div");
  surface.style.cssText = "position:absolute;inset:0";
  layer.append(surface);
  const haptic = hapticSwitch(surface);
  const loupe = holdLoupe(() => headset.appCanvas);
  loupeHook.carry = () => {
    if (finger?.kind !== "hold" || !isAiming(finger.press)) {
      return false;
    }
    carry(finger);
    return true;
  };
  // Over IWER's canvas, which it stands at 999.
  layer.style.cssText =
    "position:fixed;inset:0;z-index:1000;touch-action:none;display:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none";
  // A long press is also how a phone starts selecting text, and on a layer
  // with none it selects the page; on Android it raises a context menu
  // too, which cancels the finger and would end every hold as it became a
  // grip. Only a touch on a button or on the page's HUD keeps its default,
  // since cancelling it would swallow the click; one anywhere else, the
  // button bar's padding and gaps included, has none to keep.
  layer.addEventListener(
    "touchstart",
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      // Nor one on what `hapticSwitch` laid over the surface, since its
      // tick needs Safari to track the switch.
      const onSwitch = !!target && target !== surface && surface.contains(target);
      if (!target?.closest("button") && !hud.contains(target) && !onSwitch) {
        event.preventDefault();
      }
    },
    { passive: false },
  );
  layer.addEventListener("contextmenu", (event) => {
    event.preventDefault();
  });

  layer.addEventListener("pointerdown", (event) => {
    if (
      event.target !== layer &&
      !(event.target instanceof Node && surface.contains(event.target))
    ) {
      return;
    }
    if (finger && second) {
      return;
    }
    const landed = /** @type {Finger} */ ({
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      landed: { x: event.clientX, y: event.clientY },
      kind: "undecided",
      spread: finger ? Math.hypot(event.clientX - finger.x, event.clientY - finger.y) : 0,
      press: null,
    });
    const side = finger ? "left" : "right";
    if (finger) {
      second = landed;
    } else {
      finger = landed;
    }
    if (presses[side]?.lifted || waiting[side].length) {
      // The last press is only finishing its steps: this finger takes the
      // controller once they are done, after any that landed before it.
      waiting[side].push({ finger: landed, tapped: false });
    } else if (side === "left") {
      claimSecond(landed);
    } else {
      claim(landed);
    }
    layer.setPointerCapture(event.pointerId);
  });
  layer.addEventListener("pointermove", (event) => {
    if (pinch && finger && (event.pointerId === pinch.id || event.pointerId === finger.id)) {
      const moved = event.pointerId === pinch.id ? pinch : finger;
      moved.x = event.clientX;
      moved.y = event.clientY;
      zoom();
      return;
    }
    if (second?.id === event.pointerId) {
      second.x = event.clientX;
      second.y = event.clientY;
      reaim(second);
      return;
    }
    if (finger?.id !== event.pointerId) {
      return;
    }
    const dx = event.clientX - finger.x;
    const dy = event.clientY - finger.y;
    finger.x = event.clientX;
    finger.y = event.clientY;
    const away = Math.hypot(finger.x - finger.landed.x, finger.y - finger.landed.y) > SLOP_PX;
    if (finger.kind === "undecided" && away) {
      finger.kind = "look";
      clearTimeout(finger.timer);
      unaim(finger);
    } else if (finger.kind === "hold" && away) {
      carry(finger);
      return;
    }
    if (finger.kind === "look") {
      look.drag(dx, dy, headset.fovy / viewport().height);
      applyLook();
    } else if (finger.kind === "drag") {
      reaim(finger);
      loupe.move(finger.x, finger.y);
    }
  });
  /** @param {PointerEvent} event */
  const lift = (event) => {
    if (second?.id === event.pointerId) {
      const on = second;
      second = null;
      const cancelled = event.type === "pointercancel";
      const queued = waiting.left.find((next) => next.finger === on);
      if (queued) {
        queued.tapped = !cancelled;
      } else if (isAiming(on.press)) {
        if (on.kind === "drag") {
          letGo(on.press, cancelled);
        } else if (cancelled) {
          unaim(on);
        } else {
          // Its ray has not rested yet: `claimSecond` presses the key, if
          // it is on one, for the step a tap takes.
          on.press.lifted = true;
        }
      }
      return;
    }
    if (pinch?.id === event.pointerId) {
      pinch = null;
      return;
    }
    if (finger && pinch && finger.id === event.pointerId) {
      // The second finger is the one left, and does nothing from here.
      finger = { ...finger, id: pinch.id };
      pinch = null;
      return;
    }
    if (finger?.id !== event.pointerId) {
      return;
    }
    clearTimeout(finger.timer);
    loupe.hide();
    if (finger.kind === "undecided" && event.type === "pointerup") {
      // A tap: the trigger, down and up where the ray rests.
      const queued = waiting.right.find((next) => next.finger === finger);
      if (queued) {
        queued.tapped = true;
      } else if (isAiming(finger.press)) {
        finger.press.lifted = true;
        pressDown(finger.press, "trigger");
      }
    } else if (isAiming(finger.press)) {
      if (finger.kind === "hold" && event.type === "pointerup") {
        // A long press: the grip, down and up.
        finger.press.lifted = true;
        pressDown(finger.press, "squeeze");
      } else {
        letGo(finger.press, event.type === "pointercancel");
      }
    }
    finger = null;
  };
  layer.addEventListener("pointerup", lift);
  layer.addEventListener("pointercancel", lift);

  if (buttons.length) {
    layer.append(buttonBar(buttons));
  }
  /** @type {XRSession | null} */
  let session = null;
  layer.append(
    topRow(
      exitButton(() => session?.end()),
      hud,
      tiltButton(look, applyLook),
    ),
  );
  // Last, so near the top of the screen, where it stands beside the finger,
  // it is drawn over the top row and the buttons rather than under them.
  // It takes no touches, so they, and the surface's switch, still get theirs.
  layer.append(loupe.element);
  document.body.append(layer);
  pageHud.set(hud);
  // The finger is the pointer: no beam from behind the eye, no cursor
  // under the fingertip (`showPointing`).
  showPointing.set(false);

  const curtain = pageCurtain();
  const started = () => {
    applyLook();
    curtain.show();
    layer.style.display = "block";
  };
  const ended = () => {
    curtain.hide();
    layer.style.display = "none";
    loupe.hide();
    if (finger) {
      clearTimeout(finger.timer);
      finger = null;
    }
    pinch = null;
    second = null;
    headset.fovy = wide;
    for (const side of /** @type {const} */ (["left", "right"])) {
      waiting[side].length = 0;
      const press = presses[side];
      if (press?.button) {
        headset.controllers[side]?.updateButtonValue(press.button, 0);
      }
      presses[side] = null;
    }
    park();
  };

  // IWER's `navigator.xr`, which `install` put there and nothing else
  // holds: the one place every session the page opens comes from, whatever
  // opens it.
  const xr = navigator.xr;
  if (xr) {
    const request = xr.requestSession.bind(xr);
    xr.requestSession = async (mode, init) => {
      const opened = await request(mode, init);
      if (mode !== "inline") {
        session = opened;
        loupe.follow(opened);
        started();
        opened.addEventListener(
          "end",
          () => {
            session = null;
            loupe.follow(null);
            ended();
          },
          { once: true },
        );
      }
      return opened;
    };
  }
}

/**
 * A crosshair on the middle of the glass's picture, on what it shows: where
 * the ray rests, or the point an app gave `focusLoupe`. Four
 * white arms edged in black, so it shows on a light scene and a dark one,
 * with a gap in the middle that leaves the aimed-at pixels to be seen.
 *
 * @param {CanvasRenderingContext2D} context
 * @param {number} size The picture's width and height, in its own pixels.
 */
function crosshair(context, size) {
  const line = size / 150;
  context.lineCap = "round";
  context.strokeStyle = "rgba(0,0,0,0.6)";
  context.lineWidth = 4 * line;
  crosshairArms(context, size);
  context.strokeStyle = "#fff";
  context.lineWidth = 2 * line;
  crosshairArms(context, size);
}

/**
 * Stroke the crosshair's four arms in the context's current style.
 *
 * @param {CanvasRenderingContext2D} context
 * @param {number} size
 */
function crosshairArms(context, size) {
  const middle = size / 2;
  const near = size * 0.03;
  const far = size * 0.11;
  context.beginPath();
  context.moveTo(middle + near, middle);
  context.lineTo(middle + far, middle);
  context.moveTo(middle - near, middle);
  context.lineTo(middle - far, middle);
  context.moveTo(middle, middle + near);
  context.lineTo(middle, middle + far);
  context.moveTo(middle, middle - near);
  context.lineTo(middle, middle - far);
  context.stroke();
}

/**
 * The magnifying glass beside a held finger, `LOUPE_PX` across, hidden until
 * a finger becomes a hold. It shows what the finger covers, larger, with a
 * crosshair where the ray rests, or on the point an app gave `focusLoupe`,
 * and stands clear of the finger (`loupePlace`). Its rim turns from the
 * hold's colour to the drag's as the hold becomes a drag and the trigger
 * goes down. How it looks, and whether every hold shows it or only one the
 * app gave a point, is the app's to set (`configureLoupe`). A phone has a
 * glass of its own, but no page can ask for it, so this copies a piece of
 * the scene's canvas after every frame of the session while it shows, and
 * none while it is hidden. It takes no touches, so the finger's own events
 * still land on the layer. The `data-state` attribute is `hold` or `drag`
 * while the finger holds, shown or not, for a test or a script that looks
 * for it; its `display` says whether it is in sight.
 *
 * @param {() => HTMLCanvasElement | undefined} scene The canvas the
 *   session draws on.
 */
function holdLoupe(scene) {
  const element = document.createElement("canvas");
  element.dataset.xrLoupe = "";
  element.style.cssText =
    `position:absolute;left:0;top:0;width:${LOUPE_PX}px;height:${LOUPE_PX}px;` +
    "box-sizing:border-box;border-radius:50%;border:3px solid;" +
    "pointer-events:none;display:none";
  const context = element.getContext("2d");
  /**
   * The point of the page the glass shows, where the ray rests, unless an
   * app points it elsewhere (`focusLoupe`).
   */
  const at = { x: 0, y: 0 };
  /** What the page shows where the scene draws nothing, as in AR. */
  let behind = "#fff";
  /** @type {XRSession | null} */
  let session = null;
  /** The session the glass has asked for a frame of, if it has. */
  /** @type {XRSession | null} */
  let painting = null;
  /** Whether the glass shows: the finger holds, and the app wants it. */
  let shown = false;
  // A layer installed over another starts with no glass.
  loupeShown.set(false);
  /**
   * Whether the hold started with its ray on something `drag()` picks up
   * with the trigger, for `auto: "draggable"`.
   */
  let onDraggable = false;

  /** @param {number} x @param {number} y */
  const place = (x, y) => {
    at.x = x;
    at.y = y;
    // Placed by `left` and `top`, not by `transform`, so the grow's
    // `scale` works about the glass's own centre.
    const corner = loupePlace(x, y, innerWidth, innerHeight);
    element.style.left = `${corner.x}px`;
    element.style.top = `${corner.y}px`;
  };

  /**
   * Copy the piece of the scene around `at` in each frame of `owner` while
   * the glass shows. It runs as one of the session's frame callbacks, after
   * the app's. A WebGL canvas keeps its picture only until the task that
   * drew it ends, and is blank to `drawImage` after that, and before the
   * app draws it is blank too. So the glass's first request must land
   * behind the app's, and then every later one does: in each frame the app
   * asks for its next before the glass's callback runs to ask for its own.
   * What shows the glass decides where its call runs: the `HOLD_MS` timer
   * runs between frames, behind the app's request, but `focusLoupe` and
   * `configureLoupe` are called from the app's frame callback, before the
   * app asks for its next frame. So the first request waits for a zero
   * timeout, which runs after the frame's callbacks are over, whatever
   * showed the glass. The frame a session that ended never ran leaves
   * `painting` on it, so the next session's glass asks for frames of its
   * own.
   *
   * @param {XRSession} owner
   */
  const paintIn = (owner) => {
    const paint = () => {
      if (painting !== owner) {
        return;
      }
      painting = null;
      if (!shown || session !== owner || !context) {
        return;
      }
      painting = owner;
      owner.requestAnimationFrame(paint);
      copy(context);
      if (element.style.display === "none") {
        reveal();
      }
    };
    painting = owner;
    setTimeout(() => {
      if (painting === owner) {
        owner.requestAnimationFrame(paint);
      }
    }, 0);
  };

  /** Where an app's world point lands on the page, for `focused`. */
  const projected = new THREE.Vector3();
  const landed = { x: 0, y: 0 };

  /**
   * The point of the page an app pointed the glass at (`focusLoupe`), a
   * world point projected through its camera onto the canvas's box, or
   * null for the ray's: none was given, or the world point is behind the
   * camera.
   *
   * @param {DOMRect} box
   */
  const focused = (box) => {
    if (!loupeFocus.set) {
      return null;
    }
    const { camera } = loupeFocus;
    if (!camera) {
      return loupeFocus;
    }
    projected.set(loupeFocus.x, loupeFocus.y, loupeFocus.z).project(camera);
    if (projected.z > 1) {
      return null;
    }
    const width = box.width || innerWidth;
    const height = box.height || innerHeight;
    landed.x = box.left + ((projected.x + 1) / 2) * width;
    landed.y = box.top + ((1 - projected.y) / 2) * height;
    return landed;
  };

  /** @param {CanvasRenderingContext2D} context */
  const copy = (context) => {
    const canvas = scene();
    const size = element.width;
    context.fillStyle = loupeLook.background ?? behind;
    context.fillRect(0, 0, size, size);
    if (canvas) {
      const box = canvas.getBoundingClientRect();
      const density = box.width > 0 ? canvas.width / box.width : 1;
      const shows = focused(box) ?? at;
      const piece = LOUPE_PX / loupeLook.zoom;
      context.drawImage(
        canvas,
        (shows.x - box.left - piece / 2) * density,
        (shows.y - box.top - piece / 2) * density,
        piece * density,
        piece * density,
        0,
        0,
        size,
        size,
      );
    }
    if (loupeLook.crosshair) {
      crosshair(context, size);
    }
  };

  /**
   * Bring the glass in line with the finger's state, the app's look and,
   * unless every hold shows it (`auto`), whether the hold started on a
   * draggable, when that is what shows it, and whether the app has given it
   * a point. It runs at every change of any of them, `focusLoupe` and
   * `configureLoupe` included, so a theme that flips restyles a glass that
   * shows, and an app's first point shows it, growing in if the look says.
   * Only a change of state or of look writes the rim and the shadow, so the
   * call an app makes in every frame writes nothing while the glass stays.
   * A glass that is to show stays out of sight until its first copy, which
   * comes a frame later (`paintIn`), so it never shows an empty ring.
   *
   * @param {boolean} restyle Whether the state or the look changed.
   */
  const update = (restyle) => {
    const state = element.dataset.state;
    const showing =
      !!state &&
      (loupeLook.auto === true ||
        (loupeLook.auto === "draggable" && onDraggable) ||
        loupeFocus.set);
    if (restyle) {
      element.style.borderColor = state === "drag" ? loupeLook.rimDrag : loupeLook.rimHold;
      element.style.boxShadow = loupeLook.shadow;
    }
    if (showing === shown) {
      return;
    }
    shown = showing;
    loupeShown.set(shown);
    if (!shown) {
      element.style.display = "none";
      return;
    }
    if (session && painting !== session) {
      paintIn(session);
    }
  };
  loupeHook.changed = update;

  /** Put the glass in sight, as its first copy lands, growing if it should. */
  const reveal = () => {
    element.style.display = "block";
    if (loupeLook.grow) {
      // Absent in jsdom, and on a browser too old for it the glass shows
      // without growing.
      element.animate?.(
        [
          { scale: 0.4, opacity: 0 },
          { scale: 1, opacity: 1 },
        ],
        { duration: 120, easing: "ease-out" },
      );
    }
  };

  return {
    element,
    /**
     * The session whose frames the glass copies, or null once it ends.
     *
     * @param {XRSession | null} opened
     */
    follow(opened) {
      session = opened;
    },
    /**
     * Show (`x`, `y`) and put the glass beside it, if the finger holds. A
     * finger on a key is a drag too, and moves no glass.
     *
     * @param {number} x
     * @param {number} y
     */
    move(x, y) {
      if (element.dataset.state) {
        place(x, y);
      }
    },
    /**
     * Show what is around (`x`, `y`) beside it, growing out of the finger so
     * the eye catches it: with `auto: true` on every hold, with
     * `"draggable"` on a hold whose ray rests on a draggable, and otherwise
     * only once the app gives a point of its own (`focusLoupe`).
     *
     * @param {number} x
     * @param {number} y
     */
    show(x, y) {
      const pixels = Math.round(LOUPE_PX * Math.min(devicePixelRatio || 1, 2));
      element.width = pixels;
      element.height = pixels;
      const page = getComputedStyle(document.body).backgroundColor;
      behind = !page || page === "transparent" || page === "rgba(0, 0, 0, 0)" ? "#fff" : page;
      place(x, y);
      // Asked once, as the finger becomes a hold, while the ray still rests
      // where it landed: from here the ray follows the finger, and what it
      // passes over decides nothing.
      onDraggable = isHandOnDraggable("right");
      element.dataset.state = "hold";
      focusLoupe(null);
      update(true);
    },
    /**
     * Show (`x`, `y`), for a hold that has become a drag, whose ray follows
     * the finger from here.
     *
     * @param {number} x
     * @param {number} y
     */
    drag(x, y) {
      place(x, y);
      element.dataset.state = "drag";
      update(true);
    },
    hide() {
      delete element.dataset.state;
      focusLoupe(null);
    },
  };
}

/**
 * The app's buttons, in a row along the bottom of the screen.
 *
 * @param {TouchButton[]} buttons
 * @returns {HTMLDivElement}
 */
function buttonBar(buttons) {
  const bar = document.createElement("div");
  bar.style.cssText =
    "position:absolute;left:0;right:0;bottom:0;display:flex;gap:8px;justify-content:center;" +
    "padding:12px 16px calc(12px + env(safe-area-inset-bottom))";
  for (const { label, code, hold = false } of buttons) {
    const button = document.createElement("button");
    button.textContent = label;
    button.style.cssText =
      "flex:1;max-width:120px;min-height:56px;border-radius:12px;border:1px solid #fff8;" +
      "background:#0008;color:#fff;font:600 16px system-ui,sans-serif;touch-action:none";
    // Down on the touch, up on the lift, so a held button is a held key.
    button.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      sendKey("keydown", code);
      if (!hold) {
        sendKey("keyup", code);
      }
    });
    if (hold) {
      const release = () => sendKey("keyup", code);
      button.addEventListener("pointerup", release);
      button.addEventListener("pointercancel", release);
    }
    bar.append(button);
  }
  return bar;
}

/**
 * A screen too short for the HUD's card at full size under the middle of the
 * top row, which would leave none of the scene's middle to see: a phone on
 * its side.
 */
const SHORT_SCREEN = "(max-height: 500px)";

/** How much smaller the HUD's card is drawn on a short screen. */
const SHORT_SCALE = 0.8;

/**
 * The row along the top of the layer, clear of the notch: **Exit** on the
 * left, **Tilt** on the right and the HUD's place between them. It lets
 * touches through where it is empty, as the place does, so that the scene
 * behind it still turns and taps.
 *
 * @param {HTMLButtonElement} exit
 * @param {HTMLDivElement} hud
 * @param {HTMLButtonElement} tilt
 * @returns {HTMLDivElement}
 */
function topRow(exit, hud, tilt) {
  const row = document.createElement("div");
  row.style.cssText =
    "position:absolute;top:calc(12px + env(safe-area-inset-top));left:16px;right:16px;" +
    "display:flex;align-items:flex-start;gap:8px;pointer-events:none";
  row.append(exit, hud, tilt);
  return row;
}

/**
 * A button in the top row.
 *
 * @returns {HTMLButtonElement}
 */
function rowButton() {
  const button = document.createElement("button");
  button.style.cssText =
    `${PAGE_HUD_BUTTON};flex:0 0 auto;padding:0 16px;font:600 16px system-ui,sans-serif;` +
    "pointer-events:auto;touch-action:manipulation";
  return button;
}

/**
 * The place the layer offers a HUD (`pageHud`): the top row's middle, between
 * **Exit** and **Tilt**, what is mounted in it centred there. On a short
 * screen it keeps to the left, right after **Exit**, so that a card hanging
 * under it leaves the middle of the view, where the app's panels usually
 * are, to the scene, and asks for the card smaller (`PAGE_HUD_SCALE`).
 *
 * It lets touches through to the layer, so its empty sides are the
 * scene's; `pageHud` says what is mounted in it takes them back.
 *
 * @returns {HTMLDivElement}
 */
function hudSlot() {
  const slot = document.createElement("div");
  slot.style.cssText =
    "flex:1 1 0;min-width:0;display:flex;flex-direction:column;gap:8px;pointer-events:none";
  const short = window.matchMedia(SHORT_SCREEN);
  const fit = () => {
    slot.style.alignItems = short.matches ? "flex-start" : "center";
    slot.style.setProperty(PAGE_HUD_SCALE, short.matches ? `${SHORT_SCALE}` : "1");
  };
  fit();
  short.addEventListener("change", fit);
  return slot;
}

/**
 * **Exit**: ends the session. The page's own button for that is under the
 * layer, which covers the whole screen while a session is up.
 *
 * @param {() => void} exit
 * @returns {HTMLButtonElement}
 */
function exitButton(exit) {
  const button = rowButton();
  button.textContent = "Exit";
  button.addEventListener("click", exit);
  return button;
}

/**
 * The button that turns tilt on and off, and the listener it puts on the
 * window for the phone's readings while it is on. Off to start with: iOS
 * hands a page the readings only once a tap has asked for them, and a phone
 * that turns the view before the player asks is a surprise everywhere else.
 * A refusal leaves the button saying so, and the next tap asks again.
 *
 * @param {Look} look
 * @param {() => void} applyLook
 * @returns {HTMLButtonElement}
 */
function tiltButton(look, applyLook) {
  const button = rowButton();
  const phone = new THREE.Quaternion();
  let on = false;
  const show = () => {
    button.textContent = on ? "Tilt on" : "Tilt off";
    button.setAttribute("aria-pressed", String(on));
  };
  show();

  /** @param {DeviceOrientationEvent} event */
  const read = (event) => {
    const { alpha, beta, gamma } = event;
    // A browser with the event and no sensor sends nulls.
    if (alpha === null || beta === null || gamma === null) {
      return;
    }
    look.tilt(deviceQuaternion(alpha, beta, gamma, screen.orientation?.angle ?? 0, phone));
    applyLook();
  };
  const start = () => {
    on = true;
    window.addEventListener("deviceorientation", read);
    show();
  };
  const stop = () => {
    on = false;
    window.removeEventListener("deviceorientation", read);
    look.untilt();
    applyLook();
    show();
  };
  const refused = () => {
    button.textContent = "Tilt refused";
  };

  // A click, not a pointerdown: iOS counts a click as the tap a permission
  // request has to come from.
  button.addEventListener("click", () => {
    if (on) {
      stop();
      return;
    }
    const orientation = /** @type {OrientationPermission | undefined} */ (
      window.DeviceOrientationEvent
    );
    const ask = orientation?.requestPermission;
    if (!ask) {
      start();
      return;
    }
    ask.call(orientation).then((answer) => (answer === "granted" ? start() : refused()), refused);
  });
  return button;
}
