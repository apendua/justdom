import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { setupJsdom } from "@apendua/jsdom-env";
import * as THREE from "three";
import {
  draggableHands,
  keyHands,
  PAGE_HUD_SCALE,
  pageHud,
  showPointing,
} from "justdom-three/page";
import {
  HOLD_BUZZ_MS,
  HOLD_MS,
  LOUPE_PX,
  Look,
  MIN_FOVY,
  PITCH_LIMIT,
  SLOP_PX,
  START_PITCH,
  STEP_FRAMES,
  deviceQuaternion,
  installTouch,
  loupePlace,
  tapDirection,
} from "./touch.js";
import { backdropColor } from "./session.js";
import {
  LOUPE_RIM,
  LOUPE_SHADOW,
  LOUPE_ZOOM,
  carryHold,
  configureLoupe,
  focusLoupe,
  loupeShown,
} from "./loupe.js";

/**
 * @param {number} actual
 * @param {number} expected
 * @param {string} [message]
 */
function near(actual, expected, message) {
  assert.ok(Math.abs(actual - expected) < 1e-6, message ?? `${actual} is not ${expected}`);
}

const viewport = { left: 0, top: 0, width: 400, height: 800 };
const fovy = Math.PI / 2;

describe("tapDirection", () => {
  it("sends a tap in the middle straight ahead", () => {
    const d = tapDirection(200, 400, viewport, fovy, new THREE.Vector3());
    near(d.x, 0);
    near(d.y, 0);
    near(d.z, -1);
  });

  it("sends a tap on the top edge half the vertical field above ahead", () => {
    const d = tapDirection(200, 0, viewport, fovy, new THREE.Vector3());
    near(Math.atan2(d.y, -d.z), fovy / 2);
  });

  it("widens the horizontal field by the aspect, not the vertical one", () => {
    // Half as wide as tall: the right edge is at half the top edge's tangent.
    const d = tapDirection(400, 400, viewport, fovy, new THREE.Vector3());
    near(d.x / -d.z, 0.5 * Math.tan(fovy / 2));
  });

  it("measures from the viewport's corner, not the page's", () => {
    const shifted = { ...viewport, left: 100, top: 50 };
    const d = tapDirection(300, 450, shifted, fovy, new THREE.Vector3());
    near(d.z, -1);
  });
});

/** @param {THREE.Quaternion} q */
const aheadOf = (q) => new THREE.Vector3(0, 0, -1).applyQuaternion(q);
/** @param {THREE.Quaternion} q */
const rightOf = (q) => new THREE.Vector3(1, 0, 0).applyQuaternion(q);
/** @param {Look} look */
const turned = (look) => look.quaternion(new THREE.Quaternion());
/** @param {Look} look */
const pitchOf = (look) => new THREE.Euler().setFromQuaternion(turned(look), "YXZ").x;

describe("Look", () => {
  it("starts looking down at a table", () => {
    const look = new Look();
    assert.equal(look.yaw, 0);
    assert.equal(look.pitch, START_PITCH);
  });

  it("starts where it is told to", () => {
    assert.equal(new Look(0.2).pitch, 0.2);
  });

  it("turns the head left for a drag to the right, and up for a drag down", () => {
    const look = new Look();
    look.drag(10, 10, 0.01);
    near(look.yaw, 0.1);
    near(look.pitch, START_PITCH + 0.1);
    // Ahead, turned left, is towards -x.
    assert.ok(aheadOf(turned(look)).x < 0);
  });

  it("never tips past the limit either way", () => {
    const look = new Look();
    look.drag(0, 10_000, 0.01);
    assert.equal(look.pitch, PITCH_LIMIT);
    look.drag(0, -20_000, 0.01);
    assert.equal(look.pitch, -PITCH_LIMIT);
  });

  it("does not roll the head", () => {
    const look = new Look();
    look.drag(123, -45, 0.01);
    near(rightOf(turned(look)).y, 0);
  });
});

/**
 * A phone held `beta` degrees up from flat, facing `alpha`, in portrait.
 *
 * @param {number} alpha
 * @param {number} beta
 * @param {number} [gamma]
 * @param {number} [screenAngle]
 */
const held = (alpha, beta, gamma = 0, screenAngle = 0) =>
  deviceQuaternion(alpha, beta, gamma, screenAngle, new THREE.Quaternion());

describe("deviceQuaternion", () => {
  it("looks at the floor out of a phone lying face up", () => {
    near(aheadOf(held(0, 0)).y, -1);
  });

  it("looks at the horizon out of a phone held upright", () => {
    const q = held(0, 90);
    near(aheadOf(q).z, -1);
    near(rightOf(q).x, 1);
  });

  it("turns left with the phone turned left about the vertical", () => {
    near(aheadOf(held(30, 90)).x, -Math.sin(Math.PI / 6));
  });

  it("keeps the picture upright on a phone turned sideways", () => {
    // Upright, facing -z, turned a quarter anticlockwise so its top points
    // to -x: `alpha` turns the top that way and `gamma` stands the phone up
    // on its right edge. The screen turns its picture back to match.
    for (const q of [held(90, 0, -90, 90), held(-90, 0, 90, 270)]) {
      near(aheadOf(q).z, -1);
      near(rightOf(q).x, 1);
    }
  });
});

describe("Look with tilt", () => {
  it("moves nothing on the first reading, however the phone is held", () => {
    const look = new Look();
    const before = turned(look);
    // Turned, tipped and rolled, as a hand holds it.
    look.tilt(held(123, 50, 20));
    near(turned(look).angleTo(before), 0);
  });

  it("turns the head by as much as the phone turns from there", () => {
    const look = new Look();
    look.tilt(held(10, 60));
    look.tilt(held(40, 60));
    near(look.heading(), Math.PI / 6);
    look.tilt(held(40, 70));
    near(pitchOf(look), START_PITCH + (10 * Math.PI) / 180);
  });

  it("rolls the head with the phone", () => {
    const look = new Look();
    look.tilt(held(0, 60, 15));
    look.tilt(held(0, 60, 35));
    assert.ok(Math.abs(rightOf(turned(look)).y) > 0.1);
    // Back to how it was held when tilt went on, and the head is level.
    look.tilt(held(0, 60, 15));
    near(rightOf(turned(look)).y, 0);
  });

  it("adds a drag to the phone's turn", () => {
    const look = new Look();
    look.tilt(held(0, 60));
    look.tilt(held(30, 60));
    look.drag(10, 0, 0.01);
    near(look.heading(), Math.PI / 6 + 0.1);
  });

  it("leaves the head where it was when tilt goes off", () => {
    const look = new Look();
    // Rolled when tilt goes on and still rolled as much when it goes off.
    look.tilt(held(0, 60, 20));
    look.tilt(held(30, 60, 20));
    const before = turned(look);
    look.untilt();
    near(turned(look).angleTo(before), 0);
    // And the drag turns it from there, as before tilt.
    look.drag(10, 0, 0.01);
    near(look.heading(), Math.PI / 6 + 0.1);
  });

  it("starts from where the head is when tilt goes on again", () => {
    const look = new Look();
    look.tilt(held(0, 60));
    look.tilt(held(30, 60));
    look.untilt();
    const before = turned(look);
    look.tilt(held(-50, 80, -25));
    near(turned(look).angleTo(before), 0);
  });

  it("never tips past the limit, from the phone or the drag", () => {
    const look = new Look();
    // Held low, 70 degrees under the horizon, for a table.
    look.tilt(held(0, 20));
    // Up 115 degrees from there, which would put the head 89 degrees up.
    look.tilt(held(0, 135));
    near(pitchOf(look), PITCH_LIMIT);
    // A drag down at the limit does not store a tip the phone has to undo.
    look.tilt(held(0, 20));
    look.drag(0, 10_000, 0.01);
    look.drag(0, -0.1, 1);
    near(pitchOf(look), PITCH_LIMIT - 0.1);
  });
});

/**
 * A vector or quaternion as IWER keeps them: plain fields and `set`.
 *
 * @param {number[]} values
 */
function fields(...values) {
  const [x = 0, y = 0, z = 0, w = 1] = values;
  return {
    x,
    y,
    z,
    w,
    /** @param {number[]} next */
    set(...next) {
      [this.x, this.y, this.z, this.w = this.w] = next;
    },
  };
}

/** A controller that records its button changes, as `trigger 1`. */
function controller() {
  return {
    position: fields(),
    quaternion: fields(),
    /** @type {string[]} */
    buttons: [],
    /**
     * @param {string} button
     * @param {number} value
     */
    updateButtonValue(button, value) {
      this.buttons.push(`${button} ${value}`);
    },
  };
}

/** The parts of IWER's `XRDevice` the touch layer uses. */
function fakeHeadset() {
  return {
    ipd: 0.063,
    fovy,
    position: fields(0, 1.6, 0),
    quaternion: fields(),
    controllers: { left: controller(), right: controller() },
    appCanvas: undefined,
  };
}

/** @typedef {ReturnType<typeof fakeHeadset>} FakeHeadset */

/** @param {{ x: number, y: number, z: number, w: number }} q */
const quaternion = ({ x, y, z, w }) => new THREE.Quaternion(x, y, z, w);

/** The frames requested and not yet run. */
/** @type {FrameRequestCallback[]} */
let frameQueue = [];

/**
 * Run `count` frames.
 *
 * @param {number} count
 */
function frames(count) {
  for (let i = 0; i < count; i++) {
    const due = frameQueue;
    frameQueue = [];
    for (const callback of due) {
      callback(0);
    }
  }
}

/** The session the fake `navigator.xr` opened last. */
/** @type {EventTarget | null} */
let session = null;

describe("installTouch", () => {
  /** @type {FakeHeadset} */
  let headset;
  /** @type {HTMLElement} */
  let layer;
  /** Whether the screen is as short as a phone on its side. */
  let shortScreen = false;

  /**
   * @param {import("./touch.js").TouchOptions} [options]
   */
  function install(options) {
    headset = fakeHeadset();
    installTouch(/** @type {any} */ (headset), options);
    layer = /** @type {HTMLElement} */ (document.body.lastElementChild);
  }

  async function startSession() {
    await navigator.xr?.requestSession("immersive-vr");
  }

  /**
   * @param {string} type
   * @param {number} x
   * @param {number} y
   * @param {number} [id]
   * @param {EventTarget} [on] What the touch lands on: the layer, unless
   *   something lies over it.
   */
  function finger(type, x, y, id = 1, on = layer) {
    on.dispatchEvent(
      new PointerEvent(type, {
        pointerId: id,
        pointerType: "touch",
        isPrimary: id === 1,
        clientX: x,
        clientY: y,
        bubbles: true,
      }),
    );
  }

  /** Where the right controller's ray points. */
  const rightRay = () => aheadOf(quaternion(headset.controllers.right.quaternion));

  /** Where the head looks. */
  const headAhead = () => aheadOf(quaternion(headset.quaternion));

  /** Where the right controller's ray points, as the head sees it. */
  const rayFromHead = () => rightRay().applyQuaternion(quaternion(headset.quaternion).invert());

  /**
   * A finger moved a pixel off (`x`, `y`) and back, a dozen times: twice
   * `SLOP_PX` travelled, never more than a pixel from where it started.
   *
   * @param {number} x
   * @param {number} y
   */
  function jitter(x, y) {
    for (let i = 0; i < SLOP_PX; i += 1) {
      finger("pointermove", x + 1, y);
      finger("pointermove", x, y);
    }
  }

  /**
   * The phone held as `alpha`, `beta`, turning **Tilt** on first if it is
   * off.
   *
   * @param {number} alpha
   * @param {number} beta
   */
  function tilt(alpha, beta) {
    const button = [...layer.querySelectorAll("button")].find((b) =>
      b.textContent?.startsWith("Tilt"),
    );
    if (button?.textContent === "Tilt off") {
      button.click();
    }
    window.dispatchEvent(
      Object.assign(new window.Event("deviceorientation"), { alpha, beta, gamma: 0 }),
    );
  }

  /** Whether the right controller is parked: under the head, pointing down. */
  const rightParked = () => rightRay().y < -0.99 && headset.controllers.right.position.y < 1.6;

  /**
   * The hold's magnifying glass, if it shows: its state and the corner it
   * stands at.
   */
  const glass = () => {
    const element = /** @type {HTMLElement} */ (layer.querySelector("[data-xr-loupe]"));
    if (element.style.display === "none") {
      return null;
    }
    return {
      state: element.dataset.state,
      x: parseFloat(element.style.left),
      y: parseFloat(element.style.top),
    };
  };

  /** The colour of the glass's rim. */
  const rim = () =>
    /** @type {HTMLElement} */ (layer.querySelector("[data-xr-loupe]")).style.borderColor;

  /**
   * The glass as it shows the point (`x`, `y`) in `state`.
   *
   * @param {string} state
   * @param {number} x
   * @param {number} y
   */
  const showing = (state, x, y) => ({
    state,
    ...loupePlace(x, y, viewport.width, viewport.height),
  });

  beforeEach(async () => {
    setupJsdom();
    Object.assign(globalThis, {
      KeyboardEvent: window.KeyboardEvent,
      innerWidth: viewport.width,
      innerHeight: viewport.height,
      devicePixelRatio: 1,
      getComputedStyle: window.getComputedStyle.bind(window),
      screen: { orientation: { angle: 0 } },
      requestAnimationFrame: (/** @type {FrameRequestCallback} */ callback) =>
        frameQueue.push(callback),
    });
    shortScreen = false;
    Object.assign(window, {
      matchMedia: (/** @type {string} */ query) => ({
        matches: query === "(max-height: 500px)" && shortScreen,
        addEventListener: () => {},
      }),
    });
    frameQueue = [];
    session = null;
    Object.defineProperty(navigator, "xr", {
      configurable: true,
      value: {
        requestSession: async (/** @type {XRSessionMode} */ mode) => {
          const opened = Object.assign(new window.EventTarget(), {
            mode,
            requestAnimationFrame: (/** @type {FrameRequestCallback} */ callback) =>
              frameQueue.push(callback),
            end: async () => {
              opened.dispatchEvent(new window.Event("end"));
            },
          });
          session = opened;
          return session;
        },
      },
    });
    mock.timers.enable({ apis: ["setTimeout"] });
  });

  afterEach(() => {
    mock.timers.reset();
    configureLoupe();
    showPointing.set(true);
  });

  it("draws one eye, at the head", () => {
    install();
    assert.equal(headset.ipd, 0);
  });

  it("has the scene draw no beam and no cursor, the finger being the pointer", () => {
    assert.equal(showPointing.get(), true);
    install();
    assert.equal(showPointing.get(), false);
  });

  it("turns the head to the pitch it is given, and parks both controllers", () => {
    install({ pitch: 0.3 });
    near(Math.asin(headAhead().y), 0.3);
    assert.ok(rightParked());
    assert.ok(aheadOf(quaternion(headset.controllers.left.quaternion)).y < -0.99);
  });

  it("is up only while a session is", async () => {
    install();
    assert.equal(layer.style.display, "none");
    await startSession();
    assert.equal(layer.style.display, "block");
    session?.dispatchEvent(new Event("end"));
    assert.equal(layer.style.display, "none");
  });

  describe("the curtain round the canvas", () => {
    const curtain = () =>
      /** @type {HTMLElement | null} */ (document.querySelector("[data-xr-curtain]"));
    const root = () => document.documentElement.style;

    afterEach(() => backdropColor.set(null));

    it("covers the page past both ends of the window, only while a session is", async () => {
      install();
      assert.equal(curtain(), null);
      root().backgroundColor = "red";

      await startSession();
      // Not fixed: Safari cuts what is at the window's edges.
      assert.equal(curtain()?.style.position, "absolute");
      assert.equal(curtain()?.style.top, "-200px");
      assert.equal(root().backgroundColor, "rgb(0, 0, 0)");

      session?.dispatchEvent(new window.Event("end"));
      assert.equal(curtain(), null);
      assert.equal(root().backgroundColor, "red");
    });

    it("is the backdrop's colour, and changes with it", async () => {
      install();
      backdropColor.set("rgb(57, 65, 79)");
      await startSession();
      assert.equal(curtain()?.style.backgroundColor, "rgb(57, 65, 79)");
      assert.equal(root().backgroundColor, "rgb(57, 65, 79)");
      backdropColor.set("rgb(1, 2, 3)");
      assert.equal(curtain()?.style.backgroundColor, "rgb(1, 2, 3)");
    });

    it("colours the body too, whose colour Safari takes before the root's", async () => {
      install();
      document.body.style.backgroundColor = "red";
      backdropColor.set("rgb(57, 65, 79)");
      await startSession();
      assert.equal(document.body.style.backgroundColor, "rgb(57, 65, 79)");
      session?.dispatchEvent(new window.Event("end"));
      assert.equal(document.body.style.backgroundColor, "red");
    });

    it("stays over the window as the page scrolls under it", async () => {
      install();
      await startSession();
      Object.defineProperty(window, "scrollY", { configurable: true, value: 1000 });
      window.dispatchEvent(new window.Event("scroll"));
      assert.equal(curtain()?.style.top, "800px");
    });
  });

  it("ends the session with Exit, whose own button the layer covers", async () => {
    install();
    await startSession();
    const exit = [...layer.querySelectorAll("button")].find((b) => b.textContent === "Exit");
    assert.ok(exit);
    exit.click();
    assert.equal(layer.style.display, "none");
    // The next session gets its own Exit.
    await startSession();
    exit.click();
    assert.equal(layer.style.display, "none");
  });

  it("keeps a long press on it from selecting the page or opening a menu", async () => {
    install();
    await startSession();
    const touch = new Event("touchstart", { bubbles: true, cancelable: true });
    layer.dispatchEvent(touch);
    assert.equal(touch.defaultPrevented, true);
    const menu = new Event("contextmenu", { bubbles: true, cancelable: true });
    layer.dispatchEvent(menu);
    assert.equal(menu.defaultPrevented, true);
    // Its buttons still get their clicks.
    const exit = [...layer.querySelectorAll("button")].find((b) => b.textContent === "Exit");
    const onButton = new Event("touchstart", { bubbles: true, cancelable: true });
    assert.ok(exit);
    exit.dispatchEvent(onButton);
    assert.equal(onButton.defaultPrevented, false);
  });

  it("keeps a long press between the bar's buttons from selecting the page", async () => {
    install({ buttons: [{ label: "Throw", code: "Space" }] });
    await startSession();
    const bar = [...layer.querySelectorAll("button")].find(
      (b) => b.textContent === "Throw",
    )?.parentElement;
    assert.ok(bar);
    assert.notEqual(bar, layer);
    const touch = new Event("touchstart", { bubbles: true, cancelable: true });
    bar.dispatchEvent(touch);
    assert.equal(touch.defaultPrevented, true);
  });

  describe("the place it offers a HUD", () => {
    /** The HUD's place, with a card mounted in it as a HUD would mount one. */
    function mountCard() {
      const slot = pageHud.get();
      assert.ok(slot, "offered");
      const card = document.createElement("div");
      card.style.pointerEvents = "auto";
      slot.append(card);
      return { slot, card };
    }

    it("is the top row's middle, between Exit and Tilt, what it holds centred", () => {
      // Goes red with the place centred on the screen, which on a narrow
      // phone put the chip under Tilt, where a tap on it pressed Tilt.
      install();
      const { slot } = mountCard();
      const row = slot.parentElement;
      assert.ok(row && row !== layer);
      assert.deepEqual(
        [...row.children].map((child) => child.textContent || "place"),
        ["Exit", "place", "Tilt off"],
      );
      assert.equal(slot.style.flexGrow, "1");
      assert.equal(parseFloat(slot.style.minWidth), 0);
      assert.equal(slot.style.alignItems, "center");
      assert.equal(slot.style.getPropertyValue(PAGE_HUD_SCALE), "1");
      assert.equal(row.style.pointerEvents, "none", "the row's gaps are the scene's");
      assert.equal(slot.style.pointerEvents, "none", "and so are the place's empty sides");
    });

    it("keeps left and asks for a smaller card on a short screen", () => {
      shortScreen = true;
      install();
      const { slot } = mountCard();
      assert.equal(slot.style.alignItems, "flex-start");
      assert.equal(slot.style.getPropertyValue(PAGE_HUD_SCALE), "0.8");
    });

    it("leaves a touch on what is mounted in it to the page", async () => {
      // Goes red with the layer cancelling the touch, which swallows the
      // click a card's switch is pressed with, or taking the finger as one
      // on the scene, which aims the controller through the card.
      install({ pitch: 0 });
      await startSession();
      const { card } = mountCard();
      const touch = new Event("touchstart", { bubbles: true, cancelable: true });
      card.dispatchEvent(touch);
      assert.equal(touch.defaultPrevented, false);
      for (const type of ["pointerdown", "pointerup"]) {
        card.dispatchEvent(
          new PointerEvent(type, {
            pointerId: 1,
            pointerType: "touch",
            isPrimary: true,
            clientX: 200,
            clientY: 100,
            bubbles: true,
          }),
        );
      }
      frames(STEP_FRAMES * 4);
      assert.ok(rightParked(), "the controller never aimed");
      assert.deepEqual(headset.controllers.right.buttons, [], "and pressed nothing");
    });
  });

  it("stays down for an inline session", async () => {
    install();
    await navigator.xr?.requestSession("inline");
    assert.equal(layer.style.display, "none");
  });

  describe("a tap", () => {
    beforeEach(async () => {
      install({ pitch: 0 });
      await startSession();
    });

    it("aims the right controller through the tapped pixel", () => {
      finger("pointerdown", 200, 0);
      finger("pointerup", 200, 0);
      // The top edge, half the field of view above the level head.
      near(Math.asin(rightRay().y), fovy / 2);
      near(rightRay().x, 0);
    });

    it("pulls the trigger a step later, lets it go a step after, then parks", () => {
      finger("pointerdown", 200, 400);
      finger("pointerup", 200, 400);
      const right = headset.controllers.right;
      frames(STEP_FRAMES);
      assert.deepEqual(right.buttons, ["trigger 1"]);
      frames(STEP_FRAMES);
      assert.deepEqual(right.buttons, ["trigger 1", "trigger 0"]);
      assert.ok(!rightParked());
      frames(STEP_FRAMES);
      assert.ok(rightParked());
    });

    it("waits for the last one still running, then runs through its own pixel", () => {
      finger("pointerdown", 200, 400);
      finger("pointerup", 200, 400);
      frames(1);
      finger("pointerdown", 200, 0);
      finger("pointerup", 200, 0);
      // Still aimed through the first tap's pixel.
      near(rightRay().y, 0);
      frames(3 * STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, ["trigger 1", "trigger 0"]);
      near(Math.asin(rightRay().y), fovy / 2);
      frames(3 * STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, [
        "trigger 1",
        "trigger 0",
        "trigger 1",
        "trigger 0",
      ]);
      assert.ok(rightParked());
    });

    it("waits no longer than the session", () => {
      finger("pointerdown", 200, 400);
      finger("pointerup", 200, 400);
      frames(1);
      finger("pointerdown", 200, 0);
      finger("pointerup", 200, 0);
      session?.dispatchEvent(new Event("end"));
      frames(6 * STEP_FRAMES);
      assert.ok(!headset.controllers.right.buttons.includes("trigger 1"), "nothing went down");
      assert.ok(rightParked());
    });

    it("is not a tap once the finger has moved past the slop", () => {
      finger("pointerdown", 200, 400);
      finger("pointermove", 200 + SLOP_PX + 1, 400);
      finger("pointerup", 200 + SLOP_PX + 1, 400);
      frames(3 * STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, []);
      assert.ok(rightParked());
    });

    it("is dropped when the session ends", () => {
      finger("pointerdown", 200, 400);
      finger("pointerup", 200, 400);
      frames(STEP_FRAMES);
      session?.dispatchEvent(new Event("end"));
      frames(3 * STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, ["trigger 1", "trigger 0"]);
      assert.ok(rightParked());
    });

    it("is still a tap after the finger jitters in place past the slop's length", () => {
      finger("pointerdown", 200, 400);
      jitter(200, 400);
      finger("pointerup", 200, 400);
      frames(STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, ["trigger 1"]);
      near(headAhead().x, 0);
    });

    it("is not a tap when the browser cancels the touch", () => {
      finger("pointerdown", 200, 400);
      finger("pointercancel", 200, 400);
      frames(3 * STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, []);
    });
  });

  describe("on iOS", () => {
    beforeEach(() => {
      // The emulated headset's user agent, as IWER leaves it before the
      // layer is built, and a switch the browser knows, as Safari 17.4 and
      // later do: the switch goes by the second alone.
      Object.defineProperty(navigator, "userAgent", {
        configurable: true,
        value:
          "Mozilla/5.0 (X11; Linux x86_64; Quest 3) OculusBrowser/33.0 Chrome/126.0 VR Safari/537.36",
      });
      Object.defineProperty(window.HTMLInputElement.prototype, "switch", {
        configurable: true,
        get() {
          return this.hasAttribute("switch");
        },
      });
    });

    afterEach(() => {
      delete (/** @type {any} */ (window.HTMLInputElement.prototype).switch);
      delete (/** @type {any} */ (navigator).userAgent);
    });

    const haptic = () =>
      /** @type {HTMLInputElement} */ (layer.querySelector("[data-haptic-switch] input[switch]"));

    it("lays a switch over the scene, under the buttons and the glass", async () => {
      install();
      await startSession();
      assert.ok(haptic(), "the switch is there");
      const order = [...layer.children];
      const surface = order.findIndex((child) => child.contains(haptic()));
      const glassAt = order.findIndex((child) => child.matches("[data-xr-loupe]"));
      const exit = [...layer.querySelectorAll("button")].find((b) => b.textContent === "Exit");
      const exitAt = order.findIndex((child) => exit && child.contains(exit));
      assert.ok(surface < glassAt && surface < exitAt, "drawn first, so the rest sit over it");
      assert.equal(glassAt, order.length - 1, "the glass over everything, the top row too");
    });

    it("takes a finger that lands on the switch as one on the scene", async () => {
      install({ pitch: 0 });
      await startSession();
      finger("pointerdown", 200, 400, 1, haptic());
      assert.ok(!rightParked());
      near(rightRay().y, 0);
      mock.timers.tick(HOLD_MS);
      frames(1);
      assert.equal(glass()?.state, "hold");
      finger("pointerup", 200, 400, 1, haptic());
      frames(2 * STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, ["squeeze 1", "squeeze 0"]);
    });

    it("keeps the switch's own events from the page", async () => {
      install();
      await startSession();
      /** @type {string[]} */
      const heard = [];
      for (const type of ["click", "input", "change"]) {
        document.addEventListener(type, () => heard.push(type));
      }
      haptic().click();
      assert.deepEqual(heard, []);
    });

    it("leaves a touch on the switch to Safari, which ticks it", async () => {
      install();
      await startSession();
      const touch = new Event("touchstart", { bubbles: true, cancelable: true });
      haptic().dispatchEvent(touch);
      assert.equal(touch.defaultPrevented, false);
    });
  });

  describe("off iOS", () => {
    it("lays no switch, and a finger on the scene still drives the ray", async () => {
      install({ pitch: 0 });
      await startSession();
      assert.equal(layer.querySelector("input"), null);
      const surface = /** @type {HTMLElement} */ (layer.firstElementChild);
      finger("pointerdown", 200, 400, 1, surface);
      assert.ok(!rightParked());
      const touch = new Event("touchstart", { bubbles: true, cancelable: true });
      surface.dispatchEvent(touch);
      assert.equal(touch.defaultPrevented, true, "and its long press selects nothing");
    });
  });

  describe("a look", () => {
    beforeEach(async () => {
      install({ pitch: 0 });
      await startSession();
    });

    it("turns the head with the finger and presses nothing", () => {
      finger("pointerdown", 200, 400);
      finger("pointermove", 260, 400);
      // A drag right turns the head left, towards -x.
      assert.ok(headAhead().x < 0);
      mock.timers.tick(HOLD_MS);
      finger("pointerup", 260, 400);
      frames(3 * STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, []);
      assert.ok(rightParked());
    });
  });

  describe("a hold", () => {
    beforeEach(async () => {
      install({ pitch: 0 });
      await startSession();
    });

    it("buzzes the phone once, as it becomes a hold, and not for a tap or a look", () => {
      /** @type {unknown[]} */
      const buzzes = [];
      Object.defineProperty(navigator, "vibrate", {
        configurable: true,
        value: (/** @type {number} */ ms) => buzzes.push(ms),
      });
      finger("pointerdown", 200, 400);
      finger("pointerup", 200, 400);
      frames(3 * STEP_FRAMES);
      finger("pointerdown", 200, 400);
      finger("pointermove", 200 + 2 * SLOP_PX, 400);
      mock.timers.tick(HOLD_MS);
      finger("pointerup", 200 + 2 * SLOP_PX, 400);
      assert.deepEqual(buzzes, []);
      finger("pointerdown", 200, 400);
      mock.timers.tick(HOLD_MS - 1);
      assert.deepEqual(buzzes, []);
      mock.timers.tick(1);
      assert.deepEqual(buzzes, [HOLD_BUZZ_MS]);
      finger("pointermove", 200 + 2 * SLOP_PX, 400);
      finger("pointerup", 200 + 2 * SLOP_PX, 400);
      assert.deepEqual(buzzes, [HOLD_BUZZ_MS]);
      delete (/** @type {any} */ (navigator).vibrate);
    });

    it("buzzes for a hold that waited for the controller once it has it", () => {
      /** @type {unknown[]} */
      const buzzes = [];
      Object.defineProperty(navigator, "vibrate", {
        configurable: true,
        value: (/** @type {number} */ ms) => buzzes.push(ms),
      });
      finger("pointerdown", 200, 400);
      finger("pointerup", 200, 400);
      frames(1);
      finger("pointerdown", 200, 400);
      mock.timers.tick(HOLD_MS);
      assert.deepEqual(buzzes, [], "not while the tap still has the controller");
      frames(3 * STEP_FRAMES);
      assert.deepEqual(buzzes, [], "its clock starts once it has the controller");
      mock.timers.tick(HOLD_MS);
      assert.deepEqual(buzzes, [HOLD_BUZZ_MS]);
      delete (/** @type {any} */ (navigator).vibrate);
    });

    it("puts up a glass beside where it landed as it becomes a hold, and not for a tap or a look", () => {
      finger("pointerdown", 200, 400);
      assert.equal(glass(), null);
      finger("pointerup", 200, 400);
      frames(3 * STEP_FRAMES);
      finger("pointerdown", 200, 400);
      finger("pointermove", 200 + 2 * SLOP_PX, 400);
      mock.timers.tick(HOLD_MS);
      frames(1);
      assert.equal(glass(), null, "not for a look");
      finger("pointerup", 200 + 2 * SLOP_PX, 400);
      finger("pointerdown", 210, 300);
      mock.timers.tick(HOLD_MS - 1);
      assert.equal(glass(), null);
      mock.timers.tick(1);
      assert.equal(glass(), null, "out of sight until its first copy");
      frames(1);
      assert.deepEqual(glass(), showing("hold", 210, 300));
      assert.equal(rim(), LOUPE_RIM.hold);
      jitter(210, 300);
      assert.deepEqual(glass(), showing("hold", 210, 300), "stays put within the slop");
    });

    it("shows the finger and follows it once the hold drags", () => {
      finger("pointerdown", 200, 400);
      mock.timers.tick(HOLD_MS);
      frames(1);
      finger("pointermove", 200 + 2 * SLOP_PX, 400);
      assert.deepEqual(glass(), showing("drag", 200 + 2 * SLOP_PX, 400));
      assert.equal(rim(), LOUPE_RIM.drag, "its rim turns as the trigger goes down");
      finger("pointermove", 100, 50);
      assert.deepEqual(glass(), showing("drag", 100, 50), "beside it, near the top");
      finger("pointerup", 100, 500);
      assert.equal(glass(), null);
    });

    it("takes the glass away as a long press lifts, as the browser cancels it, and at the end", () => {
      finger("pointerdown", 200, 400);
      mock.timers.tick(HOLD_MS);
      frames(1);
      finger("pointerup", 200, 400);
      assert.equal(glass(), null, "lifted");
      frames(3 * STEP_FRAMES);
      finger("pointerdown", 200, 400);
      mock.timers.tick(HOLD_MS);
      frames(1);
      finger("pointercancel", 200, 400);
      assert.equal(glass(), null, "cancelled");
      frames(3 * STEP_FRAMES);
      finger("pointerdown", 200, 400);
      mock.timers.tick(HOLD_MS);
      frames(1);
      assert.ok(glass());
      session?.dispatchEvent(new Event("end"));
      assert.equal(glass(), null, "session over");
    });

    it("puts up the glass for a hold that waited only once it has the controller", () => {
      finger("pointerdown", 200, 400);
      finger("pointerup", 200, 400);
      frames(1);
      finger("pointerdown", 200, 400);
      mock.timers.tick(HOLD_MS);
      frames(1);
      frames(3 * STEP_FRAMES);
      assert.equal(glass(), null);
      mock.timers.tick(HOLD_MS);
      frames(1);
      assert.equal(glass()?.state, "hold");
    });

    it("looks as the app says, and changes as it shows", () => {
      const element = /** @type {HTMLElement} */ (layer.querySelector("[data-xr-loupe]"));
      finger("pointerdown", 200, 400);
      mock.timers.tick(HOLD_MS);
      assert.equal(element.style.boxShadow, LOUPE_SHADOW);
      configureLoupe({ rim: "rgb(10, 20, 30)", shadow: "0 4px 16px #0006" });
      assert.equal(rim(), "rgb(10, 20, 30)", "a theme that flips restyles it at once");
      assert.equal(element.style.boxShadow, "0 4px 16px #0006");
      finger("pointermove", 200 + 2 * SLOP_PX, 400);
      assert.equal(rim(), "rgb(10, 20, 30)", "one colour for both");
      configureLoupe({ rim: { hold: "rgb(1, 2, 3)", drag: "rgb(4, 5, 6)" } });
      assert.equal(rim(), "rgb(4, 5, 6)");
      configureLoupe();
      assert.equal(rim(), LOUPE_RIM.drag, "a call states the whole look");
      assert.equal(element.style.boxShadow, LOUPE_SHADOW);
    });

    it("takes a rim of one colour or of both states, not of one state alone", () => {
      configureLoupe({ rim: "#123456" });
      configureLoupe({ rim: { hold: "#123456", drag: "#654321" } });
      // @ts-expect-error A rim by state names both states.
      configureLoupe({ rim: { hold: "#123456" } });
      // @ts-expect-error The zoom is a number.
      configureLoupe({ zoom: "2.2" });
    });

    it("grows in only if the look says", () => {
      const element = /** @type {HTMLElement} */ (layer.querySelector("[data-xr-loupe]"));
      const animate = mock.fn();
      Object.assign(element, { animate });
      finger("pointerdown", 200, 400);
      mock.timers.tick(HOLD_MS);
      frames(1);
      assert.equal(animate.mock.callCount(), 1);
      finger("pointerup", 200, 400);
      frames(3 * STEP_FRAMES);
      configureLoupe({ grow: false });
      finger("pointerdown", 200, 400);
      mock.timers.tick(HOLD_MS);
      frames(1);
      assert.ok(glass());
      assert.equal(animate.mock.callCount(), 1);
    });

    it("shows, if the app says, only while the app gives it a point", () => {
      configureLoupe({ auto: false });
      focusLoupe({ x: 1, y: 2 });
      finger("pointerdown", 200, 400);
      mock.timers.tick(HOLD_MS);
      frames(1);
      assert.equal(glass(), null, "a point before the hold is not kept");
      focusLoupe({ x: 1, y: 2 });
      mock.timers.tick(0);
      assert.equal(glass(), null, "out of sight until its first copy");
      frames(1);
      assert.deepEqual(glass(), showing("hold", 200, 400), "beside the finger, not the point");
      finger("pointermove", 200 + 2 * SLOP_PX, 400);
      assert.deepEqual(glass(), showing("drag", 200 + 2 * SLOP_PX, 400));
      assert.equal(rim(), LOUPE_RIM.drag);
      focusLoupe(null);
      assert.equal(glass(), null, "gone once the app lets go");
      finger("pointermove", 100, 300);
      focusLoupe({ x: 1, y: 2 });
      mock.timers.tick(0);
      frames(1);
      assert.deepEqual(glass(), showing("drag", 100, 300), "back, where the finger is now");
      finger("pointerup", 100, 300);
      assert.equal(glass(), null);
      focusLoupe({ x: 1, y: 2 });
      mock.timers.tick(0);
      frames(1);
      assert.equal(glass(), null, "not without a finger");
    });

    it("shows, if the app says, for a hold that starts on a draggable, through its drag", () => {
      let onDraggable = false;
      /** @param {XRHandedness} handedness */
      const answer = (handedness) => handedness === "right" && onDraggable;
      draggableHands.add(answer);
      try {
        configureLoupe({ auto: "draggable" });
        finger("pointerdown", 200, 400);
        mock.timers.tick(HOLD_MS);
        frames(1);
        assert.equal(glass(), null, "not for a hold off a draggable");
        focusLoupe({ x: 1, y: 2 });
        mock.timers.tick(0);
        frames(1);
        assert.deepEqual(glass(), showing("hold", 200, 400), "unless the app gives a point");
        finger("pointerup", 200, 400);
        frames(3 * STEP_FRAMES);
        onDraggable = true;
        finger("pointerdown", 200, 400);
        mock.timers.tick(HOLD_MS);
        frames(1);
        assert.deepEqual(glass(), showing("hold", 200, 400), "a hold on a draggable");
        // The ray follows the finger off it, and the drag is what it started.
        onDraggable = false;
        finger("pointermove", 200 + 2 * SLOP_PX, 400);
        assert.deepEqual(glass(), showing("drag", 200 + 2 * SLOP_PX, 400));
        focusLoupe({ x: 1, y: 2 });
        focusLoupe(null);
        assert.deepEqual(glass(), showing("drag", 200 + 2 * SLOP_PX, 400), "not the app's to end");
        finger("pointerup", 200 + 2 * SLOP_PX, 400);
        assert.equal(glass(), null);
        frames(3 * STEP_FRAMES);
        finger("pointerdown", 200, 400);
        mock.timers.tick(HOLD_MS);
        frames(1);
        assert.equal(glass(), null, "the next hold asks again");
        // @ts-expect-error `auto` is a boolean or "draggable".
        configureLoupe({ auto: "always" });
      } finally {
        draggableHands.delete(answer);
      }
    });

    it("says whether it shows, a frame before it is in sight and as it goes", () => {
      finger("pointerdown", 200, 400);
      assert.equal(loupeShown.get(), false, "not for a finger yet undecided");
      mock.timers.tick(HOLD_MS);
      assert.equal(loupeShown.get(), true, "as the finger becomes a hold");
      assert.equal(glass(), null, "while the glass waits for its first copy");
      mock.timers.tick(0);
      frames(1);
      assert.equal(glass()?.state, "hold", "in sight a frame later");
      finger("pointermove", 200 + 2 * SLOP_PX, 400);
      assert.equal(loupeShown.get(), true, "through the drag");
      finger("pointerup", 200 + 2 * SLOP_PX, 400);
      assert.equal(loupeShown.get(), false);
      frames(3 * STEP_FRAMES);
      configureLoupe({ auto: false });
      finger("pointerdown", 200, 400);
      mock.timers.tick(HOLD_MS);
      assert.equal(loupeShown.get(), false, "not while the app wants it and gives no point");
      focusLoupe({ x: 1, y: 2 });
      assert.equal(loupeShown.get(), true, "once it gives one");
      focusLoupe(null);
      assert.equal(loupeShown.get(), false);
    });

    it("makes a still hold a drag when the app carries it, and nothing else", () => {
      assert.equal(carryHold(), false, "no finger");
      finger("pointerdown", 200, 400);
      assert.equal(carryHold(), false, "a finger yet undecided");
      mock.timers.tick(HOLD_MS);
      assert.equal(carryHold(), true);
      frames(2 * STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, ["trigger 1"], "down where it landed");
      assert.equal(glass()?.state, "drag");
      assert.equal(carryHold(), false, "a drag already");
      finger("pointerup", 200, 400);
      frames(2 * STEP_FRAMES);
      assert.deepEqual(
        headset.controllers.right.buttons,
        ["trigger 1", "trigger 0"],
        "a lift is the drag's end, not a long press",
      );
    });

    it("lets the touch under the glass reach the layer", () => {
      const element = /** @type {HTMLElement} */ (layer.querySelector("[data-xr-loupe]"));
      assert.equal(element.style.pointerEvents, "none");
    });

    describe("its glass's picture", () => {
      /** @type {HTMLCanvasElement} */
      let scene;
      /** The colour the app draws its scene in this frame. */
      let colour = "#00ff00";
      let appFrames = 0;
      /**
       * What the app gives `focusLoupe` in its frame, before it draws and
       * asks for its next, as an app that carries something does; nothing
       * while undefined.
       *
       * @type {{ x: number, y: number } | null | undefined}
       */
      let carried;

      /** @param {FrameRequestCallback} callback */
      const request = (callback) => /** @type {any} */ (session).requestAnimationFrame(callback);

      /** The app: a scene red left of x = 200 and `colour` right of it. */
      const app = () => {
        appFrames += 1;
        if (carried !== undefined) {
          focusLoupe(carried);
        }
        const context = /** @type {CanvasRenderingContext2D} */ (scene.getContext("2d"));
        context.fillStyle = "#ff0000";
        context.fillRect(0, 0, 200, viewport.height);
        context.fillStyle = colour;
        context.fillRect(200, 0, viewport.width - 200, viewport.height);
        request(app);
      };

      /**
       * The colour of the glass's picture at a fraction across a row above
       * its crosshair.
       *
       * @param {number} across
       */
      const pixel = (across) => {
        const element = /** @type {HTMLCanvasElement} */ (layer.querySelector("[data-xr-loupe]"));
        const context = /** @type {CanvasRenderingContext2D} */ (element.getContext("2d"));
        const [r, g, b] = context.getImageData(
          Math.floor(element.width * across),
          Math.floor(element.height * 0.3),
          1,
          1,
        ).data;
        return [r, g, b];
      };

      beforeEach(() => {
        scene = document.createElement("canvas");
        scene.width = viewport.width;
        scene.height = viewport.height;
        /** @type {any} */ (headset).appCanvas = scene;
        colour = "#00ff00";
        appFrames = 0;
        carried = undefined;
        request(app);
      });

      it("copies the scene around the ray, larger, after the app draws each frame", () => {
        finger("pointerdown", 195, 400);
        mock.timers.tick(HOLD_MS);
        frames(1);
        // 1 px inside the glass's left edge is about 33 px of the scene left
        // of 195, and the edge at 200 is 5 px of the scene, 7.5 of the
        // glass, right of its middle, so 15 px right of it is past the edge.
        const half = LOUPE_PX / LOUPE_ZOOM / 2;
        assert.deepEqual(pixel(0.5 - (half - 1) / LOUPE_PX), [255, 0, 0]);
        assert.deepEqual(pixel(0.5 + 15 / LOUPE_PX), [0, 255, 0]);
        colour = "#0000ff";
        frames(1);
        assert.deepEqual(pixel(0.5 + 15 / LOUPE_PX), [0, 0, 255], "this frame's, not the last");
      });

      it("copies again in the next session after one that ended while it showed", async () => {
        finger("pointerdown", 195, 400);
        mock.timers.tick(HOLD_MS);
        frames(1);
        session?.dispatchEvent(new Event("end"));
        // An ended session runs no more frames, the glass's last one
        // among them.
        frameQueue = [];
        await startSession();
        request(app);
        colour = "#0000ff";
        finger("pointerdown", 195, 400);
        mock.timers.tick(HOLD_MS);
        frames(1);
        assert.deepEqual(pixel(0.5 + 15 / LOUPE_PX), [0, 0, 255]);
      });

      it("marks where the ray rests with a crosshair, and leaves its middle clear", () => {
        finger("pointerdown", 195, 400);
        mock.timers.tick(HOLD_MS);
        frames(1);
        const element = /** @type {HTMLCanvasElement} */ (layer.querySelector("[data-xr-loupe]"));
        const context = /** @type {CanvasRenderingContext2D} */ (element.getContext("2d"));
        const middle = element.width / 2;
        /** @param {number} x @param {number} y */
        const at = (x, y) => [...context.getImageData(x, y, 1, 1).data.slice(0, 3)];
        assert.deepEqual(at(middle, middle), [255, 0, 0], "the scene in the middle");
        const arm = Math.round(element.width * 0.07);
        for (const [x, y] of [
          [middle - arm, middle],
          [middle, middle - arm],
          [middle, middle + arm],
        ]) {
          assert.deepEqual(at(x, y), [255, 255, 255], `an arm at ${x}, ${y}`);
        }
      });

      it("shows the point an app points it at, until it hides", () => {
        focusLoupe({ x: 250, y: 400 });
        finger("pointerdown", 195, 400);
        mock.timers.tick(HOLD_MS);
        frames(1);
        const left = 0.5 - 30 / LOUPE_PX;
        assert.deepEqual(pixel(left), [255, 0, 0], "a point before the glass shows is not kept");
        finger("pointermove", 195 + 2 * SLOP_PX, 400);
        focusLoupe({ x: 250, y: 400 });
        frames(1);
        assert.deepEqual(pixel(left), [0, 255, 0], "the app's point, right of the edge");
        assert.deepEqual(glass(), showing("drag", 195 + 2 * SLOP_PX, 400), "still by the finger");
        focusLoupe(null);
        frames(1);
        assert.deepEqual(pixel(left), [255, 0, 0], "back to the ray");
        focusLoupe({ x: 250, y: 400 });
        finger("pointerup", 195 + 2 * SLOP_PX, 400);
        frames(3 * STEP_FRAMES);
        finger("pointerdown", 195, 400);
        mock.timers.tick(HOLD_MS);
        frames(1);
        assert.deepEqual(pixel(left), [255, 0, 0], "the next hold shows the ray");
      });

      it("takes a page point alone and a world point only with a camera", () => {
        const camera = new THREE.PerspectiveCamera();
        // @ts-expect-error A world point needs the camera to project it.
        focusLoupe({ x: 1, y: 2, z: 3 });
        // @ts-expect-error A camera projects a world point, with its z.
        focusLoupe({ x: 1, y: 2 }, camera);
        focusLoupe({ x: 1, y: 2 });
        focusLoupe({ x: 1, y: 2, z: 3 }, camera);
        focusLoupe(null);
      });

      it("shows a world point an app points it at through its camera", () => {
        const camera = new THREE.PerspectiveCamera(60, viewport.width / viewport.height, 0.1, 100);
        camera.updateMatrixWorld();
        // The world point the camera draws at x = 250, y = 400 of the page.
        const point = new THREE.Vector3(250 / 200 - 1, 0, 0.5).unproject(camera);
        finger("pointerdown", 195, 400);
        mock.timers.tick(HOLD_MS);
        focusLoupe(point, camera);
        frames(1);
        const left = 0.5 - 30 / LOUPE_PX;
        assert.deepEqual(pixel(left), [0, 255, 0], "the world point, right of the edge");
        // Moved by as much as is between x = 250 and x = 150 at the point's
        // depth, the camera draws the point at x = 150.
        const at150 = new THREE.Vector3(150 / 200 - 1, 0, 0.5).unproject(camera);
        camera.position.x = point.x - at150.x;
        camera.updateMatrixWorld();
        frames(1);
        assert.deepEqual(pixel(left), [255, 0, 0], "projected again as the camera moves");
        assert.deepEqual(
          pixel(0.5 + 75 / LOUPE_PX - 0.01),
          [255, 0, 0],
          "all of it left of the edge",
        );
        camera.position.x = 0;
        camera.rotation.y = Math.PI;
        camera.updateMatrixWorld();
        frames(1);
        assert.deepEqual(pixel(left), [255, 0, 0], "the ray's while the point is behind it");
      });

      it("shows as the app says: larger, on its own fill, with no crosshair", () => {
        configureLoupe({ zoom: 3, background: "#0000ff", crosshair: false });
        /** @type {any} */ (headset).appCanvas = undefined;
        finger("pointerdown", 195, 400);
        mock.timers.tick(HOLD_MS);
        frames(1);
        const element = /** @type {HTMLCanvasElement} */ (layer.querySelector("[data-xr-loupe]"));
        const context = /** @type {CanvasRenderingContext2D} */ (element.getContext("2d"));
        const middle = element.width / 2;
        const arm = Math.round(element.width * 0.07);
        /** @param {number} x @param {number} y */
        const at = (x, y) => [...context.getImageData(x, y, 1, 1).data.slice(0, 3)];
        assert.deepEqual(at(middle - arm, middle), [0, 0, 255], "the fill, and no arm over it");
        /** @type {any} */ (headset).appCanvas = scene;
        frames(1);
        // At 3x, 1 px inside the left edge is 25 px of the scene left of 195,
        // and 15 px of the glass right of its middle is right of the edge.
        const half = LOUPE_PX / 3 / 2;
        assert.deepEqual(pixel(0.5 - (half - 1) / LOUPE_PX), [255, 0, 0]);
        assert.deepEqual(pixel(0.5 + 18 / LOUPE_PX), [0, 255, 0]);
        assert.deepEqual(pixel(0.5 + 12 / LOUPE_PX), [255, 0, 0], "5 px of the scene is 15");
      });

      it("copies nothing until the app gives it a point, if the app says", () => {
        configureLoupe({ auto: false });
        finger("pointerdown", 195, 400);
        mock.timers.tick(HOLD_MS);
        frames(2);
        const element = /** @type {HTMLCanvasElement} */ (layer.querySelector("[data-xr-loupe]"));
        const context = /** @type {CanvasRenderingContext2D} */ (element.getContext("2d"));
        assert.equal(context.getImageData(0, 0, 1, 1).data[3], 0, "hidden, it copies nothing");
        carried = { x: 250, y: 400 };
        frames(1);
        mock.timers.tick(0);
        frames(1);
        assert.deepEqual(pixel(0.5), [0, 255, 0], "the app's point, drawn this frame");
        colour = "#0000ff";
        frames(1);
        assert.deepEqual(pixel(0.5), [0, 0, 255], "and in every frame after");
      });

      it("copies nothing while it is hidden", () => {
        frames(2);
        const queued = frameQueue.length;
        finger("pointerdown", 195, 400);
        mock.timers.tick(HOLD_MS);
        frames(1);
        finger("pointerup", 195, 400);
        frames(3 * STEP_FRAMES);
        assert.equal(frameQueue.length, queued, "only the app's frame is asked for");
        assert.ok(appFrames > 0);
      });
    });

    it("aims where it lands, and presses nothing while it stays still", () => {
      finger("pointerdown", 200, 400);
      assert.ok(!rightParked());
      near(rightRay().y, 0);
      mock.timers.tick(HOLD_MS - 1);
      frames(STEP_FRAMES);
      mock.timers.tick(1);
      near(rightRay().y, 0);
      frames(4 * STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, []);
      assert.ok(!rightParked());
    });

    it("parks the aim it took as it landed once the finger looks", () => {
      finger("pointerdown", 200, 400);
      assert.ok(!rightParked());
      finger("pointermove", 200 + 2 * SLOP_PX, 400);
      assert.ok(rightParked());
      // Free at once for the next finger.
      finger("pointerup", 200 + 2 * SLOP_PX, 400);
      finger("pointerdown", 200, 400);
      assert.ok(!rightParked());
    });

    it("keeps the ray where the finger landed while it moves within the slop", () => {
      finger("pointerdown", 200, 400);
      finger("pointermove", 200, 400 - SLOP_PX / 2);
      mock.timers.tick(HOLD_MS);
      finger("pointermove", 200, 400 - SLOP_PX);
      near(rightRay().y, 0);
    });

    it("lifted after jittering in place past the slop's length, is still the grip", () => {
      finger("pointerdown", 200, 400);
      mock.timers.tick(HOLD_MS);
      jitter(200, 400);
      finger("pointerup", 200, 400);
      frames(2 * STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, ["squeeze 1", "squeeze 0"]);
    });

    it("keeps the ray on the landing point through a tilt before it is a hold", () => {
      finger("pointerdown", 200, 0);
      tilt(0, 60);
      tilt(30, 40);
      assert.ok(Math.abs(headAhead().x) > 0.1, "the tilt turned the head");
      near(Math.asin(rayFromHead().y), fovy / 2);
      near(rayFromHead().x, 0);
    });

    it("keeps the ray on the landing point through a tilt", () => {
      finger("pointerdown", 200, 0);
      mock.timers.tick(HOLD_MS);
      tilt(0, 60);
      tilt(30, 40);
      assert.ok(Math.abs(headAhead().x) > 0.1, "the tilt turned the head");
      near(Math.asin(rayFromHead().y), fovy / 2);
      near(rayFromHead().x, 0);
    });

    it("lifted without moving, is a press of the grip, then parks", () => {
      finger("pointerdown", 200, 400);
      mock.timers.tick(HOLD_MS);
      finger("pointerup", 200, 400);
      assert.deepEqual(headset.controllers.right.buttons, []);
      frames(STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, ["squeeze 1"]);
      frames(STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, ["squeeze 1", "squeeze 0"]);
      assert.ok(!rightParked());
      frames(STEP_FRAMES);
      assert.ok(rightParked());
    });

    it("cancelled by the browser, presses nothing and parks", () => {
      finger("pointerdown", 200, 400);
      mock.timers.tick(HOLD_MS);
      finger("pointercancel", 200, 400);
      frames(4 * STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, []);
      assert.ok(rightParked());
    });

    it("is not one while it waits for a tap, however long, and its move is a look", () => {
      finger("pointerdown", 200, 400);
      finger("pointerup", 200, 400);
      frames(1);
      finger("pointerdown", 200, 400);
      mock.timers.tick(HOLD_MS);
      finger("pointermove", 200 + 3 * SLOP_PX, 0);
      finger("pointerup", 200 + 3 * SLOP_PX, 0);
      frames(4 * STEP_FRAMES);
      assert.ok(Math.abs(headAhead().x) > 0.01, "the move turned the head");
      assert.deepEqual(headset.controllers.right.buttons, ["trigger 1", "trigger 0"]);
      assert.ok(rightParked());
    });

    it("that waited for a tap drags from where it landed once it has the controller", () => {
      finger("pointerdown", 200, 400);
      finger("pointerup", 200, 400);
      frames(1);
      finger("pointerdown", 200, 0);
      frames(3 * STEP_FRAMES);
      mock.timers.tick(HOLD_MS);
      near(Math.asin(rightRay().y), fovy / 2);
      finger("pointermove", 200 + 3 * SLOP_PX, 0);
      frames(STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, ["trigger 1", "trigger 0", "trigger 1"]);
      near(headAhead().x, 0);
    });

    it("lets go when the session ends, and parks at once", () => {
      finger("pointerdown", 200, 400);
      mock.timers.tick(HOLD_MS);
      finger("pointermove", 200 + 2 * SLOP_PX, 400);
      frames(STEP_FRAMES);
      session?.dispatchEvent(new Event("end"));
      assert.equal(layer.style.display, "none");
      assert.ok(rightParked());
      assert.deepEqual(headset.controllers.right.buttons, ["trigger 1", "trigger 0"]);
      // The finger is forgotten: its lift does nothing.
      finger("pointerup", 200, 400);
      frames(3 * STEP_FRAMES);
      assert.equal(headset.controllers.right.buttons.length, 2);
    });
  });

  describe("a finger on a key", () => {
    /**
     * The hands whose ray is on a key, as a panel's forwarder answers.
     *
     * @type {Set<XRHandedness>}
     */
    let onKey;
    /** @param {XRHandedness} handedness */
    const answer = (handedness) => onKey.has(handedness);

    beforeEach(async () => {
      install({ pitch: 0 });
      await startSession();
      // The stand-in browser captures only the mouse's pointer, id 1.
      layer.setPointerCapture = () => {};
      onKey = new Set(/** @type {const} */ (["left", "right"]));
      keyHands.add(answer);
    });

    afterEach(() => {
      keyHands.delete(answer);
    });

    /** Where the left controller's ray points. */
    const leftRay = () => aheadOf(quaternion(headset.controllers.left.quaternion));

    it("holds a second key with the left controller, each until its own finger lifts", () => {
      finger("pointerdown", 100, 400, 1);
      frames(2 * STEP_FRAMES);
      finger("pointerdown", 300, 400, 2);
      const right = rightRay();
      frames(2 * STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, ["trigger 1"]);
      assert.deepEqual(headset.controllers.left.buttons, ["trigger 1"]);
      assert.ok(right.x < -0.1 && leftRay().x > 0.1, "each ray is under its finger");
      near(rightRay().angleTo(right), 0);
      finger("pointerup", 100, 400, 1);
      frames(3 * STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, ["trigger 1", "trigger 0"]);
      assert.deepEqual(headset.controllers.left.buttons, ["trigger 1"]);
      assert.ok(leftRay().x > 0.1, "the first controller parking leaves the second aimed");
      // The next finger is a first finger again, with the second still held.
      finger("pointerdown", 100, 400, 3);
      frames(2 * STEP_FRAMES);
      assert.equal(headset.controllers.right.buttons.at(-1), "trigger 1");
      finger("pointerup", 300, 400, 2);
      assert.deepEqual(headset.controllers.left.buttons, ["trigger 1", "trigger 0"]);
      assert.equal(headset.controllers.right.buttons.at(-1), "trigger 1");
    });

    it("holds both keys two fingers land on in the same instant, and does not zoom", () => {
      finger("pointerdown", 100, 400, 1);
      finger("pointerdown", 300, 400, 2);
      frames(2 * STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, ["trigger 1"]);
      assert.deepEqual(headset.controllers.left.buttons, ["trigger 1"]);
      near(headset.fovy, fovy);
    });

    it("drags the second's ray with its finger, and a turned head leaves it there", () => {
      finger("pointerdown", 100, 400, 1);
      frames(2 * STEP_FRAMES);
      finger("pointerdown", 300, 400, 2);
      // Moved before its trigger has been seen: under the finger from then.
      finger("pointermove", 300, 300, 2);
      frames(STEP_FRAMES);
      near(leftRay().y, 0, "pressed where it landed");
      frames(STEP_FRAMES);
      assert.ok(leftRay().y > 0.1, "then under the finger");
      finger("pointermove", 300, 500, 2);
      assert.ok(leftRay().y < -0.1, "and it follows from there");
      tilt(0, 90);
      const fromHead = () => leftRay().applyQuaternion(quaternion(headset.quaternion).invert());
      const before = fromHead();
      const ahead = headAhead();
      tilt(30, 90);
      assert.ok(headAhead().angleTo(ahead) > 0.1);
      near(fromHead().angleTo(before), 0);
    });

    it("types every quick tap of a second finger beside a held key", () => {
      finger("pointerdown", 100, 400, 1);
      frames(2 * STEP_FRAMES);
      for (let i = 0; i < 3; i++) {
        finger("pointerdown", 300, 400, 2 + i);
        frames(1);
        finger("pointerup", 300, 400, 2 + i);
        frames(1);
      }
      frames(12 * STEP_FRAMES);
      const tap = ["trigger 1", "trigger 0"];
      assert.deepEqual(headset.controllers.left.buttons, [...tap, ...tap, ...tap]);
      assert.deepEqual(headset.controllers.right.buttons, ["trigger 1"]);
      assert.ok(leftRay().y < -0.99, "and parks");
    });

    it("presses nothing with a second finger on no key, though the first is on one", () => {
      onKey.delete("left");
      finger("pointerdown", 100, 400, 1);
      frames(2 * STEP_FRAMES);
      finger("pointerdown", 300, 400, 2);
      frames(2 * STEP_FRAMES);
      finger("pointermove", 350, 400, 2);
      finger("pointerup", 350, 400, 2);
      frames(2 * STEP_FRAMES);
      assert.deepEqual(headset.controllers.left.buttons, []);
      assert.ok(leftRay().y < -0.99, "the left controller is parked");
      near(headset.fovy, fovy);
      assert.deepEqual(headset.controllers.right.buttons, ["trigger 1"]);
    });

    it("presses a second finger's key while the first looks round, and starts no pinch", () => {
      onKey.delete("right");
      finger("pointerdown", 100, 400, 1);
      finger("pointermove", 100 + 2 * SLOP_PX, 400, 1);
      finger("pointerdown", 300, 400, 2);
      frames(2 * STEP_FRAMES);
      const ahead = headAhead();
      finger("pointermove", 100 + 4 * SLOP_PX, 400, 1);
      assert.ok(headAhead().angleTo(ahead) > 0.01, "the look goes on");
      assert.deepEqual(headset.controllers.left.buttons, ["trigger 1"]);
      near(headset.fovy, fovy);
    });

    it("presses nothing for a second finger the browser cancels before its ray rests", () => {
      finger("pointerdown", 100, 400, 1);
      frames(2 * STEP_FRAMES);
      finger("pointerdown", 300, 400, 2);
      finger("pointercancel", 300, 400, 2);
      frames(4 * STEP_FRAMES);
      assert.deepEqual(headset.controllers.left.buttons, []);
      assert.ok(leftRay().y < -0.99);
    });

    it("lets go of both keys when the session ends", () => {
      finger("pointerdown", 100, 400, 1);
      finger("pointerdown", 300, 400, 2);
      frames(2 * STEP_FRAMES);
      session?.dispatchEvent(new Event("end"));
      assert.deepEqual(headset.controllers.right.buttons, ["trigger 1", "trigger 0"]);
      assert.deepEqual(headset.controllers.left.buttons, ["trigger 1", "trigger 0"]);
      assert.ok(rightParked());
      assert.ok(leftRay().y < -0.99);
    });

    it("holds the trigger from a step after it lands until it lifts, and is never a grip", () => {
      /** @type {unknown[]} */
      const buzzes = [];
      Object.defineProperty(navigator, "vibrate", {
        configurable: true,
        value: (/** @type {number} */ ms) => buzzes.push(ms),
      });
      finger("pointerdown", 200, 400);
      assert.deepEqual(headset.controllers.right.buttons, []);
      frames(STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, ["trigger 1"]);
      mock.timers.tick(2 * HOLD_MS);
      frames(4 * STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, ["trigger 1"], "held, not a grip");
      assert.deepEqual(buzzes, [], "and no long press's buzz");
      assert.equal(glass(), null, "nor its glass");
      finger("pointerup", 200, 400);
      assert.deepEqual(headset.controllers.right.buttons, ["trigger 1", "trigger 0"]);
      frames(STEP_FRAMES);
      assert.ok(rightParked());
      delete (/** @type {any} */ (navigator).vibrate);
    });

    it("stays down for a step when the finger lifts as soon as it is down", () => {
      finger("pointerdown", 200, 400);
      frames(STEP_FRAMES);
      finger("pointerup", 200, 400);
      assert.deepEqual(headset.controllers.right.buttons, ["trigger 1"], "not up unseen");
      frames(STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, ["trigger 1", "trigger 0"]);
      frames(STEP_FRAMES);
      assert.ok(rightParked());
    });

    it("keeps up with a finger tapping ten times a second", () => {
      // Six frames from one landing to the next, at 60 frames a second.
      for (let i = 1; i <= 8; i++) {
        finger("pointerdown", 200, 400);
        frames(3);
        const downs = headset.controllers.right.buttons.filter((b) => b === "trigger 1");
        assert.equal(downs.length, i, `tap ${i} is down as its finger is`);
        finger("pointerup", 200, 400);
        frames(3);
      }
    });

    it("is a tap when it lifts before the step", () => {
      finger("pointerdown", 200, 400);
      finger("pointerup", 200, 400);
      frames(3 * STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, ["trigger 1", "trigger 0"]);
    });

    it("drags the ray with the finger and never turns the head", () => {
      finger("pointerdown", 200, 400);
      frames(3 * STEP_FRAMES);
      const ahead = headAhead();
      finger("pointermove", 200, 400 - 4 * SLOP_PX);
      near(headAhead().y, ahead.y);
      assert.ok(rightRay().y > 0.01, "the ray follows the finger up");
      finger("pointerup", 200, 400 - 4 * SLOP_PX);
      assert.deepEqual(headset.controllers.right.buttons, ["trigger 1", "trigger 0"]);
    });

    it("types every key of a quick run, each a tap lifted before the last has parked", () => {
      for (let i = 0; i < 3; i++) {
        finger("pointerdown", 200, 400);
        frames(1);
        finger("pointerup", 200, 400);
        frames(STEP_FRAMES);
      }
      frames(12 * STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, [
        "trigger 1",
        "trigger 0",
        "trigger 1",
        "trigger 0",
        "trigger 1",
        "trigger 0",
      ]);
      assert.ok(rightParked());
    });

    it("holds the next key it lands on while the last is only parking", () => {
      finger("pointerdown", 200, 400);
      frames(2 * STEP_FRAMES);
      finger("pointerup", 200, 400);
      finger("pointerdown", 200, 400);
      frames(3 * STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, ["trigger 1", "trigger 0", "trigger 1"]);
      finger("pointerup", 200, 400);
      assert.deepEqual(headset.controllers.right.buttons.slice(-1), ["trigger 0"]);
    });

    it("goes down after waiting for the last key however long its wait", () => {
      finger("pointerdown", 200, 400);
      finger("pointerup", 200, 400);
      frames(1);
      finger("pointerdown", 200, 400);
      mock.timers.tick(HOLD_MS);
      frames(6 * STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, ["trigger 1", "trigger 0", "trigger 1"]);
    });

    it("is not a key when the ray is on none", () => {
      onKey.delete("right");
      finger("pointerdown", 200, 400);
      frames(4 * STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, []);
      finger("pointerup", 200, 400);
      frames(3 * STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, ["trigger 1", "trigger 0"], "a tap");
    });
  });

  describe("a drag", () => {
    beforeEach(async () => {
      install({ pitch: 0 });
      await startSession();
    });

    /** A hold at (200, 400), then a move past the slop to (200 + 2 slop, 400). */
    const dragFrom = () => {
      finger("pointerdown", 200, 400);
      mock.timers.tick(HOLD_MS);
      finger("pointermove", 200 + 2 * SLOP_PX, 400);
    };

    it("pulls the trigger at once when the ray has rested, where the finger landed", () => {
      finger("pointerdown", 200, 400);
      frames(STEP_FRAMES);
      mock.timers.tick(HOLD_MS);
      finger("pointermove", 200 + 2 * SLOP_PX, 400);
      assert.deepEqual(headset.controllers.right.buttons, ["trigger 1"]);
      near(rightRay().x, 0);
    });

    it("pulls it only once the ray has rested for a step", () => {
      dragFrom();
      assert.deepEqual(headset.controllers.right.buttons, []);
      // Still aimed where it landed: the middle of the screen's height.
      near(rightRay().y, 0);
      near(rightRay().x, 0);
      frames(STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, ["trigger 1"]);
    });

    it("only starts once the hold has: a move before it is a look", () => {
      finger("pointerdown", 200, 400);
      finger("pointermove", 200 + 2 * SLOP_PX, 400);
      mock.timers.tick(HOLD_MS);
      frames(2 * STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, []);
      assert.ok(rightParked());
    });

    it("counts the slop from the touch, not from the hold", () => {
      finger("pointerdown", 200, 400);
      finger("pointermove", 200 + SLOP_PX, 400);
      mock.timers.tick(HOLD_MS);
      finger("pointermove", 200 + SLOP_PX + 1, 400);
      frames(STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, ["trigger 1"]);
    });

    it("then keeps the ray under the finger, and leaves the head where it is", () => {
      dragFrom();
      frames(2 * STEP_FRAMES);
      finger("pointermove", 200, 0);
      near(Math.asin(rightRay().y), fovy / 2);
      near(headAhead().y, 0);
      near(headAhead().x, 0);
    });

    it("moves the ray under the finger the step after the trigger, before it moves again", () => {
      finger("pointerdown", 200, 400);
      mock.timers.tick(HOLD_MS);
      finger("pointermove", 200, 0);
      frames(STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, ["trigger 1"]);
      near(rightRay().y, 0);
      frames(STEP_FRAMES);
      near(Math.asin(rightRay().y), fovy / 2);
    });

    it("keeps the ray under the finger through a tilt", () => {
      dragFrom();
      frames(2 * STEP_FRAMES);
      finger("pointermove", 200, 0);
      tilt(0, 60);
      tilt(30, 40);
      assert.ok(Math.abs(headAhead().x) > 0.1, "the tilt turned the head");
      near(Math.asin(rayFromHead().y), fovy / 2);
      near(rayFromHead().x, 0);
    });

    it("cancelled by the browser before the trigger went down, presses nothing and parks", () => {
      dragFrom();
      finger("pointercancel", 200 + 2 * SLOP_PX, 400);
      frames(4 * STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, []);
      assert.ok(rightParked());
    });

    it("lets the trigger go on the lift, then parks a step later", () => {
      dragFrom();
      frames(2 * STEP_FRAMES);
      finger("pointerup", 200, 0);
      assert.deepEqual(headset.controllers.right.buttons, ["trigger 1", "trigger 0"]);
      assert.ok(!rightParked());
      frames(STEP_FRAMES);
      assert.ok(rightParked());
    });

    it("lets it go on the browser's cancel too", () => {
      dragFrom();
      frames(2 * STEP_FRAMES);
      finger("pointercancel", 200, 0);
      assert.deepEqual(headset.controllers.right.buttons, ["trigger 1", "trigger 0"]);
    });

    it("holds the trigger for a step when the finger lifted before it went down", () => {
      dragFrom();
      finger("pointerup", 200 + 2 * SLOP_PX, 400);
      frames(STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, ["trigger 1"]);
      frames(STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, ["trigger 1", "trigger 0"]);
      frames(STEP_FRAMES);
      assert.ok(rightParked());
    });
  });

  describe("a pinch", () => {
    beforeEach(async () => {
      install({ pitch: 0 });
      await startSession();
      // The stand-in browser captures only the mouse's pointer, id 1.
      layer.setPointerCapture = () => {};
    });

    /** Two fingers down 100 px apart, about the middle of the screen. */
    const pinchFrom = () => {
      finger("pointerdown", 150, 400, 1);
      finger("pointerdown", 250, 400, 2);
      // Until the second finger's ray has rested, on no key.
      frames(STEP_FRAMES);
    };

    /**
     * The field of view that draws the headset's own view `times` as large.
     *
     * @param {number} times
     */
    const magnified = (times) => 2 * Math.atan(Math.tan(fovy / 2) / times);

    it("zooms in as the fingers spread, by as much as they spread", () => {
      pinchFrom();
      finger("pointermove", 300, 400, 2);
      // From 100 px apart to 150: drawn one and a half times as large.
      near(headset.fovy, magnified(1.5));
      finger("pointermove", 100, 400, 1);
      // To 200: twice as large, which at 90 degrees is not half the angle.
      near(headset.fovy, magnified(2));
    });

    it("counts what the fingers spread before the second's ray had rested", () => {
      finger("pointerdown", 150, 400, 1);
      finger("pointerdown", 250, 400, 2);
      finger("pointermove", 350, 400, 2);
      near(headset.fovy, fovy);
      frames(STEP_FRAMES);
      near(headset.fovy, magnified(2));
    });

    it("zooms out as they close, to no wider than the headset's own", () => {
      pinchFrom();
      finger("pointermove", 350, 400, 2);
      finger("pointermove", 175, 400, 2);
      near(headset.fovy, fovy);
      finger("pointermove", 151, 400, 2);
      near(headset.fovy, fovy);
    });

    it("zooms in no narrower than MIN_FOVY", () => {
      pinchFrom();
      finger("pointermove", 199, 400, 1);
      finger("pointermove", 400, 400, 2);
      finger("pointermove", 0, 400, 1);
      near(headset.fovy, MIN_FOVY);
    });

    it("cancels the first finger's tap and hold, and turns nothing", () => {
      pinchFrom();
      mock.timers.tick(HOLD_MS);
      finger("pointermove", 300, 400, 2);
      finger("pointerup", 300, 400, 2);
      finger("pointerup", 150, 400, 1);
      frames(4 * STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, []);
      assert.ok(rightParked());
      near(headAhead().x, 0);
    });

    it("takes over a look", () => {
      finger("pointerdown", 150, 400, 1);
      finger("pointermove", 150 + 2 * SLOP_PX, 400, 1);
      const turned = headAhead();
      finger("pointerdown", 300, 400, 2);
      frames(STEP_FRAMES);
      finger("pointermove", 100, 400, 1);
      near(headAhead().angleTo(turned), 0);
      assert.ok(headset.fovy < fovy);
    });

    it("leaves the first finger doing nothing once the second lifts", () => {
      pinchFrom();
      finger("pointermove", 300, 400, 2);
      const zoomed = headset.fovy;
      finger("pointerup", 300, 400, 2);
      finger("pointermove", 50, 100, 1);
      finger("pointerup", 50, 100, 1);
      frames(4 * STEP_FRAMES);
      near(headset.fovy, zoomed);
      near(headAhead().x, 0);
      assert.deepEqual(headset.controllers.right.buttons, []);
    });

    it("leaves the second finger doing nothing once the first lifts", () => {
      pinchFrom();
      finger("pointerup", 150, 400, 1);
      finger("pointermove", 400, 100, 2);
      finger("pointerup", 400, 100, 2);
      frames(4 * STEP_FRAMES);
      near(headset.fovy, fovy);
      near(headAhead().x, 0);
      assert.deepEqual(headset.controllers.right.buttons, []);
      // And the next finger is a finger again.
      finger("pointerdown", 200, 400, 3);
      finger("pointerup", 200, 400, 3);
      frames(STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, ["trigger 1"]);
    });

    it("ignores a third finger", () => {
      pinchFrom();
      finger("pointerdown", 200, 100, 3);
      finger("pointermove", 200, 0, 3);
      finger("pointerup", 200, 0, 3);
      near(headset.fovy, fovy);
      near(headAhead().y, 0);
      finger("pointermove", 300, 400, 2);
      near(headset.fovy, magnified(1.5));
    });

    it("does not start during a hold", () => {
      finger("pointerdown", 150, 400, 1);
      mock.timers.tick(HOLD_MS);
      frames(STEP_FRAMES);
      finger("pointerdown", 250, 400, 2);
      finger("pointermove", 400, 400, 2);
      near(headset.fovy, fovy);
      finger("pointerup", 150, 400, 1);
      frames(2 * STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, ["squeeze 1", "squeeze 0"]);
    });

    it("keeps a tap on the pixel tapped at any zoom", () => {
      pinchFrom();
      finger("pointermove", 350, 400, 2);
      finger("pointerup", 350, 400, 2);
      finger("pointerup", 150, 400, 1);
      finger("pointerdown", 200, 0, 3);
      finger("pointerup", 200, 0, 3);
      near(Math.asin(rightRay().y), headset.fovy / 2);
    });

    it("zooms back out when the session ends", () => {
      pinchFrom();
      finger("pointermove", 350, 400, 2);
      session?.dispatchEvent(new Event("end"));
      near(headset.fovy, fovy);
    });
  });

  describe("the buttons", () => {
    /** @type {string[]} */
    let keys;

    beforeEach(async () => {
      install({
        buttons: [
          { label: "Throw", code: "Space" },
          { label: "Bomb", code: "KeyB", hold: true },
        ],
      });
      await startSession();
      keys = [];
      for (const type of ["keydown", "keyup"]) {
        window.addEventListener(type, (event) =>
          keys.push(`${type} ${/** @type {KeyboardEvent} */ (event).code}`),
        );
      }
    });

    /** @param {string} label */
    const button = (label) =>
      /** @type {HTMLButtonElement} */ (
        [...layer.querySelectorAll("button")].find((b) => b.textContent === label)
      );

    /**
     * @param {string} label
     * @param {string} type
     */
    const touch = (label, type) =>
      button(label).dispatchEvent(new PointerEvent(type, { pointerId: 1, bubbles: true }));

    it("sends a key down and up for a touch", () => {
      touch("Throw", "pointerdown");
      assert.deepEqual(keys, ["keydown Space", "keyup Space"]);
    });

    it("holds a held key until the lift", () => {
      touch("Bomb", "pointerdown");
      assert.deepEqual(keys, ["keydown KeyB"]);
      touch("Bomb", "pointerup");
      assert.deepEqual(keys, ["keydown KeyB", "keyup KeyB"]);
    });

    it("never moves the controller", () => {
      touch("Throw", "pointerdown");
      frames(3 * STEP_FRAMES);
      assert.deepEqual(headset.controllers.right.buttons, []);
    });
  });

  it("puts up no bar for an app without buttons", () => {
    install();
    assert.deepEqual(
      [...layer.querySelectorAll("button")].map((b) => b.textContent),
      ["Exit", "Tilt off"],
    );
  });
});
